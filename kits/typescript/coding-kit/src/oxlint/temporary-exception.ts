import { expiryProblem, MAX_EXCEPTION_WINDOW_DAYS, takeIssue } from "../plugin/expiry.ts";
import { MIN_OVERRIDE_REASON_LENGTH, normalizeMeaningfulReason } from "./reason.ts";
import type { TemporaryException } from "./types.ts";

/** What a printed config, or somebody who writes JavaScript, may give for the end of an exception. */
type Untrusted = { readonly [Key in keyof TemporaryException]?: unknown };

/** Where an exception applies, as a message names it. */
export function exceptionPlace(files: readonly string[], rules: readonly string[]): string {
  return `for ${files.join(", ")} (${rules.join(", ")})`;
}

/**
 * What is wrong with the end of an exception as somebody wrote it, or nothing. One without `expires` is permanent, and
 * may still name its issue and what ends it. A date that has passed was right once: see `expiredProblem()`.
 */
export function exceptionEndProblem({ expires, issue, deleteWhen }: Untrusted): string | undefined {
  const isTemporary = expires !== undefined;
  const problem = isTemporary ? expiryProblem(typeof expires === "string" ? expires : "") : undefined;
  if (problem === "invalid") {
    return `\`expires\` must be a real calendar date, written as YYYY-MM-DD (got ${JSON.stringify(expires)}).`;
  }
  if ((isTemporary || issue !== undefined) && (typeof issue !== "string" || takeIssue(issue)?.rest !== "")) {
    return `\`issue\` must name the one issue that tracks the exception, as #123, owner/repo#123 or an https:// link to it (got ${JSON.stringify(issue)}). \`expires\` needs it.`;
  }
  if ((isTemporary || deleteWhen !== undefined) && normalizeMeaningfulReason(deleteWhen) === undefined) {
    return `\`deleteWhen\` must say what has to happen before the exception goes, in at least ${String(MIN_OVERRIDE_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(deleteWhen)}). \`expires\` needs it.`;
  }
  if (problem === "tooFar") {
    return `\`expires: ${String(expires)}\` is more than ${String(MAX_EXCEPTION_WINDOW_DAYS)} days ahead. Choose a nearer date and renew it if the work slips, or leave \`expires\` out if the exception is permanent.`;
  }
  return undefined;
}

/** What to do about an exception that is past its date, or nothing. */
export function expiredProblem({ expires, issue, deleteWhen }: Untrusted): string | undefined {
  if (typeof expires !== "string" || expiryProblem(expires) !== "expired") return undefined;
  return `it expired on ${expires}. Issue: ${String(issue)}. Delete when: ${String(deleteWhen)}. Delete the exception and fix what it hid, or renew \`expires\` for at most ${String(MAX_EXCEPTION_WINDOW_DAYS)} days.`;
}

/** The end of an exception as its record keeps it. Throws, naming the exception as `what`, when it is written wrong. */
export function checkedExceptionEnd(
  { expires, issue, deleteWhen }: Partial<TemporaryException>,
  what: string,
): Partial<TemporaryException> {
  const problem = exceptionEndProblem({ expires, issue, deleteWhen });
  if (problem !== undefined) throw new Error(`coding-kit ${what}: ${problem}`);
  return {
    ...(expires !== undefined ? { expires } : {}),
    ...(issue !== undefined ? { issue } : {}),
    ...(deleteWhen !== undefined ? { deleteWhen: deleteWhen.trim() } : {}),
  };
}
