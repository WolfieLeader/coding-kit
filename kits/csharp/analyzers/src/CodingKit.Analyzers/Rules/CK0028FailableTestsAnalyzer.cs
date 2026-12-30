using System;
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

            if (op is not IInvocationOperation inv)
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
            else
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
        if (known.Assertion.IsExactly(type) || known.SubstituteAssertion.IsExactly(type) && IsReceivedCheck(name))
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

    // NSubstitute checks the calls that a substitute got: sub.Received(1).Send("a"), sub.DidNotReceive().Send("a").
    private static bool IsReceivedCheck(string name) =>
        name is "Received" or "ReceivedWithAnyArgs" or "DidNotReceive" or "DidNotReceiveWithAnyArgs";

    private static bool IsConstantOnlyAssertion(IInvocationOperation inv, KnownTypes known)
    {
        // A project's own `AssertType(true, "boolean")` runs code with its constants, and does not only compare them.
        if (inv.Arguments.Length == 0 ||
            !(known.Assertion.IsExactly(inv.TargetMethod.ContainingType) || inv.TargetMethod.Name.StartsWith("Should", StringComparison.Ordinal)))
        {
            return false;
        }

        // Assert.Fail / Assert.Skip / Throws* / NSubstitute Received* are always meaningful.
        if (IsReceivedCheck(inv.TargetMethod.Name) ||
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
