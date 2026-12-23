import {
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  patternContainsName,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

/** The name of a function, and of the variable that holds it. */
function functionName(fn: AstNode): string | undefined {
  return (
    getIdentifierName(fn.id) ?? (fn.parent?.type === "VariableDeclarator" ? getIdentifierName(fn.parent.id) : undefined)
  );
}

/** `key` in `for (const key in from)`, `for (const [key, value] of Object.entries(from))` and `keys(from).forEach(…)`. */
function isKeyOfLoop(key: AstNode, context: RuleContext): boolean {
  const name = getIdentifierName(key) ?? "";
  const declared = findVariable(key, context)?.defs?.[0];
  const holder = declared?.node;
  if (holder !== undefined && FUNCTION_TYPES.has(holder.type)) {
    const callee = holder.parent?.type === "CallExpression" ? unwrapExpression(holder.parent.callee) : undefined;
    return getMemberPropertyName(callee) === "forEach" && listsKeys(callee?.object, context);
  }
  const loop = holder?.parent?.parent;
  if (loop?.left !== holder?.parent || !patternContainsName(holder?.id, name)) return false;
  return loop?.type === "ForInStatement" || (loop?.type === "ForOfStatement" && listsKeys(loop.right, context));
}

/** `Object.keys(from)`, `Object.entries(from)` and `Reflect.ownKeys(from)`. */
function listsKeys(node: AstNode | null | undefined, context: RuleContext): boolean {
  const list = unwrapExpression(node);
  return (
    list !== undefined && /^(?:Object\.(?:entries|keys)|Reflect\.ownKeys)\(/.test(context.sourceCode.getText(list))
  );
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
    const reported = new Set<AstNode>();
    return {
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        const into = getIdentifierName(unwrapExpression(target?.object));
        const key = target?.computed === true ? unwrapExpression(target.property) : undefined;
        if (into === undefined || key?.type !== "Identifier" || !isKeyOfLoop(key, context)) return;
        // The merge itself, around the callback of a `forEach`.
        let merge = enclosingFunction(node);
        while (merge !== undefined && merge.params?.some((param) => getIdentifierName(param) === into) !== true) {
          merge = enclosingFunction(merge);
        }
        const name = merge === undefined ? undefined : functionName(merge);
        if (merge === undefined || name === undefined) return;
        const text = context.sourceCode.getText(merge);
        const asksTarget = [`hasOwn(${into},`, `${into}.hasOwnProperty(`, `hasOwnProperty.call(${into},`];
        if (text.includes("__proto__") || asksTarget.some((asked) => text.includes(asked))) return;
        const calls: AstNode[] = [];
        walkAst(merge, (inner) => {
          if (inner.type === "CallExpression" && getIdentifierName(unwrapExpression(inner.callee)) === name)
            calls.push(inner);
        });
        if (calls.length === 0 || reported.has(merge)) return;
        reported.add(merge);
        context.report({ node, messageId: "protoMerge", data: { target: into } });
      },
    };
  },
};
