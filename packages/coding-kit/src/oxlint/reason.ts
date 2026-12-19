// Marks an override returned by `override()`, `domainPurity()`, or `boundaries()`.
// A private Symbol cannot be forged via `Symbol.for(...)`, and Oxlint ignores symbol keys during serialization.
export const overrideReason = Symbol("coding-kit/override-reason");

export const MIN_OVERRIDE_REASON_LENGTH = 10;

/**
 * Validate and normalize a justification string so repeated filler (`"aaaaaaaaaa"`, `"----------"`)
 * is rejected: requires at least 10 trimmed characters and 2+ distinct alphabetic words.
 */
export function normalizeMeaningfulReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length < MIN_OVERRIDE_REASON_LENGTH) return undefined;
  const words = trimmed.match(/[A-Za-z][A-Za-z0-9_'-]*/g) ?? [];
  const distinctWords = new Set(words.map((w) => w.toLowerCase()));
  if (distinctWords.size < 2) return undefined;
  return trimmed;
}

export function hasValidOverrideReason(entry: object): boolean {
  return getOverrideReason(entry) !== undefined;
}

export function getOverrideReason(entry: object): string | undefined {
  if (!(overrideReason in entry)) return undefined;
  const reason = (entry as { readonly [overrideReason]?: unknown })[overrideReason];
  return normalizeMeaningfulReason(reason);
}
