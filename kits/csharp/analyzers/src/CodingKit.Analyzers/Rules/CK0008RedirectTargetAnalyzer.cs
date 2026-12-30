using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0008RedirectTargetAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0008RedirectTarget);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);
        var mappedHandlers = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
        var pending = new List<(IMethodSymbol Method, Location Location, string SinkName)>();
        var gate = new object();

        startContext.RegisterOperationBlockAction(ctx =>
        {
            foreach (var block in ctx.OperationBlocks)
            {
                var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

                foreach (var op in block.DescendantsAndSelf())
                {
                    if (op is IInvocationOperation mapInv)
                    {
                        HttpHelpers.CollectMappedHandler(mapInv, known, mappedHandlers, gate);
                    }

                    if (op is IInvocationOperation inv &&
                        IsRedirect(inv.TargetMethod, known))
                    {
                        var target = OperationHelpers.GetArgument(inv.Arguments, "url", 0)
                            ?? OperationHelpers.GetArgument(inv.Arguments, "location", 0);
                        if (target is not null)
                        {
                            CheckSink(ctx, block, target, inv, inv.TargetMethod.Name, known, localMap, pending, gate);
                        }
                    }
                    else if (op is ISimpleAssignmentOperation assign &&
                             OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "Location" } header &&
                             known.HeaderDictionary.Matches(header.Property.ContainingType))
                    {
                        CheckSink(ctx, block, assign.Value, assign, "Headers.Location", known, localMap, pending, gate);
                    }
                }
            }
        });

        startContext.RegisterCompilationEndAction(endCtx =>
        {
            foreach (var item in pending)
            {
                if (mappedHandlers.Contains(item.Method))
                {
                    endCtx.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0008RedirectTarget,
                        item.Location,
                        item.SinkName));
                }
            }
        });
    }

    private static bool IsRedirect(IMethodSymbol method, KnownTypes known) =>
        method.Name is "Redirect" or "RedirectPermanent" or "RedirectPreserveMethod" or "RedirectPermanentPreserveMethod" &&
        (known.Results.IsExactly(method.ContainingType) ||
         known.HttpResponse.Matches(method.ContainingType) ||
         known.Controller.Matches(method.ContainingType));

    private static void CheckSink(
        OperationBlockAnalysisContext context,
        IOperation block,
        IOperation target,
        IOperation sinkOp,
        string sinkName,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        List<(IMethodSymbol Method, Location Location, string SinkName)> pending,
        object gate)
    {
        var method = HttpHelpers.EnclosingMethod(sinkOp, context.OwningSymbol);
        if (IsUnsafeRedirect(block, target, sinkOp, method, known, localMap, assumeMethodIsHttpHandler: false))
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0008RedirectTarget,
                sinkOp.Syntax.GetLocation(),
                sinkName));
        }
        else if (method is not null &&
                 !HttpHelpers.IsHttpHandlerMethod(method, known) &&
                 IsUnsafeRedirect(block, target, sinkOp, method, known, localMap, assumeMethodIsHttpHandler: true))
        {
            lock (gate)
            {
                pending.Add((method, sinkOp.Syntax.GetLocation(), sinkName));
            }
        }
    }

    private static bool IsUnsafeRedirect(
        IOperation block,
        IOperation target,
        IOperation sinkOp,
        IMethodSymbol? method,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        bool assumeMethodIsHttpHandler)
    {
        if (OperationHelpers.IsConstantOrLiteral(target, localMap))
        {
            return false;
        }

        var sym = OperationHelpers.GetReferencedSymbol(target);
        if (sym is not null && OperationHelpers.IsAllowlistedAtSink(block, sym, sinkOp, localMap))
        {
            return false;
        }

        if (IsDictionaryLookupOfStaticMap(target) || HasGuardedLocalOrOriginCheck(target, sinkOp, known, localMap))
        {
            return false;
        }

        bool IsCheckedAt(ISymbol symbol, IOperation value, IOperation use, bool isUsedEarlier) =>
            OperationHelpers.IsAllowlistedAtSink(block, symbol, use, localMap, isUsedEarlier) ||
            HasGuardedLocalOrOriginCheck(value, use, known, localMap, isUsedEarlier);

        // A value is checked where the URL uses it, or later but before the redirect.
        return new UrlHost(
            known,
            localMap,
            (expr, countNumbers) => HttpHelpers.IsRequestInput(block, expr, method, known, localMap, assumeMethodIsHttpHandler, countNumbers: countNumbers),
            value => OperationHelpers.GetReferencedSymbol(value) is (ILocalSymbol or IParameterSymbol) and var symbol &&
                     (IsCheckedAt(symbol, value, value, isUsedEarlier: false) || IsCheckedAt(symbol, value, sinkOp, isUsedEarlier: true))).CanBePicked(target);
    }

    private static bool IsDictionaryLookupOfStaticMap(IOperation expr)
    {
        var op = OperationHelpers.Unwrap(expr);
        if (op is ICoalesceOperation coal)
        {
            return IsDictionaryLookupOfStaticMap(coal.Value);
        }

        if (op is IInvocationOperation inv && inv.TargetMethod.Name is "GetValueOrDefault" or "TryGetValue")
        {
            return inv.Instance is IFieldReferenceOperation { Field.IsStatic: true }
                || inv.Instance is IPropertyReferenceOperation { Property.IsStatic: true };
        }

        return false;
    }

    private static bool HasGuardedLocalOrOriginCheck(
        IOperation target,
        IOperation sinkOp,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        bool isUsedEarlier = false)
    {
        var targetSym = OperationHelpers.GetReferencedSymbol(target);

        return OperationHelpers.IsGuardedByCondition(sinkOp, targetSym, (cond, isNegated) =>
        {
            var u = OperationHelpers.Unwrap(cond);

            // Positive guard: Url.IsLocalUrl(target)
            if (!isNegated && u is IInvocationOperation inv &&
                string.Equals(inv.TargetMethod.Name, "IsLocalUrl", StringComparison.Ordinal) &&
                known.UrlHelper.Matches(inv.TargetMethod.ContainingType))
            {
                if (targetSym is null)
                {
                    return true;
                }

                foreach (var arg in inv.Arguments)
                {
                    if (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(arg.Value), targetSym))
                    {
                        return true;
                    }
                }
            }

            // Exact Uri.Host / Uri.Authority comparison (positive == or negated !=)
            if (u is IBinaryOperation bin &&
                ((!isNegated && bin.OperatorKind == BinaryOperatorKind.Equals) ||
                 (isNegated && bin.OperatorKind == BinaryOperatorKind.NotEquals)))
            {
                if (IsUriHostComparison(bin.LeftOperand, bin.RightOperand, known) ||
                    IsUriHostComparison(bin.RightOperand, bin.LeftOperand, known))
                {
                    if (targetSym is null || IsDerivedFromUri(target, known))
                    {
                        return true;
                    }
                }
            }

            return false;
        }, localMap, isUsedEarlier: isUsedEarlier);
    }

    private static bool IsUriHostComparison(IOperation left, IOperation right, KnownTypes known)
    {
        var uLeft = OperationHelpers.Unwrap(left);
        return uLeft is IPropertyReferenceOperation prop &&
               known.Uri.IsExactly(prop.Property.ContainingType) &&
               prop.Property.Name is "Host" or "Authority" &&
               !string.IsNullOrEmpty(OperationHelpers.GetConstantString(right));
    }

    private static bool IsDerivedFromUri(IOperation target, KnownTypes known)
    {
        var uTarget = OperationHelpers.Unwrap(target);
        if (uTarget is IPropertyReferenceOperation prop && known.Uri.IsExactly(prop.Property.ContainingType))
        {
            return true;
        }

        return uTarget is IInvocationOperation inv &&
               string.Equals(inv.TargetMethod.Name, "ToString", StringComparison.Ordinal) &&
               known.Uri.IsExactly(inv.Instance?.Type);
    }
}
