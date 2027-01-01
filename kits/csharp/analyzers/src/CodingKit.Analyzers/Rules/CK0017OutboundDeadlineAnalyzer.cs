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
            if (user is ISimpleAssignmentOperation assign && assign.Target == client || user is IPropertyReferenceOperation)
            {
                return;
            }

            var isCall = user is IInvocationOperation call && known.NetworkClient.Matches(call.TargetMethod.ContainingType);
            var request = isCall ? (IInvocationOperation)user! : null;
            if (request is not null && !(request.TargetMethod.Name is "Send" || request.TargetMethod.Name.EndsWith("Async", StringComparison.Ordinal)))
            {
                return;
            }

            var token = request?.Arguments.FirstOrDefault(given => known.CancellationToken.IsExactly(given.Parameter?.Type))?.Value;
            (token is not null && HasLimit(block, token) ? limited : unproven).Add(OperationHelpers.GetReferencedSymbol(client)!);
        }

        /// <summary>
        /// <c>using var source = new CancellationTokenSource(limit)</c>, or <c>source.CancelAfter(limit)</c> in no branch. The
        /// token of a caller, of a visitor or of a field can wait as long as the server.
        /// </summary>
        private bool HasLimit(IOperation block, IOperation token) =>
            OperationHelpers.Unwrap(token) is IPropertyReferenceOperation { Property.Name: "Token", Instance: ILocalReferenceOperation { Local: var source } } &&
            block.Descendants().Any(op => op switch
            {
                IVariableDeclaratorOperation { Initializer.Value: { } value } declared =>
                    SymbolEqualityComparer.Default.Equals(declared.Symbol, source) &&
                    OperationHelpers.Unwrap(value) is IObjectCreationOperation { Arguments: { Length: > 0 } limit } &&
                    Ends(limit[0].Value),
                IInvocationOperation { TargetMethod.Name: "CancelAfter", Instance: ILocalReferenceOperation target } cancel =>
                    SymbolEqualityComparer.Default.Equals(target.Local, source) && Ends(cancel.Arguments[0].Value) && !IsInBranch(cancel),
                _ => false,
            });

        private bool Ends(IOperation limit) =>
            limit.ConstantValue is not { HasValue: true, Value: <= 0 } && !OperationHelpers.IsNonPositiveOrInfiniteTimeSpan(limit, known);

        private static bool IsInBranch(IOperation op)
        {
            while (op.Parent is { } parent and not IAnonymousFunctionOperation)
            {
                if (parent is IConditionalOperation or ISwitchCaseOperation)
                {
                    return true;
                }

                op = parent;
            }

            return false;
        }
    }
}
