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
public sealed class CK0018BoundedReadAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0018BoundedRead);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(startContext =>
        {
            var known = KnownTypes.For(startContext.Compilation);
            startContext.RegisterSymbolAction(symbolContext => AnalyzeAttributes(symbolContext, known), SymbolKind.NamedType, SymbolKind.Method);
            startContext.RegisterOperationBlockAction(blockContext => AnalyzeBlock(blockContext, known));
        });
    }

    private static void AnalyzeAttributes(SymbolAnalysisContext context, KnownTypes known)
    {
        foreach (var attr in context.Symbol.GetAttributes())
        {
            if (known.DisableRequestSizeLimitAttribute.IsExactly(attr.AttributeClass))
            {
                var loc = attr.ApplicationSyntaxReference?.GetSyntax(context.CancellationToken).GetLocation()
                    ?? context.Symbol.Locations[0];
                context.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0018BoundedRead,
                    loc,
                    "[DisableRequestSizeLimit]"));
            }
        }
    }

    private static void AnalyzeBlock(OperationBlockAnalysisContext context, KnownTypes known)
    {
        foreach (var block in context.OperationBlocks)
        {
            var decompressLocals = CollectDecompressStreamLocals(block, known);

            foreach (var op in block.DescendantsAndSelf())
            {
                // 1. MaxRequestBodySize = null
                if (op is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "MaxRequestBodySize" } limit &&
                    known.BodySizeOwner.Matches(limit.Property.ContainingType) &&
                    assign.Value.ConstantValue.HasValue && assign.Value.ConstantValue.Value is null)
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0018BoundedRead,
                        assign.Syntax.GetLocation(),
                        "MaxRequestBodySize = null"));
                    continue;
                }

                // 2. Unbounded CopyTo / CopyToAsync / ReadToEnd / ReadToEndAsync on a decompressing stream or StreamReader wrapping one.
                if (op is IInvocationOperation inv &&
                    inv.TargetMethod.Name is "CopyTo" or "CopyToAsync" or "ReadToEnd" or "ReadToEndAsync" &&
                    inv.Instance is not null)
                {
                    if (IsDecompressSource(inv.Instance, known, decompressLocals))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0018BoundedRead,
                            inv.Syntax.GetLocation(),
                            inv.TargetMethod.Name));
                    }
                }
            }
        }
    }

    private static HashSet<ISymbol> CollectDecompressStreamLocals(IOperation block, KnownTypes known)
    {
        var result = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IVariableDeclaratorOperation { Initializer: not null } decl)
            {
                var init = OperationHelpers.Unwrap(decl.Initializer.Value);
                if (IsDecompressStreamCreation(init, known))
                {
                    result.Add(decl.Symbol);
                }
                else if (init is IObjectCreationOperation sr && known.StreamReader.IsExactly(sr.Type))
                {
                    var streamArg = OperationHelpers.GetArgument(sr.Arguments, "stream", 0);
                    if (streamArg is not null && IsDecompressOrBodyOperand(streamArg, known, result))
                    {
                        result.Add(decl.Symbol);
                    }
                }
            }
        }

        return result;
    }

    private static bool IsDecompressOrBodyOperand(IOperation arg, KnownTypes known, HashSet<ISymbol> decompressLocals)
    {
        var u = OperationHelpers.Unwrap(arg);
        if (IsDecompressStreamCreation(u, known))
        {
            return true;
        }

        return OperationHelpers.GetReferencedSymbol(u) is { } sym && decompressLocals.Contains(sym);
    }

    private static bool IsDecompressSource(IOperation instance, KnownTypes known, HashSet<ISymbol> decompressLocals)
    {
        var u = OperationHelpers.Unwrap(instance);
        if (IsDecompressStreamCreation(u, known))
        {
            return true;
        }

        if (u is IObjectCreationOperation sr && known.StreamReader.IsExactly(sr.Type))
        {
            var streamArg = OperationHelpers.GetArgument(sr.Arguments, "stream", 0);
            if (streamArg is not null && IsDecompressOrBodyOperand(streamArg, known, decompressLocals))
            {
                return true;
            }
        }

        var sym = OperationHelpers.GetReferencedSymbol(u);
        if (sym is not null && decompressLocals.Contains(sym))
        {
            return true;
        }

        // Direct parameter of a decompression stream type (e.g. GZipStream gz) unless wrapped.
        if (u is IParameterReferenceOperation param && known.CompressionStream.IsExactly(param.Parameter.Type))
        {
            return true;
        }

        return false;
    }

    private static bool IsDecompressStreamCreation(IOperation op, KnownTypes known)
    {
        if (op is not IObjectCreationOperation creation || !known.CompressionStream.IsExactly(creation.Type))
        {
            return false;
        }

        // Explicit CompressionMode.Compress is safe (only shrinks or packs data).
        foreach (var arg in creation.Arguments)
        {
            if (OperationHelpers.Unwrap(arg.Value) is IFieldReferenceOperation { Field.Name: "Compress" })
            {
                return false;
            }

            if (OperationHelpers.Unwrap(arg.Value) is IFieldReferenceOperation { Field.Name: "Decompress" })
            {
                return true;
            }
        }

        // CompressionLevel overload only exists for compression.
        foreach (var arg in creation.Arguments)
        {
            if (known.CompressionLevel.IsExactly(arg.Parameter?.Type))
            {
                return false;
            }
        }

        return true;
    }
}
