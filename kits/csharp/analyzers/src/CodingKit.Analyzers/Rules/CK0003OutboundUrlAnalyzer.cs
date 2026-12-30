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
public sealed class CK0003OutboundUrlAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0003OutboundUrl);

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

                    if (op is IInvocationOperation inv && IsHttpClientCall(inv.TargetMethod, known))
                    {
                        var urlArg = FindUrlArgument(inv, known);
                        if (urlArg is not null)
                        {
                            CheckSink(ctx, block, urlArg, inv, inv.TargetMethod.Name, known, localMap, pending, gate);
                        }
                    }
                    else if (op is IObjectCreationOperation creation && known.HttpRequestMessage.Matches(creation.Type))
                    {
                        var urlArg = OperationHelpers.GetArgument(creation.Arguments, "requestUri", 1);
                        if (urlArg is not null)
                        {
                            CheckSink(ctx, block, urlArg, creation, "HttpRequestMessage", known, localMap, pending, gate);
                        }

                        if (creation.Initializer is not null)
                        {
                            foreach (var init in creation.Initializer.Initializers)
                            {
                                if (init is ISimpleAssignmentOperation initAssign &&
                                    OperationHelpers.Unwrap(initAssign.Target) is IPropertyReferenceOperation { Property.Name: "RequestUri" })
                                {
                                    CheckSink(ctx, block, initAssign.Value, creation, "HttpRequestMessage", known, localMap, pending, gate);
                                }
                            }
                        }
                    }
                    else if (op is ISimpleAssignmentOperation assign &&
                             assign.Parent is not IObjectOrCollectionInitializerOperation &&
                             OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "RequestUri" } prop &&
                             known.HttpRequestMessage.IsExactly(prop.Property.ContainingType))
                    {
                        CheckSink(ctx, block, assign.Value, assign, "HttpRequestMessage.RequestUri", known, localMap, pending, gate);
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
                        DiagnosticDescriptors.CK0003OutboundUrl,
                        item.Location,
                        item.SinkName));
                }
            }
        });
    }

    private static void CheckSink(
        OperationBlockAnalysisContext context,
        IOperation block,
        IOperation urlArg,
        IOperation sinkOp,
        string sinkName,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        List<(IMethodSymbol Method, Location Location, string SinkName)> pending,
        object gate)
    {
        var method = HttpHelpers.EnclosingMethod(sinkOp, context.OwningSymbol);
        if (IsUnsafeOutboundUrl(block, urlArg, sinkOp, method, known, localMap, assumeMethodIsHttpHandler: false))
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0003OutboundUrl,
                sinkOp.Syntax.GetLocation(),
                sinkName));
        }
        else if (method is not null &&
                 !HttpHelpers.IsHttpHandlerMethod(method, known) &&
                 IsUnsafeOutboundUrl(block, urlArg, sinkOp, method, known, localMap, assumeMethodIsHttpHandler: true))
        {
            lock (gate)
            {
                pending.Add((method, sinkOp.Syntax.GetLocation(), sinkName));
            }
        }
    }

    private static bool IsUnsafeOutboundUrl(
        IOperation block,
        IOperation urlArg,
        IOperation sinkOp,
        IMethodSymbol? method,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        bool assumeMethodIsHttpHandler)
    {
        bool IsCheckedAt(ISymbol symbol, IOperation use, bool isUsedEarlier = false) =>
            IsUrlCheckedAtSink(block, symbol, use, localMap, isUsedEarlier) || IsUriHostAllowlistedAtSink(symbol, use, isUsedEarlier);

        var sym = OperationHelpers.GetReferencedSymbol(urlArg);
        if (sym is not null && IsCheckedAt(sym, sinkOp))
        {
            return false;
        }

        // A value is checked where the URL uses it, or later but before the sink.
        return new UrlHost(
            known,
            localMap,
            (expr, countNumbers) => HttpHelpers.IsRequestInput(block, expr, method, known, localMap, assumeMethodIsHttpHandler, countNumbers: countNumbers),
            value => OperationHelpers.GetReferencedSymbol(value) is (ILocalSymbol or IParameterSymbol) and var symbol &&
                     (IsCheckedAt(symbol, value) || IsCheckedAt(symbol, sinkOp, isUsedEarlier: true))).CanBePicked(urlArg);
    }

    private static bool IsUrlCheckedAtSink(
        IOperation block,
        ISymbol url,
        IOperation sinkOp,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        bool isUsedEarlier) =>
        OperationHelpers.IsAllowlistedAtSink(block, url, sinkOp, localMap, isUsedEarlier) ||
        OperationHelpers.IsGuardedByCondition(sinkOp, url, (cond, isNegated) =>
            !isNegated &&
            OperationHelpers.Unwrap(cond) is IInvocationOperation { TargetMethod: { Name: "StartsWith", ContainingType.SpecialType: SpecialType.System_String } } startsWith &&
            SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(startsWith.Instance), url) &&
            OperationHelpers.GetConstantString(OperationHelpers.GetArgument(startsWith.Arguments, "value", 0)) is { } prefix &&
            UrlHost.IsFixedBy(prefix), localMap, isUsedEarlier: isUsedEarlier);

    private static bool IsUriHostAllowlistedAtSink(ISymbol uriSym, IOperation sinkOp, bool isUsedEarlier)
    {
        return OperationHelpers.IsGuardedByCondition(sinkOp, uriSym, (cond, isNegated) =>
        {
            var u = OperationHelpers.Unwrap(cond);

            // AllowedHosts.Contains(u.Host)
            if (!isNegated && u is IInvocationOperation inv &&
                inv.TargetMethod.Name is "Contains" or "ContainsKey" or "TryGetValue")
            {
                var colName = OperationHelpers.GetSymbolName(inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null));
                if (colName is not null && IsDenylistName(colName))
                {
                    return false;
                }

                foreach (var arg in inv.Arguments)
                {
                    if (IsUriHostOf(arg.Value, uriSym))
                    {
                        return true;
                    }
                }
            }

            // u.Host == "api.example.com" (positive) / u.Host != "api.example.com" (negated)
            if (u is IBinaryOperation bin &&
                ((!isNegated && bin.OperatorKind == BinaryOperatorKind.Equals) ||
                 (isNegated && bin.OperatorKind == BinaryOperatorKind.NotEquals)))
            {
                if ((IsUriHostOf(bin.LeftOperand, uriSym) && !string.IsNullOrEmpty(OperationHelpers.GetConstantString(bin.RightOperand))) ||
                    (IsUriHostOf(bin.RightOperand, uriSym) && !string.IsNullOrEmpty(OperationHelpers.GetConstantString(bin.LeftOperand))))
                {
                    return true;
                }
            }

            return false;
        }, isUsedEarlier: isUsedEarlier);
    }

    private static bool IsUriHostOf(IOperation expr, ISymbol uriSym)
    {
        var u = OperationHelpers.Unwrap(expr);
        return u is IPropertyReferenceOperation prop &&
               prop.Property.Name is "Host" or "Authority" &&
               prop.Instance is not null &&
               SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(prop.Instance), uriSym);
    }

    private static bool IsDenylistName(string name)
    {
        var lower = name.ToLowerInvariant();
        return lower.Contains("deny") || lower.Contains("denied") || lower.Contains("block") ||
               lower.Contains("ban") || lower.Contains("forbid") || lower.Contains("reject");
    }

    private static bool IsHttpClientCall(IMethodSymbol method, KnownTypes known)
    {
        if (!known.HttpClientCalls.Matches(method.ContainingType))
        {
            return false;
        }

        return method.Name is "GetAsync" or "GetStringAsync" or "GetByteArrayAsync" or "GetStreamAsync"
            or "PostAsync" or "PutAsync" or "DeleteAsync" or "PatchAsync" or "SendAsync" or "Send"
            or "GetFromJsonAsync" or "PostAsJsonAsync" or "PutAsJsonAsync" or "PatchAsJsonAsync";
    }

    private static IOperation? FindUrlArgument(IInvocationOperation inv, KnownTypes known)
    {
        foreach (var arg in inv.Arguments)
        {
            var type = arg.Parameter?.Type;
            if (type is null)
            {
                continue;
            }

            if (type.SpecialType == SpecialType.System_String ||
                known.Uri.IsExactly(type))
            {
                return arg.Value;
            }
        }

        return null;
    }
}
