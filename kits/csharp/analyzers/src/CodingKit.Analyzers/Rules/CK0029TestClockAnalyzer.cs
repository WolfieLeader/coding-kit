using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0029TestClockAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0029TestClock);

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
        if (context.OwningSymbol is not IMethodSymbol method)
        {
            return;
        }

        if (!known.TestAttribute.MatchesAnyAttribute(method) && !OperationHelpers.IsContainingTypeTestFixture(method, known))
        {
            return;
        }

        foreach (var block in context.OperationBlocks)
        {
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is IInvocationOperation inv && IsRealTimeWait(inv.TargetMethod, known))
                {
                    if (IsExemptWait(block, inv, known))
                    {
                        continue;
                    }

                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0029TestClock,
                        inv.Syntax.GetLocation(),
                        $"{inv.TargetMethod.ContainingType.Name}.{inv.TargetMethod.Name}"));
                }
            }
        }
    }

    private static bool IsRealTimeWait(IMethodSymbol method, KnownTypes known)
    {
        var type = method.ContainingType;
        var name = method.Name;

        if (known.Thread.IsExactly(type) && string.Equals(name, "Sleep", StringComparison.Ordinal))
        {
            return true;
        }

        if (known.Task.IsExactly(type) && string.Equals(name, "Delay", StringComparison.Ordinal))
        {
            // Task.Delay(TimeSpan, TimeProvider) uses an injected TimeProvider (e.g., FakeTimeProvider).
            foreach (var p in method.Parameters)
            {
                if (known.TimeProvider.Matches(p.Type))
                {
                    return false;
                }
            }

            return true;
        }

        if (known.PeriodicTimer.IsExactly(type) && string.Equals(name, "WaitForNextTickAsync", StringComparison.Ordinal))
        {
            return true;
        }

        return false;
    }

    private static bool IsExemptWait(IOperation block, IInvocationOperation waitCall, KnownTypes known)
    {
        // 1. Timeout deadline race: Task.WhenAny(work, Task.Delay(...)).
        if (IsInsideTaskWhenAny(waitCall, known) || IsLimitOfWhenAny(block, waitCall, known))
        {
            return true;
        }

        // 2. Polling loop with a real condition check or early return/break on observed state (not pure counter/clock loop).
        var loop = FindEnclosingLoop(waitCall);
        if (loop is not null && IsConditionPollingLoop(block, loop, waitCall, known))
        {
            return true;
        }

        // 3. Negative quiet check after Stop()/Cancel() verifying zero calls/events occurred.
        if (IsNegativeQuietWait(block, waitCall, known))
        {
            return true;
        }

        return false;
    }

    private static bool IsInsideTaskWhenAny(IOperation op, KnownTypes known)
    {
        var parent = op.Parent;
        while (parent is not null)
        {
            if (parent is IInvocationOperation inv &&
                known.Task.IsExactly(inv.TargetMethod.ContainingType) &&
                string.Equals(inv.TargetMethod.Name, "WhenAny", StringComparison.Ordinal))
            {
                return true;
            }

            parent = parent.Parent;
        }

        return false;
    }

    /// <summary>
    /// <c>var limit = Task.Delay(5000); await Task.WhenAny(work, limit);</c>. A pause among pauses only, or one that is awaited
    /// too, is a plain wait.
    /// </summary>
    private static bool IsLimitOfWhenAny(IOperation block, IInvocationOperation waitCall, KnownTypes known)
    {
        if (waitCall.Parent is not IVariableInitializerOperation { Parent: IVariableDeclaratorOperation limit })
        {
            return false;
        }

        bool IsLimit(IOperation op) => op is ILocalReferenceOperation use && SymbolEqualityComparer.Default.Equals(use.Local, limit.Symbol);

        bool IsOnlyRead(IOperation? user) => user switch
        {
            IConversionOperation or IArgumentOperation => IsOnlyRead(user.Parent),
            IInvocationOperation check => known.Assertion.IsExactly(check.TargetMethod.ContainingType),
            _ => user is IBinaryOperation,
        };

        return block.Descendants().Where(IsLimit).All(use => IsInsideTaskWhenAny(use, known) || IsOnlyRead(use.Parent)) &&
               block.Descendants().Any(op => op is IInvocationOperation { TargetMethod.Name: "WhenAny" } race &&
                   race.Descendants().Any(IsLimit) &&
                   race.Descendants().Any(other => known.Task.Matches(other.Type) && other is not IConversionOperation && !IsPause(block, other, known)));
    }

    private static bool IsPause(IOperation block, IOperation task, KnownTypes known) => task switch
    {
        IInvocationOperation call => IsRealTimeWait(call.TargetMethod, known),
        ILocalReferenceOperation { Local: var local } => block.Descendants().Any(op =>
            op is IVariableDeclaratorOperation { Initializer.Value: IInvocationOperation value } declared &&
            SymbolEqualityComparer.Default.Equals(declared.Symbol, local) &&
            IsRealTimeWait(value.TargetMethod, known)),
        _ => false,
    };

    private static ILoopOperation? FindEnclosingLoop(IOperation op)
    {
        var parent = op.Parent;
        while (parent is not null)
        {
            if (parent is ILoopOperation loop)
            {
                return loop;
            }

            parent = parent.Parent;
        }

        return null;
    }

    private static bool IsConditionPollingLoop(IOperation block, ILoopOperation loop, IInvocationOperation waitCall, KnownTypes known)
    {
        // A foreach over test rows is a table test, not a polling loop.
        if (loop is IForEachLoopOperation)
        {
            return false;
        }

        if (loop is IWhileLoopOperation whileLoop && whileLoop.Condition is not null)
        {
            // while (DateTime.Now - start < ...) or while (turns < 5) is a pure sleep loop, NOT condition polling.
            if (ContainsCallOtherThanClockOrWait(whileLoop.Condition, waitCall, known))
            {
                return true;
            }

            if (WaitsForOtherCode(block, whileLoop, waitCall, known))
            {
                return true;
            }

            // while (!isUp) where isUp is refreshed inside the loop body.
            if ((whileLoop.Condition is IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } ||
                 whileLoop.Condition is ILocalReferenceOperation) &&
                !EndsByTime(block, ValueThatEndsIt(whileLoop.Condition), known))
            {
                if (ContainsCallOtherThanClockOrWait(loop.Body, waitCall, known))
                {
                    return true;
                }
            }
        }

        // Bounded retry loop: for (int i = 0; i < 50; i++) { if (ready()) return; await Task.Delay(10); }
        foreach (var inner in loop.Body.DescendantsAndSelf())
        {
            if (inner is IConditionalOperation cond &&
                ContainsCallOtherThanClockOrWait(cond.Condition, waitCall, known) &&
                (ContainsBranchExit(cond.WhenTrue) || (cond.WhenFalse is not null && ContainsBranchExit(cond.WhenFalse))))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// <c>while (!started)</c>, <c>while (!work.IsCompleted)</c> and <c>while (row == null) { row = Find(); }</c> wait for other
    /// code. A comparison like <c>turns &lt; 5</c> counts turns or reads a clock, and so may a loop that touches the value or
    /// calls something.
    /// </summary>
    private static bool WaitsForOtherCode(IOperation block, IWhileLoopOperation loop, IInvocationOperation waitCall, KnownTypes known) =>
        PartsOf(loop.Condition!).Any(part => ValueThatEndsIt(part) switch
        {
            ILocalReferenceOperation value => loop.Body.Descendants().Any(op =>
                op is ISimpleAssignmentOperation assign &&
                SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(assign.Target), value.Local) &&
                ContainsCallOtherThanClockOrWait(assign.Value, waitCall, known)),
            IPropertyReferenceOperation { Property: var property } when known.Task.Matches(property.ContainingType) => true,
            var ended when EndsByTime(block, ended, known) => false,
            IMemberReferenceOperation { Member: var member } =>
                !known.ClockOrWait.IsExactly(member.ContainingType) &&
                !ContainsCallOtherThanClockOrWait(loop.Body, waitCall, known) &&
                !loop.Body.Descendants().Any(op => SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(op), member)),
            _ => false,
        });

    /// <summary>
    /// <c>new CancellationTokenSource(2000)</c> and <c>source.CancelAfter(2000)</c> end <c>while (!source.IsCancellationRequested)</c>
    /// by the clock. A source that other code gets or cancels can end by that code.
    /// </summary>
    private static bool EndsByTime(IOperation block, IOperation? value, KnownTypes known)
    {
        if (value is not IPropertyReferenceOperation { Property.Name: "IsCancellationRequested", Instance: { } owner })
        {
            return false;
        }

        var localMap = OperationHelpers.BuildLocalAssignmentMap(block);
        if (owner is ILocalReferenceOperation { Local: var token } && known.CancellationToken.IsExactly(token.Type) &&
            OperationHelpers.AssignmentsOf(localMap, token) is { Count: 1 } only)
        {
            owner = OperationHelpers.Unwrap(only[0]);
        }

        if (owner is IPropertyReferenceOperation { Property.Name: "Token", Instance: { } source })
        {
            owner = source;
        }

        if (owner is not ILocalReferenceOperation { Local: var local })
        {
            return false;
        }

        var hasLimit = OperationHelpers.AssignmentsOf(localMap, local).Any(created =>
            OperationHelpers.Unwrap(created) is IObjectCreationOperation { Arguments: { Length: > 0 } arguments } && OperationHelpers.IsTimeLimit(arguments[0].Value, known));
        foreach (var use in block.Descendants().OfType<ILocalReferenceOperation>().Where(use => SymbolEqualityComparer.Default.Equals(use.Local, local)))
        {
            if (use.Parent is IInvocationOperation { TargetMethod.Name: "CancelAfter" } cancel)
            {
                hasLimit |= OperationHelpers.IsTimeLimit(cancel.Arguments[0].Value, known);
            }
            else if (use.Parent is not (IPropertyReferenceOperation or IInvocationOperation { TargetMethod.Name: "Dispose" }) &&
                     !(use.Parent is ISimpleAssignmentOperation assign && assign.Target == use))
            {
                return false;
            }
        }

        return hasLimit;
    }

    private static IEnumerable<IOperation> PartsOf(IOperation condition) =>
        condition is IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalAnd or BinaryOperatorKind.ConditionalOr } both
            ? PartsOf(both.LeftOperand).Concat(PartsOf(both.RightOperand))
            : [condition];

    private static IOperation? ValueThatEndsIt(IOperation part) => part switch
    {
        IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } not => OperationHelpers.Unwrap(not.Operand),
        IBinaryOperation { OperatorKind: BinaryOperatorKind.Equals or BinaryOperatorKind.NotEquals, RightOperand.ConstantValue.HasValue: true } equals =>
            OperationHelpers.Unwrap(equals.LeftOperand),
        IIsPatternOperation { Pattern: IConstantPatternOperation or INegatedPatternOperation { Pattern: IConstantPatternOperation } } matches =>
            OperationHelpers.Unwrap(matches.Value),
        _ => part,
    };

    private static bool ContainsCallOtherThanClockOrWait(IOperation root, IInvocationOperation waitCall, KnownTypes known)
    {
        foreach (var op in root.DescendantsAndSelf())
        {
            if (op is IInvocationOperation inv && inv != waitCall && !known.ClockOrWait.IsExactly(inv.TargetMethod.ContainingType))
            {
                return true;
            }
        }

        return false;
    }

    private static bool ContainsBranchExit(IOperation branch)
    {
        foreach (var op in branch.DescendantsAndSelf())
        {
            if (op is IReturnOperation or IBranchOperation { BranchKind: BranchKind.Break })
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsNegativeQuietWait(IOperation block, IInvocationOperation waitCall, KnownTypes known)
    {
        var sawStopBefore = false;
        var sawZeroAssertAfter = false;

        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IInvocationOperation inv)
            {
                if (inv.Syntax.SpanStart < waitCall.Syntax.SpanStart &&
                    inv.TargetMethod.Name is "Stop" or "StopAsync" or "Cancel" or "CancelAsync" or "Dispose")
                {
                    sawStopBefore = true;
                }
                else if (inv.Syntax.SpanStart > waitCall.Syntax.SpanStart &&
                         known.Assertion.IsExactly(inv.TargetMethod.ContainingType))
                {
                    if (inv.TargetMethod.Name is "Empty")
                    {
                        sawZeroAssertAfter = true;
                    }
                    else
                    {
                        foreach (var arg in inv.Arguments)
                        {
                            if (OperationHelpers.Unwrap(arg.Value).ConstantValue is { HasValue: true, Value: 0 })
                            {
                                sawZeroAssertAfter = true;
                            }
                        }
                    }
                }
            }
        }

        return sawStopBefore && sawZeroAssertAfter;
    }
}
