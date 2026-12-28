import {
  calledFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  nameOf,
  unwrapExpression,
  type AstNode,
  type RuleContext,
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
  /** Imported functions that run a callback in `try`, each with the place of that callback: `{ dbQuery: 0 }`. */
  readonly importedWrappers?: Readonly<Record<string, number>>;
}

/** What the rule knows of a file while it looks for the `try` around a call. */
interface File {
  readonly context: RuleContext;
  readonly effectNames: ReadonlySet<string>;
  readonly importedWrappers: ReadonlyMap<string, number>;
}

const EFFECT_RUNNER = /^run(?:Promise|Sync|Fork|Callback)(?:Exit)?(?:With)?$/;

/** The function in `Effect.tryPromise({ try: … })`, and the one in `Effect.tryPromise(…)` itself, also by its name. */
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

/**
 * Whether a call runs `argument` in a `try`: a function of this file that hands its parameter on, such as
 * `const run = (thunk) => Effect.tryPromise({ try: thunk, … })`, or one that `importedWrappers` names.
 */
function isGivenToWrapper(argument: AstNode, file: File, seen: ReadonlySet<AstNode>): boolean {
  const call = argument.parent;
  const at = call?.type === "CallExpression" ? (call.arguments?.indexOf(argument) ?? -1) : -1;
  if (call == null || at === -1) return false;
  if (file.importedWrappers.get(getIdentifierName(unwrapExpression(call.callee)) ?? "") === at) return true;
  const param = calledFunction(call, file.context)?.params?.[at];
  if (param?.type !== "Identifier" || seen.has(param)) return false;
  const known = new Set([...seen, param]);
  return (findVariable(param, file.context)?.references ?? []).some(({ identifier }) => {
    const isCalled = identifier.parent?.type === "CallExpression" && identifier.parent.callee === identifier;
    if (isCalled) return isInsideTryPromiseTry(identifier, file, known);
    return isTryCallback(identifier, file.effectNames) || isGivenToWrapper(identifier, file, known);
  });
}

function isInsideTryPromiseTry(node: AstNode, file: File, seen: ReadonlySet<AstNode> = new Set()): boolean {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (!FUNCTION_TYPES.has(current.type)) continue;
    if (isTryCallback(current, file.effectNames) || isGivenToWrapper(current, file, seen)) return true;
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
        properties: {
          wrappers: { type: "array", items: { type: "string" } },
          importedWrappers: { type: "object", additionalProperties: { type: "integer", minimum: 0 } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as TryHoldsOnlyIoOptions;
    const wrappers = new Set(options.wrappers);
    const effectNames = new Set<string>(["Effect"]);
    const file: File = {
      context,
      effectNames,
      importedWrappers: new Map(Object.entries(options.importedWrappers ?? {})),
    };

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
        const callee = unwrapExpression(node.callee);
        const method = getMemberPropertyName(callee) ?? "";
        const isRunner = EFFECT_RUNNER.test(method);
        if ((!isRunner && !SCHEMA_PARSE_METHODS.has(method)) || !isInsideTryPromiseTry(node, file)) return;

        const objName = getIdentifierName(unwrapExpression(callee?.object));
        if (objName !== undefined && effectNames.has(objName) && isRunner) {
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
