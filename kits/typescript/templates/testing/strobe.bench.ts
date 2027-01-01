// Copy-and-adapt performance check with strobe (https://github.com/anomalyco/strobe, tried with @hona/strobe 0.44.1).
//
// A pull request that says "faster", or "no slower" for a refactor, shows a verdict. strobe runs the old and the new one
// in turn, in pairs, and says how sure it is. One run of each proves nothing.
//
// This file is both the bench and the gate:
//
//   pnpm add -D @hona/strobe
//
//   # Two commands. Passes only when the second one is faster:
//   node tests/strobe.bench.ts --base="node old.js" --head="node new.js"
//   # A refactor. Passes when it is at most 2% worse:
//   node tests/strobe.bench.ts --base="node old.js" --head="node new.js" --noworse=2%
//   # The cases below, on a build of `main` and on this folder:
//   node tests/strobe.bench.ts --bench=tests/strobe.bench.ts --base=git:main --head=.
//   # Faster, and the memory holds. What stands after `--` goes to strobe:
//   node tests/strobe.bench.ts --claim=faster --noworse=memory.peak=2% … -- --pairs 12
//
// It exits with 0 (proven), 1 (not proven) or 2 (wrong usage, or strobe broke).
//
// Why not strobe's own exit code: it is 0 for `worse` too. `--require-verdict` ends with 5 when nothing is decided and
// 4 when strobe refused to measure, but only `verdict_kind` in its JSON says which way it went.
//
// A computer that others share, such as a runner of GitHub, can't time anything: strobe refuses. Run this on your own
// computer or a runner of your own, and only `strobe bench <file> --head . --check` in CI: does each case still run?
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

/** What a case gets from strobe. With the package installed, take `Context` from it. */
type CommandContext = { readonly exec: () => Promise<unknown> };

/**
 * The bench. Put your own commands here, one case for each thing that people wait for. `bench(…)` and `cli(…)` from
 * `@hona/strobe` return the same objects and add their types. They have `web`, `script` and `native` targets too.
 */
export default {
  targets: { command: { kind: "cli", run: "node --version" } },
  cases: {
    "start the command": { primary: "cpu.work", run: (ctx: CommandContext) => ctx.exec() },
  },
};

const CLAIMS = ["faster", "no-worse"] as const;
export type StrobeClaim = (typeof CLAIMS)[number];

export type StrobeComparison = {
  /** The old one: a command, or a build such as `git:main` with `bench`. */
  readonly base: string;
  readonly head: string;
  /** A bench file. Without one, `base` and `head` are commands. */
  readonly bench?: string | undefined;
  /** The metric that decides, such as `cpu.work` or `run.duration`. */
  readonly primary?: string | undefined;
  /** `2%` for the primary, or `memory.peak=2%,…` by name. */
  readonly noworse?: string | undefined;
};

/** The arguments for strobe. They always ask for a verdict, and for JSON. */
export function strobeArgs({ base, head, bench, primary, noworse }: StrobeComparison): readonly string[] {
  if (base.trim() === "" || head.trim() === "") throw new Error("name both the --base and the --head to compare");
  if (base.trim() === head.trim()) throw new Error("--base and --head are the same, so there is nothing to compare");
  return [
    ...(bench === undefined ? ["run"] : ["bench", bench]),
    "--base",
    base,
    "--head",
    head,
    ...(primary === undefined ? [] : ["--primary", primary]),
    ...(noworse === undefined ? [] : ["--noworse", noworse]),
    "--json",
    "--require-verdict",
  ];
}

export type StrobeJudgement = {
  /** Only `proven` backs the claim. `broken` says nothing about the code: strobe itself failed. */
  readonly result: "proven" | "worse" | "unproven" | "refused" | "broken";
  readonly message: string;
};

/**
 * The kinds of verdict that prove a claim, once they are decided. All others don't: `same`, `unclear`, `underpowered`,
 * `saturated`, `stopped`, `untested`, `descriptive`, and one that a later strobe adds.
 */
const PROOF: Readonly<Record<StrobeClaim, readonly string[]>> = {
  faster: ["better"],
  "no-worse": ["no_worse", "better"],
};

/** The metrics that `--noworse` names. `2%` or `0.02` alone is for the primary, which each case has. */
function namedMetrics(noworse: string): readonly string[] {
  const names = noworse.split(",").map((part) => part.replace(/=.*/, "").trim());
  return names.filter((name) => name !== "" && !/^[\d.]+%?$/.test(name));
}

/** Reads what strobe printed with `--json`, and the code that it ended with. `noworse` is what it was asked to hold. */
export function judgeStrobe(
  claim: StrobeClaim,
  exitCode: number | null,
  stdout: string,
  noworse = "",
): StrobeJudgement {
  const report = parseRecord(stdout);
  if (typeof report?.["error"] === "string") {
    return { result: exitCode === 4 ? "refused" : "broken", message: report["error"] };
  }
  if (report?.["kind"] === undefined) return { result: "broken", message: "strobe printed no result" };

  const { kind, stopped, plan, series } = report;
  if (kind !== "experiment") return unproven("this run compared nothing");
  if (isRecord(plan) && plan["aa"] === true) return unproven("this compared the head with itself");
  if (isRecord(stopped)) return unproven(`strobe stopped early: ${String(stopped["why"])}`);

  const cases = Array.isArray(series) ? series.filter(isRecord) : [];
  if (cases.length === 0) return unproven("no case ran");
  const named = namedMetrics(noworse);
  const judged = cases.flatMap(({ label, primary, secondaries }) => {
    const others = Array.isArray(secondaries) ? secondaries.filter(isRecord) : [];
    // strobe marks the metrics that `--noworse` holds, and the rest is only shown.
    const held = others.filter((row) => "noworse" in row || named.includes(String(row["metric"])));
    // It leaves out one that it couldn't measure.
    const measured = new Set([primary, ...others].map((row) => (isRecord(row) ? row["metric"] : undefined)));
    const rows = [
      judgeRow(primary, PROOF[claim]),
      ...held.map((row) => judgeRow(row, PROOF["no-worse"])),
      ...named.filter((name) => !measured.has(name)).map((name) => unproven(`${name}: strobe measured nothing`)),
    ];
    const name = cases.length === 1 ? "" : `${String(label)}: `;
    return rows.map(({ result, message }) => ({ result, message: `${name}${message}` }));
  });
  for (const result of ["worse", "refused", "unproven"] as const) {
    const bad = judged.filter((row) => row.result === result);
    if (bad.length > 0) return { result, message: messages(bad) };
  }

  if (exitCode === 0) return { result: "proven", message: messages(judged) };
  if (exitCode === 4) return { result: "refused", message: "strobe refused a part of it" };
  if (exitCode === 5) return unproven("strobe left a part of it undecided");
  return { result: "broken", message: `strobe ended with ${String(exitCode)}` };
}

const unproven = (message: string): StrobeJudgement => ({ result: "unproven", message });
const messages = (rows: readonly StrobeJudgement[]): string => rows.map(({ message }) => message).join("; ");

/** One metric. `proof` has the kinds of verdict that are good enough for it. */
function judgeRow(row: unknown, proof: readonly string[]): StrobeJudgement {
  if (!isRecord(row)) return unproven("a case has no verdict");
  const { metric, verdict, verdict_kind: kind, decided, warned, refusal } = row;
  const message = `${String(metric)}: ${String(verdict)}${change(row)}`;
  if (kind === "worse") return { result: "worse", message };
  if (kind === "refused") {
    const why = isRecord(refusal) ? refusal["summary"] : verdict;
    return { result: "refused", message: `${String(metric)}: ${String(why)}` };
  }
  if (typeof kind !== "string" || !proof.includes(kind)) return unproven(message);
  if (decided !== true) return unproven(`${message}, not decided`);
  // strobe asks to confirm these before anyone relies on them.
  if (warned === true) return unproven(`${message}, with a warning: run it again`);
  return { result: "proven", message };
}

/** `, -24.6% (-29.1% to -18.9%) over 8 pairs`, or nothing when the change isn't relative. */
function change({ relative, estimate, lo, hi, n }: Readonly<Record<string, unknown>>): string {
  if (relative !== true || typeof estimate !== "number" || typeof lo !== "number" || typeof hi !== "number") return "";
  const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;
  return `, ${percent(estimate)} (${percent(lo)} to ${percent(hi)}) over ${String(n)} pairs`;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRecord(text: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The program of the installed package, so that the lockfile decides which version runs. */
function findStrobe(): string {
  const manifest = createRequire(import.meta.url).resolve("@hona/strobe/package.json");
  const bin = parseRecord(readFileSync(manifest, "utf8"))?.["bin"];
  return path.join(path.dirname(manifest), isRecord(bin) ? String(bin["strobe"]) : "bin/strobe.js");
}

function runCli(): number {
  const text = { type: "string" } as const;
  const { values, positionals } = parseArgs({
    options: { base: text, head: text, bench: text, primary: text, noworse: { ...text, multiple: true }, claim: text },
    allowPositionals: true,
  });
  if (positionals.some((arg) => arg.startsWith("--noworse"))) throw new Error("--noworse goes before the --");
  const noworse = values.noworse?.join(",");
  const claim = CLAIMS.find((name) => name === (values.claim ?? (noworse === undefined ? "faster" : "no-worse")));
  if (claim === undefined) throw new Error(`--claim is one of: ${CLAIMS.join(", ")}`);
  const args = strobeArgs({ ...values, noworse, base: values.base ?? "", head: values.head ?? "" });

  const { status, stdout } = spawnSync(process.execPath, [findStrobe(), ...args, ...positionals], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    // Its progress is for the person who waits.
    stdio: ["ignore", "pipe", "inherit"],
  });
  const { result, message } = judgeStrobe(claim, status, stdout, noworse);
  const line = `${claim}: ${result}. ${message}`;
  (result === "proven" ? process.stdout : process.stderr).write(`${line}\n`);
  if (result === "broken") return 2;
  return result === "proven" ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = runCli();
  } catch (error) {
    process.stderr.write(`strobe.bench: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
