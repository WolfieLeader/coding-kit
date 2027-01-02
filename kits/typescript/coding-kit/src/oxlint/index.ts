import type { DummyRuleMap, ExternalPluginEntry, OxlintConfig, OxlintOverride, RuleCategories } from "oxlint";

import type { ImportBoundaryPolicy } from "../plugin/rules/import-boundaries.ts";
import { oxlintDecisions, pendingOxlintPlugins } from "./decisions.ts";
import { DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS, effectDiagnostics, effectPluginConfig } from "./effect-diagnostics.ts";
import {
  checkEffectiveConfig,
  isCatchAllSourceGlob,
  isSafeTestFileGlob,
  LOCKED_KIT_RULES,
  SCRIPT_FILES,
  SCRIPT_LIFTED_RULES,
  droppedEntries,
} from "./effective-config.ts";
import { layerSpecs } from "./layers.ts";
import { picks } from "./picks.ts";
import {
  boundaryPolicySymbol,
  getBoundaryPolicy,
  getOverrideReason,
  MIN_OVERRIDE_REASON_LENGTH,
  normalizeMeaningfulReason,
  overrideReason,
  temporaryException,
} from "./reason.ts";
import { canonicalizeOxlintRuleName } from "./rule-names.ts";
import { assertNoLegacyKeys, packageFolder, resolveStack } from "./stack.ts";
import type { CodingKitNativeModules, ResolvedStack, StackChoices } from "./stack.ts";
import { checkedExceptionEnd, exceptionPlace, expiredProblem } from "./temporary-exception.ts";
import type {
  BanSpec,
  BuiltinOxlintPlugin,
  ChoiceSpec,
  CodingKitConfigOptions,
  CodingKitExceptionRecord,
  CodingKitPaths,
  DecisionLayerName,
  OxlintPluginKey,
  OverrideInput,
  ReasonedIgnore,
  ReasonedOverride,
  RuleDecision,
  TemporaryException,
} from "./types.ts";

export { boundaries, coreOnlyImports, domainPurity } from "./boundaries.ts";
export type { BoundaryRule, CoreOnlyImportsOptions, DomainPurityOptions } from "./boundaries.ts";
export {
  checkEffectiveConfig,
  DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS,
  effectDiagnostics,
  effectPluginConfig,
  layerSpecs,
  LOCKED_KIT_RULES,
  oxlintDecisions,
  pendingOxlintPlugins,
  picks,
};
export type { EffectiveConfigCheckOptions, EffectiveConfigCheckResult } from "./effective-config.ts";
export type {
  CodingKitFramework,
  CodingKitFrontend,
  CodingKitKind,
  CodingKitNativeModules,
  CodingKitRuntime,
  CodingKitSchema,
  CodingKitServer,
  CodingKitStack,
  CodingKitStyle,
} from "./stack.ts";

export type {
  AllOxlintDecisions,
  BanSpec,
  BuiltinOxlintPlugin,
  ChoiceSpec,
  CodingKitConfigOptions,
  CodingKitExceptionRecord,
  CodingKitPackage,
  CodingKitPaths,
  DecisionLayerName,
  DisabledEffectDiagnostic,
  DisabledRuleDecision,
  EffectDiagnosticDecision,
  EffectLanguageServicePluginConfig,
  EffectPluginConfigOptions,
  EnabledEffectDiagnostic,
  EnabledRuleDecision,
  ImportTarget,
  LayerSpec,
  OverrideInput,
  OxlintPluginKey,
  PendingPluginDecision,
  PickSpec,
  PluginRuleDecisions,
  ReasonedIgnore,
  ReasonedOverride,
  RuleArgDecision,
  RuleDecision,
  RuleOptionDecision,
  TemporaryException,
} from "./types.ts";

export const TEST_FILES: readonly string[] = [
  "**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
  "**/__tests__/**",
  "**/tests/**",
  "**/__mocks__/**",
  "playwright/**",
  "apps/*/playwright/**",
  "e2e/**",
  "apps/*/e2e/**",
  "packages/*/e2e/**",
  "e2e-tests/**",
  "apps/e2e/**",
  "packages/e2e/**",
  "packages/e2e-tests/**",
  "packages/e2e_tests/**",
  "test-utils/**",
  "apps/*/test-utils/**",
  "packages/*/test-utils/**",
];

const ALL_CATEGORIES_OFF: RuleCategories = {
  correctness: "off",
  suspicious: "off",
  pedantic: "off",
  perf: "off",
  style: "off",
  restriction: "off",
  nursery: "off",
};

const DEFAULT_PLUGIN_SPECIFIER = "coding-kit/plugin";
const REGEXP_PLUGIN_SPECIFIER = "eslint-plugin-regexp";
const MIN_REASON_LENGTH = MIN_OVERRIDE_REASON_LENGTH;

/**
 * The kit rule that `name` set to `value` would change, if any. Oxlint resolves an unprefixed name to whichever
 * plugin has that rule (`rules-of-hooks` is `react/rules-of-hooks`), so it matches every kit rule of that name.
 */
function changedKitRule(kitRules: ReadonlyMap<string, string>, name: string, value: unknown): boolean {
  const json = JSON.stringify(value);
  const differs = (canonical: string): boolean => kitRules.has(canonical) && kitRules.get(canonical) !== json;
  if (name.includes("/")) return differs(canonicalizeOxlintRuleName(name));
  return [...kitRules.keys()].some((kitName) => kitName.endsWith(`/${name}`) && differs(kitName));
}

const RULE_IMPORTS = "eslint/no-restricted-imports";
const RULE_GLOBALS = "eslint/no-restricted-globals";
const RULE_PROPERTIES = "eslint/no-restricted-properties";
// Bans on some of a module's names: Oxlint's `importNames` would also reject every namespace import of the module.
const RULE_IMPORT_NAMES = "coding-kit/no-restricted-import-names";
const RULE_MODULE_STATE = "coding-kit/no-module-state";

const SERVER_LAYERS: ReadonlySet<DecisionLayerName> = new Set<DecisionLayerName>([
  "node",
  "bun",
  "cloudflare-workers",
  "service",
  "tanstack-start",
  "nextjs",
  "astro",
  "nuxt",
  "sveltekit",
]);

const KIT_BASE_ALWAYS_RULES: readonly string[] = [
  "coding-kit/require-catch-binding",
  "coding-kit/disable-needs-reason",
  "coding-kit/no-invisible-characters",
  "coding-kit/no-case-mismatched-compare",
  "coding-kit/no-write-only-collection",
  "coding-kit/no-constant-lookup",
  "coding-kit/no-confusable-identifiers",
  "coding-kit/no-unconditional-self-recursion",
  "coding-kit/no-tls-verify-off",
  "coding-kit/no-weak-crypto",
  "coding-kit/no-shell-exec",
  "coding-kit/no-boolean-sort-comparator",
  "coding-kit/no-identical-branches",
];

const KIT_BASE_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/safe-file-mode",
  "coding-kit/no-plain-secret-compare",
  // A test runs in one zone, which it sets or shares with the code that it asks.
  "coding-kit/no-local-date-string",
  "coding-kit/no-junk-drawer-folders",
  "coding-kit/bounded-decompress",
  "coding-kit/no-json-parse-cast",
  "coding-kit/safe-redirect",
  "coding-kit/no-dynamic-regexp",
  "coding-kit/require-fetch-deadline",
  "coding-kit/no-module-state",
  "coding-kit/structured-logs",
  "coding-kit/no-leaked-interval",
  "coding-kit/no-unguarded-throwing-builtin",
  "coding-kit/prefer-zod-validate",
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
];

const KIT_BASE_TEST_ONLY_RULES: readonly string[] = [
  "coding-kit/no-unfailable-test",
  "coding-kit/no-real-time-wait-in-tests",
  "coding-kit/no-leaky-test-globals",
  "coding-kit/slow-test-reason",
  "coding-kit/no-mocked-api-in-journeys",
];

const KIT_BACKEND_RULES: readonly string[] = ["coding-kit/drizzle-sql-traps", "coding-kit/drizzle-column-types"];

const KIT_BACKEND_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/drizzle-write-needs-where",
  "coding-kit/drizzle-no-outer-db-in-tx",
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
  // Connect servers here; the framework server functions come in through their own lists.
  "coding-kit/require-server-input-validation",
];

const KIT_SERVICE_PROCESS_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/shutdown-handles-sigterm",
  "coding-kit/no-blocking-kdf",
  "coding-kit/no-cwd-relative-read",
];

const KIT_EFFECT_RULES: readonly string[] = ["coding-kit/try-holds-only-io"];

const KIT_EFFECT_PROD_ONLY_RULES: readonly string[] = ["coding-kit/effect-error-channel"];

const KIT_REACT_RULES: readonly string[] = [
  "coding-kit/react-effect-discipline",
  // An Expo app has a web page too, whose `+html.tsx` sets the viewport.
  "coding-kit/no-zoom-lock",
];

const KIT_REACT_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/no-static-element-id",
  "coding-kit/no-pending-disabled",
  "coding-kit/react-no-leaked-render",
  "coding-kit/use-tanstack-query-stable-client",
  "coding-kit/no-tanstack-query-void-query-fn",
];

const KIT_TANSTACK_START_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/throw-route-answers",
  "coding-kit/create-route-property-order",
  "coding-kit/require-server-input-validation",
];
const KIT_NEXTJS_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/throw-route-answers",
  "coding-kit/require-server-input-validation",
  "coding-kit/nextjs-security",
];
const KIT_NUXT_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/throw-route-answers",
  "coding-kit/require-server-input-validation",
  "coding-kit/nuxt-security",
];
const KIT_SVELTE_RULES: readonly string[] = ["coding-kit/svelte-runes"];
const KIT_SVELTEKIT_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/throw-route-answers",
  "coding-kit/require-server-input-validation",
  "coding-kit/sveltekit-security",
];
const KIT_WEBAPP_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/design-system-footguns",
  "coding-kit/require-image-dimensions",
];
const KIT_BROWSER_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/no-dynamic-member-write",
  "coding-kit/no-raw-html-sinks",
  "coding-kit/no-public-env-secret",
];
const KIT_REACT_NATIVE_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/react-native-security",
  "coding-kit/react-native-footguns",
  // Expo writes each `EXPO_PUBLIC_*` value into the app.
  "coding-kit/no-public-env-secret",
];
const KIT_EFFECT_UI_PROD_ONLY_RULES: readonly string[] = ["coding-kit/effect-ui-security"];

/** Configurable opt-in rules shipped in `coding-kit/plugin` for explicit activation per project. */
export const OPT_IN_KIT_RULES: readonly string[] = [
  // On once `paths.schemaBoundary` says where a project keeps its hand-written checks.
  "coding-kit/no-type-predicates",
  "coding-kit/no-redacted-value",
  "coding-kit/no-append-only-writes",
  "coding-kit/database-clock",
  "coding-kit/no-query-in-loop",
  "coding-kit/schema-table-exports",
  "coding-kit/deep-module-boundaries",
  "coding-kit/no-inline-styles",
  "coding-kit/no-raw-colors",
  "coding-kit/no-arbitrary-values",
  "coding-kit/require-openapi-routes",
  "coding-kit/prefer-lookup-object",
  "coding-kit/require-route-security-test",
  "coding-kit/import-boundaries",
  "coding-kit/reuse-intl",
  "coding-kit/isolate-names",
  "coding-kit/no-pooled-session-state",
];

// Not regexp/no-invalid-regexp, no-empty-character-class or no-useless-backreference: the base layer turns on
// Oxlint's own rules of those names.
const REGEXP_RULES: readonly string[] = [
  "regexp/no-super-linear-backtracking",
  "regexp/no-super-linear-move",
  "regexp/no-empty-alternative",
  "regexp/no-useless-quantifier",
  "regexp/no-dupe-characters-character-class",
  "regexp/no-misleading-capturing-group",
  "regexp/no-obscure-range",
  "regexp/no-contradiction-with-assertion",
  "regexp/no-empty-capturing-group",
  "regexp/no-empty-lookarounds-assertion",
  "regexp/no-potentially-useless-backreference",
  "regexp/no-zero-quantifier",
  "regexp/strict",
];

const PLUGIN_KEY_TO_NAME: Readonly<Record<OxlintPluginKey, BuiltinOxlintPlugin>> = {
  eslint: "eslint",
  import: "import",
  jest: "jest",
  jsdoc: "jsdoc",
  jsx_a11y: "jsx-a11y",
  nextjs: "nextjs",
  node: "node",
  oxc: "oxc",
  promise: "promise",
  react: "react",
  react_perf: "react-perf",
  typescript: "typescript",
  unicorn: "unicorn",
  vitest: "vitest",
  vue: "vue",
};

const BUILTIN_PLUGINS: ReadonlyMap<string, BuiltinOxlintPlugin> = new Map(
  Object.values(PLUGIN_KEY_TO_NAME).map((name) => [name, name]),
);

function asBuiltinOxlintPlugin(value: string): BuiltinOxlintPlugin | undefined {
  return BUILTIN_PLUGINS.get(value);
}

const OXLINT_PLUGIN_KEYS: readonly OxlintPluginKey[] = [
  "eslint",
  "import",
  "jest",
  "jsdoc",
  "jsx_a11y",
  "nextjs",
  "node",
  "oxc",
  "promise",
  "react",
  "react_perf",
  "typescript",
  "unicorn",
  "vitest",
  "vue",
];

function configPluginName(plugin: OxlintPluginKey): BuiltinOxlintPlugin {
  return PLUGIN_KEY_TO_NAME[plugin];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function banMessage(ban: BanSpec): string {
  return `Use ${ban.use}. ${ban.why}`;
}

function collectBans(
  layers: readonly DecisionLayerName[],
  includeGlobalPicks: boolean,
  choices: StackChoices,
): BanSpec[] {
  const result: BanSpec[] = [];
  const layerSet = new Set<DecisionLayerName>(layers);

  for (const layerName of layers) {
    const own = layerSpecs[layerName].bans ?? [];
    result.push(...own.filter((ban) => ban.exceptLayers?.some((l) => layerSet.has(l)) !== true));
  }

  for (const pick of picks) {
    const pickLayers = pick.layers;
    const matches =
      pickLayers === undefined || pickLayers.length === 0
        ? includeGlobalPicks
        : pickLayers.some((l) => layerSet.has(l));
    if (!matches || pick.exceptLayers?.some((l) => layerSet.has(l)) === true) continue;

    const picked = pick.choose === undefined ? undefined : choices[pick.choose];
    const choiceEntries: [string, ChoiceSpec][] = Object.entries(pick.choices ?? {});
    const chosen = choiceEntries.find(([key]) => key === picked)?.[1];
    const use = chosen?.use ?? pick.use;
    const why = chosen?.why ?? pick.why;

    for (const importSpec of pick.imports ?? []) {
      result.push({ import: importSpec, use, why });
    }
    if (picked === undefined) continue;
    for (const [key, choice] of choiceEntries) {
      if (key === picked) continue;
      for (const target of choice.imports ?? []) {
        result.push({ ...target, use, why });
      }
    }
    for (const ban of chosen?.bans ?? []) {
      if (ban.layers === undefined || ban.layers.some((l) => layerSet.has(l))) {
        result.push(ban);
      }
    }
  }

  return result;
}

function buildImportBanRuleValue(bans: readonly BanSpec[]): DummyRuleMap[string] {
  const paths: Record<string, unknown>[] = [];
  const patterns: Record<string, unknown>[] = [];
  const seenPaths = new Set<string>();
  const seenPatterns = new Set<string>();

  for (const ban of bans) {
    if (ban.import === undefined || ban.names !== undefined) continue;
    const message = banMessage(ban);

    if (ban.import.endsWith("*")) {
      const regex = `^${escapeRegex(ban.import.slice(0, -1))}`;
      if (seenPatterns.has(regex)) continue;
      seenPatterns.add(regex);
      patterns.push({ regex, message });
      continue;
    }

    if (seenPaths.has(ban.import)) continue;
    seenPaths.add(ban.import);
    paths.push({ name: ban.import, message });
  }

  const options: Record<string, unknown> = {};
  if (paths.length > 0) options["paths"] = paths;
  if (patterns.length > 0) options["patterns"] = patterns;

  return ["error", options];
}

/** The bans on some of a module's names, or undefined when there are none. */
function buildImportNameBanRuleValue(bans: readonly BanSpec[]): DummyRuleMap[string] | undefined {
  const paths: { name: string; importNames: string[]; message: string }[] = [];
  const seen = new Set<string>();
  for (const ban of bans) {
    if (ban.import === undefined || ban.names === undefined) continue;
    const key = `${ban.import}::${ban.names.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    paths.push({ name: ban.import, importNames: [...ban.names], message: banMessage(ban) });
  }
  return paths.length === 0 ? undefined : ["error", { paths }];
}

/** A layer after `base` says better what to use on its runtime, so the last ban of a property wins. */
function buildPropertyBanRuleValue(bans: readonly BanSpec[]): DummyRuleMap[string] {
  const entries = new Map<string, Record<string, unknown>>();

  for (const ban of bans) {
    if (ban.property === undefined) continue;
    const dot = ban.property.indexOf(".");
    const object = dot >= 0 ? ban.property.slice(0, dot) : ban.property;
    const property = dot >= 0 ? ban.property.slice(dot + 1) : "";
    entries.set(ban.property, { object, property, message: banMessage(ban) });
  }

  return ["error", ...entries.values()];
}

function decisionRuleValue(decision: RuleDecision): DummyRuleMap[string] {
  if ("off" in decision) return "off";
  const args = decision.args ?? [];
  const options = decision.options;
  const hasOptions = options !== undefined && Object.keys(options).length > 0;

  if (args.length === 0 && !hasOptions) {
    return "error";
  }

  const tuple: ["error", ...unknown[]] = ["error"];
  for (const arg of args) {
    tuple.push(arg.value);
  }

  if (hasOptions) {
    const optionMap: Record<string, unknown> = {};
    for (const [key, opt] of Object.entries(options)) {
      optionMap[key] = opt.value;
    }
    tuple.push(optionMap);
  }

  return tuple;
}

function addKitRulesForLayers(
  layers: ReadonlySet<DecisionLayerName>,
  nativeModules: CodingKitNativeModules | undefined,
  rules: DummyRuleMap,
  prodOnlyRules: Set<string>,
  testOnlyRules: Set<string>,
): boolean {
  let usesKit = false;

  if (layers.has("base")) {
    usesKit = true;
    for (const name of KIT_BASE_ALWAYS_RULES) {
      rules[name] = "error";
    }
    for (const name of KIT_BASE_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
    for (const name of KIT_BASE_TEST_ONLY_RULES) {
      testOnlyRules.add(name);
    }
  }

  // CLI tools intentionally write to stdout/stderr via console.*; keep interpolated
  // structured-logger checks active while permitting console output.
  if (layers.has("cli")) {
    usesKit = true;
    rules["coding-kit/structured-logs"] = ["error", { allowConsole: true }];
    prodOnlyRules.add("coding-kit/structured-logs");
  }

  // Cloudflare Workers Logs ingests single-object JSON console calls natively; let
  // `coding-kit/structured-logs` enforce single-object structure + secret redaction as sole owner.
  if (layers.has("cloudflare-workers")) {
    // A socket made at module scope is tied to the first request that uses it.
    rules[RULE_MODULE_STATE] = ["error", { socketClients: true }];
    prodOnlyRules.add(RULE_MODULE_STATE);
    if (!layers.has("cli")) {
      rules["coding-kit/structured-logs"] = ["error", { allowStructuredConsole: true }];
      prodOnlyRules.add("coding-kit/structured-logs");
      rules["eslint/no-console"] = "off";
    }
  }

  // TanStack Start and Next.js have server functions, so they render on a server also where `runtime` names a browser only.
  if (
    (["service", "node", "bun", "cloudflare-workers", "tanstack-start", "nextjs"] as const).some((l) => layers.has(l))
  ) {
    usesKit = true;
    for (const name of KIT_BACKEND_RULES) {
      rules[name] = "error";
    }
    for (const name of KIT_BACKEND_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
    rules["coding-kit/require-fetch-deadline"] = ["error", { requireManualRedirect: true }];
    prodOnlyRules.add("coding-kit/require-fetch-deadline");
  }

  // One page load or app on a phone has one user, so state at module scope is shared with nobody. A framework renders on a server,
  // and a server-rendered app may import a library.
  const runsOnServer = [...SERVER_LAYERS].some((layer) => layers.has(layer));
  if (runsOnServer) {
    // Said again for a package, whose root may be browser-only.
    rules[RULE_MODULE_STATE] ??= "error";
    prodOnlyRules.add(RULE_MODULE_STATE);
  } else if ((layers.has("browser") || layers.has("react-native")) && !layers.has("library")) {
    if (layers.has("base")) delete rules[RULE_MODULE_STATE];
    else rules[RULE_MODULE_STATE] = "off";
    prodOnlyRules.delete(RULE_MODULE_STATE);
  }

  // Code built from strings at run time (zod's `z.compile()`, Drizzle's `jit: true`): Workers refuse it,
  // and `bun compile` interprets it. After the backend rules, which set the Drizzle rule without options.
  if (layers.has("cloudflare-workers") || layers.has("bun-compile")) {
    usesKit = true;
    rules["coding-kit/prefer-zod-validate"] = ["error", { disallowCompile: true }];
    prodOnlyRules.add("coding-kit/prefer-zod-validate");
    rules["coding-kit/drizzle-sql-traps"] = ["error", { disallowJit: true }];
  }

  // On Node and Bun, a drizzle-orm/postgres client without `ssl` takes its TLS mode from the connection string.
  if (layers.has("node") || layers.has("bun")) {
    rules["coding-kit/no-tls-verify-off"] = ["error", { drizzleExplicitSsl: true }];
  }

  if (layers.has("service") && (layers.has("node") || layers.has("bun"))) {
    usesKit = true;
    for (const name of KIT_SERVICE_PROCESS_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  // `style: "plain"` bans `effect`, so its rules would find nothing there.
  if (layers.has("effect")) {
    usesKit = true;
    for (const name of KIT_EFFECT_RULES) {
      rules[name] = "error";
    }
    for (const name of KIT_EFFECT_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("react")) {
    usesKit = true;
    for (const name of KIT_REACT_RULES) {
      rules[name] = "error";
    }
    for (const name of KIT_REACT_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("tanstack-start")) {
    usesKit = true;
    for (const name of KIT_TANSTACK_START_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
    // TanStack Router/Start intentionally throws Redirect and NotFoundError values from loaders/beforeLoad.
    rules["typescript/only-throw-error"] = [
      "error",
      {
        allow: [
          { from: "package", package: "@tanstack/router-core", name: ["Redirect", "NotFoundError"] },
          { from: "package", package: "@tanstack/react-router", name: ["Redirect", "NotFoundError"] },
        ],
      },
    ];
  }

  if (layers.has("nextjs")) {
    usesKit = true;
    for (const name of KIT_NEXTJS_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("astro")) {
    usesKit = true;
    // Astro inlines `import.meta.env` values into the build; `astro:env` is its typed config module.
    rules["coding-kit/env-only-in-config"] = ["error", { astro: true }];
    prodOnlyRules.add("coding-kit/env-only-in-config");
    // Actions are public endpoints, checked by the same rule as TanStack Start and Next.js server functions.
    rules["coding-kit/require-server-input-validation"] = "error";
    prodOnlyRules.add("coding-kit/require-server-input-validation");
    // Path-matched access checks in middleware, and the CSRF and host checks in astro.config.
    rules["coding-kit/astro-security"] = "error";
    prodOnlyRules.add("coding-kit/astro-security");
    // A page's `<script>` runs in the browser even when no island does, and Oxlint lints it.
    rules["coding-kit/no-raw-html-sinks"] = "error";
    prodOnlyRules.add("coding-kit/no-raw-html-sinks");
    // Astro writes each `PUBLIC_*` value into the page.
    rules["coding-kit/no-public-env-secret"] = "error";
    prodOnlyRules.add("coding-kit/no-public-env-secret");
  }

  if (layers.has("nuxt")) {
    usesKit = true;
    for (const name of KIT_NUXT_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("svelte")) {
    usesKit = true;
    for (const name of KIT_SVELTE_RULES) {
      rules[name] = "error";
    }
  }

  if (layers.has("sveltekit")) {
    usesKit = true;
    for (const name of KIT_SVELTEKIT_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("effect-ui")) {
    usesKit = true;
    for (const name of KIT_EFFECT_UI_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("web-app")) {
    usesKit = true;
    for (const name of KIT_WEBAPP_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("react-native")) {
    usesKit = true;
    for (const name of KIT_REACT_NATIVE_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
    if (nativeModules !== undefined) rules["coding-kit/react-native-footguns"] = ["error", { nativeModules }];
    // React Native's test preset is for Jest, whose `jest.mock` takes a name and no `import()`.
    rules["vitest/prefer-import-in-mock"] = "off";
    // Metro finds an image by `require("./logo.png")`.
    rules["unicorn/prefer-module"] = "off";
    // Global from React Native 0.89 on. Before that only Expo adds one, and elsewhere the call throws.
    rules["unicorn/prefer-structured-clone"] = "off";
    if (layers.has("react")) {
      // On a phone, a text field that has the focus opens the keyboard, and says so to a screen reader.
      rules["jsx-a11y/no-autofocus"] = ["error", { ignoreNonDOM: true }];
      // `View` has roles of its own, such as `summary`.
      rules["jsx-a11y/aria-role"] = ["error", { ignoreNonDOM: true }];
      // `<Text role="heading">` can't have the `aria-level` that it asks for, and a state can be in `accessibilityState`.
      rules["jsx-a11y/role-has-required-aria-props"] = "off";
    }
  }

  // React on a phone alone has no DOM to write to.
  const hasReactDom = layers.has("react") && !layers.has("react-native");
  const rendersInBrowser = ["browser", "effect-ui", "vue", "svelte", "web-app"] as const;
  const isPage = hasReactDom || rendersInBrowser.some((layer) => layers.has(layer));
  if (isPage || layers.has("astro")) rules["coding-kit/no-zoom-lock"] = "error";
  if (isPage) {
    usesKit = true;
    for (const name of KIT_BROWSER_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  return usesKit;
}

/**
 * The bans in either of ESLint's option forms, `["error", { paths, patterns }]` or `["error", "lodash", { name }]`,
 * with each bare module name written as a `{ name }` entry.
 */
function restrictedImportLists(value: readonly unknown[]): { paths: unknown[]; patterns: unknown[] } {
  const paths: unknown[] = [];
  const patterns: unknown[] = [];
  for (const entry of value.slice(1)) {
    if (typeof entry === "object" && entry !== null && ("paths" in entry || "patterns" in entry)) {
      if ("paths" in entry && Array.isArray(entry.paths)) paths.push(...(entry.paths as unknown[]));
      if ("patterns" in entry && Array.isArray(entry.patterns)) patterns.push(...(entry.patterns as unknown[]));
    } else {
      paths.push(entry);
    }
  }
  return { paths: paths.map((entry) => (typeof entry === "string" ? { name: entry } : entry)), patterns };
}

/** The modules a `no-restricted-imports` value bans by name. */
function importBanNames(value: DummyRuleMap[string]): string[] {
  if (!Array.isArray(value)) return [];
  return restrictedImportLists(value).paths.flatMap((entry) =>
    typeof entry === "object" && entry !== null && "name" in entry && typeof entry.name === "string"
      ? [entry.name]
      : [],
  );
}

const RESTRICTION_RULES: ReadonlySet<string> = new Set([RULE_IMPORTS, RULE_GLOBALS, RULE_PROPERTIES]);

/**
 * Spell the restriction rules the kit's way, so `no-restricted-imports` merges with the stack's bans instead of
 * replacing them in Oxlint, and the one-override-per-rule checks see it.
 */
function canonicalRestrictionKeys<T extends OxlintOverride>(ov: T): T {
  if (ov.rules === undefined) return ov;
  const rules: DummyRuleMap = {};
  for (const [key, value] of Object.entries(ov.rules)) {
    const canonical = canonicalizeOxlintRuleName(key);
    const name = RESTRICTION_RULES.has(canonical) ? canonical : key;
    if (name in rules) {
      throw new Error(`coding-kit: an override sets '${name}' twice under different names; keep one.`);
    }
    rules[name] = value;
  }
  return { ...ov, rules };
}

/** Why an override exists, in the words it gave `override()` or a boundary helper gave for it. */
function reasonOf(ov: OxlintOverride, where: string): string {
  const reason = getOverrideReason(ov);
  if (reason === undefined) {
    throw new Error(
      `coding-kit: every entry in ${where} must come from override({ files, rules, reason }), domainPurity(), coreOnlyImports(), or boundaries() so the exception says why.`,
    );
  }
  return reason;
}

function mergeRestrictionRuleWithRoot(
  ruleName: string,
  rootValue: DummyRuleMap[string],
  overrideValue: DummyRuleMap[string],
): DummyRuleMap[string] {
  if (!Array.isArray(rootValue) || !Array.isArray(overrideValue)) return overrideValue;
  if (overrideValue[0] !== "error" && overrideValue[0] !== "warn" && overrideValue[0] !== 2 && overrideValue[0] !== 1) {
    return overrideValue;
  }
  if (ruleName === RULE_IMPORTS) {
    const rootLists = restrictedImportLists(rootValue);
    const ovLists = restrictedImportLists(overrideValue);
    const merged: Record<string, unknown> = {};
    const paths = [...rootLists.paths, ...ovLists.paths];
    const patterns = [...rootLists.patterns, ...ovLists.patterns];
    if (paths.length > 0) merged["paths"] = paths;
    if (patterns.length > 0) merged["patterns"] = patterns;
    return [overrideValue[0], merged];
  }
  if (ruleName === RULE_GLOBALS || ruleName === RULE_PROPERTIES) {
    return [overrideValue[0], ...rootValue.slice(1), ...overrideValue.slice(1)];
  }
  return overrideValue;
}

function mergeExtraOverrideBans(extra: OxlintOverride, rootRules: DummyRuleMap): OxlintOverride {
  const ovRules = extra.rules;
  if (ovRules === undefined) return extra;
  let mergedRules: DummyRuleMap | undefined;
  for (const key of [RULE_IMPORTS, RULE_GLOBALS, RULE_PROPERTIES]) {
    if (key in ovRules && key in rootRules) {
      mergedRules ??= { ...ovRules };
      mergedRules[key] = mergeRestrictionRuleWithRoot(key, rootRules[key], ovRules[key]);
    }
  }
  return mergedRules === undefined ? extra : { ...extra, rules: mergedRules };
}

/** A set of files with its own layers and choices: the root's own files, or one package. */
interface ConfigUnit {
  /** The package folder; undefined for the root's own files. */
  readonly folder?: string;
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly layers: readonly DecisionLayerName[];
  readonly choices: StackChoices;
  readonly rules?: DummyRuleMap;
  readonly overrides?: readonly ReasonedOverride[];
}

function buildConfigForLayers(
  kitLayers: readonly DecisionLayerName[],
  options: {
    readonly isBaseIncluded: boolean;
    readonly isTypeChecked?: boolean;
    readonly choices: StackChoices;
    readonly pluginSpecifier?: string;
    readonly paths?: CodingKitPaths;
    readonly units?: readonly ConfigUnit[];
    readonly extraPlugins?: readonly BuiltinOxlintPlugin[];
    readonly extraJsPlugins?: readonly ExternalPluginEntry[];
    readonly extraIgnores?: readonly CodingKitExceptionRecord[];
    readonly expired?: ExpiredExceptions;
    readonly extraOverrides?: readonly ReasonedOverride[];
    readonly extraRules?: DummyRuleMap;
    readonly extraSettings?: Record<string, unknown>;
  },
): OxlintConfig {
  const layerSet = new Set<DecisionLayerName>(kitLayers);
  const decisionLayers = [...layerSet];

  const plugins = new Set<BuiltinOxlintPlugin>(options.extraPlugins ?? []);
  const rules: DummyRuleMap = {};
  const prodOnlyRules = new Set<string>();
  const testOnlyRules = new Set<string>();

  for (const pluginKey of OXLINT_PLUGIN_KEYS) {
    const pluginRules = oxlintDecisions[pluginKey];
    const pluginName = configPluginName(pluginKey);
    for (const [ruleName, decision] of Object.entries(pluginRules)) {
      if ("off" in decision) continue;
      if (!decision.on.some((l) => layerSet.has(l))) continue;

      plugins.add(pluginName);
      const fullName = `${pluginName}/${ruleName}`;
      rules[fullName] = decisionRuleValue(decision);
      if (decision.prodOnly) {
        prodOnlyRules.add(fullName);
      }
    }
  }

  const bans = collectBans(decisionLayers, options.isBaseIncluded, options.choices);
  const hasImportBans = bans.some((b) => b.import !== undefined);
  const hasPropertyBans = bans.some((b) => b.property !== undefined);

  if (options.isBaseIncluded || hasImportBans) {
    plugins.add("eslint");
    rules[RULE_IMPORTS] = buildImportBanRuleValue(bans);
  }
  const importNameBans = buildImportNameBanRuleValue(bans);
  if (importNameBans !== undefined) {
    rules[RULE_IMPORT_NAMES] = importNameBans;
  }
  if (options.isBaseIncluded) {
    // The kit bans no global everywhere. Set, so a project's own list goes through override(), which says why.
    rules[RULE_GLOBALS] = ["error"];
  }
  if (options.isBaseIncluded || hasPropertyBans) {
    plugins.add("eslint");
    rules[RULE_PROPERTIES] = buildPropertyBanRuleValue(bans);
  }

  const jsPlugins: ExternalPluginEntry[] = [];
  const seenJsPlugins = new Set<string>();
  const addJsPlugin = (entry: ExternalPluginEntry): void => {
    const key = typeof entry === "string" ? entry : `${entry.name}::${entry.specifier}`;
    if (seenJsPlugins.has(key)) return;
    seenJsPlugins.add(key);
    jsPlugins.push(entry);
  };

  const usesKit = addKitRulesForLayers(layerSet, options.choices.nativeModules, rules, prodOnlyRules, testOnlyRules);
  if (usesKit || importNameBans !== undefined) {
    addJsPlugin(codingKitPlugin(options.pluginSpecifier));
  }

  // Regex backtracking (ReDoS) checks run everywhere: a regex can freeze any runtime, and code rarely says when.
  if (options.isBaseIncluded) {
    addJsPlugin(REGEXP_PLUGIN_SPECIFIER);
    for (const ruleName of REGEXP_RULES) {
      rules[ruleName] = "error";
    }
    // It asks how a pattern grows with a long text. The text of a test or a script is its author's own.
    prodOnlyRules.add("regexp/no-super-linear-move");
  }

  // Typed architectural path configuration (`paths` is setup, not an exception).
  const paths = options.paths;
  if (options.isBaseIncluded && paths?.schemaBoundary !== undefined && paths.schemaBoundary.length > 0) {
    rules["coding-kit/no-type-predicates"] = ["error", { allowPaths: [...paths.schemaBoundary] }];
    prodOnlyRules.add("coding-kit/no-type-predicates");
  }

  for (const entry of options.extraJsPlugins ?? []) {
    addJsPlugin(entry);
  }

  // What the layers set. A project changes one of these only through `override()`, which asks why:
  // `"error"` with no options turns a ban list off as surely as `"off"` does, and Oxlint accepts
  // unprefixed ESLint names (`no-eval`) and `@typescript-eslint/*` aliases.
  const kitRules = new Map<string, string>(
    Object.entries(rules).map(([name, value]) => [canonicalizeOxlintRuleName(name), JSON.stringify(value)]),
  );
  for (const name of testOnlyRules) kitRules.set(canonicalizeOxlintRuleName(name), JSON.stringify("error"));
  const changesKitRule = (name: string, value: unknown): boolean => changedKitRule(kitRules, name, value);

  if (options.extraRules !== undefined) {
    for (const [key, value] of Object.entries(options.extraRules)) {
      if (value === undefined) continue;
      if (changesKitRule(key, value)) {
        throw new Error(
          `coding-kit: a \`rules\` entry changes ${key}, which the kit sets. Use override({ files, rules, reason }) so the change says why.`,
        );
      }
      rules[key] = value;
    }
  }

  const ignorePatterns: string[] = [];
  const seenIgnores = new Set<string>();
  const addIgnore = (pattern: string): void => {
    if (!seenIgnores.has(pattern)) {
      seenIgnores.add(pattern);
      ignorePatterns.push(pattern);
    }
  };
  // Oxlint leaves it out only where a .gitignore does.
  addIgnore("**/node_modules/**");
  for (const layerName of decisionLayers) {
    for (const pattern of layerSpecs[layerName].generated ?? []) {
      addIgnore(pattern);
    }
  }

  const overrides: OxlintOverride[] = [];
  const declaredExceptions: CodingKitExceptionRecord[] = [];
  // What the root refuses and a package's own stack allows, so checkEffectiveConfig() can tell it from a dropped ban:
  // imports, and module state in a package that runs only in browsers.
  const packageLifts: { files: string[]; lifts: string[] }[] = [];
  /** Whether an exception is past its date. It changes nothing then, and stays on the record. */
  const isExpired = (
    what: string,
    files: readonly string[],
    rules: readonly string[],
    end: Partial<TemporaryException> = {},
  ): boolean => {
    const problem = expiredProblem(end);
    if (problem !== undefined && options.expired !== "leave out") {
      throw new Error(`coding-kit ${what} ${exceptionPlace(files, rules)}: ${problem}`);
    }
    return problem !== undefined;
  };
  for (const ignore of options.extraIgnores ?? []) {
    declaredExceptions.push(ignore);
    if (isExpired("ignorePatterns", ignore.files, ["every rule"], ignore)) continue;
    for (const pattern of ignore.files) addIgnore(pattern);
  }
  const recordException = (entry: OxlintOverride & Partial<ReasonedOverride>, reason: string, isBan = false): void => {
    const ruleNames = Object.keys(entry.rules ?? {});
    if (entry.files.length > 0 && ruleNames.length > 0) {
      declaredExceptions.push({
        files: [...entry.files],
        rules: ruleNames,
        reason,
        ...entry[temporaryException],
        ...(isBan ? { isBan } : {}),
      });
    }
  };

  // Apply package units before test overrides so test-file lifts also cover each package's prod-only rules.
  const unitOverrides: OxlintOverride[] = [];
  // A package's own overrides follow the test-file override, as the root's do, so they can change test-only rules.
  const unitUserOverrides: OxlintOverride[] = [];
  const boundaryPolicies: ImportBoundaryPolicy[] = [];
  const extraRestrictedRules = new Set<string>();

  const stripImportRule = (ov: OxlintOverride): OxlintOverride | undefined => {
    const ovRules = ov.rules;
    if (ovRules === undefined) return undefined;
    const rest: DummyRuleMap = {};
    let hasRest = false;
    for (const [k, v] of Object.entries(ovRules)) {
      if (k === RULE_IMPORTS) continue;
      rest[k] = v;
      hasRest = true;
    }
    if (!hasRest) return undefined;
    return { ...ov, rules: rest };
  };

  for (const unit of options.units ?? []) {
    const unitLayers = unit.layers.filter((layer) => layer !== "base");
    if (unit.rules !== undefined) {
      for (const [key, value] of Object.entries(unit.rules)) {
        if (value !== undefined && changesKitRule(key, value)) {
          throw new Error(
            `coding-kit: a package \`rules\` entry changes ${key}, which the root kit sets. Use override({ files, rules, reason }) so the change says why.`,
          );
        }
      }
    }
    const unitCfg = buildConfigForLayers(unitLayers, {
      isBaseIncluded: false,
      choices: unit.choices,
      ...(options.pluginSpecifier !== undefined ? { pluginSpecifier: options.pluginSpecifier } : {}),
      ...(unit.rules !== undefined ? { extraRules: unit.rules } : {}),
    });

    // Root `rules` cover every file, so they may not change a rule a package's stack sets either.
    const unitKitRules = new Map(
      Object.entries(unitCfg.rules ?? {})
        .filter(([name]) => !(name in (unit.rules ?? {})))
        .map(([name, value]) => [canonicalizeOxlintRuleName(name), JSON.stringify(value)]),
    );
    for (const [key, value] of Object.entries(options.extraRules ?? {})) {
      if (value !== undefined && changedKitRule(unitKitRules, key, value)) {
        throw new Error(
          `coding-kit: a \`rules\` entry changes ${key}, which the kit sets. Use override({ files, rules, reason }) so the change says why.`,
        );
      }
    }

    for (const p of unitCfg.plugins ?? []) {
      const builtin = asBuiltinOxlintPlugin(p);
      if (builtin !== undefined) plugins.add(builtin);
    }
    for (const jp of unitCfg.jsPlugins ?? []) {
      addJsPlugin(jp);
    }
    for (const ign of unitCfg.ignorePatterns ?? []) {
      // Generated-file patterns are relative to the package, except those that match at any depth.
      addIgnore(unit.folder === undefined || ign.startsWith("**/") ? ign : `${unit.folder}/${ign}`);
    }

    // Oxlint overrides replace (not merge) rule options, so each unit carries the base bans and its own.
    // Units cover disjoint files, and their choices differ, so every unit sets its import bans.
    const unitRules: DummyRuleMap = { ...unitCfg.rules };
    const mergedUnitBans = collectBans(["base", ...unitLayers], options.isBaseIncluded, unit.choices);
    unitRules[RULE_IMPORTS] = buildImportBanRuleValue(mergedUnitBans);
    if (RULE_PROPERTIES in unitRules) unitRules[RULE_PROPERTIES] = buildPropertyBanRuleValue(mergedUnitBans);
    const unitBanNames = new Set(importBanNames(unitRules[RULE_IMPORTS]));
    const lifts = importBanNames(rules[RULE_IMPORTS]).filter((name) => !unitBanNames.has(name));
    if (unitRules[RULE_MODULE_STATE] === "off") lifts.push(RULE_MODULE_STATE);
    const unitImportNameBans = buildImportNameBanRuleValue(mergedUnitBans);
    if (unitImportNameBans !== undefined) {
      unitRules[RULE_IMPORT_NAMES] = unitImportNameBans;
      addJsPlugin(codingKitPlugin(options.pluginSpecifier));
    } else if (RULE_IMPORT_NAMES in rules) {
      // No bans of its own: replace the root's, as "off" would read as a weakened kit rule.
      unitRules[RULE_IMPORT_NAMES] = ["error", { paths: [] }];
    }
    if (droppedEntries(rules[RULE_IMPORT_NAMES], unitRules[RULE_IMPORT_NAMES], "paths") > 0)
      lifts.push(RULE_IMPORT_NAMES);
    if (lifts.length > 0) packageLifts.push({ files: [...unit.files], lifts });

    const unitEntry: OxlintOverride = {
      files: [...unit.files],
      rules: unitRules,
    };
    if (unit.excludeFiles !== undefined && unit.excludeFiles.length > 0) {
      unitEntry.excludeFiles = [...unit.excludeFiles];
    }
    unitOverrides.push(unitEntry);

    // Collect prod-only rules introduced by this unit so the test-file override lifts them cleanly.
    const unitTestOv = unitCfg.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    if (unitTestOv?.rules !== undefined) {
      for (const [ruleName, val] of Object.entries(unitTestOv.rules)) {
        if (val === "off") prodOnlyRules.add(ruleName);
      }
    }

    const unitExtraRestricted = new Set<string>();
    for (const unitOv of unit.overrides ?? []) {
      const ov = canonicalRestrictionKeys(unitOv);
      const reason = reasonOf(ov, "a package's `overrides`");
      if (isExpired("override()", ov.files, Object.keys(ov.rules ?? {}), ov[temporaryException])) {
        recordException(ov, reason);
        continue;
      }
      const policy = getBoundaryPolicy(ov);
      if (policy !== undefined) {
        boundaryPolicies.push({
          ...policy,
          scopeFiles: [...unit.files],
          ...(unit.excludeFiles !== undefined && unit.excludeFiles.length > 0
            ? { scopeExcludeFiles: [...unit.excludeFiles] }
            : {}),
        });
        const remainder = stripImportRule(ov);
        if (remainder !== undefined) {
          const mergedRemainder = mergeExtraOverrideBans(remainder, { ...rules, ...unitRules });
          unitUserOverrides.push(mergedRemainder);
          recordException(mergedRemainder, reason, true);
        }
        continue;
      }
      for (const key of [RULE_IMPORTS, RULE_GLOBALS, RULE_PROPERTIES]) {
        if (key in (ov.rules ?? {})) {
          if (unitExtraRestricted.has(key)) {
            throw new Error(
              `coding-kit: multiple overrides in one package set '${key}', which causes Oxlint to replace earlier restriction options on overlapping files. Use boundaries(), coreOnlyImports(), or domainPurity() for additive import boundaries, or combine into one override.`,
            );
          }
          unitExtraRestricted.add(key);
        }
      }
      const mergedUnitOv = mergeExtraOverrideBans(ov, { ...rules, ...unitRules });
      unitUserOverrides.push(mergedUnitOv);
      recordException(mergedUnitOv, reason);
    }
  }

  overrides.push(...unitOverrides);

  if (paths?.tests !== undefined && paths.tests.length > 0) {
    const badGlob = paths.tests.find((g) => !isSafeTestFileGlob(g));
    if (badGlob !== undefined) {
      throw new Error(
        `coding-kit: \`paths.tests\` glob '${badGlob}' is too broad or not an explicit test path. Use explicit test patterns (e.g. '**/*.test.ts', 'e2e/**') or override({ files, rules, reason }).`,
      );
    }
  }
  const effectiveTestFiles = paths?.tests !== undefined && paths.tests.length > 0 ? [...paths.tests] : [...TEST_FILES];
  if (prodOnlyRules.size > 0 || testOnlyRules.size > 0) {
    const testRules: DummyRuleMap = {};
    for (const name of [...prodOnlyRules].toSorted()) {
      testRules[name] = "off";
    }
    for (const name of [...testOnlyRules].toSorted()) {
      testRules[name] = "error";
    }
    overrides.push({
      files: effectiveTestFiles,
      rules: testRules,
    });
  }
  const scriptRules = SCRIPT_LIFTED_RULES.filter((name) => prodOnlyRules.has(name));
  if (scriptRules.length > 0) {
    const rulesOff: DummyRuleMap = Object.fromEntries(scriptRules.map((name) => [name, "off" as const]));
    overrides.push({ files: [...SCRIPT_FILES], rules: rulesOff });
    if (paths?.scripts !== undefined && paths.scripts.length > 0) {
      const badGlob = paths.scripts.find((g) => isCatchAllSourceGlob(g));
      if (badGlob !== undefined) {
        throw new Error(
          `coding-kit: \`paths.scripts\` glob '${badGlob}' is a catch-all pattern. Point \`paths.scripts\` only at folders of code that a person or CI runs by hand.`,
        );
      }
      const reason = "Code that a person or CI runs by hand, declared via coding-kit `paths.scripts`.";
      const scriptsOv = override({ files: paths.scripts, rules: rulesOff, reason });
      overrides.push(scriptsOv);
      recordException(scriptsOv, reason);
    }
  }
  overrides.push(...unitUserOverrides);

  if (paths?.config !== undefined && paths.config.length > 0) {
    const badGlob = paths.config.find((g) => isCatchAllSourceGlob(g));
    if (badGlob !== undefined) {
      throw new Error(
        `coding-kit: \`paths.config\` glob '${badGlob}' is a catch-all pattern. Point \`paths.config\` only at dedicated config files (e.g. 'src/config.ts').`,
      );
    }
    const configOv = override({
      files: paths.config,
      rules: { "coding-kit/env-only-in-config": "off" },
      reason: "Dedicated configuration boundary declared via coding-kit `paths.config`.",
    });
    overrides.push(configOv);
    recordException(configOv, "Dedicated configuration boundary declared via coding-kit `paths.config`.");
  }

  if (paths?.dom !== undefined && paths.dom.length > 0) {
    const badGlob = paths.dom.find((g) => isCatchAllSourceGlob(g));
    if (badGlob !== undefined) {
      throw new Error(
        `coding-kit: \`paths.dom\` glob '${badGlob}' is a catch-all pattern. Point \`paths.dom\` only at dedicated DOM adapter files.`,
      );
    }
    const domOv = override({
      files: paths.dom,
      rules: { "coding-kit/no-dynamic-member-write": "off" },
      reason: "Dedicated browser DOM adapter boundary declared via coding-kit `paths.dom`.",
    });
    overrides.push(domOv);
    recordException(domOv, "Dedicated browser DOM adapter boundary declared via coding-kit `paths.dom`.");
  }

  if (paths?.schemaBoundary !== undefined && paths.schemaBoundary.length > 0) {
    const badGlob = paths.schemaBoundary.find((g) => isCatchAllSourceGlob(g));
    if (badGlob !== undefined) {
      throw new Error(
        `coding-kit: \`paths.schemaBoundary\` path '${badGlob}' is a catch-all pattern. Point \`paths.schemaBoundary\` only at dedicated schema/core folders.`,
      );
    }
  }

  for (const extraOv of options.extraOverrides ?? []) {
    const extra = canonicalRestrictionKeys(extraOv);
    const reason = reasonOf(extra, "`overrides`");
    if (isExpired("override()", extra.files, Object.keys(extra.rules ?? {}), extra[temporaryException])) {
      recordException(extra, reason);
      continue;
    }
    const policy = getBoundaryPolicy(extra);
    if (policy !== undefined) {
      boundaryPolicies.push(policy);
      const remainder = stripImportRule(extra);
      if (remainder !== undefined) {
        const mergedRemainder = mergeExtraOverrideBans(remainder, rules);
        recordException(mergedRemainder, reason, true);
        overrides.push(mergedRemainder);
      }
      continue;
    }
    for (const key of [RULE_IMPORTS, RULE_GLOBALS, RULE_PROPERTIES]) {
      if (key in (extra.rules ?? {})) {
        if (key === RULE_IMPORTS && unitOverrides.length > 0) {
          throw new Error(
            `coding-kit: top-level override sets '${key}' while \`packages\` also configure '${key}'. Because Oxlint overrides replace restriction options rather than merging them, this would drop the packages' restrictions. Use boundaries(), coreOnlyImports(), or domainPurity() for additive import boundaries, or move the override into the matching package's \`overrides\`.`,
          );
        }
        if (extraRestrictedRules.has(key)) {
          throw new Error(
            `coding-kit: multiple overrides set '${key}', which causes Oxlint to replace earlier restriction options on overlapping files. Use boundaries(), coreOnlyImports(), or domainPurity() for additive import boundaries, or combine them into one override.`,
          );
        }
        extraRestrictedRules.add(key);
      }
    }
    recordException(extra, reason);
    overrides.push(mergeExtraOverrideBans(extra, rules));
  }

  if (boundaryPolicies.length > 0) {
    addJsPlugin(codingKitPlugin(options.pluginSpecifier));
    rules["coding-kit/import-boundaries"] = ["error", { policies: boundaryPolicies }];
  }

  const config: OxlintConfig = {};
  if (options.isBaseIncluded) {
    config.categories = { ...ALL_CATEGORIES_OFF };
    config.options = {
      typeAware: true,
      typeCheck: options.isTypeChecked === true,
      denyWarnings: true,
      reportUnusedDisableDirectives: "error",
    };
  }
  if (plugins.size > 0) {
    config.plugins = [...plugins].toSorted();
  }
  if (jsPlugins.length > 0) {
    config.jsPlugins = jsPlugins;
  }
  if (Object.keys(rules).length > 0) {
    config.rules = rules;
  }
  if (ignorePatterns.length > 0) {
    config.ignorePatterns = ignorePatterns;
  }
  if (overrides.length > 0) {
    config.overrides = overrides.map(withoutMarks);
  }

  const mergedSettings: Record<string, unknown> = { ...options.extraSettings };
  if (options.isBaseIncluded) {
    mergedSettings["coding-kit"] = {
      managed: true,
      exceptions: declaredExceptions,
      ...(packageLifts.length > 0 ? { packageLifts } : {}),
      // So checkEffectiveConfig() can tell a package of scripts from one that serves people.
      ...(paths?.scripts !== undefined && paths.scripts.length > 0 ? { scripts: [...paths.scripts] } : {}),
    };
  }
  if (Object.keys(mergedSettings).length > 0) {
    config.settings = mergedSettings;
  }

  return config;
}

/** `settings` holds the reasons by now. `vp check` keeps no snapshot of a config that has a Symbol in it. */
function withoutMarks(entry: OxlintOverride & Partial<ReasonedOverride>): OxlintOverride {
  const {
    [overrideReason]: _reason,
    [boundaryPolicySymbol]: _policy,
    [temporaryException]: _temporary,
    ...plain
  } = entry;
  return plain;
}

export function codingKitPlugin(specifier: string = DEFAULT_PLUGIN_SPECIFIER): ExternalPluginEntry {
  return specifier;
}

/** Changes rules for some files, and says why. With `expires`, `issue` and `deleteWhen` it is temporary. */
export function override(input: OverrideInput): ReasonedOverride {
  const trimmedReason = normalizeMeaningfulReason(input.reason);
  if (trimmedReason === undefined) {
    throw new Error(
      `coding-kit override() requires a meaningful reason of at least ${String(MIN_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(input.reason)}). Explain why these files need an exception.`,
    );
  }
  if (input.files.length === 0) {
    throw new Error("coding-kit override() requires at least one file glob pattern in `files`.");
  }
  const temporary = checkedExceptionEnd(input, `override() ${exceptionPlace(input.files, Object.keys(input.rules))}`);

  const result: ReasonedOverride = {
    files: [...input.files],
    rules: input.rules,
    [overrideReason]: trimmedReason,
    ...(Object.keys(temporary).length > 0 ? { [temporaryException]: temporary } : {}),
  };
  if (input.excludeFiles !== undefined && input.excludeFiles.length > 0) {
    result.excludeFiles = [...input.excludeFiles];
  }
  return result;
}

/**
 * One unit per package, shallowest first, each excluding the packages nested in it, so every file belongs to its
 * nearest package. With packages, the root's own keys cover only files outside all of them.
 */
function packageUnits(options: CodingKitConfigOptions, root: ResolvedStack): ConfigUnit[] {
  const folders = new Map<string, string>();
  for (const key of Object.keys(options.packages ?? {})) {
    const folder = packageFolder(key);
    const earlier = folders.get(folder);
    if (earlier !== undefined) {
      throw new Error(
        `coding-kit: packages[${JSON.stringify(key)}] and packages[${JSON.stringify(earlier)}] name folder "${folder}" twice.`,
      );
    }
    folders.set(folder, key);
  }
  if (folders.size === 0) return [];

  const sorted = [...folders.keys()].toSorted(
    (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
  );
  const inherited = { style: options.style, schema: options.schema };
  const units: ConfigUnit[] = [];
  if (root.layers.some((layer) => layer !== "base")) {
    units.push({
      files: ["**/*"],
      excludeFiles: sorted.map((folder) => `${folder}/**`),
      layers: root.layers,
      choices: root,
    });
  }
  for (const folder of sorted) {
    const key = folders.get(folder) ?? folder;
    const entry = options.packages?.[key];
    if (entry === undefined) continue;
    const where = `packages[${JSON.stringify(key)}]`;
    const resolved = resolveStack(entry, inherited, where);
    const nested = sorted.filter((other) => other.startsWith(`${folder}/`)).map((other) => `${other}/**`);
    const excludeFiles = [...nested, ...inFolder(folder, where, entry.excludeFiles ?? [])];
    units.push({
      folder,
      files: [`${folder}/**`],
      ...(excludeFiles.length > 0 ? { excludeFiles } : {}),
      layers: resolved.layers,
      choices: resolved,
      ...(entry.rules !== undefined ? { rules: entry.rules } : {}),
      ...(entry.overrides !== undefined
        ? { overrides: entry.overrides.map((ov) => overrideInFolder(ov, folder, where)) }
        : {}),
    });
  }
  return units;
}

/** A package's globs are relative to its folder. */
function inFolder(folder: string, where: string, globs: readonly string[]): string[] {
  return globs.map((glob) => {
    if (glob.startsWith(`${folder}/`)) {
      throw new Error(
        `coding-kit: ${where}: "${glob}" already starts with the package folder; write it relative to "${folder}".`,
      );
    }
    return `${folder}/${glob.startsWith("./") ? glob.slice(2) : glob}`;
  });
}

function overrideInFolder(ov: ReasonedOverride, folder: string, where: string): ReasonedOverride {
  const policy = getBoundaryPolicy(ov);
  return {
    ...ov,
    files: inFolder(folder, where, ov.files),
    ...(ov.excludeFiles !== undefined ? { excludeFiles: inFolder(folder, where, ov.excludeFiles) } : {}),
    ...(policy !== undefined
      ? {
          [boundaryPolicySymbol]: {
            ...policy,
            files: inFolder(folder, where, policy.files),
            ...(policy.excludeFiles !== undefined
              ? { excludeFiles: inFolder(folder, where, policy.excludeFiles) }
              : {}),
          },
        }
      : {}),
  };
}

function reasonedIgnore(ignore: ReasonedIgnore): CodingKitExceptionRecord {
  const reason = normalizeMeaningfulReason(ignore.reason);
  if (reason === undefined) {
    throw new Error(
      `coding-kit ignorePatterns requires a meaningful reason of at least ${String(MIN_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(ignore.reason)}): an ignore turns off every rule in those files.`,
    );
  }
  if (ignore.files.length === 0) {
    throw new Error("coding-kit ignorePatterns requires at least one file glob in `files`.");
  }
  const temporary = checkedExceptionEnd(ignore, `ignorePatterns ${exceptionPlace(ignore.files, ["every rule"])}`);
  return { files: [...ignore.files], rules: ["*"], reason, ...temporary };
}

/** What becomes of an exception that is past its date. */
type ExpiredExceptions = "throw" | "leave out";

export function defineCodingKitConfig(options: CodingKitConfigOptions): OxlintConfig {
  return buildCodingKitConfig(options, "throw");
}

export function buildCodingKitConfig(options: CodingKitConfigOptions, expired: ExpiredExceptions): OxlintConfig {
  assertNoLegacyKeys(options);
  const root = resolveStack(options, {}, "the root config");

  const mergedExtraRules: DummyRuleMap = {};
  const mergedExtraSettings: Record<string, unknown> = {};

  if (options.settings !== undefined) {
    for (const [key, value] of Object.entries(options.settings as Record<string, unknown>)) {
      if (value !== undefined) {
        mergedExtraSettings[key] = value;
      }
    }
  }

  if (options.rules !== undefined) {
    for (const [key, value] of Object.entries(options.rules)) {
      if (value !== undefined) {
        mergedExtraRules[key] = value;
      }
    }
  }

  const units = packageUnits(options, root);
  return buildConfigForLayers(units.length === 0 ? root.layers : ["base"], {
    isBaseIncluded: true,
    isTypeChecked: options.typeCheck === true,
    choices: root,
    extraPlugins: [...(options.plugins ?? [])],
    extraJsPlugins: [...(options.jsPlugins ?? [])],
    extraIgnores: (options.ignorePatterns ?? []).map(reasonedIgnore),
    expired,
    extraOverrides: options.overrides ?? [],
    extraRules: mergedExtraRules,
    extraSettings: mergedExtraSettings,
    ...(units.length > 0 ? { units } : {}),
    ...(options.paths !== undefined ? { paths: options.paths } : {}),
    ...(options.pluginSpecifier !== undefined ? { pluginSpecifier: options.pluginSpecifier } : {}),
  });
}
