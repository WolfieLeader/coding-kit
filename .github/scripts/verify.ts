import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import {
  buildStepEnv,
  detectChangedFiles,
  disableScanFiles,
  findDisallowedDisables,
  localGoPackages,
  localWorkerLimit,
  repoFiles,
  runChecks,
  type Step,
  suiteStepLimit,
  warnOnToolVersionDrift,
} from "../../kits/repo/verify/verify.ts";

const STEP_ENV: NodeJS.ProcessEnv = { ...buildStepEnv(process.env), GOWORK: "off" };

const PACKAGES = "kits/typescript/coding-kit/node_modules";

function baseRef(): string {
  return process.env["VERIFY_BASE"] ?? "origin/main";
}

// Folders that can hold another checkout of this repository, whose tests Vitest would run as well.
const NESTED_CHECKOUTS = [".claude/**", ".local/**", ".worktrees/**"].flatMap((glob) => ["--exclude", glob]);

// The directories of the repository's Go modules, leaving out test fixtures.
const goModules = repoFiles("go.mod", "*/go.mod")
  .filter((file) => !file.includes("testdata/"))
  .map((file) => dirname(file));

// How much of its own code the tests of a published Go module, and of the Python and Rust analyzers, must reach,
// in percent. It is no goal: a line that ran can still be wrong. The npm package has the same in
// kits/typescript/coding-kit/vitest.config.ts.
const coverageFloor = 90;

// The published Go modules, with the tests of each that run with -race, as arguments of `go test`. It makes the
// others many times slower, and the tests that stay run the same code at the same time:
// - analysistest loads the packages of each fixture from source. TestStrangeCode runs every analyzer at once.
// - The three tests that `validate` leaves out read documents of up to 1 MB, one after the other.
const publishedGoModules: Readonly<Record<string, readonly [flag: string, tests: string, packages: string]>> = {
  "kits/go/analyzers": ["-run", "^TestStrangeCode$", "."],
  "kits/go/validate": ["-skip", "^(TestMemory.*|TestLargeDocuments)$", "./..."],
};

// Runs the tests $2 to $4 of a module with -race and then all of them without it, and compares the total of
// `go tool cover` with $5. Optional $1 caps `-p`.
const goTestWithFloor = `
profile=$(mktemp) || exit
trap 'rm -f "$profile"' EXIT
go test \${1:+-p "$1"} -race -count=1 "$2" "$3" "$4" || exit
go test \${1:+-p "$1"} -count=1 -coverpkg=./... -coverprofile="$profile" ./... || exit
go tool cover -func="$profile" | awk -v floor="$5" '
  /^total:/ { seen++; reached = $NF + 0 }
  END { if (seen != 1) { print "go tool cover printed no total"; exit 1 }
    print "the tests reach " reached "% of the code, and at least " floor "% is asked"; exit reached < floor }'
`;

// Scans a file without a word of the rules in $1. Each rule must leave it out, and run once. Opengrep reads every file for
// a rule that has too many words, and runs a rule twice that lists `typescript` first. Only its log says so.
const opengrepFilter = `
dir=$(mktemp -d) || exit
trap 'rm -rf "$dir"' EXIT
echo 'export const one = 1;' >"$dir/one.ts"
OPENGREP_LOG_SRCS=semgrep.interfile_timing opengrep scan --config "$1" --enable-interfile --no-rewrite-rule-ids \\
  --verbose "$dir/one.ts" >"$dir/log" 2>&1 || { cat "$dir/log"; exit 1; }
awk '
  { print }
  /: spec extraction chunk detail: / { rules++; if (seen[$5]++ || !/, 0 past the prefilter /) wrong = wrong " " $5 }
  END { if (!rules) print "The log of Opengrep names no rule, so this checked none. Did its interfile_timing lines change?"
    if (wrong) print "These read a file without their words, or run twice. The top of request-input.yaml says why:" wrong
    exit (!rules || wrong != "") }' "$dir/log"
`;

function localVitestArgs(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  return env["CI"] === undefined ? [`--maxWorkers=${String(localWorkerLimit())}`] : [];
}

function localThreadsArgs(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  return env["CI"] === undefined ? [`--threads=${String(localWorkerLimit())}`] : [];
}

function goModuleTrigger(dir: string): RegExp {
  if (dir === "kits/go/analyzers") {
    // validatetag's test compares its validator with the one in validate's go.mod.
    return /^(?:kits\/go\/analyzers\/|kits\/go\/validate\/go\.mod$|go\.(?:mod|sum)$|\.golangci\.yml$)/;
  }
  if (dir === "kits/go/validate") {
    return /^(?:kits\/go\/validate\/|\.golangci\.yml$)/;
  }
  // kits/go/atlas_test.go reads the go-lint atlas.
  return /(?:\.go$|(?:^|\/)go\.(?:mod|sum)$|^atlases\/go-lint\/|^kits\/(?:csharp|docker|github-actions|go|kotlin|kubernetes|python|repo\/tools|rust|sql|swift|terraform)\/|^\.golangci\.yml$)/;
}

/** The parts of a full run. CI runs each on a runner of its own (`--part=<name>`), side by side. */
export const VERIFY_PARTS = [
  "repo",
  "blood",
  "evals",
  "go-root",
  "go-analyzers",
  "go-validate",
  "python",
  "python-analyzers",
  "rust-analyzers",
  "swift-analyzers",
  "kotlin-analyzers",
  "csharp-analyzers",
] as const;
export type VerifyPart = (typeof VERIFY_PARTS)[number];

/** The part that runs a step. A step that nothing here names is in `repo`, so a new one can't be in none. */
function partOf(step: string): VerifyPart {
  // The invariants and attack proofs run every kit, and CI installs Blood for this part only.
  if (step === "invariants" || step === "attack proof" || step.startsWith("blood ")) return "blood";
  if (step === "evals chains & checks") return "evals";
  if (step === "go test (root)") return "go-root";
  if (step === "go test (kits/go/analyzers)") return "go-analyzers";
  if (step === "go test (kits/go/validate)") return "go-validate";
  if (step === "python starter") return "python";
  for (const language of ["python", "rust", "swift", "kotlin", "csharp"] as const) {
    if (step.startsWith(`${language} analyzers `)) return `${language}-analyzers`;
  }
  return "repo";
}

const FULL_PARTS_RE =
  /^(?:\.github\/(?:workflows\/kit\.yml|scripts\/verify\.ts)$|kits\/repo\/verify\/verify\.ts$|kits\/repo\/tools\/tools\.tsv$)/;

/** The parts whose steps a diff needs. Always keeps `repo`, and runs all parts when the diff cannot narrow them. */
export function selectParts(changed: readonly string[] | undefined): readonly VerifyPart[] {
  if (changed === undefined || changed.some((file) => FULL_PARTS_RE.test(file))) return VERIFY_PARTS;
  const needed = new Set<VerifyPart>(["repo", ...selectSteps(changed).map((step) => partOf(step.name))]);
  return VERIFY_PARTS.filter((part) => needed.has(part));
}

/** Whether a step runs a tool of the npm packages, or reads them: the invariants lint their cases with Oxlint. */
export function needsPackages(steps: readonly Step[]): boolean {
  const reads = /^(?:invariants\/(?:attacks\/)?check|\.github\/scripts\/check-effective-config)\.ts$/;
  return steps.some(
    ({ program, args }) => program === "pnpm" || program.includes(PACKAGES) || args.some((arg) => reads.test(arg)),
  );
}

/** The files that are scanned for disables: the changed ones, or all of them on a full run, in one part of it. */
export function disableScan(changed: readonly string[] | undefined, part?: VerifyPart): readonly string[] {
  return part === undefined || part === "repo" ? disableScanFiles(changed ?? repoFiles()) : [];
}

// The Markdown files, listed once per process.
let markdown: readonly string[] | undefined;

// selectSteps picks the checks for the changed files, run from the
// repository root; undefined means every check, on every file. With a part, only that part's.
export function selectSteps(changed: readonly string[] | undefined, part?: VerifyPart): Step[] {
  const runFull = changed === undefined;
  const files = changed ?? [];
  const matches = (re: RegExp): boolean => runFull || files.some((file) => re.test(file));
  const matchingFiles = (re: RegExp): string[] => files.filter((file) => re.test(file) && existsSync(file));

  const steps: Step[] = [];

  // Always scan the branch's commits for secrets (HEAD's whole history on a full run); `--revision`
  // keeps out unrelated local refs, and `--include=merges` reads what only a merge commit adds. Allow
  // comments are off, so only .betterleaks.toml can wave a finding.
  steps.push({
    name: "betterleaks",
    program: "betterleaks",
    args: [
      "git",
      "--no-banner",
      "--no-color",
      "--redact",
      "--no-allow-signatures",
      "--include=merges",
      "--config",
      ".betterleaks.toml",
      `--revision=${runFull ? "HEAD" : `${baseRef()}..HEAD`}`,
    ],
  });

  // A link breaks when the file or heading it points to moves or goes, in a Markdown file the diff
  // never touched, so every run checks every Markdown file's links (offline, about 150 ms).
  steps.push({
    name: "lychee",
    program: "lychee",
    args: ["--offline", "--no-progress", "--include-fragments", ...(markdown ??= repoFiles("*.md"))],
  });

  if (matches(/(?:\.(?:md|mdx|txt)$|^typos\.toml$)/)) {
    const proseFiles =
      runFull || files.includes("typos.toml")
        ? repoFiles("*.md", "*.mdx", "*.txt")
        : matchingFiles(/\.(?:md|mdx|txt)$/);
    if (proseFiles.length > 0) {
      steps.push({
        name: "typos",
        program: "typos",
        args: ["--format", "brief", "--force-exclude", ...proseFiles],
      });
    }
  }

  const threadsCap = localThreadsArgs();

  // The package checks its own src and test. Everything else is copied into projects that run this formatter.
  const script = /^(?!kits\/typescript\/coding-kit\/(?:src|test)\/).+\.[cm]?[jt]sx?$/;
  const scripts = runFull ? repoFiles().filter((file) => script.test(file)) : matchingFiles(script);
  if (scripts.length > 0) {
    steps.push({
      name: "oxfmt",
      program: "./kits/typescript/coding-kit/node_modules/.bin/oxfmt",
      args: [...threadsCap, "--config", "kits/typescript/coding-kit/oxfmt.config.ts", "--check", ...scripts],
    });
  }

  // Git hooks are the extensionless files in kits/repo/githooks, which .githooks links to.
  const shell = /(?:^kits\/repo\/githooks\/[^/.]+$|\.(?:sh|bash)$)/;
  if (matches(shell)) {
    const shFiles = runFull ? repoFiles().filter((file) => shell.test(file)) : matchingFiles(shell);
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

  if (matches(/^\.github\/(?:workflows\/|actions\/|dependabot\.ya?ml$)/)) {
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

  // The kit's script over the repository's own .github, also when the script changes.
  if (matches(/^(?:\.github\/(?:workflows\/|actions\/|dependabot\.ya?ml$)|kits\/github-actions\/scripts\/)/)) {
    steps.push({
      name: "workflow checks",
      program: "node",
      // The corpus caches pinned source checkouts, shared across architectures.
      args: [
        "kits/github-actions/scripts/check-workflows.ts",
        ".github",
        "--source-cache=~/.cache/coding-kit-corpus/*/*/*",
      ],
    });
  }

  steps.push({
    name: "diff integrity",
    program: "node",
    args: ["kits/repo/verify/check-diff-integrity.ts", ...(runFull ? ["--full"] : []), baseRef()],
    speaks: true,
  });

  steps.push({ name: "unicode safety", program: "node", args: ["kits/repo/verify/check-unicode.ts"] });

  if (matches(/^(?:\.mcp\.json|kits\/repo\/verify\/check-mcp\.ts)$/)) {
    steps.push({ name: "mcp servers", program: "node", args: ["kits/repo/verify/check-mcp.ts"] });
  }

  if (
    matches(
      /^(?:package\.json|pnpm-lock\.yaml|kits\/typescript\/coding-kit\/package\.json|kits\/repo\/verify\/check-deps\.ts)$/,
    )
  ) {
    const script = "kits/repo/verify/check-deps.ts";
    steps.push(
      { name: "npm dependencies (root)", program: "node", args: [script] },
      {
        name: "npm dependencies (coding-kit)",
        program: "node",
        args: [script, "kits/typescript/coding-kit/package.json"],
      },
    );
  }

  if (
    matches(
      /^(?:oxlint\.config\.ts$|\.github\/scripts\/check-effective-config\.ts$|kits\/typescript\/coding-kit\/src\/oxlint\/)/,
    )
  ) {
    steps.push({
      name: "repository effective config",
      program: "node",
      args: [
        ".github/scripts/check-effective-config.ts",
        "oxlint.config.ts",
        "./kits/typescript/coding-kit/src/plugin/index.ts",
      ],
    });
  }

  // The TypeScript kit's Opengrep taint rules: their cases when they change, and a scan that follows
  // request input across this repository's files on any JavaScript or TypeScript change. The cases
  // are planted bugs, so the scan leaves their folder out.
  const opengrepRules = "kits/typescript/coding-kit/opengrep";
  if (matches(/^kits\/typescript\/coding-kit\/opengrep\//)) {
    steps.push({
      name: "opengrep rules",
      program: "opengrep",
      suite: true,
      args: ["test", "--timeout=30", opengrepRules],
    });
    steps.push({
      name: "opengrep file filter",
      program: "sh",
      needs: "opengrep",
      args: ["-c", opengrepFilter, "sh", opengrepRules],
    });
  }
  if (matches(/(?:\.[cm]?[jt]sx?$|^kits\/typescript\/coding-kit\/opengrep\/)/)) {
    steps.push({
      name: "opengrep",
      program: "opengrep",
      suite: true,
      args: [
        "scan",
        "--config",
        opengrepRules,
        "--enable-interfile",
        "--no-rewrite-rule-ids",
        "--error",
        "--quiet",
        "--exclude",
        opengrepRules,
        ".",
      ],
    });
  }

  const vitestCap = localVitestArgs();

  if (
    existsSync(".github/scripts/check-skills.ts") &&
    matches(/^(?:skills\/|agents\/|SKILLS\.md$|\.github\/scripts\/check-skills(?:\.test)?\.ts$)/)
  ) {
    steps.push(
      {
        name: "skills & agents check",
        program: "node",
        args: [".github/scripts/check-skills.ts"],
      },
      {
        name: "skills & agents unit tests",
        program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
        suite: true,
        args: ["run", ...vitestCap, ...NESTED_CHECKOUTS, ".github/scripts/check-skills.test.ts"],
      },
    );
  }

  // This script runs its steps and takes its lock with the code in kits/repo/verify, which keeps a list of
  // locked rules that has to agree with the package's two. Its tests run the secret scan of the templates.
  if (
    matches(
      /^(?:\.betterleaks\.toml$|\.github\/scripts\/(?:verify(?:\.test)?|locked-rules\.test)\.ts$|kits\/repo\/(?:betterleaks\.toml$|verify\/.*\.ts$)|kits\/(?:(?:go|python|rust)\/templates\/Makefile|github-actions\/templates\/security\.yml)$|kits\/typescript\/coding-kit\/src\/(?:oxlint\/effective-config|plugin\/rules\/disable-needs-reason)\.ts$)/,
    )
  ) {
    steps.push({
      name: "verify unit tests",
      program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
      suite: true,
      args: [
        "run",
        ...vitestCap,
        ...NESTED_CHECKOUTS,
        ".github/scripts/verify.test.ts",
        ".github/scripts/locked-rules.test.ts",
      ],
    });
  }

  if (
    matches(
      /^(?:corpus\/|invariants\/|kits\/(?:blood\/src|go\/analyzers|(?:python|rust)\/analyzers\/src|typescript\/coding-kit\/src)\/|kits\/(?:swift|kotlin|csharp)\/analyzers\/.*Names\.(?:swift|kt|cs)$)/,
    )
  ) {
    steps.push({
      name: "corpus & invariants unit tests",
      program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
      suite: true,
      args: [
        "run",
        ...vitestCap,
        ...NESTED_CHECKOUTS,
        "corpus/reports.test.ts",
        "invariants/cases.test.ts",
        "invariants/words.test.ts",
        "invariants/attacks/attacks.test.ts",
      ],
    });
  }

  // Generated OWASP Top 10:2025 coverage tables in COVERAGE.md and every kit's README.
  if (
    matches(
      /^(?:invariants\/attacks\/|atlases\/application-security\/samples\.md$|kits\/(?:typescript|go|python|rust|blood)\/README\.md$)/,
    )
  ) {
    steps.push({
      name: "attack proof coverage",
      program: "node",
      args: ["invariants/attacks/coverage.ts", "--check"],
    });
  }

  // The cases that the kits must agree on.
  if (
    matches(
      /^(?:invariants\/|corpus\/(?:lint|repos)\.ts$|kits\/blood\/|kits\/go\/(?:analyzers|profiles)\/|kits\/python\/(?:analyzers|opengrep|profiles)\/|kits\/rust\/(?:analyzers|profiles|opengrep|testdata\/fixtures\/stubs)\/|kits\/typescript\/coding-kit\/(?:src|opengrep)\/)/,
    )
  ) {
    steps.push({ name: "invariants", program: "node", args: ["invariants/check.ts"], suite: true });
  }

  // Executable attack samples across all five kits (fails if any rule drops a sample or catches a gap unrecorded).
  if (
    matches(
      /^(?:invariants\/attacks\/|invariants\/(?:cases|kits)\.ts$|atlases\/application-security\/samples\.md$|corpus\/lint\.ts$|kits\/repo\/betterleaks\.toml$|kits\/blood\/|kits\/go\/(?:analyzers|profiles)\/|kits\/python\/(?:analyzers|opengrep|profiles)\/|kits\/rust\/(?:analyzers|profiles|opengrep|testdata\/fixtures\/stubs)\/|kits\/typescript\/coding-kit\/(?:src|opengrep)\/)/,
    )
  ) {
    steps.push({ name: "attack proof", program: "node", args: ["invariants/attacks/check.ts"], suite: true });
  }

  // The eval harness and the reviewer scorer, as far as Node alone can test them.
  if (matches(/^(?:evals\/|agents\/)/)) {
    steps.push({
      name: "evals unit tests",
      program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
      suite: true,
      args: ["run", ...vitestCap, ...NESTED_CHECKOUTS, "evals/evals.test.ts", "evals/reviewers/score.test.ts"],
    });
  }

  // Every hidden suite and the real checks arm. It needs Go, Python 3.15 and Rust, which CI installs for its part.
  if (matches(/^evals\//)) {
    steps.push({
      name: "evals chains & checks",
      program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
      suite: true,
      args: ["run", ...vitestCap, ...NESTED_CHECKOUTS, "evals/evals.integration.test.ts"],
    });
  }

  if (
    existsSync(".github/scripts/release-notes.ts") &&
    matches(
      /^(?:\.github\/scripts\/(?:release-(?:notes|workflows)|smoke-tarball|verify)(?:\.test)?\.ts$|\.github\/rulesets\/|kits\/typescript\/coding-kit\/(?:CHANGELOG\.md|package\.json)$|kits\/(?:go\/[a-z]+|[a-z]+\/analyzers)\/CHANGELOG\.md$|kits\/blood\/(?:CHANGELOG\.md|package\.blood)$|kits\/python\/analyzers\/pyproject\.toml$|kits\/rust\/analyzers\/Cargo\.toml$|kits\/swift\/analyzers\/Sources\/CodingKitSwift\/CLI\.swift$|kits\/kotlin\/analyzers\/build\.gradle\.kts$|kits\/csharp\/analyzers\/src\/CodingKit\.Analyzers\/CodingKit\.Analyzers\.csproj$|\.github\/workflows\/|kits\/github-actions\/templates\/)/,
    )
  ) {
    steps.push({
      name: "release unit tests",
      program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
      suite: true,
      args: [
        "run",
        ...vitestCap,
        ...NESTED_CHECKOUTS,
        ".github/scripts/release-notes.test.ts",
        ".github/scripts/release-workflows.test.ts",
        ".github/scripts/smoke-tarball.test.ts",
      ],
    });
  }

  // Code that people copy passes the rules they copy with it.
  if (
    matches(
      /^(?:kits\/(?:repo|typescript\/(?:templates|coding-kit\/src))\/|kits\/[^/]+\/scripts\/|kits\/sql\/templates\/[^/]+\.ts$|(?:oxlint\.config\.ts|tsconfig\.json|pnpm-lock\.yaml)$)/,
    )
  ) {
    const oxlintThreads = threadsCap[0] === undefined ? "" : ` ${threadsCap[0]}`;
    steps.push({
      name: "templates lint",
      program: "pnpm",
      suite: true,
      // pnpm puts the type checker on PATH for oxlint, which takes no path with `..` in it.
      args: [
        "--filter",
        "coding-kit",
        "exec",
        "sh",
        "-c",
        `cd ../../.. && oxlint${oxlintThreads} --type-aware --deny-warnings --disable-nested-config kits`,
      ],
    });
  }

  if (
    matches(
      /^(?:(?:corpus|invariants|evals)\/(?:[^/]+\/)?[^/]+\.ts$|kits\/(?:repo|typescript\/templates|go\/templates\/proto|github-actions\/templates|docker\/templates|terraform\/tflint)\/|kits\/docker\/\.hadolint\.yaml$|\.github\/scripts\/|kits\/[^/]+\/scripts\/|kits\/sql\/templates\/[^/]+\.ts$|\.claude\/(?:hooks|settings\.json)$|(?:oxlint\.config\.ts|tsconfig\.json|package\.json|pnpm-workspace\.yaml|pnpm-lock\.yaml)$)/,
    )
  ) {
    // Every workflow template, so a new one can't skip the checks.
    const workflowTemplates = readdirSync("kits/github-actions/templates")
      .filter((name) => name.endsWith(".yml"))
      .map((name) => `kits/github-actions/templates/${name}`)
      .toSorted();
    steps.push(
      {
        name: "templates typecheck",
        program: "pnpm",
        suite: true,
        args: ["--filter", "coding-kit", "exec", "tsrs", "--noEmit", "-p", "../../../tsconfig.json"],
      },
      {
        name: "templates tests",
        program: "./kits/typescript/coding-kit/node_modules/.bin/vitest",
        suite: true,
        args: [
          "run",
          ...vitestCap,
          ...NESTED_CHECKOUTS,
          // It fails until a project connects its database. scaffolds.test.ts runs it, as it is and connected.
          "--exclude",
          "**/db-posture.test.ts",
          "kits/typescript/templates/ts/tests",
          "kits/typescript/templates/formal/property.test.ts",
          "kits/typescript/templates/formal/verify-tla.test.ts",
          "kits/typescript/templates/testing",
          "kits/typescript/templates/verification/verify-cli.test.ts",
          "kits/repo",
          "kits/typescript/templates/evals/decoy-harness.test.ts",
          "kits/typescript/templates/dev/local.test.ts",
          "kits/typescript/templates/native-modules",
          "kits/rust/scripts/install-rust.test.ts",
          "kits/sql/templates/pg-migration-runner.test.ts",
          "kits/swift/scripts/check-apple-config.test.ts",
        ],
      },
      {
        name: "formal models (tla-ts)",
        program: "node",
        suite: true,
        args: ["kits/typescript/templates/formal/verify-tla.ts"],
      },
      {
        name: "templates workflows (actionlint)",
        program: "actionlint",
        args: workflowTemplates,
      },
      {
        name: "templates workflows (zizmor)",
        program: "zizmor",
        args: ["--offline", "--persona=auditor", "--no-ignores", "--strict-collection", ...workflowTemplates],
      },
    );
  }

  if (
    existsSync("kits/typescript/coding-kit/package.json") &&
    matches(/^(?:kits\/typescript\/coding-kit\/package\.json$|kits\/repo\/verify\/check-peer-ranges\.ts$)/)
  ) {
    steps.push({
      name: "coding-kit peer ranges",
      program: "node",
      args: ["kits/repo/verify/check-peer-ranges.ts", "kits/typescript/coding-kit/package.json"],
    });
  }

  if (
    matches(
      /^(?:kits\/repo\/tools\/|kits\/(?:go|python|rust)\/decisions\.yaml$|\.node-version$|package\.json$|kits\/sql\/squawk\.yaml$)/,
    )
  ) {
    steps.push({
      name: "tools parity",
      program: "sh",
      args: ["kits/repo/tools/check.sh"],
    });
  }

  if (
    existsSync("kits/typescript/coding-kit/package.json") &&
    matches(
      /^(?:kits\/typescript\/coding-kit\/|package\.json$|pnpm-workspace\.yaml$|pnpm-lock\.yaml$|\.github\/scripts\/check-effective-config\.ts$)/,
    )
  ) {
    steps.push(
      {
        name: "coding-kit package check",
        program: "pnpm",
        suite: true,
        args: ["--filter", "coding-kit", "check"],
      },
      {
        name: "coding-kit effective config",
        program: "node",
        suite: true,
        args: [
          ".github/scripts/check-effective-config.ts",
          "kits/typescript/coding-kit/oxlint.config.ts",
          "./src/plugin/index.ts",
        ],
        after: "coding-kit package check",
      },
      {
        name: "coding-kit package test",
        program: "pnpm",
        args: ["--filter", "coding-kit", "test"],
        suite: true,
        // Its consumer test packs the build.
        after: "coding-kit package check",
      },
    );
  }

  // The Blood kit is a Blood package. One step after the other, because two runs in one package stop
  // each other. CI has to have Blood.
  if (matches(/^kits\/blood\//)) {
    const blood = {
      program: "blood",
      cwd: "kits/blood",
      optional: process.env["CI"] === undefined,
    };
    steps.push(
      { ...blood, name: "blood packages", args: ["pkg", "fetch"] },
      { ...blood, name: "blood check", args: ["check"], after: "blood packages" },
      { ...blood, name: "blood lint", args: ["lint", "coding_kit"], after: "blood check" },
      // Blood's own limit is 30 s. A test that compiles a new Blood project can take 40 s on CI, beside
      // the other checks, and one test compiles three. The others keep a limit that a slow check fails.
      {
        ...blood,
        name: "blood test",
        suite: true,
        args: [
          "test",
          "--timeout",
          "120",
          "--timeout",
          "coding_kit.blood check and blood lint accept the fixtures=360",
        ],
        after: "blood lint",
      },
    );
  }

  // The Python kit's starter as a project runs it, with its real packages: from uv's cache, or from PyPI.
  if (matches(/^kits\/python\/(?:templates\/|test-app\.sh$)/)) {
    steps.push({ name: "python starter", program: "sh", args: ["kits/python/test-app.sh"], suite: true });
  }

  // Ruff's settings come from the starter. uv installs pytest first, because ty reads its types.
  if (matches(/^kits\/python\/(?:analyzers\/|templates\/app\/pyproject\.toml$)/)) {
    const cwd = "kits/python/analyzers";
    const test = 'uv run --locked coverage run -m pytest && uv run --locked coverage report --fail-under="$1"';
    steps.push(
      { name: "python analyzers ruff", program: "ruff", args: ["check", "."], cwd },
      { name: "python analyzers format", program: "ruff", args: ["format", "--check", "."], cwd },
      { name: "python analyzers packages", program: "uv", args: ["sync", "--locked"], cwd },
      {
        name: "python analyzers ty",
        program: "ty",
        args: ["check", "--error-on-warning"],
        cwd,
        after: "python analyzers packages",
      },
      {
        name: "python analyzers test",
        program: "sh",
        args: ["-c", test, "sh", String(coverageFloor)],
        cwd,
        suite: true,
        after: "python analyzers packages",
      },
    );
  }

  // The settings of Clippy, rustfmt and cargo-deny are links to the profile. Known vulnerabilities need the
  // network, so cargo-deny leaves them out here.
  if (matches(/^kits\/rust\/(?:analyzers|profiles\/cli)\//)) {
    const cargo = { program: "cargo", cwd: "kits/rust/analyzers" };
    const clippy = ["clippy", "--all-targets", "--locked", "--", "-D", "warnings"];
    const test = ["llvm-cov", "nextest", "--locked", "--fail-under-lines", String(coverageFloor)];
    steps.push(
      { ...cargo, name: "rust analyzers format", args: ["fmt", "--check"] },
      { ...cargo, name: "rust analyzers deny", args: ["deny", "--locked", "check", "bans", "licenses", "sources"] },
      { ...cargo, name: "rust analyzers clippy", args: clippy, suite: true },
      { ...cargo, name: "rust analyzers test", args: test, suite: true },
    );
  }

  // CI installs each of these three toolchains for its own part. Elsewhere a missing one skips the step, and says so.
  const optional = process.env["CI"] === undefined;

  if (matches(/^kits\/swift\/(?:analyzers\/|templates\/swift-format\.json$)/)) {
    const swift = { program: "swift", cwd: "kits/swift/analyzers", optional };
    const format = ["format", "lint", "--strict", "--recursive", "--parallel"];
    steps.push(
      {
        ...swift,
        name: "swift analyzers format",
        args: [...format, "--configuration", "../templates/swift-format.json", "Package.swift", "Sources", "Tests"],
      },
      { ...swift, name: "swift analyzers test", args: ["test", "--force-resolved-versions"], suite: true },
    );
  }

  // `check` also holds the tests to a floor of 90% of the lines.
  if (matches(/^kits\/kotlin\/analyzers\//)) {
    steps.push({
      name: "kotlin analyzers check",
      program: "gradle",
      args: ["check", "--no-daemon"],
      cwd: "kits/kotlin/analyzers",
      optional,
      suite: true,
    });
  }

  if (matches(/^kits\/csharp\/analyzers\//)) {
    const solution = "CodingKit.Analyzers.sln";
    const dotnet = { program: "dotnet", cwd: "kits/csharp/analyzers", optional, suite: true };
    steps.push(
      { ...dotnet, name: "csharp analyzers test", args: ["test", "--solution", solution] },
      {
        ...dotnet,
        name: "csharp analyzers format",
        args: ["format", solution, "--verify-no-changes", "--no-restore"],
        // It reads the packages that the build restored.
        after: "csharp analyzers test",
      },
    );
  }

  const goPackageCap = process.env["CI"] === undefined ? String(localGoPackages()) : "";
  for (const dir of goModules) {
    if (!matches(goModuleTrigger(dir))) continue;
    const label = dir === "." ? "root" : dir;
    const goArgs = [
      "test",
      ...(goPackageCap === "" ? [] : ["-p", goPackageCap]),
      ...(runFull ? ["-race", "-count=1"] : []),
      "./...",
    ];
    const raced = publishedGoModules[dir];
    const test =
      runFull && raced !== undefined
        ? {
            program: "sh",
            args: ["-c", goTestWithFloor, "sh", goPackageCap, ...raced, String(coverageFloor)],
          }
        : { program: "go", args: goArgs };
    steps.push({ ...test, name: `go test (${label})`, cwd: dir, suite: true });
  }

  return part === undefined ? steps : steps.filter((step) => partOf(step.name) === part);
}

async function main(): Promise<void> {
  // Strict: ignored, a mistyped --full would run the small check and look like the big one.
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      full: { type: "boolean" },
      quiet: { type: "boolean" },
      part: { type: "string" },
      "choose-parts": { type: "boolean" },
    },
  });
  const { full = false, quiet = false, "choose-parts": chooseParts = false } = values;
  const part = VERIFY_PARTS.find((name) => name === values.part);
  if (part === undefined && values.part !== undefined) {
    console.error(`verify: unknown part "${values.part}" (available: ${VERIFY_PARTS.join(", ")})`);
    process.exit(2);
  }

  const { fallbackFull, files } = full ? { fallbackFull: true, files: [] } : detectChangedFiles(baseRef());
  const forceFull = fallbackFull || files.some((file) => FULL_PARTS_RE.test(file));
  const changed = forceFull || (process.env["CI"] !== undefined && files.length === 0) ? undefined : files;
  if (chooseParts) {
    console.log(JSON.stringify(selectParts(changed)));
    return;
  }
  const steps = selectSteps(changed, part);
  if (needsPackages(steps) && !existsSync(PACKAGES)) {
    console.error("verify: these checks need the npm packages: run pnpm install --frozen-lockfile, then this again");
    process.exit(1);
  }
  warnOnToolVersionDrift(quiet, "kits/repo/tools/tools.tsv");

  // Oxlint obeys a disable, so a blanket one, or one of a locked rule, has to be found outside of it.
  const scanned = disableScan(changed, part);
  const violations = scanned.flatMap((file) => findDisallowedDisables(file, readFileSync(file, "utf8")));
  if (!quiet && scanned.length > 0 && violations.length === 0) {
    console.log(`ok    locked disable directives (${String(scanned.length)} files)`);
  }
  process.exitCode = await runChecks(steps, { quiet, env: STEP_ENV, suiteLimit: suiteStepLimit() }, violations);
}

if (import.meta.main) {
  await main();
}
