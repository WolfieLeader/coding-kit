using System;
using System.Collections.Immutable;
using System.Linq;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0019SecretAnswerAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0019SecretAnswer);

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
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv || !HttpHelpers.IsHttpResponseMethod(inv.TargetMethod, known) || inv.Arguments.Length == 0)
                {
                    continue;
                }

                // The first argument of `WriteAsync` is the response itself.
                var rawPayload = inv.Arguments.FirstOrDefault(static argument =>
                    argument.Parameter?.Name is "value" or "data" or "content" or "text")?.Value ?? inv.Arguments[0].Value;
                var payload = OperationHelpers.Unwrap(rawPayload);
                var methodName = inv.TargetMethod.Name;

                // 1. Bare secret returned as plain text/content response (e.g. Results.Text(accessToken), Response.WriteAsync(apiKey)).
                // `foreach (var token in model) await response.WriteAsync(token)` sends the words of a text. No other name means that.
                if (methodName is "Text" or "Content" || methodName is "WriteAsync" && payload is not ILocalReferenceOperation { Local: { IsForEach: true, Name: "token" } })
                {
                    var name = OperationHelpers.GetSymbolName(payload);
                    if (name is not null && !SensitiveNames.IsCsrfName(name) && SensitiveNames.IsSecret(name))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0019SecretAnswer,
                            inv.Syntax.GetLocation(),
                            name));
                        continue;
                    }
                }

                // 2. JSON / Ok response carrying an anonymous object, dictionary, or DTO with Password / PasswordHash fields.
                var leakedField = FindPasswordFieldInPayload(payload, known);
                if (leakedField is not null)
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0019SecretAnswer,
                        inv.Syntax.GetLocation(),
                        leakedField));
                }
            }
        }
    }

    private static string? FindPasswordFieldInPayload(IOperation payload, KnownTypes known)
    {
        if (payload is IAnonymousObjectCreationOperation anon)
        {
            foreach (var init in anon.Initializers)
            {
                if (init is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop)
                {
                    if (SensitiveNames.IsPassword(prop.Property.Name) || SensitiveNames.IsPasswordHash(prop.Property.Name))
                    {
                        return prop.Property.Name;
                    }
                }
            }

            return null;
        }

        if (payload is IObjectCreationOperation { Initializer: not null } creation)
        {
            foreach (var init in creation.Initializer.Initializers)
            {
                // Dictionary initializer: new Dictionary<string, string> { ["password"] = ... } or { { "password", ... } }
                if (init is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop)
                {
                    if (prop.Arguments.Length == 1)
                    {
                        var key = OperationHelpers.GetConstantString(prop.Arguments[0].Value);
                        if (key is not null && (SensitiveNames.IsPassword(key) || SensitiveNames.IsPasswordHash(key)))
                        {
                            return key;
                        }
                    }
                    else if (SensitiveNames.IsPassword(prop.Property.Name) || SensitiveNames.IsPasswordHash(prop.Property.Name))
                    {
                        return prop.Property.Name;
                    }
                }
                else if (init is IInvocationOperation addCall &&
                         string.Equals(addCall.TargetMethod.Name, "Add", StringComparison.Ordinal) &&
                         addCall.Arguments.Length >= 2)
                {
                    var key = OperationHelpers.GetConstantString(addCall.Arguments[0].Value);
                    if (key is not null && (SensitiveNames.IsPassword(key) || SensitiveNames.IsPasswordHash(key)))
                    {
                        return key;
                    }
                }
            }
        }

        // Typed DTO returned directly (e.g. Results.Json(user) where User has public string Password without [JsonIgnore]).
        if (payload.Type is INamedTypeSymbol named &&
            named.SpecialType == SpecialType.None &&
            named.ContainingNamespace?.ToDisplayString().StartsWith("System", StringComparison.Ordinal) != true)
        {
            foreach (var member in named.GetMembers())
            {
                if (member is IPropertySymbol prop &&
                    prop.DeclaredAccessibility == Accessibility.Public &&
                    !prop.IsStatic &&
                    !HttpHelpers.IsBool(prop.Type) &&
                    (SensitiveNames.IsPassword(prop.Name) || SensitiveNames.IsPasswordHash(prop.Name)) &&
                    !known.JsonIgnoreAttribute.MatchesAnyAttribute(prop))
                {
                    return $"{named.Name}.{prop.Name}";
                }
            }
        }

        return null;
    }
}
