import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  KITS,
  readKit,
  readReasons,
  readScores,
  checkReasons,
  formatReports,
  merge,
  parseReasons,
  parseReports,
  renderScores,
  score,
} from "./reports.ts";
import { FILES, pruneCache, REPOS } from "./repos.ts";

const RECORD = "false\ta/b/x.ts:2:1\ta fixed value\n-\ta/b/x.ts:3:1\nreal\ta/b/y.ts:1:1\ta token in a log\n";

describe("reports", () => {
  it("reads back what it writes, in one order", () => {
    expect(formatReports(parseReports(RECORD))).toBe(RECORD);
    expect(formatReports(new Map([...parseReports(RECORD)].toReversed()))).toBe(RECORD);
  });

  it("refuses an unknown label, and a label with no reason", () => {
    expect(() => parseReports("maybe\ta/b/x.ts:1:1\n")).toThrow("Not a report");
    expect(() => parseReports("false\ta/b/x.ts:1:1\n")).toThrow("needs a reason");
  });

  it("keeps labels, drops a false report that is gone, and keeps a real one as missed", () => {
    const after = merge(parseReports(RECORD), ["a/b/x.ts:3:1", "a/b/z.ts:9:1"]);
    expect(formatReports(after)).toBe("-\ta/b/x.ts:3:1\nmissed\ta/b/y.ts:1:1\ta token in a log\n-\ta/b/z.ts:9:1\n");
  });

  it("keeps a missed report until the rule finds it again", () => {
    const missed = merge(parseReports(RECORD), []);
    expect(merge(missed, []).get("a/b/y.ts:1:1")?.label).toBe("missed");
    expect(merge(missed, ["a/b/y.ts:1:1"]).get("a/b/y.ts:1:1")).toEqual({
      label: "real",
      reason: "a token in a log",
    });
  });

  it("keeps a report dropped on purpose, until the rule makes it again", () => {
    const dropped = parseReports("dropped\ta/b/y.ts:1:1\tone real ticker, for 30 false ones\n");
    expect(merge(dropped, [])).toEqual(dropped);
    expect(merge(dropped, ["a/b/y.ts:1:1"]).get("a/b/y.ts:1:1")?.label).toBe("real");
    expect(score(dropped, 1000)).toMatchObject({ reports: 0, labeled: 0 });
  });
});

describe("score", () => {
  const reports = (real: number, wrong: number, open = 0) =>
    new Map(
      Array.from({ length: real + wrong + open }, (_, i) => {
        const label = i < real ? "real" : i < real + wrong ? "false" : "-";
        return [`a/b/x.ts:${String(i)}:1`, { label, reason: "r" }] as const;
      }),
    );

  it.each([
    ["trusted", reports(19, 1), 1000],
    ["noisy", reports(18, 2), 1000],
    ["quiet", reports(0, 1), 1001],
    ["noisy", reports(0, 1), 1000],
    // One real report proves nothing about the ones to come.
    ["quiet", reports(1, 0), 1000],
    ["unknown", reports(0, 0, 3), 1000],
    ["silent", reports(0, 0), 1000],
  ] as const)("is %s", (verdict, given, files) => {
    expect(score(given, files).verdict).toBe(verdict);
  });

  it("predicts the false reports among those without a label", () => {
    expect(score(reports(5, 5, 90), 1000).noise).toBe(50);
  });

  const kits = new Map([
    [
      "go",
      new Map([
        ["calm", reports(20, 0)],
        ["loud", reports(1, 9)],
      ]),
    ],
  ] as const);
  const files = { typescript: { total: 0, enabled: () => 0 }, go: { total: 1000, enabled: () => 1000 } };

  it("puts the noisiest rule first, and says why it stays on", () => {
    const text = renderScores(kits, files, parseReasons("loud\tit finds the worst bugs\n"));
    expect(text).toContain("| `loud` | it finds the worst bugs |");
    expect(text).toContain(
      "| `loud` | 🔧 noisy | 9.0 | 10 | 10 | 10% |  |\n| `calm` | ✅ trusted | 0.0 | 20 | 20 | 100% |  |",
    );
  });

  it("wants a reason for each noisy rule, and for no other", () => {
    const check = (text: string) => checkReasons(kits, files, parseReasons(text));
    expect(check("loud\tit finds the worst bugs\n")).toEqual([]);
    expect(check("calm\tit was loud once\n")).toEqual([
      "loud is noisy: narrow it, make it optional, or say why it stays on.",
      "calm is not noisy: delete its reason.",
    ]);
    expect(() => parseReasons("loud\n")).toThrow("needs a reason");
  });
});

describe("the pinned corpus", () => {
  it("counts a repository once when any package enables a rule", () => {
    const web = ["anomalyco/nightmail", "documenso/documenso", "midday-ai/midday"];
    expect(FILES.typescript.enabled("design-system-footguns")).toBe(
      REPOS.typescript.filter(({ repo }) => web.includes(repo)).reduce((sum, repo) => sum + repo.files, 0),
    );
    expect(FILES.go.enabled("httperrortext")).toBe(
      REPOS.go.filter(({ role }) => role !== "cli").reduce((sum, repo) => sum + repo.files, 0),
    );
  });

  it("distinguishes a disabled rule from an enabled one with no reports", () => {
    expect(() => score(parseReports(RECORD), 0)).toThrow("disabled rule");
    expect(score(new Map(), 0).verdict).toBe("not run");
    expect(score(new Map(), 100).verdict).toBe("silent");
  });

  it("reproduces the scores and checks the reasons offline", () => {
    const record = new Map(KITS.map((kit) => [kit, readKit(kit)]));
    const reasons = readReasons();
    expect(checkReasons(record, FILES, reasons)).toEqual([]);
    expect(readScores()).toBe(renderScores(record, FILES, reasons));
  });
});

describe("the cache", () => {
  it("drops what a checkout of the kit left the day before, and keeps the rest", () => {
    const cache = mkdtempSync(join(tmpdir(), "corpus-cache-"));
    const DAY = 24 * 60 * 60 * 1000;
    const write = (file: string, days: number): void => {
      writeFileSync(join(cache, file), "");
      const at = new Date(Date.now() - days * DAY);
      utimesSync(join(cache, file), at, at);
    };
    try {
      const [repo] = REPOS.typescript;
      if (repo === undefined) throw new Error("repos.json has no TypeScript repository");
      const checkout = join(repo.repo, repo.sha);
      mkdirSync(join(cache, checkout), { recursive: true });
      const old = ["coding-kit", "coding-kit-0a1b2c3d", join(checkout, "oxlint.corpus-0a1b2c3d.config.mts")];
      const kept = [
        ["coding-kit-4e5f6a7b", 0.5],
        [join(checkout, "oxlint.corpus-4e5f6a7b.config.mts"), 0.5],
        // Not the kit's: someone's notes, and files of the repository.
        ["coding-kit-notes.md", 30],
        [join(checkout, "oxlint.config.mts"), 30],
        [join(checkout, "coding-kit-0a1b2c3d"), 30],
      ] as const;
      for (const file of old) write(file, 2);
      for (const [file, days] of kept) write(file, days);

      pruneCache(cache);
      expect(old.filter((file) => existsSync(join(cache, file)))).toStrictEqual([]);
      expect(kept.filter(([file]) => !existsSync(join(cache, file)))).toStrictEqual([]);
      expect(readdirSync(cache)).toHaveLength(3);
      // The first run has no cache yet.
      expect(() => pruneCache(join(cache, "none"))).not.toThrow();
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });

  it("retries a failed fetch but stops after three attempts", () => {
    const cache = mkdtempSync(join(tmpdir(), "corpus-fetch-"));
    try {
      writeFileSync(
        join(cache, "git"),
        `#!/bin/sh
case "$3" in
  fetch)
    echo fetch >> "$2/log"
    [ "$(wc -l < "$2/log")" -ge "$SUCCEED" ] ;;
esac
`,
        { mode: 0o755 },
      );
      for (const succeed of [2, 4]) {
        const code = `import { checkout } from "./repos.ts"; await checkout({repo:"sample/app",sha:"${String(succeed)}"});`;
        const run = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
          cwd: import.meta.dirname,
          encoding: "utf8",
          env: { CORPUS_CACHE: cache, PATH: `${cache}:/usr/bin`, SUCCEED: String(succeed) },
        });
        expect(run.status, run.stderr).toBe(succeed === 2 ? 0 : 1);
        expect(readFileSync(join(cache, "sample/app", String(succeed), "log"), "utf8")).toBe(
          "fetch\n".repeat(Math.min(3, succeed)),
        );
      }
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });

  it("is left alone by an import of run.ts, which starts no run", () => {
    const cache = mkdtempSync(join(tmpdir(), "corpus-cache-"));
    try {
      const old = join(cache, "coding-kit-0a1b2c3d");
      writeFileSync(old, "");
      utimesSync(old, 0, 0);
      const run = spawnSync(process.execPath, ["--input-type=module", "-e", 'await import("./run.ts");'], {
        cwd: import.meta.dirname,
        encoding: "utf8",
        env: { CORPUS_CACHE: cache, PATH: cache },
      });
      expect(run.status, run.stderr).toBe(0);
      expect(existsSync(old)).toBe(true);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });

  it("is pruned by a run of the TypeScript kit alone", () => {
    const cache = mkdtempSync(join(tmpdir(), "corpus-cache-"));
    try {
      const old = join(cache, "coding-kit-0a1b2c3d");
      writeFileSync(old, "");
      utimesSync(old, 0, 0);
      // With no git to be found, the run stops before it fetches a repository.
      const run = spawnSync(process.execPath, [join(import.meta.dirname, "run.ts"), "typescript"], {
        encoding: "utf8",
        env: { CORPUS_CACHE: cache, PATH: cache },
      });
      expect(run.stderr).toContain("spawn git ENOENT");
      expect(existsSync(old)).toBe(false);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });
});
