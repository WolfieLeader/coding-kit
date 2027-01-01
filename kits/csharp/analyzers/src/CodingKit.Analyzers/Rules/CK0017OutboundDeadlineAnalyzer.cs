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

/// <summary>
/// Flags an <c>HttpClient</c> whose deadline is switched off, unless its class shows that each request ends by itself.
/// A new client has a deadline of 100 seconds: https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclient.timeout.
/// </summary>
[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0017OutboundDeadlineAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0017OutboundDeadline);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(static startContext =>
        {
            var known = KnownTypes.For(startContext.Compilation);
            startContext.RegisterSymbolStartAction(
                typeContext =>
                {
                    var clients = new ClientsOfType(typeContext.Symbol, known);
                    typeContext.RegisterOperationBlockAction(clients.Add);
                    typeContext.RegisterSymbolEndAction(clients.Report);
                },
                SymbolKind.NamedType);
        });
    }

    /// <summary>
    /// The clients of one type. One stays clean when nobody else can get it, it is never handed on, and each of its requests
    /// has a token with a limit in the same function.
    /// </summary>
    private sealed class ClientsOfType(ISymbol type, KnownTypes known)
    {
        private readonly object gate = new();
        private readonly List<(ISymbol? Client, Location Location, string Name)> switchedOff = [];
        private readonly HashSet<ISymbol> limited = new(SymbolEqualityComparer.Default);
        private readonly HashSet<ISymbol> unproven = new(SymbolEqualityComparer.Default);

        public void Add(OperationBlockAnalysisContext context)
        {
            // A nested type can use a private client, and reports its own clients itself.
            var isOwn = SymbolEqualityComparer.Default.Equals(context.OwningSymbol.ContainingType, type);
            lock (gate)
            {
                foreach (var block in context.OperationBlocks)
                {
                    foreach (var op in block.DescendantsAndSelf())
                    {
                        if (op is ISimpleAssignmentOperation assign)
                        {
                            if (isOwn)
                            {
                                AddTimeout(assign);
                            }
                        }
                        else if (op is ILocalReferenceOperation or IFieldReferenceOperation or IPropertyReferenceOperation && known.HttpClient.Matches(op.Type))
                        {
                            AddUse(block, op);
                        }
                    }
                }
            }
        }

        public void Report(SymbolAnalysisContext context)
        {
            foreach (var (client, location, name) in switchedOff)
            {
                var isPrivate = client is ILocalSymbol or { DeclaredAccessibility: Accessibility.Private };
                if (!isPrivate || unproven.Contains(client!) || !limited.Contains(client!))
                {
                    context.ReportDiagnostic(Diagnostic.Create(DiagnosticDescriptors.CK0017OutboundDeadline, location, name));
                }
            }
        }

        private void AddTimeout(ISimpleAssignmentOperation assign)
        {
            if (OperationHelpers.Unwrap(assign.Target) is not IPropertyReferenceOperation { Property.Name: "Timeout" } timeout ||
                !known.HttpClient.Matches(timeout.Property.ContainingType) ||
                !OperationHelpers.IsNonPositiveOrInfiniteTimeSpan(assign.Value, known))
            {
                return;
            }

            if (assign.Parent is IObjectOrCollectionInitializerOperation { Parent: IObjectCreationOperation creation })
            {
                switchedOff.Add((HolderOf(creation), creation.Syntax.GetLocation(), "HttpClient"));
            }
            else
            {
                switchedOff.Add((OperationHelpers.GetReferencedSymbol(timeout.Instance), assign.Syntax.GetLocation(), "HttpClient.Timeout"));
            }
        }

        private static ISymbol? HolderOf(IOperation creation)
        {
            var parent = creation.Parent;
            while (parent is IConversionOperation or IParenthesizedOperation)
            {
                parent = parent.Parent;
            }

            return parent switch
            {
                IVariableInitializerOperation { Parent: IVariableDeclaratorOperation declared } => declared.Symbol,
                IFieldInitializerOperation field => field.InitializedFields[0],
                IPropertyInitializerOperation property => property.InitializedProperties[0],
                ISimpleAssignmentOperation assign => OperationHelpers.GetReferencedSymbol(assign.Target),
                _ => null,
            };
        }

        private void AddUse(IOperation block, IOperation client)
        {
            // `client.GetFromJsonAsync<Order>(url)` is an extension, so the client is its first argument.
            var user = client.Parent is IArgumentOperation argument ? argument.Parent : client.Parent;
            if (user is ISimpleAssignmentOperation assign && assign.Target == client ||
                user is IPropertyReferenceOperation or IInvocationOperation { TargetMethod.Name: "CancelPendingRequests" or "Dispose" })
            {
                return;
            }

            // Each other call of a client is a request: `GetFromJsonAsAsyncEnumerable` is one too.
            var request = user is IInvocationOperation call && known.NetworkClient.Matches(call.TargetMethod.ContainingType) ? call : null;

            var token = request?.Arguments.FirstOrDefault(given => known.CancellationToken.IsExactly(given.Parameter?.Type))?.Value;
            (token is not null && HasLimit(block, token) ? limited : unproven).Add(OperationHelpers.GetReferencedSymbol(client)!);
        }

        /// <summary>
        /// <c>using var source = new CancellationTokenSource(limit)</c>, or <c>source.CancelAfter(limit)</c>, always before the
        /// request and with nothing after it that lifts the limit. The token of a caller, of a visitor or of a field can wait
        /// as long as the server.
        /// </summary>
        private bool HasLimit(IOperation block, IOperation token)
        {
            if (OperationHelpers.Unwrap(token) is not IPropertyReferenceOperation { Property.Name: "Token", Instance: ILocalReferenceOperation { Local: var source } })
            {
                return false;
            }

            var hasLimit = false;
            foreach (var op in block.Descendants().Where(op => OperationHelpers.IsBefore(op, token)))
            {
                var (isSet, limit) = FindNewLimit(op, source);
                if (!isSet)
                {
                    continue;
                }

                if (limit is null || !OperationHelpers.IsTimeLimit(limit, known))
                {
                    hasLimit = false;
                }
                else if (OperationHelpers.AlwaysRunsBefore(op, source, token))
                {
                    hasLimit = true;
                }
            }

            return hasLimit;
        }

        /// <summary>Whether an operation gives the source another limit, and which one. A new source without a limit has none.</summary>
        private static (bool IsSet, IOperation? Limit) FindNewLimit(IOperation op, ILocalSymbol source)
        {
            bool IsSource(ISymbol? symbol) => SymbolEqualityComparer.Default.Equals(symbol, source);

            return op switch
            {
                IVariableDeclaratorOperation { Initializer.Value: { } value } declared when IsSource(declared.Symbol) => (true, LimitOf(value)),
                ISimpleAssignmentOperation assign when IsSource(OperationHelpers.GetReferencedSymbol(assign.Target)) => (true, LimitOf(assign.Value)),
                IInvocationOperation { TargetMethod.Name: "CancelAfter" } cancel when IsSource(OperationHelpers.GetReferencedSymbol(cancel.Instance)) =>
                    (true, cancel.Arguments[0].Value),
                _ => default,
            };
        }

        private static IOperation? LimitOf(IOperation source) =>
            OperationHelpers.Unwrap(source) is IObjectCreationOperation { Arguments: { Length: > 0 } arguments } ? arguments[0].Value : null;
    }
}
