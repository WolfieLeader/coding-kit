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
public sealed class CK0028FailableTestsAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0028FailableTests);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);

        startContext.RegisterOperationBlockAction(ctx => AnalyzeBlock(ctx, known));
    }

    private static void AnalyzeBlock(OperationBlockAnalysisContext context, KnownTypes known)
    {
        if (context.OwningSymbol is not IMethodSymbol method || !known.TestAttribute.MatchesAnyAttribute(method))
        {
            return;
        }

        if (IsResultComparedByNUnit(method, known))
        {
            return;
        }

        if (context.OperationBlocks.Length == 0 || context.OperationBlocks[0] is not IBlockOperation body)
        {
            return;
        }

        // 1. Empty test body.
        var nonReturnCount = CountExecutableStatements(body);
        if (nonReturnCount == 0)
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0028FailableTests,
                method.Locations[0],
                method.Name,
                "has an empty body"));
            return;
        }

        var hasRealAssertion = false;
        var hasConstantOnlyAssertion = false;
        Location? constantAssertLoc = null;

        foreach (var op in body.DescendantsAndSelf())
        {
            if (op is IThrowOperation)
            {
                hasRealAssertion = true;
                continue;
            }

            if (op is IDynamicInvocationOperation { Operation: IDynamicMemberReferenceOperation member })
            {
                hasRealAssertion |= IsDynamicAssertion(member, method.ContainingType, known);
                continue;
            }

            if (op is not IInvocationOperation inv || IsVerdictWithoutACheck(inv.TargetMethod, known))
            {
                continue;
            }

            if (SymbolEqualityComparer.Default.Equals(inv.TargetMethod.ContainingType, method.ContainingType))
            {
                if (HelperContainsAssertion(inv.TargetMethod))
                {
                    hasRealAssertion = true;
                }
            }
            else if (IsDirectAssertion(inv.TargetMethod.ContainingType, inv.TargetMethod.Name, known))
            {
                if (IsConstantOnlyAssertion(inv, known))
                {
                    hasConstantOnlyAssertion = true;
                    constantAssertLoc ??= inv.Syntax.GetLocation();
                }
                else
                {
                    hasRealAssertion = true;
                }
            }
        }

        if (!hasRealAssertion)
        {
            if (hasConstantOnlyAssertion && constantAssertLoc is not null)
            {
                context.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0028FailableTests,
                    constantAssertLoc,
                    method.Name,
                    "compares only compile-time constants"));
            }
            else if (!FailsByItself(method, body, context.Compilation, known))
            {
                context.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0028FailableTests,
                    method.Locations[0],
                    method.Name,
                    "contains no assertion"));
            }
        }
    }

    /// <summary>
    /// A test that ends in <c>cache.Dispose();</c> checks that this call into the code under test doesn't throw. An answer that
    /// nobody reads, a wait, a handler or a substitute says that a check is missing. FsCheck checks the value that a test returns.
    /// </summary>
    private static bool FailsByItself(IMethodSymbol method, IBlockOperation body, Compilation compilation, KnownTypes known)
    {
        if (!method.ReturnsVoid && known.PropertyTestAttribute.MatchesAnyAttribute(method))
        {
            return body.Descendants().Any(static op => op is IReturnOperation { ReturnedValue.ConstantValue.HasValue: false });
        }

        IOperation? last = body;
        while (last is IBlockOperation or IUsingOperation)
        {
            last = last is IUsingOperation used ? used.Body : ((IBlockOperation)last).Operations.LastOrDefault(static op => op is not IReturnOperation { IsImplicit: true, ReturnedValue: null });
        }

        var ending = last switch
        {
            IExpressionStatementOperation { Operation: { Type.SpecialType: SpecialType.System_Void } statement } => statement,
            IReturnOperation { ReturnedValue: { } returned } => returned,
            _ => null,
        };
        var call = (ending is IAwaitOperation awaited ? awaited.Operation : ending) as IInvocationOperation;
        return call is not null &&
               (call.TargetMethod.ReturnsVoid || known.Task.IsExactly(call.Type)) &&
               IsCodeUnderTest(call.TargetMethod, method, compilation, known) &&
               !KeepsAnAnswerUnread(body) &&
               !body.Descendants().Any(op => op is ITryOperation { Catches.IsEmpty: false } ||
                   IsSubstitute(op.Type) ||
                   op is IInvocationOperation { TargetMethod: var used } &&
                   (known.ClockOrWait.IsExactly(used.ContainingType) && !known.TimeSpan.IsExactly(used.ContainingType) || IsSubstitute(used)));
    }

    // `driver.Quit()` of a package, a log line and the `ResetAsync()` of a base class clean up after the test.
    private static bool IsCodeUnderTest(IMethodSymbol called, IMethodSymbol test, Compilation compilation, KnownTypes known)
    {
        for (var type = test.ContainingType; type is not null; type = type.BaseType)
        {
            if (SymbolEqualityComparer.Default.Equals(type.OriginalDefinition, called.ContainingType.OriginalDefinition))
            {
                return false;
            }
        }

        // The package `xunit.assert.source` compiles `Assert` into the project itself.
        return OperationHelpers.IsFromSolution(called, compilation) && !OperationHelpers.IsTestCode(called, known) && !known.Assertion.IsExactly(called.ContainingType);
    }

    // `new Mock<IRepo>()`, `_repo.Object` and `Substitute.For<IRepo>()`.
    private static bool IsSubstitute(ISymbol? used) => OperationHelpers.RootNamespace(used) is "NSubstitute" or "Moq" or "FakeItEasy";

    /// <summary><c>var got = cache.Get("a");</c> with no use of <c>got</c>. What a <c>using</c> holds is used at its end.</summary>
    private static bool KeepsAnAnswerUnread(IBlockOperation body)
    {
        var read = new HashSet<ILocalSymbol>(
            body.Descendants().OfType<ILocalReferenceOperation>()
                .Where(static use => !use.IsDeclaration && !(use.Parent is ISimpleAssignmentOperation assign && assign.Target == use))
                .Select(static use => use.Local),
            SymbolEqualityComparer.Default);
        return OperationHelpers.BuildLocalAssignmentMap(body).Any(kept =>
            !kept.Key.IsUsing && !read.Contains(kept.Key) &&
            kept.Value.Any(static value => OperationHelpers.Unwrap(value) is IInvocationOperation or IAwaitOperation));
    }

    // `Assert.Ignore("needs Linux")` ends the test, and checks nothing.
    private static bool IsVerdictWithoutACheck(IMethodSymbol method, KnownTypes known) =>
        method.Name is "Ignore" or "Inconclusive" or "Pass" or "Warn" && known.Assertion.IsExactly(method.ContainingType);

    /// <summary>
    /// NUnit compares the value that a test returns: <c>[TestCase("A", ExpectedResult = "a")]</c>. A case source gives the
    /// value with <c>Returns</c>, and NUnit refuses to run a test that returns a value and expects none.
    /// </summary>
    private static bool IsResultComparedByNUnit(IMethodSymbol method, KnownTypes known) =>
        !method.ReturnsVoid &&
        !known.Task.IsExactly(method.ReturnType) &&
        method.GetAttributes().Any(attribute =>
            known.TestCaseSourceAttribute.IsExactly(attribute.AttributeClass) ||
            (known.TestAttribute.IsExactly(attribute.AttributeClass) && attribute.NamedArguments.Any(static named => named.Key is "ExpectedResult")));

    private static int CountExecutableStatements(IBlockOperation body)
    {
        var count = 0;
        foreach (var op in body.Operations)
        {
            // `=> AssertType("a", "text")` is an implicit return that holds the call. The one that ends a block holds nothing.
            if (op is not IReturnOperation { IsImplicit: true, ReturnedValue: null })
            {
                count++;
            }
        }

        return count;
    }

    /// <summary>
    /// A call with a <c>dynamic</c> argument is bound at run time, so only the type and the name of the method are known.
    /// </summary>
    private static bool IsDynamicAssertion(IDynamicMemberReferenceOperation member, INamedTypeSymbol testClass, KnownTypes known)
    {
        var type = member.ContainingType ?? member.Instance?.Type;
        return SymbolEqualityComparer.Default.Equals(type, testClass)
            ? testClass.GetMembers(member.MemberName).OfType<IMethodSymbol>().Any(HelperContainsAssertion)
            : IsDirectAssertion(type, member.MemberName, known);
    }

    private static bool IsDirectAssertion(ITypeSymbol? type, string name, KnownTypes known)
    {
        if (known.Assertion.IsExactly(type) || known.BrowserAssertion.IsExactly(type) || known.SubstituteAssertion.IsExactly(type) && OperationHelpers.IsReceivedCheck(name))
        {
            return true;
        }

        if (name.StartsWith("Should", StringComparison.Ordinal) ||
            name.StartsWith("Assert", StringComparison.Ordinal) ||
            name.StartsWith("Verify", StringComparison.Ordinal))
        {
            return true;
        }

        return false;
    }

    private static bool IsConstantOnlyAssertion(IInvocationOperation inv, KnownTypes known)
    {
        // A project's own `AssertType(true, "boolean")` runs code with its constants, and does not only compare them.
        if (inv.Arguments.Length == 0 ||
            !(known.Assertion.IsExactly(inv.TargetMethod.ContainingType) || inv.TargetMethod.Name.StartsWith("Should", StringComparison.Ordinal)))
        {
            return false;
        }

        // Assert.Fail / Assert.Skip / Throws* / NSubstitute Received* are always meaningful.
        if (OperationHelpers.IsReceivedCheck(inv.TargetMethod.Name) ||
            inv.TargetMethod.Name is "Fail" or "Skip" or "Throws" or "ThrowsAsync" or "ThrowsAny" or "ThrowsAnyAsync")
        {
            return false;
        }

        foreach (var arg in inv.Arguments)
        {
            if (!OperationHelpers.Unwrap(arg.Value).ConstantValue.HasValue)
            {
                return false;
            }
        }

        return true;
    }

    private static bool HelperContainsAssertion(IMethodSymbol helper)
    {
        foreach (var syntaxRef in helper.DeclaringSyntaxReferences)
        {
            var node = syntaxRef.GetSyntax();
            foreach (var desc in node.DescendantNodes())
            {
                if (desc is Microsoft.CodeAnalysis.CSharp.Syntax.ThrowStatementSyntax
                    or Microsoft.CodeAnalysis.CSharp.Syntax.ThrowExpressionSyntax)
                {
                    return true;
                }

                if (desc is Microsoft.CodeAnalysis.CSharp.Syntax.InvocationExpressionSyntax invSyntax)
                {
                    var text = invSyntax.Expression.ToString();
                    if (text.StartsWith("Assert.", StringComparison.Ordinal) ||
                        text.StartsWith("CollectionAssert.", StringComparison.Ordinal) ||
                        text.StartsWith("StringAssert.", StringComparison.Ordinal) ||
                        text.StartsWith("Should.", StringComparison.Ordinal) ||
                        text.Contains(".Should") ||
                        text.Contains(".Verify") ||
                        text.Contains(".Received") ||
                        text.Contains(".DidNotReceive") ||
                        text.StartsWith("Verify", StringComparison.Ordinal))
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }
}
