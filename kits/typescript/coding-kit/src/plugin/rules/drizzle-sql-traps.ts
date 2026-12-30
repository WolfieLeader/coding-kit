import {
  createModuleImportTracker,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  isAstNode,
  isDrizzleSource,
  onlyReturnedValue,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { canVanish, isSetBefore } from "./drizzle-write-needs-where.ts";

const COMBINATORS = new Set(["and", "or"]);

/** Drizzle's operators, each of which always returns a predicate. Another function may return `undefined`. */
const OPERATORS = new Set([
  "arrayContained",
  "arrayContains",
  "arrayOverlaps",
  "between",
  "eq",
  "exists",
  "gt",
  "gte",
  "ilike",
  "inArray",
  "isNotNull",
  "isNull",
  "like",
  "lt",
  "lte",
  "ne",
  "not",
  "notBetween",
  "notExists",
  "notIlike",
  "notInArray",
  "notLike",
]);

/** `filter(Boolean)` and `filter((c) => c !== undefined)` take out what is no condition, and leave the conditions. */
function dropsOnlyEmpty(test: AstNode, context: RuleContext): boolean {
  if (getIdentifierName(test) === "Boolean") return true;
  const item = getIdentifierName(test.params?.[0]);
  const kept = item === undefined ? undefined : onlyReturnedValue(test);
  if (kept !== undefined && context.sourceCode.getText(kept) === `!!${item ?? ""}`) return true;
  if (kept?.type !== "BinaryExpression" || (kept.operator !== "!==" && kept.operator !== "!=")) return false;
  const empty = unwrapExpression(kept.right);
  return getIdentifierName(kept.left) === item && (getIdentifierName(empty) === "undefined" || empty?.value === null);
}

function withoutEmptyFilter(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const call = resolveConstExpr(node, context);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  const test = getMemberPropertyName(callee) === "filter" ? unwrapExpression(call?.arguments?.[0]) : undefined;
  return test !== undefined && dropsOnlyEmpty(test, context) ? unwrapExpression(callee?.object) : undefined;
}

/** `(...where: readonly [SQL, ...SQL[]])`: the type refuses an empty list. A `Filter` may be `SQL | undefined`. */
function isTypedFilled(list: AstNode, context: RuleContext): boolean {
  const name = findVariable(list, context)?.defs?.[0]?.name;
  const annotation =
    name?.typeAnnotation ?? (name?.parent?.type === "RestElement" ? name.parent.typeAnnotation : undefined);
  let type = annotation?.typeAnnotation;
  if (type?.type === "TSTypeOperator") type = type.typeAnnotation;
  return type?.type === "TSTupleType" && getIdentifierName(type.elementTypes?.[0]?.typeName) === "SQL";
}

/** The list behind `list.map(...)`, which has as many items. */
function mappedList(node: AstNode | null | undefined): AstNode | undefined {
  let list = unwrapExpression(node);
  while (list?.type === "CallExpression") {
    const callee = unwrapExpression(list.callee);
    if (getMemberPropertyName(callee) !== "map") return list;
    list = unwrapExpression(callee?.object);
  }
  return list;
}

const SHRINKING_METHODS = new Set(["pop", "shift", "splice"]);

/** Every place that reads or writes `list`: a name, or a member such as `input.ids`. */
function usesOf(list: AstNode, context: RuleContext): AstNode[] {
  let root = list;
  while (root.type === "MemberExpression" && isAstNode(root.object)) root = root.object;
  const listText = context.sourceCode.getText(list);
  return (findVariable(root, context)?.references ?? []).flatMap(({ identifier }) => {
    let use = identifier;
    while (
      use.parent?.type === "MemberExpression" &&
      use.parent.object === use &&
      use.range[1] - use.range[0] < listText.length
    ) {
      use = use.parent;
    }
    return context.sourceCode.getText(use) === listText ? [use] : [];
  });
}

/** True when `list` may lose items, or become another list, after the position `from`. */
function canShrink(list: AstNode, context: RuleContext, from = 0): boolean {
  const isAssigned = (node: AstNode | null | undefined): boolean =>
    node?.parent?.type === "AssignmentExpression" && node.parent.left === node;
  return usesOf(list, context).some((use) => {
    if (use.range[0] < from) return false;
    if (isAssigned(use)) return true;
    const member = use.parent;
    if (member?.type !== "MemberExpression" || member.object !== use) return false;
    const property = getMemberPropertyName(member) ?? "";
    return property === "length" ? isAssigned(member) : SHRINKING_METHODS.has(property);
  });
}

/** What an array written in this file holds: its elements, and each argument of `list.push(...)`. */
function writtenItems(list: AstNode, array: AstNode, context: RuleContext): readonly (AstNode | null)[] {
  const pushed = usesOf(list, context).flatMap((use) => {
    const member = use.parent;
    const call = member?.parent;
    return member?.type === "MemberExpression" &&
      member.object === use &&
      getMemberPropertyName(member) === "push" &&
      call?.type === "CallExpression"
      ? (call.arguments ?? [])
      : [];
  });
  return [...(array.elements ?? []), ...pushed];
}

/** True when `list` is declared as a list that may hold `undefined`: `(SQL | undefined)[]`. */
function maybeHoldsUndefined(list: AstNode, context: RuleContext): boolean {
  const type = findVariable(list, context)?.defs?.[0]?.name?.typeAnnotation;
  return isAstNode(type) && /\bundefined\b/.test(context.sourceCode.getText(type));
}

/** The expression that the callback of `list.map(callback)` returns, if it has one `return`. */
function mappedItem(map: AstNode): AstNode | undefined {
  const callback = unwrapExpression(map.arguments?.[0]);
  if (callback?.type !== "ArrowFunctionExpression" && callback?.type !== "FunctionExpression") return undefined;
  const body = isAstNode(callback.body) ? callback.body : undefined;
  if (body?.type !== "BlockStatement") return body;
  let returns = 0;
  walkAst(body, (node) => {
    if (node.type === "ReturnStatement") returns += 1;
  });
  const last = getBlockStatements(body).at(-1);
  return returns === 1 && last?.type === "ReturnStatement" ? (last.argument ?? undefined) : undefined;
}

/**
 * What `test` says about `list` when it holds: "filled" for `list.length > 0`, "empty" for `list.length === 0`.
 * `lengthText` is the source of `list.length`.
 */
function lengthTest(
  test: AstNode | null | undefined,
  lengthText: string,
  context: RuleContext,
): "filled" | "empty" | undefined {
  const node = unwrapExpression(test);
  if (node === undefined) return undefined;
  if (node.type === "MemberExpression") return context.sourceCode.getText(node) === lengthText ? "filled" : undefined;
  if (node.type === "UnaryExpression" && node.operator === "!") {
    return lengthTest(node.argument, lengthText, context) === "filled" ? "empty" : undefined;
  }
  if (node.type === "LogicalExpression" && node.operator === "&&") {
    const sides = [lengthTest(node.left, lengthText, context), lengthTest(node.right, lengthText, context)];
    return sides.includes("filled") ? "filled" : undefined;
  }
  if (node.type !== "BinaryExpression" || lengthTest(node.left, lengthText, context) !== "filled") return undefined;
  const right = unwrapExpression(node.right);
  if (right?.type !== "Literal" || right.value !== 0) return undefined;
  if (node.operator === ">" || node.operator === "!==" || node.operator === "!=") return "filled";
  return node.operator === "===" || node.operator === "==" ? "empty" : undefined;
}

const EXITS = new Set(["ReturnStatement", "ThrowStatement", "ContinueStatement", "BreakStatement"]);

/** The length test that lets `node` run only with `list` filled: around it, or `if (!list.length) return` before it. */
function findLengthGuard(node: AstNode, list: AstNode, context: RuleContext): AstNode | undefined {
  const lengthText = `${context.sourceCode.getText(list)}.length`;
  let child = node;
  for (let parent = node.parent; parent !== null && parent !== undefined; child = parent, parent = parent.parent) {
    if (parent.type === "ConditionalExpression" || parent.type === "IfStatement") {
      const branch = parent.consequent === child ? "filled" : parent.alternate === child ? "empty" : undefined;
      if (branch !== undefined && lengthTest(parent.test, lengthText, context) === branch) return parent;
    } else if (parent.type === "LogicalExpression" && parent.operator === "&&") {
      if (parent.right === child && lengthTest(parent.left, lengthText, context) === "filled") return parent;
    } else if (parent.type === "BlockStatement" || parent.type === "Program") {
      const statements = getBlockStatements(parent);
      const guard = statements.slice(0, statements.indexOf(child)).find((statement) => {
        if (statement.type !== "IfStatement" || !isAstNode(statement.consequent)) return false;
        const exit = getBlockStatements(statement.consequent).at(-1) ?? statement.consequent;
        return EXITS.has(exit.type) && lengthTest(statement.test, lengthText, context) === "empty";
      });
      if (guard !== undefined) return guard;
    }
  }
  return undefined;
}

export const drizzleSqlTraps: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Reject Drizzle `and(...list)` and `or(...list)` spreads, which return `undefined` on an empty list and silently drop the WHERE clause, and optionally `jit: true` and `decode: "jit"`, which build code from strings where that throws or runs slowly (Cloudflare Workers, `bun compile`).',
    },
    messages: {
      spreadCondition:
        "`{{name}}(...list)` returns `undefined` when `list` is empty, causing Drizzle to drop the predicate and match every row. Guard empty arrays explicitly or pass fixed arguments.",
      jitMappers:
        "`jit: true` makes Drizzle build its row mappers from strings at run time. Cloudflare Workers refuse that, so Drizzle logs an error on each `drizzle()` call and falls back; a `bun compile` executable interprets them, and on Bun 1.5.0 all 6 measured queries ran 1.2x to 2.3x slower there. Leave `jit` off, Drizzle's default.",
      jitCodecs:
        '`"jit"` makes the driver build its decoders from strings at run time. Cloudflare Workers refuse that, so making the client throws. Leave the option out there.',
    },
    schema: [
      {
        type: "object",
        properties: {
          disallowJit: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const opts = (context.options?.[0] ?? {}) as { readonly disallowJit?: boolean };
    const disallowJit = opts.disallowJit === true;
    const tracker = createModuleImportTracker(isDrizzleSource);

    // `drizzle({ client, jit: true })` or `drizzle(url, { jit: true })`; a spread after `jit` may turn it off.
    const checkJit = (arg: AstNode): void => {
      const config = resolveConstExpr(arg, context);
      if (config?.type !== "ObjectExpression") return;
      const connection = getObjectProperty(config, "connection")?.value;
      const options = isAstNode(connection) ? resolveConstExpr(connection, context) : undefined;
      for (const [holder, name] of [
        [config, "jit"],
        [config, "decode"],
        [config, "encode"],
        [options, "decode"],
        [options, "encode"],
      ] as const) {
        const setting = getObjectProperty(holder, name);
        const value = isAstNode(setting?.value) ? setting.value : undefined;
        const isOn =
          name === "jit"
            ? resolveStaticBoolean(value, context) === true
            : resolveStaticString(value, context) === "jit";
        if (setting === undefined || !isOn) continue;
        const properties = holder?.properties ?? [];
        if (properties.slice(properties.indexOf(setting) + 1).some(({ type }) => type === "SpreadElement")) continue;
        context.report({ node: setting, messageId: name === "jit" ? "jitMappers" : "jitCodecs" });
      }
    };

    // `eq(...)`, sql`...`, or an `and(...)` that holds one.
    const isPredicate = (element: AstNode | null | undefined): boolean => {
      const target = unwrapExpression(element);
      // `let status; if (q) status = eq(...)` may stay undefined.
      if (target?.type === "Identifier" && !isAstNode(findVariable(target, context)?.defs?.[0]?.node?.init))
        return false;
      const node = resolveConstExpr(target, context);
      if (node?.type === "TaggedTemplateExpression") return true;
      if (node?.type === "ConditionalExpression") {
        return isAstNode(node.consequent) && isPredicate(node.consequent) && isPredicate(node.alternate);
      }
      if (node?.type !== "CallExpression") return false;
      if (OPERATORS.has(getIdentifierName(unwrapExpression(node.callee)) ?? "")) return true;
      const isCombinator = COMBINATORS.has(tracker.resolveCallName(node.callee, context) ?? "");
      return isCombinator && (node.arguments ?? []).some(isPredicate);
    };

    /** A condition by itself, unless the code shows that it can be `undefined`: `q ? eq(…) : undefined`, `where?: SQL`. */
    const isThere = (arg: AstNode): boolean => {
      if (isPredicate(arg)) return true;
      const name = unwrapExpression(arg);
      const made = name?.type === "Identifier" ? findVariable(name, context)?.defs?.[0]?.node : undefined;
      // `let where; if (q) where = eq(…);`.
      const isEmpty = made?.type === "VariableDeclarator" && made.init == null && made.id?.typeAnnotation == null;
      if (isEmpty && name !== undefined) return isSetBefore(name, context);
      return !canVanish(context, arg);
    };

    const holdsPredicate = (spread: AstNode): boolean => {
      const written = unwrapExpression(spread.argument);
      const filtered = withoutEmptyFilter(written, context);
      const source = filtered ?? written;
      const list = mappedList(source);
      if (written === undefined || source === undefined || list === undefined) return false;
      if (isTypedFilled(list, context) && !canShrink(list, context)) return true;
      const isMapped = source !== list;
      if (isMapped && !isPredicate(mappedItem(source))) return false;
      const items = resolveConstExpr(list, context);
      // A list with items in it can still be empty after a filter, so only what is left of it counts.
      const counted = filtered === undefined ? list : written;
      const guard = findLengthGuard(spread, counted, context);
      if (guard !== undefined && !canShrink(counted, context, guard.range[0])) {
        if (isMapped || filtered !== undefined) return true;
        return items?.type === "ArrayExpression"
          ? writtenItems(list, items, context).every(isPredicate)
          : !maybeHoldsUndefined(list, context);
      }
      if (items?.type !== "ArrayExpression" || canShrink(list, context)) return false;
      return (items.elements ?? []).some((item) =>
        isMapped ? item !== null && item.type !== "SpreadElement" : isPredicate(item),
      );
    };

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const combinator = tracker.resolveCallName(node.callee, context);
        if (disallowJit && combinator === "drizzle") {
          for (const arg of node.arguments ?? []) checkJit(arg);
          return;
        }
        if (combinator === undefined || !COMBINATORS.has(combinator)) return;
        const args = node.arguments ?? [];
        const hasSpread = args.some((arg) => arg.type === "SpreadElement");
        if (!hasSpread) return;
        // A predicate that is always there (e.g. `and(eq(t.orgId, id), ...filters)`) guarantees
        // Drizzle never collapses the combinator to `undefined` even if `filters` is empty.
        // So does a list that cannot be empty here.
        const hasFixedPredicate = args.some((arg) =>
          arg.type === "SpreadElement" ? holdsPredicate(arg) : isThere(arg),
        );
        if (!hasFixedPredicate) {
          context.report({ node, messageId: "spreadCondition", data: { name: combinator } });
        }
      },
    };
  },
};
