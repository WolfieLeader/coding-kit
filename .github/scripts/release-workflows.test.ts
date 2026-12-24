import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_PARTS } from "./verify.ts";

// A merge to main never releases: only a workflow that runs on a pushed tag, and on nothing else, may publish a
// package or a GitHub Release. A new registry (PyPI, crates.io) gets its own tag-triggered workflow.
const PUBLISH =
  /\b(?:npm|pnpm|yarn) publish\b|\bcargo publish\b|\buv publish\b|\btwine upload\b|\bgh release (?:create|edit)\b|proxy\.golang\.org/;

/** The keys of the `on:` block at the given indent, in order. */
function triggerKeys(lines: readonly string[], indent: number): string[] {
  const keys: string[] = [];
  for (const line of lines) {
    const depth = line.length - line.trimStart().length;
    const key = /^([a-z_]+):/.exec(line.trimStart())?.[1];
    if (depth === indent && key !== undefined) keys.push(key);
  }
  return keys;
}

/** Why a workflow that publishes may run on something other than a pushed tag, or undefined when it may not. */
function untaggedRelease(text: string): string | undefined {
  if (!PUBLISH.test(text)) return undefined;
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^on:\s*$/.test(line));
  if (start === -1) return "it publishes, and its `on:` is not a block";
  const end = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const block = lines.slice(start + 1, end === -1 ? undefined : end);
  const events = triggerKeys(block, 2);
  if (events.join() !== "push") return `it publishes, and runs on ${events.join(", ")}`;
  const filters = triggerKeys(block, 4);
  if (filters.join() !== "tags") return `it publishes, and its push runs on ${filters.join(", ")}`;
  return undefined;
}

const root = resolve(import.meta.dirname, "..", "..");

/** The text of a job of a workflow, and the ids of all its jobs. */
function readJob(file: string, id: string): { readonly text: string; readonly ids: readonly string[] } {
  const jobs = readFileSync(join(root, ".github/workflows", file), "utf8").split(/^jobs:\n/m)[1] ?? "";
  const blocks = new Map(jobs.split(/^(?= {2}[\w-]+:$)/m).map((text) => [text.slice(2, text.indexOf(":")), text]));
  return { text: blocks.get(id) ?? "", ids: [...blocks.keys()] };
}

describe("release workflows", () => {
  it("publishes only from a workflow that runs on a pushed tag alone", () => {
    const found: string[] = [];
    for (const dir of [".github/workflows", "kits/github-actions/templates"]) {
      for (const file of readdirSync(join(root, dir)).filter((name) => name.endsWith(".yml"))) {
        const why = untaggedRelease(readFileSync(join(root, dir, file), "utf8"));
        if (why !== undefined) found.push(`${dir}/${file}: ${why}`);
      }
    }

    expect(found).toEqual([]);
  });

  it("publishes only on tags that the ruleset keeps for maintainers", () => {
    const ruleset: { readonly conditions: { readonly ref_name: { readonly include: readonly string[] } } } = JSON.parse(
      readFileSync(join(root, ".github/rulesets/release-tags.json"), "utf8"),
    );
    // A `*` of a ruleset stands for anything but a slash.
    const kept = ruleset.conditions.ref_name.include.map(
      (pattern) => new RegExp(`^${pattern.split("*").map(RegExp.escape).join("[^/]*")}$`),
    );
    const tags = readdirSync(join(root, ".github/workflows")).flatMap((file) => {
      const text = readFileSync(join(root, ".github/workflows", file), "utf8");
      const block = PUBLISH.test(text) ? (/^    tags:\n((?: {6}- .+\n)+)/m.exec(text)?.[1] ?? "") : "";
      return [...block.matchAll(/- "(.+)"/g)].map((match) => `refs/tags/${(match[1] ?? "").replaceAll("*", "1")}`);
    });

    expect(tags).toEqual(["refs/tags/v1.1.1", "refs/tags/kits/go/1/v1.1.1"]);
    expect(tags.filter((tag) => !kept.some((pattern) => pattern.test(tag)))).toEqual([]);
  });

  // A release runs only on a tag, so what is missing there shows when it is too late.
  it("checks a release with every tool and check that a pull request is checked with", () => {
    // The `if:` too: it says which parts a tool is installed for.
    const steps = (file: string) =>
      readJob(file, "verify")
        .text.split("\n      - ")
        .filter((step) => step.startsWith("name: ") && /^ {8}run:/m.test(step))
        .map((step) => step.trimEnd().replaceAll(/^(?:name:| *#).*\n/gm, ""));
    const kit = steps("kit.yml");

    expect(kit).toHaveLength(6);
    expect(kit.filter((step) => !steps("publish.yml").includes(step))).toEqual([]);
  });

  it.each(["kit.yml", "publish.yml"])("runs every part of the verification in %s", (file) => {
    const { text } = readJob(file, "verify");
    expect(/^ {8}part: \[(.+)\]$/m.exec(text)?.[1]?.split(", ")).toEqual(VERIFY_PARTS);
    expect(text).toMatch(
      /^ {6}- name: .+\n {8}run: node --run verify:full -- "--part=\$PART"\n {8}env:\n {10}PART: \$\{\{ matrix\.part \}\}$/m,
    );
    expect(text).not.toMatch(/continue-on-error|^ {4}if:|^ {8}(?:include|exclude):/m);
  });

  it("publishes only after every part of the verification passed", () => {
    for (const [id, needs] of [
      ["publish", "verify"],
      ["release", "publish"],
    ] as const) {
      const { text } = readJob("publish.yml", id);
      expect(text).toMatch(new RegExp(`^ {4}needs: ${needs}\\b`, "m"));
      // With `if: always()` a job runs also when the one it needs failed.
      expect(text).not.toMatch(/^ {4}if:/m);
    }
  });

  // An earlier, less trusted run may have written what a cache holds. zizmor doesn't report actions/cache/restore here.
  it("restores no cache in a workflow that publishes", () => {
    const publishing = readdirSync(join(root, ".github/workflows"))
      .map((file) => [file, readFileSync(join(root, ".github/workflows", file), "utf8")] as const)
      .filter(([, text]) => PUBLISH.test(text));
    expect(publishing.map(([file]) => file)).toEqual(["publish.yml", "release-go.yml"]);
    expect(publishing.filter(([, text]) => /actions\/cache|^ *cache:/m.test(text)).map(([file]) => file)).toEqual([]);
  });

  it("flags a publish on a push to main, beside a tag, or by hand", () => {
    const job = "jobs:\n  release:\n    steps:\n      - run: cargo publish\n";
    expect(untaggedRelease(`on:\n  push:\n    branches: [main]\n${job}`)).toBe(
      "it publishes, and its push runs on branches",
    );
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n    branches: [main]\n${job}`)).toBe(
      "it publishes, and its push runs on tags, branches",
    );
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n  workflow_dispatch:\n${job}`)).toBe(
      "it publishes, and runs on push, workflow_dispatch",
    );
    expect(untaggedRelease(`on: push\n${job}`)).toBe("it publishes, and its `on:` is not a block");
    expect(untaggedRelease(`on:\n  push:\n    tags: ["v*"]\n${job}`)).toBeUndefined();
    expect(
      untaggedRelease("on:\n  pull_request:\njobs:\n  test:\n    steps:\n      - run: pnpm test\n"),
    ).toBeUndefined();
  });
});

/** The script of the step with the given name. */
function stepScript(workflow: string, name: string): string {
  const lines = readFileSync(join(root, workflow), "utf8").split("\n");
  const start = lines.indexOf("        run: |", lines.indexOf(`      - name: ${name}`)) + 1;
  const end = lines.findIndex((line, i) => i >= start && !/^(?: {10}|$)/.test(line));
  return lines.slice(start, end).join("\n");
}

describe("the check that the branch rules require", () => {
  it("waits for the only other job, and runs also when that failed", () => {
    const ruleset = readFileSync(join(root, ".github/rulesets/main.json"), "utf8");
    const { text, ids } = readJob("kit.yml", "check");
    const context = /^ {4}name: (.+)$/m.exec(text)?.[1];
    expect([...ruleset.matchAll(/"context": "(.+)"/g)].map((match) => match[1])).toEqual([context]);
    // It reads the result of this one job, so another job's failure would pass.
    expect(ids).toEqual(["verify", "check"]);
    expect(text).toMatch(/^ {4}needs: verify$/m);
    expect(text).toMatch(/^ {4}if: always\(\)$/m);
    expect(text).toMatch(/^ {10}RESULT: \$\{\{ needs\.verify\.result \}\}$/m);
  });

  it.each([
    ["success", 0],
    ["failure", 1],
    ["cancelled", 1],
    ["skipped", 1],
    ["", 1],
  ])("turns the result '%s' into exit code %i", (result, status) => {
    const script = stepScript(".github/workflows/kit.yml", "Fail unless every part passed");
    expect(script).toContain("$RESULT");
    expect(spawnSync("bash", ["-e", "-c", script], { env: { RESULT: result } }).status).toBe(status);
  });
});

describe.each([".github/workflows/publish.yml", "kits/github-actions/templates/publish-npm.yml"])("%s", (workflow) => {
  it.each<[string, string, Record<string, string>, string | undefined]>([
    ["passes a package without install scripts", "1.2.3", { "docs/x.gyp": "" }, undefined],
    ["refuses a tag of another version", "1.2.4", {}, "does not match"],
    ["refuses a .gyp file, which npm builds on install", "1.2.3", { "binding.gyp": "{}" }, "install scripts"],
  ])("%s", (_name, version, files, refusal) => {
    const temp = mkdtempSync(join(tmpdir(), "release-"));
    try {
      const manifest = JSON.stringify({ name: "coding-kit", version, scripts: { build: "tsc" } });
      for (const [file, content] of Object.entries({ "package.json": manifest, ...files })) {
        const path = join(temp, "package", file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
      // Outside the folder that it packs: GNU tar fails when a file there changes.
      const packed = spawnSync("tar", ["-czf", "a.tgz", "package"], { cwd: temp });
      expect(packed.status).toBe(0);
      renameSync(join(temp, "a.tgz"), join(temp, "package", "a.tgz"));

      const script = join(temp, "step.sh");
      writeFileSync(script, stepScript(workflow, "Inspect tarball manifest as data"));
      const run = spawnSync("bash", ["-eo", "pipefail", script], {
        encoding: "utf8",
        env: {
          PATH: process.env["PATH"],
          RUNNER_TEMP: temp,
          GITHUB_REF_TYPE: "tag",
          GITHUB_REF_NAME: "v1.2.3",
          GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
        },
      });
      expect(run.stderr).toBe("");
      expect(run.status).toBe(refusal === undefined ? 0 : 1);
      expect(run.stdout).toContain(refusal ?? "");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
