using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0014GuessableTokenAnalyzer : DiagnosticAnalyzer
{
    private static readonly string[] SecurityPurposes =
    [
        "token", "secret", "key", "nonce", "salt", "otp", "passcode", "password",
        "session", "csrf", "xsrf", "invite", "reset", "auth", "apikey", "verification", "pin",
    ];

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0014GuessableToken);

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
        var enclosingName = context.OwningSymbol.Name;
        var methodIsSecurityPurpose = LooksSecurityPurpose(enclosingName);

        foreach (var block in context.OperationBlocks)
        {
            foreach (var op in block.DescendantsAndSelf())
            {
                if (!IsSystemRandomCall(op, known))
                {
                    continue;
                }

                var targetName = FindAssignmentTargetName(op);
                if (targetName is not null && LooksSecurityPurpose(targetName))
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0014GuessableToken,
                        op.Syntax.GetLocation(),
                        targetName));
                }
                else if (methodIsSecurityPurpose)
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0014GuessableToken,
                        op.Syntax.GetLocation(),
                        enclosingName));
                }
            }
        }
    }

    private static bool IsSystemRandomCall(IOperation op, KnownTypes known) =>
        op is IInvocationOperation inv &&
        known.Random.Matches(inv.TargetMethod.ContainingType) &&
        inv.TargetMethod.Name is "Next" or "NextInt64" or "NextBytes" or "NextDouble" or "NextSingle" or "GetItems" or "GetHexString" or "GetString";

    private static string? FindAssignmentTargetName(IOperation op)
    {
        var parent = op.Parent;
        while (parent is not null)
        {
            if (parent is IVariableDeclaratorOperation decl)
            {
                return decl.Symbol.Name;
            }

            if (parent is ISimpleAssignmentOperation assign)
            {
                return OperationHelpers.GetSymbolName(assign.Target);
            }

            if (parent is IReturnOperation or IBlockOperation)
            {
                break;
            }

            parent = parent.Parent;
        }

        return null;
    }

    private static bool LooksSecurityPurpose(string name)
    {
        if (SensitiveNames.IsSecretOrPasscode(name))
        {
            return true;
        }

        var words = SensitiveNames.Words(name);
        for (var i = 0; i < words.Count; i++)
        {
            for (var j = 0; j < SecurityPurposes.Length; j++)
            {
                if (string.Equals(words[i], SecurityPurposes[j], StringComparison.Ordinal))
                {
                    // Exempt pagination tokens like nextPageToken
                    if (string.Equals(words[i], "token", StringComparison.Ordinal) && i > 0 &&
                        Array.IndexOf(SensitiveNames.OPENS_NOTHING, words[i - 1]) >= 0)
                    {
                        continue;
                    }

                    return true;
                }
            }
        }

        return false;
    }
}
