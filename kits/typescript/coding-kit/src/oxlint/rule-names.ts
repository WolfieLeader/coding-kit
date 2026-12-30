import { oxlintDecisions } from "./decisions.ts";

/**
 * Oxlint's `normalizePluginName` (oxlint 1.100.0 `dist/lint.js:15181`, mirrored by `normalize_plugin_name` in Rust):
 * `eslint-plugin-foo` and `oxlint-plugin-foo` are `foo`, `@scope/eslint-plugin` is `@scope`, and
 * `@scope/eslint-plugin-foo` is `@scope/foo`.
 */
function normalizePluginName(name: string): string {
  const slash = name.indexOf("/");
  const scope = slash === -1 ? undefined : name.slice(0, slash);
  const rest = slash === -1 ? name : name.slice(slash + 1);
  for (const prefix of ["eslint-plugin", "oxlint-plugin"]) {
    if (scope !== undefined && rest === prefix) return scope;
    if (rest.startsWith(`${prefix}-`)) {
      const base = rest.slice(prefix.length + 1);
      return scope === undefined ? base : `${scope}/${base}`;
    }
  }
  return name;
}

/**
 * Plugin names Oxlint 1.100 reads as one of its own plugins, after `normalizePluginName`. A test runs each through
 * `oxlint --print-config`, so the list cannot drift from what Oxlint does.
 */
const PLUGIN_ALIASES: Readonly<Record<string, string>> = {
  "@typescript-eslint": "typescript",
  "typescript-eslint": "typescript",
  "react-hooks": "react",
  "import-x": "import",
  "jsx-a11y": "jsx_a11y",
  "jsx-a11y-x": "jsx_a11y",
  "react-perf": "react_perf",
  "@next/next": "nextjs",
};

/**
 * The name Oxlint gives a rule key, as `plugin/rule` (`eslint/` for ESLint's own rules): `@typescript-eslint/x` is
 * `typescript/x`, `eslint-plugin-react-hooks/x` is `react/x`, and an unprefixed name is ESLint's, as
 * `--print-config` writes it. In a config, Oxlint also resolves an unprefixed name to another plugin's rule of that
 * name (`rules-of-hooks`); callers that read configs people wrote check those names themselves.
 */
export function canonicalizeOxlintRuleName(name: string): string {
  const slash = name.lastIndexOf("/");
  if (slash === -1) return `eslint/${name}`;
  const normalized = normalizePluginName(name.slice(0, slash));
  const plugin = PLUGIN_ALIASES[normalized] ?? normalized;
  const rule = name.slice(slash + 1);
  // Oxlint runs typescript-eslint's extension rules (`typescript/no-restricted-imports`) as ESLint's rule.
  if (plugin === "typescript" && !(rule in oxlintDecisions.typescript) && rule in oxlintDecisions.eslint) {
    return `eslint/${rule}`;
  }
  return `${plugin}/${rule}`;
}
