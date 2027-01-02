using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using System.Text.RegularExpressions;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0013SafeLogsAnalyzer : DiagnosticAnalyzer
{
    private static readonly Regex PlaceholderRe = new Regex(@"\{[@$]?([A-Za-z0-9_.-]+)(?:[:][^}]*)?\}", RegexOptions.Compiled);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0013SafeLogs);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);
        var secretTypeCache = new ConcurrentDictionary<INamedTypeSymbol, bool>(SymbolEqualityComparer.Default);

        startContext.RegisterOperationBlockAction(ctx => AnalyzeBlock(ctx, known, secretTypeCache));
    }

    private static void AnalyzeBlock(
        OperationBlockAnalysisContext context,
        KnownTypes known,
        ConcurrentDictionary<INamedTypeSymbol, bool> secretTypeCache)
    {
        foreach (var block in context.OperationBlocks)
        {
            // Single O(N) pass to classify sensitive locals (headers / body / env) once per block.
            var sensitiveLocals = CollectSensitiveLocals(block, known);
            var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv || !IsLogCall(inv.TargetMethod, known))
                {
                    continue;
                }

                CheckLogInvocation(context, inv, known, sensitiveLocals, localMap, secretTypeCache);
            }
        }
    }

    private static Dictionary<ILocalSymbol, string> CollectSensitiveLocals(IOperation block, KnownTypes known)
    {
        var result = new Dictionary<ILocalSymbol, string>(SymbolEqualityComparer.Default);

        void Classify(ILocalSymbol local, IOperation value)
        {
            if (result.ContainsKey(local))
            {
                return;
            }

            var u = OperationHelpers.Unwrap(value);
            if (IsRawHeaders(u, known))
            {
                result[local] = "Request.Headers";
            }
            else if (IsEnvironmentVariables(u, known))
            {
                result[local] = "Environment.GetEnvironmentVariables()";
            }
            else if (IsRequestBodyRead(u, known))
            {
                result[local] = "Request.Body";
            }
        }

        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IVariableDeclaratorOperation { Initializer: not null } decl)
            {
                Classify(decl.Symbol, decl.Initializer.Value);
            }
            else if (op is ISimpleAssignmentOperation assign &&
                     OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation localRef)
            {
                Classify(localRef.Local, assign.Value);
            }
        }

        return result;
    }

    private static bool IsLogCall(IMethodSymbol method, KnownTypes known) =>
        (known.Logger.IsExactly(method.ContainingType) &&
         method.Name is "Log" or "LogTrace" or "LogDebug" or "LogInformation" or "LogWarning" or "LogError" or "LogCritical") ||
        known.LoggerMessageAttribute.MatchesAnyAttribute(method);

    private static void CheckLogInvocation(
        OperationBlockAnalysisContext context,
        IInvocationOperation inv,
        KnownTypes known,
        Dictionary<ILocalSymbol, string> sensitiveLocals,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        ConcurrentDictionary<INamedTypeSymbol, bool> secretTypeCache)
    {
        var templatePlaceholders = ExtractTemplatePlaceholders(inv);
        var valueArgs = CollectLogValueArguments(inv, known);

        for (var i = 0; i < valueArgs.Count; i++)
        {
            var argOp = OperationHelpers.Unwrap(valueArgs[i]);
            var placeholder = i < templatePlaceholders.Count ? templatePlaceholders[i] : null;

            if (IsSafeRedactedOrMetadataValue(argOp) || HttpHelpers.IsBool(argOp.Type))
            {
                continue;
            }

            var badReason = InspectLoggedValue(argOp, placeholder, known, sensitiveLocals, localMap, secretTypeCache);
            if (badReason is not null)
            {
                context.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0013SafeLogs,
                    inv.Syntax.GetLocation(),
                    inv.TargetMethod.Name,
                    badReason));
                return;
            }
        }
    }

    private static List<string> ExtractTemplatePlaceholders(IInvocationOperation inv)
    {
        var names = new List<string>();
        foreach (var arg in inv.Arguments)
        {
            if (arg.Parameter?.Type.SpecialType == SpecialType.System_String)
            {
                var template = OperationHelpers.GetConstantString(arg.Value);
                if (template is not null)
                {
                    foreach (Match m in PlaceholderRe.Matches(template))
                    {
                        names.Add(m.Groups[1].Value);
                    }

                    break;
                }
            }
        }

        return names;
    }

    private static List<IOperation> CollectLogValueArguments(IInvocationOperation inv, KnownTypes known)
    {
        var result = new List<IOperation>();
        var skippedMessage = false;

        foreach (var arg in inv.Arguments)
        {
            var p = arg.Parameter;
            if (p is null)
            {
                continue;
            }

            if (known.LogMetadata.Matches(p.Type))
            {
                continue;
            }

            if (!skippedMessage && p.Type.SpecialType == SpecialType.System_String &&
                p.Name is "message" or "messageTemplate")
            {
                skippedMessage = true;
                continue;
            }

            if (p.IsParams && OperationHelpers.Unwrap(arg.Value) is IArrayCreationOperation { Initializer: not null } arr)
            {
                foreach (var elem in arr.Initializer.ElementValues)
                {
                    result.Add(elem);
                }

                continue;
            }

            result.Add(arg.Value);
        }

        return result;
    }

    private static bool IsSafeRedactedOrMetadataValue(IOperation op)
    {
        if (op.ConstantValue.HasValue)
        {
            return true;
        }

        if (op is IPropertyReferenceOperation prop &&
            prop.Property.Name is "Length" or "Count" or "Name" or "Domain")
        {
            return true;
        }

        if (op is IInvocationOperation inv)
        {
            var n = inv.TargetMethod.Name.ToLowerInvariant();
            if (n.Contains("hash") || n.Contains("redact") || n.Contains("mask") || n.Contains("sanitize"))
            {
                return true;
            }
        }

        return false;
    }

    private static string? InspectLoggedValue(
        IOperation op,
        string? placeholder,
        KnownTypes known,
        Dictionary<ILocalSymbol, string> sensitiveLocals,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        ConcurrentDictionary<INamedTypeSymbol, bool> secretTypeCache)
    {
        if (IsRawHeaders(op, known))
        {
            return "Request.Headers";
        }

        if (known.RequestCookies.Matches(op.Type))
        {
            return "Request.Cookies";
        }

        if (IsFullUrlOrQuery(op, known))
        {
            return "Request URL/Query";
        }

        if (IsEnvironmentVariables(op, known))
        {
            return "Environment.GetEnvironmentVariables()";
        }

        if (IsSensitiveHeaderRead(op, known, out var headerName))
        {
            return headerName;
        }

        if (GetSecretKey(op, known) is { } secretKey)
        {
            return secretKey;
        }

        if (placeholder is not null && SensitiveNames.IsSecret(placeholder))
        {
            return placeholder;
        }

        var symName = OperationHelpers.GetSymbolName(op);
        if (symName is not null && !IsNumericCountType(op.Type) && (SensitiveNames.IsSecret(symName) || (!HttpHelpers.HoldsNoText(op.Type, known) && NamesSecret(symName))))
        {
            return symName;
        }

        foreach (var type in LoggedTypes(op.Type, known))
        {
            if (secretTypeCache.GetOrAdd(type, type => HasUnredactedSecretProperty(type, known)))
            {
                return type.Name;
            }
        }

        if (op is not ILocalReferenceOperation local)
        {
            return null;
        }

        if (sensitiveLocals.TryGetValue(local.Local, out var localReason))
        {
            return localReason;
        }

        // `var text = password;` is the password still, until something else goes into `text`.
        return local.Type?.SpecialType != SpecialType.System_String
            ? null
            : OperationHelpers.ReachingAssignments(localMap, local.Local, local)
                .Select(static value => OperationHelpers.GetSymbolName(value))
                .FirstOrDefault(static name => name is not null && NamesSecret(name));
    }

    /// <summary>A secret, a one-time code, the hash of a password, or a key as PEM text.</summary>
    private static bool NamesSecret(string name) =>
        SensitiveNames.IsSecretOrPasscode(name) ||
        (name.EndsWith("Pem", StringComparison.Ordinal) && SensitiveNames.IsSecret(name.Substring(0, name.Length - 3)));

    /// <summary>The logger writes each element of a list, and each value of a dictionary, so their type counts too.</summary>
    private static IEnumerable<INamedTypeSymbol> LoggedTypes(ITypeSymbol? type, KnownTypes known)
    {
        IEnumerable<INamedTypeSymbol> lists = type?.AllInterfaces ?? [];
        if (type is INamedTypeSymbol named)
        {
            yield return named;
            lists = lists.Prepend(named);
        }

        foreach (var list in lists)
        {
            if (list.OriginalDefinition.SpecialType == SpecialType.System_Collections_Generic_IEnumerable_T && list.TypeArguments[0] is INamedTypeSymbol element)
            {
                yield return known.KeyValuePair.IsExactly(element) && element.TypeArguments[1] is INamedTypeSymbol value ? value : element;
            }
        }
    }

    /// <summary>The key of <c>r.Cookies["session"]</c> or of <c>fields["token"]</c> in a dictionary.</summary>
    private static string? GetSecretKey(IOperation op, KnownTypes known)
    {
        if (op is not IPropertyReferenceOperation { Arguments.Length: 1, Instance: { } owner } read ||
            HttpHelpers.HoldsNoText(op.Type, known) ||
            OperationHelpers.GetConstantString(read.Arguments[0].Value) is not { } key)
        {
            return null;
        }

        return (known.Dictionary.Matches(owner.Type) && SensitiveNames.IsSecret(key)) ||
               (known.RequestCookies.Matches(owner.Type) && SensitiveNames.IsSessionCookieName(key))
            ? key
            : null;
    }

    private static bool IsNumericCountType(ITypeSymbol? type) =>
        type?.SpecialType is SpecialType.System_Int32 or SpecialType.System_Int64 or SpecialType.System_UInt32 or SpecialType.System_UInt64;

    private static bool IsRawHeaders(IOperation op, KnownTypes known) => known.LoggableHeaders.Matches(op.Type);

    private static bool IsFullUrlOrQuery(IOperation op, KnownTypes known) =>
        (op is IPropertyReferenceOperation { Property.Name: "QueryString" or "Query" } prop && known.HttpRequest.Matches(prop.Property.ContainingType)) ||
        (op is IInvocationOperation inv && known.UriHelper.IsExactly(inv.TargetMethod.ContainingType));

    private static bool IsEnvironmentVariables(IOperation op, KnownTypes known) =>
        op is IInvocationOperation { TargetMethod.Name: "GetEnvironmentVariables" } inv &&
        known.Environment.IsExactly(inv.TargetMethod.ContainingType);

    private static bool IsRequestBodyRead(IOperation op, KnownTypes known)
    {
        foreach (var node in op.DescendantsAndSelf())
        {
            if (node is IPropertyReferenceOperation prop &&
                string.Equals(prop.Property.Name, "Body", StringComparison.Ordinal) &&
                known.HttpRequest.Matches(prop.Instance?.Type))
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsSensitiveHeaderRead(IOperation op, KnownTypes known, out string headerName)
    {
        headerName = string.Empty;
        if (op is IPropertyReferenceOperation prop &&
            prop.Instance is not null &&
            IsRawHeaders(prop.Instance, known))
        {
            if (prop.Property.Name is "Authorization" or "Cookie" or "SetCookie")
            {
                headerName = prop.Property.Name;
                return true;
            }

            if (prop.Arguments.Length == 1)
            {
                var key = OperationHelpers.GetConstantString(prop.Arguments[0].Value);
                if (key is not null && SensitiveNames.IsSecret(key))
                {
                    headerName = key;
                    return true;
                }
            }
        }

        if (op is IInvocationOperation inv &&
            inv.Instance is not null &&
            IsRawHeaders(inv.Instance, known) &&
            inv.Arguments.Length >= 1)
        {
            var key = OperationHelpers.GetConstantString(inv.Arguments[0].Value);
            if (key is not null && SensitiveNames.IsSecret(key))
            {
                headerName = key;
                return true;
            }
        }

        return false;
    }

    private static bool HasUnredactedSecretProperty(INamedTypeSymbol type, KnownTypes known)
    {
        if (type.SpecialType != SpecialType.None ||
            type.ContainingNamespace?.ToDisplayString().StartsWith("System", StringComparison.Ordinal) == true)
        {
            return false;
        }

        foreach (var member in type.GetMembers())
        {
            if (member is IPropertySymbol prop &&
                prop.DeclaredAccessibility == Accessibility.Public &&
                !prop.IsStatic &&
                !HttpHelpers.IsBool(prop.Type) &&
                (SensitiveNames.IsPassword(prop.Name) || SensitiveNames.IsPasswordHash(prop.Name)) &&
                !known.RedactionAttribute.MatchesAnyAttribute(prop) &&
                !HasOwnRedactionAttribute(prop))
            {
                return true;
            }
        }

        return false;
    }

    // A project can also mark such a property with an attribute of its own.
    private static bool HasOwnRedactionAttribute(ISymbol symbol)
    {
        foreach (var attr in symbol.GetAttributes())
        {
            var name = attr.AttributeClass?.Name ?? string.Empty;
            if (name.Contains("Sensitive") || name.Contains("Redact"))
            {
                return true;
            }
        }

        return false;
    }
}
