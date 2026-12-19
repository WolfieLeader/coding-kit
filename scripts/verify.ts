import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import process from "node:process";

type Step = {
  readonly name: string;
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd?: string;
};

const args = new Set(process.argv.slice(2));
const full = args.has("--full");
const quiet = args.has("--quiet");

function cleanGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const res = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" });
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
  env["GOWORK"] = "off";
  return env;
}

const STEP_ENV = cleanGitEnv();

function gitLines(gitArgs: readonly string[]): string[] {
  const res = spawnSync("git", gitArgs, { encoding: "utf8", env: STEP_ENV });
  if (res.status !== 0) {
    return [];
  }
  return res.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function changedFiles(): string[] {
  const base = process.env["VERIFY_BASE"] ?? "origin/main";
  const mergeBase = gitLines(["merge-base", base, "HEAD"])[0];
  const tracked = mergeBase
    ? gitLines(["diff", "--name-only", "--diff-filter=ACMR", mergeBase])
    : gitLines(["diff", "--name-only", "--diff-filter=ACMR", "HEAD"]);
  const untracked = gitLines(["ls-files", "--others", "--exclude-standard"]);
  return [...new Set([...tracked, ...untracked])];
}

function commandExists(name: string): boolean {
  const res = spawnSync("sh", ["-c", `command -v "$1" >/dev/null 2>&1`, "_", name], { env: STEP_ENV });
  return res.status === 0;
}

function runStep(step: Step): boolean {
  if (!commandExists(step.program)) {
    console.error(`FAIL  ${step.name}\n  missing required tool: ${step.program}`);
    return false;
  }

  const res = spawnSync(step.program, step.args, {
    cwd: step.cwd ?? process.cwd(),
    env: STEP_ENV,
    encoding: "utf8",
    stdio: "pipe",
  });

  if (res.status !== 0) {
    console.error(`FAIL  ${step.name}`);
    const out = [res.stdout, res.stderr].filter((s) => s && s.trim().length > 0).join("\n");
    if (out.length > 0) {
      for (const line of out.trimEnd().split("\n")) {
        console.error(`  ${line}`);
      }
    }
    return false;
  }

  if (!quiet) {
    console.log(`ok    ${step.name}`);
  }
  return true;
}

const files = full ? [] : changedFiles();
const matches = (re: RegExp): boolean => full || files.some((file) => re.test(file));
const matchingFiles = (re: RegExp): string[] => files.filter((file) => re.test(file) && existsSync(file));

const steps: Step[] = [];

// Always run secret scan on staged/local changes or full history.
steps.push(
  full
    ? {
        name: "gitleaks",
        program: "gitleaks",
        args: ["git", "--no-banner", "--no-color", "--redact", "--ignore-gitleaks-allow"],
      }
    : {
        name: "gitleaks",
        program: "gitleaks",
        args: ["git", "--no-banner", "--no-color", "--redact", "--ignore-gitleaks-allow", "--log-opts=origin/main..HEAD"],
      },
);

if (matches(/\.(?:md|mdx|txt)$/)) {
  const mdFiles = full
    ? gitLines(["ls-files", "*.md"])
    : matchingFiles(/\.md$/);
  if (mdFiles.length > 0) {
    steps.push({
      name: "lychee",
      program: "lychee",
      args: ["--offline", "--no-progress", "--include-fragments", ...mdFiles],
    });
  }

  const proseFiles = full
    ? gitLines(["ls-files", "*.md", "*.txt"])
    : matchingFiles(/\.(?:md|mdx|txt)$/);
  if (proseFiles.length > 0) {
    steps.push({
      name: "typos",
      program: "typos",
      args: ["--format", "brief", "--force-exclude", ...proseFiles],
    });
  }
}

if (matches(/(?:^(?:\.githooks|templates\/githooks)\/|\.(?:sh|bash)$)/)) {
  const shFiles = full
    ? [
        ...gitLines(["ls-files", "*.sh"]),
        ...gitLines(["ls-files", ".githooks/*"]),
        ...gitLines(["ls-files", "templates/githooks/*"]),
      ].filter((f) => existsSync(f))
    : matchingFiles(/(?:^(?:\.githooks|templates\/githooks)\/|\.(?:sh|bash)$)/);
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
    {
      name: "workflow pin parity",
      program: "node",
      args: ["kits/github-actions/scripts/check-pin-parity.ts", ".github"],
    },
  );
}

if (existsSync("scripts/check-hooks.ts") && matches(/^(?:\.claude\/|\.codex\/|guard\/|scripts\/check-hooks\.ts$)/)) {
  steps.push({
    name: "agent hook parity",
    program: "node",
    args: ["scripts/check-hooks.ts"],
  });
}

if (existsSync("scripts/check-skills.ts") && matches(/^(?:skills\/|agents\/|scripts\/check-skills\.ts$)/)) {
  steps.push({
    name: "skills & agents check",
    program: "node",
    args: ["scripts/check-skills.ts"],
  });
}

if (existsSync("templates/ts/tsconfig.json") && matches(/^templates\//)) {
  steps.push(
    {
      name: "templates typecheck",
      program: "pnpm",
      args: ["--filter", "coding-kit", "exec", "tsrs", "--noEmit", "-p", "../../templates/ts/tsconfig.json"],
    },
    {
      name: "templates tests",
      program: "./packages/coding-kit/node_modules/.bin/vitest",
      args: [
        "run",
        "templates/ts/tests",
        "templates/formal/property.test.ts",
        "templates/testing",
        "templates/verify/code-shape.test.ts",
        "templates/verify/check-dist.test.ts",
      ],
    },
    {
      name: "templates workflows (actionlint)",
      program: "actionlint",
      args: ["templates/workflows/verify.yml", "templates/workflows/publish-npm.yml", "templates/workflows/security.yml"],
    },
    {
      name: "templates workflows (zizmor)",
      program: "zizmor",
      args: [
        "--offline",
        "--persona=auditor",
        "--no-ignores",
        "--strict-collection",
        "templates/workflows/verify.yml",
        "templates/workflows/publish-npm.yml",
        "templates/workflows/security.yml",
      ],
    },
  );
}

if (matches(/^(?:tools\/|kits\/go\/decisions\.yaml$)/)) {
  steps.push({
    name: "tools parity",
    program: "sh",
    args: ["tools/check.sh"],
  });
}

if (existsSync("packages/coding-kit/package.json") && matches(/^(?:packages\/|package\.json$|pnpm-workspace\.yaml$|pnpm-lock\.yaml$)/)) {
  steps.push(
    {
      name: "coding-kit package check",
      program: "pnpm",
      args: ["--filter", "coding-kit", "check"],
    },
    {
      name: "coding-kit package test",
      program: "pnpm",
      args: ["--filter", "coding-kit", "test"],
    },
  );
}

if (matches(/(?:\.go$|^go\.mod$|^go\.sum$|^kits\/|^guard\/)/)) {
  const goModules = [".", "guard", "kits/go/analyzers"].filter((dir) => existsSync(`${dir}/go.mod`));
  for (const dir of goModules) {
    const label = dir === "." ? "root" : dir;
    steps.push({
      name: `go test (${label})`,
      program: "go",
      args: full ? ["test", "-race", "-count=1", "./..."] : ["test", "./..."],
      cwd: dir,
    });
  }
}

let failed = 0;
for (const step of steps) {
  if (!runStep(step)) {
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`\nverify: ${failed} of ${steps.length} checks failed`);
  process.exit(1);
}
