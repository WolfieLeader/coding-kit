using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0016TokenCheckAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0016TokenCheck);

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
            var hasValidateCall = HasTokenValidationCall(block, known);

            foreach (var op in block.DescendantsAndSelf())
            {
                // 1. Unverified JWT reading: ReadJwtToken / ReadJsonWebToken / ReadToken ONLY on JWT handler types.
                if (op is IInvocationOperation inv &&
                    inv.TargetMethod.Name is "ReadToken" or "ReadJwtToken" or "ReadJsonWebToken" &&
                    known.JwtHandler.Matches(inv.TargetMethod.ContainingType) &&
                    !hasValidateCall)
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0016TokenCheck,
                        inv.Syntax.GetLocation(),
                        $"{inv.TargetMethod.Name} reads JWT claims without verifying the signature"));
                }

                // 2. Unverified raw JWT parsing via new JwtSecurityToken(raw) or token creation without Expires.
                if (op is IObjectCreationOperation creation)
                {
                    if (known.SecurityTokenDescriptor.Matches(creation.Type) &&
                        !SetsExpiresProperty(block, creation))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0016TokenCheck,
                            creation.Syntax.GetLocation(),
                            "SecurityTokenDescriptor must set Expires so tokens do not live forever"));
                    }
                    else if (known.JwtSecurityToken.Matches(creation.Type) || known.JsonWebToken.Matches(creation.Type))
                    {
                        if (IsRawJwtParsingConstructor(creation) && !hasValidateCall)
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0016TokenCheck,
                                creation.Syntax.GetLocation(),
                                $"new {creation.Type!.Name}(raw) parses JWT claims without verifying the signature"));
                        }
                        else if (IsJwtSecurityTokenMissingExpires(creation))
                        {
                            context.ReportDiagnostic(Diagnostic.Create(
                                DiagnosticDescriptors.CK0016TokenCheck,
                                creation.Syntax.GetLocation(),
                                "JwtSecurityToken must specify an explicit expires argument"));
                        }
                    }
                }
            }
        }
    }

    private static bool IsRawJwtParsingConstructor(IObjectCreationOperation creation)
    {
        if (creation.Arguments.Length != 1)
        {
            return false;
        }

        return creation.Arguments[0].Parameter?.Type.SpecialType == SpecialType.System_String;
    }

    private static bool HasTokenValidationCall(IOperation block, KnownTypes known)
    {
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IInvocationOperation inv &&
                inv.TargetMethod.Name is "ValidateToken" or "ValidateTokenAsync" &&
                known.JwtHandler.Matches(inv.TargetMethod.ContainingType))
            {
                return true;
            }
        }

        return false;
    }

    private static bool SetsExpiresProperty(IOperation block, IObjectCreationOperation creation)
    {
        if (creation.Initializer is not null)
        {
            foreach (var init in creation.Initializer.Initializers)
            {
                if (init is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "Expires" } &&
                    !(assign.Value.ConstantValue.HasValue && assign.Value.ConstantValue.Value is null))
                {
                    return true;
                }
            }
        }

        var parent = creation.Parent;
        if (parent is IVariableInitializerOperation { Parent: IVariableDeclaratorOperation decl })
        {
            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation { Property.Name: "Expires" } prop &&
                    prop.Instance is not null &&
                    OperationHelpers.Unwrap(prop.Instance) is ILocalReferenceOperation lref &&
                    SymbolEqualityComparer.Default.Equals(lref.Local, decl.Symbol) &&
                    !(assign.Value.ConstantValue.HasValue && assign.Value.ConstantValue.Value is null))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private static bool IsJwtSecurityTokenMissingExpires(IObjectCreationOperation creation)
    {
        foreach (var arg in creation.Arguments)
        {
            if (string.Equals(arg.Parameter?.Name, "expires", StringComparison.Ordinal))
            {
                if (arg.IsImplicit || (arg.Value.ConstantValue.HasValue && arg.Value.ConstantValue.Value is null))
                {
                    return true;
                }

                return false;
            }
        }

        // The (header, payload) constructor carries the expiry in its payload.
        return false;
    }
}
