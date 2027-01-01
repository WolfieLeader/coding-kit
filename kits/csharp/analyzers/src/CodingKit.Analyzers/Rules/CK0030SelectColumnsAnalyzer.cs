using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0030SelectColumnsAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0030SelectColumns);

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
            var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is IInvocationOperation inv && SqlHelpers.IsSqlSinkMethod(inv.TargetMethod, known))
                {
                    foreach (var arg in inv.Arguments)
                    {
                        if (known.CommandDefinition.IsExactly(arg.Value.Type))
                        {
                            continue;
                        }

                        var sql = SqlHelpers.ResolveSqlText(arg.Value, known, localMap);
                        if (sql is not null && SqlHelpers.HasWildcardColumn(sql) && !(inv.TargetMethod.Name.StartsWith("FromSql", StringComparison.Ordinal) && SqlHelpers.ReadsOneTable(sql)))
                        {
                            Report(context, inv, sql, known);
                            break;
                        }
                    }
                }
                else if (op is IObjectCreationOperation creation && (known.DbCommand.Matches(creation.Type) || known.CommandDefinition.IsExactly(creation.Type)))
                {
                    var sqlArg = OperationHelpers.GetArgument(creation.Arguments, "commandText", 0)
                        ?? OperationHelpers.GetArgument(creation.Arguments, "cmdText", 0);
                    if (sqlArg is not null)
                    {
                        var sql = SqlHelpers.ResolveSqlText(sqlArg, known, localMap);
                        if (sql is not null && SqlHelpers.HasWildcardColumn(sql))
                        {
                            Report(context, creation, sql, known);
                        }
                    }
                }
                else if (op is ISimpleAssignmentOperation assign &&
                         OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "CommandText" } text &&
                         known.DbCommand.Matches(text.Property.ContainingType))
                {
                    var sql = SqlHelpers.ResolveSqlText(assign.Value, known, localMap);
                    if (sql is not null && SqlHelpers.HasWildcardColumn(sql))
                    {
                        Report(context, assign, sql, known);
                    }
                }
            }
        }
    }

    // A test reads back what it wrote, often from a temporary table, so `SELECT *` there fetches nothing extra.
    private static void Report(OperationBlockAnalysisContext context, IOperation query, string sql, KnownTypes known)
    {
        if (!OperationHelpers.IsTestCode(context.OwningSymbol, context.Compilation, known))
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0030SelectColumns,
                query.Syntax.GetLocation(),
                sql.Trim()));
        }
    }
}
