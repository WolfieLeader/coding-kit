import {
  createModuleImportTracker,
  getIdentifierName,
  getObjectProperty,
  isAstNode,
  isTransparentWrapper,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DEFAULT_PACKAGES = ["@tanstack/react-router", "@tanstack/router-core"];
const DEFAULT_FUNCTIONS = ["notFound", "redirect"];
// next/navigation's answers return `never`: each throws an internal error that Next turns into the response.
const NEXT_PACKAGES = new Set(["next/navigation"]);
const NEXT_THROWING_FUNCTIONS = new Set(["redirect", "permanentRedirect", "notFound", "forbidden", "unauthorized"]);
const NEXT_RETHROW = "unstable_rethrow";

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

function isInsideTryBlock(node: AstNode): boolean {
  let current = node.parent;
  while (current !== null && current !== undefined) {
    if (
      current.type === "FunctionDeclaration" ||
      current.type === "FunctionExpression" ||
      current.type === "ArrowFunctionExpression"
    ) {
      return false;
    }
    if (current.type === "TryStatement") {
      return true;
    }
    current = current.parent;
  }
  return false;
}

/** The `try` whose block holds `node` in the same function and has a `catch`, which receives what `node` throws. */
function getCatchingTry(node: AstNode): AstNode | undefined {
  let child = node;
  let current = node.parent;
  while (current !== null && current !== undefined) {
    if (
      current.type === "FunctionDeclaration" ||
      current.type === "FunctionExpression" ||
      current.type === "ArrowFunctionExpression"
    ) {
      return undefined;
    }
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
        "Catch discarded `notFound()` / `redirect()` calls from TanStack Router, and TanStack Router or Next.js (`next/navigation`) route answers thrown into a `catch` that swallows them (and optionally enforce `throw` over `return` via `{ requireThrow: true }`).",
    },
    messages: {
      discarded:
        "`{{name}}()` creates a route response value that is discarded here. Throw or return it so TanStack Router actually handles the redirect/not-found.",
      mustThrow:
        "Throw `{{name}}()` instead of returning or passing `{ throw: true }` so TypeScript narrows subsequent code cleanly.",
      caught:
        "`{{name}}()` answers the request by throwing, and this `try` catches it, so the answer never reaches the router. Call it after the `try`, or rethrow first in the `catch`: `unstable_rethrow(error)` from next/navigation, or `throw error` when TanStack's `isRedirect(error)` or `isNotFound(error)`.",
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

    /** True when the `catch` hands the error back: `throw error` or next/navigation's `unstable_rethrow(error)`. */
    const rethrows = (handler: AstNode): boolean => {
      const param = getIdentifierName(handler.param);
      if (param === undefined) return false;
      let found = false;
      walkAst(isAstNode(handler.body) ? handler.body : undefined, (inner) => {
        if (found) return false;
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

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
        nextTracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
        nextTracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const nextName = nextTracker.resolveCallName(node.callee, context);
        if (nextName !== undefined) {
          // Next's answers throw by themselves, so a bare call is right and only a catch can lose them.
          if (NEXT_THROWING_FUNCTIONS.has(nextName)) reportIfCaught(node, nextName);
          return;
        }

        const name = tracker.resolveCallName(node.callee, context);
        if (name === undefined || !functions.has(name)) return;

        const parent = getEffectiveParent(node);
        if (parent?.type === "ThrowStatement") {
          reportIfCaught(node, name);
          return;
        }

        const firstArg = node.arguments?.[0];
        const throwProp = firstArg !== undefined ? getObjectProperty(firstArg, "throw") : undefined;
        const hasThrowOption = throwProp !== undefined;
        if (hasThrowOption) reportIfCaught(node, name);

        // Always report genuinely discarded bare `redirect(...)` / `notFound()` statements without `{ throw: true }`.
        if (!hasThrowOption && parent?.type === "ExpressionStatement") {
          const stmtText = context.sourceCode.getText(parent);
          context.report({
            node,
            messageId: "discarded",
            data: { name },
            fix: (fixer) => fixer.replaceText(parent, `throw ${stmtText}`),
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
