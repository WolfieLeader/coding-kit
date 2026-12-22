import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export type TypecheckMetrics = {
  readonly files?: number;
  readonly instantiations?: number;
  readonly memoryUsedK?: number;
  readonly checkTimeSeconds?: number;
  readonly totalTimeSeconds?: number;
};

export type TypecheckBudget = {
  readonly maxTotalSeconds?: number;
  readonly maxCheckSeconds?: number;
  readonly maxMemoryK?: number;
  readonly maxInstantiations?: number;
};

export type BudgetCheckResult = {
  readonly ok: boolean;
  readonly metrics: TypecheckMetrics;
  readonly violations: readonly string[];
};

export type ParsedProfileArgs =
  | {
      readonly ok: true;
      readonly program: string;
      readonly project: string;
      readonly budget: TypecheckBudget;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

function matchNumber(output: string, re: RegExp): number | undefined {
  const m = re.exec(output);
  if (m?.[1] === undefined) {
    return undefined;
  }
  const value = Number(m[1]);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Parse `tsrs --extendedDiagnostics` or `tsc --extendedDiagnostics` output.
 */
export function parseExtendedDiagnostics(output: string): TypecheckMetrics {
  const files = matchNumber(output, /^Files:\s+(\d+)/m);
  const instantiations = matchNumber(output, /^Instantiations:\s+(\d+)/m);
  const memoryUsedK = matchNumber(output, /^Memory used:\s+(\d+)K/m);
  const checkTimeSeconds = matchNumber(output, /^Check time:\s+([\d.]+)s/m);
  const totalTimeSeconds = matchNumber(output, /^Total time:\s+([\d.]+)s/m);

  return {
    ...(files !== undefined ? { files } : {}),
    ...(instantiations !== undefined ? { instantiations } : {}),
    ...(memoryUsedK !== undefined ? { memoryUsedK } : {}),
    ...(checkTimeSeconds !== undefined ? { checkTimeSeconds } : {}),
    ...(totalTimeSeconds !== undefined ? { totalTimeSeconds } : {}),
  };
}

const BUDGET_FLAGS: ReadonlyMap<string, keyof TypecheckBudget> = new Map([
  ["--max-total-s", "maxTotalSeconds"],
  ["--max-check-s", "maxCheckSeconds"],
  ["--max-memory-k", "maxMemoryK"],
  ["--max-instantiations", "maxInstantiations"],
]);

/**
 * Parse CLI flags supporting both `--flag value` and `--flag=value`.
 * Rejects unknown flags, missing values, invalid numbers, and runs with zero budgets.
 */
export function parseProfileArgs(args: readonly string[]): ParsedProfileArgs {
  const names = { program: "tsrs", project: "tsconfig.json" };
  const budget: { -readonly [Name in keyof TypecheckBudget]: TypecheckBudget[Name] } = {};
  const fail = (problem: string): ParsedProfileArgs => ({ ok: false, error: `typecheck budget: ${problem}` });

  const rest = [...args];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    const [flag = "", ...inline] = arg.split("=");
    const name = flag === "--program" ? "program" : flag === "--project" ? "project" : undefined;
    const limit = BUDGET_FLAGS.get(flag);
    if (name === undefined && limit === undefined) return fail(`unknown flag "${arg}"`);

    const value = inline.length > 0 ? inline.join("=") : (rest.shift() ?? "");
    if (name !== undefined) {
      if (value === "") return fail(`missing value for ${flag}`);
      names[name] = value;
    }
    if (limit !== undefined) {
      if (value.trim() === "") return fail(`missing numeric value for ${flag}`);
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0) return fail(`invalid numeric value for ${flag}: ${value}`);
      budget[limit] = number;
    }
  }

  if (
    budget.maxTotalSeconds === undefined &&
    budget.maxCheckSeconds === undefined &&
    budget.maxMemoryK === undefined &&
    budget.maxInstantiations === undefined
  ) {
    return {
      ok: false,
      error:
        "typecheck budget: supply at least one budget flag (--max-total-s, --max-check-s, --max-memory-k, --max-instantiations)",
    };
  }

  return { ok: true, ...names, budget };
}

/**
 * Enforce compile-time performance budgets so slow type inference or runaway
 * generic instantiations are caught in CI before they slow down every agent turn.
 */
export function checkTypecheckBudget(
  metrics: TypecheckMetrics,
  budget: TypecheckBudget,
): BudgetCheckResult {
  const violations: string[] = [];

  if (budget.maxTotalSeconds !== undefined) {
    if (!Number.isFinite(budget.maxTotalSeconds) || budget.maxTotalSeconds < 0) {
      violations.push(`invalid maxTotalSeconds budget: ${String(budget.maxTotalSeconds)}`);
    } else if (metrics.totalTimeSeconds === undefined) {
      violations.push("missing 'Total time' metric in --extendedDiagnostics output");
    } else if (metrics.totalTimeSeconds > budget.maxTotalSeconds) {
      violations.push(
        `Total time ${String(metrics.totalTimeSeconds)}s exceeded budget ${String(budget.maxTotalSeconds)}s`,
      );
    }
  }

  if (budget.maxCheckSeconds !== undefined) {
    if (!Number.isFinite(budget.maxCheckSeconds) || budget.maxCheckSeconds < 0) {
      violations.push(`invalid maxCheckSeconds budget: ${String(budget.maxCheckSeconds)}`);
    } else if (metrics.checkTimeSeconds === undefined) {
      violations.push("missing 'Check time' metric in --extendedDiagnostics output");
    } else if (metrics.checkTimeSeconds > budget.maxCheckSeconds) {
      violations.push(
        `Check time ${String(metrics.checkTimeSeconds)}s exceeded budget ${String(budget.maxCheckSeconds)}s`,
      );
    }
  }

  if (budget.maxMemoryK !== undefined) {
    if (!Number.isFinite(budget.maxMemoryK) || budget.maxMemoryK < 0) {
      violations.push(`invalid maxMemoryK budget: ${String(budget.maxMemoryK)}`);
    } else if (metrics.memoryUsedK === undefined) {
      violations.push("missing 'Memory used' metric in --extendedDiagnostics output");
    } else if (metrics.memoryUsedK > budget.maxMemoryK) {
      violations.push(
        `Memory used ${String(metrics.memoryUsedK)}K exceeded budget ${String(budget.maxMemoryK)}K`,
      );
    }
  }

  if (budget.maxInstantiations !== undefined) {
    if (!Number.isFinite(budget.maxInstantiations) || budget.maxInstantiations < 0) {
      violations.push(`invalid maxInstantiations budget: ${String(budget.maxInstantiations)}`);
    } else if (metrics.instantiations === undefined) {
      violations.push("missing 'Instantiations' metric in --extendedDiagnostics output");
    } else if (metrics.instantiations > budget.maxInstantiations) {
      violations.push(
        `Instantiations ${String(metrics.instantiations)} exceeded budget ${String(budget.maxInstantiations)}`,
      );
    }
  }

  return {
    ok: violations.length === 0,
    metrics,
    violations,
  };
}

function main(): void {
  const parsed = parseProfileArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(parsed.error);
    process.exit(2);
  }

  const res = spawnSync(parsed.program, ["--noEmit", "--extendedDiagnostics", "-p", parsed.project], {
    encoding: "utf8",
  });
  if (res.error !== undefined) {
    console.error(`typecheck budget: failed to run ${parsed.program}: ${res.error.message}`);
    process.exit(1);
  }
  const combined = `${res.stdout}\n${res.stderr}`;
  if (res.status !== 0) {
    console.error(combined.trim() || `typecheck budget: ${parsed.program} exited with status ${String(res.status)}`);
    process.exit(res.status ?? 1);
  }

  const metrics = parseExtendedDiagnostics(combined);
  const check = checkTypecheckBudget(metrics, parsed.budget);

  if (!check.ok) {
    for (const violation of check.violations) {
      console.error(`typecheck budget: ${violation}`);
    }
    process.exit(1);
  }

  console.log(`typecheck budget ok: ${JSON.stringify(metrics)}`);
}

const invoked = process.argv[1];
if (invoked !== undefined && path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
