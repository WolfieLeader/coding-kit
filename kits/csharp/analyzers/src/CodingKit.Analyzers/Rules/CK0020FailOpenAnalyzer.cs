using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0020FailOpenAnalyzer : DiagnosticAnalyzer
{
    private static readonly string[] AllowCheckPrefixes =
    [
        "IsAdmin", "IsAuthorized", "IsAuthenticated", "IsAllowed", "HasPermission", "HasRole", "HasAccess",
        "CanAccess", "CanEdit", "CanDelete", "CheckPermission", "CheckAccess", "CheckAuth", "CheckRateLimit",
        "VerifySignature", "VerifyToken", "ValidateToken", "ValidateSignature", "AllowRequest", "Authorize",
    ];

    private static readonly string[] DenyCheckKeywords =
    [
        "Expired", "Revoked", "Blocked", "Denied", "Banned", "Locked", "Invalid", "RateLimited", "Throttled",
    ];

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0020FailOpen);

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
        var method = context.OwningSymbol as IMethodSymbol;
        var methodName = method?.Name ?? string.Empty;
        var isAllowCheckMethod = IsAllowSecurityMethod(methodName);

        foreach (var block in context.OperationBlocks)
        {
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not ITryOperation tryOp)
                {
                    continue;
                }

                // Case 1: Allow/role/auth check method returns `true`, `Task.FromResult(true)`, or assigns a returned bool flag `= true` inside catch.
                if (isAllowCheckMethod)
                {
                    foreach (var catchClause in tryOp.Catches)
                    {
                        var reportedCatch = false;
                        foreach (var inner in catchClause.Handler.DescendantsAndSelf())
                        {
                            if (inner is IReturnOperation ret &&
                                ret.ReturnedValue is not null &&
                                IsConstantTrueResult(ret.ReturnedValue, known))
                            {
                                context.ReportDiagnostic(Diagnostic.Create(
                                    DiagnosticDescriptors.CK0020FailOpen,
                                    ret.Syntax.GetLocation(),
                                    methodName));
                                reportedCatch = true;
                                break;
                            }
                        }

                        if (!reportedCatch)
                        {
                            foreach (var inner in catchClause.Handler.DescendantsAndSelf())
                            {
                                if (inner is ISimpleAssignmentOperation assign &&
                                    OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation localRef &&
                                    localRef.Type?.SpecialType == SpecialType.System_Boolean &&
                                    IsConstantTrueResult(assign.Value, known) &&
                                    IsReturnedInBlock(block, localRef.Local))
                                {
                                    context.ReportDiagnostic(Diagnostic.Create(
                                        DiagnosticDescriptors.CK0020FailOpen,
                                        assign.Syntax.GetLocation(),
                                        methodName));
                                    break;
                                }
                            }
                        }
                    }

                    continue;
                }

                // Case 2: try { VerifySignature(...); } catch { log(...); } followed by continuing execution.
                var verifiedCall = FindSecurityVerificationCall(tryOp.Body);
                if (verifiedCall is not null && HasSubsequentStatements(tryOp))
                {
                    foreach (var catchClause in tryOp.Catches)
                    {
                        if (!CatchAbortsExecution(catchClause.Handler) &&
                            !CatchSetsFalseFlagGuardedAfterTry(tryOp, catchClause.Handler))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0020FailOpen,
                                catchClause.Syntax.GetLocation(),
                                verifiedCall));
                        }
                    }
                }
            }
        }
    }

    private static bool IsConstantTrueResult(IOperation expr, KnownTypes known)
    {
        var u = OperationHelpers.Unwrap(expr);
        if (u.ConstantValue is { HasValue: true, Value: true })
        {
            return true;
        }

        // Task.FromResult(true) / ValueTask.FromResult(true)
        if (u is IInvocationOperation inv &&
            string.Equals(inv.TargetMethod.Name, "FromResult", StringComparison.Ordinal) &&
            known.Task.IsExactly(inv.TargetMethod.ContainingType) &&
            inv.Arguments.Length == 1 &&
            OperationHelpers.Unwrap(inv.Arguments[0].Value).ConstantValue is { HasValue: true, Value: true })
        {
            return true;
        }

        return false;
    }

    private static bool IsReturnedInBlock(IOperation block, ILocalSymbol local)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IReturnOperation { ReturnedValue: not null } ret)
            {
                var u = OperationHelpers.Unwrap(ret.ReturnedValue);
                if (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(u), local))
                {
                    return true;
                }

                if (u is IInvocationOperation inv &&
                    string.Equals(inv.TargetMethod.Name, "FromResult", StringComparison.Ordinal) &&
                    inv.Arguments.Length == 1 &&
                    SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(inv.Arguments[0].Value), local))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private static bool IsAllowSecurityMethod(string name)
    {
        for (var i = 0; i < DenyCheckKeywords.Length; i++)
        {
            if (name.IndexOf(DenyCheckKeywords[i], StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return false;
            }
        }

        for (var i = 0; i < AllowCheckPrefixes.Length; i++)
        {
            if (name.StartsWith(AllowCheckPrefixes[i], StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }

    private static string? FindSecurityVerificationCall(IBlockOperation body)
    {
        foreach (var op in body.DescendantsAndSelf())
        {
            if (op is IInvocationOperation inv)
            {
                var name = inv.TargetMethod.Name;
                if (name.StartsWith("Verify", StringComparison.Ordinal) ||
                    name.StartsWith("ValidateToken", StringComparison.Ordinal) ||
                    name.StartsWith("ValidateSignature", StringComparison.Ordinal) ||
                    name.StartsWith("Authorize", StringComparison.Ordinal) ||
                    name.StartsWith("Authenticate", StringComparison.Ordinal))
                {
                    return name;
                }
            }
        }

        return null;
    }

    private static bool HasSubsequentStatements(ITryOperation tryOp)
    {
        if (tryOp.Parent is not IBlockOperation parentBlock)
        {
            return false;
        }

        var ops = parentBlock.Operations;
        for (var i = 0; i < ops.Length - 1; i++)
        {
            if (ops[i] == tryOp)
            {
                return true;
            }
        }

        return false;
    }

    private static bool CatchAbortsExecution(IBlockOperation handler)
    {
        foreach (var op in handler.DescendantsAndSelf())
        {
            if (op is IReturnOperation or IThrowOperation or IBranchOperation { BranchKind: BranchKind.Continue or BranchKind.Break })
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Recognizes fail-closed flag patterns: <c>catch { ok = false; }</c> followed by
    /// <c>if (!ok) return/throw/continue/break;</c> before any subsequent work (or <c>if (ok) { ... }</c>).
    /// </summary>
    private static bool CatchSetsFalseFlagGuardedAfterTry(ITryOperation tryOp, IBlockOperation handler)
    {
        if (tryOp.Parent is not IBlockOperation parentBlock)
        {
            return false;
        }

        ILocalSymbol? falseFlag = null;
        foreach (var op in handler.DescendantsAndSelf())
        {
            if (op is ISimpleAssignmentOperation assign &&
                OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation lref &&
                lref.Type?.SpecialType == SpecialType.System_Boolean &&
                OperationHelpers.Unwrap(assign.Value).ConstantValue is { HasValue: true, Value: false })
            {
                falseFlag = lref.Local;
                break;
            }
        }

        if (falseFlag is null)
        {
            return false;
        }

        var ops = parentBlock.Operations;
        var idx = -1;
        for (var i = 0; i < ops.Length; i++)
        {
            if (ops[i] == tryOp)
            {
                idx = i;
                break;
            }
        }

        if (idx < 0 || idx + 1 >= ops.Length)
        {
            return false;
        }

        var next = ops[idx + 1];
        if (next is IConditionalOperation cond)
        {
            // `if (!ok) return/throw/continue/break;`
            if (IsNegatedFlag(cond.Condition, falseFlag) && OperationHelpers.BranchAlwaysExits(cond.WhenTrue))
            {
                return true;
            }

            // `if (ok) { ... }` as the last statement, or `if (ok) { ... } else { return; }`
            if (IsPositiveFlag(cond.Condition, falseFlag))
            {
                if (idx + 1 == ops.Length - 1 ||
                    (cond.WhenFalse is not null && OperationHelpers.BranchAlwaysExits(cond.WhenFalse)))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private static bool IsPositiveFlag(IOperation cond, ILocalSymbol flag)
    {
        var u = OperationHelpers.Unwrap(cond);
        if (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(u), flag))
        {
            return true;
        }

        if (u is IBinaryOperation { OperatorKind: BinaryOperatorKind.Equals } eq)
        {
            return (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(eq.LeftOperand), flag) &&
                    OperationHelpers.Unwrap(eq.RightOperand).ConstantValue is { HasValue: true, Value: true }) ||
                   (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(eq.RightOperand), flag) &&
                    OperationHelpers.Unwrap(eq.LeftOperand).ConstantValue is { HasValue: true, Value: true });
        }

        return false;
    }

    private static bool IsNegatedFlag(IOperation cond, ILocalSymbol flag)
    {
        var u = OperationHelpers.Unwrap(cond);
        if (u is IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } notOp)
        {
            return IsPositiveFlag(notOp.Operand, flag);
        }

        if (u is IBinaryOperation { OperatorKind: BinaryOperatorKind.Equals } eq)
        {
            return (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(eq.LeftOperand), flag) &&
                    OperationHelpers.Unwrap(eq.RightOperand).ConstantValue is { HasValue: true, Value: false }) ||
                   (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(eq.RightOperand), flag) &&
                    OperationHelpers.Unwrap(eq.LeftOperand).ConstantValue is { HasValue: true, Value: false });
        }

        return false;
    }
}
