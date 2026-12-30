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
public sealed class CK0022OwnAddressAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0022OwnAddress);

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
                if (op is IInterpolatedStringOperation interp && StartsWithHttpScheme(interp))
                {
                    var hostSource = FindUncheckedHostInExpression(block, interp, interp, known, localMap);
                    if (hostSource is not null)
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0022OwnAddress,
                            interp.Syntax.GetLocation(),
                            hostSource));
                    }
                }
                else if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin &&
                         bin.Parent is not IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } &&
                         StartsWithHttpSchemeConcat(bin))
                {
                    var hostSource = FindUncheckedHostInExpression(block, bin, bin, known, localMap);
                    if (hostSource is not null)
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0022OwnAddress,
                            bin.Syntax.GetLocation(),
                            hostSource));
                    }
                }
            }
        }
    }

    private static bool StartsWithHttpScheme(IInterpolatedStringOperation interp)
    {
        if (interp.Parts.Length == 0 || interp.Parts[0] is not IInterpolatedStringTextOperation text)
        {
            return false;
        }

        var head = OperationHelpers.GetConstantString(text.Text) ?? string.Empty;
        return head.Equals("https://", StringComparison.OrdinalIgnoreCase) ||
               head.Equals("http://", StringComparison.OrdinalIgnoreCase);
    }

    private static bool StartsWithHttpSchemeConcat(IBinaryOperation bin)
    {
        IOperation cur = bin;
        while (cur is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } b)
        {
            cur = OperationHelpers.Unwrap(b.LeftOperand);
        }

        var head = OperationHelpers.GetConstantString(cur) ?? string.Empty;
        return head.Equals("https://", StringComparison.OrdinalIgnoreCase) ||
               head.Equals("http://", StringComparison.OrdinalIgnoreCase);
    }

    private static string? FindUncheckedHostInExpression(
        IOperation block,
        IOperation expr,
        IOperation sinkOp,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<ISymbol>? visited = null)
    {
        foreach (var node in expr.DescendantsAndSelf())
        {
            if (IsDirectHostRead(node, known, out var sourceName))
            {
                return sourceName;
            }

            if (node is ILocalReferenceOperation local)
            {
                if (OperationHelpers.IsAllowlistedAtUse(block, local.Local, local, sinkOp, localMap))
                {
                    continue;
                }

                visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
                if (!visited.Add(local.Local))
                {
                    continue;
                }

                foreach (var assign in OperationHelpers.AssignmentsOf(localMap, local.Local))
                {
                    var assignedHost = FindUncheckedHostInExpression(block, assign, sinkOp, known, localMap, visited);
                    if (assignedHost is not null)
                    {
                        return assignedHost;
                    }
                }
            }
        }

        return null;
    }

    private static bool IsDirectHostRead(IOperation node, KnownTypes known, out string sourceName)
    {
        sourceName = string.Empty;

        if (node is IPropertyReferenceOperation prop)
        {
            if (string.Equals(prop.Property.Name, "Host", StringComparison.Ordinal) &&
                (known.HttpRequest.Matches(prop.Instance?.Type) || known.HeaderDictionary.Matches(prop.Instance?.Type)))
            {
                sourceName = "Request.Host";
                return true;
            }

            if (prop.Arguments.Length == 1 &&
                prop.Instance is not null &&
                known.HeaderDictionary.Matches(prop.Instance.Type))
            {
                var key = OperationHelpers.GetConstantString(prop.Arguments[0].Value);
                if (key is not null && SensitiveNames.IsHostHeader(key))
                {
                    sourceName = key;
                    return true;
                }
            }
        }

        return false;
    }
}
