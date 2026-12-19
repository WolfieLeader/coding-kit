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
  const args = process.argv.slice(2);
  let program = "tsrs";
  let project = "tsconfig.json";
  let maxTotalSeconds: number | undefined;
  let maxCheckSeconds: number | undefined;
  let maxMemoryK: number | undefined;
  let maxInstantiations: number | undefined;

  const parseBudgetNumber = (flag: string, raw: string): number => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      console.error(`typecheck budget: invalid numeric value for ${flag}: ${raw}`);
      process.exit(2);
    }
    return num;
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const next = args[i + 1];
    if (arg === "--program" && next !== undefined) {
      program = next;
      i += 1;
    } else if (arg === "--project" && next !== undefined) {
      project = next;
      i += 1;
    } else if (arg === "--max-total-s" && next !== undefined) {
      maxTotalSeconds = parseBudgetNumber(arg, next);
      i += 1;
    } else if (arg === "--max-check-s" && next !== undefined) {
      maxCheckSeconds = parseBudgetNumber(arg, next);
      i += 1;
    } else if (arg === "--max-memory-k" && next !== undefined) {
      maxMemoryK = parseBudgetNumber(arg, next);
      i += 1;
    } else if (arg === "--max-instantiations" && next !== undefined) {
      maxInstantiations = parseBudgetNumber(arg, next);
      i += 1;
    }
  }

  const res = spawnSync(program, ["--noEmit", "--extendedDiagnostics", "-p", project], {
    encoding: "utf8",
  });
  if (res.error !== undefined) {
    console.error(`typecheck budget: failed to run ${program}: ${res.error.message}`);
    process.exit(1);
  }
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
  if (res.status !== 0) {
    console.error(combined.trim() || `typecheck budget: ${program} exited with status ${String(res.status)}`);
    process.exit(res.status ?? 1);
  }

  const metrics = parseExtendedDiagnostics(combined);
  const check = checkTypecheckBudget(metrics, {
    ...(maxTotalSeconds !== undefined ? { maxTotalSeconds } : {}),
    ...(maxCheckSeconds !== undefined ? { maxCheckSeconds } : {}),
    ...(maxMemoryK !== undefined ? { maxMemoryK } : {}),
    ...(maxInstantiations !== undefined ? { maxInstantiations } : {}),
  });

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
