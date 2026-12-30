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
public sealed class CK0005CodeFromInputAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0005CodeFromInput);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);
        var mappedHandlers = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
        var pending = new List<(IMethodSymbol Method, Location Location, string SinkName)>();
        var gate = new object();

        startContext.RegisterOperationBlockAction(ctx =>
        {
            foreach (var block in ctx.OperationBlocks)
            {
                var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

                foreach (var op in block.DescendantsAndSelf())
                {
                    if (op is IInvocationOperation mapInv)
                    {
                        HttpHelpers.CollectMappedHandler(mapInv, known, mappedHandlers, gate);
                    }

                    if (op is not IInvocationOperation inv || !IsDynamicCodeSink(inv.TargetMethod, known) || inv.Arguments.Length == 0)
                    {
                        continue;
                    }

                    var inputArg = FindInputArgument(inv);
                    if (inputArg is null || OperationHelpers.IsConstantOrLiteral(inputArg, localMap))
                    {
                        continue;
                    }

                    var sym = OperationHelpers.GetReferencedSymbol(inputArg);
                    if (sym is not null && OperationHelpers.IsAllowlistedAtSink(block, sym, inv, localMap))
                    {
                        continue;
                    }

                    if (OperationHelpers.Unwrap(inputArg) is IInterpolatedStringOperation interp &&
                        AllInterpolationsAllowlisted(block, interp, inv, localMap))
                    {
                        continue;
                    }

                    var method = HttpHelpers.EnclosingMethod(inv, ctx.OwningSymbol);
                    var sinkName = $"{inv.TargetMethod.ContainingType.Name}.{inv.TargetMethod.Name}";
                    if (HttpHelpers.IsRequestInput(block, inputArg, method, known, localMap, assumeMethodIsHttpHandler: false))
                    {
                        ctx.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0005CodeFromInput,
                            inv.Syntax.GetLocation(),
                            sinkName));
                    }
                    else if (method is not null &&
                             !HttpHelpers.IsHttpHandlerMethod(method, known) &&
                             HttpHelpers.IsRequestInput(block, inputArg, method, known, localMap, assumeMethodIsHttpHandler: true))
                    {
                        lock (gate)
                        {
                            pending.Add((method, inv.Syntax.GetLocation(), sinkName));
                        }
                    }
                }
            }
        });

        startContext.RegisterCompilationEndAction(endCtx =>
        {
            foreach (var item in pending)
            {
                if (mappedHandlers.Contains(item.Method))
                {
                    endCtx.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0005CodeFromInput,
                        item.Location,
                        item.SinkName));
                }
            }
        });
    }

    private static IOperation? FindInputArgument(IInvocationOperation inv)
    {
        foreach (var arg in inv.Arguments)
        {
            if (arg.Parameter?.Name is "code" or "template" or "source" or "assemblyFile" or "assemblyPath" or "typeName" or "path")
            {
                return arg.Value;
            }
        }

        return OperationHelpers.GetArgument(inv.Arguments, null, 0);
    }

    private static bool AllInterpolationsAllowlisted(
        IOperation block,
        IInterpolatedStringOperation interp,
        IOperation sinkOp,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        foreach (var part in interp.Parts)
        {
            if (part is IInterpolationOperation hole && !OperationHelpers.IsConstantOrLiteral(hole.Expression, localMap))
            {
                var sym = OperationHelpers.GetReferencedSymbol(hole.Expression);
                if (sym is null || !OperationHelpers.IsAllowlistedAtSink(block, sym, sinkOp, localMap))
                {
                    return false;
                }
            }
        }

        return true;
    }

    private static bool IsDynamicCodeSink(IMethodSymbol method, KnownTypes known)
    {
        var type = method.ContainingType;
        var name = method.Name;

        if (known.CSharpScript.IsExactly(type))
        {
            return name is "EvaluateAsync" or "RunAsync" or "Create";
        }

        if (known.Assembly.IsExactly(type))
        {
            return name is "LoadFrom" or "LoadFile" or "Load" or "UnsafeLoadFrom";
        }

        if (known.AssemblyLoadContext.Matches(type))
        {
            return name is "LoadFromAssemblyPath" or "LoadFromAssemblyName";
        }

        if (known.SystemType.IsExactly(type) && string.Equals(name, "GetType", StringComparison.Ordinal))
        {
            return true;
        }

        if (known.TemplateEngine.Matches(type))
        {
            return name is "Parse" or "Compile" or "CompileRenderStringAsync" or "TryParse";
        }

        return false;
    }
}
