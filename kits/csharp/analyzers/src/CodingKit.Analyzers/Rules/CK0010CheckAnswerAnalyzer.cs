using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0010CheckAnswerAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0010CheckAnswer);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(startContext =>
        {
            var known = KnownTypes.For(startContext.Compilation);
            startContext.RegisterOperationAction(ctx => AnalyzeExpressionStatement(ctx, known), OperationKind.ExpressionStatement);
            startContext.RegisterOperationAction(ctx => AnalyzeDiscardAssignment(ctx, known), OperationKind.SimpleAssignment);
        });
    }

    private static void AnalyzeExpressionStatement(OperationAnalysisContext context, KnownTypes known)
    {
        var stmt = (IExpressionStatementOperation)context.Operation;
        CheckIgnoredCall(context, stmt.Operation, known);
    }

    private static void AnalyzeDiscardAssignment(OperationAnalysisContext context, KnownTypes known)
    {
        var assign = (ISimpleAssignmentOperation)context.Operation;
        if (assign.Target is IDiscardOperation)
        {
            CheckIgnoredCall(context, assign.Value, known);
        }
    }

    private static void CheckIgnoredCall(OperationAnalysisContext context, IOperation expr, KnownTypes known)
    {
        var op = OperationHelpers.Unwrap(expr);
        if (op is IAwaitOperation aw)
        {
            op = OperationHelpers.Unwrap(aw.Operation);
        }

        if (op is not IInvocationOperation inv)
        {
            return;
        }

        if (!ReturnsBool(inv.TargetMethod.ReturnType, known) || OperationHelpers.IsSubstituteCheck(inv.Instance, known))
        {
            return;
        }

        if (IsSecurityCheckMethod(inv.TargetMethod, known))
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0010CheckAnswer,
                inv.Syntax.GetLocation(),
                inv.TargetMethod.Name));
        }
    }

    private static bool ReturnsBool(ITypeSymbol type, KnownTypes known) =>
        type.SpecialType == SpecialType.System_Boolean ||
        (known.GenericTask.IsExactly(type) && ((INamedTypeSymbol)type).TypeArguments[0].SpecialType == SpecialType.System_Boolean);

    private static bool IsSecurityCheckMethod(IMethodSymbol method, KnownTypes known)
    {
        var name = method.Name;

        if (known.CryptographicOperations.IsExactly(method.ContainingType) &&
            string.Equals(name, "FixedTimeEquals", StringComparison.Ordinal))
        {
            return true;
        }

        if (name is "VerifyData" or "VerifyHash" or "VerifySignature" or "VerifyPassword" or "VerifyToken"
            or "ValidateToken" or "ValidateSignature" or "CheckSignature" or "IsValidToken" or "IsAuthorized"
            or "Authorize" or "AuthorizeAsync" or "Authenticate" or "AuthenticateAsync" or "TryVerify")
        {
            return true;
        }

        return name.StartsWith("Verify", StringComparison.Ordinal) ||
               name.StartsWith("ValidateSignature", StringComparison.Ordinal) ||
               name.StartsWith("CheckAuth", StringComparison.Ordinal);
    }
}
