import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXIT_CODE,
  createCliOutput,
  formatBoundedLines,
  parseCliMode,
  recordUndoEntry,
} from "../cli.ts";

describe("parseCliMode", () => {
  it("defaults to dry-run and non-interactive in CI or non-TTY", () => {
    const mode = parseCliMode(["sync", "--target", "staging"], { isTTY: false, env: {} });
    expect(mode.dryRun).toBe(true);
    expect(mode.apply).toBe(false);
    expect(mode.interactive).toBe(false);
    expect(mode.rest).toEqual(["sync", "--target", "staging"]);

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
    expect(safeMode.rest).toEqual(["--apply"]);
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
    expect(JSON.parse(out.join(""))).toEqual({ ok: true, count: 12 });

    const code = cli.error("refused without --apply", EXIT_CODE.BLOCKED, { hint: "pass --apply" });
    expect(code).toBe(EXIT_CODE.BLOCKED);
    expect(JSON.parse(out[1] ?? "")).toEqual({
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
      const parsed = JSON.parse(lines[0] ?? "") as Record<string, unknown>;
      expect(parsed["action"]).toBe("archive-user");
      expect(parsed["undoCommand"]).toBe("mycli restore-user usr_123 --apply");
      expect(typeof parsed["timestamp"]).toBe("string");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
