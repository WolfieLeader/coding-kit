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

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0015SecretCompareAnalyzer : DiagnosticAnalyzer
{
    // Only here: a log line may name such a hash, and nobody guesses it from there.
    private static readonly string[] HASHES = ["pinhash", "otphash"];

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0015SecretCompare);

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
                if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Equals or BinaryOperatorKind.NotEquals } bin)
                {
                    if (!IsInsideExpressionTree(bin, known))
                    {
                        CheckComparison(context, block, bin.LeftOperand, bin.RightOperand, bin.Syntax.GetLocation(), known, localMap);
                    }
                }
                else if (op is IInvocationOperation inv && IsPlainEqualityCall(inv.TargetMethod, known))
                {
                    if (!IsInsideExpressionTree(inv, known))
                    {
                        var left = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
                        var right = inv.Instance is not null
                            ? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null)
                            : (inv.Arguments.Length > 1 ? inv.Arguments[1].Value : null);
                        if (left is not null && right is not null)
                        {
                            CheckComparison(context, block, left, right, inv.Syntax.GetLocation(), known, localMap);
                        }
                    }
                }
            }
        }
    }

    /// <summary>
    /// Returns true when the comparison lives inside a LINQ expression tree (<c>Expression&lt;Func&lt;...&gt;&gt;</c>),
    /// such as an EF Core <c>FirstOrDefaultAsync(s =&gt; s.Token == token)</c> predicate where
    /// <c>CryptographicOperations.FixedTimeEquals</c> cannot be translated to SQL.
    /// </summary>
    private static bool IsInsideExpressionTree(IOperation op, KnownTypes known)
    {
        var cur = op.Parent;
        while (cur is not null)
        {
            if (cur is IAnonymousFunctionOperation)
            {
                var p = cur.Parent;
                while (p is IDelegateCreationOperation or IConversionOperation or IParenthesizedOperation)
                {
                    if (known.ExpressionTree.IsExactly(p.Type))
                    {
                        return true;
                    }

                    p = p.Parent;
                }
            }

            cur = cur.Parent;
        }

        return false;
    }

    private static bool IsPlainEqualityCall(IMethodSymbol method, KnownTypes known) =>
        (method.ContainingType.SpecialType == SpecialType.System_String && string.Equals(method.Name, "Equals", StringComparison.Ordinal)) ||
        (known.SequenceEqualOwner.IsExactly(method.ContainingType) && string.Equals(method.Name, "SequenceEqual", StringComparison.Ordinal));

    // Only text and bytes leak their content through timing. A CancellationToken, an enum and an id do not.
    private static bool HoldsSecretContent(ITypeSymbol? type, KnownTypes known) =>
        type is IArrayTypeSymbol { ElementType.SpecialType: SpecialType.System_Byte or SpecialType.System_Char } ||
        type?.SpecialType == SpecialType.System_String ||
        known.ByteBuffer.IsExactly(type) ||
        known.StringValues.IsExactly(type);

    private static void CheckComparison(
        OperationBlockAnalysisContext context,
        IOperation block,
        IOperation leftOp,
        IOperation rightOp,
        Location location,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        var left = UnwrapWholeView(leftOp, known);
        var right = UnwrapWholeView(rightOp, known);

        if (!HoldsSecretContent(left.Type, known) && !HoldsSecretContent(right.Type, known))
        {
            return;
        }

        // Exempt null or empty-string presence checks (e.g. token == "", token == null).
        if (OperationHelpers.IsNullOrEmptyConstant(left) || OperationHelpers.IsNullOrEmptyConstant(right))
        {
            return;
        }

        // Exempt same-property change/rotation checks (e.g. row.Token != current.Token, next.RefreshToken != old.RefreshToken).
        if (IsSamePropertyOnSameType(left, right))
        {
            return;
        }

        var leftName = OperationHelpers.GetSymbolName(left);
        var rightName = OperationHelpers.GetSymbolName(right);

        // Exempt password confirmation checks (password == passwordConfirm, password1 == password2),
        // and the words of HTTP itself (header.Name == KnownHeaders.Authorization, which is "Authorization").
        if (IsPasswordConfirmationPair(leftName, rightName) || IsHttpWord(left, leftName) || IsHttpWord(right, rightName))
        {
            return;
        }

        var secretName = FindSecretOperandName(block, left, leftName, known, localMap)
            ?? FindSecretOperandName(block, right, rightName, known, localMap);
        if (secretName is null)
        {
            return;
        }

        context.ReportDiagnostic(Diagnostic.Create(
            DiagnosticDescriptors.CK0015SecretCompare,
            location,
            secretName));
    }

    private static bool IsSamePropertyOnSameType(IOperation left, IOperation right)
    {
        if (left is IPropertyReferenceOperation lp && right is IPropertyReferenceOperation rp &&
            SymbolEqualityComparer.Default.Equals(lp.Property, rp.Property) &&
            lp.Instance is not null && rp.Instance is not null &&
            SymbolEqualityComparer.Default.Equals(lp.Instance.Type, rp.Instance.Type))
        {
            return true;
        }

        if (left is IFieldReferenceOperation lf && right is IFieldReferenceOperation rf &&
            SymbolEqualityComparer.Default.Equals(lf.Field, rf.Field) &&
            lf.Instance is not null && rf.Instance is not null &&
            SymbolEqualityComparer.Default.Equals(lf.Instance.Type, rf.Instance.Type))
        {
            return true;
        }

        return false;
    }

    // `Password = "Password"` can be a default password, so a constant that spells its own name isn't enough.
    private static bool IsHttpWord(IOperation constant, string? name) =>
        constant.ConstantValue is { HasValue: true, Value: "Authorization" or "Bearer" or "Cookie" } value && string.Equals((string)value.Value, name, StringComparison.Ordinal);

    /// <summary><c>token.AsSpan()</c> is the token, and <c>token.AsSpan(0, 3)</c> is only its public prefix.</summary>
    private static IOperation UnwrapWholeView(IOperation expr, KnownTypes known) =>
        OperationHelpers.Unwrap(expr) switch
        {
            IInvocationOperation { TargetMethod.Name: "AsSpan" or "AsMemory" or "Slice" } view when view.Arguments.Length > (view.Instance is null ? 1 : 0) => view,
            IObjectCreationOperation { Arguments.Length: > 1 } view => view,
            _ => OperationHelpers.UnwrapSpanView(expr, known),
        };

    private static bool IsPasswordConfirmationPair(string? left, string? right)
    {
        if (left is null || right is null)
        {
            return false;
        }

        var leftIsConfirm = left.IndexOf("confirm", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            left.IndexOf("repeat", StringComparison.OrdinalIgnoreCase) >= 0;
        var rightIsConfirm = right.IndexOf("confirm", StringComparison.OrdinalIgnoreCase) >= 0 ||
                             right.IndexOf("repeat", StringComparison.OrdinalIgnoreCase) >= 0;
        if (leftIsConfirm || rightIsConfirm)
        {
            return true;
        }

        if (SensitiveNames.IsPassword(left) && SensitiveNames.IsPassword(right))
        {
            var lDigit = left.Length > 0 && char.IsDigit(left[left.Length - 1]);
            var rDigit = right.Length > 0 && char.IsDigit(right[right.Length - 1]);
            if (lDigit && rDigit)
            {
                return true;
            }
        }

        return false;
    }

    private static string? FindSecretOperandName(
        IOperation block,
        IOperation op,
        string? name,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        if (name is not null && (SensitiveNames.IsSecretOrPasscode(name) || SensitiveNames.EndsIn(name, HASHES)) && !IsErrorCode(op))
        {
            return name;
        }

        if (op is ILocalReferenceOperation local)
        {
            foreach (var assign in OperationHelpers.AssignmentsOf(localMap, local.Local))
            {
                if (IsHmacComputation(assign, known))
                {
                    return local.Local.Name;
                }
            }
        }

        if (IsHmacComputation(op, known))
        {
            return "HMAC digest";
        }

        return null;
    }

    /// <summary>
    /// <c>PostgresErrorCodes.InvalidPassword</c> names an error and holds <c>28P01</c>. The class, the constant and its text
    /// must all say so, because someone can keep a password in such a class too.
    /// </summary>
    private static bool IsErrorCode(IOperation op) =>
        op is IFieldReferenceOperation { Field: { IsConst: true, ConstantValue: string text } field } &&
        (field.ContainingType.Name.EndsWith("ErrorCodes", StringComparison.Ordinal) || field.ContainingType.Name.EndsWith("ErrorCode", StringComparison.Ordinal)) &&
        IsErrorWord(SensitiveNames.Words(field.Name)[0]) &&
        (IsSqlState(text) || string.Equals(string.Concat(text.Split('_', '-', ' ', '.')), field.Name, StringComparison.OrdinalIgnoreCase));

    private static bool IsErrorWord(string word) =>
        word is "invalid" or "wrong" or "incorrect" or "bad" or "missing" or "expired" or "revoked" or "unknown" or "malformed" or "weak";

    // Five digits and capital letters, and never letters alone: https://www.postgresql.org/docs/current/errcodes-appendix.html
    private static bool IsSqlState(string text) =>
        text.Length == 5 && text.Any(char.IsDigit) && text.All(static c => c is (>= '0' and <= '9') or (>= 'A' and <= 'Z'));

    private static bool IsHmacComputation(IOperation op, KnownTypes known)
    {
        foreach (var node in op.DescendantsAndSelf())
        {
            // ComputeHash is declared on HashAlgorithm, so the receiver tells whether it is an HMAC.
            if ((node is IInvocationOperation inv && known.Hmac.Matches(inv.Instance?.Type ?? inv.TargetMethod.ContainingType)) ||
                (node is IObjectCreationOperation creation && known.Hmac.Matches(creation.Type)))
            {
                return true;
            }
        }

        return false;
    }
}
