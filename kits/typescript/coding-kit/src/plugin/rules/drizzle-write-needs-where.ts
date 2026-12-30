import {
  asNodeList,
  closest,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  isConstantLiteral,
  isDrizzleSource,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { canBeEmpty } from "../empty-list.ts";
import { implies, isGuarded, isInside, leaves } from "../origin.ts";

const DRIZZLE_RECEIVER_PATTERN = /^(?:db|tx|trx|conn|database|drizzle)$|(?:Db|Tx|Trx|Database|Drizzle)$/;

const RECORD_KEY_NAME = /^(?:id|key)$|(?:Id|Key)$/;

const DRIZZLE_CHAIN_HINTS = new Set(["returning", "execute", "prepare", "$dynamic"]);

function extractReceiverName(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Identifier") return getIdentifierName(target);
  if (target.type === "MemberExpression") return getMemberPropertyName(target);
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    if (callee?.type === "MemberExpression") return getMemberPropertyName(callee);
    return getIdentifierName(callee);
  }
  return undefined;
}

interface ChainStep {
  readonly method: string;
  readonly call: AstNode;
}

function walkFluentChainSteps(callNode: AstNode): ChainStep[] {
  const steps: ChainStep[] = [];
  let current: AstNode = callNode;

  for (;;) {
    let parent = current.parent;
    if (parent?.type === "ChainExpression") {
      parent = parent.parent;
    }
    if (
      parent?.type === "MemberExpression" &&
      parent.object === current &&
      parent.parent?.type === "CallExpression" &&
      parent.parent.callee === parent
    ) {
      const method = getMemberPropertyName(parent);
      if (method !== undefined) steps.push({ method, call: parent.parent });
      current = parent.parent;
      continue;
    }
    break;
  }

  return steps;
}

const CONDITION_JOINERS = new Set(["and", "or"]);

/** `where?: SQL` and `let where: SQL | undefined`: the code says itself that it may be missing. */
function isDeclaredOptional(context: RuleContext, target: AstNode): boolean {
  const name = target.type === "Identifier" ? findVariable(target, context)?.defs?.[0]?.name : undefined;
  if (name?.optional === true) return true;
  const type = name?.typeAnnotation?.typeAnnotation;
  return type?.type === "TSUnionType" && (type.types ?? []).some((part) => part.type === "TSUndefinedKeyword");
}

/** `assert(where)`, `assert.ok(where)`, `assertIsDefined(where)` and `invariant(where !== undefined)` throw without it. */
const ASSERTS =
  /^(?:(?:tiny_?)?invariant|assert(?:\.ok)?|assert_?(?:is_?)?(?:defined|exists|ok|present|truthy|(?:non|not)_?(?:null|undefined)(?:able|ish)?))$/i;

/** Whether this part of a test says that `name` holds something: `where`, `Boolean(where)`, `where != null`. */
function saysItIsThere(name: string): (part: AstNode, negated: boolean) => boolean {
  return (part, negated) => {
    // `where` itself, `Boolean(where)` and `where instanceof SQL`.
    const isBoolean = part.type === "CallExpression" && getIdentifierName(part.callee) === "Boolean";
    const whole = isBoolean ? part.arguments?.[0] : part.operator === "instanceof" ? part.left : part;
    if (getIdentifierName(unwrapExpression(whole)) === name) return !negated;
    if (part.type !== "BinaryExpression") return false;
    const sides = [part.left, part.right].map((side) => unwrapExpression(side));
    const has = (value: unknown): boolean => sides.some((side) => side?.type === "Literal" && side.value === value);
    const isTypeof = sides.some((side) => side?.operator === "typeof" && getIdentifierName(side.argument) === name);
    const isName = sides.some((side) => getIdentifierName(side) === name);
    const [loose, strict] = negated ? ["==", "==="] : ["!=", "!=="];
    if (part.operator === loose && isName && has(null)) return true;
    if (part.operator !== loose && part.operator !== strict) return false;
    return (isTypeof && has("undefined")) || (isName && sides.some(isUndefinedNode));
  };
}

function isAssert(call: AstNode, name: string): boolean {
  const callee = unwrapExpression(call.callee);
  const owner = callee?.type === "MemberExpression" ? `${getIdentifierName(callee.object) ?? ""}.` : "";
  return ASSERTS.test(`${owner}${nameOf(callee) ?? ""}`) && implies(call.arguments?.[0], saysItIsThere(name));
}

/** For a variable that is being asked about: whether it holds a condition. */
type Known = ReadonlyMap<string, boolean>;
/** Each variable asks a few times about the one it is made of, so a longer chain of them is not followed to its end. */
const MOST_KNOWN = 8;

const LOOPS = new Set(["DoWhileStatement", "ForInStatement", "ForOfStatement", "ForStatement", "WhileStatement"]);

/** Whether the statement has a `break` that leaves what stands around it, and not a loop or a `switch` of its own. */
function breaksOut(statement: AstNode): boolean {
  let found = false;
  walkAst(statement, ({ type }) => {
    found ||= type === "BreakStatement";
    return !found && !LOOPS.has(type) && type !== "SwitchStatement";
  });
  return found;
}

/** Whether every way through a statement gives the variable a value, or leaves the function. */
function sets(name: string, statement: AstNode, context: RuleContext, known: Known): boolean {
  const setsOrLeaves = (part: AstNode | readonly AstNode[] | null | undefined): boolean =>
    isAstNode(part) && (leaves(part) || sets(name, part, context, known));
  /** Statements in a row, with no `break` before the one that sets it. */
  const inOrder = (statements: readonly AstNode[]): boolean => {
    const at = statements.findIndex(setsOrLeaves);
    return at >= 0 && !statements.slice(0, at).some(breaksOut);
  };
  if (statement.type === "BlockStatement") return inOrder(getBlockStatements(statement));
  if (statement.type === "IfStatement") return setsOrLeaves(statement.consequent) && setsOrLeaves(statement.alternate);
  if (statement.type === "TryStatement") {
    return setsOrLeaves(statement.block) && (statement.handler == null || setsOrLeaves(statement.handler.body));
  }
  if (statement.type === "SwitchStatement") {
    const cases = statement.cases ?? [];
    // A `case` with nothing in it goes on in the next one.
    const bodies = cases
      .map(({ consequent }) => asNodeList(consequent))
      .filter((body, i) => i === cases.length - 1 || body.length > 0);
    return cases.some(({ test }) => test === null) && bodies.every(inOrder);
  }
  const node = statement.type === "ExpressionStatement" ? unwrapExpression(statement.expression) : undefined;
  if (node?.type === "CallExpression") return isAssert(node, name);
  return (
    node?.type === "AssignmentExpression" &&
    node.operator !== "&&=" &&
    getIdentifierName(node.left) === name &&
    !canVanish(context, node.right, new Map([...known, [name, false]]))
  );
}

/** `if (a) { where = eq(…); } else { where = eq(…); }` above the use, with nothing after it that takes the value away. */
export function isSetBefore(use: AstNode, context: RuleContext, known: Known = new Map()): boolean {
  const name = getIdentifierName(use) ?? "";
  // The `where` of `({ where: other } = filters)` is a key, and no variable.
  const isName = (node: AstNode): boolean =>
    getIdentifierName(node) === name && !(node.parent?.type === "Property" && node.parent.key === node);
  const clears = (node: AstNode): boolean =>
    node.type === "AssignmentExpression" &&
    (getIdentifierName(node.left) === name
      ? canVanish(context, node.right, new Map([...known, [name, true]]))
      : ["ArrayPattern", "ObjectPattern"].includes(node.left?.type ?? "") && contains(node.left, isName));
  const fn = enclosingFunction(use);
  // `const reset = () => { where = undefined; }` can run at any time.
  const isClearedElsewhere = (findVariable(use, context)?.references ?? []).some(({ identifier }) => {
    const change = closest(identifier, ({ type }) => type === "AssignmentExpression");
    return change !== undefined && enclosingFunction(change) !== fn && clears(change);
  });
  if (isClearedElsewhere) return false;
  const isIn = (node: AstNode, around: unknown): boolean =>
    isAstNode(around) && around.range[0] <= node.range[0] && node.range[1] <= around.range[1];
  /** By its place in the code, and not in the other branch of an `if`. */
  const runsBefore = (node: AstNode): boolean =>
    node.range[0] < use.range[0] &&
    closest(node, (at) => at.type === "IfStatement" && isIn(node, at.consequent) && isIn(use, at.alternate)) ===
      undefined;
  let child = use;
  let isInLoop = false;
  for (let cur = use.parent; cur != null && !FUNCTION_TYPES.has(cur.type); child = cur, cur = cur.parent) {
    isInLoop ||= LOOPS.has(child.type);
    const statements = cur.type === "SwitchCase" ? asNodeList(cur.consequent) : getBlockStatements(cur);
    for (const statement of statements.slice(0, Math.max(0, statements.indexOf(child))).toReversed()) {
      if (contains(statement, clears)) return false;
      // In a loop, what comes after the use is before the next one.
      if (sets(name, statement, context, known)) {
        return !contains(child, (node) => (isInLoop || runsBefore(node)) && clears(node));
      }
    }
  }
  return false;
}

/** Drizzle drops an undefined condition, and `and()`/`or()` of only undefined ones, and then writes every row. */
export function canVanish(
  context: RuleContext,
  arg: AstNode | null | undefined,
  known: Known = new Map(),
  answers = new Map<AstNode, boolean>(),
): boolean {
  const named = unwrapExpression(arg);
  const isSet = known.get(getIdentifierName(named) ?? "");
  if (isSet !== undefined) return !isSet;
  if (known.size > MOST_KNOWN) return false;
  if (named !== undefined && isDeclaredOptional(context, named)) return !isSetBefore(named, context, known);
  const node = resolveConstExpr(arg, context);
  if (node === undefined || isUndefinedNode(node)) return true;
  if (node.type === "Literal") return node.value === null;
  const before = answers.get(node);
  if (before !== undefined) return before;
  // `const where = a ? where : b` leads back to itself.
  answers.set(node, false);
  const vanishes = (part: AstNode | null | undefined): boolean =>
    part?.type === "SpreadElement"
      ? canBeEmpty(part.argument, vanishes, context)
      : canVanish(context, part, known, answers);
  const isJoined = CONDITION_JOINERS.has(getIdentifierName(unwrapExpression(node.callee)) ?? "");
  const answer =
    node.type === "ConditionalExpression"
      ? vanishes(isAstNode(node.consequent) ? node.consequent : undefined) || vanishes(node.alternate)
      : // `a && b` can be a falsy `a`; `a || b` and `a ?? b` fall back to `b`.
        node.type === "LogicalExpression"
        ? node.operator === "&&" || vanishes(node.right)
        : node.type === "CallExpression" && isJoined && (node.arguments ?? []).every(vanishes);
  answers.set(node, answer);
  return answer;
}

function contains(root: AstNode | null | undefined, test: (node: AstNode) => boolean): boolean {
  let found = false;
  walkAst(root, (node) => {
    found ||= test(node);
    return !found;
  });
  return found;
}

function hasValidWhere(context: RuleContext, steps: readonly ChainStep[]): boolean {
  return steps.some(({ method, call }) => {
    const [where] = method === "where" ? (call.arguments ?? []) : [];
    if (where === undefined) return false;
    if (!canVanish(context, where)) return true;
    // `if (!where) return;` above it, or `if (where) { … }` around it.
    const name = getIdentifierName(unwrapExpression(where));
    return name !== undefined && isGuarded(where, context, saysItIsThere(name));
  });
}

const RUNS = new Set(["all", "execute", "get", "run", "then", "values"]);

/** Whether every way through a statement gives the query of this name a condition, or leaves the function. */
function alwaysNarrows(
  context: RuleContext,
  statement: AstNode | readonly AstNode[] | null | undefined,
  narrows: ReadonlySet<AstNode>,
): boolean {
  if (!isAstNode(statement)) return false;
  if (statement.type === "BlockStatement") {
    return getBlockStatements(statement).some((inner) => alwaysNarrows(context, inner, narrows));
  }
  if (statement.type === "IfStatement") {
    return [statement.consequent, statement.alternate].every(
      (branch) => leaves(branch, context) || alwaysNarrows(context, branch, narrows),
    );
  }
  if (statement.type !== "ExpressionStatement") return false;
  // `query.where(…)`, and `query = query.where(…)`.
  const expression = unwrapExpression(statement.expression);
  const call = expression?.type === "AssignmentExpression" ? unwrapExpression(expression.right) : expression;
  return call !== undefined && [...narrows].some((name) => isInside(name, call) && !isBehindTest(name, call));
}

/** `id && query.where(…)`: the call may not run. */
function isBehindTest(node: AstNode, within: AstNode): boolean {
  const isTest = ({ type }: AstNode): boolean => type === "ConditionalExpression" || type === "LogicalExpression";
  return closest(node, (at) => at === within || isTest(at) || FUNCTION_TYPES.has(at.type)) !== within || isTest(within);
}

/**
 * `const query = db.delete(t)`, which gets its condition later: `query.where(eq(…))`. Each place that runs the query
 * needs one, there or in a statement before it that always runs.
 */
function getsWhereLater(context: RuleContext, write: AstNode, steps: readonly ChainStep[]): boolean {
  const declarator = (steps.at(-1)?.call ?? write).parent;
  if (declarator?.type !== "VariableDeclarator") return false;
  const uses = context.sourceCode
    .getDeclaredVariables(declarator)
    .flatMap(({ references }) => references)
    .filter((use) => use.init !== true && use.isWrite?.() !== true)
    .map(({ identifier }) => identifier);
  const narrows = new Set(uses.filter((use) => hasValidWhere(context, walkFluentChainSteps(use))));
  if (narrows.size === 0) return false;
  return uses.every((use) => {
    if (narrows.has(use)) return true;
    for (let child = use, parent = use.parent; parent != null; child = parent, parent = parent.parent) {
      const statements = getBlockStatements(parent);
      const before = statements.slice(0, Math.max(0, statements.indexOf(child)));
      if (before.some((statement) => alwaysNarrows(context, statement, narrows))) return true;
    }
    // `query.where(maybe);` by itself runs nothing.
    const later = walkFluentChainSteps(use);
    const whole = later.at(-1)?.call ?? use;
    return whole.parent?.type === "ExpressionStatement" && !later.some(({ method }) => RUNS.has(method));
  });
}

/**
 * Whether `apiKey` in `db.delete(apiKey)` is a table and no key: the file uses Drizzle, and the name is one of a module.
 * A key comes in as a parameter, or from a call in the function.
 */
function isNamedTable(target: AstNode | undefined, usesDrizzle: boolean, context: RuleContext): boolean {
  if (!usesDrizzle) return false;
  let root = unwrapExpression(target);
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  const defined = root === undefined ? undefined : findVariable(root, context)?.defs?.[0]?.node;
  if (defined?.type.startsWith("Import") === true) return true;
  const made = defined?.type === "VariableDeclarator" ? unwrapExpression(defined.init) : undefined;
  return (
    root === unwrapExpression(target) &&
    made?.type === "CallExpression" &&
    /Table$|^table$/.test(nameOf(made.callee) ?? "")
  );
}

export const drizzleWriteNeedsWhere: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a .where(...) clause on Drizzle update().set() and delete() chains to prevent accidental full-table writes.",
    },
    messages: {
      updateMissingWhere:
        "Drizzle update().set() chain has no .where(...) clause, or one whose conditions can all be undefined, and will overwrite every row in the table; add a condition that is always set.",
      deleteMissingWhere:
        "Drizzle delete() chain has no .where(...) clause, or one whose conditions can all be undefined, and will delete every row in the table; add a condition that is always set.",
    },
    schema: [],
  },
  create(context) {
    let usesDrizzle = false;
    return {
      ImportDeclaration(node) {
        usesDrizzle ||= isDrizzleSource(getStringValue(node.source) ?? "");
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);

        if (method === "set") {
          const prevCall = resolveConstExpr(callee.object, context);
          if (prevCall?.type !== "CallExpression") return;
          const prevCallee = unwrapExpression(prevCall.callee);
          if (prevCallee?.type !== "MemberExpression" || getMemberPropertyName(prevCallee) !== "update") {
            return;
          }
          const updateArgs = prevCall.arguments ?? [];
          if (updateArgs.length !== 1 || isConstantLiteral(updateArgs[0])) return;

          const steps = walkFluentChainSteps(node);
          if (!hasValidWhere(context, steps) && !getsWhereLater(context, node, steps)) {
            context.report({ node, messageId: "updateMissingWhere" });
          }
          return;
        }

        if (method === "delete") {
          const deleteArgs = node.arguments ?? [];
          if (deleteArgs.length !== 1 || isConstantLiteral(deleteArgs[0])) return;
          const steps = walkFluentChainSteps(node);
          const hasDrizzleHint = steps.some((step) => DRIZZLE_CHAIN_HINTS.has(step.method));
          // A key-value store's `kvDb.delete(id)` takes a key; Drizzle's takes a table.
          const isKey = RECORD_KEY_NAME.test(extractReceiverName(deleteArgs[0]) ?? "");
          if (isKey && !hasDrizzleHint && !isNamedTable(deleteArgs[0], usesDrizzle, context)) return;

          if (hasValidWhere(context, steps) || getsWhereLater(context, node, steps)) return;

          const receiverName = extractReceiverName(callee.object);
          const isDbReceiver = receiverName !== undefined && DRIZZLE_RECEIVER_PATTERN.test(receiverName);

          if (isDbReceiver || hasDrizzleHint) {
            context.report({ node, messageId: "deleteMissingWhere" });
          }
        }
      },
    };
  },
};
