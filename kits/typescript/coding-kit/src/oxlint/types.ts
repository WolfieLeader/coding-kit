import type { DummyRuleMap, ExternalPluginEntry, OxlintConfig, OxlintOverride } from "oxlint";

import type { AttachedBoundaryPolicy, boundaryPolicySymbol, overrideReason, temporaryException } from "./reason.ts";
import type {
  CodingKitNativeModules,
  CodingKitSchema,
  CodingKitServer,
  CodingKitStack,
  CodingKitStyle,
} from "./stack.ts";

export type BuiltinOxlintPlugin =
  | "eslint"
  | "import"
  | "jest"
  | "jsdoc"
  | "jsx-a11y"
  | "nextjs"
  | "node"
  | "oxc"
  | "promise"
  | "react"
  | "react-perf"
  | "typescript"
  | "unicorn"
  | "vitest"
  | "vue";

export type OxlintPluginKey =
  | "eslint"
  | "import"
  | "jest"
  | "jsdoc"
  | "jsx_a11y"
  | "nextjs"
  | "node"
  | "oxc"
  | "promise"
  | "react"
  | "react_perf"
  | "typescript"
  | "unicorn"
  | "vitest"
  | "vue";

/** The layers the kit's decision tables are keyed on. The stack keys in `stack.ts` resolve to these. */
export type DecisionLayerName =
  | "base"
  | "node"
  | "bun"
  | "bun-compile"
  | "cloudflare-workers"
  | "browser"
  | "react-native"
  | "react"
  | "effect-ui"
  | "vue"
  | "svelte"
  | "tanstack-start"
  | "nextjs"
  | "astro"
  | "nuxt"
  | "sveltekit"
  | "expo"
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
   * Unstable Effect 4 modules approved for this project. Defaults to `DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS`:
   * `effect/http`, `effect/http-api`, `effect/observability` and the `@effect/platform-*` packages, so unstable
   * modules a project did not choose (such as `effect/sql`) stay flagged.
   */
  readonly allowedUnstableApis?: readonly string[];
}

export interface BanSpec {
  /** A module; a trailing `*` bans every specifier that starts with the rest (`effect/Schema*`, `fp-ts/*`). */
  readonly import?: string;
  readonly names?: readonly string[];
  readonly property?: string;
  readonly use: string;
  readonly why: string;
  /** Only when one of these layers is on. */
  readonly layers?: readonly DecisionLayerName[];
  /** Not when one of these layers is on, which has an answer of its own. */
  readonly exceptLayers?: readonly DecisionLayerName[];
}

/** An import that means a choice was made: a module, a `*` prefix, or some of a module's names. */
export interface ImportTarget {
  readonly import: string;
  readonly names?: readonly string[];
}

export interface ChoiceSpec {
  readonly use: string;
  readonly why: string;
  /** What importing this choice looks like; banned when a package picks another choice. */
  readonly imports?: readonly ImportTarget[];
  /** Bans that apply while this choice is picked. */
  readonly bans?: readonly BanSpec[];
}

interface PickBase {
  readonly id: string;
  readonly job: string;
  /** The answer when the pick has no choices, or when its stack key is not set. */
  readonly use: string;
  readonly why: string;
  readonly open?: boolean;
  readonly layers?: readonly DecisionLayerName[];
  /** Not where one of these layers is on: the answer doesn't run there. */
  readonly exceptLayers?: readonly DecisionLayerName[];
  readonly packages?: readonly string[];
  /** Banned whatever the choice, with the picked choice's message. */
  readonly imports?: readonly string[];
}

/** A job the kit answers once, or once per value of the stack key named by `choose`: one row per value. */
export type PickSpec = PickBase &
  (
    | { readonly choose?: undefined; readonly choices?: undefined }
    | { readonly choose: "style"; readonly choices: Readonly<Record<CodingKitStyle, ChoiceSpec>> }
    | { readonly choose: "schema"; readonly choices: Readonly<Record<CodingKitSchema, ChoiceSpec>> }
    | { readonly choose: "server"; readonly choices: Readonly<Record<CodingKitServer, ChoiceSpec>> }
    | { readonly choose: "nativeModules"; readonly choices: Readonly<Record<CodingKitNativeModules, ChoiceSpec>> }
  );

export interface LayerSpec {
  readonly layer: DecisionLayerName;
  readonly axis: "base" | "runtime" | "style" | "role" | "ui" | "framework";
  readonly why: string;
  readonly needs?: readonly string[];
  readonly generated?: readonly string[];
  readonly bans?: readonly BanSpec[];
}

/** When an exception ends. One with `expires` needs the other two as well. */
export interface TemporaryException {
  /**
   * The last day it holds, as `YYYY-MM-DD` in UTC, at most 30 days ahead. From the day after, `defineCodingKitConfig()`
   * throws, and `defineVitePlusCodingKit()` leaves the exception out.
   */
  readonly expires: string;
  /** The issue that tracks its end: `#123`, `owner/repo#123` or an `https://` link. */
  readonly issue: string;
  /** What has to happen before it goes: `"Remove once the v1 API is gone"`. */
  readonly deleteWhen: string;
}

/** Without `expires` an exception is permanent, and may still name its issue and what ends it. */
type ExceptionEnd =
  | TemporaryException
  | { readonly expires?: never; readonly issue?: string; readonly deleteWhen?: string };

export type OverrideInput = ExceptionEnd & {
  readonly files: readonly string[];
  readonly rules: DummyRuleMap;
  readonly reason: string;
  readonly excludeFiles?: readonly string[];
};

/** Files Oxlint skips, with why: an ignore turns off every rule there, locked ones included. */
export type ReasonedIgnore = ExceptionEnd & {
  readonly files: readonly string[];
  readonly reason: string;
};

export interface ReasonedOverride extends OxlintOverride {
  readonly [overrideReason]: string;
  readonly [boundaryPolicySymbol]?: AttachedBoundaryPolicy;
  readonly [temporaryException]?: Partial<TemporaryException>;
}

/** One folder of a monorepo, keyed by its path in `packages`. Inherits the root's `style` and `schema`. */
export interface CodingKitPackage extends CodingKitStack {
  readonly excludeFiles?: readonly string[];
  readonly rules?: DummyRuleMap;
  readonly overrides?: readonly ReasonedOverride[];
}

export interface CodingKitPaths {
  /** Override/extend test-file globs where test-only rules run and prod-only rules lift. */
  readonly tests?: readonly string[];
  /** More folders of code that a person or CI runs by hand, beside `scripts`, `bench` and `examples`, where hygiene rules lift. */
  readonly scripts?: readonly string[];
  /** Dedicated config modules allowed to read environment variables (`coding-kit/env-only-in-config`). */
  readonly config?: readonly string[];
  /** The files that may declare type predicates. Naming them turns `coding-kit/no-type-predicates` on for the rest. */
  readonly schemaBoundary?: readonly string[];
  /** Browser DOM adapter files allowed dynamic member writes (`coding-kit/no-dynamic-member-write`). */
  readonly dom?: readonly string[];
}

export interface CodingKitExceptionRecord extends Partial<TemporaryException> {
  readonly files: readonly string[];
  readonly rules: readonly string[];
  readonly reason: string;
  /** Why the kit itself set these bans, in `domainPurity()`. It lets no other override lift them. */
  readonly isBan?: boolean;
}

export interface CodingKitConfigOptions extends CodingKitStack {
  /** How the code is written: `"plain"` or `"effect"` (Effect 4, the kit's recommended style). Packages inherit it. */
  readonly style: CodingKitStyle;
  /**
   * Folders of a monorepo, each with its own keys. Every file belongs to its nearest package; the root's keys
   * cover only files outside every package.
   */
  readonly packages?: Readonly<Record<string, CodingKitPackage>>;
  readonly paths?: CodingKitPaths;
  readonly overrides?: readonly ReasonedOverride[];
  readonly ignorePatterns?: readonly ReasonedIgnore[];
  readonly plugins?: readonly BuiltinOxlintPlugin[];
  readonly jsPlugins?: readonly ExternalPluginEntry[];
  readonly rules?: DummyRuleMap;
  readonly settings?: OxlintConfig["settings"];
  /** Oxlint reports the TypeScript compiler's own errors too. Off by default: `tsrs --noEmit` already does. */
  readonly typeCheck?: boolean;
  readonly pluginSpecifier?: string;
}
