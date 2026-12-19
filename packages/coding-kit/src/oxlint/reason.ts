// Marks an override returned by `override()`, `domainPurity()`, or `boundaries()`.
// A private Symbol cannot be forged via `Symbol.for(...)`, and Oxlint ignores symbol keys during serialization.
export const overrideReason = Symbol("coding-kit/override-reason");

export const MIN_OVERRIDE_REASON_LENGTH = 10;

export function hasValidOverrideReason(entry: object): boolean {
  return getOverrideReason(entry) !== undefined;
}

export function getOverrideReason(entry: object): string | undefined {
  if (!(overrideReason in entry)) return undefined;
  const reason = (entry as { readonly [overrideReason]?: unknown })[overrideReason];
  if (typeof reason !== "string") return undefined;
  const trimmed = reason.trim();
  return trimmed.length >= MIN_OVERRIDE_REASON_LENGTH ? trimmed : undefined;
}
