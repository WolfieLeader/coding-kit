import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { defineCodingKitConfig, OPT_IN_KIT_RULES } from "../src/oxlint/index.ts";
import { codingKitRules } from "../src/plugin/index.ts";
import { EVERY_LAYER } from "./every-layer.ts";
import { renderIndex, renderTool, STACKS, tools } from "./render-docs.ts";
import type { RuleEntry } from "./render-docs.ts";

const packageRoot = path.resolve(import.meta.dirname, "..");
const rulesDir = path.join(packageRoot, "docs/rules");
const ruleNames = Object.keys(codingKitRules).toSorted();

interface Example {
  readonly id: string;
  readonly rule: string;
  readonly kind: "bad" | "good";
  /** Path in the example's folder → text. */
  readonly files: ReadonlyMap<string, string>;
}

interface Page extends RuleEntry {
  readonly text: string;
  /** The rule's options as JSON, or nothing. */
  readonly options: readonly string[];
  readonly examples: readonly Example[];
}

/** The text of a page's `## <heading>` section. */
function section(text: string, heading: string): string {
  return text.split(/^## /mu).find((part) => part.startsWith(`${heading}\n`)) ?? "";
}

/** A line such as `// src/config.ts` starts a file; a block without one is a single `example` file. */
function splitFiles(code: string, extension: string): Map<string, string> {
  const files = new Map<string, string>();
  let name = `example.${extension}`;
  for (const line of code.split("\n")) {
    const named = /^\/\/ (\S+\.(?:tsx?|m?js|svelte|vue))$/u.exec(line)?.[1];
    if (named === undefined) files.set(name, `${files.get(name) ?? ""}${line}\n`);
    else name = named;
  }
  return files;
}

function readPage(rule: string): Page {
  const text = fs.readFileSync(path.join(rulesDir, `${rule}.md`), "utf8");
  const options = [...section(text, "Options").matchAll(/```json\n([\s\S]*?)```/gu)].flatMap(([, json]) => json ?? []);
  const examples = (["bad", "good"] as const).flatMap((kind) =>
    [...section(text, kind === "bad" ? "❌ Bad" : "✅ Good").matchAll(/```(tsx?)\n([\s\S]*?)```/gu)].map(
      ([, extension = "ts", code = ""], index) => ({
        id: `${rule}/${kind}-${String(index + 1)}`,
        rule,
        kind,
        // A page writes a character nobody can see as <U+202E>.
        files: splitFiles(
          code.replaceAll(/<U\+([0-9A-F]{4,5})>/gu, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))),
          extension,
        ),
      }),
    ),
  );
  // A page starts with its name, one line on what the rule is for, how bad the mistake is, and where it runs.
  const [, summary = "", severity = "", stacks = "", runs = ""] =
    /^# .+\n\n(.+)\n\n\*\*Severity:\*\* (.+) · \*\*Stack:\*\* (.+) · \*\*Runs:\*\* (.+)\n/u.exec(text) ?? [];
  return { rule, summary, severity, stacks: stacks.split(", "), runs, text, options, examples };
}

const documented = fs
  .readdirSync(rulesDir)
  .filter((file) => file !== "README.md")
  .map((file) => path.basename(file, ".md"))
  .toSorted();
const pages = documented.map(readPage);
const examples = pages.flatMap((page) => page.examples);

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-docs-")));
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** Example id → what Oxlint says about it. One run for all, with each rule on for its own examples only. */
function lintExamples(): Map<string, string[]> {
  for (const example of examples) {
    for (const [file, code] of example.files) {
      const target = path.join(root, example.id, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // Oxlint reads only the scripts of a component.
      fs.writeFileSync(target, /\.(?:svelte|vue)$/u.test(file) ? `<script lang="ts">\n${code}</script>\n` : code);
    }
  }
  const overrides = pages.flatMap(({ rule, options, examples: shown }) =>
    shown.map(({ id }) => ({
      files: [`${id}/**`],
      // Each example is a project of its own, so a path in the options starts at its folder.
      rules: {
        [`coding-kit/${rule}`]: [
          "error",
          ...options.map((json) => JSON.parse(json.replaceAll('"src/', `"${id}/src/`))),
        ],
      },
    })),
  );
  const config = path.join(root, ".oxlintrc.json");
  const jsPlugins = [path.join(packageRoot, "src/plugin/index.ts")];
  fs.writeFileSync(config, JSON.stringify({ plugins: [], jsPlugins, categories: { correctness: "off" }, overrides }));
  const run = spawnSync(
    path.join(packageRoot, "node_modules/.bin/oxlint"),
    ["--config", config, "--format", "json", "."],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const { diagnostics } = JSON.parse(run.stdout) as {
    readonly diagnostics: readonly { readonly code?: string; readonly message: string; readonly filename: string }[];
  };
  const found = new Map<string, string[]>();
  for (const { code, filename, message } of diagnostics) {
    const [rule = "", example = ""] = filename.split("/");
    const id = `${rule}/${example}`;
    // Code that doesn't parse gets a report too, and that one names no rule.
    const report = code === `coding-kit(${rule})` ? message : `NOT FROM THE RULE: ${message}`;
    found.set(id, [...(found.get(id) ?? []), report]);
  }
  return found;
}

describe("rule pages", () => {
  it("has one page for each rule", () => {
    expect(documented).toEqual(ruleNames);
  });

  it.each(pages)("$rule shows what is wrong and what is right", ({ rule, text, examples: shown }) => {
    expect(text.startsWith(`# ${rule}\n`)).toBe(true);
    expect(section(text, "Why")).not.toBe("");
    expect(shown.filter(({ kind }) => kind === "bad")).not.toEqual([]);
    expect(shown.filter(({ kind }) => kind === "good")).not.toEqual([]);
  });

  it.each(pages)("$rule says where it runs", ({ rule, stacks, runs }) => {
    expect(Object.keys(STACKS)).toEqual(expect.arrayContaining([...stacks]));
    const name = `coding-kit/${rule}`;
    const isOn = (rules: object | undefined): boolean =>
      !["off", undefined].includes(new Map(Object.entries(rules ?? {})).get(name));
    const configs = EVERY_LAYER.map((stack) => defineCodingKitConfig(stack));
    const inMain = configs.filter(({ rules }) => isOn(rules));
    // The first override is the one for tests.
    const inTests = configs.filter(({ rules, overrides }) => isOn({ ...rules, ...overrides?.[0]?.rules }));
    if (inMain.length === 0 && inTests.length === 0) {
      expect(OPT_IN_KIT_RULES).toContain(name);
      expect(runs).toMatch(/^(?:Opt-in|Auto)/u);
    } else if (inMain.length === 0) expect(runs).toMatch(/^Tests only/u);
    else if (inTests.length === 0) expect(runs).toMatch(/prod/iu);
    else expect(runs).not.toMatch(/prod|opt-in|tests/iu);
  });

  it("gets one report for each bad example and none for a good one", () => {
    const found = lintExamples();
    const wrong = examples
      .map(({ id, kind }) => ({ id, kind, reports: found.get(id) ?? [] }))
      .filter(
        ({ kind, reports }) => reports.length !== (kind === "bad" ? 1 : 0) || reports.join().includes("NOT FROM"),
      );
    expect(wrong).toEqual([]);
  });
});

describe("Opengrep page", () => {
  const cases = fs.readFileSync(path.join(packageRoot, "opengrep/request-input.ts"), "utf8");
  const [, ...sections] = fs.readFileSync(path.join(packageRoot, "docs/opengrep.md"), "utf8").split(/^## /mu);

  /** The rules that a case must be reported by: `opengrep test` runs it with a `ruleid` or `ok` line above each call. */
  function reported(example: string): string[] | undefined {
    const lines = example.split("\n").map((line) => RegExp.escape(line));
    const found = new RegExp(lines.join(String.raw`\n(?:\s*// (?:ruleid|ok): .+\n)?`), "u").exec(cases);
    return found === null ? undefined : [...found[0].matchAll(/ruleid: (\S+)/gu)].map(([, rule = ""]) => rule);
  }

  it.each(sections.map((text) => [text.slice(0, text.indexOf("\n")), text]))(
    "%s shows cases that opengrep test runs",
    (rule, text) => {
      const [bad, good] = text.split(/^✅/mu).map((part) => /```ts\n([\s\S]*?)\n```/u.exec(part)?.[1] ?? "");
      expect(reported(bad ?? "")).toEqual([rule]);
      expect(reported(good ?? "")).toEqual([]);
    },
  );
});

describe("generated lists", () => {
  it("lists every rule by stack", async () => {
    await expect(renderIndex(pages)).toMatchFileSnapshot(path.join(rulesDir, "README.md"));
  });

  it.each(tools)("lists what the kit decided for $file", async (tool) => {
    await expect(renderTool(tool)).toMatchFileSnapshot(path.join(packageRoot, "docs/tools", `${tool.file}.md`));
  });
});
