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
public sealed class CK0004FilePathAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0004FilePath);

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);
        var mappedHandlers = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
        var pending = new List<(IMethodSymbol Method, Location Location, string SinkName)>();
        var gate = new object();

        startContext.RegisterOperationBlockAction(ctx =>
        {
            foreach (var block in ctx.OperationBlocks)
            {
                var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

                foreach (var op in block.DescendantsAndSelf())
                {
                    if (op is IInvocationOperation mapInv)
                    {
                        HttpHelpers.CollectMappedHandler(mapInv, known, mappedHandlers, gate);
                    }

                    if (op is IInvocationOperation inv && IsFileSystemMethod(inv.TargetMethod, known))
                    {
                        CheckSink(ctx, block, FindPathArguments(inv), inv, $"{inv.TargetMethod.ContainingType.Name}.{inv.TargetMethod.Name}", known, localMap, pending, gate);
                    }
                    else if (op is IObjectCreationOperation creation &&
                             known.PathOpeningStream.IsExactly(creation.Type))
                    {
                        var pathArg = OperationHelpers.GetArgument(creation.Arguments, "path", 0)
                            ?? OperationHelpers.GetArgument(creation.Arguments, "fileName", 0);
                        if (pathArg is not null && pathArg.Type?.SpecialType == SpecialType.System_String)
                        {
                            CheckSink(ctx, block, [pathArg], creation, creation.Type!.Name, known, localMap, pending, gate);
                        }
                    }
                }
            }
        });

        startContext.RegisterCompilationEndAction(endCtx =>
        {
            foreach (var item in pending)
            {
                if (mappedHandlers.Contains(item.Method))
                {
                    endCtx.ReportDiagnostic(Diagnostic.Create(
                        DiagnosticDescriptors.CK0004FilePath,
                        item.Location,
                        item.SinkName));
                }
            }
        });
    }

    private static void CheckSink(
        OperationBlockAnalysisContext context,
        IOperation block,
        List<IOperation> pathArgs,
        IOperation sinkOp,
        string sinkName,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        List<(IMethodSymbol Method, Location Location, string SinkName)> pending,
        object gate)
    {
        var method = HttpHelpers.EnclosingMethod(sinkOp, context.OwningSymbol);
        var action = method is not null && IsCalledByAspNet(method, known) ? method : null;
        bool IsUnsafe(IMethodSymbol? handler, bool isMapped) =>
            pathArgs.Any(path => IsUnsafePath(block, path, sinkOp, handler, known, localMap, assumeMethodIsHttpHandler: isMapped)) &&
            !IsPassedToOwnFunction(block, pathArgs, localMap);

        if (IsUnsafe(action, isMapped: false))
        {
            context.ReportDiagnostic(Diagnostic.Create(
                DiagnosticDescriptors.CK0004FilePath,
                sinkOp.Syntax.GetLocation(),
                sinkName));
        }
        else if (method is not null && action is null && IsUnsafe(method, isMapped: true))
        {
            lock (gate)
            {
                pending.Add((method, sinkOp.Syntax.GetLocation(), sinkName));
            }
        }
    }

    // A private helper, and a class that is only named `RestoreHandler`, get a path from their own code.
    private static bool IsCalledByAspNet(IMethodSymbol method, KnownTypes known) =>
        (method.DeclaredAccessibility == Accessibility.Public &&
            (known.Controller.Matches(method.ContainingType) || known.ApiControllerAttribute.MatchesAnyAttribute(method.ContainingType))) ||
        known.RouteAttribute.MatchesAnyAttribute(method) ||
        method.Parameters.Any(parameter => known.HttpInput.Matches(parameter.Type) || known.BindingAttribute.MatchesAnyAttribute(parameter));

    /// <summary><c>if (!names.IsValidPath(name)) return NotFound();</c>: a function of the project got the value, and can check it.</summary>
    private static bool IsPassedToOwnFunction(IOperation block, List<IOperation> paths, Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        var values = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
        var pending = new Stack<IOperation>(paths);
        while (pending.Count > 0)
        {
            foreach (var op in pending.Pop().DescendantsAndSelf())
            {
                if (OperationHelpers.GetReferencedSymbol(op) is { } value and (ILocalSymbol or IParameterSymbol) && values.Add(value) && value is ILocalSymbol local)
                {
                    OperationHelpers.AssignmentsOf(localMap, local).ForEach(pending.Push);
                }
            }
        }

        return block.Descendants().Any(op => op is IInvocationOperation call &&
            OperationHelpers.RootNamespace(call.TargetMethod) is not ("System" or "Microsoft") &&
            call.Arguments.SelectMany(static argument => argument.Value.DescendantsAndSelf())
                .Any(part => OperationHelpers.GetReferencedSymbol(part) is { } used && values.Contains(used)));
    }

    private static bool IsUnsafePath(
        IOperation block,
        IOperation pathArg,
        IOperation sinkOp,
        IMethodSymbol? method,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        bool assumeMethodIsHttpHandler)
    {
        if (OperationHelpers.IsConstantOrLiteral(pathArg, localMap) ||
            !HttpHelpers.IsRequestInput(block, pathArg, method, known, localMap, assumeMethodIsHttpHandler))
        {
            return false;
        }

        if (HasSafeRootContainmentCheck(block, pathArg, sinkOp, known, localMap))
        {
            return false;
        }

        return true;
    }

    /// <summary>
    /// Recognizes canonical Path.GetFullPath(...) guarded by a controlling branch checking
    /// StartsWith(root + Path.DirectorySeparatorChar) or StartsWith(root + "/").
    /// Rejects discarded `_ = full.StartsWith(...)` and rejects StartsWith(root) without a trailing separator.
    /// </summary>
    private static bool HasSafeRootContainmentCheck(
        IOperation block,
        IOperation pathArg,
        IOperation sinkOp,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        var pathSym = OperationHelpers.GetReferencedSymbol(pathArg);
        if (pathSym is null)
        {
            return false;
        }

        var hasFullPath = false;
        if (pathSym is ILocalSymbol local)
        {
            foreach (var a in OperationHelpers.AssignmentsOf(localMap, local))
            {
                if (OperationHelpers.Unwrap(a) is IInvocationOperation inv &&
                    known.Path.IsExactly(inv.TargetMethod.ContainingType) &&
                    string.Equals(inv.TargetMethod.Name, "GetFullPath", StringComparison.Ordinal))
                {
                    hasFullPath = true;
                }
            }
        }

        if (!hasFullPath)
        {
            return false;
        }

        return OperationHelpers.IsGuardedByCondition(sinkOp, pathSym, (cond, isNegated) =>
        {
            if (isNegated)
            {
                return false;
            }

            if (OperationHelpers.Unwrap(cond) is IInvocationOperation inv &&
                string.Equals(inv.TargetMethod.Name, "StartsWith", StringComparison.Ordinal) &&
                SymbolEqualityComparer.Default.Equals(OperationHelpers.GetReferencedSymbol(inv.Instance), pathSym))
            {
                var prefixArg = OperationHelpers.GetArgument(inv.Arguments, "value", 0);
                return prefixArg is not null && HasTrailingSeparator(prefixArg, known);
            }

            return false;
        }, localMap);
    }

    private static bool HasTrailingSeparator(IOperation expr, KnownTypes known)
    {
        var constPrefix = OperationHelpers.GetConstantString(expr);
        if (constPrefix is not null)
        {
            return constPrefix.EndsWith("/", StringComparison.Ordinal) || constPrefix.EndsWith("\\", StringComparison.Ordinal);
        }

        var op = OperationHelpers.Unwrap(expr);
        if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin)
        {
            var rightConst = OperationHelpers.GetConstantString(bin.RightOperand);
            if (rightConst is "/" or "\\")
            {
                return true;
            }

            if (OperationHelpers.Unwrap(bin.RightOperand) is IFieldReferenceOperation field &&
                known.Path.IsExactly(field.Field.ContainingType) &&
                field.Field.Name is "DirectorySeparatorChar" or "AltDirectorySeparatorChar")
            {
                return true;
            }
        }

        return false;
    }

    private static List<IOperation> FindPathArguments(IInvocationOperation inv)
    {
        var paths = new List<IOperation>(2);
        foreach (var arg in inv.Arguments)
        {
            var param = arg.Parameter;
            if (param is null || param.Type.SpecialType != SpecialType.System_String)
            {
                continue;
            }

            if (param.Name is "path" or "fileName" or "physicalPath" or "sourceFileName" or "destFileName"
                or "destinationFileName" or "destinationBackupFileName")
            {
                paths.Add(arg.Value);
            }
        }

        return paths;
    }

    private static bool IsFileSystemMethod(IMethodSymbol method, KnownTypes known)
    {
        var type = method.ContainingType;
        if (known.File.IsExactly(type))
        {
            return method.Name is "ReadAllText" or "ReadAllTextAsync" or "ReadAllBytes" or "ReadAllBytesAsync"
                or "ReadAllLines" or "ReadAllLinesAsync" or "ReadLines" or "ReadLinesAsync" or "Open" or "OpenRead" or "OpenWrite" or "OpenText"
                or "WriteAllText" or "WriteAllTextAsync" or "WriteAllBytes" or "WriteAllBytesAsync"
                or "WriteAllLines" or "WriteAllLinesAsync"
                or "AppendAllText" or "AppendAllTextAsync" or "AppendAllBytes" or "AppendAllBytesAsync"
                or "AppendAllLines" or "AppendAllLinesAsync" or "AppendText" or "CreateText"
                or "Create" or "Delete" or "Exists" or "Copy" or "Move" or "Replace";
        }

        if (known.Directory.IsExactly(type))
        {
            return method.Name is "GetFiles" or "EnumerateFiles" or "Delete" or "CreateDirectory" or "Exists";
        }

        // Results.File(path) / TypedResults.PhysicalFile(path) / ControllerBase.PhysicalFile(path)
        if (known.Results.IsExactly(type) || known.Controller.Matches(type))
        {
            if (method.Name is "File" or "PhysicalFile")
            {
                // Only string-path overloads (not byte[] or Stream overloads).
                foreach (var p in method.Parameters)
                {
                    if (p.Name is "path" or "fileName" or "physicalPath" && p.Type.SpecialType == SpecialType.System_String)
                    {
                        return true;
                    }
                }
            }
        }

        return false;
    }
}
