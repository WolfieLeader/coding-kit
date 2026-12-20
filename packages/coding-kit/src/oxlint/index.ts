import type { DummyRuleMap, ExternalPluginEntry, OxlintConfig, OxlintOverride, RuleCategories } from "oxlint";

import type { ImportBoundaryPolicy } from "../plugin/rules/import-boundaries.ts";
import { oxlintDecisions, pendingOxlintPlugins } from "./decisions.ts";
import { DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS, effectDiagnostics, effectPluginConfig } from "./effect-diagnostics.ts";
import {
  checkEffectiveConfig,
  isCatchAllSourceGlob,
  isSafeTestFileGlob,
  LOCKED_KIT_RULES,
} from "./effective-config.ts";
import { layerSpecs } from "./layers.ts";
import { picks } from "./picks.ts";
import {
  getBoundaryPolicy,
  getOverrideReason,
  hasValidOverrideReason,
  MIN_OVERRIDE_REASON_LENGTH,
  normalizeMeaningfulReason,
  overrideReason,
} from "./reason.ts";
import type {
  BanSpec,
  BuiltinOxlintPlugin,
  CodingKitConfigOptions,
  CodingKitExceptionRecord,
  CodingKitLayerName,
  CodingKitPaths,
  CodingKitScope,
  DecisionLayerName,
  OxlintPluginKey,
  OverrideInput,
  ReasonedOverride,
  RuleDecision,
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
  AllOxlintDecisions,
  BanSpec,
  BuiltinOxlintPlugin,
  CodingKitConfigOptions,
  CodingKitExceptionRecord,
  CodingKitLayerName,
  CodingKitPaths,
  CodingKitScope,
  DecisionLayerName,
  DisabledEffectDiagnostic,
  DisabledRuleDecision,
  EffectDiagnosticDecision,
  EffectLanguageServicePluginConfig,
  EffectPluginConfigOptions,
  EnabledEffectDiagnostic,
  EnabledRuleDecision,
  LayerSpec,
  OverrideInput,
  OxlintPluginKey,
  PendingPluginDecision,
  PickSpec,
  PluginRuleDecisions,
  ReasonedOverride,
  RuleArgDecision,
  RuleDecision,
  RuleOptionDecision,
} from "./types.ts";

export const TEST_FILES: readonly string[] = [
  "**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
  "**/__tests__/**",
  "**/tests/**",
  "e2e/**",
  "apps/*/e2e/**",
  "packages/*/e2e/**",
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

function canonicalizeOxlintRuleName(name: string): string {
  if (name.startsWith("@typescript-eslint/")) {
    return `typescript/${name.slice("@typescript-eslint/".length)}`;
  }
  if (!name.includes("/")) {
    return `eslint/${name}`;
  }
  return name;
}

const RULE_IMPORTS = "eslint/no-restricted-imports";
const RULE_GLOBALS = "eslint/no-restricted-globals";
const RULE_PROPERTIES = "eslint/no-restricted-properties";

const KIT_BASE_ALWAYS_RULES: readonly string[] = [
  "coding-kit/no-local-date-string",
  "coding-kit/no-plain-secret-compare",
  "coding-kit/safe-redirect",
  "coding-kit/require-catch-binding",
  "coding-kit/no-junk-drawer-folders",
  "coding-kit/no-json-parse-cast",
  "coding-kit/disable-needs-reason",
  "coding-kit/no-invisible-characters",
  "coding-kit/no-case-mismatched-compare",
  "coding-kit/no-decimal-file-mode",
  "coding-kit/no-write-only-collection",
  "coding-kit/no-constant-lookup",
  "coding-kit/no-confusable-identifiers",
  "coding-kit/no-unconditional-self-recursion",
  "coding-kit/no-tls-verify-off",
  "coding-kit/no-shell-exec",
  "coding-kit/bounded-decompress",
  "coding-kit/no-weak-crypto",
  "coding-kit/no-boolean-sort-comparator",
  "coding-kit/no-identical-branches",
];

const KIT_BASE_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/no-dynamic-regexp",
  "coding-kit/require-fetch-deadline",
  "coding-kit/no-module-state",
  "coding-kit/structured-logs",
  "coding-kit/no-leaked-interval",
  "coding-kit/no-type-predicates",
  "coding-kit/no-unguarded-throwing-builtin",
  "coding-kit/prefer-zod-validate",
];

const KIT_BASE_TEST_ONLY_RULES: readonly string[] = [
  "coding-kit/no-unfailable-test",
  "coding-kit/no-real-time-wait-in-tests",
  "coding-kit/no-leaky-test-globals",
  "coding-kit/slow-test-reason",
  "coding-kit/no-mocked-api-in-journeys",
];

const KIT_BACKEND_RULES: readonly string[] = [
  "coding-kit/drizzle-no-outer-db-in-tx",
  "coding-kit/drizzle-write-needs-where",
  "coding-kit/drizzle-sql-traps",
  "coding-kit/drizzle-no-legacy-v0-api",
];

const KIT_BACKEND_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/env-only-in-config",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/safe-telemetry-keys",
  "coding-kit/require-select-columns",
  "coding-kit/fetch-body-consumed",
  "coding-kit/require-secure-cookie-flags",
  "coding-kit/no-sensitive-output",
  "coding-kit/hono-security-and-rpc",
];

const KIT_SERVICE_PROCESS_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/shutdown-handles-sigterm",
  "coding-kit/no-blocking-kdf",
];

const KIT_EFFECT_RULES: readonly string[] = [
  "coding-kit/effect-pipe",
  "coding-kit/effect-error-channel",
  "coding-kit/try-holds-only-io",
  "coding-kit/effect-no-legacy-v3",
];

const KIT_REACT_RULES: readonly string[] = ["coding-kit/react-effect-discipline", "coding-kit/no-zoom-lock"];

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
  "coding-kit/tanstack-start-server-fn-validator",
];
const KIT_WEBAPP_PROD_ONLY_RULES: readonly string[] = [
  "coding-kit/design-system-footguns",
  "coding-kit/require-image-dimensions",
];
const KIT_BROWSER_PROD_ONLY_RULES: readonly string[] = ["coding-kit/no-dynamic-member-write"];

/** Configurable opt-in rules shipped in `coding-kit/plugin` for explicit activation per project. */
export const OPT_IN_KIT_RULES: readonly string[] = [
  "coding-kit/no-redacted-value",
  "coding-kit/no-append-only-writes",
  "coding-kit/database-clock",
  "coding-kit/schema-table-exports",
  "coding-kit/deep-module-boundaries",
  "coding-kit/no-style-assertions",
  "coding-kit/no-inline-styles",
  "coding-kit/no-raw-colors",
  "coding-kit/no-arbitrary-values",
  "coding-kit/require-openapi-routes",
  "coding-kit/zod-schema-name",
  "coding-kit/prefer-lookup-object",
  "coding-kit/require-route-security-test",
  "coding-kit/require-readable-spacing",
  "coding-kit/import-boundaries",
];

const REGEXP_RULES: readonly string[] = [
  "regexp/no-super-linear-backtracking",
  "regexp/no-super-linear-move",
  "regexp/no-empty-alternative",
  "regexp/no-useless-quantifier",
  "regexp/no-dupe-characters-character-class",
  "regexp/no-misleading-capturing-group",
  "regexp/no-obscure-range",
  "regexp/no-invalid-regexp",
  "regexp/no-contradiction-with-assertion",
  "regexp/no-empty-character-class",
  "regexp/no-empty-capturing-group",
  "regexp/no-empty-lookarounds-assertion",
  "regexp/no-potentially-useless-backreference",
  "regexp/no-useless-backreference",
  "regexp/no-zero-quantifier",
  "regexp/strict",
];

const PLUGIN_KEY_TO_NAME: Readonly<Record<OxlintPluginKey, BuiltinOxlintPlugin>> = {
  eslint: "eslint",
  import: "import",
  jest: "jest",
  jsdoc: "jsdoc",
  jsx_a11y: "jsx-a11y",
  node: "node",
  oxc: "oxc",
  promise: "promise",
  react: "react",
  react_perf: "react-perf",
  typescript: "typescript",
  unicorn: "unicorn",
  vitest: "vitest",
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
  "node",
  "oxc",
  "promise",
  "react",
  "react_perf",
  "typescript",
  "unicorn",
  "vitest",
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

function collectBans(layers: readonly DecisionLayerName[], includeGlobalPicks: boolean): BanSpec[] {
  const result: BanSpec[] = [];
  const layerSet = new Set<DecisionLayerName>(layers);

  for (const layerName of layers) {
    const spec = layerSpecs[layerName];
    if (spec.bans !== undefined) {
      result.push(...spec.bans);
    }
  }

  for (const pick of picks) {
    const pickLayers = pick.layers;
    const matches =
      pickLayers === undefined || pickLayers.length === 0
        ? includeGlobalPicks
        : pickLayers.some((l) => layerSet.has(l));
    if (!matches || pick.imports === undefined) continue;

    for (const importSpec of pick.imports) {
      result.push({ import: importSpec, use: pick.use, why: pick.why });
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
    if (ban.import === undefined) continue;
    const message = banMessage(ban);

    if (ban.import.endsWith("/*")) {
      const prefix = ban.import.slice(0, -2);
      const regex = `^${escapeRegex(prefix)}/`;
      if (seenPatterns.has(regex)) continue;
      seenPatterns.add(regex);
      patterns.push({ regex, message });
      continue;
    }

    const key = `${ban.import}::${(ban.names ?? []).join(",")}`;
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);

    const entry: Record<string, unknown> = { name: ban.import, message };
    if (ban.names !== undefined && ban.names.length > 0) {
      entry["importNames"] = [...ban.names];
    }
    paths.push(entry);
  }

  const options: Record<string, unknown> = {};
  if (paths.length > 0) options["paths"] = paths;
  if (patterns.length > 0) options["patterns"] = patterns;

  return ["error", options];
}

function buildGlobalBanRuleValue(bans: readonly BanSpec[]): DummyRuleMap[string] {
  const entries: Record<string, unknown>[] = [];
  const seen = new Set<string>();

  for (const ban of bans) {
    if (ban.global === undefined || seen.has(ban.global)) continue;
    seen.add(ban.global);
    entries.push({ name: ban.global, message: banMessage(ban) });
  }

  return ["error", ...entries];
}

function buildPropertyBanRuleValue(bans: readonly BanSpec[]): DummyRuleMap[string] {
  const entries: Record<string, unknown>[] = [];
  const seen = new Set<string>();

  for (const ban of bans) {
    if (ban.property === undefined || seen.has(ban.property)) continue;
    seen.add(ban.property);
    const dot = ban.property.indexOf(".");
    const object = dot >= 0 ? ban.property.slice(0, dot) : ban.property;
    const property = dot >= 0 ? ban.property.slice(dot + 1) : "";
    entries.push({ object, property, message: banMessage(ban) });
  }

  return ["error", ...entries];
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

function normalizeDecisionLayer(layer: CodingKitLayerName | DecisionLayerName): DecisionLayerName | undefined {
  if (layer === "bunCompile") return "bun-compile";
  if (layer === "tanstackStart") return "tanstack-start";
  if (layer === "webApp") return "web-app";
  if (layer === "regexp") return undefined;
  return layer;
}

function normalizeKitLayer(layer: CodingKitLayerName | DecisionLayerName): CodingKitLayerName {
  if (layer === "bun-compile") return "bunCompile";
  if (layer === "tanstack-start") return "tanstackStart";
  if (layer === "web-app") return "webApp";
  return layer;
}

function addKitRulesForLayers(
  layers: ReadonlySet<CodingKitLayerName>,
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
  if (layers.has("workers")) {
    if (!layers.has("cli")) {
      rules["coding-kit/structured-logs"] = ["error", { allowStructuredConsole: true }];
      prodOnlyRules.add("coding-kit/structured-logs");
      rules["eslint/no-console"] = "off";
    }
  }

  if (layers.has("service") || layers.has("node") || layers.has("bun") || layers.has("workers")) {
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

  // Code built from strings at run time (zod's `z.compile()`, Drizzle's `jit: true`): Workers refuse it,
  // and `bun compile` interprets it. After the backend rules, which set the Drizzle rule without options.
  if (layers.has("workers") || layers.has("bunCompile")) {
    usesKit = true;
    rules["coding-kit/prefer-zod-validate"] = ["error", { disallowCompile: true }];
    prodOnlyRules.add("coding-kit/prefer-zod-validate");
    rules["coding-kit/drizzle-sql-traps"] = ["error", { disallowJit: true }];
  }

  if (layers.has("service") && (layers.has("node") || layers.has("bun"))) {
    usesKit = true;
    for (const name of KIT_SERVICE_PROCESS_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("base") || layers.has("effect")) {
    usesKit = true;
    for (const name of KIT_EFFECT_RULES) {
      rules[name] = "error";
    }
  }

  if (layers.has("effect")) {
    usesKit = true;
    for (const name of KIT_BACKEND_PROD_ONLY_RULES) {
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

  if (layers.has("tanstackStart")) {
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

  if (layers.has("webApp")) {
    usesKit = true;
    for (const name of KIT_WEBAPP_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  if (layers.has("browser") || layers.has("react") || layers.has("webApp")) {
    usesKit = true;
    for (const name of KIT_BROWSER_PROD_ONLY_RULES) {
      rules[name] = "error";
      prodOnlyRules.add(name);
    }
  }

  return usesKit;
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
    const rootOpt = (rootValue[1] ?? {}) as {
      readonly paths?: readonly unknown[];
      readonly patterns?: readonly unknown[];
    };
    const ovOpt = (overrideValue[1] ?? {}) as {
      readonly paths?: readonly unknown[];
      readonly patterns?: readonly unknown[];
    };
    const merged: Record<string, unknown> = {};
    const paths = [...(rootOpt.paths ?? []), ...(ovOpt.paths ?? [])];
    const patterns = [...(rootOpt.patterns ?? []), ...(ovOpt.patterns ?? [])];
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

function buildConfigForLayers(
  kitLayers: readonly CodingKitLayerName[],
  options: {
    readonly isBaseIncluded: boolean;
    readonly isManaged?: boolean;
    readonly pluginSpecifier?: string;
    readonly paths?: CodingKitPaths;
    readonly scopes?: readonly CodingKitScope[];
    readonly extraPlugins?: readonly BuiltinOxlintPlugin[];
    readonly extraJsPlugins?: readonly ExternalPluginEntry[];
    readonly extraIgnorePatterns?: readonly string[];
    readonly extraOverrides?: readonly OxlintOverride[];
    readonly extraRules?: DummyRuleMap;
    readonly extraSettings?: Record<string, unknown>;
  },
): OxlintConfig {
  const layerSet = new Set<CodingKitLayerName>(kitLayers);
  if (layerSet.has("bunCompile")) layerSet.add("bun");
  const decisionLayers: DecisionLayerName[] = [];
  for (const layer of layerSet) {
    const decisionLayer = normalizeDecisionLayer(layer);
    if (decisionLayer !== undefined) {
      decisionLayers.push(decisionLayer);
    }
  }
  const decisionSet = new Set<DecisionLayerName>(decisionLayers);

  const plugins = new Set<BuiltinOxlintPlugin>(options.extraPlugins ?? []);
  const rules: DummyRuleMap = {};
  const prodOnlyRules = new Set<string>();
  const testOnlyRules = new Set<string>();

  for (const pluginKey of OXLINT_PLUGIN_KEYS) {
    const pluginRules = oxlintDecisions[pluginKey];
    const pluginName = configPluginName(pluginKey);
    for (const [ruleName, decision] of Object.entries(pluginRules)) {
      if ("off" in decision) continue;
      if (!decision.on.some((l) => decisionSet.has(l))) continue;

      plugins.add(pluginName);
      const fullName = `${pluginName}/${ruleName}`;
      rules[fullName] = decisionRuleValue(decision);
      if (decision.prodOnly) {
        prodOnlyRules.add(fullName);
      }
    }
  }

  const bans = collectBans(decisionLayers, options.isBaseIncluded);
  const hasImportBans = bans.some((b) => b.import !== undefined);
  const hasGlobalBans = bans.some((b) => b.global !== undefined);
  const hasPropertyBans = bans.some((b) => b.property !== undefined);

  if (options.isBaseIncluded || hasImportBans) {
    plugins.add("eslint");
    rules[RULE_IMPORTS] = buildImportBanRuleValue(bans);
  }
  if (options.isBaseIncluded || hasGlobalBans) {
    plugins.add("eslint");
    rules[RULE_GLOBALS] = buildGlobalBanRuleValue(bans);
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

  const usesKit = addKitRulesForLayers(layerSet, rules, prodOnlyRules, testOnlyRules);
  if (usesKit) {
    addJsPlugin(codingKitPlugin(options.pluginSpecifier));
  }

  if (layerSet.has("regexp")) {
    addJsPlugin(REGEXP_PLUGIN_SPECIFIER);
    for (const ruleName of REGEXP_RULES) {
      rules[ruleName] = "error";
    }
  }

  // Typed architectural path configuration (`paths` is setup, not an exception).
  const paths = options.paths;
  if (
    paths?.schemaBoundary !== undefined &&
    paths.schemaBoundary.length > 0 &&
    "coding-kit/no-type-predicates" in rules
  ) {
    rules["coding-kit/no-type-predicates"] = ["error", { allowPaths: [...paths.schemaBoundary] }];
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
  const changesKitRule = (name: string, value: unknown): boolean => {
    const canonical = canonicalizeOxlintRuleName(name);
    return kitRules.has(canonical) && kitRules.get(canonical) !== JSON.stringify(value);
  };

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
  for (const layerName of decisionLayers) {
    for (const pattern of layerSpecs[layerName].generated ?? []) {
      addIgnore(pattern);
    }
  }
  for (const pattern of options.extraIgnorePatterns ?? []) {
    addIgnore(pattern);
  }

  const overrides: OxlintOverride[] = [];
  const declaredExceptions: CodingKitExceptionRecord[] = [];
  const recordException = (entry: OxlintOverride, reason: string): void => {
    const ruleNames = Object.keys(entry.rules ?? {});
    if (entry.files.length > 0 && ruleNames.length > 0) {
      declaredExceptions.push({
        files: [...entry.files],
        rules: ruleNames,
        reason,
      });
    }
  };

  // Apply monorepo `scopes` before test overrides so test-file lifts also cover scoped prod-only rules.
  const scopeOverrides: OxlintOverride[] = [];
  const boundaryPolicies: ImportBoundaryPolicy[] = [];
  const scopeRestrictedRules = new Set<string>();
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

  for (const scope of options.scopes ?? []) {
    if (scope.files.length === 0) {
      throw new Error("coding-kit: every scope in `scopes` requires at least one file glob pattern in `files`.");
    }
    const scopeLayers = scope.layers.map((l) => normalizeKitLayer(l));
    if (scope.rules !== undefined) {
      for (const [key, value] of Object.entries(scope.rules)) {
        if (value !== undefined && changesKitRule(key, value)) {
          throw new Error(
            `coding-kit: a scope \`rules\` entry changes ${key}, which the root kit sets. Use override({ files, rules, reason }) so the change says why.`,
          );
        }
      }
    }
    const scopeCfg = buildConfigForLayers(scopeLayers, {
      isBaseIncluded: false,
      ...(options.pluginSpecifier !== undefined ? { pluginSpecifier: options.pluginSpecifier } : {}),
      ...(scope.rules !== undefined ? { extraRules: scope.rules } : {}),
    });

    for (const p of scopeCfg.plugins ?? []) {
      const builtin = asBuiltinOxlintPlugin(p);
      if (builtin !== undefined) plugins.add(builtin);
    }
    for (const jp of scopeCfg.jsPlugins ?? []) {
      addJsPlugin(jp);
    }
    for (const ign of scopeCfg.ignorePatterns ?? []) {
      addIgnore(ign);
    }

    // Oxlint overrides replace (not merge) rule options; merge root + scope bans so scoped
    // files never silently lose base/global-pick import, global, or property bans.
    const scopeRules: DummyRuleMap = { ...scopeCfg.rules };
    const scopeDecisionLayers: DecisionLayerName[] = [];
    for (const layer of scopeLayers) {
      const decisionLayer = normalizeDecisionLayer(layer);
      if (decisionLayer !== undefined) {
        scopeDecisionLayers.push(decisionLayer);
      }
    }
    const mergedScopeBans = collectBans(
      [...new Set<DecisionLayerName>([...decisionLayers, ...scopeDecisionLayers])],
      options.isBaseIncluded,
    );
    if (RULE_IMPORTS in scopeRules) {
      scopeRules[RULE_IMPORTS] = buildImportBanRuleValue(mergedScopeBans);
      scopeRestrictedRules.add(RULE_IMPORTS);
    }
    if (RULE_GLOBALS in scopeRules) {
      scopeRules[RULE_GLOBALS] = buildGlobalBanRuleValue(mergedScopeBans);
      scopeRestrictedRules.add(RULE_GLOBALS);
    }
    if (RULE_PROPERTIES in scopeRules) {
      scopeRules[RULE_PROPERTIES] = buildPropertyBanRuleValue(mergedScopeBans);
      scopeRestrictedRules.add(RULE_PROPERTIES);
    }

    const scopeEntry: OxlintOverride = {
      files: [...scope.files],
      rules: scopeRules,
    };
    if (scope.excludeFiles !== undefined && scope.excludeFiles.length > 0) {
      scopeEntry.excludeFiles = [...scope.excludeFiles];
    }
    scopeOverrides.push(scopeEntry);

    // Collect prod-only rules introduced by this scope so the test-file override lifts them cleanly.
    const scopeTestOv = scopeCfg.overrides?.find((ov) => JSON.stringify(ov.files) === JSON.stringify(TEST_FILES));
    if (scopeTestOv?.rules !== undefined) {
      for (const [ruleName, val] of Object.entries(scopeTestOv.rules)) {
        if (val === "off") prodOnlyRules.add(ruleName);
      }
    }

    const scopeExtraRestricted = new Set<string>();
    for (const ov of scope.overrides ?? []) {
      const reason = getOverrideReason(ov);
      if (reason === undefined) {
        throw new Error(
          "coding-kit: every entry in scope `overrides` must come from override({ files, rules, reason }), domainPurity(), coreOnlyImports(), or boundaries() so the exception says why.",
        );
      }
      const policy = getBoundaryPolicy(ov);
      if (policy !== undefined) {
        boundaryPolicies.push({
          ...policy,
          scopeFiles: [...scope.files],
          ...(scope.excludeFiles !== undefined && scope.excludeFiles.length > 0
            ? { scopeExcludeFiles: [...scope.excludeFiles] }
            : {}),
        });
        const remainder = stripImportRule(ov);
        if (remainder !== undefined) {
          const mergedRemainder = mergeExtraOverrideBans(remainder, { ...rules, ...scopeRules });
          scopeOverrides.push(mergedRemainder);
          recordException(mergedRemainder, reason);
        }
        continue;
      }
      for (const key of [RULE_IMPORTS, RULE_GLOBALS, RULE_PROPERTIES]) {
        if (key in (ov.rules ?? {})) {
          if (scopeExtraRestricted.has(key)) {
            throw new Error(
              `coding-kit: multiple scope overrides set '${key}', which causes Oxlint to replace earlier restriction options on overlapping files. Use boundaries(), coreOnlyImports(), or domainPurity() for additive import boundaries, or combine into one override.`,
            );
          }
          scopeExtraRestricted.add(key);
        }
      }
      const mergedScopeOv = mergeExtraOverrideBans(ov, { ...rules, ...scopeRules });
      scopeOverrides.push(mergedScopeOv);
      recordException(mergedScopeOv, reason);
    }
  }

  overrides.push(...scopeOverrides);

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

  for (const extra of options.extraOverrides ?? []) {
    const reason = getOverrideReason(extra);
    const changed = Object.entries(extra.rules ?? {}).find(([name, value]) => changesKitRule(name, value));
    if (changed !== undefined && reason === undefined) {
      throw new Error(
        `coding-kit: a custom layer's override changes ${changed[0]}, which the kit sets. Make it with override({ files, rules, reason }) so the change says why.`,
      );
    }
    const policy = getBoundaryPolicy(extra);
    if (policy !== undefined) {
      boundaryPolicies.push(policy);
      const remainder = stripImportRule(extra);
      if (remainder !== undefined) {
        for (const key of [RULE_GLOBALS, RULE_PROPERTIES]) {
          if (key in (remainder.rules ?? {}) && scopeRestrictedRules.has(key)) {
            throw new Error(
              `coding-kit: top-level override sets '${key}' while \`scopes\` also configure '${key}'. Move domainPurity() into the matching scope's \`overrides\` so scope restrictions are not replaced.`,
            );
          }
        }
        const mergedRemainder = mergeExtraOverrideBans(remainder, rules);
        if (reason !== undefined) {
          recordException(mergedRemainder, reason);
        }
        overrides.push(mergedRemainder);
      }
      continue;
    }
    for (const key of [RULE_IMPORTS, RULE_GLOBALS, RULE_PROPERTIES]) {
      if (key in (extra.rules ?? {})) {
        if (scopeRestrictedRules.has(key)) {
          throw new Error(
            `coding-kit: top-level override sets '${key}' while \`scopes\` also configure '${key}'. Because Oxlint overrides replace restriction options rather than merging them, this would drop scope restrictions. Use boundaries(), coreOnlyImports(), or domainPurity() for additive import boundaries, or move the override into the matching scope's \`overrides\`.`,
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
    if (reason !== undefined) {
      recordException(extra, reason);
    }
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
      typeCheck: false,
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
    config.overrides = overrides;
  }

  const mergedSettings: Record<string, unknown> = { ...options.extraSettings };
  if (options.isManaged === true) {
    mergedSettings["coding-kit"] = { managed: true, exceptions: declaredExceptions };
  } else if (options.isBaseIncluded && (declaredExceptions.length > 0 || Object.keys(mergedSettings).length > 0)) {
    mergedSettings["coding-kit"] = { exceptions: declaredExceptions };
  }
  if (Object.keys(mergedSettings).length > 0) {
    config.settings = mergedSettings;
  }

  return config;
}

export function codingKitPlugin(specifier: string = DEFAULT_PLUGIN_SPECIFIER): ExternalPluginEntry {
  return specifier;
}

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

  const result: ReasonedOverride = {
    files: [...input.files],
    rules: input.rules,
    [overrideReason]: trimmedReason,
  };
  if (input.excludeFiles !== undefined && input.excludeFiles.length > 0) {
    result.excludeFiles = [...input.excludeFiles];
  }
  return result;
}

export const base: OxlintConfig = buildConfigForLayers(["base"], { isBaseIncluded: true });
export const node: OxlintConfig = buildConfigForLayers(["node"], { isBaseIncluded: false });
export const bun: OxlintConfig = buildConfigForLayers(["bun"], { isBaseIncluded: false });
export const bunCompile: OxlintConfig = buildConfigForLayers(["bunCompile"], { isBaseIncluded: false });
export const workers: OxlintConfig = buildConfigForLayers(["workers"], { isBaseIncluded: false });
export const browser: OxlintConfig = buildConfigForLayers(["browser"], { isBaseIncluded: false });
export const react: OxlintConfig = buildConfigForLayers(["react"], { isBaseIncluded: false });
export const tanstackStart: OxlintConfig = buildConfigForLayers(["tanstackStart"], {
  isBaseIncluded: false,
});
export const effect: OxlintConfig = buildConfigForLayers(["effect"], { isBaseIncluded: false });
export const service: OxlintConfig = buildConfigForLayers(["service"], { isBaseIncluded: false });
export const webApp: OxlintConfig = buildConfigForLayers(["webApp"], { isBaseIncluded: false });
export const library: OxlintConfig = buildConfigForLayers(["library"], { isBaseIncluded: false });
export const cli: OxlintConfig = buildConfigForLayers(["cli"], { isBaseIncluded: false });
export const regexp: OxlintConfig = buildConfigForLayers(["regexp"], { isBaseIncluded: false });

const PRESET_TO_LAYER = new WeakMap<OxlintConfig, CodingKitLayerName>([
  [base, "base"],
  [node, "node"],
  [bun, "bun"],
  [bunCompile, "bunCompile"],
  [workers, "workers"],
  [browser, "browser"],
  [react, "react"],
  [tanstackStart, "tanstackStart"],
  [effect, "effect"],
  [service, "service"],
  [webApp, "webApp"],
  [library, "library"],
  [cli, "cli"],
  [regexp, "regexp"],
]);

export function defineCodingKitConfig(options: CodingKitConfigOptions = {}): OxlintConfig {
  const kitLayers: CodingKitLayerName[] = ["base"];
  const customConfigs: OxlintConfig[] = [];

  for (const item of options.layers ?? []) {
    if (typeof item === "string") {
      kitLayers.push(normalizeKitLayer(item));
    } else {
      const knownLayer = PRESET_TO_LAYER.get(item);
      if (knownLayer !== undefined) {
        kitLayers.push(knownLayer);
      } else {
        customConfigs.push(item);
      }
    }
  }

  const extraPlugins: BuiltinOxlintPlugin[] = [...(options.plugins ?? [])];
  const extraJsPlugins: ExternalPluginEntry[] = [...(options.jsPlugins ?? [])];
  const extraIgnorePatterns: string[] = [...(options.ignorePatterns ?? [])];
  const extraOverrides: OxlintOverride[] = [];
  const mergedExtraRules: DummyRuleMap = {};
  const mergedExtraSettings: Record<string, unknown> = {};

  const SUPPORTED_CUSTOM_LAYER_KEYS = new Set([
    "plugins",
    "jsPlugins",
    "ignorePatterns",
    "overrides",
    "rules",
    "settings",
  ]);
  for (const custom of customConfigs) {
    for (const key of Object.keys(custom)) {
      if (!SUPPORTED_CUSTOM_LAYER_KEYS.has(key)) {
        throw new Error(
          `coding-kit: custom layer field '${key}' is not supported in defineCodingKitConfig(). Only plugins, jsPlugins, ignorePatterns, overrides, rules, and settings are merged.`,
        );
      }
    }
    if (custom.plugins !== undefined) {
      for (const p of custom.plugins) {
        const builtin = asBuiltinOxlintPlugin(p);
        if (builtin !== undefined) {
          extraPlugins.push(builtin);
        }
      }
    }
    if (custom.jsPlugins !== undefined && custom.jsPlugins !== null) {
      extraJsPlugins.push(...custom.jsPlugins);
    }
    if (custom.ignorePatterns !== undefined) {
      extraIgnorePatterns.push(...custom.ignorePatterns);
    }
    if (custom.overrides !== undefined) {
      extraOverrides.push(...custom.overrides);
    }
    if (custom.rules !== undefined) {
      for (const [key, value] of Object.entries(custom.rules)) {
        if (value !== undefined) {
          mergedExtraRules[key] = value;
        }
      }
    }
    if (custom.settings !== undefined) {
      for (const [key, value] of Object.entries(custom.settings as Record<string, unknown>)) {
        if (value !== undefined) {
          mergedExtraSettings[key] = value;
        }
      }
    }
  }

  if (options.settings !== undefined) {
    for (const [key, value] of Object.entries(options.settings as Record<string, unknown>)) {
      if (value !== undefined) {
        mergedExtraSettings[key] = value;
      }
    }
  }

  if (options.overrides !== undefined) {
    for (const entry of options.overrides) {
      if (!hasValidOverrideReason(entry)) {
        throw new Error(
          "coding-kit: every entry in `overrides` must come from override({ files, rules, reason }), domainPurity(), or boundaries() so the exception says why.",
        );
      }
      extraOverrides.push(entry);
    }
  }
  if (options.rules !== undefined) {
    for (const [key, value] of Object.entries(options.rules)) {
      if (value !== undefined) {
        mergedExtraRules[key] = value;
      }
    }
  }

  return buildConfigForLayers(kitLayers, {
    isBaseIncluded: true,
    isManaged: true,
    extraPlugins,
    extraJsPlugins,
    extraIgnorePatterns,
    extraOverrides,
    extraRules: mergedExtraRules,
    extraSettings: mergedExtraSettings,
    ...(options.paths !== undefined ? { paths: options.paths } : {}),
    ...(options.scopes !== undefined ? { scopes: options.scopes } : {}),
    ...(options.pluginSpecifier !== undefined ? { pluginSpecifier: options.pluginSpecifier } : {}),
  });
}
