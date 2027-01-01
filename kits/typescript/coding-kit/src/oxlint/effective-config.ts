import { posix } from "node:path";

import { MAX_EXCEPTION_WINDOW_DAYS } from "../plugin/expiry.ts";
import { DEFAULT_LOCKED_RULES } from "../plugin/rules/disable-needs-reason.ts";
import { DEFAULT_SENSITIVE_WORDS } from "../plugin/rules/no-sensitive-output.ts";
import { layerSpecs } from "./layers.ts";
import { normalizeMeaningfulReason } from "./reason.ts";
import { canonicalizeOxlintRuleName } from "./rule-names.ts";
import { exceptionEndProblem, exceptionPlace, expiredProblem } from "./temporary-exception.ts";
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
  "coding-kit/no-code-from-input",
  "coding-kit/no-raw-html-answer",
  "coding-kit/no-proto-merge",
  "coding-kit/no-dropped-check",
  "coding-kit/no-host-header-link",
  "coding-kit/no-plain-http",
  "coding-kit/no-public-cache-with-cookie",
  "coding-kit/no-public-env-secret",
  "coding-kit/no-token-in-web-storage",
  "coding-kit/require-origin-check",
  "coding-kit/require-token-checks",
];

const LOCKED_SET = new Set<string>(LOCKED_KIT_RULES);

/**
 * The rules that carry `boundaries()`, `domainPurity()` and the kit's bans on imports, globals and properties. A config
 * can turn one off for named files and with a reason, and never for a whole source tree.
 */
const BOUNDARY_RULES: ReadonlySet<string> = new Set([
  "eslint/no-restricted-imports",
  "eslint/no-restricted-globals",
  "eslint/no-restricted-properties",
  "coding-kit/no-restricted-import-names",
  "coding-kit/import-boundaries",
]);

/** An override replaces a rule's options, so each of these lists has to hold what the root's holds. */
const BOUNDARY_LISTS: readonly (readonly [rule: string, key: string])[] = [
  ["coding-kit/import-boundaries", "policies"],
  ["coding-kit/no-restricted-import-names", "paths"],
];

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
  "coding-kit/drizzle-no-outer-db-in-tx",
  "coding-kit/drizzle-write-needs-where",
  "coding-kit/no-local-date-string",
  "coding-kit/no-plain-secret-compare",
  "coding-kit/safe-file-mode",
  "coding-kit/no-junk-drawer-folders",
  "coding-kit/bounded-decompress",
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
  "coding-kit/nuxt-security",
  "coding-kit/sveltekit-security",
  "coding-kit/react-native-security",
  "coding-kit/react-native-footguns",
  "coding-kit/design-system-footguns",
  "coding-kit/require-image-dimensions",
  "coding-kit/no-public-env-secret",
  "coding-kit/no-dynamic-member-write",
  "coding-kit/no-raw-html-sinks",
  "coding-kit/no-json-parse-cast",
  "coding-kit/safe-redirect",
  "coding-kit/effect-error-channel",
  "coding-kit/no-code-from-input",
  "coding-kit/no-dropped-check",
  "coding-kit/no-host-header-link",
  "coding-kit/no-plain-http",
  "coding-kit/no-proto-merge",
  "coding-kit/no-public-cache-with-cookie",
  "coding-kit/no-raw-html-answer",
  "coding-kit/no-stale-write",
  "coding-kit/no-token-in-web-storage",
  "coding-kit/require-origin-check",
  "coding-kit/require-token-checks",
  "regexp/no-super-linear-move",
]);

/**
 * Code that a person or CI runs by hand, examples included, and what stands in for a real service while someone develops:
 * `fake-server.ts`, `mail.mock.ts`. A product can have mock interviews and mock exams, so of `mock-*` only the names of
 * what stands in for something count. Folders count only at the root and in a package: `app/scripts/page.tsx` is a page,
 * `app/fixtures/page.tsx` can list football games, and Astro keeps browser code in `src/scripts`. `paths.scripts` names
 * any other folder.
 */
export const SCRIPT_FILES: readonly string[] = [
  "{script,scripts,bench,benchmarks,examples}/**",
  ".github/scripts/**",
  "{apps,packages,services}/*/{script,scripts,bench,benchmarks,examples}/**",
  "{apps,packages,services}/{script,scripts}/**",
  "**/{fake,simulated,stub}-*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
  "**/mock-{api,backend,client,data,db,provider,server,service}*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
  "**/*.{fake,mock,stub}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
  "**/{__fixtures__,__mocks__}/**",
];

/**
 * Rules about code that serves people: its logs, its state between requests, its limits, and what a stranger can send
 * it. A script prints to a terminal, runs once and stops where someone sees it, and nobody else calls it. The rules on
 * SQL, shells, TLS, weak crypto and printed secrets stay on there.
 */
export const SCRIPT_LIFTED_RULES: readonly string[] = [
  "coding-kit/bounded-decompress",
  "coding-kit/env-only-in-config",
  "coding-kit/fetch-body-consumed",
  "coding-kit/no-code-from-input",
  "coding-kit/no-cwd-relative-read",
  "coding-kit/no-dynamic-member-write",
  "coding-kit/no-dynamic-regexp",
  "coding-kit/no-host-header-link",
  "coding-kit/no-json-parse-cast",
  "coding-kit/no-module-state",
  "coding-kit/no-plain-secret-compare",
  "coding-kit/no-proto-merge",
  "coding-kit/no-public-cache-with-cookie",
  "coding-kit/no-stale-write",
  "coding-kit/no-type-predicates",
  "coding-kit/no-unguarded-throwing-builtin",
  "coding-kit/require-fetch-deadline",
  "coding-kit/require-origin-check",
  "coding-kit/require-server-input-validation",
  "coding-kit/require-token-checks",
  "coding-kit/safe-redirect",
  "coding-kit/structured-logs",
  "coding-kit/websocket-server-security",
  "regexp/no-super-linear-move",
];

export interface EffectiveConfigCheckOptions {
  /** Additional rule names (beyond `coding-kit/*`) that must remain enabled unless declared in exceptions. */
  readonly requiredRules?: readonly string[];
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

/** https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/loader/partial_loader/mod.rs#L20-L25 */
const LINTED_EXTENSIONS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "vue", "astro", "svelte"];

/** Whether an ignore pattern can match a file that Oxlint lints: `**\/*.md` can't. */
function matchesLintedFile(glob: string): boolean {
  return expandSimpleBraces(glob).some((variant) => {
    const extension = /\*\.([a-z0-9*]+)$/i.exec(variant)?.[1]?.toLowerCase();
    return extension === undefined || LINTED_EXTENSIONS.some((linted) => posix.matchesGlob(linted, extension));
  });
}

/** Folders of what a person or CI runs, tests, and generated or copied code: none of it serves people. */
const TOOL_FOLDER =
  /^(?:\..+|scripts?|bench(?:marks?)?|examples?|tools?|tooling|dev|demos?|sandbox|playground|codegen|seeds?|migrations?|docs?|tests?|__\w+__|e2e(?:[-_]tests?)?|playwright|tear|test-utils|fixtures|mocks|generated|gen|dist|build|out|coverage|vendor|third_party|drizzle|prisma|supabase)$/;

/** Files of a package: a glob that holds two of a row holds most of the package's code. */
const PACKAGE_SAMPLES = [
  ["src/index", "src/routes/auth", "src/core/db/client"],
  ["app/nav", "app/orders/table"],
  ["pages/nav", "pages/orders/table"],
];

/**
 * Whether a glob holds most of the code of a package, whatever its name: `apps/backend/**`, `services/*\/src/**`, or
 * `backend/**` at the root. The package can stand at any depth, so `apps/**\/backend/**` is one too.
 */
function isWholePackageGlob(glob: string): boolean {
  return expandSimpleBraces(glob.trim().replace(/^\.\//, "")).some((variant) => {
    const [folder = "", ...rest] = variant.split("/");
    const isPackage = !/^(?:src|app|lib)$/.test(folder) && !TOOL_FOLDER.test(folder);
    const insides = [
      /^(?:apps|packages|services|\*)\/(?:\*\*\/)?[^/]+\/(.+)$/.exec(variant)?.[1],
      isPackage ? rest.join("/") : undefined,
    ];
    return LINTED_EXTENSIONS.some((extension) =>
      PACKAGE_SAMPLES.some((files) =>
        insides.some(
          (inside) =>
            inside !== undefined &&
            files.filter((file) => posix.matchesGlob(`${file}.${extension}`, inside)).length >= 2,
        ),
      ),
    );
  });
}

/** They have a `TOOL_FOLDER`'s name, and `apps/docs` is still a site that serves people. */
const SERVED_FOLDER = /^(?:docs?|demos?|dev|sandbox|playground)$/;

/** Whether `packages/scripts/**` names its scripts. `apps/backend/**` in `paths.scripts` only frees a program of rules. */
function isScriptPackageGlob(glob: string): boolean {
  return expandSimpleBraces(glob.trim().replace(/^\.\//, "")).every((variant) =>
    variant.split("/").some((folder) => TOOL_FOLDER.test(folder) && !SERVED_FOLDER.test(folder)),
  );
}

/** A package of the workspace, or a program at the root. `legacy/**` and `public/**` can be anything. */
const PROGRAM_PATH = /^(?:apps|packages|services|\*|api|backend|client|frontend|server|web|workers?)\//;
/** Other names of the folder that holds the packages. */
const PACKAGES_FOLDER = /^(?:libs|modules)\//;

/** Whether an ignore pattern leaves out a program or a library, and not what a tool wrote or a test. */
function ignoresWholePackage(pattern: string): boolean {
  const variants = expandSimpleBraces(pattern);
  if (variants.length > 1) return variants.some((variant) => ignoresWholePackage(variant));
  // In a `.gitignore`, `apps/backend` is the folder and all that is in it.
  // `**/backend/**` leaves it out at the root and in each folder.
  const path = pattern
    .replace(/^\.?\//, "")
    .replace(/^\*\*\//, "")
    .replace(PACKAGES_FOLDER, "packages/");
  const folder = `${path.replace(/\/\*\*$/, "").replace(/(?<!\/)\/+$/, "")}/`;
  return [path, `${folder}**`].some(
    (glob) =>
      PROGRAM_PATH.test(folder) && isWholePackageGlob(glob) && !isScriptPackageGlob(glob) && !isSafeTestFileGlob(glob),
  );
}

// Explicit test-only globs: `*.test.*` files and `__mocks__/**`, `__tests__/**`, `tests/**` or `test/**` folders under any
// folders (`src/**/*.spec.ts`), and `e2e/**`, `e2e-tests/**`, `playwright/**`, `tear/**` (property tests) or `test-utils/**` under named or `*` folders (`services/api/e2e/**`).
// Packages of tests too: `apps/web-e2e/**` and `packages/test-helpers/**`. An app such as `apps/test-prep/**` serves people.
export const SAFE_TEST_FILE_GLOB_RE =
  /^(?:(?:[^/*{}]+\/|\*\*?\/)*(?:\*\.(?:test|spec|\{test,spec\})\.(?:[a-z*]+|\{[a-z,]+\})|(?:__mocks__|__tests__|tests?)\/\*\*)|(?:(?:[^/*{}]+|\*)\/)*(?:e2e(?:[-_]tests?)?|playwright|tear|test-utils)\/\*\*|(?:(?:apps|packages|services)\/(?:[^/*{}]+|\*)-e2e|packages\/test-[^/*{}]+)\/\*\*)$/;

export function isSafeTestFileGlob(glob: string): boolean {
  // Oxlint reads `!src/**/*.test.ts` as every file but the tests.
  if (/^[!/]/.test(glob) || glob.includes("..") || isCatchAllSourceGlob(glob)) return false;
  return SAFE_TEST_FILE_GLOB_RE.test(glob);
}

/** Each package override's files, keyed as JSON, with the root's import bans and rules that its own stack lifts. */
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
  /** What is wrong with the end of each exception that is out of date, or has no real one. */
  readonly expiryProblems: readonly string[];
  readonly packageLifts: ReadonlyMap<string, ReadonlySet<string>>;
  /** The globs of `paths.scripts`. */
  readonly scripts: readonly string[];
} {
  const settings = asRecord(printedConfig["settings"]);
  const kitSettings = settings === undefined ? undefined : asRecord(settings["coding-kit"]);
  if (kitSettings === undefined) {
    return {
      managed: false,
      exceptions: [],
      invalidReasonCount: 0,
      expiryProblems: [],
      packageLifts: new Map(),
      scripts: [],
    };
  }
  const managed = kitSettings["managed"] === true;
  const packageLifts = extractPackageLifts(kitSettings);
  const scripts = asStringArray(kitSettings["scripts"]);
  const raw = kitSettings["exceptions"];
  if (!Array.isArray(raw)) {
    return { managed, exceptions: [], invalidReasonCount: 0, expiryProblems: [], packageLifts, scripts };
  }

  const result: CodingKitExceptionRecord[] = [];
  const expiryProblems: string[] = [];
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
    const problem = exceptionEndProblem(rec) ?? expiredProblem(rec);
    if (problem !== undefined) expiryProblems.push(`${exceptionPlace(files, rules)}: ${problem}`);
    result.push({ files, rules, reason: normalizedReason, isBan: rec["isBan"] === true });
  }
  return { managed, exceptions: result, invalidReasonCount, expiryProblems, packageLifts, scripts };
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** `lockedRules: ["my/rule"]` replaces the built-in list, so whatever it leaves out is off. */
function checkReplacedList(
  location: string,
  ruleName: string,
  option: string,
  options: Record<string, unknown>,
  builtIn: Iterable<string>,
  violations: string[],
): void {
  if (!Array.isArray(options[option])) return;
  const given = new Set(asStringArray(options[option]));
  const missing = [...builtIn].filter((item) => !given.has(item));
  if (missing.length === 0) return;
  const what = given.size === 0 ? "[]" : `[…]\` without ${missing.join(", ")}`;
  violations.push(`${location} weakens '${ruleName}' by setting \`${option}: ${what}${given.size === 0 ? "`" : ""}.`);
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

  const allowPaths = ruleName.startsWith("coding-kit/") ? asStringArray(opt["allowPaths"]) : [];
  // Each entry is a folder too: `src` allows what `src/**` does.
  if (
    allowPaths.some(
      (path) => isCatchAllSourceGlob(path) || isCatchAllSourceGlob(`${path.replace(/(?<!\/)\/+$/, "")}/**`),
    )
  ) {
    violations.push(`${location} weakens '${ruleName}' with catch-all \`allowPaths\`: ${allowPaths.join(", ")}.`);
  }

  if (ruleName === "coding-kit/no-sensitive-output") {
    checkReplacedList(location, ruleName, "sensitiveWords", opt, DEFAULT_SENSITIVE_WORDS, violations);
  } else if (ruleName === "coding-kit/disable-needs-reason") {
    checkReplacedList(location, ruleName, "lockedRules", opt, DEFAULT_LOCKED_RULES, violations);
    if (opt["today"] !== undefined) {
      violations.push(
        `${location} weakens '${ruleName}' by setting \`today\`: its clock stops, and no disable comment expires.`,
      );
    }
    const maxDays = opt["maxExpiryDays"];
    if (typeof maxDays === "number" && maxDays > MAX_EXCEPTION_WINDOW_DAYS) {
      violations.push(
        `${location} weakens '${ruleName}' by setting \`maxExpiryDays: ${String(maxDays)}\`: a temporary exception lasts at most ${String(MAX_EXCEPTION_WINDOW_DAYS)} days.`,
      );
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

/** How the reason of an ignore pattern names its rules. */
const EVERY_RULE = canonicalizeOxlintRuleName("*");

/** The files that the kit leaves out itself: `apps/web/next-env.d.ts` for Next.js in `apps/web`. */
const KIT_IGNORES = ["**/node_modules/**", ...Object.values(layerSpecs).flatMap(({ generated }) => generated ?? [])];

/** An ignore pattern reads as a line of a `.gitignore`: `src/core` leaves out the folder, and `core` each one by that name. */
function isIgnoredBy(path: string, pattern: string): boolean {
  const glob = pattern.replace(/^\.?\//, "").replace(/(?<!\/)\/+$/, "");
  const anywhere = pattern.includes("/") ? glob : `**/${glob}`;
  return posix.matchesGlob(path, anywhere) || posix.matchesGlob(path, `${anywhere}/**`);
}

function checkEffectiveIgnorePatterns(
  root: Record<string, unknown>,
  exceptions: readonly CodingKitExceptionRecord[],
  violations: string[],
): void {
  // `!src/routes/**` leaves nothing out.
  const patterns = asStringArray(root["ignorePatterns"]).filter((pattern) => !pattern.startsWith("!"));
  const linted = patterns.filter((pattern) => matchesLintedFile(pattern));
  const reasoned = new Set(exceptions.filter(({ rules }) => rules.includes(EVERY_RULE)).flatMap(({ files }) => files));
  const narrow = linted.filter((pattern) => !isCatchAllSourceGlob(pattern));
  const skipped = SAMPLE_PROD_PATHS.filter((path) => narrow.some((pattern) => isIgnoredBy(path, pattern)));
  if (skipped.length >= 2) {
    violations.push(
      `Effective Oxlint \`ignorePatterns\` together skip production code, such as ${skipped.join(" and ")}. Leave out only what a tool generates.`,
    );
  }
  for (const pattern of narrow) {
    if (ignoresWholePackage(pattern)) {
      violations.push(
        `Effective Oxlint \`ignorePatterns\` contains '${pattern}', which leaves out a whole package. Name the folder in it that a tool generates, such as \`packages/api/src/generated/**\`.`,
      );
      continue;
    }
    if (reasoned.has(pattern) || KIT_IGNORES.some((own) => pattern === own || pattern.endsWith(`/${own}`))) continue;
    violations.push(
      `Effective Oxlint \`ignorePatterns\` contains '${pattern}' without a declared reason. Use \`ignorePatterns: [{ files, reason }]\` of defineCodingKitConfig().`,
    );
  }
  for (const pattern of linted) {
    if (isCatchAllSourceGlob(pattern)) {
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

/** How many entries of the root's `paths` or `policies` an override of the same rule leaves out. */
export function droppedEntries(root: unknown, override: unknown, key: string): number {
  const entries = (value: unknown): readonly string[] => {
    const list = Array.isArray(value) ? asRecord(value[1])?.[key] : undefined;
    return Array.isArray(list) ? list.map((entry) => JSON.stringify(entry)) : [];
  };
  const kept = new Set(entries(override));
  return entries(root).filter((entry) => !kept.has(entry)).length;
}

/** `allowLiterals` lets one text of a secret pass, so it needs a reason, and never holds for a whole source tree. */
function checkAllowLiterals(where: string, value: unknown, hasReason: boolean, files: readonly string[]): string[] {
  const rule = "coding-kit/no-plain-secret-compare";
  if (!Array.isArray(value) || asStringArray(asRecord(value[1])?.["allowLiterals"]).length === 0) return [];
  const violations: string[] = [];
  if (files.some((glob) => isCatchAllSourceGlob(glob))) {
    violations.push(`${where} weakens '${rule}' with \`allowLiterals\` over a catch-all source glob.`);
  }
  if (!hasReason) {
    violations.push(
      `${where} sets \`allowLiterals\` on '${rule}' without a declared override({ files, rules, reason }) exception.`,
    );
  }
  return violations;
}

/** An override replaces a rule's options, so a shorter list of bans opens what the root closes. */
function checkReplacedBans(
  where: string,
  rules: Record<string, unknown>,
  rootRules: Record<string, unknown> | undefined,
  lifted: ReadonlySet<string> | undefined,
  hasException: (rule: string) => boolean,
): string[] {
  const violations: string[] = [];
  const rootPaths = extractRestrictedImportPathNames(rootRules?.["eslint/no-restricted-imports"]);
  if (rootPaths.size > 0 && "eslint/no-restricted-imports" in rules) {
    const ovImportRule = rules["eslint/no-restricted-imports"];
    if (isRuleEnabledError(ovImportRule)) {
      const ovPaths = extractRestrictedImportPathNames(ovImportRule);
      const missingPaths = [...rootPaths].filter((p) => !ovPaths.has(p) && lifted?.has(p) !== true);
      if (missingPaths.length > 0 && !hasException("eslint/no-restricted-imports")) {
        violations.push(
          `${where} replaces 'eslint/no-restricted-imports' without preserving ${String(missingPaths.length)} root restricted import path(s) (e.g. '${missingPaths[0] ?? ""}'). Use boundaries(), coreOnlyImports(), or domainPurity() for additive restrictions.`,
        );
      }
    }
  }

  for (const [rule, key] of BOUNDARY_LISTS) {
    if (!isRuleEnabledError(rules[rule]) || lifted?.has(rule) === true || hasException(rule)) continue;
    const dropped = droppedEntries(rootRules?.[rule], rules[rule], key);
    if (dropped === 0) continue;
    violations.push(
      `${where} replaces '${rule}' without ${String(dropped)} of the root's \`${key}\`. Use boundaries() or domainPurity(), which add to them.`,
    );
  }
  return violations;
}

/** How many entries of a list such as `["error", { name: "fetch" }]` another one leaves out. */
function droppedBans(own: unknown, override: unknown): number {
  const entries = (value: unknown): readonly string[] =>
    Array.isArray(value) ? value.slice(1).map((entry) => JSON.stringify(entry)) : [];
  const kept = new Set(entries(override));
  return entries(own).filter((entry) => !kept.has(entry)).length;
}

/** The folders and the file that a glob names, with an `a` for each star: `orders/` and `a.service.ts`. */
function namesIn(glob: string): { readonly folders: readonly string[]; readonly file: string } {
  const parts = glob.replace(/^!?(?:\.\/)?/, "").split("/");
  const file = parts.pop() ?? "";
  const named = parts.filter((part) => !/^\*+$/.test(part)).map((part) => part.replaceAll(/[*?]/g, "a"));
  return {
    folders: [...named, named.join("/")].filter((folder) => folder !== "").map((folder) => `${folder}/`),
    file: file.replaceAll(/[*?]+/g, "a"),
  };
}

/**
 * Files that `glob` holds: `src/domain/a.ts`, `src/domain/a/a.ts` and deeper ones for `src/domain/**`. The names in
 * `other` stand in them too, so that `**\/orders/**` and `**\/*.service.ts` find theirs.
 */
function samplesOf(glob: string, other: readonly string[]): readonly string[] {
  const names = other
    .filter((one) => !isSafeTestFileGlob(one))
    .flatMap(expandSimpleBraces)
    .map(namesIn);
  const folders = ["", "a/", "a/a/", "a/a/a/", ...names.flatMap((name) => name.folders)];
  const files = ["a.ts", "a.tsx", ...names.map(({ file }) => file)].filter((file) =>
    LINTED_EXTENSIONS.some((extension) => file.endsWith(`.${extension}`)),
  );
  return expandSimpleBraces(glob.replace(/^\.\//, "")).flatMap((variant) => {
    const whole = variant.replace(/\*\*$/, "**/*");
    const last = whole.slice(whole.lastIndexOf("/") + 1);
    const around = whole.slice(0, whole.length - last.length);
    return folders.flatMap((folder) =>
      [last.replaceAll(/[*?]/g, "a"), ...files.filter((file) => posix.matchesGlob(file, last))].flatMap((file) => {
        const path = `${around.replaceAll("**/", folder).replaceAll(/[*?]/g, "a")}${file}`;
        return /\.\w+$/.test(path) ? [path] : [];
      }),
    );
  });
}

/** Whether one of an override's globs matches a file. Oxlint reads `*.ts` in every folder, and `!src/a/**` as all but that. */
function holdsFile(globs: readonly string[], path: string): boolean {
  return globs.some((glob) => {
    if (glob.startsWith("!")) return !holdsFile([glob.slice(1)], path);
    return expandSimpleBraces(glob.replace(/^\.\//, "")).some((variant) =>
      posix.matchesGlob(path, variant.includes("/") ? variant : `**/${variant}`),
    );
  });
}

/** Finds the later overrides that set the bans of `domainPurity()` again, for some of its files, with fewer entries. */
function checkOwnBans(
  overrides: readonly unknown[],
  exceptions: readonly CodingKitExceptionRecord[],
  violations: string[],
): void {
  const parsed = overrides.map((item) => {
    const entry = asRecord(item);
    return {
      files: asStringArray(entry?.["files"]),
      excludeFiles: asStringArray(entry?.["excludeFiles"]),
      rules: asCanonicalRules(entry?.["rules"]) ?? {},
    };
  });
  const own = new Map<number, CodingKitExceptionRecord>();
  for (const record of exceptions.filter(({ isBan }) => isBan === true)) {
    const at = parsed.findIndex(
      ({ files, rules }, i) =>
        !own.has(i) &&
        sameStringList(files, record.files) &&
        record.rules.every((rule) => isRuleEnabledError(rules[rule])),
    );
    if (at >= 0) own.set(at, record);
  }
  for (const [at, record] of own) {
    for (const [i, { files, excludeFiles, rules }] of parsed.entries()) {
      const isInside = files.some((file) =>
        record.files.some((glob) => file === glob || posix.matchesGlob(file, glob)),
      );
      // `src/**` holds the files of `src/domain/**` too, and its list replaces theirs.
      const samples = record.files.flatMap((glob) => samplesOf(glob, files));
      const isAround = samples.some((path) => holdsFile(files, path) && !holdsFile(excludeFiles, path));
      if (i <= at || own.has(i) || !(isInside || isAround)) continue;
      // A reason for a whole source tree says nothing about the domain in it.
      const isTree = files.some((glob) => isCatchAllSourceGlob(glob));
      for (const rule of record.rules) {
        const isDeclared =
          !isTree &&
          exceptions.some((ex) => ex.isBan !== true && sameStringList(ex.files, files) && ex.rules.includes(rule));
        const dropped = isRuleEnabledError(rules[rule]) ? droppedBans(parsed[at]?.rules[rule], rules[rule]) : 0;
        if (dropped === 0 || isDeclared) continue;
        violations.push(
          `overrides[${String(i)}] (${files.join(", ")}) replaces '${rule}' without ${String(dropped)} of the bans of domainPurity() for ${record.files.join(", ")}. Put it before domainPurity(), keep the bans, or say why for the files that need it in override({ files, rules, reason }).`,
        );
      }
    }
  }
}

function checkEffectiveOverrides(
  overrides: readonly unknown[],
  exceptions: readonly CodingKitExceptionRecord[],
  required: ReadonlySet<string>,
  rootRules: Record<string, unknown> | undefined,
  packageLifts: ReadonlyMap<string, ReadonlySet<string>>,
  scripts: readonly string[],
  violations: string[],
): void {
  for (let idx = 0; idx < overrides.length; idx += 1) {
    const entry = asRecord(overrides[idx]);
    if (entry === undefined) continue;
    const files = asStringArray(entry["files"]);
    const rules = asCanonicalRules(entry["rules"]);
    if (rules === undefined) continue;
    const lifted = packageLifts.get(JSON.stringify(files));
    const where = `overrides[${String(idx)}] (${files.join(", ")})`;
    const hasException = (rule: string): boolean =>
      exceptions.some((ex) => ex.isBan !== true && sameStringList(ex.files, files) && ex.rules.includes(rule));

    violations.push(...checkReplacedBans(where, rules, rootRules, lifted, hasException));

    const isTestOverride = files.length > 0 && files.every((glob) => isSafeTestFileGlob(glob));
    const isScriptOverride = sameStringList(files, SCRIPT_FILES);
    const hasCatchAllGlob = files.some((glob) => isCatchAllSourceGlob(glob));
    // `!apps/web/**` holds every file but those.
    const hasWholePackage = files.some(
      (glob) =>
        glob.startsWith("!") ||
        (isWholePackageGlob(glob) &&
          !isSafeTestFileGlob(glob) &&
          !(scripts.includes(glob) && isScriptPackageGlob(glob))),
    );
    const isTooBroadFor = (rule: string): boolean =>
      LOCKED_SET.has(rule)
        ? hasCatchAllGlob || hasWholePackage
        : hasCatchAllGlob && (rule.startsWith("coding-kit/") || BOUNDARY_RULES.has(rule));

    for (const [ruleName, value] of Object.entries(rules)) {
      checkSecurityRuleOptions(where, ruleName, value, violations, false);
      if (ruleName === "coding-kit/no-plain-secret-compare") {
        violations.push(...checkAllowLiterals(where, value, hasException(ruleName), files));
      }
      if (!isRuleDisabledOrWarned(value)) continue;
      if (isTestOverride && BUILTIN_TEST_LIFTED_RULES.has(ruleName)) continue;
      if (isScriptOverride && SCRIPT_LIFTED_RULES.includes(ruleName)) continue;
      if (lifted?.has(ruleName) === true && !LOCKED_SET.has(ruleName)) continue;

      if (isTooBroadFor(ruleName)) {
        violations.push(
          `${where} weakens '${ruleName}' over a catch-all source glob; narrow the override to specific boundary files, or name a package of scripts, such as \`packages/scripts/**\`, in \`paths.scripts\`.`,
        );
        continue;
      }

      if (hasException(ruleName)) continue;

      if (LOCKED_SET.has(ruleName)) {
        violations.push(
          `${where} disables or downgrades locked rule '${ruleName}' without a declared override() reason.`,
        );
      } else if (ruleName.startsWith("coding-kit/") || BOUNDARY_RULES.has(ruleName) || required.has(ruleName)) {
        violations.push(
          `${where} weakens '${ruleName}' without a declared override({ files, rules, reason }) in settings["coding-kit"].exceptions.`,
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
  const { managed, exceptions, invalidReasonCount, expiryProblems, packageLifts, scripts } = extractKitSettings(root);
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

  for (const problem of expiryProblems) {
    violations.push(`settings["coding-kit"].exceptions ${problem}`);
  }

  checkEffectiveJsPlugins(root, expectedPluginSpecifier, violations);
  checkEffectiveIgnorePatterns(root, exceptions, violations);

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
      } else if (ruleName.startsWith("coding-kit/") || BOUNDARY_RULES.has(ruleName) || required.has(ruleName)) {
        violations.push(
          `Root config disables or downgrades '${ruleName}'. Use defineCodingKitConfig() with a scoped override({ files, rules, reason }) instead.`,
        );
      }
    }
  }

  const overrides = root["overrides"];
  if (Array.isArray(overrides)) {
    checkEffectiveOverrides(overrides, exceptions, required, rootRules, packageLifts, scripts, violations);
    checkOwnBans(overrides, exceptions, violations);
  }

  return {
    ok: violations.length === 0,
    violations,
    exceptionCount: exceptions.length,
  };
}
