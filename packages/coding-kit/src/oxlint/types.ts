import type { DummyRuleMap, ExternalPluginEntry, OxlintConfig, OxlintOverride } from "oxlint";

import type { AttachedBoundaryPolicy, boundaryPolicySymbol, overrideReason } from "./reason.ts";

export type BuiltinOxlintPlugin =
  | "eslint"
  | "import"
  | "jest"
  | "jsdoc"
  | "jsx-a11y"
  | "node"
  | "oxc"
  | "promise"
  | "react"
  | "react-perf"
  | "typescript"
  | "unicorn"
  | "vitest";

export type OxlintPluginKey =
  | "eslint"
  | "import"
  | "jest"
  | "jsdoc"
  | "jsx_a11y"
  | "node"
  | "oxc"
  | "promise"
  | "react"
  | "react_perf"
  | "typescript"
  | "unicorn"
  | "vitest";

export type CodingKitLayerName =
  | "base"
  | "node"
  | "bun"
  | "bunCompile"
  | "workers"
  | "browser"
  | "react"
  | "tanstackStart"
  | "effect"
  | "service"
  | "webApp"
  | "library"
  | "cli"
  | "regexp";

export type DecisionLayerName =
  | "base"
  | "node"
  | "bun"
  | "bun-compile"
  | "workers"
  | "browser"
  | "react"
  | "tanstack-start"
  | "effect"
  | "service"
  | "web-app"
  | "library"
  | "cli";

export interface RuleArgDecision {
  readonly value: unknown;
  readonly why: string;
}

export interface RuleOptionDecision {
  readonly value: unknown;
  readonly why: string;
}

export interface EnabledRuleDecision {
  readonly on: readonly DecisionLayerName[];
  readonly why: string;
  readonly prodOnly?: boolean;
  readonly args?: readonly RuleArgDecision[];
  readonly options?: Readonly<Record<string, RuleOptionDecision>>;
  readonly source?: string;
}

export interface DisabledRuleDecision {
  readonly off: string;
  readonly source?: string;
}

export type RuleDecision = EnabledRuleDecision | DisabledRuleDecision;

export type PluginRuleDecisions = Readonly<Record<string, RuleDecision>>;

export type AllOxlintDecisions = Readonly<Record<OxlintPluginKey, PluginRuleDecisions>>;

export interface PendingPluginDecision {
  readonly plugin: string;
  readonly why: string;
}

export interface EnabledEffectDiagnostic {
  readonly on: readonly DecisionLayerName[];
  readonly why: string;
  readonly deprecated?: boolean;
  readonly source?: string;
}

export interface DisabledEffectDiagnostic {
  readonly off: string;
  readonly deprecated?: boolean;
  readonly source?: string;
}

export type EffectDiagnosticDecision = EnabledEffectDiagnostic | DisabledEffectDiagnostic;

export interface EffectLanguageServicePluginConfig {
  readonly name: "@effect/language-service";
  readonly diagnosticSeverity: Readonly<Record<string, "error" | "off">>;
  readonly allowedUnstableApis?: readonly string[];
  readonly ignoreEffectErrorsInTscExitCode: false;
  readonly ignoreEffectWarningsInTscExitCode: false;
  readonly ignoreEffectSuggestionsInTscExitCode: false;
  readonly includeSuggestionsInTsc: false;
  readonly skipDisabledOptimization: false;
}

export interface EffectPluginConfigOptions {
  /**
   * Unstable Effect 4 subdirs explicitly approved for this project (for example `effect/http`
   * for `HttpClient`). Defaults to `["effect/http", "effect/observability"]` so experimental
   * modules you do not use (such as `effect/ui` or `effect/sql`) remain gated.
   */
  readonly allowedUnstableApis?: readonly string[];
}

export interface BanSpec {
  readonly import?: string;
  readonly names?: readonly string[];
  readonly global?: string;
  readonly property?: string;
  readonly use: string;
  readonly why: string;
}

export interface PickSpec {
  readonly id: string;
  readonly job: string;
  readonly use: string;
  readonly why: string;
  readonly open?: boolean;
  readonly layers?: readonly DecisionLayerName[];
  readonly packages?: readonly string[];
  readonly imports?: readonly string[];
}

export interface LayerSpec {
  readonly layer: DecisionLayerName;
  readonly axis: "base" | "runtime" | "style" | "role" | "ui" | "framework";
  readonly why: string;
  readonly needs?: readonly string[];
  readonly generated?: readonly string[];
  readonly bans?: readonly BanSpec[];
}

export interface OverrideInput {
  readonly files: readonly string[];
  readonly rules: DummyRuleMap;
  readonly reason: string;
  readonly excludeFiles?: readonly string[];
}

export interface ReasonedOverride extends OxlintOverride {
  readonly [overrideReason]: string;
  readonly [boundaryPolicySymbol]?: AttachedBoundaryPolicy;
}

export interface CodingKitScope {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly layers: readonly (CodingKitLayerName | DecisionLayerName)[];
  readonly rules?: DummyRuleMap;
  readonly overrides?: readonly ReasonedOverride[];
}

export interface CodingKitPaths {
  /** Override/extend test-file globs where test-only rules run and prod-only rules lift. */
  readonly tests?: readonly string[];
  /** Dedicated config modules allowed to read environment variables (`coding-kit/env-only-in-config`). */
  readonly config?: readonly string[];
  /** Schema/core boundary files allowed to declare TypeScript type predicates (`coding-kit/no-type-predicates`). */
  readonly schemaBoundary?: readonly string[];
  /** Browser DOM adapter files allowed dynamic member writes (`coding-kit/no-dynamic-member-write`). */
  readonly dom?: readonly string[];
}

export interface CodingKitExceptionRecord {
  readonly files: readonly string[];
  readonly rules: readonly string[];
  readonly reason: string;
}

export interface CodingKitConfigOptions {
  readonly layers?: readonly (CodingKitLayerName | DecisionLayerName | OxlintConfig)[];
  readonly scopes?: readonly CodingKitScope[];
  readonly paths?: CodingKitPaths;
  readonly overrides?: readonly ReasonedOverride[];
  readonly ignorePatterns?: readonly string[];
  readonly plugins?: readonly BuiltinOxlintPlugin[];
  readonly jsPlugins?: readonly ExternalPluginEntry[];
  readonly rules?: DummyRuleMap;
  readonly settings?: OxlintConfig["settings"];
  readonly pluginSpecifier?: string;
}
