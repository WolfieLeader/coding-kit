import {
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  patternContainsName,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { matchedBy } from "../origin.ts";
import { calledFunction } from "../url-host.ts";

/** What another file says about a key, by its name. Lists of `protocols` and `blocks` say nothing. */
const ASKS_KEY = /allow|block(?!s$)|danger|forbid|proto(?!c)|safe/i;

/** The name of a function or a method, and of the variable that holds it. */
function functionName(fn: AstNode): string | undefined {
  const { parent } = fn;
  if (parent?.type === "MethodDefinition" || parent?.type === "Property") return getPropertyName(parent.key);
  return getIdentifierName(fn.id) ?? (parent?.type === "VariableDeclarator" ? getIdentifierName(parent.id) : undefined);
}

/** `from` in `Object.keys(from)`, `Object.entries(from)` and `Reflect.ownKeys(from)`, also with the list in a const. */
function listedObject(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const list = resolveConstExpr(node, context);
  const isList = /^(?:Object\.(?:entries|keys)|Reflect\.ownKeys)\(/.test(context.sourceCode.getText(list));
  return isList ? list?.arguments?.[0] : undefined;
}

/**
 * `from`, where `key` goes through all its keys: `for (const key in from)`, `for (const [key, value] of
 * Object.entries(from))`, `Object.keys(from).forEach((key) => …)` and `const key = keys[i]`.
 */
function loopedObject(key: AstNode, context: RuleContext): AstNode | undefined {
  const holder = findVariable(key, context)?.defs?.[0]?.node;
  if (holder === undefined) return undefined;
  if (FUNCTION_TYPES.has(holder.type)) {
    const callee = holder.parent?.type === "CallExpression" ? unwrapExpression(holder.parent.callee) : undefined;
    return getMemberPropertyName(callee) === "forEach" ? listedObject(callee?.object, context) : undefined;
  }
  const item = unwrapExpression(holder.init);
  if (item?.type === "MemberExpression" && item.computed === true) return listedObject(item.object, context);
  const loop = holder.parent?.parent;
  if (loop?.left !== holder.parent || !patternContainsName(holder.id, getIdentifierName(key) ?? "")) return undefined;
  if (loop?.type === "ForInStatement") return loop.right ?? undefined;
  return loop?.type === "ForOfStatement" ? listedObject(loop.right, context) : undefined;
}

/** `isUnsafeKey(key)`, and `FORBIDDEN_KEYS.has(key)` or `config.blocked.has(key)` with a list that is not written here. */
function knowsKey(call: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const method = nameOf(callee) ?? "";
  if (method !== "has" && method !== "includes") return ASKS_KEY.test(method);
  const list = resolveConstExpr(callee?.object, context);
  const isMember = list?.type === "MemberExpression";
  const name = isMember && isAstNode(list.property) ? list.property.name : getIdentifierName(list);
  return typeof name === "string" && ASKS_KEY.test(name);
}

/** `Object.hasOwn(into, key)`, `into.hasOwnProperty(key)` and `Object.prototype.hasOwnProperty.call(into, key)`. */
function asksOwn(call: AstNode, into: string, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const method = nameOf(callee) ?? "";
  const owner = context.sourceCode.getText(unwrapExpression(callee?.object));
  const argument = context.sourceCode.getText(call.arguments?.[0]);
  if (method === "call") return owner.endsWith("hasOwnProperty") && argument === into;
  return /^hasOwn(?:Property)?$/.test(method) && (argument === into || owner === into);
}

/** The words in the texts and the patterns of a function: `__proto__` in `(key) => key === "__proto__"`. */
function wordsIn(fn: AstNode): readonly string[] {
  const words: string[] = [];
  walkAst(fn, ({ value }) => {
    if (typeof value === "string") words.push(value);
    if (value instanceof RegExp) words.push(...value.source.split(/\W+/));
  });
  return words;
}

/**
 * The keys that `/^(?:__proto__|constructor)$/.test(key)` and `key.startsWith("__")` ask for, also in a function of this
 * file that gets the key. A pattern that tests `source[key]` asks for none.
 */
function wordsAsked(
  call: AstNode,
  isKey: (part: AstNode | null | undefined) => boolean,
  key: string,
  context: RuleContext,
): readonly string[] {
  const { text, pattern } = matchedBy(call, context);
  if (pattern !== undefined) {
    return context.sourceCode.getText(text).endsWith(`[${key}]`) ? [] : pattern.source.split(/\W+/);
  }
  const own = isKey(call.arguments?.[0]) ? calledFunction(call, context) : undefined;
  if (own !== undefined) return wordsIn(own);
  const callee = unwrapExpression(call.callee);
  const isStart = getMemberPropertyName(callee) === "startsWith" && isKey(callee?.object);
  return isStart && getStringValue(call.arguments?.[0])?.startsWith("__") === true ? ["__proto__"] : [];
}

/**
 * Whether the merge skips the keys that lead to a shared prototype, or goes down only into the target's own. `values` is
 * what it hands on as the next target.
 */
function isCareful(
  merge: AstNode,
  into: string,
  key: string,
  values: readonly string[],
  context: RuleContext,
): boolean {
  const { getText } = context.sourceCode;
  const names = new Set<string>();
  const asks = { key: false, value: false };
  /** `key` or `String(key)`. */
  const isKey = (part: AstNode | null | undefined): boolean =>
    [key, `String(${key})`].includes(getText(part ?? undefined));
  walkAst(merge, (part) => {
    names.add(getStringValue(part) ?? "");
    // `BLOCKED.has(key)`, with the list outside the function.
    const made = part.type === "Identifier" ? resolveConstExpr(part, context) : undefined;
    if (/^(?:Array|New)Expression$/.test(made?.type ?? "")) for (const word of literalsIn(made)) names.add(word);
    // `typeof target[key] === "object"`. A function has the type `function`.
    const isTypeof = part.type === "UnaryExpression" && part.operator === "typeof";
    const isObject = [part.parent?.left, part.parent?.right].some((side) => getStringValue(side) === "object");
    asks.value ||= isTypeof && isObject && values.includes(getText(part.argument ?? undefined));
    if (part.type !== "CallExpression") return;
    for (const word of wordsAsked(part, isKey, key, context)) names.add(word);
    const argument = getText(part.arguments?.[0]);
    asks.value ||= /^is\w*(?:obj|record)/i.test(nameOf(part.callee) ?? "") && values.includes(argument);
    asks.key ||= isKey(part.arguments?.[0]) && knowsKey(part, context);
    asks.key ||= asksOwn(part, into, context);
  });
  // `constructor` leads there too, but not where the target's value has to be an object: it is a function.
  const skipsBoth = names.has("__proto__") && (names.has("constructor") || names.has("prototype") || asks.value);
  return asks.key || skipsBoth;
}

function literalsIn(node: AstNode | undefined): readonly string[] {
  const words: string[] = [];
  walkAst(node, (part) => {
    words.push(getStringValue(part) ?? "");
  });
  return words;
}

export const noProtoMerge: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a deep merge that copies every key into the target: the key `__proto__` of a JSON body changes every object of the program.",
    },
    messages: {
      protoMerge:
        "A body with the key `__proto__` reaches the prototype that all objects share, so one request can set `isAdmin` for everyone. Skip `__proto__`, `constructor` and `prototype`, or go down only into keys that `Object.hasOwn({{target}}, key)` finds.",
    },
    schema: [],
  },
  create(context) {
    const { getText } = context.sourceCode;
    const reported = new Set<AstNode>();
    /** Checks `into[key] = …` in a function that calls itself. */
    const check = (node: AstNode, target: AstNode | undefined, key: AstNode | undefined): void => {
      const into = getIdentifierName(target);
      const from = key?.type === "Identifier" ? loopedObject(key, context) : undefined;
      // `obj[key] = walk(obj[key])` for the keys of `obj` stays in what it was given.
      if (into === undefined || key === undefined || from === undefined || getText(from) === into) return;
      // The merge itself, around the callback of a `forEach`.
      let merge = enclosingFunction(node);
      while (merge !== undefined && merge.params?.some((param) => patternContainsName(param, into)) !== true) {
        merge = enclosingFunction(merge);
      }
      const name = merge === undefined ? undefined : functionName(merge);
      if (merge === undefined || name === undefined || reported.has(merge)) return;
      const isMethod = merge.parent?.type === "MethodDefinition" || merge.parent?.type === "Property";
      const values: string[] = [];
      walkAst(merge, (inner) => {
        const callee = inner.type === "CallExpression" ? unwrapExpression(inner.callee) : undefined;
        const called = isMethod ? getMemberPropertyName(callee) : getIdentifierName(callee);
        if (called === name) values.push(getText(inner.arguments?.[0]));
      });
      if (values.length === 0 || isCareful(merge, into, getText(key), values, context)) return;
      reported.add(merge);
      context.report({ node, messageId: "protoMerge", data: { target: into } });
    };
    return {
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        if (target?.computed === true) check(node, unwrapExpression(target.object), unwrapExpression(target.property));
      },
      // `Object.assign(target, { [key]: source[key] })`.
      CallExpression(node) {
        const [target, ...parts] = (node.arguments ?? []).map((argument) => unwrapExpression(argument));
        if (getText(unwrapExpression(node.callee)) !== "Object.assign") return;
        for (const { key, computed } of parts.flatMap((part) => part?.properties ?? [])) {
          if (computed === true && isAstNode(key)) check(node, target, unwrapExpression(key));
        }
      },
    };
  },
};
