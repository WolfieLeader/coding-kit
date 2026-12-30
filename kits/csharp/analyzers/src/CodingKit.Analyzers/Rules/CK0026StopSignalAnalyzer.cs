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
public sealed class CK0026StopSignalAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0026StopSignal);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);
        var sigintSites = new List<Location>();
        var hasSigterm = false;
        var gate = new object();

        startContext.RegisterOperationAction(ctx =>
        {
            if (ctx.Operation is IEventAssignmentOperation { Adds: true } ev &&
                ev.EventReference is IEventReferenceOperation er &&
                string.Equals(er.Event.Name, "CancelKeyPress", StringComparison.Ordinal) &&
                known.Console.IsExactly(er.Event.ContainingType))
            {
                lock (gate)
                {
                    sigintSites.Add(ev.Syntax.GetLocation());
                }
            }
            else if (ctx.Operation is IEventAssignmentOperation { Adds: true } pe &&
                     pe.EventReference is IEventReferenceOperation per &&
                     string.Equals(per.Event.Name, "ProcessExit", StringComparison.Ordinal) &&
                     known.AppDomain.IsExactly(per.Event.ContainingType))
            {
                lock (gate)
                {
                    hasSigterm = true;
                }
            }
        }, OperationKind.EventAssignment);

        startContext.RegisterOperationAction(ctx =>
        {
            var inv = (IInvocationOperation)ctx.Operation;
            if (!known.PosixSignalRegistration.IsExactly(inv.TargetMethod.ContainingType) ||
                !string.Equals(inv.TargetMethod.Name, "Create", StringComparison.Ordinal) ||
                inv.Arguments.Length == 0)
            {
                return;
            }

            var signalArg = OperationHelpers.GetArgument(inv.Arguments, "signal", 0);
            if (signalArg is not null && OperationHelpers.Unwrap(signalArg) is IFieldReferenceOperation field)
            {
                if (string.Equals(field.Field.Name, "SIGINT", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        sigintSites.Add(inv.Syntax.GetLocation());
                    }
                }
                else if (string.Equals(field.Field.Name, "SIGTERM", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        hasSigterm = true;
                    }
                }
            }
        }, OperationKind.Invocation);

        startContext.RegisterCompilationEndAction(endCtx =>
        {
            if (hasSigterm || sigintSites.Count == 0)
            {
                return;
            }

            foreach (var loc in sigintSites)
            {
                endCtx.ReportDiagnostic(Diagnostic.Create(
                    DiagnosticDescriptors.CK0026StopSignal,
                    loc));
            }
        });
    }
}
