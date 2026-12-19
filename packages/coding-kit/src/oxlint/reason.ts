// Marks an override returned by `override()`, `domainPurity()`, or `boundaries()`.
// A private Symbol cannot be forged via `Symbol.for(...)`, and Oxlint ignores symbol keys during serialization.
export const overrideReason = Symbol("coding-kit/override-reason");

export const MIN_OVERRIDE_REASON_LENGTH = 10;

export function hasValidOverrideReason(entry: object): boolean {
  if (!(overrideReason in entry)) return false;
  const reason = (entry as { readonly [overrideReason]?: unknown })[overrideReason];
  return typeof reason === "string" && reason.trim().length >= MIN_OVERRIDE_REASON_LENGTH;
}
