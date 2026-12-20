export { boundaries, coreOnlyImports, domainPurity } from "./oxlint/boundaries.ts";
export type { BoundaryRule, CoreOnlyImportsOptions, DomainPurityOptions } from "./oxlint/boundaries.ts";
export {
  base,
  browser,
  bun,
  bunCompile,
  checkEffectiveConfig,
  cli,
  DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS,
  defineCodingKitConfig,
  effect,
  effectDiagnostics,
  effectPluginConfig,
  library,
  LOCKED_KIT_RULES,
  node,
  OPT_IN_KIT_RULES,
  override,
  oxlintDecisions,
  codingKitPlugin as codingKitPluginEntry,
  pendingOxlintPlugins,
  picks,
  react,
  regexp,
  service,
  tanstackStart,
  TEST_FILES,
  webApp,
  workers,
} from "./oxlint/index.ts";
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
  EffectiveConfigCheckOptions,
  EffectiveConfigCheckResult,
  EffectDiagnosticDecision,
  EffectLanguageServicePluginConfig,
  EffectPluginConfigOptions,
  LayerSpec,
  OverrideInput,
  OxlintPluginKey,
  PickSpec,
  ReasonedOverride,
  RuleDecision,
} from "./oxlint/index.ts";
export { defaultOxfmtConfig, oxfmtConfig } from "./oxfmt/index.ts";
export type { OxfmtConfigOptions } from "./oxfmt/index.ts";
export { defaultStylelintConfig, stylelintConfig, stylelintDecisions } from "./stylelint/index.ts";
export type {
  StylelintConfigOptions,
  StylelintException,
  StylelintLayerName,
  StylelintRuleDecision,
} from "./stylelint/index.ts";
export { defaultHtmlValidateConfig, htmlValidateConfig, htmlValidateDecisions } from "./html-validate/index.ts";
export type {
  HtmlValidateConfigOptions,
  HtmlValidateException,
  HtmlValidateRuleDecision,
} from "./html-validate/index.ts";
export { defaultKnipConfig, knipConfig } from "./knip/index.ts";
export { codingKitPlugin, codingKitRules } from "./plugin/index.ts";
export type { CodingKitPlugin, RuleModule } from "./plugin/index.ts";
