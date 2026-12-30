using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Text.RegularExpressions;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0033StaleWriteAnalyzer : DiagnosticAnalyzer
{
    private static readonly Regex SelectRe = new Regex(@"^\s*SELECT\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex UpdateSetRe = new Regex(@"^\s*UPDATE\b[\s\S]*\bSET\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex OptimisticGuardRe = new Regex(@"\bAND\s+(?:version|row_version|etag|revision|balance|quantity|stock|count)\s*=", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0033StaleWrite);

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
            var unlockedReads = new Dictionary<ISymbol, int>(SymbolEqualityComparer.Default);

            // Pass 1: find unlocked SELECT reads into local variables.
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv || !SqlHelpers.IsSqlSinkMethod(inv.TargetMethod, known))
                {
                    continue;
                }

                var sql = FindSqlLiteral(inv, known, localMap);
                if (sql is null || !SelectRe.IsMatch(sql) || SqlHelpers.HasForUpdate(sql))
                {
                    continue;
                }

                var assigned = FindAssignedLocal(inv);
                if (assigned is not null)
                {
                    unlockedReads[assigned] = inv.Syntax.Span.End;
                }
            }

            if (unlockedReads.Count == 0)
            {
                continue;
            }

            // Pass 2: find subsequent UPDATE without optimistic guard that writes arithmetic on the read variable.
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv || !SqlHelpers.IsSqlSinkMethod(inv.TargetMethod, known))
                {
                    continue;
                }

                var sql = FindSqlLiteral(inv, known, localMap);
                if (sql is null || !UpdateSetRe.IsMatch(sql) || OptimisticGuardRe.IsMatch(sql))
                {
                    continue;
                }

                if (PassesArithmeticOfRead(inv, unlockedReads))
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0033StaleWrite,
                        inv.Syntax.GetLocation()));
                }
            }
        }
    }

    private static string? FindSqlLiteral(IInvocationOperation inv, KnownTypes known, Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        foreach (var arg in inv.Arguments)
        {
            var text = SqlHelpers.ResolveSqlText(arg.Value, known, localMap);
            if (text is not null && SqlHelpers.LooksLikeSql(text))
            {
                return text;
            }
        }

        return null;
    }

    private static ILocalSymbol? FindAssignedLocal(IInvocationOperation inv)
    {
        var parent = inv.Parent;
        while (parent is IAwaitOperation or IConversionOperation or IParenthesizedOperation)
        {
            parent = parent.Parent;
        }

        if (parent is IVariableInitializerOperation { Parent: IVariableDeclaratorOperation decl })
        {
            return decl.Symbol;
        }

        return null;
    }

    private static bool PassesArithmeticOfRead(IInvocationOperation inv, Dictionary<ISymbol, int> unlockedReads)
    {
        foreach (var arg in inv.Arguments)
        {
            foreach (var node in arg.Value.DescendantsAndSelf())
            {
                if (node is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add or BinaryOperatorKind.Subtract } bin)
                {
                    if (ReferencesRead(bin.LeftOperand, unlockedReads, inv.Syntax.SpanStart) ||
                        ReferencesRead(bin.RightOperand, unlockedReads, inv.Syntax.SpanStart))
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    private static bool ReferencesRead(IOperation expr, Dictionary<ISymbol, int> unlockedReads, int beforePos)
    {
        foreach (var node in expr.DescendantsAndSelf())
        {
            var sym = OperationHelpers.GetReferencedSymbol(node);
            if (sym is not null && unlockedReads.TryGetValue(sym, out var readEnd) && readEnd < beforePos)
            {
                return true;
            }
        }

        return false;
    }
}
