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
public sealed class CK0031WriteNeedsWhereAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0031WriteNeedsWhere);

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
                // 1. EF Core bulk write: DbSet.ExecuteDelete*() / ExecuteUpdate*() without an unconditional .Where(...).
                // Helpers receiving an already-filtered IQueryable<T> parameter do not root at DbSet<T> and are exempted.
                if (op is IInvocationOperation inv &&
                    inv.TargetMethod.Name is "ExecuteDelete" or "ExecuteDeleteAsync" or "ExecuteUpdate" or "ExecuteUpdateAsync" &&
                    known.EfBulkWrite.IsExactly(inv.TargetMethod.ContainingType))
                {
                    var source = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
                    if (source is not null && IsWholeTable(source, known, localMap, []))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0031WriteNeedsWhere,
                            inv.Syntax.GetLocation(),
                            inv.TargetMethod.Name));
                    }

                    continue;
                }

                // 2. Raw SQL UPDATE / DELETE without WHERE in Dapper / ADO.NET / Npgsql / EF Core ExecuteSqlAsync.
                if (op is IInvocationOperation sqlInv && SqlHelpers.IsSqlSinkMethod(sqlInv.TargetMethod, known))
                {
                    foreach (var arg in sqlInv.Arguments)
                    {
                        // CommandDefinition is inspected at its own creation site so inline calls report once.
                        if (known.CommandDefinition.IsExactly(arg.Value.Type))
                        {
                            continue;
                        }

                        var sql = SqlHelpers.ResolveSqlText(arg.Value, known, localMap);
                        if (sql is not null && SqlHelpers.IsUnfilteredWrite(sql))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0031WriteNeedsWhere,
                                sqlInv.Syntax.GetLocation(),
                                sqlInv.TargetMethod.Name));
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
                        if (sql is not null && SqlHelpers.IsUnfilteredWrite(sql))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0031WriteNeedsWhere,
                                creation.Syntax.GetLocation(),
                                creation.Type?.Name ?? "Command"));
                        }
                    }
                }
                else if (op is ISimpleAssignmentOperation assign &&
                         OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "CommandText" } text &&
                         known.DbCommand.Matches(text.Property.ContainingType))
                {
                    var sql = SqlHelpers.ResolveSqlText(assign.Value, known, localMap);
                    if (sql is not null && SqlHelpers.IsUnfilteredWrite(sql))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0031WriteNeedsWhere,
                            assign.Syntax.GetLocation(),
                            "CommandText"));
                    }
                }
            }
        }
    }

    /// <summary>
    /// True when a <c>DbSet</c> can reach the write with no <c>Where</c> on the way. A local counts with each value that
    /// it can still hold there:
    ///   var q = db.Users.Where(...); q = q.OrderBy(...); await q.ExecuteDeleteAsync();       -> clean
    ///   var q = db.Users.Where(...); q = db.Users; await q.ExecuteDeleteAsync();             -> reported (filter lost)
    ///   var q = db.Users; if (name != null) q = q.Where(...); await q.ExecuteDeleteAsync();  -> reported (filter optional)
    /// Each step looks only at earlier assignments, so it ends, and <paramref name="seen"/> keeps it linear.
    /// </summary>
    private static bool IsWholeTable(
        IOperation expr,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        Dictionary<IOperation, bool> seen)
    {
        var cur = OperationHelpers.Unwrap(expr);
        while (!known.DbSet.Matches(cur.Type))
        {
            if (cur is ILocalReferenceOperation local)
            {
                return OperationHelpers.ReachingAssignments(localMap, local.Local, cur).Any(value =>
                {
                    if (!seen.TryGetValue(value, out var isWhole))
                    {
                        isWhole = IsWholeTable(value, known, localMap, seen);
                        seen[value] = isWhole;
                    }

                    return isWhole;
                });
            }

            if (cur is not IInvocationOperation inv || string.Equals(inv.TargetMethod.Name, "Where", StringComparison.Ordinal))
            {
                return false;
            }

            var next = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
            if (next is null)
            {
                return false;
            }

            cur = OperationHelpers.Unwrap(next);
        }

        return true;
    }
}
