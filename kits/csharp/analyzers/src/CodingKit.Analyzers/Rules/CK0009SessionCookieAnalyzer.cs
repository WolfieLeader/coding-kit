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
public sealed class CK0009SessionCookieAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0009SessionCookie);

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
                    !string.Equals(inv.TargetMethod.Name, "Append", StringComparison.Ordinal) ||
                    inv.Arguments.Length < 2 ||
                    !known.ResponseCookies.Matches(inv.Instance?.Type))
                {
                    continue;
                }

                var keyArg = OperationHelpers.GetArgument(inv.Arguments, "key", 0);
                if (keyArg is null)
                {
                    continue;
                }

                var cookieName = OperationHelpers.GetConstantString(keyArg) ?? OperationHelpers.GetSymbolName(keyArg) ?? "cookie";
                if (!SensitiveNames.IsSessionCookieName(cookieName))
                {
                    continue;
                }

                var optionsArg = OperationHelpers.GetArgument(inv.Arguments, "options", 2);
                if (optionsArg is null)
                {
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0009SessionCookie,
                        inv.Syntax.GetLocation(),
                        cookieName));
                    continue;
                }

                if (!AreCookieOptionsSafe(block, optionsArg, known, localMap, out var isDeletion))
                {
                    if (!isDeletion)
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0009SessionCookie,
                            inv.Syntax.GetLocation(),
                            cookieName));
                    }
                }
            }
        }
    }

    private static bool AreCookieOptionsSafe(
        IOperation block,
        IOperation optionsOp,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        out bool isDeletion)
    {
        isDeletion = false;
        bool? httpOnly = null;
        bool? secure = null;
        string? sameSite = null;

        var op = OperationHelpers.Unwrap(optionsOp);
        ILocalSymbol? optionsLocal = null;

        if (op is ILocalReferenceOperation lref)
        {
            optionsLocal = lref.Local;
            foreach (var assign in OperationHelpers.AssignmentsOf(localMap, optionsLocal))
            {
                InspectCreation(OperationHelpers.Unwrap(assign), known, ref httpOnly, ref secure, ref sameSite, ref isDeletion);
            }
        }
        else
        {
            InspectCreation(op, known, ref httpOnly, ref secure, ref sameSite, ref isDeletion);
        }

        if (optionsLocal is not null)
        {
            foreach (var node in block.DescendantsAndSelf())
            {
                if (node is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop &&
                    prop.Instance is not null &&
                    OperationHelpers.Unwrap(prop.Instance) is ILocalReferenceOperation targetLocal &&
                    SymbolEqualityComparer.Default.Equals(targetLocal.Local, optionsLocal))
                {
                    RecordProperty(prop.Property.Name, assign.Value, known, ref httpOnly, ref secure, ref sameSite, ref isDeletion);
                }
            }
        }

        if (isDeletion)
        {
            return true;
        }

        return httpOnly == true && secure == true && sameSite is "Lax" or "Strict";
    }

    private static void InspectCreation(IOperation op, KnownTypes known, ref bool? httpOnly, ref bool? secure, ref string? sameSite, ref bool isDeletion)
    {
        if (op is IObjectCreationOperation { Initializer: not null } creation)
        {
            foreach (var init in creation.Initializer.Initializers)
            {
                if (init is ISimpleAssignmentOperation assign &&
                    OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop)
                {
                    RecordProperty(prop.Property.Name, assign.Value, known, ref httpOnly, ref secure, ref sameSite, ref isDeletion);
                }
            }
        }
    }

    private static void RecordProperty(string propName, IOperation value, KnownTypes known, ref bool? httpOnly, ref bool? secure, ref string? sameSite, ref bool isDeletion)
    {
        var val = OperationHelpers.Unwrap(value);
        switch (propName)
        {
            case "HttpOnly" when val.ConstantValue.HasValue && val.ConstantValue.Value is bool b:
                httpOnly = b;
                break;
            case "Secure" when val.ConstantValue.HasValue && val.ConstantValue.Value is bool b:
                secure = b;
                break;
            case "SameSite" when val is IFieldReferenceOperation field:
                sameSite = field.Field.Name;
                break;
            case "MaxAge":
                if (OperationHelpers.IsNonPositiveOrInfiniteTimeSpan(val, known))
                {
                    isDeletion = true;
                }

                break;
            case "Expires":
                if (val is IFieldReferenceOperation { Field.Name: "UnixEpoch" or "MinValue" })
                {
                    isDeletion = true;
                }

                break;
        }
    }
}
