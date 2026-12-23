import { posix } from "node:path";

import { normalizeMeaningfulReason } from "./reason.ts";
import { canonicalizeOxlintRuleName } from "./rule-names.ts";
import type { CodingKitExceptionRecord } from "./types.ts";

/**
 * Security-critical rules that a config must never weaken or disable without a reasoned override. Inline comments can
 * disable none of them but `no-plain-secret-compare`, whose reports are not right often enough yet: see `disable-needs-reason`.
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
  "coding-kit/drizzle-no-outer-db-in-tx",
  "coding-kit/drizzle-sql-traps",
  "coding-kit/require-select-columns",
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
  "coding-kit/prefer-zod-validate",
  "coding-kit/no-dynamic-regexp",
  "coding-kit/env-only-in-config",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/safe-telemetry-keys",
  "coding-kit/require-select-columns",
  "coding-kit/fetch-body-consumed",
  "coding-kit/require-secure-cookie-flags",
  "coding-kit/no-sensitive-output",
  "coding-kit/hono-security-and-rpc",
  "coding-kit/effect-server-security",
  "coding-kit/websocket-server-security",
  "coding-kit/effect-ui-security",
  "coding-kit/shutdown-handles-sigterm",
  "coding-kit/no-blocking-kdf",
  "coding-kit/no-cwd-relative-read",
  "coding-kit/no-static-element-id",
  "coding-kit/no-pending-disabled",
  "coding-kit/react-no-leaked-render",
  "coding-kit/use-tanstack-query-stable-client",
  "coding-kit/no-tanstack-query-void-query-fn",
  "coding-kit/throw-route-answers",
  "coding-kit/create-route-property-order",
  "coding-kit/require-server-input-validation",
  "coding-kit/nextjs-security",
  "coding-kit/astro-security",
  "coding-kit/design-system-footguns",
  "coding-kit/require-image-dimensions",
  "coding-kit/no-public-env-secret",
  "coding-kit/no-dynamic-member-write",
  "coding-kit/no-raw-html-sinks",
]);

export interface EffectiveConfigCheckOptions {
  /** Additional rule names (beyond `coding-kit/*`) that must remain enabled unless declared in exceptions. */
  readonly requiredRules?: readonly string[];
  /** Test-file globs that are permitted to lift prod-only kit rules without a manual exception entry. */
  readonly testFiles?: readonly string[];
  /** Expected coding-kit JS plugin specifier (defaults to `"coding-kit/plugin"`). */
  readonly expectedPluginSpecifier?: string;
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

/**
 * A rule map keyed the kit's way: `oxlint --print-config` writes ESLint's rules unprefixed (`no-restricted-imports`)
 * and resolves aliases, while a config built here writes `eslint/no-restricted-imports`.
 */
function asCanonicalRules(value: unknown): Record<string, unknown> | undefined {
  const rules = asRecord(value);
  if (rules === undefined) return undefined;
  return Object.fromEntries(Object.entries(rules).map(([name, rule]) => [canonicalizeOxlintRuleName(name), rule]));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string") out.push(item);
  }
  return out;
}

/** Globs that effectively wipe out all or whole top-level source trees. */
const CATCH_ALL_GLOB_RE =
  /^(?:\.\/)?(?:\*\*|\*\*\/\*|\*\*\/\*\.[a-z0-9{},*]+|\*|\*\.[a-z0-9{},*]+|(?:(?:apps|packages)\/[^/]+\/)?(?:src|app|apps|packages|lib|server|web|api)(?:\/(?:\*\*|\*\*\/\*|\*\*\/\*\.[a-z0-9{},*]+|\*|\*\.[a-z0-9{},*]+))?)$/i;

/** Sample production source paths used to catch look-alike catch-all globs such as `src/*\/**` or `{src,lib}/**`. */
const SAMPLE_PROD_PATHS: readonly string[] = [
  "src/index.ts",
  "src/routes/auth.ts",
  "src/core/db/client.ts",
  "apps/server/src/index.ts",
  "apps/server/src/routes/auth.ts",
  "apps/server/src/core/db/client.ts",
  "packages/api/src/index.ts",
  "packages/api/src/routes/orders.ts",
  "packages/api/src/core/client.ts",
];

function expandSimpleBraces(glob: string): readonly string[] {
  const match = /\{([^{}]+)\}/.exec(glob);
  if (match === null || match[1] === undefined) return [glob];
  const prefix = glob.slice(0, match.index);
  const suffix = glob.slice(match.index + match[0].length);
  const out: string[] = [];
  for (const alt of match[1].split(",")) {
    out.push(...expandSimpleBraces(`${prefix}${alt}${suffix}`));
  }
  return out;
}

export function isCatchAllSourceGlob(glob: string): boolean {
  const normalized = glob
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/(?<!\/)\/+$/, "");
  if (normalized.length === 0) return true;
  if (CATCH_ALL_GLOB_RE.test(normalized)) return true;
  for (const variant of expandSimpleBraces(normalized)) {
    const matched = SAMPLE_PROD_PATHS.filter((p) => posix.matchesGlob(p, variant));
    if (matched.length >= 2) return true;
  }
  return false;
}

// Explicit test-only globs: `*.test.*` files and `__tests__/**`, `tests/**` or `test/**` folders under any folders
// (`src/**/*.spec.ts`), and `e2e/**` or `test-utils/**` under named or `*` folders (`services/api/e2e/**`).
export const SAFE_TEST_FILE_GLOB_RE =
  /^(?:(?:[^/*{}]+\/|\*\*?\/)*(?:\*\.(?:test|spec|\{test,spec\})\.(?:[a-z*]+|\{[a-z,]+\})|(?:__tests__|tests?)\/\*\*)|(?:(?:[^/*{}]+|\*)\/)*(?:e2e|test-utils)\/\*\*)$/;

export function isSafeTestFileGlob(glob: string): boolean {
  if (glob.includes("..") || glob.startsWith("/") || isCatchAllSourceGlob(glob)) return false;
  return SAFE_TEST_FILE_GLOB_RE.test(glob);
}

/** Each package override's files, keyed as JSON, with the root import bans its own stack allows. */
function extractPackageLifts(kitSettings: Record<string, unknown>): Map<string, ReadonlySet<string>> {
  const lifts = new Map<string, ReadonlySet<string>>();
  const raw = kitSettings["packageLifts"];
  if (!Array.isArray(raw)) return lifts;
  for (const item of raw) {
    const rec = asRecord(item);
    if (rec !== undefined) lifts.set(JSON.stringify(asStringArray(rec["files"])), new Set(asStringArray(rec["lifts"])));
  }
  return lifts;
}

function extractKitSettings(printedConfig: Record<string, unknown>): {
  readonly managed: boolean;
  readonly exceptions: CodingKitExceptionRecord[];
  readonly invalidReasonCount: number;
  readonly packageLifts: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const settings = asRecord(printedConfig["settings"]);
  const kitSettings = settings === undefined ? undefined : asRecord(settings["coding-kit"]);
  if (kitSettings === undefined) {
    return { managed: false, exceptions: [], invalidReasonCount: 0, packageLifts: new Map() };
  }
  const managed = kitSettings["managed"] === true;
  const packageLifts = extractPackageLifts(kitSettings);
  const raw = kitSettings["exceptions"];
  if (!Array.isArray(raw)) return { managed, exceptions: [], invalidReasonCount: 0, packageLifts };

  const result: CodingKitExceptionRecord[] = [];
  let invalidReasonCount = 0;
  for (const item of raw) {
    const rec = asRecord(item);
    if (rec === undefined) continue;
    const files = asStringArray(rec["files"]);
    const rules = asStringArray(rec["rules"]).map(canonicalizeOxlintRuleName);
    if (files.length === 0 || rules.length === 0) continue;
    const normalizedReason = normalizeMeaningfulReason(rec["reason"]);
    if (normalizedReason === undefined) {
      invalidReasonCount += 1;
      continue;
    }
    result.push({ files, rules, reason: normalizedReason });
  }
  return { managed, exceptions: result, invalidReasonCount, packageLifts };
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function isExplicitTestGlobSet(files: readonly string[], allowedTestSets: readonly (readonly string[])[]): boolean {
  if (files.length === 0) return false;
  if (allowedTestSets.some((t) => sameStringList(files, t) && t.every((glob) => isSafeTestFileGlob(glob)))) {
    return true;
  }
  return files.every((glob) => isSafeTestFileGlob(glob));
}

function checkSecurityRuleOptions(
  location: string,
  ruleName: string,
  value: unknown,
  violations: string[],
  isRoot = false,
): void {
  if (!Array.isArray(value) || value.length < 2) return;
  const opt = asRecord(value[1]);
  if (opt === undefined) return;

  if (ruleName === "coding-kit/no-sensitive-output") {
    const words = opt["sensitiveWords"];
    if (Array.isArray(words) && words.length === 0) {
      violations.push(`${location} weakens '${ruleName}' by setting \`sensitiveWords: []\`.`);
    }
  } else if (ruleName === "coding-kit/disable-needs-reason") {
    const minLen = opt["minReasonLength"];
    if (typeof minLen === "number" && minLen < 10) {
      violations.push(`${location} weakens '${ruleName}' by setting \`minReasonLength\` below 10 (${String(minLen)}).`);
    }
    const locked = opt["lockedRules"];
    if (Array.isArray(locked) && locked.length === 0) {
      violations.push(`${location} weakens '${ruleName}' by setting \`lockedRules: []\`.`);
    }
  } else if (ruleName === "coding-kit/no-type-predicates" || ruleName === "coding-kit/no-dynamic-member-write") {
    const allowPaths = asStringArray(opt["allowPaths"]);
    if (allowPaths.some((p) => isCatchAllSourceGlob(p))) {
      violations.push(`${location} weakens '${ruleName}' with catch-all \`allowPaths\`: ${allowPaths.join(", ")}.`);
    }
  } else if (ruleName === "coding-kit/no-plain-secret-compare") {
    const allowLiterals = asStringArray(opt["allowLiterals"]);
    if (allowLiterals.length > 0 && isRoot) {
      violations.push(
        `${location} weakens '${ruleName}' globally with \`allowLiterals\`; scope any custom status literal allowlist to an \`override({ files, rules, reason })\`.`,
      );
    }
  }
}

function checkEffectiveJsPlugins(
  root: Record<string, unknown>,
  expectedPluginSpecifier: string,
  violations: string[],
): void {
  const rawPlugins = root["jsPlugins"];
  if (!Array.isArray(rawPlugins)) {
    violations.push(`Effective Oxlint config is missing \`jsPlugins\` with '${expectedPluginSpecifier}'.`);
    return;
  }
  const specifiers: string[] = [];
  let hasExpected = false;
  for (const entry of rawPlugins) {
    if (typeof entry === "string") {
      specifiers.push(entry);
      if (entry === expectedPluginSpecifier) {
        hasExpected = true;
      }
      continue;
    }
    const rec = asRecord(entry);
    const spec = typeof rec?.["specifier"] === "string" ? rec["specifier"] : undefined;
    const name = typeof rec?.["name"] === "string" ? rec["name"] : undefined;
    if (spec === undefined) continue;
    specifiers.push(spec);
    if (spec === expectedPluginSpecifier) {
      if (name === undefined || name === "coding-kit") {
        hasExpected = true;
      } else {
        violations.push(
          `Effective Oxlint \`jsPlugins\` loads '${expectedPluginSpecifier}' under non-canonical name '${name}' instead of 'coding-kit'.`,
        );
      }
    } else if (name === "coding-kit") {
      violations.push(
        `Effective Oxlint \`jsPlugins\` shadows plugin name 'coding-kit' with unexpected specifier '${spec}'.`,
      );
    }
  }
  if (!hasExpected) {
    violations.push(
      `Effective Oxlint \`jsPlugins\` does not load expected coding-kit plugin '${expectedPluginSpecifier}' (found: ${specifiers.join(", ") || "(none)"}).`,
    );
  }
}

function checkEffectiveIgnorePatterns(root: Record<string, unknown>, violations: string[]): void {
  const rawIgnores = root["ignorePatterns"];
  if (!Array.isArray(rawIgnores)) return;
  for (const pattern of rawIgnores) {
    if (typeof pattern === "string" && isCatchAllSourceGlob(pattern)) {
      violations.push(
        `Effective Oxlint \`ignorePatterns\` contains broad source-excluding pattern '${pattern}', which silently skips linting production code.`,
      );
    }
  }
}

function extractRestrictedImportPathNames(ruleValue: unknown): Set<string> {
  const names = new Set<string>();
  if (!Array.isArray(ruleValue) || ruleValue.length < 2) return names;
  const opt = asRecord(ruleValue[1]);
  const paths = opt?.["paths"];
  if (!Array.isArray(paths)) return names;
  for (const item of paths) {
    if (typeof item === "string") {
      names.add(item);
    } else {
      const rec = asRecord(item);
      if (typeof rec?.["name"] === "string") {
        names.add(rec["name"]);
      }
    }
  }
  return names;
}

function checkEffectiveOverrides(
  overrides: readonly unknown[],
  exceptions: readonly CodingKitExceptionRecord[],
  required: ReadonlySet<string>,
  allowedTestSets: readonly (readonly string[])[],
  rootRules: Record<string, unknown> | undefined,
  packageLifts: ReadonlyMap<string, ReadonlySet<string>>,
  violations: string[],
): void {
  const rootImportPaths = extractRestrictedImportPathNames(rootRules?.["eslint/no-restricted-imports"]);
  for (let idx = 0; idx < overrides.length; idx += 1) {
    const entry = asRecord(overrides[idx]);
    if (entry === undefined) continue;
    const files = asStringArray(entry["files"]);
    const rules = asCanonicalRules(entry["rules"]);
    if (rules === undefined) continue;

    if (rootImportPaths.size > 0 && "eslint/no-restricted-imports" in rules) {
      const ovImportRule = rules["eslint/no-restricted-imports"];
      if (isRuleEnabledError(ovImportRule)) {
        const ovPaths = extractRestrictedImportPathNames(ovImportRule);
        const lifted = packageLifts.get(JSON.stringify(files));
        const missingPaths = [...rootImportPaths].filter((p) => !ovPaths.has(p) && lifted?.has(p) !== true);
        const hasMatchingException = exceptions.some(
          (ex) => sameStringList(ex.files, files) && ex.rules.includes("eslint/no-restricted-imports"),
        );
        if (missingPaths.length > 0 && !hasMatchingException) {
          violations.push(
            `overrides[${String(idx)}] (${files.join(", ")}) replaces 'eslint/no-restricted-imports' without preserving ${String(missingPaths.length)} root restricted import path(s) (e.g. '${missingPaths[0] ?? ""}'). Use boundaries(), coreOnlyImports(), or domainPurity() for additive restrictions.`,
          );
        }
      }
    }

    const isTestOverride = isExplicitTestGlobSet(files, allowedTestSets);
    const hasCatchAllGlob = files.some((glob) => isCatchAllSourceGlob(glob));

    for (const [ruleName, value] of Object.entries(rules)) {
      checkSecurityRuleOptions(`overrides[${String(idx)}] (${files.join(", ")})`, ruleName, value, violations, false);
      if (
        ruleName === "coding-kit/no-plain-secret-compare" &&
        Array.isArray(value) &&
        asStringArray(asRecord(value[1])?.["allowLiterals"]).length > 0
      ) {
        if (hasCatchAllGlob) {
          violations.push(
            `overrides[${String(idx)}] (${files.join(", ")}) weakens '${ruleName}' with \`allowLiterals\` over a catch-all source glob.`,
          );
        }
        const hasReason = exceptions.some(
          (ex) => sameStringList(ex.files, files) && ex.rules.includes("coding-kit/no-plain-secret-compare"),
        );
        if (!hasReason) {
          violations.push(
            `overrides[${String(idx)}] (${files.join(", ")}) sets \`allowLiterals\` on '${ruleName}' without a declared override({ files, rules, reason }) exception.`,
          );
        }
      }
      if (!isRuleDisabledOrWarned(value)) continue;
      if (isTestOverride && BUILTIN_TEST_LIFTED_RULES.has(ruleName)) continue;

      if (hasCatchAllGlob && (LOCKED_SET.has(ruleName) || ruleName.startsWith("coding-kit/"))) {
        violations.push(
          `overrides[${String(idx)}] (${files.join(", ")}) weakens '${ruleName}' over a catch-all source glob; narrow the override to specific boundary files.`,
        );
        continue;
      }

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
 * Catches raw `overrides`, `extends`-only bypasses, stub `jsPlugins`, catch-all `ignorePatterns`,
 * weakened security rule options, root rule weakenings, and disabled locked security rules.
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
  const { managed, exceptions, invalidReasonCount, packageLifts } = extractKitSettings(root);
  const required = new Set<string>((options.requiredRules ?? []).map(canonicalizeOxlintRuleName));
  const expectedPluginSpecifier = options.expectedPluginSpecifier ?? "coding-kit/plugin";

  if (!managed) {
    violations.push(
      'Effective Oxlint config was not generated by defineCodingKitConfig() (missing `settings["coding-kit"].managed === true`). Do not bypass defineCodingKitConfig() with raw `extends`.',
    );
  }
  if (invalidReasonCount > 0) {
    violations.push(
      `settings["coding-kit"].exceptions contains ${String(invalidReasonCount)} entry/entries with a missing or non-meaningful reason.`,
    );
  }

  checkEffectiveJsPlugins(root, expectedPluginSpecifier, violations);
  checkEffectiveIgnorePatterns(root, violations);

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

  const rootRules = asCanonicalRules(root["rules"]);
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
      checkSecurityRuleOptions("Root config", ruleName, value, violations, true);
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
    checkEffectiveOverrides(overrides, exceptions, required, allowedTestSets, rootRules, packageLifts, violations);
  }

  return {
    ok: violations.length === 0,
    violations,
    exceptionCount: exceptions.length,
  };
}
