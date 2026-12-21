import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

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
    expect(untaggedRelease("on:\n  pull_request:\njobs:\n  test:\n    steps:\n      - run: pnpm test\n")).toBeUndefined();
  });
});
