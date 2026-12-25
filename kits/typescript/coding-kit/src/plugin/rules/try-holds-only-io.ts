import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  nameOf,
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
interface TryHoldsOnlyIoOptions {
  /** Helpers that do the I/O themselves: `parsedRows` in `parsedRows.parse(query)`. */
  readonly wrappers?: readonly string[];
}

const EFFECT_RUNNER = /^run(?:Promise|Sync|Fork|Callback)(?:Exit)?(?:With)?$/;

function isFunctionNode(node: AstNode): boolean {
  return (
    node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression"
  );
}

/** The function in `Effect.tryPromise({ try: … })`, and the one in `Effect.tryPromise(…)` itself. */
function isTryCallback(fn: AstNode, effectNames: ReadonlySet<string>): boolean {
  const { parent } = fn;
  const isOption = parent?.type === "Property" && getPropertyName(parent.key, Boolean(parent.computed)) === "try";
  const given = isOption ? parent.parent : fn;
  const call = given?.parent;
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  return (
    call?.arguments?.[0] === given &&
    getMemberPropertyName(callee) === "tryPromise" &&
    effectNames.has(getIdentifierName(unwrapExpression(callee?.object)) ?? "")
  );
}

function isInsideTryPromiseTry(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (!isFunctionNode(current)) continue;
    if (isTryCallback(current, effectNames)) return true;
    // `{ onSave: (next) => Effect.runPromise(save(next)) }` hands a function to someone else, who calls it later.
    if (current.parent?.type === "Property" || current.parent?.type === "VariableDeclarator") return false;
  }
  return false;
}

/** `parsedRows.parse(query)` and `repo.parsedRows.parse(query)`, and not `parsedRows(query).parse(row)`. */
function isWrapperCall(callee: AstNode | undefined, wrappers: ReadonlySet<string>): boolean {
  return wrappers.has(nameOf(callee?.object) ?? "");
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
    schema: [
      {
        type: "object",
        properties: { wrappers: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const wrappers = new Set(((context.options?.[0] ?? {}) as TryHoldsOnlyIoOptions).wrappers);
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
        const method = getMemberPropertyName(callee) ?? "";
        const objName = getIdentifierName(unwrapExpression(callee?.object));
        if (objName !== undefined && effectNames.has(objName) && EFFECT_RUNNER.test(method)) {
          context.report({ node, messageId: "nestedRunInTry", data: { name: method } });
          return;
        }

        if (SCHEMA_PARSE_METHODS.has(method) && !isWrapperCall(callee, wrappers)) {
          const root = getRootIdentifierName(callee?.object);
          if (root === undefined || !NON_SCHEMA_PARSERS.has(root)) {
            context.report({ node, messageId: "parsedInTry", data: { name: method } });
          }
        }
      },
    };
  },
};
