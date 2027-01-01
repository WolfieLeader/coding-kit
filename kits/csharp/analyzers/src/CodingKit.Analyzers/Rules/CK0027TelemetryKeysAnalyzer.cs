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
public sealed class CK0027TelemetryKeysAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0027TelemetryKeys);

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
            // Two metrics can share one `TagList`.
            var reported = new HashSet<IOperation>();
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv)
                {
                    continue;
                }

                // 1. Span / Activity tags: disallow personal data & secrets (IDs like user.id are allowed on spans).
                if (IsSpanTagMethod(inv.TargetMethod, known) && inv.Arguments.Length >= 1)
                {
                    var keyArg = OperationHelpers.GetArgument(inv.Arguments, "key", 0);
                    var key = OperationHelpers.GetConstantString(keyArg);
                    if (key is not null && SensitiveNames.IsPersonal(key))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0027TelemetryKeys,
                            inv.Syntax.GetLocation(),
                            key,
                            "personal data and secrets must not be placed on trace spans"));
                    }

                    continue;
                }

                // 2. Metric instruments: Counter<T>.Add, Histogram<T>.Record, UpDownCounter<T>.Add.
                if (IsMetricInstrumentMethod(inv.TargetMethod, known))
                {
                    CheckMetricTags(context, block, inv, known, reported);
                }
            }
        }
    }

    private static void CheckMetricTags(
        OperationBlockAnalysisContext context,
        IOperation block,
        IInvocationOperation inv,
        KnownTypes known,
        HashSet<IOperation> reported)
    {
        foreach (var arg in inv.Arguments)
        {
            foreach (var node in TagSources(block, arg.Value, known))
            {
                var arguments = node switch
                {
                    IObjectCreationOperation creation when known.KeyValuePair.IsExactly(creation.Type) => creation.Arguments,
                    IInvocationOperation { TargetMethod.Name: "Add" } add when known.TagList.IsExactly(add.TargetMethod.ContainingType) => add.Arguments,
                    _ => [],
                };
                if (arguments.Length >= 1)
                {
                    var keyArg = OperationHelpers.GetArgument(arguments, "key", 0);
                    var key = OperationHelpers.GetConstantString(keyArg);
                    if (key is not null && SensitiveNames.IsHighCardinalityMetricKey(key) && reported.Add(node))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0027TelemetryKeys,
                            node.Syntax.GetLocation(),
                            key,
                            "high-cardinality IDs and personal data explode metric time series"));
                    }
                }
            }
        }
    }

    /// <summary>The argument itself or, for a <c>TagList</c> in a local, all that the method puts in it.</summary>
    private static IEnumerable<IOperation> TagSources(IOperation block, IOperation argument, KnownTypes known)
    {
        if (OperationHelpers.Unwrap(argument) is not ILocalReferenceOperation { Local: var tags } || !known.TagList.IsExactly(tags.Type))
        {
            return argument.DescendantsAndSelf();
        }

        return OperationHelpers.AssignmentsOf(OperationHelpers.BuildLocalAssignmentMap(block), tags)
            .SelectMany(static value => value.DescendantsAndSelf())
            .Concat(block.DescendantsAndSelf().Where(node =>
                node is IInvocationOperation { Instance: ILocalReferenceOperation target } &&
                SymbolEqualityComparer.Default.Equals(target.Local, tags)));
    }

    private static bool IsSpanTagMethod(IMethodSymbol method, KnownTypes known) =>
        (known.Activity.Matches(method.ContainingType) && method.Name is "SetTag" or "AddTag") ||
        (known.TelemetrySpan.Matches(method.ContainingType) && string.Equals(method.Name, "SetAttribute", StringComparison.Ordinal));

    private static bool IsMetricInstrumentMethod(IMethodSymbol method, KnownTypes known) =>
        known.MetricInstrument.IsExactly(method.ContainingType) && method.Name is "Add" or "Record";
}
