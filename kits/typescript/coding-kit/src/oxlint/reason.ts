import { textLength } from "../plugin/reason-text.ts";

// Marks an override returned by `override()`, `domainPurity()`, `coreOnlyImports()`, or `boundaries()`.
// A private Symbol cannot be forged via `Symbol.for(...)`, and Oxlint ignores symbol keys during serialization.
export const overrideReason = Symbol("coding-kit/override-reason");

// Carries structured import-boundary metadata so `defineCodingKitConfig()` can compose
// overlapping `domainPurity()`, `coreOnlyImports()`, and `boundaries()` additively via
// `coding-kit/import-boundaries` instead of clobbering Oxlint's `eslint/no-restricted-imports`.
export const boundaryPolicySymbol = Symbol("coding-kit/boundary-policy");

// Carries the end of an `override()` that has one to the record of exceptions.
export const temporaryException = Symbol("coding-kit/temporary-exception");

export interface AttachedBoundaryPolicy {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly patterns: readonly { readonly regex: string; readonly message: string }[];
  readonly banNow?: boolean;
}

function extractStrings(items: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (typeof item === "string") out.push(item);
  }
  return out;
}

export function getBoundaryPolicy(entry: object): AttachedBoundaryPolicy | undefined {
  if (!(boundaryPolicySymbol in entry)) return undefined;
  const raw: unknown = Reflect.get(entry, boundaryPolicySymbol);
  if (typeof raw !== "object" || raw === null) return undefined;
  const filesVal: unknown = Reflect.get(raw, "files");
  const patternsVal: unknown = Reflect.get(raw, "patterns");
  const excludeVal: unknown = Reflect.get(raw, "excludeFiles");
  if (!Array.isArray(filesVal) || !Array.isArray(patternsVal)) return undefined;
  const files = extractStrings(filesVal);
  const patterns: { readonly regex: string; readonly message: string }[] = [];
  for (const item of patternsVal) {
    if (typeof item === "object" && item !== null) {
      const regex: unknown = Reflect.get(item, "regex");
      const message: unknown = Reflect.get(item, "message");
      if (typeof regex === "string" && typeof message === "string") {
        patterns.push({ regex, message });
      }
    }
  }
  const excludeFiles = Array.isArray(excludeVal) ? extractStrings(excludeVal) : undefined;
  return {
    files,
    ...(excludeFiles !== undefined && excludeFiles.length > 0 ? { excludeFiles } : {}),
    patterns,
    ...(Reflect.get(raw, "banNow") === true ? { banNow: true } : {}),
  };
}

export const MIN_OVERRIDE_REASON_LENGTH = 10;

/**
 * Han, kana, Thai, Lao, Khmer and Burmese put no space between words, and Korean often goes without, so there each
 * letter counts as one.
 */
const UNSPACED_CHAR = /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}]/gu;
const WORD_RE = /\p{L}[\p{L}\p{M}\p{N}_'-]*/gu;

/**
 * Validate and normalize a justification string so repeated filler (`"aaaaaaaaaa"`, `"----------"`)
 * is rejected: requires at least 10 trimmed characters and 2+ distinct words.
 */
export function normalizeMeaningfulReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (textLength(trimmed) < MIN_OVERRIDE_REASON_LENGTH) return undefined;
  const words = trimmed.replace(UNSPACED_CHAR, " $& ").match(WORD_RE) ?? [];
  const distinctWords = new Set(words.map((w) => w.toLowerCase()));
  if (distinctWords.size < 2) return undefined;
  return trimmed;
}

export function getOverrideReason(entry: object): string | undefined {
  if (!(overrideReason in entry)) return undefined;
  const reason = (entry as { readonly [overrideReason]?: unknown })[overrideReason];
  return normalizeMeaningfulReason(reason);
}
