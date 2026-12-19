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
}

function getEffectiveParent(node: AstNode): AstNode | null | undefined {
  let parent = node.parent;
  while (parent !== null && parent !== undefined && isTransparentWrapper(parent)) {
    parent = parent.parent;
  }
  return parent;
}

export const throwRouteAnswers: RuleModule = {
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description:
        "Require `notFound()` and `redirect()` from TanStack Router to be thrown where they are created so TypeScript control-flow narrowing holds.",
    },
    messages: {
      mustThrow:
        "Throw `{{name}}()` instead of returning or discarding it so TypeScript narrows subsequent code and TanStack Router short-circuits cleanly.",
    },
    schema: [
      {
        type: "object",
        properties: {
          packages: { type: "array", items: { type: "string" } },
          functions: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as ThrowRouteAnswersOptions;
    const packages = new Set(options.packages ?? DEFAULT_PACKAGES);
    const functions = new Set(options.functions ?? DEFAULT_FUNCTIONS);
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
        const hasThrowOption = firstArg !== undefined && getObjectProperty(firstArg, "throw") !== undefined;

        if (!hasThrowOption && parent?.type === "ReturnStatement") {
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

        if (!hasThrowOption && parent?.type === "ExpressionStatement") {
          const stmtText = context.sourceCode.getText(parent);
          context.report({
            node,
            messageId: "mustThrow",
            data: { name },
            fix: (fixer) => fixer.replaceText(parent, `throw ${stmtText}`),
          });
          return;
        }

        context.report({ node, messageId: "mustThrow", data: { name } });
      },
    };
  },
};
