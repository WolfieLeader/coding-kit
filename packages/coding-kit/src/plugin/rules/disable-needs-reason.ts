import type { AstComment, RuleModule } from "../ast.ts";

const DISABLE_DIRECTIVE = /^\s*(?:eslint|oxlint)-disable(?:-(?:next-line|line))?(?:\s+([^]*))?$/;

const SELF_RULE = /\bcoding-kit\/disable-needs-reason\b/;

const MIN_REASON_LENGTH = 6;

function inspectComment(comment: AstComment): "self" | "missingReason" | undefined {
  const match = DISABLE_DIRECTIVE.exec(comment.value);
  if (match === null) return undefined;

  const rest = match[1] ?? "";
  const separator = rest.indexOf("--");
  const rulePart = separator === -1 ? rest : rest.slice(0, separator);
  if (SELF_RULE.test(rulePart)) {
    return "self";
  }

  if (separator === -1) {
    return "missingReason";
  }

  const reason = rest.slice(separator + 2).trim();
  if (reason.length < MIN_REASON_LENGTH) {
    return "missingReason";
  }

  return undefined;
}

export const disableNeedsReason: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an explicit `-- <reason>` on every eslint-disable / oxlint-disable comment and refuse self-suppression.",
      recommended: true,
    },
    schema: [],
    messages: {
      missingReason:
        "Lint disable comments require an explanation after `--` (at least 6 characters), e.g. `// oxlint-disable-next-line <rule> -- why this exception is safe`.",
      selfSuppress:
        "Do not suppress `coding-kit/disable-needs-reason`. Fix the underlying issue or document the exception reason with `-- <reason>`.",
    },
  },
  create(context) {
    return {
      Program() {
        const comments = context.sourceCode.getAllComments?.() ?? [];
        for (const comment of comments) {
          const issue = inspectComment(comment);
          if (issue === "self") {
            context.report({ node: comment, messageId: "selfSuppress" });
          } else if (issue === "missingReason") {
            context.report({ node: comment, messageId: "missingReason" });
          }
        }
      },
    };
  },
};
