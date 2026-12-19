import { getIdentifierName, getMemberPropertyName, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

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

export const effectPipe: RuleModule = {
  meta: {
    type: "suggestion",
    fixable: "code",
    docs: {
      description:
        "Prefer .pipe(...) or Effect.gen(...) over nested Effect combinator calls, and disallow trivial pipe() calls.",
    },
    messages: {
      nestedCombinator:
        "Avoid nesting Effect combinator calls (Effect.{{outer}}(Effect.{{inner}}(...))); chain them with .pipe(...) or rewrite using Effect.gen(...).",
      trivialPipe:
        "pipe() with fewer than two arguments is a no-op; remove the pipe() wrapper or pass transformation functions.",
      trivialMethodPipe: ".pipe() with no arguments is a no-op; remove .pipe() or pass transformation functions.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const args = node.arguments ?? [];
        const hasSpread = args.some((arg) => arg.type === "SpreadElement");

        if (getIdentifierName(callee) === "pipe") {
          if (!hasSpread && args.length <= 1) {
            const first = args[0];
            context.report({
              node,
              messageId: "trivialPipe",
              ...(first !== undefined
                ? {
                    fix: (fixer) => fixer.replaceText(node, context.sourceCode.getText(first)),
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
                    fix: (fixer) => fixer.replaceText(node, context.sourceCode.getText(receiver)),
                  }
                : {}),
            });
          }
          return;
        }

        const outerMethod = getEffectCombinatorName(node);
        if (outerMethod === undefined) return;

        const innerMethod = getEffectCombinatorName(args[0]);
        if (innerMethod === undefined) return;

        const parent = node.parent;
        if (
          parent?.type === "CallExpression" &&
          parent.arguments?.[0] === node &&
          getEffectCombinatorName(parent) !== undefined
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
