import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import benchFile, { type StrobeClaim, judgeStrobe, strobeArgs } from "./strobe.bench.ts";

type Row = Readonly<Record<string, unknown>>;

/** As strobe 0.44.1 printed it for a command that got faster, without the parts that nobody reads here. */
const BETTER: Row = {
  metric: "cpu.work",
  n: 8,
  base: 37.8,
  head: 28.0485,
  estimate: -0.24554617,
  lo: -0.290995965,
  hi: -0.188506582,
  relative: true,
  bound: 0.02,
  verdict: "less",
  verdict_kind: "better",
  decided: true,
};
const NO_WORSE: Row = {
  ...BETTER,
  noworse: 0.02,
  verdict: "no worse (≤2%, less)",
  verdict_kind: "no_worse",
};
/** A metric that `--noworse` holds, when the primary isn't decided. */
const UNTESTED: Row = { metric: "memory.peak", noworse: 0.02, verdict: "—", verdict_kind: "untested", decided: false };

const experiment = (primary: unknown, rest: Row = {}, secondaries: readonly Row[] = []): string =>
  JSON.stringify({
    kind: "experiment",
    decided: true,
    stopped: null,
    plan: { aa: false },
    series: [{ label: "run · command", primary, secondaries }],
    ...rest,
  });
const judge = (claim: StrobeClaim, stdout: string, exitCode: number | null = 0): string =>
  judgeStrobe(claim, exitCode, stdout).result;

describe("judgeStrobe", () => {
  // Every kind that the schema of strobe's results has (`verdictKind` in schema/result.v1.json).
  it.each([
    ["better", "proven", "proven"],
    ["no_worse", "unproven", "proven"],
    ["worse", "worse", "worse"],
    ["same", "unproven", "unproven"],
    ["unclear", "unproven", "unproven"],
    ["underpowered", "unproven", "unproven"],
    ["saturated", "unproven", "unproven"],
    ["stopped", "unproven", "unproven"],
    ["untested", "unproven", "unproven"],
    ["descriptive", "unproven", "unproven"],
    ["refused", "refused", "refused"],
    ["a_kind_of_next_year", "unproven", "unproven"],
  ])("reads %s as %s for `faster`, and as %s for `no-worse`", (verdict_kind, faster, noWorse) => {
    // Decided and with exit code 0, as strobe ends for `worse` too: only the kind may count.
    const stdout = experiment({ ...BETTER, verdict_kind });
    expect([judge("faster", stdout), judge("no-worse", stdout)]).toStrictEqual([faster, noWorse]);
  });

  it("says how much, how sure and over how many pairs", () => {
    expect(judgeStrobe("faster", 0, experiment(BETTER))).toStrictEqual({
      result: "proven",
      message: "cpu.work: less, -24.6% (-29.1% to -18.9%) over 8 pairs",
    });
  });

  it.each([
    ["isn't decided", { decided: false }],
    ["has a warning on it", { warned: true }],
  ])("doesn't take a good verdict that %s", (_name, change) => {
    expect(judge("faster", experiment({ ...BETTER, ...change }))).toBe("unproven");
    expect(judge("no-worse", experiment({ ...NO_WORSE, ...change }))).toBe("unproven");
  });

  it("holds what `--noworse` names beside the primary", () => {
    const held = (row: Row): string => judge("faster", experiment(BETTER, {}, [row]));
    expect(held({ ...NO_WORSE, metric: "memory.peak" })).toBe("proven");
    expect(held(UNTESTED)).toBe("unproven");
    expect(held({ ...UNTESTED, verdict_kind: "worse", decided: true })).toBe("worse");
    // Not named, so it is only shown.
    expect(held({ metric: "io.read", verdict_kind: "untested", decided: false })).toBe("proven");
  });

  it.each([
    ["memory.peak=2%", "unproven"],
    ["2%,memory.peak=2%", "unproven"],
    [" memory.peak = 2% ", "unproven"],
    ["count.git", "unproven"],
    // Without a name it is for the primary, which each case has.
    ["2%", "proven"],
    ["0.02", "proven"],
    ["cpu.work=2%", "proven"],
    ["io.read=2%", "proven"],
    ["", "proven"],
  ])("needs a row for each metric that `--noworse=%s` names", (noworse, result) => {
    const shown: Row = { ...NO_WORSE, metric: "io.read" };
    expect(judgeStrobe("no-worse", 0, experiment(NO_WORSE, {}, [shown]), noworse).result).toBe(result);
  });

  it("judges a metric that `--noworse` names, also when strobe doesn't mark it", () => {
    const row: Row = { metric: "memory.peak", verdict_kind: "descriptive", decided: false };
    expect(judge("faster", experiment(BETTER, {}, [row]))).toBe("proven");
    expect(judgeStrobe("faster", 0, experiment(BETTER, {}, [row]), "memory.peak=2%").result).toBe("unproven");
  });

  it("needs that row in each case, and says which one has none", () => {
    const held: Row = { ...NO_WORSE, metric: "memory.peak" };
    const series = [
      { label: "open", primary: BETTER, secondaries: [held] },
      { label: "close", primary: BETTER, secondaries: [] },
    ];
    expect(judgeStrobe("faster", 0, experiment(null, { series }), "memory.peak=2%")).toStrictEqual({
      result: "unproven",
      message: "close: memory.peak: strobe measured nothing",
    });
  });

  it("needs each case of a bench file, and names the worst", () => {
    const series = [BETTER, { ...BETTER, verdict_kind: "unclear" }, { ...BETTER, metric: "a", verdict_kind: "worse" }];
    const stdout = experiment(null, {
      series: series.map((primary, at) => ({ label: `case ${String(at)}`, primary })),
    });
    const { result, message } = judgeStrobe("faster", 0, stdout);
    expect(result).toBe("worse");
    expect(message).toMatch(/^case 2: a: /);
  });

  it.each([
    ["a check, which compares nothing", JSON.stringify({ kind: "check", passed: true, series: [{ primary: {} }] })],
    ["a file with no case", experiment(null, { series: [] })],
    ["a run that was stopped", experiment(BETTER, { stopped: { code: 130, why: "stopped by Ctrl-C", not_run: [] } })],
    ["a command against itself", experiment(BETTER, { plan: { aa: true } })],
    ["a case without a primary", experiment(undefined)],
  ])("doesn't take %s for a proof", (_name, stdout) => {
    expect(judge("faster", stdout)).toBe("unproven");
  });

  it("passes on why strobe refused to start", () => {
    const stdout = JSON.stringify({
      code: 4,
      error: "SharedRunner: others share this runner",
      validator: "SharedRunner",
    });
    expect(judgeStrobe("faster", 4, stdout)).toStrictEqual({
      result: "refused",
      message: "SharedRunner: others share this runner",
    });
  });

  it("passes on why a case was refused", () => {
    const refusal = { validator: "RunIncomplete", summary: "run run: `node bad.js` exited with 3" };
    const stdout = experiment({ metric: "cpu.work", verdict: "refused", verdict_kind: "refused", refusal });
    expect(judgeStrobe("faster", 4, stdout)).toStrictEqual({
      result: "refused",
      message: "cpu.work: run run: `node bad.js` exited with 3",
    });
  });

  it.each([
    [4, "refused"],
    [5, "unproven"],
    [1, "broken"],
    [124, "broken"],
    [130, "broken"],
    [null, "broken"],
  ])("believes exit code %s over a good verdict", (exitCode, result) => {
    expect(judge("faster", experiment(BETTER), exitCode)).toBe(result);
  });

  it.each(["", "strobe: unknown flag --nope", "[]", "null", '{"error":"no such command","code":1}'])(
    "calls %j broken",
    (stdout) => {
      expect(judge("faster", stdout, 1)).toBe("broken");
      expect(judge("faster", stdout, 0)).toBe("broken");
    },
  );
});

describe("strobeArgs", () => {
  it("compares two commands", () => {
    expect(strobeArgs({ base: "node old.js", head: "node new.js" })).toStrictEqual([
      "run",
      "--base",
      "node old.js",
      "--head",
      "node new.js",
      "--json",
      "--require-verdict",
    ]);
  });

  it("compares two builds with a bench file, and passes the metrics on", () => {
    const comparison = { bench: "perf/a.bench.ts", base: "git:main", head: ".", primary: "cpu.work", noworse: "2%" };
    const expected = "bench perf/a.bench.ts --base git:main --head . --primary cpu.work --noworse 2%";
    expect(strobeArgs(comparison).join(" ")).toBe(`${expected} --json --require-verdict`);
  });

  it.each([
    ["the same on both sides", { base: "node a.js", head: " node a.js" }],
    ["no base", { base: "", head: "node a.js" }],
    ["no head", { base: "node a.js", head: " " }],
  ])("refuses %s", (_name, comparison) => {
    expect(() => strobeArgs(comparison)).toThrow(/base|head/);
  });
});

describe("the bench", () => {
  it("runs its command once in each run of a case", async () => {
    const calls: string[] = [];
    for (const { primary, run } of Object.values(benchFile.cases)) {
      expect(primary).toBe("cpu.work");
      await run({ exec: () => Promise.resolve(calls.push("exec")) });
    }
    expect(calls).toStrictEqual(["exec"]);
  });
});

describe("the command", () => {
  const project = mkdtempSync(join(tmpdir(), "strobe-bench-"));
  const script = join(project, "tests/strobe.bench.ts");
  const installed = join(project, "node_modules/@hona/strobe");
  mkdirSync(join(project, "tests"));
  cpSync(join(import.meta.dirname, "strobe.bench.ts"), script);
  afterAll(() => {
    rmSync(project, { recursive: true, force: true });
  });

  /** Puts a program in place of strobe that prints this, and writes down how it was called. */
  function install(stdout: string, exitCode: number): void {
    mkdirSync(join(installed, "bin"), { recursive: true });
    writeFileSync(
      join(installed, "package.json"),
      JSON.stringify({ type: "module", bin: { strobe: "bin/strobe.js" } }),
    );
    const source = `
      import { writeFileSync } from "node:fs";
      writeFileSync("args.json", JSON.stringify(process.argv.slice(2)));
      process.stdout.write(${JSON.stringify(stdout)}, () => process.exit(${String(exitCode)}));`;
    writeFileSync(join(installed, "bin/strobe.js"), source);
  }
  const run = (...args: readonly string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
      cwd: project,
      encoding: "utf8",
    });
    return { status, stdout, stderr };
  };
  const SIDES = ["--base=node old.js", "--head=node new.js"];

  it("exits with 2 when strobe isn't installed, or the call is wrong", () => {
    rmSync(installed, { recursive: true, force: true });
    const missing = run(...SIDES);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("@hona/strobe");
    install(experiment(BETTER), 0);
    expect(run("--base=node old.js").status).toBe(2);
    expect(run(...SIDES, "--nope").status).toBe(2);
    expect(run(...SIDES, "--claim=fast").status).toBe(2);
  });

  it("exits with 0 for a proven claim, and passes the rest on to strobe", () => {
    install(experiment(BETTER), 0);
    const { status, stdout } = run(...SIDES, "--primary=cpu.work", "--", "--pairs", "12");
    expect({ status, stdout }).toStrictEqual({
      status: 0,
      stdout: "faster: proven. cpu.work: less, -24.6% (-29.1% to -18.9%) over 8 pairs\n",
    });
    const comparison = { base: "node old.js", head: "node new.js", primary: "cpu.work" };
    const args: unknown = JSON.parse(readFileSync(join(project, "args.json"), "utf8"));
    expect(args).toStrictEqual([...strobeArgs(comparison), "--pairs", "12"]);
  });

  it("takes --noworse for the claim, unless you say `faster`", () => {
    install(experiment(NO_WORSE), 0);
    expect(run(...SIDES, "--noworse=2%").status).toBe(0);
    expect(run(...SIDES, "--noworse=2%", "--claim=faster").status).toBe(1);
  });

  it("isn't proven when strobe didn't measure what --noworse names", () => {
    install(experiment(NO_WORSE), 0);
    const memory = run(...SIDES, "--noworse=memory.peak=2%");
    expect(memory).toMatchObject({ status: 1, stdout: "" });
    expect(memory.stderr).toContain("no-worse: unproven. memory.peak: strobe measured nothing");
  });

  it("passes on each --noworse, and takes none after the --", () => {
    install(experiment(NO_WORSE), 0);
    expect(run(...SIDES, "--noworse=memory.peak=2%", "--noworse=2%").status).toBe(1);
    const args: unknown = JSON.parse(readFileSync(join(project, "args.json"), "utf8"));
    expect(args).toContain("memory.peak=2%,2%");
    for (const late of [["--noworse", "memory.peak=2%"], ["--noworse=memory.peak=2%"]]) {
      const { status, stderr } = run(...SIDES, "--", ...late);
      expect(status).toBe(2);
      expect(stderr).toContain("before the --");
    }
  });

  it.each([
    ["worse, which strobe ends with 0", experiment({ ...BETTER, verdict_kind: "worse" }), 0, 1],
    ["undecided", experiment({ ...BETTER, verdict_kind: "unclear", decided: false }), 5, 1],
    ["refused", JSON.stringify({ code: 4, error: "SharedRunner" }), 4, 1],
    ["no result at all", "", 1, 2],
  ])("fails on %s", (_name, stdout, exitCode, status) => {
    install(stdout, exitCode);
    expect(run(...SIDES)).toMatchObject({ status, stdout: "" });
  });
});
