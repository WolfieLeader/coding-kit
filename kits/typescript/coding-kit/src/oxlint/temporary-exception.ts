import { type ExpiryLimits, expiryProblem, MAX_EXCEPTION_WINDOW_DAYS, takeIssue } from "../plugin/expiry.ts";
import { MIN_OVERRIDE_REASON_LENGTH, normalizeMeaningfulReason } from "./reason.ts";
import type { TemporaryException } from "./types.ts";

/** What a printed config may hold under the keys of a `TemporaryException`. */
type Untrusted = { readonly [Key in keyof TemporaryException]?: unknown };

/** Where an exception applies, as a message names it. */
export function exceptionPlace(files: readonly string[], rules: readonly string[]): string {
  return `for ${files.join(", ")} (${rules.join(", ")})`;
}

/**
 * What is wrong with the end of an exception, or nothing. One without `expires` is permanent, and may still name its
 * issue and what ends it.
 */
export function temporaryExceptionProblem(
  { expires, issue, deleteWhen }: Untrusted,
  limits: ExpiryLimits = {},
): string | undefined {
  const isTemporary = expires !== undefined;
  const given = typeof expires === "string" ? expires : "";
  const problem = isTemporary ? expiryProblem(given, limits) : undefined;
  if (problem === "invalid") {
    return `\`expires\` must be a real calendar date, written as YYYY-MM-DD (got ${JSON.stringify(expires)}).`;
  }
  if ((isTemporary || issue !== undefined) && (typeof issue !== "string" || takeIssue(issue)?.rest !== "")) {
    return `\`issue\` must name the one issue that tracks the exception, as #123, owner/repo#123 or an https:// link to it (got ${JSON.stringify(issue)}). \`expires\` needs it.`;
  }
  if ((isTemporary || deleteWhen !== undefined) && normalizeMeaningfulReason(deleteWhen) === undefined) {
    return `\`deleteWhen\` must say what has to happen before the exception goes, in at least ${String(MIN_OVERRIDE_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(deleteWhen)}). \`expires\` needs it.`;
  }
  const maxDays = String(limits.maxDays ?? MAX_EXCEPTION_WINDOW_DAYS);
  if (problem === "expired") {
    return `it expired on ${given}. Issue: ${String(issue)}. Delete when: ${String(deleteWhen)}. Delete the exception and fix what it hid, or renew \`expires\` for at most ${maxDays} days.`;
  }
  if (problem === "tooFar") {
    return `\`expires: ${given}\` is more than ${maxDays} days ahead. Choose a nearer date and renew it if the work slips, or leave \`expires\` out if the exception is permanent.`;
  }
  return undefined;
}

/** The end of an exception as its record keeps it. Throws, naming the exception as `what`, when something is wrong. */
export function validateTemporaryException(
  { expires, issue, deleteWhen }: TemporaryException,
  what: string,
  limits?: ExpiryLimits,
): TemporaryException {
  const problem = temporaryExceptionProblem({ expires, issue, deleteWhen }, limits);
  if (problem !== undefined) throw new Error(`coding-kit ${what}: ${problem}`);
  return {
    ...(expires !== undefined ? { expires } : {}),
    ...(issue !== undefined ? { issue } : {}),
    ...(deleteWhen !== undefined ? { deleteWhen: deleteWhen.trim() } : {}),
  };
}
