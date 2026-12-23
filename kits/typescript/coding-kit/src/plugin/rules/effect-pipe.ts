import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const EFFECT_MODULES = new Set(["effect", "effect/Effect", "effect/Function", "effect/Option", "effect/Exit"]);

const EFFECT_COMBINATORS = new Set([
  "map",
  "flatMap",
  "tap",
  "tapError",
  "andThen",
  "mapError",
  "mapBoth",
  "catch",
  "catchAll",
  "catchTag",
  "catchTags",
  "catchIf",
  "catchSome",
  "orElse",
  "orElseSucceed",
  "orElseFail",
  "provide",
  "provideService",
  "provideLayer",
  "retry",
  "timeout",
  "delay",
  "ensuring",
  "onExit",
  "onError",
  "onInterrupt",
  "withSpan",
  "annotateLogs",
  "fork",
  "scoped",
  "as",
  "asVoid",
  "zip",
  "zipLeft",
  "zipRight",
  "filterOrFail",
  "flatten",
  "flip",
]);

const SINGLE_ARG_PIPEABLE: Readonly<Record<string, ReadonlySet<string>>> = {
  Effect: new Set([
    "head",
    "flatten",
    "result",
    "option",
    "exit",
    "asSome",
    "asVoid",
    "flip",
    "catchNoSuchElement",
    "orDie",
    "eventually",
    "sandbox",
    "timed",
    "isFailure",
    "isSuccess",
    "scoped",
    "acquireRelease",
    "acquireDisposable",
    "acquireUseRelease",
    "onExitPrimitive",
    "cached",
    "interruptible",
    "uninterruptible",
    "awaitAllChildren",
    "runFork",
    "runCallback",
    "runPromise",
    "runPromiseExit",
    "runSync",
    "runSyncExit",
  ]),
  Option: new Set(["isNone", "isSome", "getOrNull", "getOrUndefined", "getOrThrow", "asVoid", "flatten", "toArray"]),
  Exit: new Set([
    "isSuccess",
    "isFailure",
    "hasFails",
    "hasDies",
    "hasInterrupts",
    "filterSuccess",
    "filterValue",
    "filterFailure",
    "filterCause",
    "findError",
    "findDefect",
    "asVoid",
    "getSuccess",
    "getCause",
    "findErrorOption",
  ]),
};

const BARE_SUBJECT_TYPES = new Set(["Identifier", "CallExpression", "MemberExpression", "ThisExpression"]);

/** The text of a value for any place: `(a + b)`, so that what stands around it doesn't split it. */
function asOperand(node: AstNode, context: RuleContext): string {
  const text = context.sourceCode.getText(node);
  return BARE_SUBJECT_TYPES.has(node.type) ? text : `(${text})`;
}

interface PipeStep {
  readonly call: AstNode;
  readonly callee: AstNode;
  readonly module: string;
  readonly name: string;
}

function getEffectCombinatorName(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  if (getIdentifierName(unwrapExpression(callee.object)) !== "Effect") return undefined;
  const method = getMemberPropertyName(callee);
  if (method === undefined || !EFFECT_COMBINATORS.has(method)) return undefined;
  return method;
}

function resolvePipeModule(localName: string, moduleBindings: ReadonlyMap<string, string>): string | undefined {
  const bound = moduleBindings.get(localName);
  if (bound !== undefined) return bound;
  if (localName === "Effect" || localName === "Option" || localName === "Exit") {
    return localName;
  }
  return undefined;
}

function getSingleArgPipeStep(
  node: AstNode | null | undefined,
  moduleBindings: ReadonlyMap<string, string>,
): PipeStep | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression" || target.optional === true) return undefined;
  const args = target.arguments ?? [];
  if (args.length !== 1 || args[0]?.type === "SpreadElement") return undefined;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const objName = getIdentifierName(unwrapExpression(callee.object));
  if (objName === undefined) return undefined;
  const mod = resolvePipeModule(objName, moduleBindings);
  if (mod === undefined) return undefined;
  const method = getMemberPropertyName(callee);
  if (method === undefined) return undefined;
  return { call: target, callee, module: mod, name: method };
}

function getExistingMethodPipe(node: AstNode): AstNode | undefined {
  if (node.type !== "CallExpression" || node.optional === true) return undefined;
  const callee = node.callee;
  if (callee?.type !== "MemberExpression" || callee.optional === true) return undefined;
  if (getMemberPropertyName(callee) !== "pipe") return undefined;
  const args = node.arguments ?? [];
  if (args.length === 0 || args.some((a) => a.type === "SpreadElement")) return undefined;
  return node;
}

function buildPipedReplacement(context: RuleContext, steps: readonly string[], subject: AstNode): string {
  const existing = getExistingMethodPipe(subject);
  if (existing !== undefined && existing.callee !== null && existing.callee !== undefined) {
    const head = context.sourceCode.getText(existing.callee);
    const earlier = (existing.arguments ?? []).map((a) => context.sourceCode.getText(a));
    return `${head}(${[...earlier, ...steps].join(", ")})`;
  }
  return `${asOperand(subject, context)}.pipe(${steps.join(", ")})`;
}

function hasCommentsOutsideSubject(context: RuleContext, outer: AstNode, subject: AstNode): boolean {
  const comments = context.sourceCode.getAllComments?.() ?? [];
  for (const c of comments) {
    if (c.range[0] >= outer.range[0] && c.range[1] <= outer.range[1]) {
      if (c.range[0] < subject.range[0] || c.range[1] > subject.range[1]) {
        return true;
      }
    }
  }
  return false;
}

function reportNestedUnaryPipe(
  context: RuleContext,
  node: AstNode,
  moduleBindings: ReadonlyMap<string, string>,
): boolean {
  const unaryOuter = getSingleArgPipeStep(node, moduleBindings);
  if (unaryOuter === undefined) return false;

  const parentIsUnary =
    node.parent?.type === "CallExpression" &&
    node.parent.arguments?.[0] === node &&
    getSingleArgPipeStep(node.parent, moduleBindings) !== undefined;
  if (parentIsUnary) return false;

  const chain: PipeStep[] = [unaryOuter];
  let next = getSingleArgPipeStep(unaryOuter.call.arguments?.[0], moduleBindings);
  while (next !== undefined) {
    chain.push(next);
    next = getSingleArgPipeStep(next.call.arguments?.[0], moduleBindings);
  }
  const innermost = chain[chain.length - 1];
  const subject = innermost?.call.arguments?.[0];
  const innermostTakesOwn =
    innermost !== undefined && SINGLE_ARG_PIPEABLE[innermost.module]?.has(innermost.name) === true;
  if (chain.length < 2 || !innermostTakesOwn || subject === undefined) return false;

  const steps = chain.toReversed().map((s) => context.sourceCode.getText(s.callee));
  const replacement = buildPipedReplacement(context, steps, subject);
  const isShort = replacement.length <= 100 && !replacement.includes("\n");
  const hasComments = hasCommentsOutsideSubject(context, node, subject);
  context.report({
    node,
    messageId: "nestedUnaryPipe",
    data: { piped: isShort ? replacement : `….pipe(${steps.join(", ")})` },
    ...(hasComments ? {} : { fix: (fixer) => fixer.replaceText(node, replacement) }),
  });
  return true;
}

/**
 * The combinator that a call holds as the value it works on. In `x.pipe(Effect.andThen(Effect.flatMap(y, f)))` one
 * argument makes a step, and `x` is that value.
 */
function nestedMethod(call: AstNode, methodOf: (node: AstNode | undefined) => string | undefined): string | undefined {
  const isStep =
    call.arguments?.length === 1 && getMemberPropertyName(unwrapExpression(call.parent?.callee)) === "pipe";
  return isStep ? undefined : methodOf(call.arguments?.[0]);
}

export const effectPipe: RuleModule = {
  meta: {
    type: "suggestion",
    fixable: "code",
    docs: {
      description:
        "Prefer `.pipe(...)` or `Effect.gen(...)` over nested Effect/Option/Exit calls, and disallow trivial `pipe()` calls.",
    },
    messages: {
      nestedCombinator:
        "Avoid nesting Effect combinator calls (Effect.{{outer}}(Effect.{{inner}}(...))); chain them with .pipe(...) or rewrite using Effect.gen(...).",
      nestedUnaryPipe:
        "Write `{{piped}}`: nested one-argument Effect/Option/Exit calls read backwards; `.pipe(...)` reads in execution order.",
      trivialPipe:
        "pipe() with fewer than two arguments is a no-op; remove the pipe() wrapper or pass transformation functions.",
      trivialMethodPipe: ".pipe() with no arguments is a no-op; remove .pipe() or pass transformation functions.",
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(EFFECT_MODULES);
    const moduleBindings = new Map<string, string>();

    const syncBindings = (): void => {
      for (const [local, imported] of tracker.named) {
        if (imported === "Effect" || imported === "Option" || imported === "Exit") {
          moduleBindings.set(local, imported);
        }
      }
    };

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
        syncBindings();
        const src = typeof node.source?.value === "string" ? node.source.value : "";
        if (src === "effect/Effect" || src === "effect/Option" || src === "effect/Exit") {
          const modName = src.slice("effect/".length);
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportNamespaceSpecifier" || spec.type === "ImportDefaultSpecifier") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) moduleBindings.set(local, modName);
            }
          }
        }
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
        syncBindings();
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const args = node.arguments ?? [];
        const hasSpread = args.some((arg) => arg.type === "SpreadElement");

        if (tracker.resolveCallName(callee, context) === "pipe") {
          if (!hasSpread && args.length <= 1) {
            const first = args[0];
            context.report({
              node,
              messageId: "trivialPipe",
              ...(first !== undefined
                ? {
                    fix: (fixer) => fixer.replaceText(node, asOperand(first, context)),
                  }
                : {}),
            });
          }
          return;
        }

        if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "pipe") {
          if (!hasSpread && args.length === 0) {
            const receiver = callee.object;
            context.report({
              node,
              messageId: "trivialMethodPipe",
              ...(receiver !== undefined && receiver !== null
                ? {
                    fix: (fixer) => fixer.replaceText(node, asOperand(receiver, context)),
                  }
                : {}),
            });
          }
          return;
        }

        if (reportNestedUnaryPipe(context, node, moduleBindings)) return;

        // Multi-argument nested Effect combinators (`Effect.map(Effect.flatMap(eff, f), g)`):
        const outerMethod = getEffectCombinatorName(node);
        if (outerMethod === undefined) return;

        const innerMethod = nestedMethod(node, getEffectCombinatorName);
        if (innerMethod === undefined) return;

        // The outermost call gets the report.
        const parent = node.parent;
        if (
          parent?.arguments?.[0] === node &&
          getEffectCombinatorName(parent) !== undefined &&
          nestedMethod(parent, getEffectCombinatorName) !== undefined
        ) {
          return;
        }

        context.report({
          node,
          messageId: "nestedCombinator",
          data: { outer: outerMethod, inner: innerMethod },
        });
      },
    };
  },
};
