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
public sealed class CK0024WebSocketOriginAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0024WebSocketOrigin);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(startContext =>
        {
            var known = KnownTypes.For(startContext.Compilation);
            startContext.RegisterOperationBlockAction(blockContext => AnalyzeBlock(blockContext, known));
        });
    }

    private static void AnalyzeBlock(OperationBlockAnalysisContext context, KnownTypes known)
    {
        foreach (var block in context.OperationBlocks)
        {
            var originLocals = CollectOriginLocals(block, known);

            foreach (var op in block.DescendantsAndSelf())
            {
                // 1. WebSocketOptions.AllowedOrigins.Add("*")
                if (op is IInvocationOperation addCall &&
                    string.Equals(addCall.TargetMethod.Name, "Add", StringComparison.Ordinal) &&
                    addCall.Instance is IPropertyReferenceOperation { Property.Name: "AllowedOrigins" } allowed &&
                    known.WebSocketOptions.IsExactly(allowed.Property.ContainingType) &&
                    addCall.Arguments.Length == 1 &&
                    string.Equals(OperationHelpers.GetConstantString(addCall.Arguments[0].Value), "*", StringComparison.Ordinal))
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0024WebSocketOrigin,
                        addCall.Syntax.GetLocation(),
                        "AllowedOrigins.Add(\"*\")"));
                }

                // 2. context.WebSockets.AcceptWebSocketAsync() without a controlling Origin check before it.
                if (op is IInvocationOperation acceptCall &&
                    string.Equals(acceptCall.TargetMethod.Name, "AcceptWebSocketAsync", StringComparison.Ordinal) &&
                    known.WebSocketManager.Matches(acceptCall.TargetMethod.ContainingType))
                {
                    if (!HasOriginGuard(acceptCall, known, originLocals))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0024WebSocketOrigin,
                            acceptCall.Syntax.GetLocation(),
                            "AcceptWebSocketAsync"));
                    }
                }
            }
        }
    }

    private static HashSet<ISymbol> CollectOriginLocals(IOperation block, KnownTypes known)
    {
        var locals = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IVariableDeclaratorOperation { Initializer: not null } decl &&
                ContainsOriginHeaderRead(decl.Initializer.Value, known))
            {
                locals.Add(decl.Symbol);
            }
            else if (op is ISimpleAssignmentOperation assign &&
                     OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation lref &&
                     ContainsOriginHeaderRead(assign.Value, known))
            {
                locals.Add(lref.Local);
            }
        }

        return locals;
    }

    private static bool HasOriginGuard(IInvocationOperation acceptCall, KnownTypes known, HashSet<ISymbol> originLocals)
    {
        return OperationHelpers.IsGuardedByCondition(acceptCall, null, (cond, _) =>
        {
            if (OnlyChecksPresence(cond))
            {
                return false;
            }

            foreach (var node in cond.DescendantsAndSelf())
            {
                if (IsOriginHeaderRead(node, known))
                {
                    return true;
                }

                var sym = OperationHelpers.GetReferencedSymbol(node);
                if (sym is not null && originLocals.Contains(sym))
                {
                    return true;
                }
            }

            return false;
        });
    }

    // `origin == ""` and `string.IsNullOrEmpty(origin)` prove that a browser sent an origin, not that it is a known one.
    private static bool OnlyChecksPresence(IOperation condition) =>
        OperationHelpers.Unwrap(condition) switch
        {
            IInvocationOperation inv => inv.TargetMethod.Name is "IsNullOrEmpty" or "IsNullOrWhiteSpace",
            IBinaryOperation { OperatorKind: BinaryOperatorKind.Equals or BinaryOperatorKind.NotEquals } bin =>
                OperationHelpers.IsNullOrEmptyConstant(bin.LeftOperand) || OperationHelpers.IsNullOrEmptyConstant(bin.RightOperand),
            IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalAnd or BinaryOperatorKind.ConditionalOr } both =>
                OnlyChecksPresence(both.LeftOperand) && OnlyChecksPresence(both.RightOperand),
            IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } not => OnlyChecksPresence(not.Operand),
            IIsPatternOperation isPattern => (isPattern.Pattern is INegatedPatternOperation negated ? negated.Pattern : isPattern.Pattern)
                is IConstantPatternOperation constant && OperationHelpers.IsNullOrEmptyConstant(constant.Value),
            _ => false,
        };

    private static bool ContainsOriginHeaderRead(IOperation expr, KnownTypes known)
    {
        foreach (var node in expr.DescendantsAndSelf())
        {
            if (IsOriginHeaderRead(node, known))
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsOriginHeaderRead(IOperation op, KnownTypes known)
    {
        if (op is IPropertyReferenceOperation prop)
        {
            if (string.Equals(prop.Property.Name, "Origin", StringComparison.Ordinal) &&
                known.HeaderDictionary.Matches(prop.Instance?.Type))
            {
                return true;
            }

            if (prop.Arguments.Length == 1 &&
                known.HeaderDictionary.Matches(prop.Instance?.Type) &&
                string.Equals(OperationHelpers.GetConstantString(prop.Arguments[0].Value), "Origin", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }
}
