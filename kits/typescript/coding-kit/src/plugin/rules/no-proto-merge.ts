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

/** `isUnsafeKey(key)` of another file, by its name. */
const ASKS_KEY = /allow|block|danger|forbid|proto|safe/i;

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
  walkAst(merge, (part) => {
    names.add(getStringValue(part) ?? "");
    // `BLOCKED.has(key)`, with the list outside the function.
    const made = part.type === "Identifier" ? resolveConstExpr(part, context) : undefined;
    if (/^(?:Array|New)Expression$/.test(made?.type ?? "")) for (const word of literalsIn(made)) names.add(word);
    const isTypeof = part.type === "UnaryExpression" && part.operator === "typeof" && isAstNode(part.argument);
    asks.value ||= isTypeof && values.includes(getText(part.argument ?? undefined));
    if (part.type !== "CallExpression") return;
    const callee = unwrapExpression(part.callee);
    const method = nameOf(callee) ?? "";
    const args = (part.arguments ?? []).map((argument) => getText(argument));
    const owner = getText(unwrapExpression(callee?.object));
    asks.value ||= /^is\w*(?:obj|record)/i.test(method) && values.includes(args[0] ?? "");
    asks.key ||= args.includes(key) && ASKS_KEY.test(method);
    asks.key ||= /^hasOwn(?:Property)?$/.test(method) && (args[0] === into || owner === into);
    asks.key ||= method === "call" && owner.endsWith("hasOwnProperty") && args[0] === into;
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
      while (merge !== undefined && merge.params?.some((param) => getIdentifierName(param) === into) !== true) {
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
