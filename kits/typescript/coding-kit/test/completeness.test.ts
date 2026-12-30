import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import stylelint from "stylelint";
import { describe, expect, it } from "vitest";

import { htmlValidateDecisions } from "../src/html-validate/decisions.ts";
import { oxlintDecisions, pendingOxlintPlugins } from "../src/oxlint/decisions.ts";
import { effectDiagnostics } from "../src/oxlint/effect-diagnostics.ts";
import { defineCodingKitConfig, layerSpecs, OPT_IN_KIT_RULES, picks } from "../src/oxlint/index.ts";
import { canonicalizeOxlintRuleName } from "../src/oxlint/rule-names.ts";
import { resolveStack } from "../src/oxlint/stack.ts";
import type { OxlintPluginKey } from "../src/oxlint/types.ts";
import { codingKitRules } from "../src/plugin/index.ts";
import { baselineDecisions, stylelintDecisions } from "../src/stylelint/decisions.ts";
import { EVERY_LAYER } from "./every-layer.ts";

interface OxlintRuleEntry {
  readonly scope: string;
  readonly value: string;
}

function getInstalledOxlintRules(): Map<string, Set<string>> {
  const binPath = path.resolve(import.meta.dirname, "../node_modules/.bin/oxlint");
  const stdout = execFileSync(binPath, ["--rules", "-f", "json"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as OxlintRuleEntry[];
  const byPlugin = new Map<string, Set<string>>();

  for (const entry of parsed) {
    let set = byPlugin.get(entry.scope);
    if (set === undefined) {
      set = new Set<string>();
      byPlugin.set(entry.scope, set);
    }
    set.add(entry.value);
  }
  return byPlugin;
}

describe("rule name spellings", () => {
  it("canonicalizes every plugin spelling the way oxlint --print-config resolves it", () => {
    const plugins = ["eslint", "typescript", "react", "react-perf", "import", "jsx-a11y", "nextjs"];
    plugins.push("unicorn", "oxc", "jest", "vitest", "promise", "node", "jsdoc", "vue");
    // An unprefixed name is ESLint's here; Oxlint resolves other unprefixed names by search (see changedKitRule).
    const keys: string[] = ["no-debugger", "@typescript-eslint/no-restricted-imports"];
    keys.push("typescript/no-unused-vars", "typescript/consistent-return", "eslint-plugin-typescript/no-shadow");
    for (const [plugin, rules] of Object.entries(oxlintDecisions)) {
      const rule = Object.keys(rules)[0] ?? "";
      for (const prefix of ["", "eslint-plugin-", "oxlint-plugin-"]) keys.push(`${prefix}${plugin}/${rule}`);
    }
    const aliases: Record<string, string> = {
      "react-hooks": "rules-of-hooks",
      "import-x": "no-cycle",
      "jsx-a11y": "alt-text",
      "jsx-a11y-x": "alt-text",
      "react-perf": "jsx-no-new-object-as-prop",
      "typescript-eslint": "no-explicit-any",
      "@typescript-eslint": "no-explicit-any",
      "@typescript-eslint/eslint-plugin": "no-explicit-any",
      "@next/next": "no-img-element",
      "@next/eslint-plugin-next": "no-img-element",
    };
    for (const [alias, rule] of Object.entries(aliases)) {
      for (const prefix of ["", ...(alias.startsWith("@") ? [] : ["eslint-plugin-"])])
        keys.push(`${prefix}${alias}/${rule}`);
    }

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ck-rule-names-"));
    try {
      const configPath = path.join(dir, ".oxlintrc.json");
      const overrides = keys.map((key, i) => ({ files: [`f${String(i)}.ts`], rules: { [key]: "warn" } }));
      fs.writeFileSync(configPath, JSON.stringify({ plugins, overrides }));
      const binPath = path.resolve(import.meta.dirname, "../node_modules/.bin/oxlint");
      const printed = JSON.parse(execFileSync(binPath, ["-c", configPath, "--print-config"], { encoding: "utf8" })) as {
        overrides: { files: string[]; rules: Record<string, unknown> }[];
      };
      const resolved = keys.map((key, i) => {
        const names = Object.keys(printed.overrides.find((ov) => ov.files[0] === `**/f${String(i)}.ts`)?.rules ?? {});
        return `${key} -> ${canonicalizeOxlintRuleName(names[0] ?? "")}`;
      });
      expect(resolved).toEqual(keys.map((key) => `${key} -> ${canonicalizeOxlintRuleName(key)}`));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("upstream rule completeness", () => {
  it("decides every rule in installed oxlint with no stale entries", () => {
    const upstream = getInstalledOxlintRules();
    const pendingSet = new Set(pendingOxlintPlugins.map((p) => p.plugin));
    const decidedPlugins = new Set<string>(Object.keys(oxlintDecisions));

    const undecidedPlugins: string[] = [];
    const undecidedRules: string[] = [];
    const staleRules: string[] = [];
    const missingReasons: string[] = [];

    for (const [plugin, upstreamRules] of upstream) {
      if (!decidedPlugins.has(plugin)) {
        if (!pendingSet.has(plugin)) {
          undecidedPlugins.push(plugin);
        }
        continue;
      }

      const pluginKey = plugin as OxlintPluginKey;
      const decided = oxlintDecisions[pluginKey];

      for (const ruleName of upstreamRules) {
        if (!(ruleName in decided)) {
          undecidedRules.push(`${plugin}/${ruleName}`);
        }
      }

      for (const [ruleName, decision] of Object.entries(decided)) {
        if (!upstreamRules.has(ruleName)) {
          staleRules.push(`${plugin}/${ruleName}`);
        }
        const reason = "off" in decision ? decision.off : decision.why;
        if (reason.trim().length < 10) {
          missingReasons.push(`${plugin}/${ruleName}`);
        }
      }
    }

    const stalePlugins = [...decidedPlugins].filter((p) => !upstream.has(p));

    expect(undecidedPlugins, "undecided oxlint plugins").toEqual([]);
    expect(stalePlugins, "removed oxlint plugins still in decisions").toEqual([]);
    expect(undecidedRules, "undecided oxlint rules").toEqual([]);
    expect(staleRules, "removed oxlint rules still in decisions").toEqual([]);
    expect(missingReasons, "oxlint decisions with missing/short reasons").toEqual([]);
  });

  it("decides every diagnostic in installed @effect/tsgo with no stale entries", () => {
    const schemaPath = path.resolve(import.meta.dirname, "../node_modules/@effect/tsgo/schema.json");
    const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as {
      definitions: {
        effectLanguageServicePluginDiagnosticSeverityDefinition: {
          properties: Record<string, unknown>;
        };
      };
    };
    const upstream = new Set(
      Object.keys(schema.definitions.effectLanguageServicePluginDiagnosticSeverityDefinition.properties),
    );

    const undecided = [...upstream].filter((name) => !(name in effectDiagnostics)).sort();
    const stale = Object.keys(effectDiagnostics)
      .filter((name) => !upstream.has(name))
      .sort();
    const missingReasons = Object.entries(effectDiagnostics)
      .filter(([, decision]) => {
        const reason = "off" in decision ? decision.off : decision.why;
        return reason.trim().length < 10;
      })
      .map(([name]) => name);

    expect(undecided, "undecided @effect/tsgo diagnostics").toEqual([]);
    expect(stale, "removed @effect/tsgo diagnostics still in decisions").toEqual([]);
    expect(missingReasons, "@effect/tsgo decisions with missing/short reasons").toEqual([]);
  });

  it("decides every built-in rule in installed stylelint and stylelint-plugin-use-baseline", async () => {
    const upstreamCore = new Set(Object.keys(stylelint.rules));
    const undecidedCore = [...upstreamCore].filter((name) => !(name in stylelintDecisions)).sort();
    const staleCore = Object.keys(stylelintDecisions)
      .filter((name) => !upstreamCore.has(name))
      .sort();
    const missingCoreReasons = Object.entries(stylelintDecisions)
      .filter(([, decision]) => {
        const reason = "off" in decision ? decision.off : decision.why;
        return reason.trim().length < 10;
      })
      .map(([name]) => name);

    expect(undecidedCore, "undecided stylelint rules").toEqual([]);
    expect(staleCore, "removed stylelint rules still in decisions").toEqual([]);
    expect(missingCoreReasons, "stylelint decisions with missing/short reasons").toEqual([]);

    const baselinePath = path.resolve(
      import.meta.dirname,
      "../node_modules/stylelint-plugin-use-baseline/dist/index.js",
    );
    const baselineMod = (await import(pathToFileURL(baselinePath).href)) as {
      default: { readonly ruleName: string } | readonly { readonly ruleName: string }[];
    };
    const pluginEntries = [baselineMod.default].flat();
    const upstreamBaseline = new Set(pluginEntries.map((entry) => entry.ruleName));
    const undecidedBaseline = [...upstreamBaseline].filter((name) => !(name in baselineDecisions)).sort();
    const staleBaseline = Object.keys(baselineDecisions)
      .filter((name) => !upstreamBaseline.has(name))
      .sort();

    expect(undecidedBaseline, "undecided stylelint-plugin-use-baseline rules").toEqual([]);
    expect(staleBaseline, "removed stylelint-plugin-use-baseline rules").toEqual([]);
  });

  it("decides every built-in rule in installed html-validate with no stale entries", async () => {
    const htmlValidateMod = (await import("html-validate")) as unknown as {
      readonly builtinRules: Readonly<Record<string, unknown>>;
    };
    const upstream = new Set(Object.keys(htmlValidateMod.builtinRules));
    const undecided = [...upstream].filter((name) => !(name in htmlValidateDecisions)).sort();
    const stale = Object.keys(htmlValidateDecisions)
      .filter((name) => !upstream.has(name))
      .sort();
    const missingReasons = Object.entries(htmlValidateDecisions)
      .filter(([, decision]) => {
        const reason = "off" in decision ? decision.off : decision.why;
        return reason.trim().length < 10;
      })
      .map(([name]) => name);

    expect(undecided, "undecided html-validate rules").toEqual([]);
    expect(stale, "removed html-validate rules still in decisions").toEqual([]);
    expect(missingReasons, "html-validate decisions with missing/short reasons").toEqual([]);
  });

  it("only enables real rules from installed eslint-plugin-regexp", async () => {
    const pluginMod = (await import("eslint-plugin-regexp")) as {
      default: { rules: Record<string, unknown> };
    };
    const upstream = new Set(Object.keys(pluginMod.default.rules));
    const config = defineCodingKitConfig({ runtime: ["universal"], style: "plain" });
    const configured = Object.keys(config.rules ?? {})
      .filter((name) => name.startsWith("regexp/"))
      .map((name) => name.replace(/^regexp\//, ""));
    const unknown = configured.filter((name) => !upstream.has(name));

    expect(configured.length).toBeGreaterThan(0);
    expect(unknown, "unknown eslint-plugin-regexp rules").toEqual([]);
  });

  it("enforces every pick.packages entry via pick.imports", () => {
    const unenforced: string[] = [];
    for (const pick of picks) {
      const imports = pick.imports ?? [];
      for (const pkg of pick.packages ?? []) {
        const covered = imports.some((spec) =>
          spec.endsWith("/*") ? pkg.startsWith(spec.slice(0, -1)) : spec === pkg,
        );
        if (!covered) {
          unenforced.push(`${pick.id}:${pkg}`);
        }
      }
    }
    expect(unenforced, "pick.packages entries missing from pick.imports").toEqual([]);
  });

  it("keeps documented custom-rule and decided-rule counts in sync across repo docs", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../../..");
    const customRuleCount = Object.keys(codingKitRules).length;
    const decidedOxlintCount = Object.values(oxlintDecisions).reduce(
      (sum, rules) => sum + Object.keys(rules).length,
      0,
    );
    // The Go analyzers' README has one row per pass; TestREADMEListsEveryAnalyzer in kits/go/analyzers checks them.
    const analyzerRows = [
      ...fs
        .readFileSync(path.join(repoRoot, "kits/go/analyzers/README.md"), "utf8")
        .matchAll(/^\| \[`[a-z0-9]+`\]\(docs\/[a-z0-9]+\.md\) \| \S+ \w+ \| (custom|`golang\.org\/x\/tools`) \|/gm),
    ];
    const goPasses = `${String(analyzerRows.length)} \`go/analysis\` passes`;
    const goCustom = `${String(analyzerRows.filter((row) => row[1] === "custom").length)} custom Go analyzers`;

    const docChecks: readonly { readonly file: string; readonly expected: readonly string[] }[] = [
      {
        file: "README.md",
        expected: [`${String(customRuleCount)} custom Oxlint`, goPasses, goCustom],
      },
      { file: "kits/README.md", expected: [goPasses] },
      { file: "kits/go/README.md", expected: [goPasses, goCustom] },
      {
        file: "kits/typescript/coding-kit/README.md",
        expected: [
          `${String(customRuleCount)} custom Oxlint AST rules`,
          `${String(customRuleCount)} dependency-free AST rules`,
          `${String(customRuleCount - OPT_IN_KIT_RULES.length)} default/scoped + ${String(OPT_IN_KIT_RULES.length)} opt-in`,
          `${String(decidedOxlintCount)} decided Oxlint rules`,
          `${String(Object.keys(effectDiagnostics).length)} \`@effect/tsgo\` diagnostics`,
          `${String(Object.keys(stylelintDecisions).length + Object.keys(baselineDecisions).length)} Stylelint rules`,
          `${String(Object.keys(htmlValidateDecisions).length)} \`html-validate\` rules`,
          `${String(regexpRuleCount())} \`eslint-plugin-regexp\` rules`,
        ],
      },
      {
        file: "ROADMAP.md",
        expected: [`${String(customRuleCount)} custom Oxlint rules`, goPasses],
      },
      {
        file: "AGENTS.md",
        expected: [`${String(customRuleCount)} custom Oxlint rules`],
      },
    ];

    for (const check of docChecks) {
      const content = fs.readFileSync(path.join(repoRoot, check.file), "utf8");
      for (const phrase of check.expected) {
        expect(content, `${check.file} must contain "${phrase}"`).toContain(phrase);
      }
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "kits/typescript/coding-kit/package.json"), "utf8")) as {
      readonly version: string;
    };
    const changelog = fs.readFileSync(path.join(repoRoot, "kits/typescript/coding-kit/CHANGELOG.md"), "utf8");
    const topHeading = /^## (\d+\.\d+\.\d+)/m.exec(changelog)?.[1];
    expect(topHeading, "CHANGELOG.md top heading must match package.json version").toBe(pkg.version);
  });

  it("links every kit from the root README and kits/README.md, each with a quick start", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../../..");
    const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
    const kitsReadme = fs.readFileSync(path.join(repoRoot, "kits/README.md"), "utf8");
    const kits = fs
      .readdirSync(path.join(repoRoot, "kits"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(kits.length).toBeGreaterThan(0);
    for (const kit of kits) {
      expect(readme, `README.md must link kits/${kit}`).toContain(`(./kits/${kit}/README.md)`);
      expect(kitsReadme, `kits/README.md must link ${kit}`).toContain(`(${kit}/README.md)`);
      const kitReadme = fs.readFileSync(path.join(repoRoot, "kits", kit, "README.md"), "utf8");
      expect(kitReadme, `kits/${kit}/README.md needs a quick start`).toMatch(/^## Quick start$/m);
    }
  });

  it("gives every check of a kit's own a severity from kits/README.md", () => {
    const kits = path.resolve(import.meta.dirname, "../../..");
    const read = (file: string): string => fs.readFileSync(path.join(kits, file), "utf8");
    const scale = new Set(
      [...(/^## Severity\n(.+?)^## /ms.exec(read("README.md"))?.[1] ?? "").matchAll(/^\| (\S+ [A-Z][a-z]+) \|/gm)].map(
        ([, severity]) => severity,
      ),
    );
    expect(scale.size).toBe(4);

    const severityOf = (text: string): string | undefined => /^\*\*Severity:\*\* (\S+ \w+)/m.exec(text)?.[1];
    const pagesIn = (dir: string): [string, string | undefined][] =>
      fs
        .readdirSync(path.join(kits, dir))
        .filter((file) => file !== "README.md")
        .map((file) => [path.basename(file, ".md"), severityOf(read(`${dir}/${file}`))]);
    const sections = ["blood/RULES.md", "python/RULES.md", "rust/RULES.md"].flatMap((file) =>
      read(file).split(/^## /m).slice(1),
    );
    const inTables = new Map([
      ...pagesIn("go/analyzers/docs"),
      ...sections
        .map((text): [string, string | undefined] => [text.slice(0, text.indexOf("\n")), severityOf(text)])
        .filter(([name]) => !name.startsWith("Rules of ")),
    ]);
    const all = [...pagesIn("typescript/coding-kit/docs/rules"), ...inTables];
    expect(all.filter(([, severity]) => severity === undefined || !scale.has(severity))).toEqual([]);

    const tables = ["go/analyzers", "blood", "python", "rust"].map((kit) => read(`${kit}/README.md`)).join("");
    const rows = [...tables.matchAll(/^\| \[`([a-z\d-]+)`\]\(\S+\) \| ([^|]+) \|/gm)];
    expect(new Map(rows.map(([, name = "", severity]) => [name, severity]))).toEqual(inTables);
  });
});

function regexpRuleCount(): number {
  const config = defineCodingKitConfig({ runtime: ["universal"], style: "plain" });
  return Object.keys(config.rules ?? {}).filter((name) => name.startsWith("regexp/")).length;
}

function rulesOnInSomeLayer(): Set<string> {
  const on = new Set<string>();
  for (const stack of EVERY_LAYER) {
    const config = defineCodingKitConfig(stack);
    for (const rules of [config.rules, ...(config.overrides ?? []).map((o) => o.rules)]) {
      for (const [name, value] of Object.entries(rules ?? {})) {
        if (value !== "off") on.add(name);
      }
    }
  }
  return on;
}

describe("EVERY_LAYER", () => {
  it("turns on every layer between its stacks", () => {
    const covered = new Set<string>(EVERY_LAYER.flatMap((stack) => resolveStack(stack, {}, "test").layers));
    const missing = Object.keys(layerSpecs).filter((layer) => !covered.has(layer));
    expect(missing, "layers no stack in EVERY_LAYER turns on").toEqual([]);
  });
});

const RULE_PLUGIN_PREFIXES = new Set([
  "eslint",
  "import",
  "jest",
  "jsdoc",
  "jsx-a11y",
  "nextjs",
  "node",
  "oxc",
  "promise",
  "react",
  "react-perf",
  "typescript",
  "unicorn",
  "vitest",
  "vue",
  "coding-kit",
  "regexp",
  "kit",
]);

describe("decision texts", () => {
  it("name only real rules, and an off reason names only rules some layer turns on", async () => {
    const pluginMod = (await import("eslint-plugin-regexp")) as { default: { rules: Record<string, unknown> } };
    const known = new Set<string>([
      ...Object.keys(codingKitRules).map((name) => `coding-kit/${name}`),
      ...Object.keys(pluginMod.default.rules).map((name) => `regexp/${name}`),
    ]);
    const texts: { readonly id: string; readonly text: string; readonly isOff: boolean }[] = [];
    for (const [plugin, rules] of Object.entries(oxlintDecisions)) {
      for (const [rule, decision] of Object.entries(rules)) {
        const id = `${plugin.replaceAll("_", "-")}/${rule}`;
        known.add(id);
        if ("off" in decision) {
          texts.push({ id, text: decision.off, isOff: true });
          continue;
        }
        texts.push({ id, text: decision.why, isOff: false });
        for (const note of [...(decision.args ?? []), ...Object.values(decision.options ?? {})]) {
          texts.push({ id, text: note.why, isOff: false });
        }
      }
    }
    for (const [name, decision] of Object.entries(effectDiagnostics)) {
      texts.push({
        id: `effect/${name}`,
        text: "off" in decision ? decision.off : decision.why,
        isOff: "off" in decision,
      });
    }

    const on = rulesOnInSomeLayer();
    const unknown: string[] = [];
    const offPointsAtOff: string[] = [];
    for (const { id, text, isOff } of texts) {
      for (const [, ref = ""] of text.matchAll(/`([a-z][a-z_-]*\/[a-z0-9-]+)`/g)) {
        const prefix = ref.split("/")[0] ?? "";
        if (!RULE_PLUGIN_PREFIXES.has(prefix)) continue;
        if (!known.has(ref)) unknown.push(`${id} -> ${ref}`);
        else if (isOff && !on.has(ref)) offPointsAtOff.push(`${id} -> ${ref}`);
      }
    }

    expect(texts.length).toBeGreaterThan(500);
    expect(unknown, "decision texts naming rules that do not exist").toEqual([]);
    expect(offPointsAtOff, "off reasons that defer to a rule no layer turns on").toEqual([]);
  });

  it("every custom rule is on in some layer or listed in OPT_IN_KIT_RULES", () => {
    const on = rulesOnInSomeLayer();
    const optIn = new Set(OPT_IN_KIT_RULES);
    const unused = Object.keys(codingKitRules).filter(
      (name) => !on.has(`coding-kit/${name}`) && !optIn.has(`coding-kit/${name}`),
    );

    expect(unused, "registered coding-kit rules neither enabled in any layer nor listed in OPT_IN_KIT_RULES").toEqual(
      [],
    );
  });

  // The CLI test proves each rule flags something; this proves each one also has its own RuleTester run with code it
  // must pass and code it must flag, so a rule that reports everything cannot hide.
  const pluginDir = path.resolve(import.meta.dirname, "plugin");
  const pluginTests = fs
    .readdirSync(pluginDir)
    .filter((file) => file.endsWith(".test.ts"))
    .map((file) => fs.readFileSync(path.join(pluginDir, file), "utf8"));
  const ruleOptions = Object.entries(codingKitRules).flatMap(([name, { meta }]) =>
    ((meta.schema ?? []) as readonly { readonly properties?: object }[]).flatMap(({ properties = {} }) =>
      Object.keys(properties).map((option) => ({ name, option })),
    ),
  );

  it("every option of a custom rule has a test", () => {
    const untested = ruleOptions.filter(
      ({ name, option }) => !pluginTests.some((text) => text.includes(`"${name}"`) && text.includes(`${option}:`)),
    );
    expect(untested).toEqual([]);
  });

  it("every custom rule has a RuleTester run with valid and invalid cases", () => {
    const sources = pluginTests.join("\n");
    const hasCases = (call: string, key: string): boolean => {
      const at = call.indexOf(`${key}: [`);
      return at !== -1 && call.slice(at + key.length + 3).trimStart()[0] !== "]";
    };
    const untested = Object.keys(codingKitRules).filter((name) => {
      const start = sources.indexOf(`.run("${name}"`);
      if (start === -1) return true;
      const next = sources.indexOf(".run(", start + 1);
      const call = sources.slice(start, next === -1 ? undefined : next);
      return !hasCases(call, "valid") || !hasCases(call, "invalid");
    });

    expect(untested, "coding-kit rules with no RuleTester run holding both valid and invalid cases").toEqual([]);
  });
});
