import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

import { describe, expect, it, vi } from "vitest";

import {
  type ConfigSchema,
  EXIT_CODE,
  createCliOutput,
  formatBoundedLines,
  parseCliMode,
  parseLenientConfig,
  recordUndoEntry,
  retryRead,
  writeOnceVerify,
} from "../cli.ts";

describe("parseCliMode", () => {
  it("defaults to dry-run and non-interactive in CI or non-TTY", () => {
    const mode = parseCliMode(["sync", "--target", "staging"], { isTTY: false, env: {} });
    expect(mode.dryRun).toBe(true);
    expect(mode.apply).toBe(false);
    expect(mode.interactive).toBe(false);
    expect(mode.rest).toStrictEqual(["sync", "--target", "staging"]);

    const ciMode = parseCliMode(["sync"], { isTTY: true, env: { CI: "true" } });
    expect(ciMode.interactive).toBe(false);
  });

  it("lets --dry-run override --apply and disables interactive prompts in --json mode", () => {
    const applyMode = parseCliMode(["--apply", "prune"], { isTTY: true, env: {} });
    expect(applyMode.apply).toBe(true);
    expect(applyMode.dryRun).toBe(false);
    expect(applyMode.interactive).toBe(true);

    const safeMode = parseCliMode(["--apply", "--dry-run", "--json", "--", "--apply"], {
      isTTY: true,
      env: {},
    });
    expect(safeMode.dryRun).toBe(true);
    expect(safeMode.apply).toBe(false);
    expect(safeMode.json).toBe(true);
    expect(safeMode.interactive).toBe(false);
    expect(safeMode.rest).toStrictEqual(["--apply"]);
  });
});

describe("formatBoundedLines", () => {
  it("keeps short output untouched and bounds long output with a drill-down pointer", () => {
    const short = formatBoundedLines(["a", "b"], { maxLines: 5 });
    expect(short.truncated).toBe(false);
    expect(short.text).toBe("a\nb");

    const long = formatBoundedLines(["l1", "l2", "l3", "l4"], {
      maxLines: 2,
      drillDownCommand: "mycli inspect --id 42",
    });
    expect(long.truncated).toBe(true);
    expect(long.totalLines).toBe(4);
    expect(long.shownLines).toBe(2);
    expect(long.text).toContain("l1\nl2");
    expect(long.text).toContain("2 more lines omitted");
    expect(long.text).toContain("mycli inspect --id 42");
  });
});

describe("createCliOutput", () => {
  it("keeps stdout pure JSON in --json mode while routing progress to stderr", () => {
    const out: string[] = [];
    const err: string[] = [];
    const cli = createCliOutput(
      { json: true },
      {
        stdout: (chunk) => out.push(chunk),
        stderr: (chunk) => err.push(chunk),
      },
    );

    cli.progress("scanning 12 records...");
    cli.result({ ok: true, count: 12 }, "12 records");

    expect(err.join("")).toBe("scanning 12 records...\n");
    expect(JSON.parse(out.join(""))).toStrictEqual({ ok: true, count: 12 });

    const code = cli.error("refused without --apply", EXIT_CODE.BLOCKED, { hint: "pass --apply" });
    expect(code).toBe(EXIT_CODE.BLOCKED);
    expect(JSON.parse(out[1] ?? "")).toStrictEqual({
      ok: false,
      exitCode: 3,
      error: "refused without --apply",
      hint: "pass --apply",
    });
  });
});

describe("recordUndoEntry", () => {
  it("appends JSONL undo records with timestamp and recovery command", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "coding-kit-undo-"));
    try {
      const journal = path.join(dir, "state", "undo.jsonl");
      recordUndoEntry(journal, {
        action: "archive-user",
        target: "usr_123",
        undoCommand: "mycli restore-user usr_123 --apply",
      });
      const lines = readFileSync(journal, "utf8").trim().split("\n");
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? "")).toMatchObject({
        action: "archive-user",
        undoCommand: "mycli restore-user usr_123 --apply",
      });
      expect(lines[0]).toMatch(/"timestamp":"\d{4}-\d{2}-\d{2}T/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** Counts its calls, and fails the first `failures` of them. */
function flaky<T>(value: T, failures: number): { readonly calls: () => number; readonly read: () => Promise<T> } {
  let calls = 0;
  return {
    calls: () => calls,
    read: () => {
      calls += 1;
      return calls <= failures ? Promise.reject(new Error(`timeout ${String(calls)}`)) : Promise.resolve(value);
    },
  };
}

describe("writeOnceVerify", () => {
  const equals = (written: string, stored: string): boolean => written === stored;

  it("returns what is stored when it is what was written", async () => {
    const store = new Map<string, string>();
    const outcome = await writeOnceVerify({
      write: () => {
        store.set("plan", "pro");
        return "PRO";
      },
      readBack: () => store.get("plan") ?? "",
      equals: (written, stored) => written.toLowerCase() === stored,
    });
    expect(outcome).toStrictEqual({ ok: true, value: "pro" });
  });

  it("sends a write that failed once, and says that nobody knows if it landed", async () => {
    const write = flaky("pro", 1);
    const readBack = vi.fn<() => string>(() => "pro");
    const outcome = await writeOnceVerify({ write: write.read, readBack, equals });
    expect(outcome).toStrictEqual({ ok: false, stage: "write", unverified: true, error: new Error("timeout 1") });
    expect(write.calls()).toBe(1);
    // The old value can be the same as the new one, so a read proves nothing here.
    expect(readBack).not.toHaveBeenCalled();
  });

  it.each([
    ["another value is stored", () => "free", false],
    ["the read back fails", () => Promise.reject(new Error("offline")), true],
  ])("fails when %s", async (_name, readBack, unverified) => {
    const outcome = await writeOnceVerify<string>({ write: () => "pro", readBack, equals });
    expect(outcome).toMatchObject({ ok: false, stage: "verify", unverified });
  });

  it("doesn't put the values in the error: one can be a secret", async () => {
    const outcome = await writeOnceVerify({ write: () => "hunter2", readBack: () => "hunter1", equals });
    expect(outcome.ok ? "" : String(outcome.error)).toMatch(/^Error: (?!.*hunter)/);
  });

  it("catches a write and a comparison that throw at once", async () => {
    const boom = (): never => {
      throw new Error("boom");
    };
    const failed = { ok: false, unverified: true, error: new Error("boom") };
    expect(await writeOnceVerify({ write: boom, readBack: () => "", equals })).toStrictEqual({
      ...failed,
      stage: "write",
    });
    expect(await writeOnceVerify({ write: () => "", readBack: () => "", equals: boom })).toStrictEqual({
      ...failed,
      stage: "verify",
    });
  });

  it("isn't sent again by a retry around it, and retries only the read inside", async () => {
    const write = flaky("pro", 9);
    await retryRead(() => writeOnceVerify({ write: write.read, readBack: () => "pro", equals }));
    expect(write.calls()).toBe(1);

    const landed = flaky("pro", 0);
    const stored = flaky("pro", 2);
    const readBack = (): Promise<string> => retryRead(stored.read, { sleep: () => Promise.resolve() });
    expect(await writeOnceVerify({ write: landed.read, readBack, equals })).toStrictEqual({ ok: true, value: "pro" });
    expect([landed.calls(), stored.calls()]).toStrictEqual([1, 3]);
  });
});

describe("retryRead", () => {
  const recorded = (): { readonly waits: number[]; readonly sleep: (ms: number) => Promise<void> } => {
    const waits: number[] = [];
    return { waits, sleep: (ms) => Promise.resolve(void waits.push(ms)) };
  };

  it("waits twice as long each time, and stops when the read works", async () => {
    const { waits, sleep } = recorded();
    const { calls, read } = flaky("rows", 3);
    expect(await retryRead(read, { maxAttempts: 5, baseDelayMs: 100, sleep })).toBe("rows");
    expect(calls()).toBe(4);
    expect(waits).toStrictEqual([100, 200, 400]);
  });

  it("throws the last error after three attempts, without a wait at the end", async () => {
    const { waits, sleep } = recorded();
    const { calls, read } = flaky("rows", 9);
    await expect(retryRead(read, { sleep })).rejects.toThrow("timeout 3");
    expect(calls()).toBe(3);
    expect(waits).toStrictEqual([250, 500]);
  });

  it("never waits more than five seconds", async () => {
    const { waits, sleep } = recorded();
    await expect(retryRead(flaky("", 99).read, { maxAttempts: 9, sleep })).rejects.toThrow("timeout 9");
    expect(Math.max(...waits)).toBe(5_000);
  });

  it.each([0, -1, Number.NaN])("reads once with maxAttempts %s", async (maxAttempts) => {
    const { calls, read } = flaky("", 9);
    await expect(retryRead(read, { maxAttempts, sleep: () => Promise.resolve() })).rejects.toThrow("timeout 1");
    expect(calls()).toBe(1);
  });

  it("waits for real by default", async () => {
    const started = performance.now();
    await retryRead(flaky("", 1).read, { baseDelayMs: 30 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(25);
  });
});

describe("parseLenientConfig", () => {
  type Settings = { readonly theme: "dark" | "light"; readonly retentionDays: number };
  const schema: ConfigSchema<Settings> = {
    defaults: { theme: "light", retentionDays: 7 },
    parse: {
      theme: (value) => {
        if (value !== "dark" && value !== "light") throw new Error("no theme");
        return value;
      },
      retentionDays: (value) => {
        if (typeof value !== "number" || value < 1) throw new Error("no number of days");
        return value;
      },
    },
  };
  const whole = { droppedKeys: [], readable: true, backup: undefined };
  const BROKEN = '{ "theme": "dark", ';
  const backupOf = (file: string, raw: string): string =>
    `${file}.unreadable-${createHash("sha256").update(raw).digest("hex").slice(0, 12)}`;

  function inFolder<T>(use: (file: string) => T): T {
    const dir = mkdtempSync(path.join(tmpdir(), "coding-kit-config-"));
    try {
      return use(path.join(dir, "config.json"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("reads a good file, and takes the default for a key that isn't there", () => {
    inFolder((file) => {
      const raw = JSON.stringify({ theme: "dark" });
      expect(parseLenientConfig(raw, schema, file)).toStrictEqual({
        ...whole,
        config: { theme: "dark", retentionDays: 7 },
      });
      expect(readdirSync(path.dirname(file))).toStrictEqual([]);
    });
  });

  it("drops a bad value and a name it doesn't know, alone, and keeps the original", () => {
    inFolder((file) => {
      const raw = '{ "theme": "dark", "retentionDays": "lots", "them": "dark", "__proto__": { "theme": "x" } }';
      expect(parseLenientConfig(raw, schema, file)).toStrictEqual({
        config: { theme: "dark", retentionDays: 7 },
        droppedKeys: ["retentionDays", "them", "__proto__"],
        readable: true,
        backup: backupOf(file, raw),
      });
      expect(readFileSync(backupOf(file, raw), "utf8")).toBe(raw);
    });
  });

  it.each([BROKEN, "", "[]", "null", '"dark"'])("starts with the defaults on %j", (raw) => {
    inFolder((file) => {
      expect(parseLenientConfig(raw, schema, file)).toStrictEqual({
        config: schema.defaults,
        droppedKeys: [],
        readable: false,
        backup: backupOf(file, raw),
      });
      expect(readFileSync(backupOf(file, raw), "utf8")).toBe(raw);
      // It may hold a token, so it is for its owner only.
      const othersMay = process.platform === "win32" ? 0 : statSync(backupOf(file, raw)).mode & 0o077;
      expect(othersMay).toBe(0);
    });
  });

  it("keeps the only copy when a save broke off after it and left the file empty", () => {
    inFolder((file) => {
      const first = parseLenientConfig(BROKEN, schema, file).backup;
      const second = parseLenientConfig("", schema, file).backup;
      expect(second).toBe(`${file}.unreadable-e3b0c44298fc`);
      expect(readFileSync(first ?? "", "utf8")).toBe(BROKEN);
    });
  });

  it("keeps one copy of a file that stays broken", () => {
    inFolder((file) => {
      const starts = [1, 2, 3].map(() => parseLenientConfig(BROKEN, schema, file).backup);
      expect(starts).toStrictEqual(Array.from(starts, () => backupOf(file, BROKEN)));
      expect(readdirSync(path.dirname(file))).toHaveLength(1);
    });
  });

  it.runIf(process.platform !== "win32").each([
    [
      "a link to another file",
      (at: string, other: string) => {
        symlinkSync(other, at);
      },
    ],
    [
      "a link to nothing",
      (at: string, other: string) => {
        symlinkSync(`${other}-gone`, at);
      },
    ],
    [
      "a folder",
      (at: string) => {
        mkdirSync(at);
      },
    ],
    [
      "a copy that broke off",
      (at: string) => {
        writeFileSync(at, BROKEN.slice(0, 4));
      },
    ],
  ])("doesn't call it saved when %s has the name of the copy", (_name, plant) => {
    inFolder((file) => {
      const other = path.join(path.dirname(file), "other.txt");
      writeFileSync(other, BROKEN);
      plant(backupOf(file, BROKEN), other);
      const before = lstatSync(backupOf(file, BROKEN)).ino;
      expect(parseLenientConfig(BROKEN, schema, file).backup).toBeUndefined();
      expect(lstatSync(backupOf(file, BROKEN)).ino).toBe(before);
      expect(readFileSync(other, "utf8")).toBe(BROKEN);
      expect(readdirSync(path.dirname(file))).toHaveLength(2);
    });
  });

  it("starts without a copy when there is no path, or none can be written there", () => {
    const lost = { config: schema.defaults, droppedKeys: [], readable: false, backup: undefined };
    expect(parseLenientConfig("{", schema)).toStrictEqual(lost);
    inFolder((file) => {
      expect(parseLenientConfig("{", schema, path.join(file, "no", "folder.json"))).toStrictEqual(lost);
    });
  });

  it("reads the mark that Windows editors put at the start of a file", () => {
    const raw = `\uFEFF${JSON.stringify({ retentionDays: 30 })}`;
    expect(parseLenientConfig(raw, schema)).toStrictEqual({ ...whole, config: { theme: "light", retentionDays: 30 } });
  });

  it("leaves the defaults as they were, at any depth", () => {
    parseLenientConfig('{ "theme": "dark" }', schema);
    expect(schema.defaults.theme).toBe("light");

    const nested: ConfigSchema<{ window: { width: number } }> = {
      defaults: { window: { width: 800 } },
      parse: { window: () => ({ width: 1 }) },
    };
    parseLenientConfig("{}", nested).config.window.width = 5;
    expect(parseLenientConfig("{}", nested).config.window.width).toBe(800);
  });

  it("loses nothing with the line that tells an editor the schema", () => {
    inFolder((file) => {
      const raw = JSON.stringify({ $schema: "https://example.com/config.json", theme: "dark" });
      expect(parseLenientConfig(raw, schema, file)).toStrictEqual({
        ...whole,
        config: { theme: "dark", retentionDays: 7 },
      });
    });
  });
});
