import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const SCHEMA_PARSE_METHODS = new Set([
  "parse",
  "parseAsync",
  "decodeSync",
  "decodeUnknownSync",
  "decodePromise",
  "decodeUnknownPromise",
  "decodeEffect",
  "decodeUnknownEffect",
]);

const NON_SCHEMA_PARSERS = new Set(["JSON", "URL", "Date", "Number", "DateTime", "path", "qs"]);
const EFFECT_RUNNER = /^run(?:Promise|Sync|Fork|Callback)(?:Exit)?(?:With)?$/;

function isFunctionNode(node: AstNode): boolean {
  return (
    node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression"
  );
}

function isTryPropertyOfTryPromise(node: AstNode | null | undefined, effectNames: ReadonlySet<string>): boolean {
  if (node?.type !== "Property" || getPropertyName(node.key, Boolean(node.computed)) !== "try") {
    return false;
  }
  const obj = node.parent;
  const call = obj?.parent;
  if (call?.type !== "CallExpression" || call.arguments?.[0] !== obj) {
    return false;
  }
  const callee = unwrapExpression(call.callee);
  const objName = callee?.type === "MemberExpression" ? getIdentifierName(unwrapExpression(callee.object)) : undefined;
  return (
    callee?.type === "MemberExpression" &&
    objName !== undefined &&
    effectNames.has(objName) &&
    getMemberPropertyName(callee) === "tryPromise"
  );
}

function isInsideTryPromiseTry(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (!isFunctionNode(current)) continue;
    if (isTryPropertyOfTryPromise(current.parent, effectNames)) return true;
    // `{ onSave: (next) => Effect.runPromise(save(next)) }` hands a function to someone else, who calls it later.
    if (current.parent?.type === "Property" || current.parent?.type === "VariableDeclarator") return false;
  }
  return false;
}

export const tryHoldsOnlyIo: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep the `try` callback of `Effect.tryPromise` focused on the fallible I/O call: run schema parsing and inner Effects outside `try`.",
    },
    messages: {
      parsedInTry:
        "Calling `.{{name}}()` inside `Effect.tryPromise({ try })` turns a schema mismatch bug into the `catch` outage error. Return the raw I/O result from `try` and parse it after in `Effect.map` / `Effect.flatMap`.",
      nestedRunInTry:
        "Calling `Effect.{{name}}()` inside `Effect.tryPromise({ try })` swallows the inner Effect's typed failures and defects into `catch`. Compose the inner Effect with `yield*` or `Effect.flatMap` instead.",
    },
    schema: [],
  },
  create(context) {
    const effectNames = new Set<string>(["Effect"]);

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source === "effect") {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "Effect") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) effectNames.add(local);
            }
          }
        } else if (source === "effect/Effect") {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportNamespaceSpecifier" || spec.type === "ImportDefaultSpecifier") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) effectNames.add(local);
            }
          }
        }
      },
      CallExpression(node) {
        if (!isInsideTryPromiseTry(node, effectNames)) return;

        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;

        const objName = getIdentifierName(unwrapExpression(callee.object));
        if (objName !== undefined && effectNames.has(objName) && EFFECT_RUNNER.test(method)) {
          context.report({ node, messageId: "nestedRunInTry", data: { name: method } });
          return;
        }

        if (SCHEMA_PARSE_METHODS.has(method)) {
          const root = getRootIdentifierName(callee.object);
          if (root === undefined || !NON_SCHEMA_PARSERS.has(root)) {
            context.report({ node, messageId: "parsedInTry", data: { name: method } });
          }
        }
      },
    };
  },
};
