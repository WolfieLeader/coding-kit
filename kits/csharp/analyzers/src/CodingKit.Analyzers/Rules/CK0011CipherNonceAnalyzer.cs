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
public sealed class CK0011CipherNonceAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0011CipherNonce);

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
                if (op is not IInvocationOperation inv ||
                    !string.Equals(inv.TargetMethod.Name, "Encrypt", StringComparison.Ordinal) ||
                    !known.AeadCipher.IsExactly(inv.TargetMethod.ContainingType) ||
                    inv.Arguments.Length == 0)
                {
                    continue;
                }

                var nonceArg = OperationHelpers.GetArgument(inv.Arguments, "nonce", 0);
                if (nonceArg is not null && IsBadNonce(block, nonceArg, inv.Syntax.SpanStart, known, localMap))
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0011CipherNonce,
                        inv.Syntax.GetLocation(),
                        $"{inv.TargetMethod.ContainingType.Name}.Encrypt"));
                }
            }
        }
    }

    private static bool IsBadNonce(
        IOperation block,
        IOperation nonceArg,
        int beforePosition,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        var op = UnwrapSpanView(nonceArg, known);

        // Inline zero/constant buffer: new byte[12], stackalloc byte[12], [0, 0, ...], Encoding.UTF8.GetBytes("...")
        if (IsConstantOrZeroBuffer(op, known))
        {
            return true;
        }

        // Static or constant field/property reused across calls.
        if (op is IFieldReferenceOperation { Field.IsStatic: true } or IPropertyReferenceOperation { Property.IsStatic: true })
        {
            return true;
        }

        if (op is ILocalReferenceOperation localRef)
        {
            if (IsFilledBySecureRandom(block, localRef.Local, beforePosition, known))
            {
                return false;
            }

            var assigns = OperationHelpers.AssignmentsOf(localMap, localRef.Local);
            foreach (var assign in assigns)
            {
                var u = UnwrapSpanView(assign, known);
                if (IsSecureRandomCall(u, known))
                {
                    return false;
                }

                if (IsConstantOrZeroBuffer(u, known))
                {
                    return true;
                }
            }
        }

        return false;
    }

    /// <summary>
    /// Unwraps Span/Memory view adapters such as <c>nonce.AsSpan()</c>, <c>nonce.AsMemory()</c>,
    /// <c>nonce.Slice(...)</c>, or <c>new Span&lt;byte&gt;(nonce)</c> to reach the underlying buffer.
    /// </summary>
    private static IOperation UnwrapSpanView(IOperation expr, KnownTypes known)
    {
        var op = OperationHelpers.Unwrap(expr);
        while (true)
        {
            if (op is IInvocationOperation inv &&
                inv.TargetMethod.Name is "AsSpan" or "AsMemory" or "Slice")
            {
                var target = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
                if (target is not null)
                {
                    op = OperationHelpers.Unwrap(target);
                    continue;
                }
            }

            if (op is IObjectCreationOperation creation &&
                known.ByteBuffer.IsExactly(creation.Type) &&
                creation.Arguments.Length > 0)
            {
                op = OperationHelpers.Unwrap(creation.Arguments[0].Value);
                continue;
            }

            return op;
        }
    }

    private static bool IsConstantOrZeroBuffer(IOperation op, KnownTypes known)
    {
        if (op is IArrayCreationOperation or ICollectionExpressionOperation)
        {
            return true;
        }

        if (op.Syntax is Microsoft.CodeAnalysis.CSharp.Syntax.StackAllocArrayCreationExpressionSyntax
            or Microsoft.CodeAnalysis.CSharp.Syntax.ImplicitStackAllocArrayCreationExpressionSyntax)
        {
            return true;
        }

        if (op is IInvocationOperation inv &&
            string.Equals(inv.TargetMethod.Name, "GetBytes", StringComparison.Ordinal) &&
            !known.RandomNumberGenerator.Matches(inv.TargetMethod.ContainingType) &&
            inv.Arguments.Length > 0 &&
            OperationHelpers.IsConstantOrLiteral(inv.Arguments[0].Value))
        {
            return true;
        }

        return false;
    }

    private static bool IsSecureRandomCall(IOperation op, KnownTypes known) =>
        op is IInvocationOperation inv &&
        known.RandomNumberGenerator.Matches(inv.TargetMethod.ContainingType) &&
        inv.TargetMethod.Name is "GetBytes" or "GetNonZeroBytes" or "Fill";

    private static bool IsFilledBySecureRandom(IOperation block, ILocalSymbol target, int beforePosition, KnownTypes known)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op.Syntax.SpanStart >= beforePosition)
            {
                continue;
            }

            if (op is IInvocationOperation inv && IsSecureRandomCall(inv, known))
            {
                foreach (var arg in inv.Arguments)
                {
                    var underlying = UnwrapSpanView(arg.Value, known);
                    if (SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(underlying), target))
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }
}
