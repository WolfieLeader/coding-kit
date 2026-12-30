using System;
using System.Collections.Immutable;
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
                    CheckMetricTags(context, inv, known);
                }
            }
        }
    }

    private static void CheckMetricTags(OperationBlockAnalysisContext context, IInvocationOperation inv, KnownTypes known)
    {
        foreach (var arg in inv.Arguments)
        {
            foreach (var node in arg.Value.DescendantsAndSelf())
            {
                if (node is IObjectCreationOperation creation &&
                    known.KeyValuePair.IsExactly(creation.Type) &&
                    creation.Arguments.Length >= 1)
                {
                    var keyArg = OperationHelpers.GetArgument(creation.Arguments, "key", 0);
                    var key = OperationHelpers.GetConstantString(keyArg);
                    if (key is not null && SensitiveNames.IsHighCardinalityMetricKey(key))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0027TelemetryKeys,
                            creation.Syntax.GetLocation(),
                            key,
                            "high-cardinality IDs and personal data explode metric time series"));
                    }
                }
            }
        }
    }

    private static bool IsSpanTagMethod(IMethodSymbol method, KnownTypes known) =>
        (known.Activity.Matches(method.ContainingType) && method.Name is "SetTag" or "AddTag") ||
        (known.TelemetrySpan.Matches(method.ContainingType) && string.Equals(method.Name, "SetAttribute", StringComparison.Ordinal));

    private static bool IsMetricInstrumentMethod(IMethodSymbol method, KnownTypes known) =>
        known.MetricInstrument.IsExactly(method.ContainingType) && method.Name is "Add" or "Record";
}
