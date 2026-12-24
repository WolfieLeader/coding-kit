import {
  closest,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type ScopeVariable,
} from "./ast.ts";
import { isGuarded } from "./origin.ts";

interface Question {
  readonly context: RuleContext;
  /** Whether an item leaves nothing behind: `undefined`, or `name ? eq(…) : undefined`. */
  readonly isNothing: (item: AstNode) => boolean;
  /** The lists that it asked about already: `filters.push(...filters.map(copy))` leads back to itself. */
  readonly seen: Set<ScopeVariable>;
}

const NOT_EMPTY = new Set([">0", ">=1", "!==0", "!=0"]);
const EMPTY = new Set(["===0", "==0", "<1", "<=0"]);

/** `ids.length > 0`, or with `negated` a false `ids.length === 0`. `ids.length < 100` says nothing. */
function saysNotEmpty(test: AstNode, negated: boolean, name: string): boolean {
  const isLength = (node: AstNode | null | undefined): boolean => {
    const member = unwrapExpression(node);
    return getMemberPropertyName(member) === "length" && getIdentifierName(unwrapExpression(member?.object)) === name;
  };
  if (isLength(test)) return !negated;
  if (test.type !== "BinaryExpression" || !isLength(test.left)) return false;
  return (negated ? EMPTY : NOT_EMPTY).has(`${test.operator ?? ""}${String(unwrapExpression(test.right)?.value)}`);
}

/** What the type of a parameter says: `SQL[]` can be empty, and the tuple `[SQL, ...SQL[]]` can't. */
function isEmptyByType(type: AstNode | null | undefined): boolean | undefined {
  if (type?.type === "TSTypeOperator") return isEmptyByType(type.typeAnnotation);
  if (type?.type === "TSTupleType") return false;
  const isArray = type?.type === "TSArrayType" || /^(?:Readonly)?Array$/.test(getIdentifierName(type?.typeName) ?? "");
  return isArray ? true : undefined;
}

/** Whether the code gives the list an item on every way to `use`, or hands it to code that may. */
function isFilled(variable: ScopeVariable, use: AstNode, question: Question): boolean {
  return variable.references.some(({ identifier, init }) => {
    const { parent } = identifier;
    if (init === true || parent?.type === "SpreadElement") return false;
    if (parent?.type !== "MemberExpression" || parent.object !== identifier) return true;
    const call = parent.parent;
    if (!/^(?:push|unshift)$/.test(getMemberPropertyName(parent) ?? "") || call?.type !== "CallExpression")
      return false;
    if (hasNoItem(call.arguments, question)) return false;
    // In an `if`, a loop, another function or `name && filters.push(…)` it may never run.
    const statement = call.parent;
    const block = statement?.type === "ExpressionStatement" ? statement.parent : undefined;
    const isAround = block != null && closest(use, (node) => node === block) !== undefined;
    return isAround && call.range[1] <= use.range[0];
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
  const { context, seen } = question;
  const node = unwrapExpression(list);
  if (node?.type === "ArrayExpression") return hasNoItem(node.elements, question);
  if (node?.type === "CallExpression") {
    const callee = unwrapExpression(node.callee);
    const follows = callee?.type === "MemberExpression" && FOLLOWS.has(getMemberPropertyName(callee) ?? "");
    return follows ? isEmptyAt(callee.object, question, true) : otherwise;
  }
  const name = getIdentifierName(node);
  const variable = node === undefined ? undefined : findVariable(node, context);
  if (node === undefined || name === undefined || variable === undefined) return otherwise;
  if (seen.has(variable)) return true;
  seen.add(variable);
  if (isGuarded(node, context, (part, negated) => saysNotEmpty(part, negated, name))) return false;
  const [definition] = variable.defs ?? [];
  if (definition?.node?.type === "VariableDeclarator") {
    return isEmptyAt(definition.node.init, question, otherwise) && !isFilled(variable, node, question);
  }
  const parameter = definition?.name;
  const holder = parameter?.parent?.type === "RestElement" ? parameter.parent : parameter;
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
  return isEmptyAt(list, { context, isNothing, seen: new Set() });
}
