using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0025PlainHttpAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0025PlainHttp);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(startContext =>
        {
            var known = KnownTypes.For(startContext.Compilation);
            startContext.RegisterOperationAction(ctx => AnalyzeLiteral(ctx, known), OperationKind.Literal);
        });
    }

    private static void AnalyzeLiteral(OperationAnalysisContext context, KnownTypes known)
    {
        var literal = (ILiteralOperation)context.Operation;
        if (!literal.ConstantValue.HasValue || literal.ConstantValue.Value is not string text)
        {
            return;
        }

        if (!text.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !text.StartsWith("ws://", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        if (IsAllowedCleartextUri(text))
        {
            return;
        }

        if (!IsNetworkClientContext(literal, known) ||
            IsOnlyCompared(literal, known))
        {
            return;
        }

        context.ReportDiagnostic(Diagnostic.Create(
            DiagnosticDescriptors.CK0025PlainHttp,
            literal.Syntax.GetLocation(),
            text));
    }

    private static bool IsAllowedCleartextUri(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri))
        {
            return true;
        }

        var host = uri.Host.ToLowerInvariant();
        if (host is "localhost" or "127.0.0.1" or "::1" or "[::1]" or "0.0.0.0")
        {
            return true;
        }

        if (host.EndsWith(".local", StringComparison.Ordinal) ||
            host.EndsWith(".internal", StringComparison.Ordinal) ||
            host.EndsWith(".svc.cluster.local", StringComparison.Ordinal) ||
            host.EndsWith(".localhost", StringComparison.Ordinal) ||
            // No public server ever gets one of these names: https://www.rfc-editor.org/rfc/rfc6761#section-6
            host.EndsWith(".test", StringComparison.Ordinal) ||
            host.EndsWith(".example", StringComparison.Ordinal) ||
            host.EndsWith(".invalid", StringComparison.Ordinal) ||
            // Tor encrypts the whole way to an onion service.
            host.EndsWith(".onion", StringComparison.Ordinal))
        {
            return true;
        }

        // XML / SOAP / W3C namespace URIs are identifiers, not network calls.
        if (host is "www.w3.org" or "schemas.xmlsoap.org" or "schemas.microsoft.com" or "purl.org" or "xmlns.com")
        {
            return true;
        }

        return false;
    }

    /// <summary>
    /// <c>proxy.IsBypassed(new Uri("http://a.net"))</c>, <c>credentials.GetCredential(...)</c> and <c>Assert.Equal(new Uri(...), ...)</c>
    /// look at the address, and send nothing to it.
    /// </summary>
    private static bool IsOnlyCompared(IOperation literal, KnownTypes known)
    {
        var parent = literal.Parent;
        while (parent is IConversionOperation or IArgumentOperation || (parent is IObjectCreationOperation uri && known.Uri.IsExactly(uri.Type)))
        {
            parent = parent.Parent;
        }

        return parent is IInvocationOperation { TargetMethod: var method } &&
               (known.Assertion.IsExactly(method.ContainingType) ||
                (method.Name is "IsBypassed" or "GetCredential" && known.ProxyOrCredentials.Matches(method.ContainingType)));
    }

    private static bool IsNetworkClientContext(IOperation literal, KnownTypes known)
    {
        var parent = literal.Parent;
        while (parent is not null)
        {
            if (parent is IObjectCreationOperation creation &&
                (known.UriOrBuilder.IsExactly(creation.Type) || known.HttpRequestMessage.Matches(creation.Type)))
            {
                return true;
            }

            if (parent is IInvocationOperation inv &&
                (known.NetworkClient.Matches(inv.TargetMethod.ContainingType) || known.Uri.IsExactly(inv.TargetMethod.ContainingType)))
            {
                return true;
            }

            if (parent is ISimpleAssignmentOperation assign &&
                OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop &&
                prop.Property.Name is "BaseAddress" or "RequestUri")
            {
                return true;
            }

            parent = parent.Parent;
        }

        return false;
    }
}
