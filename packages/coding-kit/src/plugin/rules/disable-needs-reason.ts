import type { AstComment, RuleModule } from "../ast.ts";

const DISABLE_DIRECTIVE = /^\s*(?:eslint|oxlint)-disable(?:-(?:next-line|line))?(?:\s+([^]*))?$/;

const SELF_RULE = /\bcoding-kit\/disable-needs-reason\b/;
const REASON_SEPARATOR = /\s--\s+/;
const ALNUM_CHAR = /[a-zA-Z0-9]/g;

const MIN_REASON_ALNUM = 6;

function inspectComment(comment: AstComment): "self" | "blanket" | "missingReason" | undefined {
  const match = DISABLE_DIRECTIVE.exec(comment.value);
  if (match === null) return undefined;

  const rest = (match[1] ?? "").trim();
  if (rest.length === 0) {
    return "blanket";
  }

  const sepMatch = REASON_SEPARATOR.exec(` ${rest}`);
  if (sepMatch === null) {
    if (SELF_RULE.test(rest)) return "self";
    return "missingReason";
  }

  // Offset in `rest` (accounting for the single leading space added above).
  const rulePart = rest.slice(0, Math.max(0, sepMatch.index - 1)).trim();
  if (rulePart.length === 0) {
    return "blanket";
  }
  if (SELF_RULE.test(rulePart)) {
    return "self";
  }

  const reason = rest.slice(sepMatch.index - 1 + sepMatch[0].length).trim();
  const alnumCount = (reason.match(ALNUM_CHAR) ?? []).length;
  if (alnumCount < MIN_REASON_ALNUM) {
    return "missingReason";
  }

  return undefined;
}

export const disableNeedsReason: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require explicit rule names and a `-- <reason>` explanation on every eslint-disable / oxlint-disable comment, and refuse self-suppression.",
      recommended: true,
    },
    schema: [],
    messages: {
      missingReason:
        "Lint disable comments require an explanation after ` -- ` (at least 6 alphanumeric characters), e.g. `// oxlint-disable-next-line <rule> -- why this exception is safe`.",
      blanketDisable:
        "Blanket lint disable comments without explicit rule names are not allowed (they also suppress suppression guards). Name the specific rule and add ` -- <reason>`.",
      selfSuppress:
        "Do not suppress `coding-kit/disable-needs-reason`. Fix the underlying issue or document the exception reason with ` -- <reason>`.",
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
          } else if (issue === "blanket") {
            context.report({ node: comment, messageId: "blanketDisable" });
          } else if (issue === "missingReason") {
            context.report({ node: comment, messageId: "missingReason" });
          }
        }
      },
    };
  },
};
