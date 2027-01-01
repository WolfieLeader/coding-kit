using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Helpers;

internal static class OperationHelpers
{
    // "Tests", "UnitTests" and "ShopIntegrationTests", and not "LabTests".
    private static readonly Regex TestMarkerRe = new Regex(
        @"(?:^\.?|Unit|Integration|Functional|Acceptance|EndToEnd|E2E)Tests?$",
        RegexOptions.Compiled);

    public static IOperation Unwrap(IOperation operation)
    {
        while (true)
        {
            switch (operation)
            {
                case IConversionOperation conv:
                    operation = conv.Operand;
                    continue;
                case IParenthesizedOperation paren:
                    operation = paren.Operand;
                    continue;
                case IArgumentOperation arg:
                    operation = arg.Value;
                    continue;
                default:
                    return operation;
            }
        }
    }

    /// <summary>
    /// Unwraps Span/Memory view adapters such as <c>nonce.AsSpan()</c>, <c>nonce.AsMemory()</c>,
    /// <c>nonce.Slice(...)</c>, or <c>new Span&lt;byte&gt;(nonce)</c> to reach the underlying buffer.
    /// </summary>
    public static IOperation UnwrapSpanView(IOperation expr, KnownTypes known)
    {
        var op = Unwrap(expr);
        while (true)
        {
            if (op is IInvocationOperation inv &&
                inv.TargetMethod.Name is "AsSpan" or "AsMemory" or "Slice")
            {
                var target = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
                if (target is not null)
                {
                    op = Unwrap(target);
                    continue;
                }
            }

            if (op is IObjectCreationOperation creation &&
                known.ByteBuffer.IsExactly(creation.Type) &&
                creation.Arguments.Length > 0)
            {
                op = Unwrap(creation.Arguments[0].Value);
                continue;
            }

            return op;
        }
    }

    /// <summary>
    /// Resolves an argument safely even when callers use C# named arguments in arbitrary order.
    /// </summary>
    public static IOperation? GetArgument(ImmutableArray<IArgumentOperation> args, string? paramName, int ordinal)
    {
        if (paramName is not null)
        {
            for (var i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i].Parameter?.Name, paramName, StringComparison.Ordinal))
                {
                    return args[i].Value;
                }
            }
        }

        for (var i = 0; i < args.Length; i++)
        {
            if (args[i].Parameter?.Ordinal == ordinal)
            {
                return args[i].Value;
            }
        }

        return ordinal >= 0 && ordinal < args.Length ? args[ordinal].Value : null;
    }

    public static string? GetConstantString(IOperation? operation)
    {
        if (operation is null)
        {
            return null;
        }

        var op = Unwrap(operation);
        if (op.ConstantValue.HasValue && op.ConstantValue.Value is string s)
        {
            return s;
        }

        if (GetReferencedSymbol(op) is { } symbol && TryGetStaticStringLiteral(symbol, out var text))
        {
            return text;
        }

        if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin)
        {
            var left = GetConstantString(bin.LeftOperand);
            var right = GetConstantString(bin.RightOperand);
            if (left is not null && right is not null)
            {
                return left + right;
            }
        }

        return null;
    }

    private static bool TryGetStaticStringLiteral(ISymbol symbol, out string? value)
    {
        value = null;
        return symbol is IFieldSymbol { IsStatic: true, IsReadOnly: true } or IPropertySymbol { IsStatic: true, SetMethod: null } &&
               TryGetInitializerText(symbol, out value);
    }

    private static bool TryGetInitializerText(ISymbol symbol, out string? value)
    {
        value = null;
        foreach (var syntaxRef in symbol.DeclaringSyntaxReferences)
        {
            var text = syntaxRef.GetSyntax() switch
            {
                VariableDeclaratorSyntax field => field.Initializer?.Value,
                PropertyDeclarationSyntax property => property.ExpressionBody?.Expression ?? property.Initializer?.Value,
                _ => null,
            };
            if (text is not null && TryEvaluateConstantStringSyntax(text, out value))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>The constant that a <c>readonly</c> field always holds, or null when it isn't known or a constructor sets the field.</summary>
    public static string? GetReadOnlyText(IFieldSymbol field)
    {
        if (!field.IsReadOnly || !TryGetInitializerText(field, out var text))
        {
            return null;
        }

        var isSetAgain = field.ContainingType.DeclaringSyntaxReferences
            .SelectMany(static declaration => declaration.GetSyntax().DescendantNodes().OfType<AssignmentExpressionSyntax>())
            .Any(assign => assign.Left switch
            {
                IdentifierNameSyntax name => name.Identifier.ValueText == field.Name,
                MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax } member => member.Name.Identifier.ValueText == field.Name,
                _ => false,
            });
        return isSetAgain ? null : text;
    }

    // A static readonly string is set once at startup, so no request can change it.
    private static bool IsFixedStaticString(IOperation op) =>
        op switch
        {
            IFieldReferenceOperation field => field.Field is { IsStatic: true, IsReadOnly: true, Type.SpecialType: SpecialType.System_String },
            IPropertyReferenceOperation property => TryGetStaticStringLiteral(property.Property, out _),
            _ => false,
        };

    /// <summary>
    /// Text that a static map gives for a key: <c>Map[key]</c>, <c>Map.GetValueOrDefault(key, "id")</c>, or the value
    /// of <c>Map.TryGetValue(key, out var value)</c>. The key picks among texts that are in the map since startup.
    /// </summary>
    private static bool IsStartupMapText(IOperation op, Dictionary<ILocalSymbol, List<IOperation>>? localMap, HashSet<ISymbol>? visited)
    {
        if (op is IPropertyReferenceOperation { Property.IsIndexer: true, Instance: { } indexed })
        {
            return IsStartupTextMap(indexed);
        }

        if (op is not IInvocationOperation { TargetMethod.Name: "TryGetValue" or "GetValueOrDefault" } lookup)
        {
            return false;
        }

        var map = lookup.Instance ?? GetArgument(lookup.Arguments, "dictionary", 0);
        if (map is null || !IsStartupTextMap(map))
        {
            return false;
        }

        foreach (var arg in lookup.Arguments)
        {
            if (string.Equals(arg.Parameter?.Name, "defaultValue", StringComparison.Ordinal) && !IsConstantOrLiteral(arg.Value, localMap, visited))
            {
                return false;
            }
        }

        return true;
    }

    private static bool IsStartupTextMap(IOperation operation)
    {
        var symbol = GetReferencedSymbol(operation);
        var type = symbol switch
        {
            IFieldSymbol { IsStatic: true, IsReadOnly: true } field => field.Type,
            IPropertySymbol { IsStatic: true, SetMethod: null } property => property.Type,
            _ => null,
        };
        if (symbol is null || type is not INamedTypeSymbol { TypeArguments: { Length: 2 } arguments } || arguments[1].SpecialType != SpecialType.System_String)
        {
            return false;
        }

        // Nothing can add to these. Another map counts when its own declaration fills it, because an empty one is
        // filled later, and a concurrent one is a cache.
        return type.ContainingNamespace.ToDisplayString() switch
        {
            "System.Collections.Frozen" or "System.Collections.Immutable" => true,
            "System.Collections.Concurrent" => false,
            _ => symbol.DeclaringSyntaxReferences.Any(static declaration => declaration.GetSyntax().DescendantNodes().Any(static node =>
                node is InitializerExpressionSyntax { Expressions.Count: > 0 } or CollectionExpressionSyntax { Elements.Count: > 0 })),
        };
    }

    private static bool TryEvaluateConstantStringSyntax(ExpressionSyntax expr, out string? value)
    {
        value = null;
        if (expr is ParenthesizedExpressionSyntax paren)
        {
            return TryEvaluateConstantStringSyntax(paren.Expression, out value);
        }

        if (expr is LiteralExpressionSyntax lit && lit.Token.Value is string s)
        {
            value = s;
            return true;
        }

        if (expr is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Empty", Expression: PredefinedTypeSyntax or IdentifierNameSyntax { Identifier.ValueText: "String" } })
        {
            value = string.Empty;
            return true;
        }

        if (expr is BinaryExpressionSyntax bin &&
            bin.IsKind(Microsoft.CodeAnalysis.CSharp.SyntaxKind.AddExpression) &&
            TryEvaluateConstantStringSyntax(bin.Left, out var left) &&
            TryEvaluateConstantStringSyntax(bin.Right, out var right))
        {
            value = left + right;
            return true;
        }

        return false;
    }

    public static bool IsConstantOrLiteral(
        IOperation? operation,
        Dictionary<ILocalSymbol, List<IOperation>>? localMap = null,
        HashSet<ISymbol>? visited = null)
    {
        if (operation is null)
        {
            return true;
        }

        var op = Unwrap(operation);
        if (op.ConstantValue.HasValue)
        {
            return true;
        }

        if (IsFixedStaticString(op) || IsStartupMapText(op, localMap, visited))
        {
            return true;
        }

        if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin)
        {
            return IsConstantOrLiteral(bin.LeftOperand, localMap, visited) &&
                   IsConstantOrLiteral(bin.RightOperand, localMap, visited);
        }

        if (op is IConditionalOperation cond)
        {
            return IsConstantOrLiteral(cond.WhenTrue, localMap, visited) &&
                   IsConstantOrLiteral(cond.WhenFalse, localMap, visited);
        }

        if (op is ICoalesceOperation coal)
        {
            return IsConstantOrLiteral(coal.Value, localMap, visited) &&
                   IsConstantOrLiteral(coal.WhenNull, localMap, visited);
        }

        if (op is ISwitchExpressionOperation sw)
        {
            foreach (var arm in sw.Arms)
            {
                if (!IsConstantOrLiteral(arm.Value, localMap, visited))
                {
                    return false;
                }
            }

            return sw.Arms.Length > 0;
        }

        if (op is ILocalReferenceOperation local && localMap is not null)
        {
            visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
            if (!visited.Add(local.Local))
            {
                return true;
            }

            if (!localMap.TryGetValue(local.Local, out var assigns) || assigns.Count == 0)
            {
                return false;
            }

            for (var i = 0; i < assigns.Count; i++)
            {
                if (!IsConstantOrLiteral(assigns[i], localMap, visited))
                {
                    return false;
                }
            }

            return true;
        }

        return false;
    }

    public static bool IsNullOrEmptyConstant(IOperation operation)
    {
        var op = Unwrap(operation);
        return op.ConstantValue is { HasValue: true, Value: null or "" } ||
               op is IFieldReferenceOperation { Field: { Name: "Empty", ContainingType.SpecialType: SpecialType.System_String } };
    }

    public static string? GetSymbolName(IOperation? operation)
    {
        if (operation is null)
        {
            return null;
        }

        var op = Unwrap(operation);
        return op switch
        {
            ILocalReferenceOperation local => local.Local.Name,
            IParameterReferenceOperation param => param.Parameter.Name,
            IPropertyReferenceOperation prop => prop.Property.Name,
            IFieldReferenceOperation field => field.Field.Name,
            _ => null,
        };
    }

    public static ISymbol? GetReferencedSymbol(IOperation? operation)
    {
        if (operation is null)
        {
            return null;
        }

        var op = Unwrap(operation);
        return op switch
        {
            ILocalReferenceOperation local => local.Local,
            IParameterReferenceOperation param => param.Parameter,
            IPropertyReferenceOperation prop => prop.Property,
            IFieldReferenceOperation field => field.Field,
            _ => null,
        };
    }

    /// <summary>
    /// Builds an O(N) lookup table mapping every local variable in an operation block to all
    /// initializer, simple assignment, compound assignment (+=), and out-parameter sources.
    /// </summary>
    public static Dictionary<ILocalSymbol, List<IOperation>> BuildLocalAssignmentMap(IOperation root)
    {
        var map = new Dictionary<ILocalSymbol, List<IOperation>>(SymbolEqualityComparer.Default);

        static void Add(Dictionary<ILocalSymbol, List<IOperation>> m, ILocalSymbol sym, IOperation value)
        {
            if (!m.TryGetValue(sym, out var list))
            {
                list = new List<IOperation>(2);
                m[sym] = list;
            }

            list.Add(value);
        }

        foreach (var op in root.DescendantsAndSelf())
        {
            if (op is IVariableDeclaratorOperation { Initializer: not null } decl)
            {
                Add(map, decl.Symbol, decl.Initializer.Value);
            }
            else if (op is ISimpleAssignmentOperation assign &&
                     Unwrap(assign.Target) is ILocalReferenceOperation localRef)
            {
                Add(map, localRef.Local, assign.Value);
            }
            else if (op is ICompoundAssignmentOperation compound &&
                     Unwrap(compound.Target) is ILocalReferenceOperation compLocal)
            {
                Add(map, compLocal.Local, compound.Value);
            }
            else if (op is IInvocationOperation inv)
            {
                // Track `out` parameter destinations (e.g. Uri.TryCreate(url, UriKind.Absolute, out var u))
                foreach (var arg in inv.Arguments)
                {
                    if (arg.Parameter?.RefKind == RefKind.Out)
                    {
                        var target = Unwrap(arg.Value);
                        if (target is IDeclarationExpressionOperation { Expression: ILocalReferenceOperation outDecl })
                        {
                            Add(map, outDecl.Local, inv);
                        }
                        else if (target is ILocalReferenceOperation outLocal)
                        {
                            Add(map, outLocal.Local, inv);
                        }
                    }
                }
            }
        }

        return map;
    }

    public static List<IOperation> AssignmentsOf(Dictionary<ILocalSymbol, List<IOperation>> localMap, ILocalSymbol local) =>
        localMap.TryGetValue(local, out var assignments) ? assignments : [];

    /// <summary>
    /// The assignments whose value a local can still hold at <paramref name="use"/>: the last one that always runs
    /// before it, and those after that one that may run. An <c>if</c> always writes when each branch writes or leaves.
    /// </summary>
    public static List<IOperation> ReachingAssignments(Dictionary<ILocalSymbol, List<IOperation>> localMap, ILocalSymbol local, IOperation use)
    {
        var reaching = new List<IOperation>();
        foreach (var value in AssignmentsOf(localMap, local).Where(value => IsBefore(value, use)).OrderBy(static value => value.Syntax.SpanStart))
        {
            if (FindCertainWrite(value, local, use) is { } certain)
            {
                reaching.RemoveAll(earlier => IsBefore(earlier, certain));
            }

            if (CanReach(value, use))
            {
                reaching.Add(value);
            }
        }

        return reaching;
    }

    /// <summary>
    /// The assignments that an earlier round of a loop can leave in a local at <paramref name="use"/>, unless each round
    /// sets the local again before it.
    /// </summary>
    public static IEnumerable<IOperation> LoopAssignments(Dictionary<ILocalSymbol, List<IOperation>> localMap, ILocalSymbol local, IOperation use)
    {
        var assignments = AssignmentsOf(localMap, local);
        return assignments.Where(value =>
            FindSharedLoop(value, use) is { } loop &&
            !assignments.Any(other => IsBefore(other, use) && IsDescendantOrSelf(other, loop) && FindCertainWrite(other, local, use) is not null));
    }

    private static IOperation? FindSharedLoop(IOperation write, IOperation use)
    {
        var parent = write.Parent;
        while (parent is not null && !(parent is ILoopOperation && IsDescendantOrSelf(use, parent)))
        {
            parent = parent.Parent;
        }

        return parent;
    }

    /// <summary>True when <paramref name="op"/> can't be skipped on the way to <paramref name="use"/>, as in a branch, a <c>catch</c> or after it.</summary>
    public static bool AlwaysRunsBefore(IOperation op, ILocalSymbol local, IOperation use) =>
        IsBefore(op, use) && FindCertainWrite(op, local, use) is not null;

    public static bool IsBefore(IOperation first, IOperation second) => first.Syntax.SpanStart < second.Syntax.SpanStart;

    /// <summary>
    /// The write itself, or the <c>if</c> around it whose other branch writes or leaves too, when it always runs before
    /// <paramref name="use"/>. Null when it may be skipped.
    /// </summary>
    private static IOperation? FindCertainWrite(IOperation write, ILocalSymbol local, IOperation use)
    {
        var certain = write;
        for (IOperation child = write; child.Parent is { } parent; child = parent)
        {
            var mayBeSkipped = parent switch
            {
                IConditionalOperation conditional => child != conditional.Condition,
                ILoopOperation or ISwitchCaseOperation or ICatchClauseOperation or IAnonymousFunctionOperation or ILocalFunctionOperation => true,
                _ => false,
            };
            if (!mayBeSkipped || IsDescendantOrSelf(use, child))
            {
                continue;
            }

            if (parent is not IConditionalOperation branches || IsDescendantOrSelf(use, parent) ||
                (child == branches.WhenTrue ? branches.WhenFalse : branches.WhenTrue) is not { } otherBranch ||
                !WritesOrLeaves(otherBranch, local, use))
            {
                return null;
            }

            certain = parent;
        }

        return certain;
    }

    private static bool WritesOrLeaves(IOperation statement, ILocalSymbol local, IOperation use) =>
        LeavesMethod(statement, use) || statement switch
        {
            IBlockOperation block => block.Operations.Any(child => WritesOrLeaves(child, local, use)),
            IConditionalOperation { WhenFalse: { } whenFalse } conditional => WritesOrLeaves(conditional.WhenTrue, local, use) && WritesOrLeaves(whenFalse, local, use),
            IExpressionStatementOperation { Operation: ISimpleAssignmentOperation assign } =>
                SymbolEqualityComparer.Default.Equals(GetReferencedSymbol(assign.Target), local),
            _ => false,
        };

    /// <summary>False when the branch that writes returns or throws, or when the use is in the other branch.</summary>
    private static bool CanReach(IOperation write, IOperation use)
    {
        for (IOperation child = write; child.Parent is { } parent; child = parent)
        {
            if (parent is IConditionalOperation conditional && child != conditional.Condition && !IsDescendantOrSelf(use, child) &&
                (IsDescendantOrSelf(use, parent) || LeavesMethod(child, use)))
            {
                return false;
            }
        }

        return true;
    }

    /// <summary>True when <paramref name="branch"/> returns or throws, so <paramref name="use"/> doesn't run after it.</summary>
    private static bool LeavesMethod(IOperation branch, IOperation use) =>
        branch is IReturnOperation ||
        (branch is IThrowOperation && !IsCaughtBefore(branch, use)) ||
        (branch is IBlockOperation block && block.Operations.LastOrDefault() is { } last && LeavesMethod(last, use));

    /// <summary>True when a <c>catch</c> stops the exception and the method goes on to <paramref name="use"/>.</summary>
    private static bool IsCaughtBefore(IOperation thrown, IOperation use)
    {
        for (IOperation child = thrown; child.Parent is { } parent; child = parent)
        {
            if (parent is ITryOperation attempt && child == attempt.Body && !IsDescendantOrSelf(use, child) &&
                attempt.Catches.Any(handler => IsDescendantOrSelf(use, handler) || !LeavesMethod(handler.Handler, use)))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// True when <paramref name="symbol"/> can get another value in <paramref name="afterCheck"/>, the statements from
    /// its check to the sink, so the check says nothing about the value that the sink gets.
    /// </summary>
    private static bool IsReplaced(IEnumerable<IOperation> afterCheck, ISymbol symbol, IOperation sinkOp, Func<IOperation, bool> isStillChecked)
    {
        foreach (var statement in afterCheck)
        {
            foreach (var op in statement.DescendantsAndSelf())
            {
                if (Writes(op, symbol) && !(op is ISimpleAssignmentOperation or ICompoundAssignmentOperation or ICoalesceAssignmentOperation && isStillChecked(((IAssignmentOperation)op).Value)) &&
                    (IsBefore(op, sinkOp) || SharesLoop(op, sinkOp, statement)) && CanReach(op, sinkOp))
                {
                    return true;
                }
            }
        }

        return false;
    }

    /// <summary>True when <paramref name="op"/> can give <paramref name="symbol"/> another value.</summary>
    public static bool Writes(IOperation op, ISymbol symbol)
    {
        bool IsSymbol(IOperation target) => SymbolEqualityComparer.Default.Equals(GetReferencedSymbol(target), symbol);

        return op switch
        {
            IDeconstructionAssignmentOperation deconstruction => deconstruction.Target.DescendantsAndSelf().Any(IsSymbol),
            IAssignmentOperation assign => IsSymbol(assign.Target),
            IArgumentOperation { Parameter.RefKind: RefKind.Out or RefKind.Ref } argument => IsSymbol(argument.Value),
            _ => false,
        };
    }

    /// <summary>
    /// True for text made only of a checked value and constants, such as <c>s + " DESC"</c> or <c>s.Trim()</c>. A value
    /// from a fixed set stays one of a fixed set, whatever is done to it. A URL or path passed a check of its start, so
    /// there (<paramref name="keepStart"/>) the value must come first, with nothing cut from it.
    /// </summary>
    private static bool IsBuiltFrom(IOperation value, ISymbol symbol, Dictionary<ILocalSymbol, List<IOperation>>? localMap, bool keepStart)
    {
        bool IsConstant(IOperation part) => IsConstantOrLiteral(part, localMap);
        bool IsPart(IOperation part) => (!keepStart && IsConstant(part)) || IsBuiltFrom(part, symbol, localMap, keepStart);

        var op = Unwrap(value);
        if (SymbolEqualityComparer.Default.Equals(GetReferencedSymbol(op), symbol))
        {
            return true;
        }

        return op switch
        {
            IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } add =>
                IsPart(add.LeftOperand) && (IsConstant(add.RightOperand) || (!keepStart && IsPart(add.RightOperand))),
            IInterpolatedStringOperation interpolated => interpolated.Parts
                .Select(static part => part is IInterpolationOperation hole ? hole.Expression : ((IInterpolatedStringTextOperation)part).Text)
                .Select((part, index) => index == 0 ? IsPart(part) : IsConstant(part) || (!keepStart && IsPart(part)))
                .All(static isSafe => isSafe),
            IInvocationOperation { TargetMethod.ContainingType.SpecialType: SpecialType.System_String, Instance: { } instance } call =>
                (!keepStart || call.TargetMethod.Name is "TrimEnd" or "ToLowerInvariant" or "ToLower" or "ToString" ||
                 (call.TargetMethod.Name is "Trim" && call.Arguments.IsEmpty)) &&
                IsPart(instance) && call.Arguments.All(argument => IsConstant(argument.Value)),
            _ => false,
        };
    }

    // `if (!Allowed.Contains(s)) s = "id";` makes the value safe as well as a return does.
    private static bool EndsWithConstant(IOperation branch, ISymbol symbol, Dictionary<ILocalSymbol, List<IOperation>>? localMap) =>
        branch.DescendantsAndSelf().LastOrDefault(op => Writes(op, symbol)) is ISimpleAssignmentOperation { Parent: IExpressionStatementOperation statement } last &&
        (statement == branch || statement.Parent == branch) &&
        IsConstantOrLiteral(last.Value, localMap);

    // A write after the sink counts too when the next round of a loop brings it back to the sink.
    private static bool SharesLoop(IOperation write, IOperation sinkOp, IOperation statement)
    {
        for (var parent = write.Parent; parent is not null; parent = parent.Parent)
        {
            if (parent is ILoopOperation && IsDescendantOrSelf(sinkOp, parent))
            {
                return true;
            }

            if (parent == statement)
            {
                return false;
            }
        }

        return false;
    }

    /// <summary>
    /// Checks whether a sink operation is genuinely guarded by a control-flow condition matching
    /// <paramref name="matchesCondition"/> (where the second argument is <c>false</c> for a positive
    /// condition that must hold, and <c>true</c> for a negated condition whose falsity implies safety):
    ///   - Early-exit negated guard preceding sink: `if (!safe) return/throw;`
    ///   - Early-exit positive-with-else guard preceding sink: `if (safe) { ... } else { return/throw; }`
    ///   - Fallback instead of an exit: `if (!safe) value = "constant";`
    ///   - Enclosing positive `if (safe) { sink }` or ternary `safe ? sink : ...`
    /// Discarded expressions (`_ = safe`) and denylists (`if (denied) return;`) NEVER qualify, and neither does a
    /// check of <paramref name="guarded"/> when it gets another value before the sink. Set <paramref name="isFixedSet"/>
    /// when the condition allows only values from a fixed set, and not every value with a safe start. Set
    /// <paramref name="isUsedEarlier"/> when the value was read before the sink: a fallback then comes too late for it.
    /// </summary>
    public static bool IsGuardedByCondition(
        IOperation sinkOp,
        ISymbol? guarded,
        Func<IOperation, bool, bool> matchesCondition,
        Dictionary<ILocalSymbol, List<IOperation>>? localMap = null,
        bool isFixedSet = false,
        bool isUsedEarlier = false)
    {
        bool KeepsCheckedValue(IEnumerable<IOperation> afterCheck) =>
            guarded is null ||
            !IsReplaced(afterCheck, guarded, sinkOp, value => IsConstantOrLiteral(value, localMap) || IsBuiltFrom(value, guarded, localMap, keepStart: !isFixedSet));

        bool EndsUnsafeValue(IOperation branch) =>
            BranchAlwaysExits(branch) || (!isUsedEarlier && guarded is not null && EndsWithConstant(branch, guarded, localMap));

        var cur = sinkOp;
        while (cur is not null)
        {
            var parent = cur.Parent;

            // 1. Inside the WhenTrue branch of `if (safe) { sink }` or `safe ? sink : ...`
            if (parent is IConditionalOperation cond)
            {
                var isSafeBranch =
                    (cur == cond.WhenTrue && MatchesPositiveSafe(cond.Condition, matchesCondition)) ||
                    (cur == cond.WhenFalse && MatchesNegatedSafe(cond.Condition, matchesCondition));
                if (isSafeBranch && KeepsCheckedValue([cur]))
                {
                    return true;
                }
            }

            // 2. Preceded in an enclosing IBlockOperation by an early-exit guard `if (!safe) return/throw;`
            if (parent is IBlockOperation block)
            {
                var sinkIndex = block.Operations.IndexOf(cur);
                for (var i = 0; i < sinkIndex; i++)
                {
                    if (block.Operations[i] is not IConditionalOperation guard)
                    {
                        continue;
                    }

                    var afterGuard = block.Operations.Skip(i + 1).Take(sinkIndex - i);
                    if ((MatchesNegatedSafe(guard.Condition, matchesCondition) && EndsUnsafeValue(guard.WhenTrue) &&
                         KeepsCheckedValue(guard.WhenFalse is null ? afterGuard : afterGuard.Prepend(guard.WhenFalse))) ||
                        (guard.WhenFalse is not null && MatchesPositiveSafe(guard.Condition, matchesCondition) && EndsUnsafeValue(guard.WhenFalse) &&
                         KeepsCheckedValue(afterGuard.Prepend(guard.WhenTrue))))
                    {
                        return true;
                    }
                }
            }

            cur = parent;
        }

        return false;
    }

    private static bool IsDescendantOrSelf(IOperation candidate, IOperation subtree)
    {
        var p = candidate;
        while (p is not null)
        {
            if (p == subtree)
            {
                return true;
            }

            p = p.Parent;
        }

        return false;
    }

    private static bool MatchesPositiveSafe(IOperation condition, Func<IOperation, bool, bool> predicate)
    {
        var cond = Unwrap(condition);
        if (predicate(cond, false))
        {
            return true;
        }

        if (cond is IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } notOp)
        {
            return MatchesNegatedSafe(notOp.Operand, predicate);
        }

        // `safe && other` guarantees `safe` holds in WhenTrue.
        if (cond is IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalAnd } andOp)
        {
            return MatchesPositiveSafe(andOp.LeftOperand, predicate) || MatchesPositiveSafe(andOp.RightOperand, predicate);
        }

        // `safeA || safeB` guarantees safety in WhenTrue only if BOTH alternatives guarantee safety.
        if (cond is IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalOr } orOp)
        {
            return MatchesPositiveSafe(orOp.LeftOperand, predicate) && MatchesPositiveSafe(orOp.RightOperand, predicate);
        }

        return false;
    }

    private static bool MatchesNegatedSafe(IOperation condition, Func<IOperation, bool, bool> predicate)
    {
        var cond = Unwrap(condition);
        if (predicate(cond, true))
        {
            return true;
        }

        if (cond is IUnaryOperation { OperatorKind: UnaryOperatorKind.Not } notOp)
        {
            return MatchesPositiveSafe(notOp.Operand, predicate);
        }

        // `!safe || other` exits whenever `!safe` is true.
        if (cond is IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalOr } orOp)
        {
            return MatchesNegatedSafe(orOp.LeftOperand, predicate) || MatchesNegatedSafe(orOp.RightOperand, predicate);
        }

        // `x != "a" && x != "b"` exits unless x == "a" || x == "b".
        if (cond is IBinaryOperation { OperatorKind: BinaryOperatorKind.ConditionalAnd } andOp)
        {
            return MatchesNegatedSafe(andOp.LeftOperand, predicate) && MatchesNegatedSafe(andOp.RightOperand, predicate);
        }

        return false;
    }

    public static bool BranchAlwaysExits(IOperation branch)
    {
        var u = Unwrap(branch);
        if (u is IReturnOperation or IThrowOperation or IBranchOperation { BranchKind: BranchKind.Break or BranchKind.Continue })
        {
            return true;
        }

        if (u is IBlockOperation blk)
        {
            foreach (var stmt in blk.Operations)
            {
                if (BranchAlwaysExits(stmt))
                {
                    return true;
                }
            }
        }

        return false;
    }

    /// <summary>
    /// Verifies that <paramref name="symbol"/> is genuinely allowlisted before <paramref name="sinkOp"/>
    /// via a controlling guard (never a denylist, never a discarded check, never an empty-string check).
    /// </summary>
    public static bool IsAllowlistedAtSink(
        IOperation block,
        ISymbol symbol,
        IOperation sinkOp,
        Dictionary<ILocalSymbol, List<IOperation>>? localMap = null,
        bool isUsedEarlier = false)
    {
        var map = localMap ?? BuildLocalAssignmentMap(block);

        return IsGuardedByCondition(sinkOp, symbol, (cond, isNegated) =>
        {
            var u = Unwrap(cond);

            // 1. Static/constant collection allowlist (positive only!): Allowed.Contains(x) / ContainsKey(x) / TryGetValue(x, out _)
            if (!isNegated && u is IInvocationOperation inv)
            {
                if (inv.TargetMethod.Name is "Contains" or "ContainsKey" or "TryGetValue")
                {
                    if (!IsStaticOrConstantCollection(block, inv.Instance, inv.Arguments, map))
                    {
                        return false;
                    }

                    // Never treat a collection explicitly named like a denylist/blocklist as an allowlist.
                    var colName = GetSymbolName(inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null));
                    if (colName is not null && LooksLikeDenylistName(colName))
                    {
                        return false;
                    }

                    foreach (var arg in inv.Arguments)
                    {
                        // `out` gives the value that the map holds, and says nothing about what was in the map.
                        if (arg.Parameter?.RefKind != RefKind.Out && SymbolEqualityComparer.Default.Equals(GetReferencedSymbol(arg.Value), symbol))
                        {
                            return true;
                        }
                    }
                }

                // string.Equals(x, "const", ...) or x.Equals("const", ...)
                if (string.Equals(inv.TargetMethod.Name, "Equals", StringComparison.Ordinal) &&
                    inv.TargetMethod.ContainingType.SpecialType == SpecialType.System_String)
                {
                    var left = inv.Instance ?? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null);
                    var right = inv.Instance is not null
                        ? (inv.Arguments.Length > 0 ? inv.Arguments[0].Value : null)
                        : (inv.Arguments.Length > 1 ? inv.Arguments[1].Value : null);
                    if (MatchesSymbolNonEmptyConstant(left, right, symbol))
                    {
                        return true;
                    }
                }
            }

            // 2. Non-empty constant equality comparison:
            //    positive: x == "id"   |   negated: x != "id"
            if (u is IBinaryOperation bin)
            {
                if ((!isNegated && bin.OperatorKind == BinaryOperatorKind.Equals) ||
                    (isNegated && bin.OperatorKind == BinaryOperatorKind.NotEquals))
                {
                    return MatchesSymbolNonEmptyConstant(bin.LeftOperand, bin.RightOperand, symbol);
                }
            }

            // 3. Pattern matching: x is "a" or "b" (positive) / x is not ("a" or "b") (negated)
            if (u is IIsPatternOperation isPat &&
                SymbolEqualityComparer.Default.Equals(GetReferencedSymbol(isPat.Value), symbol))
            {
                if (isNegated && isPat.Pattern is INegatedPatternOperation negPat)
                {
                    return PatternIsNonEmptyConstantStrings(negPat.Pattern);
                }

                if (!isNegated)
                {
                    return PatternIsNonEmptyConstantStrings(isPat.Pattern);
                }
            }

            return false;
        }, map, isFixedSet: true, isUsedEarlier);
    }

    /// <summary>
    /// A check counts where the text uses the value, as in <c>Allowed.Contains(s) ? s : "id"</c>, or later but before the
    /// sink when it leaves: <c>if (!Allowed.Contains(s)) return;</c>.
    /// </summary>
    public static bool IsAllowlistedAtUse(
        IOperation block,
        ISymbol symbol,
        IOperation use,
        IOperation sinkOp,
        Dictionary<ILocalSymbol, List<IOperation>> localMap) =>
        IsAllowlistedAtSink(block, symbol, use, localMap) || IsAllowlistedAtSink(block, symbol, sinkOp, localMap, isUsedEarlier: true);

    private static bool MatchesSymbolNonEmptyConstant(IOperation? left, IOperation? right, ISymbol symbol)
    {
        if (left is null || right is null)
        {
            return false;
        }

        var leftSym = GetReferencedSymbol(left);
        var rightSym = GetReferencedSymbol(right);
        var rightConst = GetConstantString(right);
        var leftConst = GetConstantString(left);

        if (SymbolEqualityComparer.Default.Equals(leftSym, symbol) && !string.IsNullOrEmpty(rightConst))
        {
            return true;
        }

        if (SymbolEqualityComparer.Default.Equals(rightSym, symbol) && !string.IsNullOrEmpty(leftConst))
        {
            return true;
        }

        return false;
    }

    private static bool PatternIsNonEmptyConstantStrings(IPatternOperation pattern)
    {
        if (pattern is IConstantPatternOperation cp)
        {
            return !string.IsNullOrEmpty(GetConstantString(cp.Value));
        }

        if (pattern is IBinaryPatternOperation { OperatorKind: BinaryOperatorKind.Or } orPat)
        {
            return PatternIsNonEmptyConstantStrings(orPat.LeftPattern) &&
                   PatternIsNonEmptyConstantStrings(orPat.RightPattern);
        }

        return false;
    }

    private static bool LooksLikeDenylistName(string name)
    {
        var lower = name.ToLowerInvariant();
        return lower.Contains("deny") || lower.Contains("denied") || lower.Contains("block") ||
               lower.Contains("ban") || lower.Contains("forbid") || lower.Contains("reject") ||
               lower.Contains("disallowed") || lower.Contains("blacklist");
    }

    private static bool IsStaticOrConstantCollection(
        IOperation block,
        IOperation? instance,
        ImmutableArray<IArgumentOperation> args,
        Dictionary<ILocalSymbol, List<IOperation>> map)
    {
        var collection = instance ?? (args.Length > 0 ? args[0].Value : null);
        if (collection is null)
        {
            return false;
        }

        var unwrapped = Unwrap(collection);
        if (unwrapped is IFieldReferenceOperation field)
        {
            return field.Field.IsStatic || field.Field.IsReadOnly;
        }

        if (unwrapped is IPropertyReferenceOperation prop)
        {
            return prop.Property.IsStatic || prop.Property.IsReadOnly;
        }

        if (unwrapped is IArrayCreationOperation or ICollectionExpressionOperation)
        {
            return true;
        }

        if (unwrapped is ILocalReferenceOperation local)
        {
            var values = AssignmentsOf(map, local.Local);
            if (values.Count == 0)
            {
                return false;
            }

            foreach (var v in values)
            {
                var u = Unwrap(v);
                if (u is IObjectCreationOperation or IArrayCreationOperation or ICollectionExpressionOperation)
                {
                    return true;
                }
            }
        }

        return false;
    }

    public static bool IsContainingTypeTestFixture(ISymbol symbol, KnownTypes known)
    {
        var type = symbol.ContainingType;
        return type is not null &&
               (type.Name.EndsWith("Tests", StringComparison.Ordinal) ||
                type.Name.EndsWith("Test", StringComparison.Ordinal) ||
                known.TestClassAttribute.MatchesAnyAttribute(type));
    }

    /// <summary>
    /// True in a test project (<c>Shop.Tests</c>), in a test file (<c>Orders.Tests.cs</c>), and in a class that holds or
    /// inherits tests. The name of a class says nothing, because <c>LabTests</c> can hold the results of a laboratory, and
    /// neither does a folder, because the whole repository can stand in one named <c>tests</c>.
    /// </summary>
    public static bool IsTestCode(ISymbol symbol, KnownTypes known)
    {
        if (symbol.ContainingAssembly.Name.Split('.').Any(IsTestMarker) ||
            symbol.Locations.Any(static location => IsTestMarker(Path.GetExtension(Path.GetFileNameWithoutExtension(location.SourceTree?.FilePath)))))
        {
            return true;
        }

        for (var outer = symbol.ContainingType; outer is not null; outer = outer.ContainingType)
        {
            for (var type = outer; type is not null; type = type.BaseType)
            {
                if (known.TestClassAttribute.MatchesAnyAttribute(type) || type.GetMembers().Any(known.TestAttribute.MatchesAnyAttribute))
                {
                    return true;
                }
            }
        }

        return false;
    }

    /// <summary>
    /// NSubstitute checks the calls that a substitute got: <c>sub.Received(1).Send("a")</c>, <c>sub.DidNotReceive().Send("a")</c>.
    /// </summary>
    public static bool IsReceivedCheck(string name) =>
        name is "Received" or "ReceivedWithAnyArgs" or "DidNotReceive" or "DidNotReceiveWithAnyArgs";

    public static bool IsSubstituteCheck(IOperation? receiver, KnownTypes known) =>
        receiver is not null &&
        Unwrap(receiver) is IInvocationOperation call &&
        known.SubstituteAssertion.IsExactly(call.TargetMethod.ContainingType) &&
        IsReceivedCheck(call.TargetMethod.Name);

    public static string? RootNamespace(ISymbol? symbol)
    {
        var space = symbol?.ContainingNamespace;
        while (space?.ContainingNamespace is { IsGlobalNamespace: false } outer)
        {
            space = outer;
        }

        return space?.Name;
    }

    /// <summary>
    /// True for a method of this project or of another one in the solution. The build gives a project as the file in its
    /// <c>obj</c> or <c>bin</c> folder, and a package as one in the folder of all packages. An editor gives a compilation.
    /// </summary>
    public static bool IsFromSolution(IMethodSymbol method, Compilation compilation) =>
        SymbolEqualityComparer.Default.Equals(method.ContainingAssembly, compilation.Assembly) ||
        compilation.GetMetadataReference(method.ContainingAssembly) switch
        {
            CompilationReference => true,
            PortableExecutableReference { FilePath: { } path } => path.Split('/', '\\').Any(static folder => folder is "bin" or "obj"),
            _ => false,
        };

    private static bool IsTestMarker(string? part) => part is not null && TestMarkerRe.IsMatch(part);

    /// <summary>
    /// Safely detects zero or negative TimeSpan expressions (including TimeSpan.Zero,
    /// Timeout.InfiniteTimeSpan, numeric TimeSpan.From*, and TimeSpan.Parse("00:00:00"))
    /// without ever throwing FormatException on non-numeric strings.
    /// </summary>
    public static bool IsNonPositiveOrInfiniteTimeSpan(IOperation expr, KnownTypes known)
    {
        var op = Unwrap(expr);
        if (op is IFieldReferenceOperation field &&
            ((known.Timeout.IsExactly(field.Field.ContainingType) && string.Equals(field.Field.Name, "InfiniteTimeSpan", StringComparison.Ordinal)) ||
             (known.TimeSpan.IsExactly(field.Field.ContainingType) && field.Field.Name is "Zero" or "MinValue")))
        {
            return true;
        }

        if (op is IInvocationOperation inv &&
            known.TimeSpan.IsExactly(inv.TargetMethod.ContainingType) &&
            inv.Arguments.Length >= 1)
        {
            var argVal = Unwrap(inv.Arguments[0].Value);
            if (!argVal.ConstantValue.HasValue)
            {
                return false;
            }

            if (inv.TargetMethod.Name is "Parse")
            {
                return argVal.ConstantValue.Value is string s &&
                       TimeSpan.TryParse(s, CultureInfo.InvariantCulture, out var parsed) &&
                       parsed <= TimeSpan.Zero;
            }

            if (inv.TargetMethod.Name.StartsWith("From", StringComparison.Ordinal) &&
                TryAsDouble(argVal.ConstantValue.Value, out var num))
            {
                return num <= 0;
            }
        }

        return false;
    }

    /// <summary>True for what <c>new CancellationTokenSource(limit)</c> and <c>CancelAfter(limit)</c> take to end by time.</summary>
    public static bool IsTimeLimit(IOperation limit, KnownTypes known) =>
        limit.ConstantValue is not { HasValue: true, Value: <= 0 } && !IsNonPositiveOrInfiniteTimeSpan(limit, known);

    private static bool TryAsDouble(object? value, out double number)
    {
        switch (value)
        {
            case int i:
                number = i;
                return true;
            case long l:
                number = l;
                return true;
            case double d:
                number = d;
                return true;
            case float f:
                number = f;
                return true;
            case decimal m:
                number = (double)m;
                return true;
            case short s:
                number = s;
                return true;
            case byte b:
                number = b;
                return true;
            default:
                number = 0;
                return false;
        }
    }

    public static bool IsDynamicStringExpression(
        IOperation rootBlock,
        IOperation? expr,
        IOperation sinkOp,
        Dictionary<ILocalSymbol, List<IOperation>>? localMap = null,
        HashSet<ISymbol>? visited = null)
    {
        if (expr is null)
        {
            return false;
        }

        var map = localMap ?? BuildLocalAssignmentMap(rootBlock);
        var op = Unwrap(expr);
        if (IsConstantOrLiteral(op, map))
        {
            return false;
        }

        if (op is IConditionalOperation conditional)
        {
            return IsDynamicStringExpression(rootBlock, conditional.WhenTrue, sinkOp, map, visited) ||
                   IsDynamicStringExpression(rootBlock, conditional.WhenFalse, sinkOp, map, visited);
        }

        if (op is IInterpolatedStringOperation interp)
        {
            foreach (var part in interp.Parts)
            {
                if (part is IInterpolationOperation hole && !IsConstantOrLiteral(hole.Expression, map))
                {
                    var holeSym = GetReferencedSymbol(hole.Expression);
                    if (holeSym is not null && IsAllowlistedAtUse(rootBlock, holeSym, hole.Expression, sinkOp, map))
                    {
                        continue;
                    }

                    if (IsDynamicStringExpression(rootBlock, hole.Expression, sinkOp, map, visited))
                    {
                        return true;
                    }
                }
            }

            return false;
        }

        if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin)
        {
            return IsDynamicStringExpression(rootBlock, bin.LeftOperand, sinkOp, map, visited) ||
                   IsDynamicStringExpression(rootBlock, bin.RightOperand, sinkOp, map, visited);
        }

        if (op is IInvocationOperation inv &&
            inv.TargetMethod.ContainingType.SpecialType == SpecialType.System_String &&
            inv.TargetMethod.Name is "Format" or "Concat" or "Join")
        {
            foreach (var arg in inv.Arguments)
            {
                if (IsDynamicStringExpression(rootBlock, arg.Value, sinkOp, map, visited))
                {
                    return true;
                }
            }

            return false;
        }

        if (op is ILocalReferenceOperation local)
        {
            visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
            if (!visited.Add(local.Local))
            {
                return false;
            }

            if (IsAllowlistedAtUse(rootBlock, local.Local, local, sinkOp, map))
            {
                return false;
            }

            var assigns = AssignmentsOf(map, local.Local);
            if (assigns.Count == 0)
            {
                return true;
            }

            foreach (var a in assigns)
            {
                if (IsDynamicStringExpression(rootBlock, a, sinkOp, map, visited))
                {
                    return true;
                }
            }

            return false;
        }

        if (op is IParameterReferenceOperation param)
        {
            return !IsAllowlistedAtUse(rootBlock, param.Parameter, param, sinkOp, map);
        }

        return true;
    }
}
