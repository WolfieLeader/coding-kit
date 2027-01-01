/** Runs every tool of a kit on one folder of cases, and says which of them reports where. */
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join, relative } from "node:path";
import { promisify } from "node:util";

import { buildGo, type Found, lintGo, lintTypeScript } from "../corpus/lint.ts";

const exec = promisify(execFile);
const KITS = join(import.meta.dirname, "../kits");
/** A web service on Node behind a transaction pooler, which turns on every rule these invariants name. */
const TYPESCRIPT_CONFIG = {
  runtime: ["node"],
  style: "plain",
  schema: "zod",
  server: "hono",
  rules: { "coding-kit/no-pooled-session-state": "error", "coding-kit/no-query-in-loop": "error" },
};

type Output = { readonly stdout: string; readonly stderr: string; readonly code?: number | string };

/** The output of a tool that exits with 1 (or 101 for cargo) when it reports something. */
async function report(
  program: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv = {},
  foundCode = 1,
): Promise<Output> {
  return await exec(program, args, {
    cwd,
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  }).catch((error: unknown) => {
    const output = error as Output;
    if (output.code !== foundCode) throw new Error(`${program} failed: ${output.stderr}`, { cause: error });
    return output;
  });
}

/** Opengrep with a kit's taint rules. */
async function opengrep(dir: string, rules: string): Promise<Found[]> {
  const scan = ["scan", "--config", join(KITS, rules), "--no-rewrite-rule-ids", "--no-git-ignore", "--quiet", "--json"];
  const { stdout } = await report("opengrep", [...scan, "."], dir);
  const { results } = JSON.parse(stdout) as {
    readonly results: readonly {
      readonly check_id: string;
      readonly path: string;
      readonly start: { readonly line: number; readonly col: number };
    }[];
  };
  return results.map(({ check_id, path, start }) => ({
    rule: check_id,
    file: path,
    line: start.line,
    column: start.col,
  }));
}

/** The reports of the kit's own command for Python or Rust, such as `app.py:3:5: guessable-token: <what to do>`. */
function ownReports({ stdout, stderr, code }: Output): Found[] {
  const found = [...stdout.matchAll(/^(.+?):(\d+):(\d+): ([\w-]+): /gm)].map(
    ([, file = "", line = "", column = "", rule = ""]) => ({
      rule,
      file,
      line: Number(line),
      column: Number(column),
    }),
  );
  // `uv` and Python also exit with 1 when the command never ran.
  if (code !== undefined && found.length === 0) throw new Error(`coding-kit failed: ${stderr}`);
  return found;
}

/** Oxlint with the kit's whole config, and Opengrep with its taint rules. */
export async function typeScript(dir: string): Promise<Found[]> {
  const found = await Promise.all([
    lintTypeScript(dir, TYPESCRIPT_CONFIG, { isOwn: false }),
    opengrep(dir, "typescript/coding-kit/opengrep/request-input.yaml"),
  ]);
  return found.flat();
}

/** Ruff and ty with the kit's service profile, the kit's own command, and Opengrep with its rules. */
export async function python(dir: string): Promise<Found[]> {
  const project = '[project]\nname = "cases"\nversion = "0"\nrequires-python = ">=3.15"\n\n';
  const profile = readFileSync(join(KITS, "python/profiles/service.pyproject.toml"), "utf8");
  writeFileSync(join(dir, "pyproject.toml"), project + profile);
  const command = ["run", "--quiet", "--locked", "--no-dev", "--project", join(KITS, "python/analyzers")];
  const [ruff, ty, own, taint] = await Promise.all([
    report("ruff", ["check", "--no-cache", "--output-format=json", "."], dir),
    // No package is installed, so ty can't find the imports. No case is about that.
    report("ty", ["check", "--no-progress", "--ignore=unresolved-import", "--output-format=gitlab"], dir),
    report("uv", [...command, "coding-kit", "."], dir),
    opengrep(dir, "python/opengrep/request-input.yaml"),
  ]);
  const lint = JSON.parse(ruff.stdout) as readonly {
    readonly code: string | null;
    readonly message: string;
    readonly filename: string;
    readonly location: { readonly row: number; readonly column: number };
  }[];
  const types = JSON.parse(ty.stdout) as readonly {
    readonly check_name: string;
    readonly location: {
      readonly path: string;
      readonly positions: { readonly begin: { readonly line: number } };
    };
  }[];
  return [
    ...lint.map(({ code, message, filename, location }) => {
      const file = relative(dir, filename);
      // Ruff gives a syntax error no code, or the name `invalid-syntax`.
      if (code === null || code === "invalid-syntax") throw new Error(`${file}:${String(location.row)}: ${message}`);
      return { rule: code, file, line: location.row, column: location.column };
    }),
    ...types.map(({ check_name, location }) => ({
      rule: check_name,
      file: location.path,
      line: location.positions.begin.line,
      column: 0,
    })),
    ...ownReports(own),
    ...taint,
  ];
}

type Issue = {
  readonly FromLinter: string;
  readonly Text: string;
  readonly Pos: { readonly Filename: string; readonly Line: number; readonly Column: number };
};

/** The kit's analyzers, and golangci-lint with its service profile. `path` is a GOPATH, whose `src/cases` holds the cases. */
export async function go(path: string): Promise<Found[]> {
  const cases = join(path, "src/cases");
  const analyzers = join(KITS, "go/analyzers");
  await buildGo();
  // The analyzers' own tests hold stand-ins for the packages they know, laid out as a GOPATH.
  const stubs = readdirSync(analyzers, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => join(analyzers, name, "testdata"));
  const env = { GO111MODULE: "off", GOFLAGS: "", GOPATH: [path, ...stubs].join(delimiter) };
  // The profile's paths start at `go.mod`, and a GOPATH has none.
  const profile = readFileSync(join(KITS, "go/profiles/service.golangci.yml"), "utf8");
  writeFileSync(join(path, "golangci.yml"), profile.replace("relative-path-mode: gomod", "relative-path-mode: wd"));
  const run = ["run", "--config", join(path, "golangci.yml"), "--allow-parallel-runners"];
  const all = ["--max-issues-per-linter=0", "--max-same-issues=0", "--output.json.path=stdout", "--show-stats=false"];
  const [own, { stdout }] = await Promise.all([
    lintGo(cases, env),
    report("golangci-lint", [...run, ...all, "./..."], cases, env),
  ]);
  const { Issues } = JSON.parse(stdout) as { readonly Issues: readonly Issue[] };
  return [
    ...own,
    ...Issues.map(({ FromLinter, Text, Pos }) => {
      if (FromLinter === "typecheck") throw new Error(`${Pos.Filename}:${String(Pos.Line)}: ${Text}`);
      // gosec, gocritic and staticcheck start with the check's own name: "G202: SQL string concatenation".
      const rule = /^(\w+): /.exec(Text)?.[1] ?? FromLinter;
      return { rule, file: Pos.Filename, line: Pos.Line, column: Pos.Column };
    }),
  ];
}

/**
 * Each release of the pre-alpha changes the package file and the lints, so another one fails far from the reason. When
 * `blood` is another one, its launcher runs the pinned one, if that is installed beside it.
 */
async function useBlood(): Promise<void> {
  const installer = readFileSync(join(KITS, "blood/scripts/install-blood.sh"), "utf8");
  const wanted = /^version=(.+)$/m.exec(installer)?.[1];
  const versionOf = async (): Promise<string | undefined> =>
    /^blood (\S+)/.exec((await exec("blood", ["--version"])).stdout)?.[1];
  let version = await versionOf();
  if (version !== wanted && process.env["BLOOD_TOOLCHAIN"] === undefined) {
    process.env["BLOOD_TOOLCHAIN"] = wanted;
    version = await versionOf().catch(() => version);
  }
  if (version !== wanted)
    throw new Error(
      `This is Blood ${String(version)}, and the kit needs ${String(wanted)}: run sh kits/blood/scripts/install-blood.sh`,
    );
}

/**
 * Blood's compiler and linter, and the kit's checks. `dir` is the Blood package that holds the cases.
 * A refused case never reaches the linter, so what the compiler refuses is reported and then left out.
 */
export async function blood(dir: string): Promise<Found[]> {
  await useBlood();
  const kit = join(dir, "../blood-kit");
  // A copy, because two runs in one Blood package stop each other, and `blood test` may run in the kit.
  for (const part of ["package.blood", "package.lock", "src"])
    cpSync(join(KITS, "blood", part), join(kit, part), { recursive: true });
  for (const part of ["package.blood", "package.lock"])
    cpSync(join(KITS, "blood/testdata/fixtures/flagged", part), join(dir, part));
  cpSync(join(KITS, "blood/blood-lint.json"), join(dir, "blood-lint.json"));
  const [, { stderr }] = await Promise.all([
    exec("blood", ["pkg", "fetch"], { cwd: kit }).then(async () =>
      exec("blood", ["build", "coding_kit.main", "-o", "coding-kit"], { cwd: kit }),
    ),
    exec("blood", ["pkg", "fetch"], { cwd: dir }).then(async () => report("blood", ["check", "--all-errors"], dir)),
  ]);
  const found = (rule: string, file: string, line: string): Found => ({
    rule,
    file,
    line: Number(line),
    column: 0,
  });

  const refused: Found[] = [];
  for (const [, file = "", line = ""] of stderr.matchAll(/^ --> (.+\.blood):(\d+):\d+$/gm))
    refused.push(found("blood check", file, line));
  for (const file of new Set(refused.map((one) => one.file))) rmSync(join(dir, file));

  await exec("git", ["init", "--quiet"], { cwd: dir });
  await exec("git", ["add", "--all", "--", "*.blood"], { cwd: dir });
  const lint = await report("blood", ["lint", "flagged"], dir);
  const own = await report(join(kit, "coding-kit"), [], dir);
  // A report on a whole test names the test and no line: `flagged.failable_tests_1.adds an order: warning lint[...]`.
  const wholeTests = [
    ...`${lint.stdout}${lint.stderr}`.matchAll(/^flagged\.(\w+)\.(.+?): \w+ lint\[(\w+)\]/gm),
  ].flatMap(([, folder = "", test = "", rule = ""]) =>
    readdirSync(join(dir, folder)).flatMap((file) => {
      const lines = readFileSync(join(dir, folder, file), "utf8").split("\n");
      const line = lines.findIndex((text) => text.startsWith(`test "${test}"`)) + 1;
      return line > 0 ? [found(rule, `${folder}/${file}`, String(line))] : [];
    }),
  );
  return [
    ...refused,
    ...wholeTests,
    ...[...`${lint.stdout}${lint.stderr}`.matchAll(/^(\S+\.blood):(\d+):\d+: \w+ lint\[(\w+)\]/gm)].map(
      ([, file = "", line = "", rule = ""]) => found(rule, file, line),
    ),
    ...[...`${own.stdout}${own.stderr}`.matchAll(/^(\S+\.blood):(\d+): ([\w-]+): /gm)].map(
      ([, file = "", line = "", rule = ""]) => found(rule, file, line),
    ),
  ];
}

type ClippyMessage = {
  readonly reason?: string;
  readonly message?: {
    readonly level?: string;
    readonly message?: string;
    readonly code?: { readonly code: string } | null;
    readonly spans?: readonly {
      readonly file_name: string;
      readonly line_start: number;
      readonly column_start: number;
      readonly is_primary: boolean;
    }[];
  };
};

/** Clippy with the service profile over tiny offline stub crates, the kit's own command, and Opengrep with its rules. */
export async function rust(dir: string): Promise<Found[]> {
  const rustKit = join(KITS, "rust");
  const stubs = join(rustKit, "testdata/fixtures/stubs");
  const profile = join(rustKit, "profiles/service");
  const lints = readFileSync(join(profile, "Cargo.lints.toml"), "utf8");
  cpSync(join(profile, "clippy.toml"), join(dir, "clippy.toml"));

  const caseFolders = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .toSorted();

  const mods: string[] = [];
  for (const folder of caseFolders) {
    const files = readdirSync(join(dir, folder))
      .filter((name) => name.endsWith(".rs"))
      .toSorted();
    for (const [idx, file] of files.entries()) {
      const modName = `${folder}_${String(idx)}`;
      mods.push(`#[path = "../${folder}/${file}"]\npub mod ${modName};`);
    }
  }

  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/lib.rs"), `${mods.join("\n")}\n`);

  const deps = readdirSync(stubs)
    .toSorted()
    .map((crate) => `${crate} = { path = ${JSON.stringify(join(stubs, crate))} }`)
    .join("\n");
  const memberLints = lints
    .replace("[workspace.lints.rust]", "[lints.rust]")
    .replace("[workspace.lints.clippy]", "[lints.clippy]");
  writeFileSync(
    join(dir, "Cargo.toml"),
    `[package]\nname = "cases"\nversion = "0.1.0"\nedition = "2024"\n\n[dependencies]\n${deps}\n\n${memberLints}`,
  );

  const command = [
    "run",
    "--quiet",
    "--locked",
    "--manifest-path",
    join(rustKit, "analyzers/Cargo.toml"),
    "--",
    // Off by default.
    "--enable=write-needs-where",
    ...caseFolders,
  ];
  // Clippy creates temporary `target*` directories while `cargo-coding-kit` and Opengrep walk `dir` in parallel.
  const targetDir = `${dir}-target`;
  let clippy: Output;
  let own: Output;
  let taint: Found[];
  try {
    [clippy, own, taint] = await Promise.all([
      report(
        "cargo",
        ["clippy", "--offline", "--message-format=json", "--", "-D", "warnings"],
        dir,
        { CARGO_TARGET_DIR: targetDir },
        101,
      ),
      report("cargo", command, dir),
      opengrep(dir, "rust/opengrep/request-input.yaml"),
    ]);
  } finally {
    rmSync(targetDir, { recursive: true, force: true });
  }

  const findings: Found[] = [...ownReports(own), ...taint];
  for (const line of clippy.stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const msg = JSON.parse(line) as ClippyMessage;
    if (msg.reason !== "compiler-message" || msg.message === undefined) continue;
    const { level, message: text, code, spans = [] } = msg.message;
    if (level === "error" && (code === null || code === undefined || /^E\d{4}$/.test(code.code))) {
      const primary = spans.find((span) => span.is_primary);
      const where = primary === undefined ? "" : `${primary.file_name}:${String(primary.line_start)}: `;
      throw new Error(`rust compile error: ${where}${text ?? ""}`);
    }
    if (code === null || code === undefined) continue;
    for (const span of spans) {
      if (!span.is_primary) continue;
      const rel = relative(dir, join(dir, span.file_name)).replaceAll("\\", "/");
      findings.push({
        rule: code.code,
        file: rel,
        line: span.line_start,
        column: span.column_start,
      });
    }
  }
  return findings;
}
