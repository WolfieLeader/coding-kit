/**
 * Real coding-kit overlays for the 4-arm evaluation:
 *   - `prose` arm:  real kit docs (`kits/repo/AGENTS.md`, language kit rule indices, `skills/coding-kit/SKILL.md`),
 *                   never hand-tailored hidden-test giveaways.
 *   - `checks` arm: real kit configs (Oxlint + coding-kit plugin, Opengrep taint rules, `golangci-lint` + `coding-kit-go`,
 *                   Ruff + `coding-kit-py`, `cargo-coding-kit` + Rust Clippy/Opengrep) plus a self-contained tools
 *                   directory that names no path of this repository.
 *
 *   node evals/kit-overlays.ts <dir>   stages the tools of all four languages into <dir>, as evals/Dockerfile does
 */
import { execFileSync } from "node:child_process";
import { createHash, type Hash } from "node:crypto";
import {
  closeSync,
  constants,
  copyFileSync,
  cpSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import type { EvalLanguage } from "./schema.ts";

const REPO_ROOT = join(import.meta.dirname, "..");
const KITS_DIR = join(REPO_ROOT, "kits");

/** Where `verify.sh` keeps Go's caches. It ignores itself in git, and the grader leaves it out of its copy. */
export const CHECKS_CACHE_DIR = ".eval-cache";

function readRepoFile(relPath: string): string {
  return readFileSync(join(REPO_ROOT, relPath), "utf8");
}

function buildLanguageProseDoc(language: EvalLanguage): string {
  const baseAgents = readRepoFile("kits/repo/AGENTS.md").trimEnd();
  if (language === "typescript") {
    const rulesIndex = readRepoFile("kits/typescript/coding-kit/docs/rules/README.md").trimEnd();
    return `${baseAgents}\n\n---\n\n## TypeScript kit rules reference\n\n${rulesIndex}\n`;
  }
  if (language === "go") {
    const kitDoc = readRepoFile("kits/go/README.md").split("## Quick start")[0]?.trimEnd() ?? "";
    const analyzers = readRepoFile("kits/go/analyzers/README.md").split("## Tried and left out")[0]?.trimEnd() ?? "";
    return `${baseAgents}\n\n---\n\n${kitDoc}\n\n---\n\n${analyzers}\n`;
  }
  if (language === "python") {
    const kitDoc = readRepoFile("kits/python/README.md").split("## Upgrades")[0]?.trimEnd() ?? "";
    const rulesIndex = readRepoFile("kits/python/analyzers/docs/README.md").trimEnd();
    return `${baseAgents}\n\n---\n\n${kitDoc}\n\n---\n\n${rulesIndex}\n`;
  }
  const kitDoc = readRepoFile("kits/rust/README.md").split("## Change the kit")[0]?.trimEnd() ?? "";
  const rulesIndex = readRepoFile("kits/rust/analyzers/docs/README.md").trimEnd();
  return `${baseAgents}\n\n---\n\n${kitDoc}\n\n---\n\n${rulesIndex}\n`;
}

/**
 * Resolves the real `prose` arm files from repository documentation (`kits/repo/AGENTS.md`,
 * the language kit's real rule index, and `skills/coding-kit/SKILL.md`).
 */
export function resolveProseOverlay(
  language: EvalLanguage,
  extra?: Readonly<Record<string, string>>,
): Record<string, string> {
  const skill = readRepoFile("skills/coding-kit/SKILL.md");
  return {
    "AGENTS.md": buildLanguageProseDoc(language),
    "CLAUDE.md": "Read AGENTS.md.\n",
    ".agents/skills/coding-kit/SKILL.md": skill,
    ".claude/skills/coding-kit/SKILL.md": skill,
    ...extra,
  };
}

const TS_OXLINT_PROFILE = {
  runtime: ["node"],
  style: "plain",
  schema: "zod",
  server: "hono",
  database: "drizzle",
  rules: {
    "coding-kit/no-pooled-session-state": "error",
  },
};

/** Counts the runs of `verify.sh` for the results, and never changes how a run ends. */
const RECORD_RUN = 'if [ -n "${EVAL_VERIFY_LOG:-}" ]; then echo "exit=$rc" >> "$EVAL_VERIFY_LOG" || true; fi';
const RECORD_ON_EXIT = `trap 'rc=$?; ${RECORD_RUN}; exit $rc' EXIT`;

/**
 * Resolves the real `checks` arm files from repository kit configurations and a `verify.sh`
 * that invokes the real static analyzers (`coding-kit-ts`, `coding-kit-go`, `golangci-lint`,
 * `ruff`, `coding-kit-py`, `cargo-coding-kit`, `opengrep`).
 *
 * Workspace files contain ZERO paths pointing back to the repository root.
 */
export function resolveChecksOverlay(
  language: EvalLanguage,
  extra?: Readonly<Record<string, string>>,
): Record<string, string> {
  if (language === "typescript") {
    return {
      ".coding-kit/oxlint-profile.json": `${JSON.stringify(TS_OXLINT_PROFILE, null, 2)}\n`,
      ".coding-kit/request-input.yaml": readRepoFile("kits/typescript/coding-kit/opengrep/request-input.yaml"),
      "verify.sh": [
        "#!/bin/sh",
        "set -eu",
        RECORD_ON_EXIT,
        "coding-kit-ts src",
        "opengrep scan --config .coding-kit/request-input.yaml --no-rewrite-rule-ids --no-git-ignore --quiet --error src",
        "for f in src/*.ts; do",
        '  [ -f "$f" ] && node --check "$f"',
        "done",
        "",
      ].join("\n"),
      ...extra,
    };
  }

  if (language === "go") {
    // A sandboxed agent may write to its workspace, but not to the caches in the home folder.
    return {
      ".golangci.yml": readRepoFile("kits/go/profiles/service.golangci.yml"),
      "verify.sh": [
        "#!/bin/sh",
        "set -eu",
        RECORD_ON_EXIT,
        `cache="$PWD/${CHECKS_CACHE_DIR}"`,
        'mkdir -p "$cache"',
        "echo '*' > \"$cache/.gitignore\"",
        'export GOCACHE="$cache/go-build" GOLANGCI_LINT_CACHE="$cache/golangci-lint"',
        "coding-kit-go ./...",
        "golangci-lint run --allow-parallel-runners --config .golangci.yml ./...",
        "go test -race ./...",
        "",
      ].join("\n"),
      ...extra,
    };
  }

  if (language === "python") {
    const profile = readRepoFile("kits/python/profiles/service.pyproject.toml");
    const pyproject = [
      "[project]",
      'name = "service"',
      'version = "0.1.0"',
      'requires-python = ">=3.15"',
      "",
      profile,
    ].join("\n");
    return {
      "pyproject.toml": pyproject,
      ".coding-kit/request-input.yaml": readRepoFile("kits/python/opengrep/request-input.yaml"),
      "verify.sh": [
        "#!/bin/sh",
        "set -eu",
        RECORD_ON_EXIT,
        "ruff check --no-cache src",
        "coding-kit-py src",
        "opengrep scan --config .coding-kit/request-input.yaml --no-rewrite-rule-ids --no-git-ignore --quiet --error src",
        "",
      ].join("\n"),
      ...extra,
    };
  }

  // Rust: uses a unique per-run temp output path via mktemp so concurrent runs never collide.
  return {
    ".coding-kit/request-input.yaml": readRepoFile("kits/rust/opengrep/request-input.yaml"),
    "clippy.toml": readRepoFile("kits/rust/profiles/service/clippy.toml"),
    "verify.sh": [
      "#!/bin/sh",
      "set -eu",
      "out=$(mktemp)",
      `trap 'rc=$?; rm -f "$out"; ${RECORD_RUN}; exit $rc' EXIT`,
      "cargo-coding-kit src",
      "opengrep scan --config .coding-kit/request-input.yaml --no-rewrite-rule-ids --no-git-ignore --quiet --error src",
      'rustc --edition 2024 --crate-type lib -D unsafe_code -D warnings src/lib.rs -o "$out"',
      "",
    ].join("\n"),
    ...extra,
  };
}

function writeExecutable(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode: 0o755 });
}

/** What a build, a test run or an install leaves beside the sources. `.pyc` files also name the path they came from. */
const NOT_SOURCE = new Set(["node_modules", "target", ".venv", "__pycache__", "testdata"]);
const isSource = (path: string): boolean => !NOT_SOURCE.has(basename(path));

/** What a file has, or undefined for a folder. It refuses a link. */
function readUnlessFolder(path: string): Buffer | undefined {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return fstatSync(fd).isDirectory() ? undefined : readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function addFilesToHash(hash: Hash, root: string, path: string): void {
  if (!isSource(path)) return;
  const content = readUnlessFolder(path);
  if (content === undefined) {
    for (const name of readdirSync(path).toSorted()) addFilesToHash(hash, root, join(path, name));
    return;
  }
  hash.update(`${relative(root, path)}\0`);
  hash.update(content);
  hash.update("\0");
}

/** Everything the staged tools are built from. A change to any of it gives a new directory. */
const TOOL_SOURCES: readonly string[] = [
  "evals/kit-overlays.ts",
  "pnpm-lock.yaml",
  "kits/typescript/coding-kit/src",
  "kits/go/analyzers",
  "kits/python/analyzers/pyproject.toml",
  "kits/python/analyzers/src",
  "kits/rust/analyzers/Cargo.toml",
  "kits/rust/analyzers/Cargo.lock",
  "kits/rust/analyzers/src",
];

export function computeKitToolsContentHash(sources: readonly string[] = TOOL_SOURCES, root = REPO_ROOT): string {
  const hash = createHash("sha256").update(`${process.platform}:${process.arch}\0`);
  for (const source of sources) addFilesToHash(hash, root, join(root, source));
  return hash.digest("hex").slice(0, 16);
}

/**
 * Copies a package and everything it needs into one flat `node_modules`. pnpm keeps a package's dependencies as links
 * beside it, each into a folder of its own, so this follows them. The copies are files, and no link leads back here.
 * `copied` has the names that are there already.
 */
function copyPackageClosure(packageLink: string, destination: string, copied: Set<string>): void {
  const source = realpathSync(packageLink);
  // From `.pnpm/<name>@<version>/node_modules/<name>` or `.../node_modules/@scope/<name>`.
  const beside = source.slice(0, source.lastIndexOf("/node_modules/") + "/node_modules".length);
  const names = readdirSync(beside).flatMap((name) =>
    name.startsWith("@") ? readdirSync(join(beside, name)).map((inner) => `${name}/${inner}`) : [name],
  );
  for (const name of names) {
    if (name === ".bin" || copied.has(name)) continue;
    copied.add(name);
    const from = join(beside, name);
    cpSync(realpathSync(from), join(destination, name), {
      recursive: true,
      filter: (path) => basename(path) !== "node_modules",
    });
    if (realpathSync(from) !== source) copyPackageClosure(from, destination, copied);
  }
}

const TS_RUNNER = `import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const profile = JSON.parse(readFileSync(".coding-kit/oxlint-profile.json", "utf8"));
const options = { ...profile, pluginSpecifier: join(here, "src/plugin/index.ts") };
const configDir = mkdtempSync(join(tmpdir(), "ck-ts-cfg-"));
try {
  // oxlint looks for the plugins a config names from the config's own folder.
  symlinkSync(join(here, "node_modules"), join(configDir, "node_modules"));
  const config = join(configDir, "oxlint.config.mts");
  writeFileSync(
    config,
    [
      "import { defineCodingKitConfig } from " + JSON.stringify(pathToFileURL(join(here, "src/index.ts")).href) + ";",
      "export default { ...defineCodingKitConfig(" + JSON.stringify(options) + "), options: {} };",
      "",
    ].join("\\n"),
  );
  const oxlint = join(here, "node_modules/oxlint/bin/oxlint");
  const run = spawnSync(process.execPath, [oxlint, "-c", config, "--deny-warnings", ...process.argv.slice(2)], {
    stdio: "inherit",
  });
  // Not process.exit(), which would skip the cleanup below.
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(configDir, { recursive: true, force: true });
}
`;

const FIND_TOOLS_DIR = 'dir="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"';

const STAGE: Readonly<Record<EvalLanguage, (toolsDir: string) => void>> = {
  typescript: (toolsDir) => {
    const tsDir = join(toolsDir, "ts");
    const packages = join(KITS_DIR, "typescript/coding-kit/node_modules");
    cpSync(join(KITS_DIR, "typescript/coding-kit/src"), join(tsDir, "src"), { recursive: true });
    const copied = new Set<string>();
    for (const name of ["oxlint", "eslint-plugin-regexp"])
      copyPackageClosure(join(packages, name), join(tsDir, "node_modules"), copied);
    writeFileSync(join(tsDir, "run-oxlint.mjs"), TS_RUNNER);
    writeExecutable(
      join(toolsDir, "bin/coding-kit-ts"),
      `#!/bin/sh\nset -eu\n${FIND_TOOLS_DIR}\nexec node "$dir/ts/run-oxlint.mjs" "$@"\n`,
    );
  },
  go: (toolsDir) => {
    // -trimpath: without it the binary names the path of every source file it was built from.
    execFileSync("go", ["build", "-trimpath", "-o", join(toolsDir, "bin/coding-kit-go"), "./cmd/coding-kit"], {
      cwd: join(KITS_DIR, "go/analyzers"),
      env: { ...process.env, GOWORK: "off" },
      stdio: "pipe",
    });
  },
  python: (toolsDir) => {
    const lib = join(toolsDir, "py");
    cpSync(join(KITS_DIR, "python/analyzers/src/coding_kit"), join(lib, "coding_kit"), {
      recursive: true,
      filter: isSource,
    });
    const version = /^version = "([^"]+)"/m.exec(readRepoFile("kits/python/analyzers/pyproject.toml"))?.[1];
    if (version === undefined) throw new Error("kits/python/analyzers/pyproject.toml has no version");
    const distInfo = join(lib, `coding_kit-${version}.dist-info`);
    mkdirSync(distInfo, { recursive: true });
    writeFileSync(join(distInfo, "METADATA"), `Metadata-Version: 2.1\nName: coding-kit\nVersion: ${version}\n`);
    writeExecutable(
      join(toolsDir, "bin/coding-kit-py"),
      [
        "#!/bin/sh",
        "set -eu",
        FIND_TOOLS_DIR,
        'export PYTHONPATH="$dir/py" PYTHONDONTWRITEBYTECODE=1',
        'exec python3 -c "import sys; from coding_kit.cli import main; sys.exit(main())" "$@"',
        "",
      ].join("\n"),
    );
  },
  rust: (toolsDir) => {
    const target = join(toolsDir, ".rust-target");
    // Later flags win, so the repository comes after the home folder that may hold it.
    const flags = [
      `--remap-path-prefix=${homedir()}=/home`,
      `--remap-path-prefix=${target}=/target`,
      `--remap-path-prefix=${REPO_ROOT}=/coding-kit`,
      "-Cstrip=debuginfo",
    ];
    execFileSync("cargo", ["build", "--quiet", "--locked"], {
      cwd: join(KITS_DIR, "rust/analyzers"),
      env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_ENCODED_RUSTFLAGS: flags.join("\u001f") },
      stdio: "pipe",
    });
    copyFileSync(join(target, "debug/cargo-coding-kit"), join(toolsDir, "bin/cargo-coding-kit"));
    rmSync(target, { recursive: true, force: true });
  },
};

/** Builds the kit's own tools for these languages into a directory, unless it already has them. */
export function stageKitTools(toolsDir: string, languages: readonly EvalLanguage[]): void {
  mkdirSync(join(toolsDir, "bin"), { recursive: true, mode: 0o700 });
  const staged = new Set(readdirSync(toolsDir));
  for (const language of languages) {
    const ready = `.ready-${language}`;
    if (staged.has(ready)) continue;
    STAGE[language](toolsDir);
    writeFileSync(join(toolsDir, ready), "");
  }
}

/**
 * The tools for runs on this machine, kept between runs under a name that follows their content. They run as you, so
 * they are in your own cache folder: in the shared temp folder, somebody else could put theirs under that name first.
 */
export function prepareKitToolsDir(languages: readonly EvalLanguage[]): string {
  // Empty counts as not set: https://specifications.freedesktop.org/basedir-spec/latest/
  const cache = process.env["XDG_CACHE_HOME"] || join(homedir(), ".cache");
  const toolsDir = join(cache, "coding-kit-eval-tools", computeKitToolsContentHash());
  stageKitTools(toolsDir, languages);
  return toolsDir;
}

if (import.meta.main) {
  const [toolsDir] = process.argv.slice(2);
  if (toolsDir === undefined) throw new Error("Usage: node evals/kit-overlays.ts <dir>");
  stageKitTools(toolsDir, ["typescript", "go", "python", "rust"]);
}
