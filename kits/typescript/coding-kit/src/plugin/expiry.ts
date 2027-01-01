/** How many days ahead a temporary exception may end. */
export const MAX_EXCEPTION_WINDOW_DAYS = 30;

const MS_PER_DAY = 86_400_000;
/** `#42`, `owner/repo#42`, or a link with a number in its path, in parentheses or not. */
const ISSUE =
  /\(?((?<![\w/.-])(?:[\w.-]+\/[\w.-]+)?#[1-9]\d*(?!\w)|https:\/\/[^\s/(),;]+\/[^\s\d(),;]*\d[^\s(),;]*)\)?/;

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
