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

                    if (IsAllowlisted(block, inputArg, inv, localMap))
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

    /// <summary>A checked name, or a text that is fixed but for checked names.</summary>
    private static bool IsAllowlisted(IOperation block, IOperation value, IOperation sinkOp, Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        bool IsSafe(IOperation part) =>
            OperationHelpers.IsConstantOrLiteral(part, localMap) || IsAllowlisted(block, part, sinkOp, localMap);

        return OperationHelpers.Unwrap(value) switch
        {
            IInterpolatedStringOperation text => text.Parts.OfType<IInterpolationOperation>().All(hole => IsSafe(hole.Expression)),
            IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } sum => IsSafe(sum.LeftOperand) && IsSafe(sum.RightOperand),
            var single => OperationHelpers.GetReferencedSymbol(single) is { } symbol &&
                          OperationHelpers.IsAllowlistedAtSink(block, symbol, sinkOp, localMap),
        };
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
