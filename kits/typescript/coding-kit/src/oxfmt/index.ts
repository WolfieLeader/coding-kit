import type { OxfmtConfig } from "oxfmt";

export interface OxfmtConfigOptions {
  readonly tailwindStylesheet?: string;
  readonly ignorePatterns?: readonly string[];
}

export const DEFAULT_IGNORE_PATTERNS: readonly string[] = [
  "**/*.md",
  "pnpm-lock.yaml",
  "**/*.zod.gen.js",
  "**/*.zod.gen.d.ts",
  "**/*.effect.gen.js",
  "**/*.effect.gen.d.ts",
  // TanStack Router, Wrangler, Next.js and Expo write these, each in its own format.
  "**/routeTree.gen.ts",
  "**/worker-configuration.d.ts",
  "**/next-env.d.ts",
  "**/expo-env.d.ts",
];

function normalizeStylesheetPath(stylesheet: string): string {
  if (stylesheet.startsWith("/") || stylesheet.startsWith("./") || stylesheet.startsWith("../")) {
    return stylesheet;
  }
  return `./${stylesheet}`;
}

export function oxfmtConfig(options: OxfmtConfigOptions = {}): OxfmtConfig {
  const ignorePatterns: string[] = [...DEFAULT_IGNORE_PATTERNS];
  for (const pattern of options.ignorePatterns ?? []) {
    if (!ignorePatterns.includes(pattern)) {
      ignorePatterns.push(pattern);
    }
  }

  const config: OxfmtConfig = {
    printWidth: 120,
    sortImports: true,
    ignorePatterns,
  };

  if (options.tailwindStylesheet !== undefined && options.tailwindStylesheet.trim().length > 0) {
    config.sortTailwindcss = {
      stylesheet: normalizeStylesheetPath(options.tailwindStylesheet.trim()),
    };
  }

  return config;
}

export const defaultOxfmtConfig: OxfmtConfig = oxfmtConfig();

export default defaultOxfmtConfig;
