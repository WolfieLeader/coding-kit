import {
  getIdentifierName,
  getMemberPropertyName,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

// A date and time with no offset: Date parses it in the host machine's local time zone.
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
// Unambiguous across machines: date-only (UTC) or ISO date-time with Z or explicit offset.
const FIXED_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

export const noLocalDateString: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow timezone-less date-time strings and non-ISO strings passed to `new Date()` or `Date.parse()`.",
    },
    messages: {
      local:
        "Date parses '{{text}}' in the machine's local time zone; add a 'Z' suffix or an explicit offset such as '+02:00'.",
      parsed:
        "Date parses '{{text}}' inconsistently across machines; pass an ISO date (YYYY-MM-DD) or an ISO timestamp with 'Z' or an explicit offset.",
    },
    schema: [],
  },
  create(context) {
    const checkDateInput = (node: AstNode): void => {
      const args = node.arguments ?? [];
      if (args.length !== 1) return;
      const arg = args[0];
      if (arg === undefined) return;
      const text = resolveStaticString(arg, context);
      if (text === undefined) return;
      if (LOCAL_DATE_TIME.test(text)) {
        context.report({ node: arg, messageId: "local", data: { text } });
        return;
      }
      if (!FIXED_DATE.test(text)) {
        context.report({ node: arg, messageId: "parsed", data: { text } });
      }
    };

    return {
      NewExpression(node) {
        if (getIdentifierName(unwrapExpression(node.callee)) === "Date") {
          checkDateInput(node);
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (
          callee?.type === "MemberExpression" &&
          getIdentifierName(unwrapExpression(callee.object)) === "Date" &&
          getMemberPropertyName(callee) === "parse"
        ) {
          checkDateInput(node);
        }
      },
    };
  },
};
