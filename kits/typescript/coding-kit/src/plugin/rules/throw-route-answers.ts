import {
  bindingOf,
  closest,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  createModuleImportTracker,
  getIdentifierName,
  getObjectProperty,
  isAstNode,
  isTransparentWrapper,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleFixer,
  type RuleModule,
} from "../ast.ts";
import { goesAnywhere, nuxtName } from "../nuxt.ts";

const DEFAULT_PACKAGES = ["@tanstack/react-router", "@tanstack/router-core"];
const DEFAULT_FUNCTIONS = ["notFound", "redirect"];
// next/navigation's answers return `never`: each throws an internal error that Next turns into the response.
const NEXT_PACKAGES = new Set(["next/navigation"]);
const NEXT_THROWING_FUNCTIONS = new Set(["redirect", "permanentRedirect", "notFound", "forbidden", "unauthorized"]);
const NEXT_RETHROW = "unstable_rethrow";
// SvelteKit's answers throw by themselves too, but for `fail`, which an action returns.
const KIT_PACKAGES = new Set(["@sveltejs/kit"]);
const KIT_THROWING_FUNCTIONS = new Set(["error", "invalid", "redirect"]);

interface ThrowRouteAnswersOptions {
  readonly packages?: readonly string[];
  readonly functions?: readonly string[];
  /** When true, also require `throw redirect(...)` instead of `return redirect(...)` or `redirect({ throw: true })`. Defaults to false (flags only discarded calls). */
  readonly requireThrow?: boolean;
}

function getEffectiveParent(node: AstNode): AstNode | null | undefined {
  let parent = node.parent;
  while (parent !== null && parent !== undefined && isTransparentWrapper(parent)) {
    parent = parent.parent;
  }
  return parent;
}

function isDiscarded(node: AstNode): boolean {
  const parent = getEffectiveParent(node);
  return (parent?.type === "AwaitExpression" ? getEffectiveParent(parent) : parent)?.type === "ExpressionStatement";
}

function isInsideTryBlock(node: AstNode): boolean {
  const around = closest(node.parent, ({ type }) => type === "TryStatement" || FUNCTION_TYPES.has(type));
  return around?.type === "TryStatement";
}

/** The `try` whose block holds `node` in the same function and has a `catch`, which receives what `node` throws. */
function getCatchingTry(node: AstNode): AstNode | undefined {
  let child = node;
  let current = node.parent;
  while (current !== null && current !== undefined) {
    if (FUNCTION_TYPES.has(current.type)) return undefined;
    if (current.type === "TryStatement" && current.block === child && isAstNode(current.handler)) return current;
    child = current;
    current = current.parent;
  }
  return undefined;
}

export const throwRouteAnswers: RuleModule = {
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description:
        "Catch route answers that nothing hands on: `notFound()` and `redirect()` from TanStack Router, `navigateTo()` in Nuxt route middleware, h3's `createError()`, and SvelteKit's `fail()`. Also catch TanStack Router, Next.js (`next/navigation`) and SvelteKit answers thrown into a `catch` that swallows them (and optionally enforce `throw` over `return` via `{ requireThrow: true }`).",
    },
    messages: {
      discarded:
        "`{{name}}()` creates a route response value that is discarded here. Throw or return it so TanStack Router actually handles the redirect/not-found.",
      mustThrow:
        "Throw `{{name}}()` instead of returning or passing `{ throw: true }` so TypeScript narrows subsequent code cleanly.",
      caught:
        "`{{name}}()` answers the request by throwing, and this `try` catches it, so the answer never reaches the router. Call it after the `try`, or rethrow first in the `catch`: `unstable_rethrow(error)` from next/navigation, or `throw error` when TanStack's or SvelteKit's `isRedirect(error)`, or TanStack's `isNotFound(error)` or SvelteKit's `isHttpError(error)`.",
      notReturned:
        "`{{name}}()` only makes the answer, and nothing returns it here, so the code goes on as if nothing happened. Write `return {{name}}(...)`.",
      notThrown:
        "`createError()` only makes the error, and nothing throws it here, so the code goes on. Write `throw createError(...)`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          packages: { type: "array", items: { type: "string" } },
          functions: { type: "array", items: { type: "string" } },
          requireThrow: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as ThrowRouteAnswersOptions;
    const packages = new Set(options.packages ?? DEFAULT_PACKAGES);
    const functions = new Set(options.functions ?? DEFAULT_FUNCTIONS);
    const requireThrow = options.requireThrow === true;
    const tracker = createModuleImportTracker(packages);
    const nextTracker = createModuleImportTracker(NEXT_PACKAGES);
    const kitTracker = createModuleImportTracker(KIT_PACKAGES);

    /** True when the `catch` hands the error back: `throw error` or next/navigation's `unstable_rethrow(error)`. */
    const rethrows = (handler: AstNode): boolean => {
      const param = getIdentifierName(handler.param);
      if (param === undefined) return false;
      let found = false;
      walkAst(isAstNode(handler.body) ? handler.body : undefined, (inner) => {
        // A function in the `catch` runs later, if ever.
        if (found || FUNCTION_TYPES.has(inner.type)) return false;
        if (inner.type === "ThrowStatement") {
          found = getIdentifierName(unwrapExpression(inner.argument)) === param;
        } else if (
          inner.type === "CallExpression" &&
          nextTracker.resolveCallName(inner.callee, context) === NEXT_RETHROW
        ) {
          found = getIdentifierName(unwrapExpression(inner.arguments?.[0])) === param;
        }
        return !found;
      });
      return found;
    };

    const reportIfCaught = (node: AstNode, name: string): void => {
      const handler = getCatchingTry(node)?.handler;
      if (isAstNode(handler) && !rethrows(handler)) {
        context.report({ node, messageId: "caught", data: { name } });
      }
    };

    const givesToNuxt = (call: AstNode | null | undefined): boolean =>
      call?.type === "CallExpression" && nuxtName(call.callee, context) === "defineNuxtRouteMiddleware";

    /** Whether a function is route middleware: written in the call, or given to it by its name. */
    const isRouteMiddleware = (fn: AstNode | undefined): boolean => {
      const name = bindingOf(fn);
      const uses = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
      return givesToNuxt(fn?.parent) || uses.some(({ identifier }) => givesToNuxt(identifier.parent));
    };

    /** `navigateTo("/login")` in route middleware, which Nuxt follows only when the middleware returns it. */
    const isLostInMiddleware = (node: AstNode, name: string): boolean => {
      if (!isRouteMiddleware(enclosingFunction(node))) return false;
      // To another site, Nuxt answers at once. With an error, `abortNavigation` throws it.
      return name === "navigateTo" ? !goesAnywhere(node.arguments?.[1], context) : node.arguments?.length === 0;
    };

    /** Reports what Nuxt and SvelteKit make and nothing hands on. */
    const reportIfLost = (node: AstNode, kitName: string | undefined): void => {
      if (!isDiscarded(node)) return;
      const name = kitName ?? nuxtName(node.callee, context);
      if (name === "createError") context.report({ node, messageId: "notThrown" });
      const isLost =
        kitName === "fail" || ((name === "navigateTo" || name === "abortNavigation") && isLostInMiddleware(node, name));
      if (isLost && name !== undefined) context.report({ node, messageId: "notReturned", data: { name } });
    };

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
        nextTracker.onImportDeclaration(node);
        kitTracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        kitTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
        nextTracker.onVariableDeclarator(node);
        kitTracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const nextName = nextTracker.resolveCallName(node.callee, context);
        if (nextName !== undefined) {
          // Next's answers throw by themselves, so a bare call is right and only a catch can lose them.
          if (NEXT_THROWING_FUNCTIONS.has(nextName)) reportIfCaught(node, nextName);
          return;
        }

        const name = tracker.resolveCallName(node.callee, context);
        if (name === undefined) {
          const kitName = kitTracker.resolveCallName(node.callee, context);
          if (kitName !== undefined && KIT_THROWING_FUNCTIONS.has(kitName)) reportIfCaught(node, kitName);
          else reportIfLost(node, kitName);
          return;
        }
        if (!functions.has(name)) return;

        const parent = getEffectiveParent(node);
        if (parent?.type === "ThrowStatement") {
          reportIfCaught(node, name);
          return;
        }

        const throwOption = getObjectProperty(resolveConstExpr(node.arguments?.[0], context), "throw")?.value;
        // `{ throw: false }` is what leaving it out says.
        const hasThrowOption = isAstNode(throwOption) && resolveStaticBoolean(throwOption, context) !== false;
        if (hasThrowOption) reportIfCaught(node, name);

        // Always report genuinely discarded bare `redirect(...)` / `notFound()` statements without `{ throw: true }`.
        if (!hasThrowOption && parent?.type === "ExpressionStatement") {
          const stmtText = context.sourceCode.getText(parent);
          context.report({
            node,
            messageId: "discarded",
            data: { name },
            // Inside a `try`, the fix would throw it into the `catch`.
            ...(isInsideTryBlock(parent)
              ? {}
              : { fix: (fixer: RuleFixer) => fixer.replaceText(parent, `throw ${stmtText}`) }),
          });
          return;
        }

        if (!requireThrow) return;

        if (!hasThrowOption && parent?.type === "ReturnStatement") {
          // Never autofix `return` -> `throw` inside a `try` block, where throwing changes control flow into `catch`.
          if (isInsideTryBlock(parent)) {
            context.report({ node, messageId: "mustThrow", data: { name } });
            return;
          }
          const returnText = context.sourceCode.getText(parent);
          const fixed = returnText.replace(/^return\b/, "throw");
          context.report({
            node,
            messageId: "mustThrow",
            data: { name },
            fix: (fixer) => fixer.replaceText(parent, fixed),
          });
          return;
        }

        context.report({ node, messageId: "mustThrow", data: { name } });
      },
    };
  },
};
