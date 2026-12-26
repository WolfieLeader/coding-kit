import type { KnipConfiguration } from "knip";

export const DEFAULT_KNIP_RULES: NonNullable<KnipConfiguration["rules"]> = {
  files: "error",
  subpaths: "error",
  dependencies: "error",
  devDependencies: "error",
  optionalPeerDependencies: "error",
  unlisted: "error",
  binaries: "error",
  unresolved: "error",
  exports: "error",
  types: "error",
  nsExports: "error",
  nsTypes: "error",
  duplicates: "error",
  enumMembers: "error",
  namespaceMembers: "error",
  catalog: "error",
  catalogReferences: "error",
  cycles: "error",
};

/** Files that may have no importer: generated ones, and the hooks that `.claude/settings.json` runs. */
export const DEFAULT_KNIP_IGNORE_FILES: readonly string[] = [
  "**/*.gen.ts",
  "**/routeTree.gen.ts",
  "worker-configuration.d.ts",
  ".claude/hooks/*",
];

export function knipConfig(overrides: KnipConfiguration = {}): KnipConfiguration {
  // In `ignoreFiles`, Knip gives a hint for each pattern that hides nothing, and hints are errors here.
  const ignoreIssues: NonNullable<KnipConfiguration["ignoreIssues"]> = { ...overrides.ignoreIssues };
  for (const pattern of DEFAULT_KNIP_IGNORE_FILES) {
    ignoreIssues[pattern] = ["files", ...(ignoreIssues[pattern] ?? [])];
  }

  return {
    treatConfigHintsAsErrors: true,
    treatTagHintsAsErrors: true,
    ignoreExportsUsedInFile: {
      interface: true,
      type: true,
    },
    ...overrides,
    ignoreIssues,
    rules: {
      ...DEFAULT_KNIP_RULES,
      ...overrides.rules,
    },
  };
}

export const defaultKnipConfig: KnipConfiguration = knipConfig();

export default defaultKnipConfig;
