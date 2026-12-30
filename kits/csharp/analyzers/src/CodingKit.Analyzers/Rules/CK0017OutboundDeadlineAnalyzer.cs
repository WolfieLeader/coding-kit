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
public sealed class CK0017OutboundDeadlineAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0017OutboundDeadline);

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
        foreach (var block in context.OperationBlocks)
        {
            // Collect locals whose Timeout property is assigned in this block in a single O(N) pass.
            var localsWithTimeout = new HashSet<ILocalSymbol>(SymbolEqualityComparer.Default);
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is ISimpleAssignmentOperation assign &&
                    assign.Parent is not IObjectOrCollectionInitializerOperation &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "Timeout" } prop &&
                    prop.Instance is not null &&
                    OperationHelpers.Unwrap(prop.Instance) is ILocalReferenceOperation lref)
                {
                    localsWithTimeout.Add(lref.Local);
                }
            }

            foreach (var op in block.DescendantsAndSelf())
            {
                // 1. Explicit infinite or non-positive HttpClient.Timeout assignment (outside object initializer).
                if (op is ISimpleAssignmentOperation assign &&
                    assign.Parent is not IObjectOrCollectionInitializerOperation &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop &&
                    string.Equals(prop.Property.Name, "Timeout", StringComparison.Ordinal) &&
                    known.HttpClient.Matches(prop.Property.ContainingType) &&
                    OperationHelpers.IsNonPositiveOrInfiniteTimeSpan(assign.Value, known))
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0017OutboundDeadline,
                        assign.Syntax.GetLocation(),
                        "HttpClient.Timeout"));
                }

                // 2. new HttpClient() without explicit Timeout set in initializer or in the same block.
                if (op is IObjectCreationOperation creation && known.HttpClient.Matches(creation.Type))
                {
                    if (HasTimeoutInInitializer(creation, known, out var initInfinite))
                    {
                        if (initInfinite)
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0017OutboundDeadline,
                                creation.Syntax.GetLocation(),
                                "HttpClient"));
                        }

                        continue;
                    }

                    var assignedLocal = FindAssignedLocal(creation);
                    if (assignedLocal is null || !localsWithTimeout.Contains(assignedLocal))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0017OutboundDeadline,
                            creation.Syntax.GetLocation(),
                            "HttpClient"));
                    }
                }
            }
        }
    }

    private static bool HasTimeoutInInitializer(IObjectCreationOperation creation, KnownTypes known, out bool isInfinite)
    {
        isInfinite = false;
        if (creation.Initializer is null)
        {
            return false;
        }

        foreach (var init in creation.Initializer.Initializers)
        {
            if (init is ISimpleAssignmentOperation assign &&
                OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "Timeout" })
            {
                isInfinite = OperationHelpers.IsNonPositiveOrInfiniteTimeSpan(assign.Value, known);
                return true;
            }
        }

        return false;
    }

    private static ILocalSymbol? FindAssignedLocal(IObjectCreationOperation creation)
    {
        var parent = creation.Parent;
        while (parent is IConversionOperation or IParenthesizedOperation)
        {
            parent = parent.Parent;
        }

        if (parent is IVariableInitializerOperation { Parent: IVariableDeclaratorOperation decl })
        {
            return decl.Symbol;
        }

        if (parent is ISimpleAssignmentOperation assign &&
            OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation lref)
        {
            return lref.Local;
        }

        return null;
    }
}
