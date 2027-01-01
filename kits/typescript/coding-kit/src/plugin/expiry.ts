/** How many days ahead a temporary exception may end. */
export const MAX_EXCEPTION_WINDOW_DAYS = 30;

const MS_PER_DAY = 86_400_000;
/** `#42`, `owner/repo#42`, or a link with a number in its path, in parentheses or not. */
const ISSUE =
  /\(?((?<![\w/.-])(?:[\w.-]+\/[\w.-]+)?#[1-9]\d*(?!\w)|(?<![^\s(),;])https:\/\/[^\s/(),;]+\/[^\s\d(),;]*\d[^\s(),;]*)\)?/;

export interface ExpiryLimits {
  /** `YYYY-MM-DD`, for a test. Without it, the day it is now in UTC. */
  readonly today?: string | undefined;
  readonly maxDays?: number | undefined;
}

/** Days since 1970, or nothing for a text that is no real day, such as `2027-02-30` or `2027/01/20`. */
function dayNumber(date: string): number | undefined {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : Number.NaN;
  // `Date` reads 30 February as 2 March, and that prints as another date.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date) ? time / MS_PER_DAY : undefined;
}

/** What is wrong with an end date. It holds until its day is over, in UTC. */
export function expiryProblem(
  expires: string,
  { today = "", maxDays = MAX_EXCEPTION_WINDOW_DAYS }: ExpiryLimits = {},
): "invalid" | "expired" | "tooFar" | undefined {
  const last = dayNumber(expires);
  if (last === undefined) return "invalid";
  const now = dayNumber(today) ?? Math.floor(Date.now() / MS_PER_DAY);
  if (last < now) return "expired";
  return last - now > maxDays ? "tooFar" : undefined;
}

/** The first issue that a text names, and the text without it. */
export function takeIssue(text: string): { readonly issue: string; readonly rest: string } | undefined {
  const match = ISSUE.exec(text);
  if (match?.[1] === undefined) return undefined;
  return { issue: match[1], rest: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.trim() };
}

/** `expires:`, or another way to write it, and what stands for the date. Not in quotes, in a name, or first in `{ }`. */
const EXPIRES = /(?<!["'`{]\s?|[\p{L}\p{N}_.$-])(expires|expiry)(\s*[:=]\s*|\s+)(?!expires|expiry)([^\s(),;]*)/giu;
/** `2027-01-20`, `2027/1/20` or `20270120`, and not the 2000 of `2000 ms`. */
const STARTS_WITH_YEAR = /^(?:19|20)\d\d(?:[-/.]\d|\d{4}(?!\d))/;
/** `0`, `3600` or `30d`: how long a cookie or a token lasts. */
const AMOUNT = /^-?[\d_]+[a-z]*$/i;
const ISSUE_COMES_NEXT = /^[\s(,;]*(?:#\d|[\w.-]+\/[\w.-]+#\d|https:\/\/)/;

/** Whether a sentence, or a part of one, starts there: after `;`, `(` or a full stop, or at the very start. */
function startsClause(text: string, index: number): boolean {
  const before = text.slice(0, index).trimEnd();
  return before === "" || /[;(]$/.test(before.slice(-1)) || (before.endsWith(".") && before.length < index);
}

/**
 * The end date of a reason, and the text behind it. A reason may also say that a cookie expires, so a word that doesn't
 * start a clause counts only with a year behind it, and one in another spelling only with a whole date and its issue.
 */
export function findEndDate(reason: string): { readonly expires: string; readonly rest: string } | undefined {
  const lastIssue = reason.lastIndexOf("#");
  for (const match of reason.matchAll(EXPIRES)) {
    const [whole, word = "", separator = "", value = ""] = match;
    const end = match.index + whole.length;
    const expires = value.endsWith(".") ? value.slice(0, -1) : value;
    const isUsual = word.toLowerCase() === "expires" && separator.startsWith(":");
    const hasYear = STARTS_WITH_YEAR.test(expires);
    const isEndDate = startsClause(reason, match.index)
      ? hasYear || (isUsual && (!AMOUNT.test(expires) || lastIssue > end))
      : hasYear &&
        (isUsual || (dayNumber(expires) !== undefined && ISSUE_COMES_NEXT.test(reason.slice(end, end + 200))));
    if (isEndDate) return { expires, rest: reason.slice(end).trim() };
  }
  return undefined;
}
