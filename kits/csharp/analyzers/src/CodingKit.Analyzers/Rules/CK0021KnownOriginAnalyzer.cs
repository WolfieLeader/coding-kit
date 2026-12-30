using System;
using System.Collections.Immutable;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0021KnownOriginAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0021KnownOrigin);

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
            var hasAllowCredentials = false;
            IInvocationOperation? allowAnyOriginCall = null;
            IInvocationOperation? alwaysTrueOriginCall = null;

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is not IInvocationOperation inv)
                {
                    continue;
                }

                var methodName = inv.TargetMethod.Name;

                // 1. origin.EndsWith("example.com") without a leading dot (matches evil-example.com).
                if (string.Equals(methodName, "EndsWith", StringComparison.Ordinal) &&
                    inv.Instance?.Type?.SpecialType == SpecialType.System_String &&
                    inv.Arguments.Length >= 1)
                {
                    var suffix = OperationHelpers.GetConstantString(inv.Arguments[0].Value);
                    if (suffix is not null && !suffix.StartsWith(".", StringComparison.Ordinal) && LooksLikeDomain(suffix) && IsOriginOperand(inv.Instance))
                    {
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0021KnownOrigin,
                            inv.Syntax.GetLocation(),
                            $"EndsWith(\"{suffix}\")"));
                    }
                }

                if (!known.CorsPolicyBuilder.IsExactly(inv.TargetMethod.ContainingType))
                {
                    continue;
                }

                // 2. CORS policy builder: SetIsOriginAllowed(_ => true) or AllowAnyOrigin() + AllowCredentials().
                if (string.Equals(methodName, "AllowCredentials", StringComparison.Ordinal))
                {
                    hasAllowCredentials = true;
                }
                else if (string.Equals(methodName, "AllowAnyOrigin", StringComparison.Ordinal))
                {
                    allowAnyOriginCall = inv;
                }
                else if (string.Equals(methodName, "SetIsOriginAllowed", StringComparison.Ordinal) &&
                         inv.Arguments.Length >= 1 &&
                         IsAlwaysTrueLambda(inv.Arguments[0].Value))
                {
                    alwaysTrueOriginCall = inv;
                }
            }

            if (alwaysTrueOriginCall is not null)
            {
                context.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0021KnownOrigin,
                    alwaysTrueOriginCall.Syntax.GetLocation(),
                    "SetIsOriginAllowed(_ => true)"));
            }
            else if (allowAnyOriginCall is not null && hasAllowCredentials)
            {
                context.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0021KnownOrigin,
                    allowAnyOriginCall.Syntax.GetLocation(),
                    "AllowAnyOrigin().AllowCredentials()"));
            }
        }
    }

    private static bool LooksLikeDomain(string s)
    {
        var dot = s.IndexOf('.');
        return dot > 0 && dot < s.Length - 1 && !s.Contains(" ") && !s.Contains("/");
    }

    private static bool IsOriginOperand(IOperation instance)
    {
        var u = OperationHelpers.Unwrap(instance);
        var name = OperationHelpers.GetSymbolName(u);
        if (name is not null)
        {
            var lower = name.ToLowerInvariant();
            if (lower.Contains("origin") || lower.Contains("referer") || lower.Contains("referrer") || lower.Contains("host"))
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsAlwaysTrueLambda(IOperation arg)
    {
        var u = OperationHelpers.Unwrap(arg);
        if (u is IDelegateCreationOperation del)
        {
            u = OperationHelpers.Unwrap(del.Target);
        }

        if (u is not IAnonymousFunctionOperation lambda)
        {
            return false;
        }

        var sawTrueReturn = false;
        foreach (var inner in lambda.Body.DescendantsAndSelf())
        {
            if (inner is IReturnOperation ret)
            {
                if (ret.IsImplicit && ret.ReturnedValue is null)
                {
                    continue;
                }

                if (ret.ReturnedValue is not null &&
                    OperationHelpers.Unwrap(ret.ReturnedValue).ConstantValue is { HasValue: true, Value: true })
                {
                    sawTrueReturn = true;
                }
                else
                {
                    return false;
                }
            }
            else if (inner is IThrowOperation)
            {
                return false;
            }
        }

        return sawTrueReturn;
    }
}
