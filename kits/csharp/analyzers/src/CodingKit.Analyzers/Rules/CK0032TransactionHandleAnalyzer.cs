using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

/// <summary>
/// Flags database operations that bypass an active transaction:
/// <list type="bullet">
///   <item>Opening a separate pooled connection or command from a <c>DbDataSource</c>/<c>NpgsqlDataSource</c> while a transaction is active.</item>
///   <item>Calling Dapper <c>Execute*</c>/<c>Query*</c> on the outer <c>DbConnection</c> without passing the active transaction handle.</item>
///   <item>Creating an ADO.NET command on the outer connection without assigning <c>cmd.Transaction = tx</c>.</item>
/// </list>
/// A connection whose commands always join its own transaction, such as <c>NpgsqlConnection</c>, only has the first problem.
/// </summary>
[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0032TransactionHandleAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0032TransactionHandle);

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
            var txScopes = CollectTransactionScopes(block);
            if (txScopes.Count == 0)
            {
                continue;
            }

            var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv)
                {
                    continue;
                }

                var pos = inv.Syntax.SpanStart;
                var receiver = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
                // Dapper takes an IDbConnection, so unwrap the conversion to see which provider it really is.
                var receiverType = (receiver is null ? null : OperationHelpers.Unwrap(receiver).Type) ?? inv.TargetMethod.ContainingType;

                foreach (var scope in txScopes)
                {
                    if (pos <= scope.StartPos || pos >= scope.EndPos)
                    {
                        continue;
                    }

                    // 1. Real pool leak: calling DbDataSource / NpgsqlDataSource (CreateCommand, CreateDbCommand,
                    //    OpenConnection, OpenConnectionAsync, or query/execute) inside an active transaction opens
                    //    a separate pooled connection outside the transaction.
                    if (IsDataSourcePoolLeak(inv, receiverType, known))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0032TransactionHandle,
                            inv.Syntax.GetLocation(),
                            $"{receiverType.Name}.{inv.TargetMethod.Name}"));
                        break;
                    }

                    var receiverSym = OperationHelpers.GetReferencedSymbol(receiver);
                    if (receiverSym is null ||
                        !SymbolEqualityComparer.Default.Equals(receiverSym, scope.OuterHandle) ||
                        known.ConnectionScopedTransaction.Matches(receiverType))
                    {
                        continue;
                    }

                    // 2. Dapper call on the outer connection without the transaction (directly or via CommandDefinition).
                    if (SqlHelpers.IsDapperSinkMethod(inv.TargetMethod, known))
                    {
                        if (!PassesTransaction(inv, known, scope.TxSymbol, localMap))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0032TransactionHandle,
                                inv.Syntax.GetLocation(),
                                inv.TargetMethod.Name));
                        }

                        break;
                    }

                    // 3. ADO.NET command that never gets its Transaction. SqlClient and MySqlConnector refuse to run it.
                    if (inv.TargetMethod.Name is "CreateCommand" or "CreateDbCommand")
                    {
                        var cmdLocal = FindAssignedLocal(inv);
                        if (!PassesTransaction(inv, known, scope.TxSymbol, localMap) &&
                            (cmdLocal is null || !CommandAssignsTransaction(block, cmdLocal, scope.TxSymbol)))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0032TransactionHandle,
                                inv.Syntax.GetLocation(),
                                inv.TargetMethod.Name));
                        }

                        break;
                    }
                }
            }
        }
    }

    private static bool IsDataSourcePoolLeak(IInvocationOperation inv, ITypeSymbol receiverType, KnownTypes known)
    {
        if (!known.DbDataSource.Matches(receiverType))
        {
            return false;
        }

        var name = inv.TargetMethod.Name;
        return name is "CreateCommand" or "CreateDbCommand" or "OpenConnection" or "OpenConnectionAsync" or "CreateConnection"
            || name.StartsWith("Query", StringComparison.Ordinal)
            || name.StartsWith("Execute", StringComparison.Ordinal);
    }

    private static bool CommandAssignsTransaction(IOperation block, ILocalSymbol cmdLocal, ILocalSymbol txSym)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is ISimpleAssignmentOperation assign &&
                OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "Transaction" } prop &&
                prop.Instance is not null &&
                SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(prop.Instance), cmdLocal) &&
                SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(assign.Value), txSym))
            {
                return true;
            }
        }

        return false;
    }

    private static List<TxScope> CollectTransactionScopes(IOperation block)
    {
        var scopes = new List<TxScope>();

        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IInvocationOperation inv &&
                inv.TargetMethod.Name is "BeginTransaction" or "BeginTransactionAsync")
            {
                var outerSym = OperationHelpers.GetReferencedSymbol(inv.Instance);
                var txSym = FindAssignedLocal(inv);
                if (outerSym is not null && txSym is not null)
                {
                    var endPos = FindTxEndPosition(block, txSym, inv.Syntax.Span.End);
                    scopes.Add(new TxScope(txSym, outerSym, inv.Syntax.Span.End, endPos));
                }
            }
        }

        return scopes;
    }

    private static ILocalSymbol? FindAssignedLocal(IInvocationOperation call)
    {
        var parent = call.Parent;
        while (parent is IAwaitOperation or IConversionOperation or IParenthesizedOperation)
        {
            parent = parent.Parent;
        }

        if (parent is IVariableInitializerOperation { Parent: IVariableDeclaratorOperation decl })
        {
            return decl.Symbol;
        }

        if (parent is ISimpleAssignmentOperation assign &&
            OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation lref)
        {
            return lref.Local;
        }

        return null;
    }

    private static int FindTxEndPosition(IOperation block, ILocalSymbol txSym, int startPos)
    {
        var endPos = int.MaxValue;
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op.Syntax.SpanStart <= startPos)
            {
                continue;
            }

            if (op is IInvocationOperation inv &&
                inv.TargetMethod.Name is "Commit" or "CommitAsync" or "Rollback" or "RollbackAsync" or "Dispose" or "DisposeAsync" &&
                SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(inv.Instance), txSym))
            {
                if (inv.Syntax.SpanStart < endPos)
                {
                    endPos = inv.Syntax.SpanStart;
                }
            }
        }

        return endPos;
    }

    private static bool PassesTransaction(
        IInvocationOperation inv,
        KnownTypes known,
        ILocalSymbol txSym,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        foreach (var arg in inv.Arguments)
        {
            if (arg.IsImplicit)
            {
                continue;
            }

            var u = OperationHelpers.Unwrap(arg.Value);
            var sym = OperationHelpers.GetReferencedSymbol(u);
            if (sym is not null && SymbolEqualityComparer.Default.Equals(sym, txSym))
            {
                return true;
            }

            // CommandDefinition carrying transaction: tx
            if (CommandDefinitionCarriesTx(u, known, txSym, localMap))
            {
                return true;
            }
        }

        return false;
    }

    private static bool CommandDefinitionCarriesTx(
        IOperation expr,
        KnownTypes known,
        ILocalSymbol txSym,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        if (expr is IObjectCreationOperation creation &&
            known.CommandDefinition.IsExactly(creation.Type))
        {
            var txArg = OperationHelpers.GetArgument(creation.Arguments, "transaction", 2);
            return txArg is not null && SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(txArg), txSym);
        }

        if (expr is ILocalReferenceOperation local &&
            known.CommandDefinition.IsExactly(local.Type))
        {
            foreach (var a in OperationHelpers.AssignmentsOf(localMap, local.Local))
            {
                if (CommandDefinitionCarriesTx(OperationHelpers.Unwrap(a), known, txSym, localMap))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private readonly struct TxScope(ILocalSymbol txSymbol, ISymbol outerHandle, int startPos, int endPos)
    {
        public ILocalSymbol TxSymbol { get; } = txSymbol;
        public ISymbol OuterHandle { get; } = outerHandle;
        public int StartPos { get; } = startPos;
        public int EndPos { get; } = endPos;
    }
}
