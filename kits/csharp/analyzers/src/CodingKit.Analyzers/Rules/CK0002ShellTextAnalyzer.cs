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
public sealed class CK0002ShellTextAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0002ShellText);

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
            var reported = new HashSet<IOperation>();

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is IInvocationOperation inv &&
                    known.Process.Matches(inv.TargetMethod.ContainingType) &&
                    string.Equals(inv.TargetMethod.Name, "Start", StringComparison.Ordinal))
                {
                    CheckProcessStart(context, block, inv, localMap);
                }
                else if (op is IObjectCreationOperation creation && known.ProcessStartInfo.IsExactly(creation.Type))
                {
                    CheckProcessStartInfo(context, block, creation, localMap, reported);
                }
                else if (op is IObjectCreationOperation procCreation && known.Process.Matches(procCreation.Type))
                {
                    CheckProcessNestedStartInfo(context, block, procCreation, localMap, reported);
                }
            }

            // Track separate-statement property assignments on any ProcessStartInfo or Process.StartInfo target:
            //   p.FileName = "bash"; p.Arguments = $"-c {cmd}";
            //   proc.StartInfo.FileName = "bash"; proc.StartInfo.Arguments = $"-c {cmd}";
            CheckSeparatePropertyAssignments(context, block, known, localMap, reported);
        }
    }

    private static void CheckProcessStart(
        OperationBlockAnalysisContext context,
        IOperation block,
        IInvocationOperation inv,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        var fileOp = OperationHelpers.GetArgument(inv.Arguments, "fileName", 0);
        var argsOp = OperationHelpers.GetArgument(inv.Arguments, "arguments", 1);
        if (fileOp is null || argsOp is null)
        {
            return;
        }

        var file = OperationHelpers.GetConstantString(fileOp);
        if (file is null || !IsShellExecutable(file))
        {
            return;
        }

        // `new[] { "-c", "ls | wc -l" }` is as fixed as its parts.
        var parts = OperationHelpers.Unwrap(argsOp) switch
        {
            IArrayCreationOperation { Initializer: { } list } => list.ElementValues,
            ICollectionExpressionOperation list => list.Elements,
            _ => [argsOp],
        };
        if (parts.Any(part => OperationHelpers.IsDynamicStringExpression(block, part, inv, localMap)))
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0002ShellText,
                inv.Syntax.GetLocation(),
                file));
        }
    }

    private static void CheckProcessStartInfo(
        OperationBlockAnalysisContext context,
        IOperation block,
        IObjectCreationOperation creation,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<IOperation> reported)
    {
        string? fileName = null;
        IOperation? argumentsOp = null;

        var fileArg = OperationHelpers.GetArgument(creation.Arguments, "fileName", 0);
        if (fileArg is not null)
        {
            fileName = OperationHelpers.GetConstantString(fileArg);
        }

        var argsArg = OperationHelpers.GetArgument(creation.Arguments, "arguments", 1);
        if (argsArg is not null)
        {
            argumentsOp = argsArg;
        }

        if (creation.Initializer is not null)
        {
            ExtractFromInitializer(creation.Initializer, ref fileName, ref argumentsOp);
        }

        if (fileName is not null && IsShellExecutable(fileName) &&
            argumentsOp is not null && OperationHelpers.IsDynamicStringExpression(block, argumentsOp, creation, localMap))
        {
            reported.Add(argumentsOp);
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0002ShellText,
                creation.Syntax.GetLocation(),
                fileName));
            return;
        }

        // Check ArgumentList.Add(...) on the local holding this ProcessStartInfo.
        var psiLocal = FindAssignedLocal(creation);
        if (psiLocal is null || fileName is null || !IsShellExecutable(fileName))
        {
            return;
        }

        CheckArgumentList(context, block, psiLocal, fileName, localMap, reported);
    }

    private static void CheckProcessNestedStartInfo(
        OperationBlockAnalysisContext context,
        IOperation block,
        IObjectCreationOperation procCreation,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<IOperation> reported)
    {
        if (procCreation.Initializer is null)
        {
            return;
        }

        foreach (var init in procCreation.Initializer.Initializers)
        {
            // new Process { StartInfo = { FileName = "bash", Arguments = $"..." } }
            if (init is IMemberInitializerOperation memberInit &&
                OperationHelpers.Unwrap(memberInit.InitializedMember) is IPropertyReferenceOperation { Property.Name: "StartInfo" })
            {
                string? fileName = null;
                IOperation? argumentsOp = null;
                ExtractFromInitializer(memberInit.Initializer, ref fileName, ref argumentsOp);
                if (fileName is not null && IsShellExecutable(fileName) &&
                    argumentsOp is not null && OperationHelpers.IsDynamicStringExpression(block, argumentsOp, procCreation, localMap))
                {
                    reported.Add(argumentsOp);
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0002ShellText,
                        procCreation.Syntax.GetLocation(),
                        fileName));
                }
            }
        }
    }

    private static void CheckSeparatePropertyAssignments(
        OperationBlockAnalysisContext context,
        IOperation block,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<IOperation> reported)
    {
        var shellFileByOwner = new Dictionary<ISymbol, string>(SymbolEqualityComparer.Default);
        var argAssignsByOwner = new Dictionary<ISymbol, List<ISimpleAssignmentOperation>>(SymbolEqualityComparer.Default);

        // Seed shell filenames from initializers/ctors on locals (e.g. var psi = new ProcessStartInfo("bash"); psi.Arguments = ...;)
        foreach (var kv in localMap)
        {
            foreach (var val in kv.Value)
            {
                if (OperationHelpers.Unwrap(val) is IObjectCreationOperation creation && known.ProcessStartInfo.IsExactly(creation.Type))
                {
                    string? fn = null;
                    IOperation? _ = null;
                    var fa = OperationHelpers.GetArgument(creation.Arguments, "fileName", 0);
                    if (fa is not null)
                    {
                        fn = OperationHelpers.GetConstantString(fa);
                    }

                    if (creation.Initializer is not null)
                    {
                        ExtractFromInitializer(creation.Initializer, ref fn, ref _);
                    }

                    if (fn is not null && IsShellExecutable(fn))
                    {
                        shellFileByOwner[kv.Key] = fn;
                    }
                }
            }
        }

        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is not ISimpleAssignmentOperation assign ||
                assign.Parent is IObjectOrCollectionInitializerOperation ||
                OperationHelpers.Unwrap(assign.Target) is not IPropertyReferenceOperation prop ||
                !known.ProcessStartInfo.IsExactly(prop.Property.ContainingType))
            {
                continue;
            }

            var owner = GetStartInfoOwnerSymbol(prop.Instance);
            if (owner is null)
            {
                continue;
            }

            if (string.Equals(prop.Property.Name, "FileName", StringComparison.Ordinal))
            {
                var fn = OperationHelpers.GetConstantString(assign.Value);
                if (fn is not null && IsShellExecutable(fn))
                {
                    shellFileByOwner[owner] = fn;
                }
            }
            else if (string.Equals(prop.Property.Name, "Arguments", StringComparison.Ordinal))
            {
                if (!argAssignsByOwner.TryGetValue(owner, out var list))
                {
                    list = new List<ISimpleAssignmentOperation>();
                    argAssignsByOwner[owner] = list;
                }

                list.Add(assign);
            }
        }

        foreach (var kv in shellFileByOwner)
        {
            if (argAssignsByOwner.TryGetValue(kv.Key, out var argAssigns))
            {
                foreach (var assign in argAssigns)
                {
                    if (!reported.Contains(assign.Value) &&
                        OperationHelpers.IsDynamicStringExpression(block, assign.Value, assign, localMap))
                    {
                        reported.Add(assign.Value);
                        context.ReportDiagnostic(Diagnostic.Create(
                            DiagnosticDescriptors.CK0002ShellText,
                            assign.Syntax.GetLocation(),
                            kv.Value));
                    }
                }
            }

            if (kv.Key is ILocalSymbol localOwner)
            {
                CheckArgumentList(context, block, localOwner, kv.Value, localMap, reported);
            }
        }
    }

    private static ISymbol? GetStartInfoOwnerSymbol(IOperation? instance)
    {
        if (instance is null)
        {
            return null;
        }

        var u = OperationHelpers.Unwrap(instance);
        // Handle `proc.StartInfo.FileName` -> key by `proc`
        if (u is IPropertyReferenceOperation { Property.Name: "StartInfo" } startInfoProp && startInfoProp.Instance is not null)
        {
            return OperationHelpers.GetReferencedSymbol(startInfoProp.Instance);
        }

        return OperationHelpers.GetReferencedSymbol(u);
    }

    private static void ExtractFromInitializer(
        IObjectOrCollectionInitializerOperation initializer,
        ref string? fileName,
        ref IOperation? argumentsOp)
    {
        foreach (var init in initializer.Initializers)
        {
            if (init is ISimpleAssignmentOperation assign &&
                OperationHelpers.Unwrap(assign.Target) is IPropertyReferenceOperation prop)
            {
                if (string.Equals(prop.Property.Name, "FileName", StringComparison.Ordinal))
                {
                    fileName = OperationHelpers.GetConstantString(assign.Value);
                }
                else if (string.Equals(prop.Property.Name, "Arguments", StringComparison.Ordinal))
                {
                    argumentsOp = assign.Value;
                }
            }
        }
    }

    private static void CheckArgumentList(
        OperationBlockAnalysisContext context,
        IOperation block,
        ILocalSymbol psiLocal,
        string fileName,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<IOperation> reported)
    {
        var sawShellFlag = false;
        foreach (var op in block.DescendantsAndSelf())
        {
            if (op is IInvocationOperation addCall &&
                string.Equals(addCall.TargetMethod.Name, "Add", StringComparison.Ordinal) &&
                addCall.Arguments.Length == 1 &&
                addCall.Instance is IPropertyReferenceOperation { Property.Name: "ArgumentList" } argListProp &&
                argListProp.Instance is not null)
            {
                var owner = GetStartInfoOwnerSymbol(argListProp.Instance);
                if (!SymbolEqualityComparer.Default.Equals(owner, psiLocal))
                {
                    continue;
                }

                var argText = OperationHelpers.GetConstantString(addCall.Arguments[0].Value);
                if (argText is not null && IsShellCommandFlag(argText))
                {
                    sawShellFlag = true;
                    continue;
                }

                if (sawShellFlag &&
                    !reported.Contains(addCall) &&
                    OperationHelpers.IsDynamicStringExpression(block, addCall.Arguments[0].Value, addCall, localMap))
                {
                    reported.Add(addCall);
                    context.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0002ShellText,
                        addCall.Syntax.GetLocation(),
                        fileName));
                }
            }
        }
    }

    private static ILocalSymbol? FindAssignedLocal(IOperation creation)
    {
        var parent = creation.Parent;
        while (parent is IConversionOperation or IParenthesizedOperation)
        {
            parent = parent.Parent;
        }

        if (parent is IVariableInitializerOperation { Parent: IVariableDeclaratorOperation decl })
        {
            return decl.Symbol;
        }

        if (parent is ISimpleAssignmentOperation assign && OperationHelpers.Unwrap(assign.Target) is ILocalReferenceOperation lref)
        {
            return lref.Local;
        }

        return null;
    }

    private static bool IsShellExecutable(string file)
    {
        var slash = Math.Max(file.LastIndexOf('/'), file.LastIndexOf('\\'));
        var baseName = slash >= 0 ? file.Substring(slash + 1) : file;
        var lower = baseName.ToLowerInvariant();
        return lower is "sh" or "bash" or "zsh" or "dash" or "ash" or "ksh" or "cmd" or "cmd.exe" or "powershell" or "powershell.exe" or "pwsh" or "pwsh.exe";
    }

    private static bool IsShellCommandFlag(string arg)
    {
        var lower = arg.ToLowerInvariant();
        return lower is "-c" or "-lc" or "-xc" or "/c" or "-command" or "-encodedcommand";
    }
}
