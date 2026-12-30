using System;
using System.Collections.Immutable;
using System.Text.RegularExpressions;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0023SharedCacheAnalyzer : DiagnosticAnalyzer
{
    private static readonly Regex SharedDirectiveRe = new Regex(@"\bpublic\b|\bs-maxage\s*=\s*(?:[1-9]\d*|[^0\s,])", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex CdnCacheableRe = new Regex(@"\bpublic\b|\b(?:max-age|s-maxage)\s*=\s*(?:[1-9]\d*|[^0\s,])", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex PrivateOrNoStoreRe = new Regex(@"\b(?:private|no-store)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0023SharedCache);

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
            if (!ReadsVisitorIdentity(block, known))
            {
                continue;
            }

            if (SetsVaryOnVisitor(block, known))
            {
                continue;
            }

            foreach (var op in block.DescendantsAndSelf())
            {
                if (TryGetHeaderWrite(op, known, out var headerName, out var headerValueOp))
                {
                    var lowerHeader = headerName.ToLowerInvariant();
                    var isStandardCache = string.Equals(lowerHeader, "cache-control", StringComparison.Ordinal);
                    var isCdnCache = SensitiveNames.IsSharedCacheHeader(lowerHeader);
                    if (!isStandardCache && !isCdnCache)
                    {
                        continue;
                    }

                    var rawText = ExtractHeaderText(headerValueOp);
                    if (rawText is null || PrivateOrNoStoreRe.IsMatch(rawText))
                    {
                        continue;
                    }

                    if ((isStandardCache && SharedDirectiveRe.IsMatch(rawText)) ||
                        (isCdnCache && CdnCacheableRe.IsMatch(rawText)))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0023SharedCache,
                            op.Syntax.GetLocation(),
                            $"{headerName}: {rawText}"));
                    }
                }
            }
        }
    }

    private static bool ReadsVisitorIdentity(IOperation block, KnownTypes known)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IPropertyReferenceOperation prop)
            {
                if (prop.Property.Name is "Cookies" or "User" &&
                    (known.HttpContext.Matches(prop.Instance?.Type) || known.HttpRequest.Matches(prop.Instance?.Type)))
                {
                    return true;
                }

                if (prop.Property.Name is "Authorization" or "Cookie" &&
                    known.HeaderDictionary.Matches(prop.Instance?.Type))
                {
                    return true;
                }

                if (prop.Arguments.Length == 1 &&
                    known.HeaderDictionary.Matches(prop.Instance?.Type))
                {
                    var key = OperationHelpers.GetConstantString(prop.Arguments[0].Value)?.ToLowerInvariant();
                    if (key is not null && SensitiveNames.IsVaryingHeader(key) &&
                        (key is "cookie" or "authorization" || !IsInCondition(op)))
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    // `if (scheme == "http") return redirect;` leaves, and what follows is the same for all.
    private static bool IsInCondition(IOperation op)
    {
        for (var node = op; node.Parent is not null; node = node.Parent)
        {
            if (node.Parent is IConditionalOperation conditional && conditional.Condition == node)
            {
                return true;
            }
        }

        return false;
    }

    private static bool SetsVaryOnVisitor(IOperation block, KnownTypes known)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (TryGetHeaderWrite(op, known, out var headerName, out var valOp) &&
                string.Equals(headerName, "Vary", StringComparison.OrdinalIgnoreCase))
            {
                var text = ExtractHeaderText(valOp) ?? string.Empty;
                foreach (var name in text.Split(','))
                {
                    if (name.Trim() is "*" || SensitiveNames.IsVaryingHeader(name.Trim()))
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    private static bool TryGetHeaderWrite(IOperation op, KnownTypes known, out string headerName, out IOperation valueOp)
    {
        headerName = string.Empty;
        valueOp = op;

        if (op is ISimpleAssignmentOperation assign &&
            OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop &&
            known.HeaderDictionary.Matches(prop.Instance?.Type))
        {
            if (string.Equals(prop.Property.Name, "CacheControl", StringComparison.Ordinal))
            {
                headerName = "Cache-Control";
                valueOp = assign.Value;
                return true;
            }

            if (string.Equals(prop.Property.Name, "Vary", StringComparison.Ordinal))
            {
                headerName = "Vary";
                valueOp = assign.Value;
                return true;
            }

            if (prop.Arguments.Length == 1)
            {
                var key = OperationHelpers.GetConstantString(prop.Arguments[0].Value);
                if (key is not null)
                {
                    headerName = key;
                    valueOp = assign.Value;
                    return true;
                }
            }
        }
        else if (op is IInvocationOperation inv &&
                 inv.TargetMethod.Name is "Append" or "Add" &&
                 known.HeaderDictionary.Matches((inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null))?.Type) &&
                 inv.Arguments.Length >= 2)
        {
            var keyArg = OperationHelpers.GetArgument(inv.Arguments, "key", 0);
            var valArg = OperationHelpers.GetArgument(inv.Arguments, "value", 1)
                ?? OperationHelpers.GetArgument(inv.Arguments, "values", 1);
            var key = OperationHelpers.GetConstantString(keyArg);
            if (key is not null && valArg is not null)
            {
                headerName = key;
                valueOp = valArg;
                return true;
            }
        }

        return false;
    }

    private static string? ExtractHeaderText(IOperation op)
    {
        var constant = OperationHelpers.GetConstantString(op);
        if (constant is not null)
        {
            return constant;
        }

        var u = OperationHelpers.Unwrap(op);
        if (u is IInterpolatedStringOperation interp)
        {
            var text = string.Empty;
            foreach (var part in interp.Parts)
            {
                if (part is IInterpolatedStringTextOperation t)
                {
                    text += OperationHelpers.GetConstantString(t.Text) ?? string.Empty;
                }
                else
                {
                    text += "1";
                }
            }

            return text;
        }

        return null;
    }
}
