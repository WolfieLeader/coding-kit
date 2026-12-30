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
public sealed class CK0012PasswordHashAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0012PasswordHash);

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
                if (op is not IInvocationOperation inv || !IsFastHashMethod(inv.TargetMethod, known))
                {
                    continue;
                }

                foreach (var arg in inv.Arguments)
                {
                    var sensitive = FindPasswordOrPasscodeName(block, arg.Value, localMap);
                    if (sensitive is not null)
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0012PasswordHash,
                            inv.Syntax.GetLocation(),
                            $"{inv.TargetMethod.ContainingType.Name}.{inv.TargetMethod.Name}",
                            sensitive));
                        break;
                    }
                }
            }
        }
    }

    private static bool IsFastHashMethod(IMethodSymbol method, KnownTypes known) =>
        method.Name is "HashData" or "HashDataAsync" or "TryHashData" or "ComputeHash" or "ComputeHashAsync" or "TryComputeHash" &&
        (known.FastHash.IsExactly(method.ContainingType) || known.HashAlgorithm.IsExactly(method.ContainingType));

    private static string? FindPasswordOrPasscodeName(
        IOperation block,
        IOperation expr,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<ISymbol>? visited = null)
    {
        foreach (var node in expr.DescendantsAndSelf())
        {
            var name = OperationHelpers.GetSymbolName(node);
            if (name is not null && (SensitiveNames.IsPassword(name) || SensitiveNames.IsShortPasscode(name)))
            {
                return name;
            }

            if (node is ILocalReferenceOperation local)
            {
                visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
                if (visited.Add(local.Local))
                {
                    foreach (var assign in OperationHelpers.AssignmentsOf(localMap, local.Local))
                    {
                        var found = FindPasswordOrPasscodeName(block, assign, localMap, visited);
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
