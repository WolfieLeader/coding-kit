import type { AstComment, RuleModule } from "../ast.ts";
import { textLength } from "../reason-text.ts";

const DISABLE_DIRECTIVE = /^[\s*]*(?:eslint|oxlint)-disable(?:-(?:next-line|line))?(?:\s([^]*))?$/;
const NEXT_LINE_DISABLE = /^[\s*]*(?:eslint|oxlint)-disable-next-line(?=\s|$)/;
const REST_OF_FILE_DISABLE = /^[\s*]*(?:eslint|oxlint)-disable(?=\s|$)/;
const ENABLE_DIRECTIVE = /^[\s*]*(?:eslint|oxlint)-enable(?=\s|$)((?:(?!--)[^])*)/;
// Oxlint ends the rule list at the first `--`, spaced or not (`rule-- reason` still names `rule`), or at a spaced `-`:
// https://github.com/oxc-project/oxc/blob/oxlint_v1.99.0/crates/oxc_linter/src/disable_directives.rs#L939-L983
const RULE_LIST_END = /--|(?<!\S)-(?=\s)/;
const REASON_SEPARATOR = /\s--\s+/;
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
  /^[\s*]*(?:oxlint|eslint)-disable(?:-next-line|-line)?(?=\s|$)/,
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
];

interface DisableNeedsReasonOptions {
  readonly lockedRules?: readonly string[];
  readonly disallowNonDirectiveComments?: boolean;
}

function normalizeDirectiveWhitespace(value: string): string {
  // Oxlint uses Rust's `char::is_whitespace`, which treats U+0085 (NEL) as whitespace while JS `\s` does not.
  return value.replaceAll("\u0085", " ");
}

function parseDisabledRuleNames(rulePart: string): string[] {
  return rulePart.split(/[\s,]+/).filter((name) => name.length > 0);
}

function isAllowedDirectiveComment(comment: AstComment): boolean {
  if (comment.type === "Shebang") return true;
  const value = normalizeDirectiveWhitespace(comment.value);
  return ALLOWED_TOOL_DIRECTIVES.some((pattern) => pattern.test(value));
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
    const named = ENABLE_DIRECTIVE.exec(normalizeDirectiveWhitespace(value))?.[1];
    return named === undefined ? [] : named.trim() === "" ? rules : parseDisabledRuleNames(named);
  });
  return rules.every((rule) => enabled.includes(rule));
}

function inspectDisableComment(
  comment: AstComment,
  index: number,
  comments: readonly AstComment[],
  locked: ReadonlySet<string>,
):
  | { readonly kind: "self" | "locked" | "blanket" | "restOfFile" | "missingReason"; readonly rule?: string }
  | undefined {
  const value = normalizeDirectiveWhitespace(comment.value);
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
        for (const [index, comment] of comments.entries()) {
          const issue = inspectDisableComment(comment, index, comments, locked);
          if (issue !== undefined) {
            if (issue.kind === "self" || issue.kind === "blanket") {
              // Oxlint drops reports on the directive's own comment and on the Program, but no
              // disable directive reaches the end of the file, so report there and name the line.
              // A blanket `-next-line` never covers its own comment, so that report stays on it.
              const end = context.sourceCode.getLocFromIndex(context.sourceCode.text.length);
              const onComment =
                issue.kind === "blanket" && NEXT_LINE_DISABLE.test(normalizeDirectiveWhitespace(comment.value));
              context.report({
                ...(onComment ? { node: comment } : { loc: { start: end, end } }),
                messageId: issue.kind === "self" ? "selfSuppress" : "blanketDisable",
                data: { line: String(comment.loc?.start.line ?? 1) },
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
