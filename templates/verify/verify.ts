import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { withSuiteLock } from "./suite-lock.ts";

type Step = {
  readonly name: string;
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly heavy?: boolean;
};

type VerifyOptions = {
  readonly full: boolean;
  readonly quiet: boolean;
  readonly baseRef: string;
};

function parseArgs(argv: readonly string[]): VerifyOptions {
  let full = false;
  let quiet = false;
  let baseRef = process.env["VERIFY_BASE"] ?? "origin/main";

  for (const arg of argv) {
    if (arg === "--full") {
      full = true;
    } else if (arg === "--quiet") {
      quiet = true;
    } else if (arg.startsWith("--base=")) {
      baseRef = arg.slice("--base=".length);
    }
  }

  return { full, quiet, baseRef };
}

const MAX_FAILURE_LINES = 80;

function cleanGitEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  const res = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8", env });
  if (res.status === 0) {
    for (const key of res.stdout.split("\n").map((s) => s.trim()).filter(Boolean)) {
      delete env[key];
    }
  } else {
    delete env["GIT_DIR"];
    delete env["GIT_WORK_TREE"];
    delete env["GIT_INDEX_FILE"];
    delete env["GIT_COMMON_DIR"];
  }
  return env;
}

const STEP_ENV = cleanGitEnv();

function gitLines(
  gitArgs: readonly string[],
  cwd: string = process.cwd(),
): { readonly ok: boolean; readonly lines: string[] } {
  const res = spawnSync("git", gitArgs, { encoding: "utf8", cwd, env: STEP_ENV });
  if (res.status !== 0) {
    return { ok: false, lines: [] };
  }
  return {
    ok: true,
    lines: res.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  };
}

export type ChangedFilesResult = {
  readonly fallbackFull: boolean;
  readonly files: readonly string[];
};

export function detectChangedFiles(baseRef: string, cwd: string = process.cwd()): ChangedFilesResult {
  const mergeBaseRes = gitLines(["merge-base", baseRef, "HEAD"], cwd);
  const mergeBase = mergeBaseRes.lines[0];
  if (!mergeBaseRes.ok || mergeBase === undefined) {
    return { fallbackFull: true, files: [] };
  }
  // `--no-renames` reports both old and new paths; include `D` so deletions still trigger checks.
  const trackedRes = gitLines(["diff", "--name-only", "--no-renames", "--diff-filter=ACMRD", mergeBase], cwd);
  const untrackedRes = gitLines(["ls-files", "--others", "--exclude-standard"], cwd);
  if (!trackedRes.ok || !untrackedRes.ok) {
    return { fallbackFull: true, files: [] };
  }
  return {
    fallbackFull: false,
    files: [...new Set([...trackedRes.lines, ...untrackedRes.lines])],
  };
}

function commandExists(name: string): boolean {
  const res = spawnSync("sh", ["-c", `command -v "$1" >/dev/null 2>&1`, "_", name], { env: STEP_ENV });
  return res.status === 0;
}

function hasPackageScript(scriptName: string): boolean {
  if (!existsSync("package.json")) {
    return false;
  }
  try {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      readonly scripts?: Readonly<Record<string, string>>;
    };
    return typeof pkg.scripts?.[scriptName] === "string";
  } catch {
    return false;
  }
}

function runStep(step: Step, quiet: boolean): boolean {
  if (!commandExists(step.program)) {
    console.error(`FAIL  ${step.name}\n  missing required tool: ${step.program}`);
    return false;
  }

  const started = Date.now();
  const res = spawnSync(step.program, step.args, {
    cwd: step.cwd ?? process.cwd(),
    env: STEP_ENV,
    encoding: "utf8",
    stdio: "pipe",
  });
  const elapsedMs = Date.now() - started;

  if (res.status !== 0) {
    console.error(`FAIL  ${step.name} (${String(elapsedMs)}ms)`);
    const out = [res.stdout, res.stderr]
      .filter((chunk) => chunk.trim().length > 0)
      .join("\n");
    if (out.length > 0) {
      const lines = out.trimEnd().split("\n");
      const shown = lines.length > MAX_FAILURE_LINES ? lines.slice(-MAX_FAILURE_LINES) : lines;
      if (lines.length > MAX_FAILURE_LINES) {
        console.error(`  ... (${String(lines.length - MAX_FAILURE_LINES)} earlier lines omitted)`);
      }
      for (const line of shown) {
        console.error(`  ${line}`);
      }
    }
    return false;
  }

  if (!quiet) {
    console.log(`ok    ${step.name} (${String(elapsedMs)}ms)`);
  }
  return true;
}

function buildSteps(options: VerifyOptions): readonly Step[] {
  const detected = options.full
    ? { fallbackFull: true, files: [] as readonly string[] }
    : detectChangedFiles(options.baseRef);
  const runFull = options.full || detected.fallbackFull;
  const files = detected.files;
  const matches = (re: RegExp): boolean => runFull || files.some((file) => re.test(file));
  const matchingFiles = (re: RegExp): string[] =>
    files.filter((file) => re.test(file) && existsSync(file));

  const steps: Step[] = [];

  if (commandExists("gitleaks")) {
    steps.push(
      runFull
        ? {
            name: "gitleaks",
            program: "gitleaks",
            args: ["git", "--no-banner", "--no-color", "--redact", "--ignore-gitleaks-allow", "--log-opts=HEAD"],
          }
        : {
            name: "gitleaks",
            program: "gitleaks",
            args: [
              "git",
              "--no-banner",
              "--no-color",
              "--redact",
              "--ignore-gitleaks-allow",
              `--log-opts=${options.baseRef}..HEAD`,
            ],
          },
    );
  }

  if (existsSync("scripts/check-unicode.ts")) {
    steps.push({
      name: "unicode safety",
      program: "node",
      args: ["scripts/check-unicode.ts"],
    });
  }

  if (matches(/\.(?:md|mdx|txt)$/)) {
    const mdFiles = runFull ? gitLines(["ls-files", "*.md"]).lines : matchingFiles(/\.md$/);
    if (mdFiles.length > 0 && commandExists("lychee")) {
      steps.push({
        name: "lychee",
        program: "lychee",
        args: ["--offline", "--no-progress", "--include-fragments", ...mdFiles],
      });
    }

    const proseFiles = runFull
      ? gitLines(["ls-files", "*.md", "*.txt"]).lines
      : matchingFiles(/\.(?:md|mdx|txt)$/);
    if (proseFiles.length > 0 && commandExists("typos")) {
      steps.push({
        name: "typos",
        program: "typos",
        args: ["--format", "brief", "--force-exclude", ...proseFiles],
      });
    }
  }

  if (matches(/(?:^\.githooks\/|\.(?:sh|bash)$)/)) {
    const shFiles = runFull
      ? [...gitLines(["ls-files", "*.sh"]).lines, ...gitLines(["ls-files", ".githooks/*"]).lines].filter((f) =>
          existsSync(f),
        )
      : matchingFiles(/(?:^\.githooks\/|\.(?:sh|bash)$)/);

    if (shFiles.length > 0) {
      steps.push(
        {
          name: "shellcheck",
          program: "shellcheck",
          args: ["--norc", "--color=never", ...shFiles],
        },
        {
          name: "shfmt",
          program: "shfmt",
          args: ["-d", ...shFiles],
        },
      );
    }
  }

  if (matches(/^\.github\/workflows\//)) {
    steps.push(
      {
        name: "actionlint",
        program: "actionlint",
        args: [],
      },
      {
        name: "zizmor",
        program: "zizmor",
        args: ["--offline", "--persona=auditor", "--no-ignores", "--strict-collection", ".github"],
      },
    );
  }

  if (existsSync("turbo.json") && matches(/(?:\.(?:ts|tsx|js|jsx|mjs|cjs|json)$|^pnpm-lock\.yaml$)/)) {
    const turboArgs = options.full
      ? ["exec", "turbo", "run", "typecheck", "lint", "test"]
      : ["exec", "turbo", "run", "typecheck", "lint", "test", "--affected"];
    steps.push({
      name: options.full ? "turbo (full)" : "turbo (affected)",
      program: "pnpm",
      args: turboArgs,
      heavy: options.full,
    });
  } else if (existsSync("package.json") && matches(/\.(?:ts|tsx|js|jsx|mjs|cjs|json)$/)) {
    for (const script of ["typecheck", "lint", "test"] as const) {
      if (hasPackageScript(script)) {
        steps.push({
          name: `pnpm ${script}`,
          program: "pnpm",
          args: ["run", script],
          heavy: script === "test" && options.full,
        });
      }
    }
  }

  return steps;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const steps = buildSteps(options);
  const lightSteps = steps.filter((step) => step.heavy !== true);
  const heavySteps = steps.filter((step) => step.heavy === true);

  let failed = 0;

  for (const step of lightSteps) {
    if (!runStep(step, options.quiet)) {
      failed += 1;
    }
  }

  if (heavySteps.length > 0) {
    await withSuiteLock({ name: "verify-full" }, () => {
      for (const step of heavySteps) {
        if (!runStep(step, options.quiet)) {
          failed += 1;
        }
      }
    });
  }

  if (failed > 0) {
    console.error(`\nverify: ${String(failed)} of ${String(steps.length)} checks failed`);
    process.exit(1);
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url))) {
  await main();
}
