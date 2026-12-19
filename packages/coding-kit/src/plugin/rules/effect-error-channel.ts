import {
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const TRY_METHODS = new Set(["try", "tryPromise"]);
const CATCH_METHODS = new Set(["catch", "catchAll", "catchAllCause", "catchCause", "catchTag", "catchSome"]);
const GENERATOR_OWNERS = new Set(["gen", "fn", "fnUntraced", "fnUntracedEager"]);
const EFFECT_RUNNERS = /^run(?:Promise|Sync|Fork|Callback)(?:Exit)?(?:With)?$/;
const VITEST_CALLERS = new Set(["it", "test", "beforeAll", "beforeEach", "afterAll", "afterEach"]);
const BUILTIN_ERRORS = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "AggregateError"]);
const REJECTING_CALLS = new Set([
  "fetch",
  "json",
  "text",
  "arrayBuffer",
  "blob",
  "formData",
  "bytes",
  "execute",
  "query",
  "batch",
]);
const CONCURRENCY_METHODS = new Set(["all", "forEach", "allSuccesses", "filter", "partition", "validate"]);
const FAIL_METHODS = new Set(["fail", "failSync", "failCause", "die"]);

function isStringOrTemplateNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Literal" && typeof target.value === "string") return true;
  if (target.type === "TemplateLiteral") return true;
  return false;
}

function isEffectVoidOrUndefined(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (
    target.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(target.object)) === "Effect" &&
    getMemberPropertyName(target) === "void"
  ) {
    return true;
  }
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    if (
      callee?.type === "MemberExpression" &&
      getIdentifierName(unwrapExpression(callee.object)) === "Effect" &&
      getMemberPropertyName(callee) === "succeed"
    ) {
      const arg = target.arguments?.[0];
      return arg === undefined || isUndefinedNode(arg);
    }
  }
  return false;
}

function isSilentSwallowHandler(node: AstNode | undefined): boolean {
  const fn = unwrapExpression(node);
  if (fn === undefined) return false;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  const body = fn.body;
  if (!isAstNode(body)) return false;
  if (body.type !== "BlockStatement") {
    return isEffectVoidOrUndefined(body);
  }
  const statements = getBlockStatements(body);
  if (statements.length === 0) return true;
  if (statements.length === 1 && statements[0]?.type === "ReturnStatement") {
    return isEffectVoidOrUndefined(statements[0].argument);
  }
  return false;
}

function getEffectMethod(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  if (getIdentifierName(unwrapExpression(callee.object)) !== "Effect") return undefined;
  return getMemberPropertyName(callee);
}

function isEffectGeneratorFunction(fn: AstNode): boolean {
  if (fn.type !== "FunctionExpression" || fn.generator !== true) return false;
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  const direct = getEffectMethod(call);
  if (direct !== undefined && GENERATOR_OWNERS.has(direct)) return true;
  // `Effect.fn("span")(function* () { ... })`
  if (call.callee?.type === "CallExpression") {
    const outer = getEffectMethod(call.callee);
    return outer !== undefined && GENERATOR_OWNERS.has(outer);
  }
  return false;
}

function enclosingEffectGenerator(node: AstNode): AstNode | undefined {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (
      cur.type === "FunctionDeclaration" ||
      cur.type === "ArrowFunctionExpression" ||
      cur.type === "FunctionExpression"
    ) {
      return isEffectGeneratorFunction(cur) ? cur : undefined;
    }
  }
  return undefined;
}

function isInsideLoopBeforeFunction(node: AstNode): boolean {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (
      cur.type === "ForStatement" ||
      cur.type === "ForOfStatement" ||
      cur.type === "ForInStatement" ||
      cur.type === "WhileStatement" ||
      cur.type === "DoWhileStatement"
    ) {
      return true;
    }
    if (
      cur.type === "FunctionDeclaration" ||
      cur.type === "ArrowFunctionExpression" ||
      cur.type === "FunctionExpression"
    ) {
      return false;
    }
  }
  return false;
}

function getUntypedFailureKind(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Literal" || target.type === "TemplateLiteral") return "a raw literal";
  if (target.type === "NewExpression") {
    const ctor = getIdentifierName(unwrapExpression(target.callee));
    if (ctor !== undefined && BUILTIN_ERRORS.has(ctor)) {
      return `\`new ${ctor}()\``;
    }
  }
  return undefined;
}

function findRejectingCallInCallback(fn: AstNode | undefined): string | undefined {
  const target = unwrapExpression(fn);
  if (target === undefined) return undefined;
  if (target.type !== "ArrowFunctionExpression" && target.type !== "FunctionExpression") return undefined;
  const body = target.body;
  if (!isAstNode(body)) return undefined;

  let hit: string | undefined;
  walkAst(body, (current) => {
    if (hit !== undefined) return false;
    if (current.type === "CallExpression") {
      const callee = unwrapExpression(current.callee);
      const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
      if (name !== undefined && REJECTING_CALLS.has(name)) {
        hit = name;
        return false;
      }
    }
    return undefined;
  });
  return hit;
}

function hasUnboundedConcurrency(args: readonly AstNode[]): AstNode | undefined {
  for (const arg of args) {
    const target = unwrapExpression(arg);
    if (target?.type !== "ObjectExpression") continue;
    const prop = getObjectProperty(target, "concurrency");
    if (prop !== undefined && isAstNode(prop.value) && getStringValue(prop.value) === "unbounded") {
      return prop;
    }
  }
  return undefined;
}

function isArrayMapCall(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "map";
}

function isVitestCallback(fn: AstNode): boolean {
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  const callee = unwrapExpression(call.callee);
  const root =
    callee?.type === "Identifier"
      ? getIdentifierName(callee)
      : callee?.type === "MemberExpression"
        ? getIdentifierName(unwrapExpression(callee.object))
        : undefined;
  return root !== undefined && VITEST_CALLERS.has(root);
}

export const effectErrorChannel: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Effect 4 error-channel and concurrency discipline: typed Data.TaggedError failures, inline try/tryPromise catch mappers, no throw/plain yield/nested run* inside generators, no yield* loops, no unbounded concurrency, no rejecting calls in Effect.promise, and no unrun Effects.",
    },
    messages: {
      missingCatchMapper:
        "Effect.{{method}}() without a 'catch' mapper yields an untyped UnknownException; pass { try: () => ..., catch: (cause) => new TaggedError({ cause }) }.",
      swallowedError:
        "Effect.{{method}}() silently discards errors with Effect.void; log the error, map it to a typed error, or return an explicit recovery value.",
      dieString:
        "Effect.die() with a raw string loses the stack trace; pass `new Error(...)` or a typed error instance instead.",
      untypedFail:
        "Fail with a `Data.TaggedError` class instead of {{kind}}, so callers can match exhaustively with `Effect.catchTag`.",
      errorClass: "Declare expected Effect failures with `Data.TaggedError` from `effect`, not `extends {{name}}`.",
      throwInGenerator:
        "Throwing inside `Effect.gen` / `Effect.fn` creates a defect, not a typed error; write `return yield* new TaggedError(...)`.",
      yieldWithoutStar: "Use `yield*` inside `Effect.gen` / `Effect.fn`; plain `yield` does not run the Effect.",
      nestedRun:
        "Calling `Effect.{{method}}()` inside an Effect generator starts a nested runtime and breaks interruption/error propagation; compose with `yield*`.",
      rejectingPromise:
        "`Effect.promise` turns rejections into defects (500). `{{name}}()` can reject; wrap it in `Effect.tryPromise({ try, catch })` with a tagged error.",
      unboundedConcurrency:
        "Unbounded concurrency in `Effect.{{method}}` can exhaust outbound connections or DB pools; pass a numeric cap such as `{ concurrency: 4 }`.",
      yieldInLoop:
        "`yield*` inside a loop runs Effects sequentially (N+1 / serial I/O); use a batched query or `Effect.forEach(items, fn, { concurrency: N })`.",
      allOfMap:
        "Prefer `Effect.forEach(items, fn, { concurrency: N })` over `Effect.all(items.map(...))` so Effects are built lazily and fail fast.",
      floatingEffect:
        "This `Effect.{{method}}(...)` expression is discarded and never runs; `yield*` it inside `Effect.gen`/`Effect.fn` or return it.",
      failWithoutReturn:
        "Write `return yield* Effect.{{method}}(...)` so TypeScript narrows following code as unreachable.",
      testReturnsEffect:
        "Vitest only awaits Promises, so a returned Effect never runs and the test passes silently. Write `await Effect.runPromise(...)` instead.",
    },
    schema: [],
  },
  create(context) {
    let importsEffect = false;

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (
          source === "effect" ||
          (source !== undefined && source.startsWith("effect/") && source !== "effect/Redacted")
        ) {
          importsEffect = true;
        }
      },
      ClassDeclaration(node) {
        if (!importsEffect) return;
        const superClass = (node as AstNode & { readonly superClass?: AstNode | null }).superClass;
        const baseName = getIdentifierName(unwrapExpression(superClass));
        if (baseName !== undefined && BUILTIN_ERRORS.has(baseName)) {
          context.report({ node, messageId: "errorClass", data: { name: baseName } });
        }
      },
      ThrowStatement(node) {
        if (!importsEffect) return;
        if (enclosingEffectGenerator(node) !== undefined) {
          context.report({ node, messageId: "throwInGenerator" });
        }
      },
      YieldExpression(node) {
        if (!importsEffect) return;
        if (enclosingEffectGenerator(node) === undefined) return;
        const delegate = (node as AstNode & { readonly delegate?: boolean }).delegate;
        if (delegate !== true) {
          context.report({ node, messageId: "yieldWithoutStar" });
          return;
        }
        if (isInsideLoopBeforeFunction(node)) {
          context.report({ node, messageId: "yieldInLoop" });
        }
        const yieldedMethod = getEffectMethod(node.argument);
        if (
          yieldedMethod !== undefined &&
          FAIL_METHODS.has(yieldedMethod) &&
          node.parent?.type === "ExpressionStatement"
        ) {
          context.report({ node, messageId: "failWithoutReturn", data: { method: yieldedMethod } });
        }
      },
      ExpressionStatement(node) {
        if (!importsEffect) return;
        const method = getEffectMethod(node.expression);
        if (method !== undefined && !EFFECT_RUNNERS.test(method)) {
          context.report({ node, messageId: "floatingEffect", data: { method } });
        }
      },
      ReturnStatement(node) {
        if (!importsEffect) return;
        const method = getEffectMethod(node.argument);
        if (method === undefined || EFFECT_RUNNERS.test(method)) return;
        for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
          if (
            cur.type === "ArrowFunctionExpression" ||
            cur.type === "FunctionExpression" ||
            cur.type === "FunctionDeclaration"
          ) {
            if (isVitestCallback(cur)) {
              context.report({ node, messageId: "testReturnsEffect" });
            }
            break;
          }
        }
      },
      ArrowFunctionExpression(node) {
        if (!importsEffect) return;
        if (
          node.body !== undefined &&
          isAstNode(node.body) &&
          node.body.type !== "BlockStatement" &&
          isVitestCallback(node)
        ) {
          const method = getEffectMethod(node.body);
          if (method !== undefined && !EFFECT_RUNNERS.test(method)) {
            context.report({ node: node.body, messageId: "testReturnsEffect" });
          }
        }
      },
      CallExpression(node) {
        const method = getEffectMethod(node);
        if (method === undefined) return;
        const args = node.arguments ?? [];

        if (EFFECT_RUNNERS.test(method) && enclosingEffectGenerator(node) !== undefined) {
          context.report({ node, messageId: "nestedRun", data: { method } });
          return;
        }

        if (TRY_METHODS.has(method)) {
          const first = unwrapExpression(args[0]);
          if (first === undefined) return;
          if (first.type === "ArrowFunctionExpression" || first.type === "FunctionExpression") {
            context.report({ node, messageId: "missingCatchMapper", data: { method } });
            return;
          }
          if (
            first.type === "ObjectExpression" &&
            !hasSpreadElement(first) &&
            getObjectProperty(first, "catch") === undefined
          ) {
            context.report({ node, messageId: "missingCatchMapper", data: { method } });
          }
          return;
        }

        if (method === "promise") {
          const rejecting = findRejectingCallInCallback(args[0]);
          if (rejecting !== undefined) {
            context.report({ node, messageId: "rejectingPromise", data: { name: rejecting } });
          }
          return;
        }

        if (method === "fail") {
          const kind = getUntypedFailureKind(args[0]);
          if (kind !== undefined) {
            context.report({ node, messageId: "untypedFail", data: { kind } });
          }
          return;
        }

        if (method === "die" && args.length > 0 && isStringOrTemplateNode(args[0])) {
          context.report({ node, messageId: "dieString" });
          return;
        }

        if (CONCURRENCY_METHODS.has(method)) {
          const unbounded = hasUnboundedConcurrency(args);
          if (unbounded !== undefined) {
            context.report({ node: unbounded, messageId: "unboundedConcurrency", data: { method } });
          }
        }

        if (method === "all" && isArrayMapCall(args[0])) {
          context.report({ node, messageId: "allOfMap" });
          return;
        }

        if (CATCH_METHODS.has(method) && args.length > 0) {
          const handler = args[args.length - 1];
          if (isSilentSwallowHandler(handler)) {
            context.report({ node, messageId: "swallowedError", data: { method } });
          }
        }
      },
    };
  },
};
