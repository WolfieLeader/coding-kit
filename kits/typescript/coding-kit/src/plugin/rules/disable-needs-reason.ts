import type { AstComment, AstSourceLocation, RuleModule, RuleSourceCode } from "../ast.ts";
import { textLength } from "../reason-text.ts";

// Oxlint reads a directive with Rust's `char::is_whitespace`, which is `\p{White_Space}`. `\s` differs from it in U+FEFF
// and U+0085, and a difference lets a comment name a rule that this file doesn't see.
const DISABLE_DIRECTIVE =
  /^[\p{White_Space}*]*(?:eslint|oxlint)-disable(?:-(?:next-line|line))?(?:\p{White_Space}([^]*))?$/u;
const THIS_LINE_DISABLE = /^[\p{White_Space}*]*(?:eslint|oxlint)-disable-line(?=\p{White_Space}|$)/u;
const REST_OF_FILE_DISABLE = /^[\p{White_Space}*]*(?:eslint|oxlint)-disable(?=\p{White_Space}|$)/u;
const ENABLE_DIRECTIVE = /^[\p{White_Space}*]*(?:eslint|oxlint)-enable(?=\p{White_Space}|$)((?:(?!--)[^])*)/u;
// Oxlint ends the rule list at the first `--`, spaced or not (`rule-- reason` still names `rule`), or at a spaced `-`:
// https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/disable_directives.rs#L957-L1000
const RULE_LIST_END = /--|(?<!\P{White_Space})-(?=\p{White_Space})/u;
/** The long name of a plugin: `eslint-plugin-react/no-danger` is `react/no-danger`. */
const PLUGIN_PREFIX = /^(?:eslint|oxlint)-plugin-/;
const REASON_SEPARATOR = /\p{White_Space}--\p{White_Space}+/u;
const MIN_REASON_ALNUM = 6;
const PLACEHOLDER_REASON_RE =
  /^(?:todo|fixme|fix\s+later|wip|temp|temporary|ignore|ignored|none|n\/a|na|tbd|later|placeholder|ok|because|reason|needed|required|legacy|hack|xxx|test|testing)$/i;

function isPlaceholderReason(reason: string): boolean {
  const cleaned = reason.replace(/^[:\-\s]+|(?<![:\-\s.!?])[:\-\s.!?]+$/g, "").trim();
  if (PLACEHOLDER_REASON_RE.test(cleaned)) return true;
  if (/^(?:todo|fixme)\s*(?:[:-]\s*)?(?:fix\s+later|later|cleanup|remove)?$/i.test(cleaned)) return true;
  const alnum = cleaned.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (textLength(alnum) < MIN_REASON_ALNUM || !/\p{L}/u.test(alnum)) return true;
  // Reject repeated filler like `aaaaaa` or `111111` (fewer than 3 distinct characters).
  return new Set(alnum).size < 3;
}

const ALLOWED_TOOL_DIRECTIVES: readonly RegExp[] = [
  /^[\p{White_Space}*]*(?:oxlint|eslint)-disable(?:-next-line|-line)?(?=\p{White_Space}|$)/u,
  /^[\s*]*@ts-expect-error\s+\S/,
  /^[\s*]*@vitest-environment\s+\S/,
  /^\*[\s*]*@public\b/,
  /^\/\s*<reference\s/,
];

export const DEFAULT_LOCKED_RULES: readonly string[] = [
  "coding-kit/disable-needs-reason",
  "coding-kit/no-tls-verify-off",
  "coding-kit/no-shell-exec",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/no-invisible-characters",
  "coding-kit/drizzle-write-needs-where",
  "coding-kit/drizzle-no-outer-db-in-tx",
  "coding-kit/drizzle-sql-traps",
  "coding-kit/require-select-columns",
  "coding-kit/bounded-decompress",
  "coding-kit/safe-redirect",
  "coding-kit/no-weak-crypto",
  "coding-kit/require-secure-cookie-flags",
  "coding-kit/no-confusable-identifiers",
  "coding-kit/no-sensitive-output",
  "coding-kit/no-append-only-writes",
  "coding-kit/no-redacted-value",
  "coding-kit/no-json-parse-cast",
  "coding-kit/no-dynamic-regexp",
  "coding-kit/no-code-from-input",
  "coding-kit/no-raw-html-answer",
  "coding-kit/no-proto-merge",
  "coding-kit/no-dropped-check",
  "coding-kit/no-host-header-link",
  "coding-kit/no-plain-http",
  "coding-kit/no-public-cache-with-cookie",
  "coding-kit/no-public-env-secret",
  "coding-kit/no-token-in-web-storage",
  "coding-kit/require-origin-check",
  "coding-kit/require-token-checks",
];

interface DisableNeedsReasonOptions {
  readonly lockedRules?: readonly string[];
  readonly disallowNonDirectiveComments?: boolean;
}

function parseDisabledRuleNames(rulePart: string): string[] {
  return rulePart
    .split(/[\p{White_Space},]+/u)
    .filter((name) => name.length > 0)
    .map((name) => name.replace(PLUGIN_PREFIX, ""));
}

function isAllowedDirectiveComment(comment: AstComment): boolean {
  if (comment.type === "Shebang") return true;
  return ALLOWED_TOOL_DIRECTIVES.some((pattern) => pattern.test(comment.value));
}

/** `// Stripe types this as any.` right above the disable comment says why as well as text after ` -- ` does. */
function explainsNextLine(above: AstComment | undefined, comment: AstComment): boolean {
  return (
    above !== undefined &&
    above.loc?.end.line === (comment.loc?.start.line ?? 0) - 1 &&
    !isAllowedDirectiveComment(above) &&
    !isPlaceholderReason(above.value)
  );
}

/** `eslint-enable` further down, for every one of these rules or for all. */
function isEnabledAgain(rules: readonly string[], below: readonly AstComment[]): boolean {
  const enabled = below.flatMap(({ value }) => {
    const named = ENABLE_DIRECTIVE.exec(value)?.[1];
    return named === undefined ? [] : named.trim() === "" ? rules : parseDisabledRuleNames(named);
  });
  return rules.every((rule) => enabled.includes(rule));
}

/**
 * The text between the comment's delimiters. Oxlint's disables end before their own text or start after it, so no
 * comment hides a report there that is about itself:
 * https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/disable_directives.rs#L657-L804
 */
function textLocation(comment: AstComment, sourceCode: RuleSourceCode): AstSourceLocation {
  const end = comment.range[1] - (comment.type === "Block" ? 2 : 0);
  return { start: sourceCode.getLocFromIndex(end - comment.value.length), end: sourceCode.getLocFromIndex(end) };
}

function inspectDisableComment(
  comment: AstComment,
  index: number,
  comments: readonly AstComment[],
  locked: ReadonlySet<string>,
):
  | { readonly kind: "self" | "locked" | "blanket" | "restOfFile" | "missingReason"; readonly rule?: string }
  | undefined {
  const { value } = comment;
  const match = DISABLE_DIRECTIVE.exec(value);
  if (match === null) return undefined;

  const list = match[1] ?? "";
  const rules = parseDisabledRuleNames(list.split(RULE_LIST_END, 1)[0] ?? "");
  if (rules.length === 0) {
    return { kind: "blanket" };
  }
  if (rules.includes("coding-kit/disable-needs-reason")) {
    return { kind: "self" };
  }
  const lockedHit = rules.find((name) => locked.has(name));
  if (lockedHit !== undefined) {
    return { kind: "locked", rule: lockedHit };
  }

  if (REST_OF_FILE_DISABLE.test(value) && !isEnabledAgain(rules, comments.slice(index + 1))) {
    return { kind: "restOfFile" };
  }

  const rest = list.trim();
  const sepMatch = REASON_SEPARATOR.exec(` ${rest}`);
  if (sepMatch === null) {
    return explainsNextLine(comments[index - 1], comment) ? undefined : { kind: "missingReason" };
  }

  const reason = rest.slice(sepMatch.index - 1 + sepMatch[0].length).trim();
  return isPlaceholderReason(reason) ? { kind: "missingReason" } : undefined;
}

export const disableNeedsReason: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require explicit single-line rule names and `-- <reason>` on lint disables, refuse suppressing locked security rules, and optionally enforce directive-only comments.",
      recommended: true,
    },
    schema: [
      {
        type: "object",
        properties: {
          lockedRules: {
            type: "array",
            items: { type: "string" },
          },
          disallowNonDirectiveComments: {
            type: "boolean",
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      missingReason:
        "Lint disable comments require an explanation after ` -- ` (at least 6 letters or digits, and not digits alone), e.g. `// oxlint-disable-next-line <rule> -- why this exception is safe`, or a comment on the line above.",
      blanketDisable:
        "Blanket lint disable comments without explicit rule names are not allowed (line {{line}}; they also suppress suppression guards). Name the specific rule and add ` -- <reason>`.",
      restOfFileDisable:
        "File-wide `disable` comments silence code nobody has written yet. Scope the exception to one line with `oxlint-disable-next-line <rule> -- <reason>` or `oxlint-disable-line`.",
      selfSuppress:
        "Do not suppress `coding-kit/disable-needs-reason` (line {{line}}). Fix the underlying issue or document the exception reason with ` -- <reason>`.",
      lockedRule:
        "`{{rule}}` guards a security or data-integrity invariant and cannot be silenced with an inline disable comment. Fix the underlying code instead.",
      nonDirectiveComment:
        "Only tool directives belong in TypeScript comments when `disallowNonDirectiveComments` is enabled; move rationale into code names, test titles, or docs.",
    },
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as DisableNeedsReasonOptions;
    const locked = new Set<string>(options.lockedRules ?? DEFAULT_LOCKED_RULES);
    const disallowNonDirective = options.disallowNonDirectiveComments === true;

    return {
      Program() {
        const comments = context.sourceCode.getAllComments();
        /** The line of the last comment that hides this rule's reports on everything after it. */
        let hiddenAfter: number | undefined;
        for (const [index, comment] of comments.entries()) {
          const issue = inspectDisableComment(comment, index, comments, locked);
          if (issue !== undefined) {
            if (issue.kind === "self" || issue.kind === "blanket") {
              const line = comment.loc?.start.line ?? 1;
              if (!THIS_LINE_DISABLE.test(comment.value)) {
                hiddenAfter = line;
              } else if (hiddenAfter === line) {
                // This comment hides the report on the one before it, and that one hides the report here. No disable
                // reaches an error of the plugin.
                throw new Error(
                  `Lint disable comments on line ${line} that hide each other's report are not allowed. Remove them, or name the specific rule in one comment.`,
                );
              }
              context.report({
                loc: textLocation(comment, context.sourceCode),
                messageId: issue.kind === "self" ? "selfSuppress" : "blanketDisable",
                data: { line: String(line) },
              });
            } else if (issue.kind === "locked") {
              context.report({ node: comment, messageId: "lockedRule", data: { rule: issue.rule ?? "" } });
            } else if (issue.kind === "restOfFile") {
              context.report({ node: comment, messageId: "restOfFileDisable" });
            } else {
              context.report({ node: comment, messageId: "missingReason" });
            }
            continue;
          }

          if (disallowNonDirective && !isAllowedDirectiveComment(comment)) {
            context.report({ node: comment, messageId: "nonDirectiveComment" });
          }
        }
      },
    };
  },
};
