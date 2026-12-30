using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0034PooledSessionAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0034PooledSession);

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
                if (op is IInvocationOperation inv && SqlHelpers.IsSqlSinkMethod(inv.TargetMethod, known))
                {
                    var sqlArg = FindSqlCommandArgument(inv);
                    if (sqlArg is null)
                    {
                        continue;
                    }

                    var sql = SqlHelpers.ResolveSqlText(sqlArg, known, localMap);
                    if (sql is not null)
                    {
                        var found = SqlHelpers.FindPooledSessionStatement(sql);
                        if (found is not null)
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0034PooledSession,
                                inv.Syntax.GetLocation(),
                                found));
                        }
                    }
                }
                else if (op is ISimpleAssignmentOperation assign &&
                         OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "CommandText" } text &&
                         known.DbCommand.Matches(text.Property.ContainingType))
                {
                    var sql = SqlHelpers.ResolveSqlText(assign.Value, known, localMap);
                    if (sql is not null)
                    {
                        var found = SqlHelpers.FindPooledSessionStatement(sql);
                        if (found is not null)
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0034PooledSession,
                                assign.Syntax.GetLocation(),
                                found));
                        }
                    }
                }
            }
        }
    }

    private static IOperation? FindSqlCommandArgument(IInvocationOperation inv)
    {
        foreach (var arg in inv.Arguments)
        {
            if (arg.Parameter?.Name is "sql" or "commandText" or "query" or "cmdText")
            {
                return arg.Value;
            }
        }

        foreach (var arg in inv.Arguments)
        {
            if (!arg.IsImplicit && arg.Parameter?.Type.SpecialType == SpecialType.System_String)
            {
                return arg.Value;
            }
        }

        return null;
    }
}
