import {
  asNodeList,
  closest,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  isTransparentWrapper,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type ScopeVariable,
} from "./ast.ts";
import { implies, isGuarded, isInside, leaves, LOOPS } from "./origin.ts";

interface Question {
  readonly context: RuleContext;
  /** Whether an item leaves nothing behind: `undefined`, or `name ? eq(…) : undefined`. */
  readonly isNothing: (item: AstNode) => boolean;
  /** The answer for each use. While one is being read, it is empty: `filters.push(...filters.map(copy))`. */
  readonly known: Map<AstNode, boolean>;
}

/** What each operator says of an empty list and a number: `ids.length < 2` is true. */
const OF_NONE: ReadonlyMap<string, (count: number) => boolean> = new Map([
  ["<", (count) => 0 < count],
  ["<=", (count) => 0 <= count],
  [">", (count) => 0 > count],
  [">=", (count) => 0 >= count],
  ["==", (count) => 0 === count],
  ["===", (count) => 0 === count],
  ["!=", (count) => 0 !== count],
  ["!==", (count) => 0 !== count],
]);
const FLIPPED: ReadonlyMap<string, string> = new Map([
  ["<", ">"],
  [">", "<"],
  ["<=", ">="],
  [">=", "<="],
]);

/** `ids.length > 0`, `1 <= ids.length`, or with `negated` a false `ids.length === 0`. `ids.length < 100` says nothing. */
function saysNotEmpty(test: AstNode, negated: boolean, name: string, context: RuleContext): boolean {
  const isLength = (node: AstNode | null | undefined): boolean => {
    const member = unwrapExpression(node);
    return getMemberPropertyName(member) === "length" && getIdentifierName(unwrapExpression(member?.object)) === name;
  };
  if (isLength(test)) return !negated;
  const { type, operator = "", left, right } = test;
  const isFirst = isLength(left);
  if (type !== "BinaryExpression" || (!isFirst && !isLength(right))) return false;
  const count = resolveConstExpr(isFirst ? right : left, context)?.value;
  const ofNone = OF_NONE.get(isFirst ? operator : (FLIPPED.get(operator) ?? operator));
  // An empty list would have given the other answer.
  return typeof count === "number" && ofNone?.(count) === negated;
}

/** `SQL?`, `second?: SQL` and `...SQL[]` in a tuple. */
function canBeMissing(element: AstNode): boolean {
  if (element.type === "TSOptionalType" || element.optional === true) return true;
  const rest = element.type === "TSRestType" ? element.typeAnnotation : undefined;
  return isEmptyByType(rest?.type === "TSNamedTupleMember" ? rest.elementType : rest) === true;
}

/** What the type of a parameter says: `SQL[]` and `[SQL?]` can be empty, and the tuple `[SQL, ...SQL[]]` can't. */
function isEmptyByType(type: AstNode | null | undefined): boolean | undefined {
  if (type?.type === "TSTypeOperator") return isEmptyByType(type.typeAnnotation);
  if (type?.type === "TSTupleType") return (type.elementTypes ?? []).every(canBeMissing);
  const isArray = type?.type === "TSArrayType" || /^(?:Readonly)?Array$/.test(getIdentifierName(type?.typeName) ?? "");
  return isArray ? true : undefined;
}

/** What always runs of a statement or an expression. It can go on without its other parts. */
const ALWAYS_RUN: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ["ConditionalExpression", ["test"]],
  ["ForInStatement", ["right"]],
  ["ForOfStatement", ["right"]],
  ["ForStatement", ["init", "test"]],
  ["IfStatement", ["test"]],
  ["LogicalExpression", ["left"]],
  ["SwitchStatement", ["discriminant"]],
  ["TryStatement", ["block", "finalizer"]],
  ["WhileStatement", ["test"]],
  ...[...FUNCTION_TYPES].map((type): [string, readonly string[]] => [type, []]),
]);

const isBefore = (first: AstNode, second: AstNode): boolean => first.range[1] <= second.range[0];

/** Whether the code can get from `change` to `use`, also in the next round of a loop around both. */
function leadsTo(change: AstNode, use: AstNode, isNextRound = false): boolean {
  let part = change;
  for (let { parent } = change; parent != null; { parent } = parent) {
    if (isInside(use, parent)) {
      const isBranch = /^(?:Conditional|If|Switch)/.test(parent.type) && part !== parent.test;
      return isNextRound || !isBranch;
    }
    if (FUNCTION_TYPES.has(parent.type)) return false;
    const last = parent.type === "BlockStatement" ? asNodeList(parent.body).at(-1)?.type : undefined;
    if (last === "ReturnStatement" || last === "ThrowStatement") return false;
    const isBreak = last === "BreakStatement";
    if (isBreak || (last === "ContinueStatement" && !isNextRound)) {
      const left = closest(parent, ({ type }) => LOOPS.has(type) || (isBreak && type === "SwitchStatement"));
      if (isInside(use, left)) return false;
    }
    part = parent;
  }
  return false;
}

/** What code does to a list at one place: `hands` is a call that may put something in it. */
interface Change {
  readonly at: AstNode;
  readonly kind: "empties" | "fills" | "hands";
}

/** Whether a test says that the list has something in it: `filters.length > 0`, or with `negated` a false one. */
type SaysFilled = (test: AstNode, negated: boolean) => boolean;

/** `if (filters.length === 0) filters.push(…)`: the way past `part` is one where the list has something already. */
function isFilledWithout(part: AstNode, parent: AstNode, saysFilled: SaysFilled, context: RuleContext): boolean {
  const { type, operator } = parent;
  if (type === "LogicalExpression") {
    return operator !== "??" && implies(parent.left, saysFilled, operator === "&&", context);
  }
  const isBranch = type === "IfStatement" || type === "ConditionalExpression";
  return isBranch && implies(parent.test, saysFilled, parent.consequent === part, context);
}

/**
 * Whether every way through `around` runs `change`, or one of `changes` in the other branch of an `if`. A branch that
 * leaves the function needs none, and neither does the way past a test that finds something in the list.
 */
function alwaysRuns(
  change: AstNode,
  around: AstNode | undefined,
  changes: readonly AstNode[],
  saysFilled: SaysFilled,
  context: RuleContext,
): boolean {
  let part = change;
  for (let { parent } = change; part !== around && parent != null; { parent } = parent) {
    const keys = ALWAYS_RUN.get(parent.type);
    const isSkipped = keys?.every((key) => Reflect.get(parent, key) !== part) === true;
    const other = parent.consequent === part ? parent.alternate : parent.consequent;
    const isInBoth =
      parent.type === "IfStatement" &&
      isAstNode(other) &&
      (leaves(other, context) ||
        changes.some((same) => isInside(same, other) && alwaysRuns(same, other, changes, saysFilled, context)));
    if (isSkipped && !isInBoth && !isFilledWithout(part, parent, saysFilled, context)) return false;
    // A `try` may have stopped before it, when the `catch` goes on.
    if (parent.block === part && isAstNode(parent.handler?.body) && !leaves(parent.handler.body, context)) return false;
    part = parent;
  }
  return part === around;
}

/** What holds a value as it is: `{ filters }` in `addTeam({ filters })`. */
const HOLDERS = new Set(["ArrayExpression", "ObjectExpression", "Property"]);
/** They look at a list, and put nothing in it. */
const LOOKS =
  /^(?:(?:\w+\.)*(?:console|log|\w*[lL]ogger)\.\w+|Array\.(?:from|isArray)|Boolean|JSON\.stringify|Object\.(?:entries|freeze|keys|values)|String|structuredClone)$/;

function withWrappers(node: AstNode, more: ReadonlySet<string> = new Set()): AstNode {
  let whole = node;
  for (let { parent } = node; parent != null; { parent } = parent) {
    if (!isTransparentWrapper(parent) && !more.has(parent.type)) break;
    whole = parent;
  }
  return whole;
}

/** `all` in `const all = filters`. */
function namedBy(whole: AstNode, context: RuleContext): ScopeVariable | undefined {
  const { parent } = whole;
  const isNamed = parent?.type === "VariableDeclarator" && parent.init === whole && parent.id?.type === "Identifier";
  return isNamed ? findVariable(parent.id, context) : undefined;
}

/** The calls that get a list, by itself or in an object. */
function callsWith(list: AstNode, context: RuleContext, depth = 0): readonly Change[] {
  const whole = withWrappers(list, HOLDERS);
  const { parent } = whole;
  if (parent?.type === "CallExpression" && parent.callee !== whole) {
    const name = context.sourceCode.getText(unwrapExpression(parent.callee)).replaceAll("?.", ".");
    return LOOKS.test(name) ? [] : [{ at: parent, kind: "hands" }];
  }
  const references = depth > 2 ? [] : (namedBy(whole, context)?.references ?? []);
  return references.flatMap((ref) => (ref.init === true ? [] : callsWith(ref.identifier, context, depth + 1)));
}

/** `filters.push(…)`, `filters[0] = …`, `filters.pop()` and `filters.length = 0`. */
function changeOf(member: AstNode, question: Question): Change["kind"] | undefined {
  const name = getMemberPropertyName(member) ?? "";
  const { type = "", operator, callee, left, right, arguments: given = [] } = member.parent ?? {};
  if (type === "CallExpression" && callee === member) {
    if (name === "pop" || name === "shift") return "empties";
    const added = name === "splice" ? given.slice(2) : /^(?:push|unshift)$/.test(name) ? given : [];
    if (!hasNoItem(added, question)) return "fills";
    // `splice(100)` leaves the first ones, and `splice(at, 0)` all of them.
    const [start, count] = given.map((argument) => unwrapExpression(argument)?.value);
    return name === "splice" && given.length > 0 && count !== 0 && !(Number(start) > 0) ? "empties" : undefined;
  }
  if (name === "length") {
    const isKept = operator === "=" && Number(unwrapExpression(right)?.value) > 0;
    const isLess = operator === "--" || (left === member && !isKept);
    return isLess ? "empties" : undefined;
  }
  return left === member && operator === "=" && right != null && !question.isNothing(right) ? "fills" : undefined;
}

/** Everything that the code does to a list, also by another name of it. */
function changesOf(variable: ScopeVariable, question: Question, seen = new Set([variable])): readonly Change[] {
  const { context } = question;
  return variable.references.flatMap((ref): readonly Change[] => {
    if (ref.init === true) return [];
    const whole = withWrappers(ref.identifier);
    const { parent } = whole;
    if (ref.isWrite?.() === true) {
      // Another name for the list goes on to stand for something else.
      if (seen.size > 1) return [];
      const at = closest(parent, ({ type }) => type === "AssignmentExpression");
      // `for (filters of lists)`.
      if (at === undefined) return [{ at: whole, kind: "hands" }];
      const isEmptied = at.left === whole && at.operator === "=" && isEmptyAt(at.right, question);
      return [{ at, kind: isEmptied ? "empties" : "fills" }];
    }
    if (parent?.type === "MemberExpression" && parent.object === whole) {
      const kind = changeOf(parent, question);
      return kind === undefined || parent.parent == null ? [] : [{ at: parent.parent, kind }];
    }
    const other = namedBy(whole, context);
    const isNew = other !== undefined && !seen.has(other);
    return [...callsWith(ref.identifier, context), ...(isNew ? changesOf(other, question, seen.add(other)) : [])];
  });
}

function hasNoItem(items: readonly (AstNode | null)[] | undefined, question: Question): boolean {
  return (items ?? []).every(
    (item) =>
      item === null || (item.type === "SpreadElement" ? isEmptyAt(item.argument, question) : question.isNothing(item)),
  );
}

/** Each has an item only for an item of the list before it. */
const FOLLOWS = new Set(["filter", "flatMap", "map"]);

/** `otherwise` is the answer for a list that the file doesn't show. */
function isEmptyAt(list: AstNode | null | undefined, question: Question, otherwise = false): boolean {
  const { context, known } = question;
  const node = unwrapExpression(list);
  if (node?.type === "ArrayExpression") return hasNoItem(node.elements, question);
  if (node?.type === "CallExpression") {
    const callee = unwrapExpression(node.callee);
    const follows = callee?.type === "MemberExpression" && FOLLOWS.has(getMemberPropertyName(callee) ?? "");
    return follows ? isEmptyAt(callee.object, question, true) : otherwise;
  }
  const variable = node === undefined ? undefined : findVariable(node, context);
  if (node === undefined || variable === undefined) return otherwise;
  const before = known.get(node);
  if (before !== undefined) return before;
  known.set(node, true);
  const answer = isVariableEmpty(variable, node, question, otherwise);
  known.set(node, answer);
  return answer;
}

/** The widest loop or function around `node` that `other` is outside of. */
function widest(other: AstNode, node: AstNode, types: ReadonlySet<string>): AstNode | undefined {
  let found: AstNode | undefined;
  for (let { parent } = node; parent != null && !isInside(other, parent); { parent } = parent) {
    if (types.has(parent.type)) found = parent;
  }
  return found;
}

/** Whether a list can be empty where the code uses it: nothing is sure to be in it, or not any more. */
function isVariableEmpty(variable: ScopeVariable, use: AstNode, question: Question, otherwise: boolean): boolean {
  const { context } = question;
  const changes = changesOf(variable, question);
  const isLost = (since: AstNode): boolean => {
    const loop = widest(since, use, LOOPS);
    return changes.some(
      ({ at, kind }) =>
        kind === "empties" &&
        ((isBefore(since, at) && isBefore(at, use) && leadsTo(at, use)) ||
          (loop !== undefined && isInside(at, loop) && leadsTo(at, use, true))),
    );
  };
  const isKnown: SaysFilled = (part, negated) => saysNotEmpty(part, negated, variable.name, context) && !isLost(part);
  const fills = changes.filter(({ kind }) => kind === "fills").map(({ at }) => at);
  const isSure = ({ at, kind }: Change): boolean => {
    if (kind === "empties" || !isBefore(at, use)) return false;
    // `names.map((name) => addName(filters, name))` runs its callback, as far as this file shows.
    if (kind === "hands") return leadsTo(widest(use, at, FUNCTION_TYPES) ?? at, use);
    const around = closest(at, (node) => isInside(use, node));
    return leadsTo(at, use) && alwaysRuns(at, around, fills, isKnown, context);
  };
  if (changes.some((change) => isSure(change) && !isLost(change.at))) return false;
  if (isGuarded(use, context, isKnown)) return false;
  const [definition] = variable.defs ?? [];
  const name = definition?.name;
  if (name !== undefined && isLost(name)) return true;
  if (definition?.node?.type === "VariableDeclarator") return isEmptyAt(definition.node.init, question, otherwise);
  const holder = name?.parent?.type === "RestElement" ? name.parent : name;
  return isEmptyByType(holder?.typeAnnotation?.typeAnnotation) ?? otherwise;
}

/**
 * Whether a list can have nothing in it where the code uses it: `const filters = []` with a `push` in an `if`, an array
 * that the caller gives, or `ids.map(…)` of any list.
 */
export function canBeEmpty(
  list: AstNode | null | undefined,
  isNothing: Question["isNothing"],
  context: RuleContext,
): boolean {
  return isEmptyAt(list, { context, isNothing, known: new Map() });
}
