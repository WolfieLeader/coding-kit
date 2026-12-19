import type { CodingKitExceptionRecord } from "./types.ts";

/**
 * Security-critical rules that must never be weakened or disabled via inline comments or unreasoned config overrides.
 */
export const LOCKED_KIT_RULES: readonly string[] = [
  "coding-kit/disable-needs-reason",
  "coding-kit/no-invisible-characters",
  "coding-kit/no-confusable-identifiers",
  "coding-kit/no-plain-secret-compare",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/safe-redirect",
  "coding-kit/no-shell-exec",
  "coding-kit/no-tls-verify-off",
  "coding-kit/bounded-decompress",
  "coding-kit/no-weak-crypto",
  "coding-kit/require-secure-cookie-flags",
  "coding-kit/no-sensitive-output",
  "coding-kit/no-redacted-value",
  "coding-kit/no-append-only-writes",
  "coding-kit/drizzle-write-needs-where",
  "coding-kit/drizzle-sql-traps",
  "coding-kit/no-json-parse-cast",
  "coding-kit/no-dynamic-regexp",
];

const LOCKED_SET = new Set<string>(LOCKED_KIT_RULES);

/** Subset of `LOCKED_KIT_RULES` that is always enabled at root level by the `base` layer. */
export const BASE_LOCKED_KIT_RULES: readonly string[] = [
  "coding-kit/disable-needs-reason",
  "coding-kit/no-invisible-characters",
  "coding-kit/no-confusable-identifiers",
  "coding-kit/no-plain-secret-compare",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/safe-redirect",
  "coding-kit/no-shell-exec",
  "coding-kit/no-tls-verify-off",
  "coding-kit/bounded-decompress",
  "coding-kit/no-weak-crypto",
  "coding-kit/no-json-parse-cast",
  "coding-kit/no-dynamic-regexp",
];

function isRuleEnabledError(value: unknown): boolean {
  const severity: unknown = Array.isArray(value) ? value[0] : value;
  return severity === "error" || severity === "deny" || severity === 2;
}

/** Prod-only rules that coding-kit itself lifts in its generated test-file override. */
const BUILTIN_TEST_LIFTED_RULES = new Set<string>([
  "coding-kit/require-fetch-deadline",
  "coding-kit/no-module-state",
  "coding-kit/structured-logs",
  "coding-kit/no-leaked-interval",
  "coding-kit/no-type-predicates",
  "coding-kit/no-unguarded-throwing-builtin",
  "coding-kit/no-dynamic-regexp",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/safe-telemetry-keys",
  "coding-kit/require-select-columns",
  "coding-kit/fetch-body-consumed",
  "coding-kit/require-secure-cookie-flags",
  "coding-kit/no-sensitive-output",
  "coding-kit/shutdown-handles-sigterm",
  "coding-kit/no-static-element-id",
  "coding-kit/no-pending-disabled",
  "coding-kit/throw-route-answers",
  "coding-kit/design-system-footguns",
  "coding-kit/no-dynamic-member-write",
]);

export interface EffectiveConfigCheckOptions {
  /** Additional rule names (beyond `coding-kit/*`) that must remain enabled unless declared in exceptions. */
  readonly requiredRules?: readonly string[];
  /** Test-file globs that are permitted to lift prod-only kit rules without a manual exception entry. */
  readonly testFiles?: readonly string[];
}

export interface EffectiveConfigCheckResult {
  readonly ok: boolean;
  readonly violations: readonly string[];
  readonly exceptionCount: number;
}

function isRuleDisabledOrWarned(value: unknown): boolean {
  const severity: unknown = Array.isArray(value) ? value[0] : value;
  return severity === "off" || severity === "allow" || severity === 0 || severity === "warn" || severity === 1;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string") out.push(item);
  }
  return out;
}

function extractDeclaredExceptions(printedConfig: Record<string, unknown>): CodingKitExceptionRecord[] {
  const settings = asRecord(printedConfig["settings"]);
  if (settings === undefined) return [];
  const kitSettings = asRecord(settings["coding-kit"]);
  if (kitSettings === undefined) return [];
  const raw = kitSettings["exceptions"];
  if (!Array.isArray(raw)) return [];

  const result: CodingKitExceptionRecord[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (rec === undefined) continue;
    const files = asStringArray(rec["files"]);
    const rules = asStringArray(rec["rules"]);
    const reason = typeof rec["reason"] === "string" ? rec["reason"].trim() : "";
    if (files.length > 0 && rules.length > 0 && reason.length >= 10) {
      result.push({ files, rules, reason });
    }
  }
  return result;
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const SAFE_TEST_FILE_GLOB_RE =
  /^(?:\*\*\/)?(?:[^/*{}]+\/)*(?:\*\.(?:test|spec|\{test,spec\})\.(?:[a-z*]+|\{[a-z,]+\})|(?:__tests__|test-utils|e2e)\/\*\*)$/;

function isExplicitTestGlobSet(files: readonly string[], allowedTestSets: readonly (readonly string[])[]): boolean {
  if (allowedTestSets.some((t) => sameStringList(files, t))) return true;
  if (files.length === 0) return false;
  return files.every((glob) => !glob.includes("..") && SAFE_TEST_FILE_GLOB_RE.test(glob));
}

function checkEffectiveOverrides(
  overrides: readonly unknown[],
  exceptions: readonly CodingKitExceptionRecord[],
  required: ReadonlySet<string>,
  allowedTestSets: readonly (readonly string[])[],
  violations: string[],
): void {
  for (let idx = 0; idx < overrides.length; idx += 1) {
    const entry = asRecord(overrides[idx]);
    if (entry === undefined) continue;
    const files = asStringArray(entry["files"]);
    const rules = asRecord(entry["rules"]);
    if (rules === undefined) continue;

    const isTestOverride = isExplicitTestGlobSet(files, allowedTestSets);

    for (const [ruleName, value] of Object.entries(rules)) {
      if (!isRuleDisabledOrWarned(value)) continue;
      if (isTestOverride && BUILTIN_TEST_LIFTED_RULES.has(ruleName)) continue;

      const hasMatchingException = exceptions.some(
        (ex) => sameStringList(ex.files, files) && ex.rules.includes(ruleName),
      );
      if (hasMatchingException) continue;

      if (LOCKED_SET.has(ruleName)) {
        violations.push(
          `overrides[${String(idx)}] (${files.join(", ")}) disables or downgrades locked rule '${ruleName}' without a declared override() reason.`,
        );
      } else if (ruleName.startsWith("coding-kit/") || required.has(ruleName)) {
        violations.push(
          `overrides[${String(idx)}] (${files.join(", ")}) weakens '${ruleName}' without a declared override({ files, rules, reason }) in settings["coding-kit"].exceptions.`,
        );
      }
    }
  }
}

/**
 * Verifies the effective configuration emitted by `oxlint --print-config`.
 * Catches raw `overrides`, `extends`-only bypasses, root rule weakenings, and disabled locked security rules.
 */
export function checkEffectiveConfig(
  printedConfig: unknown,
  options: EffectiveConfigCheckOptions = {},
): EffectiveConfigCheckResult {
  const root = asRecord(printedConfig);
  if (root === undefined) {
    return {
      ok: false,
      violations: ["Effective Oxlint config is not a JSON object."],
      exceptionCount: 0,
    };
  }

  const violations: string[] = [];
  const exceptions = extractDeclaredExceptions(root);
  const required = new Set<string>(options.requiredRules ?? []);

  const cfgOptions = asRecord(root["options"]);
  if (cfgOptions === undefined) {
    violations.push("Effective Oxlint config is missing the required `options` block.");
  } else {
    if (cfgOptions["typeAware"] !== true) {
      violations.push("options.typeAware must be true in the effective Oxlint config.");
    }
    if (cfgOptions["denyWarnings"] !== true) {
      violations.push("options.denyWarnings must be true in the effective Oxlint config.");
    }
    if (
      cfgOptions["reportUnusedDisableDirectives"] !== "error" &&
      cfgOptions["reportUnusedDisableDirectives"] !== "deny"
    ) {
      violations.push('options.reportUnusedDisableDirectives must be "error"/"deny" in the effective Oxlint config.');
    }
  }

  const rootRules = asRecord(root["rules"]);
  if (rootRules === undefined) {
    violations.push("Effective Oxlint config is missing the required `rules` block.");
  } else {
    for (const lockedRule of BASE_LOCKED_KIT_RULES) {
      if (!isRuleEnabledError(rootRules[lockedRule])) {
        violations.push(`Root config does not enforce base locked security rule '${lockedRule}' at error severity.`);
      }
    }
    for (const reqRule of required) {
      if (!isRuleEnabledError(rootRules[reqRule])) {
        violations.push(`Root config does not enforce required rule '${reqRule}' at error severity.`);
      }
    }
    for (const [ruleName, value] of Object.entries(rootRules)) {
      if (!isRuleDisabledOrWarned(value)) continue;
      if (LOCKED_SET.has(ruleName)) {
        violations.push(`Root config disables or downgrades locked security rule '${ruleName}'.`);
      } else if (ruleName.startsWith("coding-kit/") || required.has(ruleName)) {
        violations.push(
          `Root config disables or downgrades '${ruleName}'. Use defineCodingKitConfig() with a scoped override({ files, rules, reason }) instead.`,
        );
      }
    }
  }

  const overrides = root["overrides"];
  if (Array.isArray(overrides)) {
    const allowedTestSets: readonly (readonly string[])[] = options.testFiles !== undefined ? [options.testFiles] : [];
    checkEffectiveOverrides(overrides, exceptions, required, allowedTestSets, violations);
  }

  return {
    ok: violations.length === 0,
    violations,
    exceptionCount: exceptions.length,
  };
}
