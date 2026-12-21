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

export const DEFAULT_KNIP_IGNORE_FILES: readonly string[] = [
  "**/*.gen.ts",
  "**/routeTree.gen.ts",
  "worker-configuration.d.ts",
];

function toArray(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return typeof value === "string" ? [value] : [...value];
}

export function knipConfig(overrides: KnipConfiguration = {}): KnipConfiguration {
  const ignoreFiles: string[] = [...DEFAULT_KNIP_IGNORE_FILES];
  for (const pattern of toArray(overrides.ignoreFiles)) {
    if (!ignoreFiles.includes(pattern)) {
      ignoreFiles.push(pattern);
    }
  }

  return {
    treatConfigHintsAsErrors: true,
    treatTagHintsAsErrors: true,
    ignoreExportsUsedInFile: {
      interface: true,
      type: true,
    },
    ...overrides,
    ignoreFiles,
    rules: {
      ...DEFAULT_KNIP_RULES,
      ...overrides.rules,
    },
  };
}

export const defaultKnipConfig: KnipConfiguration = knipConfig();

export default defaultKnipConfig;
