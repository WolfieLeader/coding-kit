using System;
using System.Collections.Immutable;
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
        // 1. Timeout deadline race: Task.WhenAny(work, Task.Delay(...))
        if (IsInsideTaskWhenAny(waitCall, known))
        {
            return true;
        }

        // 2. Polling loop with a real condition check or early return/break on observed state (not pure counter/clock loop).
        var loop = FindEnclosingLoop(waitCall);
        if (loop is not null && IsConditionPollingLoop(loop, waitCall, known))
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

    private static bool IsConditionPollingLoop(ILoopOperation loop, IInvocationOperation waitCall, KnownTypes known)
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

            // while (!isUp) where isUp is refreshed inside the loop body.
            if (whileLoop.Condition is IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } ||
                whileLoop.Condition is ILocalReferenceOperation)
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
