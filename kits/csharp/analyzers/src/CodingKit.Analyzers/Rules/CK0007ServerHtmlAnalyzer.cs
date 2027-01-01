using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0007ServerHtmlAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0007ServerHtml);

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
            var setsHtmlContentType = SetsHtmlContentType(block, known);

            foreach (var op in block.DescendantsAndSelf())
            {
                // Results.Content(html, "text/html") or Controller.Content(html, "text/html")
                if (op is IInvocationOperation inv)
                {
                    if (string.Equals(inv.TargetMethod.Name, "Content", StringComparison.Ordinal) &&
                        (known.Results.IsExactly(inv.TargetMethod.ContainingType) || known.Controller.Matches(inv.TargetMethod.ContainingType)))
                    {
                        var contentArg = OperationHelpers.GetArgument(inv.Arguments, "content", 0);
                        var contentTypeArg = OperationHelpers.GetArgument(inv.Arguments, "contentType", 1);
                        if (contentArg is not null && contentTypeArg is not null &&
                            IsHtmlMimeType(contentTypeArg) &&
                            HasUnescapedDynamicValue(block, contentArg, known, localMap))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0007ServerHtml,
                                inv.Syntax.GetLocation(),
                                inv.TargetMethod.Name));
                        }
                    }
                    else if (setsHtmlContentType &&
                             string.Equals(inv.TargetMethod.Name, "WriteAsync", StringComparison.Ordinal) &&
                             known.ResponseWriter.Matches(inv.TargetMethod.ContainingType))
                    {
                        var textArg = OperationHelpers.GetArgument(inv.Arguments, "text", 0)
                            ?? OperationHelpers.GetArgument(inv.Arguments, "value", 0);
                        if (textArg is not null &&
                            textArg.Type?.SpecialType == SpecialType.System_String &&
                            HasUnescapedDynamicValue(block, textArg, known, localMap))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0007ServerHtml,
                                inv.Syntax.GetLocation(),
                                "WriteAsync"));
                        }
                    }
                    else if (string.Equals(inv.TargetMethod.Name, "Raw", StringComparison.Ordinal) &&
                             known.HtmlHelper.Matches(inv.TargetMethod.ContainingType))
                    {
                        var rawArg = OperationHelpers.GetArgument(inv.Arguments, "value", 0);
                        if (rawArg is not null && HasUnescapedDynamicValue(block, rawArg, known, localMap))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0007ServerHtml,
                                inv.Syntax.GetLocation(),
                                "Html.Raw"));
                        }
                    }
                }
                else if (op is IObjectCreationOperation creation &&
                         known.HtmlString.IsExactly(creation.Type))
                {
                    var valArg = OperationHelpers.GetArgument(creation.Arguments, "value", 0);
                    if (valArg is not null && HasUnescapedDynamicValue(block, valArg, known, localMap))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0007ServerHtml,
                            creation.Syntax.GetLocation(),
                            creation.Type!.Name));
                    }
                }
            }
        }
    }

    private static bool SetsHtmlContentType(IOperation block, KnownTypes known)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is ISimpleAssignmentOperation assign &&
                OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop &&
                string.Equals(prop.Property.Name, "ContentType", StringComparison.Ordinal) &&
                known.ContentTypeOwner.Matches(prop.Property.ContainingType) &&
                IsHtmlMimeType(assign.Value))
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsHtmlMimeType(IOperation expr)
    {
        var text = OperationHelpers.GetConstantString(expr);
        return text is not null && text.IndexOf("text/html", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    private static bool HasUnescapedDynamicValue(
        IOperation block,
        IOperation expr,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<ISymbol>? visited = null)
    {
        var op = OperationHelpers.Unwrap(expr);
        if (OperationHelpers.IsConstantOrLiteral(op, localMap) ||
            IsEncodedExpression(op, known) ||
            HttpHelpers.HoldsNoText(op.Type, known))
        {
            return false;
        }

        if (op is IInterpolatedStringOperation interp)
        {
            foreach (var part in interp.Parts)
            {
                if (part is IInterpolationOperation hole && HasUnescapedDynamicValue(block, hole.Expression, known, localMap, visited))
                {
                    return true;
                }
            }

            return false;
        }

        if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin)
        {
            return HasUnescapedDynamicValue(block, bin.LeftOperand, known, localMap, visited) ||
                   HasUnescapedDynamicValue(block, bin.RightOperand, known, localMap, visited);
        }

        if (op is ILocalReferenceOperation local)
        {
            visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
            if (!visited.Add(local.Local))
            {
                return false;
            }

            var assigns = OperationHelpers.AssignmentsOf(localMap, local.Local);
            if (assigns.Count == 0)
            {
                return true;
            }

            foreach (var a in assigns)
            {
                if (HasUnescapedDynamicValue(block, a, known, localMap, visited))
                {
                    return true;
                }
            }

            return false;
        }

        return true;
    }

    // HtmlEncoder inherits Encode from TextEncoder, so the receiver decides, not the declaring type.
    private static bool IsEncodedExpression(IOperation op, KnownTypes known) =>
        op is IInvocationOperation inv && inv.TargetMethod.Name switch
        {
            "Encode" or "HtmlEncode" => known.HtmlEncoder.Matches(inv.Instance?.Type ?? inv.TargetMethod.ContainingType),
            "ToBase64String" => known.Convert.IsExactly(inv.TargetMethod.ContainingType),
            _ => false,
        };
}
