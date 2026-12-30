#!/usr/bin/env node
/**
 * Runs each kit's real tools over the attack samples from `atlases/application-security/samples.md`
 * (TypeScript, Go, Blood) and `invariants/attacks/samples-python-rust.md` (Python, Rust), and fails
 * when any previously-caught attack stops being reported OR when a previously-missed attack starts
 * being reported without updating `invariants/attacks/manifest.json` and the generated OWASP tables.
 *
 *   node invariants/attacks/check.ts                  # every installed language
 *   node invariants/attacks/check.ts TypeScript Go    # selected languages
 *   node invariants/attacks/check.ts --attack=ssrf    # selected attack(s)
 *   node invariants/attacks/check.ts --dump           # print observed rules per sample (diagnostic)
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { promisify } from "node:util";

import { type Found, lintTypeScript } from "../../corpus/lint.ts";
import { type Language, LANGUAGES } from "../cases.ts";
import { blood, go, python, rust } from "../kits.ts";
import { type AttackManifest, evaluateAll, validateManifest } from "./evaluate.ts";
import { attackFolder, EXTRA_GO_STUBS, loadAllAttackSamples, materializeSampleCode } from "./samples.ts";

const exec = promisify(execFile);
const ROOT = join(import.meta.dirname, "../..");
const KITS = join(ROOT, "kits");
const MANIFEST_PATH = join(import.meta.dirname, "manifest.json");
const BETTERLEAKS_CONFIG = join(ROOT, "kits/repo/betterleaks.toml");

/**
 * Full TypeScript web + React configuration so both server (Hono/Drizzle/Zod/Node) and browser
 * (React/DOM/WebStorage) attack samples run under the exact rules the TypeScript kit ships.
 */
const TS_SERVER_CONFIG = {
  runtime: ["node"],
  style: "plain",
  schema: "zod",
  server: "hono",
  rules: { "coding-kit/no-pooled-session-state": "error" },
};

const TS_REACT_CONFIG = {
  runtime: ["browser"],
  style: "plain",
  frontend: "react",
};

const OPTIONAL_TOOLS: Partial<Record<Language, readonly string[]>> = {
  Python: ["ruff", "ty", "uv"],
  Blood: ["blood"],
  Rust: ["cargo", "cargo-clippy"],
};

const isInstalled = (tool: string): boolean =>
  (process.env["PATH"] ?? "").split(delimiter).some((dir) => existsSync(join(dir, tool)));

async function runOpengrep(dir: string, rulesRelativePath: string): Promise<Found[]> {
  const args = [
    "scan",
    "--config",
    join(KITS, rulesRelativePath),
    "--no-rewrite-rule-ids",
    "--no-git-ignore",
    "--quiet",
    "--json",
    ".",
  ];
  const output = await exec("opengrep", args, { cwd: dir, maxBuffer: 64 * 1024 * 1024 }).catch((error: unknown) => {
    const out = error as { readonly stdout: string; readonly stderr: string; readonly code?: number };
    if (out.code !== 1) throw new Error(`opengrep failed: ${out.stderr}`, { cause: error });
    return out;
  });
  const parsed = JSON.parse(output.stdout) as {
    readonly results: readonly {
      readonly check_id: string;
      readonly path: string;
      readonly start: { readonly line: number; readonly col: number };
    }[];
  };
  return parsed.results.map(({ check_id, path, start }) => ({
    rule: check_id,
    file: path,
    line: start.line,
    column: start.col,
  }));
}

/** Runs Betterleaks in directory mode (no git history required) and maps findings to `Betterleaks`. */
async function runBetterleaks(dir: string): Promise<Found[]> {
  if (!isInstalled("betterleaks")) return [];
  const args = [dir, `--config=${BETTERLEAKS_CONFIG}`, "--redact", "--jsonl", "--no-banner"];
  const output = await exec("betterleaks", args, { maxBuffer: 64 * 1024 * 1024 }).catch((error: unknown) => {
    const out = error as { readonly stdout: string; readonly stderr: string; readonly code?: number };
    if (out.code !== 1) throw new Error(`betterleaks failed: ${out.stderr}`, { cause: error });
    return out;
  });
  const found: Found[] = [];
  for (const line of output.stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const item = JSON.parse(line) as {
      readonly finding?: {
        readonly location?: { readonly path?: string; readonly start_line?: number };
      };
    };
    const filePath = item.finding?.location?.path;
    if (filePath === undefined) continue;
    found.push({
      rule: "Betterleaks",
      file: relative(dir, realpathSync(filePath)).replaceAll("\\", "/"),
      line: item.finding?.location?.start_line ?? 1,
      column: 0,
    });
  }
  return found;
}

/** Runs Oxlint (server + React configs), Opengrep taint rules, and Betterleaks on TypeScript samples. */
async function runTypeScript(serverDir: string, reactDir: string): Promise<Found[]> {
  const tasks: Promise<Found[]>[] = [
    lintTypeScript(serverDir, TS_SERVER_CONFIG, { isOwn: false }),
    runOpengrep(serverDir, "typescript/coding-kit/opengrep/request-input.yaml"),
    runBetterleaks(serverDir),
  ];
  if (existsSync(reactDir)) {
    tasks.push(lintTypeScript(reactDir, TS_REACT_CONFIG, { isOwn: false }));
  }
  const results = await Promise.all(tasks);
  return results.flat();
}

/** Runs Go kit analyzers + golangci-lint + Betterleaks, placing extra stubs first in GOPATH. */
async function runGo(goRoot: string): Promise<Found[]> {
  // Write extra stubs inside `goRoot/src/` which is first on GOPATH in `invariants/kits.ts#go`.
  for (const [stubRel, content] of Object.entries(EXTRA_GO_STUBS)) {
    const dest = join(goRoot, "src", stubRel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
  const [kitFound, leaks] = await Promise.all([go(goRoot), runBetterleaks(join(goRoot, "src/cases"))]);
  return [...kitFound, ...leaks];
}

async function runPython(pyDir: string): Promise<Found[]> {
  const [kitFound, leaks] = await Promise.all([python(pyDir), runBetterleaks(pyDir)]);
  return [...kitFound, ...leaks];
}

async function runRust(rsDir: string): Promise<Found[]> {
  const [kitFound, leaks] = await Promise.all([rust(rsDir), runBetterleaks(rsDir)]);
  return [...kitFound, ...leaks];
}

/** Ensures a newer local `blood` CLI honors the repo's pinned toolchain from `kits/blood/package.blood`. */
async function runBlood(bloodDir: string): Promise<Found[]> {
  const prev = process.env["BLOOD_TOOLCHAIN"];
  if (prev === undefined) {
    const manifestText = readFileSync(join(KITS, "blood/package.blood"), "utf8");
    const pinned = /toolchain:\s*"([^"]+)"/.exec(manifestText)?.[1];
    if (pinned !== undefined) {
      const { stdout } = await exec("blood", ["--version"]).catch(() => ({ stdout: "" }));
      if (!stdout.includes(pinned)) {
        process.env["BLOOD_TOOLCHAIN"] = pinned;
      }
    }
  }
  try {
    return await blood(bloodDir);
  } finally {
    if (prev === undefined) delete process.env["BLOOD_TOOLCHAIN"];
  }
}

function parseCliArgs(argv: readonly string[]): {
  readonly requestedLanguages: Language[];
  readonly onlyAttacks: Set<string>;
  readonly dump: boolean;
} {
  const requestedLanguages: Language[] = [];
  const onlyAttacks = new Set<string>();
  let dump = false;

  for (const arg of argv) {
    if (arg === "--dump") {
      dump = true;
    } else if (arg.startsWith("--attack=")) {
      for (const id of arg.slice("--attack=".length).split(",")) {
        if (id.trim() !== "") onlyAttacks.add(id.trim());
      }
    } else if (LANGUAGES.includes(arg as Language)) {
      requestedLanguages.push(arg as Language);
    } else {
      throw new Error(
        `Unknown argument "${arg}". Expected language (${LANGUAGES.join(", ")}), --attack=<id>, or --dump`,
      );
    }
  }
  return { requestedLanguages, onlyAttacks, dump };
}

async function main(): Promise<void> {
  const { requestedLanguages, onlyAttacks, dump } = parseCliArgs(process.argv.slice(2));
  const samples = loadAllAttackSamples();
  const manifest = dump ? undefined : (JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as AttackManifest);

  if (manifest !== undefined) {
    const schemaErrors = validateManifest(manifest, samples);
    if (schemaErrors.length > 0) {
      for (const err of schemaErrors) console.error(`manifest error: ${err}`);
      process.exitCode = 1;
      return;
    }
  }

  const isCI = process.env["CI"] !== undefined;
  const candidateLangs = requestedLanguages.length > 0 ? requestedLanguages : [...LANGUAGES];
  const languages: Language[] = [];
  const skipped: string[] = [];
  for (const language of candidateLangs) {
    const missing = isCI ? [] : (OPTIONAL_TOOLS[language] ?? []).filter((tool) => !isInstalled(tool));
    if (missing.length === 0) languages.push(language);
    else skipped.push(`No ${missing.join(" and no ")} here, so ${language} attack samples did not run. CI runs them.`);
  }

  const workRoot = realpathSync(mkdtempSync(join(tmpdir(), "attack-proof-")));
  const dirs = {
    tsServer: join(workRoot, "ts-server"),
    tsReact: join(workRoot, "ts-react"),
    go: join(workRoot, "go"),
    python: join(workRoot, "python"),
    rust: join(workRoot, "rust"),
    blood: join(workRoot, "blood"),
  };

  try {
    let hasTsReact = false;
    const folderToAttack = new Map<string, string>();
    const materializedCounts = new Map<Language, number>();

    for (const [attackId, langMap] of samples) {
      if (onlyAttacks.size > 0 && !onlyAttacks.has(attackId)) continue;
      const folder = attackFolder(attackId);
      folderToAttack.set(folder, attackId);

      for (const language of languages) {
        const sample = langMap.get(language);
        if (sample === undefined) continue;
        const code = materializeSampleCode(sample);
        materializedCounts.set(language, (materializedCounts.get(language) ?? 0) + 1);

        let destDir: string;
        if (language === "TypeScript") {
          if (sample.react === true) {
            hasTsReact = true;
            destDir = join(dirs.tsReact, folder);
          } else {
            destDir = join(dirs.tsServer, folder);
          }
        } else if (language === "Go") {
          destDir = join(dirs.go, "src/cases", folder);
        } else if (language === "Python") {
          destDir = join(dirs.python, folder);
        } else if (language === "Rust") {
          destDir = join(dirs.rust, folder);
        } else {
          destDir = join(dirs.blood, folder);
        }
        mkdirSync(destDir, { recursive: true });
        writeFileSync(join(destDir, sample.filename), code);
      }
    }

    const activeLanguages = languages.filter((lang) => (materializedCounts.get(lang) ?? 0) > 0);
    const results = new Map<Language, Found[]>(
      await Promise.all(
        activeLanguages.map(async (language) => {
          if (language === "TypeScript") {
            const list = await runTypeScript(dirs.tsServer, hasTsReact ? dirs.tsReact : join(workRoot, "no-react"));
            return [language, list] as const;
          }
          if (language === "Go") return [language, await runGo(dirs.go)] as const;
          if (language === "Python") return [language, await runPython(dirs.python)] as const;
          if (language === "Rust") return [language, await runRust(dirs.rust)] as const;
          return [language, await runBlood(dirs.blood)] as const;
        }),
      ),
    );

    const reportsByKey = new Map<string, Set<string>>();
    for (const [language, findings] of results) {
      for (const finding of findings) {
        const normalized = finding.file.replaceAll("\\", "/").replace(/^\.\//, "");
        const topFolder = normalized.split("/", 1)[0] ?? "";
        const attackId = folderToAttack.get(topFolder);
        if (attackId === undefined) continue;
        const key = `${language}:${attackId}`;
        const set = reportsByKey.get(key) ?? new Set<string>();
        set.add(finding.rule);
        reportsByKey.set(key, set);
      }
    }

    if (dump) {
      for (const language of activeLanguages) {
        console.log(`\n=== ${language} (${String(materializedCounts.get(language) ?? 0)} samples) ===`);
        for (const [attackId, langMap] of samples) {
          if (!langMap.has(language)) continue;
          if (onlyAttacks.size > 0 && !onlyAttacks.has(attackId)) continue;
          const rules = [...(reportsByKey.get(`${language}:${attackId}`) ?? [])].toSorted();
          console.log(`  ${attackId.padEnd(20)} -> ${rules.length === 0 ? "(none)" : rules.join(", ")}`);
        }
      }
      return;
    }

    if (manifest === undefined) return;
    const issues = evaluateAll(manifest, activeLanguages, reportsByKey, onlyAttacks);
    for (const language of activeLanguages) {
      const total = materializedCounts.get(language) ?? 0;
      const langIssues = issues.filter((issue) => issue.language === language);
      const caught = manifest.attacks.filter(
        (a) => (onlyAttacks.size === 0 || onlyAttacks.has(a.id)) && a.languages[language]?.status === "caught",
      ).length;
      const status = langIssues.length === 0 ? "ok" : "FAIL";
      console.log(`${status.padEnd(5)} ${language}: ${String(caught)} of ${String(total)} attack samples caught`);
    }
    for (const issue of issues) {
      console.error(`  ✗ [${issue.kind}] ${issue.message}`);
    }
    for (const note of skipped) console.log(note);
    if (issues.length > 0) process.exitCode = 1;
  } finally {
    rmSync(workRoot, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (import.meta.main) {
  await main();
}
