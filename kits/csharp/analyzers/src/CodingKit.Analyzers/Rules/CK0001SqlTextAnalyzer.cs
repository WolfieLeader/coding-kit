using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Data;
using System.Linq;
using CodingKit.Analyzers.Diagnostics;
using CodingKit.Analyzers.Helpers;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Rules;

/// <summary>
/// Gap-filler for Dapper SQL methods and <c>CommandDefinition</c>.
/// ADO.NET <c>CommandText</c> is owned by <c>CA2100</c> and EF Core <c>FromSqlRaw</c>/<c>ExecuteSqlRaw</c>
/// are owned by <c>EF1002</c>/<c>EF1003</c> so each mistake reports once.
/// </summary>
[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CK0001SqlTextAnalyzer : DiagnosticAnalyzer
{
    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics =>
        ImmutableArray.Create(DiagnosticDescriptors.CK0001SqlText);

    public override void Initialize(AnalysisContext context)
    {
        // A Razor page or a source generator can call a helper too, and the helper is clean only when each call is checked.
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.Analyze | GeneratedCodeAnalysisFlags.ReportDiagnostics);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(StartCompilation);
    }

    private static void StartCompilation(CompilationStartAnalysisContext startContext)
    {
        var known = KnownTypes.For(startContext.Compilation);
        var helpers = new SqlHelperCalls(known);

        startContext.RegisterOperationBlockAction(ctx => AnalyzeBlock(ctx, known, helpers));
        startContext.RegisterSymbolAction(ctx => helpers.AddImplementations((INamedTypeSymbol)ctx.Symbol), SymbolKind.NamedType);
        startContext.RegisterCompilationEndAction(helpers.Report);
    }

    private static void AnalyzeBlock(OperationBlockAnalysisContext context, KnownTypes known, SqlHelperCalls helpers)
    {
        foreach (var block in context.OperationBlocks)
        {
            var localMap = OperationHelpers.BuildLocalAssignmentMap(block);

            foreach (var op in block.DescendantsAndSelf())
            {
                if (op is IInvocationOperation inv)
                {
                    var isDapper = SqlHelpers.IsDapperSinkMethod(inv.TargetMethod, known);
                    if (isDapper || SymbolEqualityComparer.Default.Equals(inv.TargetMethod.ContainingAssembly, context.Compilation.Assembly))
                    {
                        CheckCall(context, block, inv, inv.Arguments, inv.TargetMethod.Name, isDapper, known, helpers, localMap);
                    }
                }
                else if (op is IObjectCreationOperation creation && known.CommandDefinition.IsExactly(creation.Type))
                {
                    CheckCall(context, block, creation, creation.Arguments, "CommandDefinition", isDapper: true, known, helpers, localMap);
                }
                else if (op is IMethodReferenceOperation { Parent: not INameOfOperation } reference)
                {
                    helpers.AddReference(reference.Method);
                }
                else if (op is IDynamicInvocationOperation { Operation: IDynamicMemberReferenceOperation member })
                {
                    helpers.AddDynamicCall(member.MemberName);
                }
            }
        }
    }

    private static void CheckCall(
        OperationBlockAnalysisContext context,
        IOperation block,
        IOperation call,
        ImmutableArray<IArgumentOperation> arguments,
        string name,
        bool isDapper,
        KnownTypes known,
        SqlHelperCalls helpers,
        Dictionary<ILocalSymbol, List<IOperation>> localMap)
    {
        foreach (var arg in arguments)
        {
            if (!SqlHelpers.IsSqlText(arg.Parameter) ||
                !OperationHelpers.IsDynamicStringExpression(block, arg.Value, call, localMap) ||
                IsProcedureOfThisClass(arguments, arg.Value))
            {
                continue;
            }

            var forwarded = FindForwardedParameter(block, arg.Value);
            if (isDapper && forwarded is null)
            {
                context.ReportDiagnostic(Diagnostic.Create(DiagnosticDescriptors.CK0001SqlText, call.Syntax.GetLocation(), name));
            }
            else
            {
                helpers.AddCall(isDapper ? null : arg.Parameter, forwarded, call.Syntax.GetLocation(), name);
            }
        }
    }

    /// <summary>
    /// <c>$"[{Schema}].[User_Update]"</c> as the name of a stored procedure, where the class itself sets <c>Schema</c>.
    /// </summary>
    private static bool IsProcedureOfThisClass(ImmutableArray<IArgumentOperation> arguments, IOperation text) =>
        arguments.Any(static argument => argument.Parameter?.Name == "commandType" &&
            OperationHelpers.Unwrap(argument.Value) is { ConstantValue: { HasValue: true, Value: (int)CommandType.StoredProcedure } }) &&
        OperationHelpers.Unwrap(text) is IInterpolatedStringOperation name &&
        name.Parts.OfType<IInterpolationOperation>().All(static hole =>
            OperationHelpers.Unwrap(hole.Expression) is IPropertyReferenceOperation { Instance: IInstanceReferenceOperation, Property: { SetMethod.DeclaredAccessibility: Accessibility.Private } property } &&
            IsSetByConstructorOnly(property));

    /// <summary>Each value is a literal, <c>typeof(T).Name</c>, or a parameter of the constructor as it is.</summary>
    private static bool IsSetByConstructorOnly(IPropertySymbol property)
    {
        var values = new List<ExpressionSyntax?>();
        foreach (var node in property.ContainingType.DeclaringSyntaxReferences.SelectMany(static part => part.GetSyntax().DescendantNodes()))
        {
            if (node is PropertyDeclarationSyntax declared && declared.Identifier.ValueText == property.Name)
            {
                var isAuto = declared.AccessorList?.Accessors.All(static accessor => accessor is { Body: null, ExpressionBody: null }) is true;
                values.Add(isAuto ? declared.Initializer?.Value : declared.Type);
            }
            else if (node is AssignmentExpressionSyntax assign && Names(assign.Left).Contains(property.Name))
            {
                values.Add(assign.Left is TupleExpressionSyntax ? assign.Left : assign.Right);
            }
        }

        return values.Count > 0 && values.All(static value => value switch
        {
            null or LiteralExpressionSyntax or MemberAccessExpressionSyntax { Expression: TypeOfExpressionSyntax, Name.Identifier.ValueText: "Name" } => true,
            IdentifierNameSyntax { Identifier.ValueText: var given } => value.FirstAncestorOrSelf<ConstructorDeclarationSyntax>() is { } constructor &&
                constructor.ParameterList.Parameters.Any(parameter => parameter.Identifier.ValueText == given) &&
                !constructor.DescendantNodes().OfType<AssignmentExpressionSyntax>().Any(assign => Names(assign.Left).Contains(given)),
            _ => false,
        });

        static IEnumerable<string> Names(ExpressionSyntax target) =>
            target.DescendantNodesAndSelf().OfType<IdentifierNameSyntax>().Select(static name => name.Identifier.ValueText);
    }

    /// <summary>
    /// The method's own <c>sql</c> parameter when it is passed on unchanged: <c>Task RunAsync(string sql) => db.ExecuteAsync(sql)</c>.
    /// </summary>
    private static IParameterSymbol? FindForwardedParameter(IOperation block, IOperation value) =>
        OperationHelpers.Unwrap(value) is IParameterReferenceOperation { Parameter: { RefKind: RefKind.None } parameter } &&
        SqlHelpers.IsSqlText(parameter) &&
        parameter.ContainingSymbol is IMethodSymbol { MethodKind: MethodKind.Ordinary or MethodKind.LocalFunction or MethodKind.ExplicitInterfaceImplementation, PartialDefinitionPart: null } &&
        !block.DescendantsAndSelf().Any(op => OperationHelpers.Writes(op, parameter))
            ? parameter
            : null;

    /// <summary>
    /// A request handler, a hub method, a view component, and any method with an attribute, because a framework may call it with input:
    /// <c>[McpServerTool]</c>, <c>[Function]</c>, <c>[OperationContract]</c>.
    /// </summary>
    private static bool IsCalledFromOutside(IMethodSymbol method, KnownTypes known) =>
        HttpHelpers.IsHttpHandlerMethod(method, known) ||
        known.FrameworkCalled.Matches(method.ContainingType) ||
        known.ViewComponentAttribute.MatchesAnyAttribute(method.ContainingType) ||
        method.ContainingType.Name.EndsWith("ViewComponent", StringComparison.Ordinal) ||
        method.GetAttributes().Any(static attribute => attribute.AttributeClass?.ContainingNamespace.ToDisplayString() is not
            ("System" or "System.Diagnostics" or "System.Diagnostics.CodeAnalysis" or "System.Runtime.CompilerServices"));

    /// <summary>
    /// The calls that need the whole project. A helper that forwards its <c>sql</c> is clean when each call of it can be
    /// checked instead, whichever interface, base class or extension block the call goes through.
    /// </summary>
    private sealed class SqlHelperCalls(KnownTypes known)
    {
        private readonly object gate = new();
        private readonly List<(IParameterSymbol? Target, IParameterSymbol? Forwarded, Location Location, string Name)> calls = [];
        private readonly Dictionary<ISymbol, List<IMethodSymbol>> interfaceMembers = new(SymbolEqualityComparer.Default);
        private readonly HashSet<ISymbol> references = new(SymbolEqualityComparer.Default);
        private readonly HashSet<string> dynamicCalls = [];

        /// <summary>Adds a call that passes text to <paramref name="target"/>, or to Dapper itself when it is null.</summary>
        public void AddCall(IParameterSymbol? target, IParameterSymbol? forwarded, Location location, string name)
        {
            lock (gate)
            {
                calls.Add((target?.OriginalDefinition, forwarded, location, name));
            }
        }

        /// <summary>
        /// Links the methods of a type to the interface members they implement. The method can come from a base class that
        /// doesn't know the interface: <c>class Repo : DbBase, IRepo;</c>.
        /// </summary>
        public void AddImplementations(INamedTypeSymbol type)
        {
            foreach (var member in type.AllInterfaces.SelectMany(static contract => contract.GetMembers()).OfType<IMethodSymbol>())
            {
                if (!member.Parameters.Any(static parameter => parameter.Type.SpecialType == SpecialType.System_String) ||
                    type.FindImplementationForInterfaceMember(member) is not IMethodSymbol method || !method.Parameters.Any(SqlHelpers.IsSqlText) ||
                    // A default interface method that the type inherits is its own implementation.
                    SymbolEqualityComparer.Default.Equals(method.OriginalDefinition, member.OriginalDefinition))
                {
                    continue;
                }

                lock (gate)
                {
                    if (!interfaceMembers.TryGetValue(method.OriginalDefinition, out var members))
                    {
                        interfaceMembers[method.OriginalDefinition] = members = [];
                    }

                    members.Add(member.OriginalDefinition);
                }
            }
        }

        public void AddReference(IMethodSymbol method)
        {
            lock (gate)
            {
                references.Add(method.OriginalDefinition);
            }
        }

        public void AddDynamicCall(string name)
        {
            lock (gate)
            {
                dynamicCalls.Add(name);
            }
        }

        public void Report(CompilationAnalysisContext context)
        {
            var helpers = calls.Where(static call => call.Forwarded is not null)
                .Select(call => (Call: call, Declarations: FindDeclarations(call.Forwarded!)))
                .Where(helper => helper.Declarations.All(AreCallsChecked))
                .ToList();
            var sentToDapper = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
            bool IsSent(IParameterSymbol? target) => target is null || sentToDapper.Contains(target);

            int before;
            do
            {
                before = sentToDapper.Count;
                foreach (var helper in helpers.Where(helper => IsSent(helper.Call.Target)))
                {
                    sentToDapper.UnionWith(helper.Declarations);
                }
            }
            while (sentToDapper.Count > before);

            foreach (var call in calls.Except(helpers.Select(static helper => helper.Call)).Where(call => IsSent(call.Target)))
            {
                context.ReportDiagnostic(Diagnostic.Create(DiagnosticDescriptors.CK0001SqlText, call.Location, call.Name));
            }
        }

        // False for a parameter that a call isn't checked by, such as `Run(string text)`, and for a method whose calls are
        // hidden: `Func<string, Task> run = RunAsync;`, `MapPost("/", RunAsync)`, `RunAsync(row.Text)` with a dynamic row.
        private bool AreCallsChecked(IParameterSymbol declared) =>
            SqlHelpers.IsSqlText(declared) &&
            declared.ContainingSymbol is IMethodSymbol method &&
            !IsCalledFromOutside(method, known) &&
            !references.Contains(method) &&
            !dynamicCalls.Contains(method.Name);

        /// <summary>
        /// The parameter in each method that a call can name to reach this one: the methods it overrides, the interface
        /// members it implements, and the static form of an extension block's member, <c>DbExtensions.Run(db, sql)</c>.
        /// </summary>
        private List<IParameterSymbol> FindDeclarations(IParameterSymbol parameter)
        {
            var found = new List<IParameterSymbol>();
            var visited = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
            void Add(IMethodSymbol method, int ordinal)
            {
                if (visited.Add(method.OriginalDefinition))
                {
                    found.Add(method.OriginalDefinition.Parameters[ordinal]);
                }
            }

            Add((IMethodSymbol)parameter.ContainingSymbol, parameter.Ordinal);
            for (var i = 0; i < found.Count; i++)
            {
                var declared = found[i];
                var method = (IMethodSymbol)declared.ContainingSymbol;
                if (method.OverriddenMethod is { } overridden)
                {
                    Add(overridden, declared.Ordinal);
                }

                if (interfaceMembers.TryGetValue(method, out var members))
                {
                    members.ForEach(member => Add(member, declared.Ordinal));
                }

                // The static form of an instance member takes the receiver first.
                if (method.AssociatedExtensionImplementation is { } implementation)
                {
                    Add(implementation, declared.Ordinal + implementation.Parameters.Length - method.Parameters.Length);
                }
            }

            return found;
        }
    }
}
