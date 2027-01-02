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
public sealed class CK0006ErrorTextAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0006ErrorText);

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
            var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv || !HttpHelpers.IsHttpResponseMethod(inv.TargetMethod, known))
                {
                    continue;
                }

                // 4xx validation responses (e.g. BadRequest / StatusCode(400, ...)) are client input feedback, not internal 5xx leaks.
                if (IsExplicitClientErrorStatus(inv) || RunsOnlyInDevelopment(inv, known))
                {
                    continue;
                }

                foreach (var arg in inv.Arguments)
                {
                    var leak = FindExceptionTextReference(block, arg.Value, known, localMap);
                    if (leak is not null)
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0006ErrorText,
                            inv.Syntax.GetLocation(),
                            leak));
                        break;
                    }
                }
            }
        }
    }

    /// <summary>In the true branch of <c>environment.IsDevelopment()</c>, alone or joined with <c>&amp;&amp;</c>.</summary>
    private static bool RunsOnlyInDevelopment(IOperation op, KnownTypes known)
    {
        for (var child = op; child.Parent is { } parent; child = parent)
        {
            if (parent is IConditionalOperation choice && child == choice.WhenTrue && IsDevelopmentCheck(choice.Condition, known))
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsDevelopmentCheck(IOperation condition, KnownTypes known) =>
        OperationHelpers.Unwrap(condition) switch
        {
            IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalAnd } both =>
                IsDevelopmentCheck(both.LeftOperand, known) || IsDevelopmentCheck(both.RightOperand, known),
            IInvocationOperation { TargetMethod.Name: "IsDevelopment" } call => known.HostEnvironment.IsExactly(call.TargetMethod.ContainingType),
            _ => false,
        };

    private static bool IsExplicitClientErrorStatus(IInvocationOperation inv)
    {
        if (inv.TargetMethod.Name is "BadRequest" or "UnprocessableEntity")
        {
            return true;
        }

        foreach (var arg in inv.Arguments)
        {
            var val = OperationHelpers.Unwrap(arg.Value);
            if (val.ConstantValue.HasValue && val.ConstantValue.Value is int code && code >= 400 && code < 500)
            {
                return true;
            }
        }

        return false;
    }

    private static string? FindExceptionTextReference(
        IOperation block,
        IOperation expr,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<ISymbol>? visited = null)
    {
        foreach (var node in expr.DescendantsAndSelf())
        {
            if (RunsOnlyInDevelopment(node, known))
            {
                continue;
            }

            if (node is IPropertyReferenceOperation prop &&
                known.Exception.Matches(prop.Property.ContainingType) &&
                prop.Property.Name is "Message" or "StackTrace" or "InnerException")
            {
                return prop.Property.Name;
            }

            if (node is IInvocationOperation inv &&
                known.Exception.Matches(inv.TargetMethod.ContainingType) &&
                string.Equals(inv.TargetMethod.Name, "ToString", StringComparison.Ordinal))
            {
                return "Exception.ToString()";
            }

            if (node is IInterpolationOperation hole && known.Exception.Matches(hole.Expression.Type))
            {
                return "Exception";
            }

            if (node is ILocalReferenceOperation local)
            {
                if (known.Exception.Matches(local.Type))
                {
                    return local.Local.Name;
                }

                visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
                if (visited.Add(local.Local))
                {
                    foreach (var a in OperationHelpers.AssignmentsOf(localMap, local.Local))
                    {
                        var found = FindExceptionTextReference(block, a, known, localMap, visited);
                        if (found is not null)
                        {
                            return found;
                        }
                    }
                }
            }
        }

        return null;
    }
}
