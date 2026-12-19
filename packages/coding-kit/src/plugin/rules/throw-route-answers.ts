import {
  createModuleImportTracker,
  getObjectProperty,
  isTransparentWrapper,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DEFAULT_PACKAGES = ["@tanstack/react-router", "@tanstack/router-core"];
const DEFAULT_FUNCTIONS = ["notFound", "redirect"];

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

export const throwRouteAnswers: RuleModule = {
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description:
        "Catch discarded `notFound()` / `redirect()` calls from TanStack Router (and optionally enforce `throw` over `return` via `{ requireThrow: true }`).",
    },
    messages: {
      discarded:
        "`{{name}}()` creates a route response value that is discarded here. Throw or return it so TanStack Router actually handles the redirect/not-found.",
      mustThrow:
        "Throw `{{name}}()` instead of returning or passing `{ throw: true }` so TypeScript narrows subsequent code cleanly.",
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

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const name = tracker.resolveCallName(node.callee, context);
        if (name === undefined || !functions.has(name)) return;

        const parent = getEffectiveParent(node);
        if (parent?.type === "ThrowStatement") return;

        const firstArg = node.arguments?.[0];
        const throwProp = firstArg !== undefined ? getObjectProperty(firstArg, "throw") : undefined;
        const hasThrowOption = throwProp !== undefined;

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
