import type { Config as StylelintConfig } from "stylelint";

import { MIN_OVERRIDE_REASON_LENGTH, normalizeMeaningfulReason } from "../oxlint/reason.ts";
import {
  baselineDecisions,
  stylelintDecisions,
  type EnabledStylelintRule,
  type StylelintLayerName,
  type StylelintRuleDecision,
} from "./decisions.ts";

export { baselineDecisions, stylelintDecisions };
export type {
  DisabledStylelintRule,
  EnabledStylelintRule,
  StylelintLayerName,
  StylelintOptionDecision,
  StylelintRuleDecision,
} from "./decisions.ts";

export interface StylelintException {
  readonly rule: string;
  readonly files: readonly string[];
  readonly reason: string;
}

export interface StylelintBaselineIgnore {
  readonly ignoreAtRules?: readonly (string | RegExp)[];
  readonly ignoreProperties?: Readonly<Record<string, readonly (string | RegExp)[]>>;
  readonly ignoreFunctions?: readonly (string | RegExp)[];
  readonly ignoreSelectors?: readonly (string | RegExp)[];
  readonly ignoreUnits?: readonly (string | RegExp)[];
}

export interface StylelintConfigOptions {
  readonly baseline?: "widely" | "newly" | number;
  readonly baselineIgnore?: StylelintBaselineIgnore;
  readonly tailwind?: boolean;
  readonly logical?: boolean;
  readonly motion?: boolean;
  readonly ignoreFiles?: readonly string[];
  readonly exceptions?: readonly StylelintException[];
}

const BASELINE_PLUGIN = "stylelint-plugin-use-baseline";
const BASELINE_RULE = "plugin/use-baseline";
const OVERFLOW_LOGICAL_BASELINE_YEAR = 2025;
const OVERFLOW_PHYSICAL_PROPERTIES = ["overflow", "overflow-x", "overflow-y"] as const;

const TAILWIND_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "at-rule-no-unknown": {
    ignoreAtRules: ["theme", "source", "utility", "variant", "custom-variant", "reference", "plugin", "config"],
  },
  // Tailwind puts what stands in these into a rule of its own, so an `&` there has a parent.
  "nesting-selector-no-missing-scoping-root": {
    ignoreAtRules: ["utility", "variant", "custom-variant"],
  },
  // Stylelint's `ignoreAtRules` option is global across all `@import` statements, so malformed
  // non-Tailwind `@import` preludes cannot be scoped tighter by this rule option alone.
  "at-rule-prelude-no-invalid": {
    ignoreAtRules: ["apply", "import"],
  },
  // Stylelint's `ignoreProperties` value regex is global across declarations, so Tailwind v4's
  // `--value(...)` / `--modifier(...)` helpers cannot be restricted to `@utility` blocks by option alone.
  "declaration-property-value-no-unknown": {
    ignoreProperties: {
      "/.+/": ["/--(alpha|spacing|value|modifier)\\(/"],
    },
  },
  "no-invalid-position-declaration": {
    ignoreAtRules: ["theme", "utility", "variant", "plugin"],
  },
  "property-no-unknown": {
    ignoreAtRules: ["plugin"],
  },
};

const CSS_MODULE_OVERRIDE_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "selector-pseudo-class-no-unknown": {
    ignorePseudoClasses: ["global", "local"],
  },
  "property-no-unknown": {
    ignoreProperties: ["composes"],
  },
};

function cloneOptionValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(cloneOptionValue);
  }
  if (value !== null && typeof value === "object" && !(value instanceof RegExp)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cloneOptionValue(v)]));
  }
  return value;
}

function mergeOptionValue(existing: unknown, addition: unknown): unknown {
  if (Array.isArray(addition)) {
    const base = Array.isArray(existing) ? Array.from<unknown>(existing) : [];
    return [...base, ...Array.from<unknown>(addition)];
  }
  if (addition !== null && typeof addition === "object" && !Array.isArray(addition)) {
    const base =
      existing !== null && typeof existing === "object" && !Array.isArray(existing)
        ? Object.fromEntries(Object.entries(existing))
        : {};
    return { ...base, ...Object.fromEntries(Object.entries(addition)) };
  }
  return addition;
}

function buildRuleOptions(
  ruleName: string,
  decision: EnabledStylelintRule,
  tailwind: boolean,
): Record<string, unknown> {
  const opts: Record<string, unknown> = {};
  if (decision.options !== undefined) {
    for (const [key, entry] of Object.entries(decision.options)) {
      opts[key] = cloneOptionValue(entry.value);
    }
  }
  if (tailwind) {
    const twOpts = TAILWIND_OPTIONS[ruleName];
    if (twOpts !== undefined) {
      for (const [key, value] of Object.entries(twOpts)) {
        opts[key] = mergeOptionValue(opts[key], value);
      }
    }
  }
  return opts;
}

function formatRuleSetting(decision: EnabledStylelintRule, opts: Record<string, unknown>): unknown {
  const primary = decision.primary !== undefined ? cloneOptionValue(decision.primary.value) : true;
  if (Object.keys(opts).length === 0) {
    return primary;
  }
  return [primary, opts];
}

function applyBaselineIgnore(opts: Record<string, unknown>, ignore: StylelintBaselineIgnore): void {
  if (ignore.ignoreAtRules !== undefined && ignore.ignoreAtRules.length > 0) {
    opts["ignoreAtRules"] = [...ignore.ignoreAtRules];
  }
  if (ignore.ignoreProperties !== undefined && Object.keys(ignore.ignoreProperties).length > 0) {
    opts["ignoreProperties"] = Object.fromEntries(
      Object.entries(ignore.ignoreProperties).map(([prop, values]) => [prop, [...values]]),
    );
  }
  if (ignore.ignoreFunctions !== undefined && ignore.ignoreFunctions.length > 0) {
    opts["ignoreFunctions"] = [...ignore.ignoreFunctions];
  }
  if (ignore.ignoreSelectors !== undefined && ignore.ignoreSelectors.length > 0) {
    opts["ignoreSelectors"] = [...ignore.ignoreSelectors];
  }
  if (ignore.ignoreUnits !== undefined && ignore.ignoreUnits.length > 0) {
    opts["ignoreUnits"] = [...ignore.ignoreUnits];
  }
}

export function stylelintConfig(options: StylelintConfigOptions = {}): StylelintConfig {
  const baseline = options.baseline ?? "widely";
  const tailwind = options.tailwind ?? false;
  const logical = options.logical ?? false;
  const motion = options.motion ?? false;

  const activeLayers = new Set<StylelintLayerName>(["base"]);
  if (logical) activeLayers.add("logical");
  if (tailwind) activeLayers.add("tailwind");
  if (motion) activeLayers.add("motion");

  const enabled = new Map<string, EnabledStylelintRule>();
  const allDecisions: [string, StylelintRuleDecision][] = [
    ...Object.entries(stylelintDecisions),
    ...Object.entries(baselineDecisions),
  ];

  for (const [name, decision] of allDecisions) {
    if ("off" in decision) continue;
    if (decision.on.some((l) => activeLayers.has(l))) {
      enabled.set(name, decision);
    }
  }

  const skipLogicalOverflow =
    baseline === "widely" || (typeof baseline === "number" && baseline < OVERFLOW_LOGICAL_BASELINE_YEAR);

  const rules: Record<string, unknown> = {};
  for (const [name, decision] of enabled) {
    const opts = buildRuleOptions(name, decision, tailwind);
    if (name === "property-layout-mappings" && skipLogicalOverflow) {
      opts["ignoreProperties"] = mergeOptionValue(opts["ignoreProperties"], OVERFLOW_PHYSICAL_PROPERTIES);
    }
    if (name === BASELINE_RULE) {
      opts["available"] = baseline;
      if (options.baselineIgnore !== undefined) {
        applyBaselineIgnore(opts, options.baselineIgnore);
      }
    }
    rules[name] = formatRuleSetting(decision, opts);
  }

  const overrides: NonNullable<StylelintConfig["overrides"]> = [];

  const cssModuleRules: NonNullable<StylelintConfig["rules"]> = {};
  for (const [ruleName, additions] of Object.entries(CSS_MODULE_OVERRIDE_OPTIONS)) {
    const decision = enabled.get(ruleName);
    if (decision === undefined) continue;
    const opts = buildRuleOptions(ruleName, decision, tailwind);
    for (const [key, value] of Object.entries(additions)) {
      opts[key] = mergeOptionValue(opts[key], value);
    }
    cssModuleRules[ruleName] = formatRuleSetting(decision, opts);
  }
  if (Object.keys(cssModuleRules).length > 0) {
    overrides.push({
      files: ["**/*.module.css"],
      rules: cssModuleRules,
    });
  }

  for (const exception of options.exceptions ?? []) {
    if (normalizeMeaningfulReason(exception.reason) === undefined) {
      throw new Error(
        `coding-kit stylelintConfig() exception for "${exception.rule}" requires a meaningful reason of at least ${String(MIN_OVERRIDE_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(exception.reason)}).`,
      );
    }
    if (exception.files.length === 0) {
      throw new Error(
        `coding-kit stylelintConfig() exception for "${exception.rule}" requires at least one file glob in \`files\`.`,
      );
    }
    overrides.push({
      files: [...exception.files],
      rules: { [exception.rule]: null },
    });
  }

  const config: StylelintConfig = {
    plugins: [BASELINE_PLUGIN],
    rules,
    reportNeedlessDisables: true,
    reportInvalidScopeDisables: true,
    reportDescriptionlessDisables: true,
    reportUnscopedDisables: true,
  };

  if (options.ignoreFiles !== undefined && options.ignoreFiles.length > 0) {
    config.ignoreFiles = [...options.ignoreFiles];
  }

  if (overrides.length > 0) {
    config.overrides = overrides;
  }

  return config;
}

export const defaultStylelintConfig: StylelintConfig = stylelintConfig();

export default defaultStylelintConfig;
