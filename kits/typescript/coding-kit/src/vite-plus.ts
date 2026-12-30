import { oxfmtConfig } from "./oxfmt/index.ts";
import type { OxfmtConfigOptions } from "./oxfmt/index.ts";
import { defineCodingKitConfig } from "./oxlint/index.ts";
import type { CodingKitConfigOptions } from "./oxlint/index.ts";

export { boundaries, coreOnlyImports, domainPurity } from "./oxlint/boundaries.ts";
export type { BoundaryRule, CoreOnlyImportsOptions, DomainPurityOptions } from "./oxlint/boundaries.ts";
export { codingKitPlugin as codingKitPluginEntry, defineCodingKitConfig, override } from "./oxlint/index.ts";
export type { CodingKitConfigOptions, OverrideInput, ReasonedIgnore, ReasonedOverride } from "./oxlint/index.ts";
export { oxfmtConfig } from "./oxfmt/index.ts";
export type { OxfmtConfigOptions } from "./oxfmt/index.ts";

export interface VitePlusCodingKitOptions {
  /**
   * The same options as `defineCodingKitConfig()`. `typeCheck` is on unless you turn it off, because `vp check` runs the
   * TypeScript compiler through Oxlint, and only with this option.
   */
  readonly lint: CodingKitConfigOptions;
  readonly fmt?: OxfmtConfigOptions;
}

export interface VitePlusCodingKitConfig {
  readonly lint: ReturnType<typeof defineCodingKitConfig>;
  readonly fmt: ReturnType<typeof oxfmtConfig>;
}

/**
 * Builds `{ lint, fmt }` blocks ready to spread into a Vite+ `vite.config.ts`
 * (`defineConfig({ ...defineVitePlusCodingKit({ lint: { ... } }) })`) with zero
 * runtime dependency on `vite-plus`.
 */
export function defineVitePlusCodingKit(options: VitePlusCodingKitOptions): VitePlusCodingKitConfig {
  return {
    lint: defineCodingKitConfig({ ...options.lint, typeCheck: options.lint.typeCheck ?? true }),
    fmt: oxfmtConfig(options.fmt),
  };
}
