import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

import { describe, expect, it, vi } from "vitest";

import { selectSteps, VERIFY_PARTS } from "./verify.ts";

const root = resolve(import.meta.dirname, "..", "..");
const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);

// Steps every run gets, whatever changed.
const always = new Set(["betterleaks", "lychee", "unicode safety"]);

// Files that only the checks every run gets read, or that no check reads:
// agent harness settings, issue forms and the banner.
const unchecked = new Set([
  ".agents/skills",
  ".claude/hooks",
  ".claude/skills",
  ".githooks",
  ".codex/config.toml",
  ".github/ISSUE_TEMPLATE/false-positive.yml",
  ".github/ISSUE_TEMPLATE/rule-gap.yml",
  ".betterleaks.toml",
  ".gitignore",
  ".mcp.json",
  "LICENSE",
  ".github/assets/coding-kit-banner.svg",
]);

describe("selectSteps", () => {
  // A link breaks when the file it points to goes, in a Markdown file the diff never touched.
  it("checks every Markdown file's links, whatever changed", () => {
    const lychee = selectSteps(["kits/sql/kit.go"]).find((step) => step.name === "lychee");
    expect(lychee?.args).toContain("atlases/sql/postgres-18-19.md");
  });

  it("runs from the repository root", () => {
    expect(process.cwd()).toBe(root);
  });

  // kits/repo/tools/check.sh compares the pins these files hold, so a change to any of them runs it.
  it("runs the tools parity check when a file it reads changes", () => {
    const read = [
      ...readFileSync(resolve(root, "kits/repo/tools/check.sh"), "utf8").matchAll(/\$root\/([\w./-]+)/g),
    ].map((match) => match[1] ?? "");
    expect(read).toContain("kits/sql/squawk.yaml");
    expect(read.filter((file) => !selectSteps([file]).some((step) => step.name === "tools parity"))).toEqual([]);
  });

  // go test runs the script on the kit's fixtures; the repository's own workflows run it too.
  it("tests the GitHub Actions kit when its script changes", () => {
    const names = selectSteps(["kits/github-actions/scripts/check-workflows.ts"]).map((step) => step.name);
    expect(names).toEqual(expect.arrayContaining(["go test (root)", "workflow checks"]));
  });

  // Each of these tests reads a file outside its own folder, or runs code from there.
  it.each([
    // kits/go/analyzers/validatetag/rules_test.go compares its validator with the one required here.
    ["kits/go/validate/go.mod", "go test (kits/go/analyzers)"],
    // kits/go/atlas_test.go reads the projects that a pick cites.
    ["atlases/go-lint/lint-patterns.md", "go test (root)"],
    // kits/python's tests lint the starter, and its script runs it with its packages.
    ["kits/python/templates/app/src/app/main.py", "go test (root)"],
    ["kits/python/templates/app/uv.lock", "python starter"],
    ["kits/python/templates/Makefile", "python starter"],
    ["kits/python/test-app.sh", "python starter"],
    ["kits/python/profiles/service.pyproject.toml", "invariants"],
    ["kits/python/opengrep/request-input.yaml", "invariants"],
    // .github/scripts/verify.ts runs its steps with these two.
    ["kits/repo/verify/verify.ts", "verify unit tests"],
    ["kits/repo/verify/suite-lock.ts", "verify unit tests"],
    // This file runs the secret scan of each template.
    ["kits/go/templates/Makefile", "verify unit tests"],
    ["kits/github-actions/templates/security.yml", "verify unit tests"],
    // .github/scripts/release-workflows.test.ts compares the workflows with the parts, and with the branch rules.
    [".github/scripts/verify.ts", "release unit tests"],
    [".github/rulesets/main.json", "release unit tests"],
    // .github/scripts/release-notes.test.ts reads the Blood kit's version and its notes.
    ["kits/blood/CHANGELOG.md", "release unit tests"],
    ["kits/blood/package.blood", "release unit tests"],
    // .github/scripts/release-workflows.test.ts reads the versions of the two analyzer packages.
    ["kits/python/analyzers/pyproject.toml", "release unit tests"],
    ["kits/rust/analyzers/Cargo.toml", "release unit tests"],
    // kits/rust/kit_test.go tests the Rust kit and invariants/kits.ts runs Rust cases.
    ["kits/rust/decisions.yaml", "tools parity"],
    ["kits/rust/profiles/service/Cargo.lints.toml", "invariants"],
    ["kits/rust/profiles/service/Cargo.lints.toml", "go test (root)"],
    // The two analyzer packages: invariants/kits.ts runs both, and invariants/words.test.ts reads their names.
    ["kits/python/analyzers/src/coding_kit/names.py", "corpus & invariants unit tests"],
    ["kits/python/analyzers/src/coding_kit/names.py", "invariants"],
    ["kits/rust/analyzers/src/names.rs", "corpus & invariants unit tests"],
    ["kits/rust/analyzers/src/names.rs", "invariants"],
    // They take their lint settings from these two.
    ["kits/python/templates/app/pyproject.toml", "python analyzers ruff"],
    ["kits/rust/profiles/cli/clippy.toml", "rust analyzers clippy"],
  ])("a change to %s runs %s", (file, name) => {
    expect(selectSteps([file]).map((step) => step.name)).toContain(name);
  });

  // A kit script is copied into other repositories, so it is checked as strictly as the templates.
  it("typechecks and lints a kit's script when it changes", () => {
    for (const file of [
      "kits/github-actions/scripts/check-workflows.ts",
      "kits/terraform/scripts/check-terraform.ts",
    ]) {
      const names = selectSteps([file]).map((step) => step.name);
      expect(names).toEqual(expect.arrayContaining(["templates typecheck", "templates lint"]));
    }
  });

  // A module that is published without its floor would lose its tests without a word.
  it("holds the published Go modules to how much of them their tests reach", () => {
    const published = tracked.filter((file) => /^kits\/go\/[a-z]+\/CHANGELOG\.md$/.test(file));
    const steps = selectSteps(undefined).filter((step) => step.name.startsWith("go test") && step.program === "sh");
    expect(steps.map((step) => `${String(step.cwd)}/CHANGELOG.md`)).toEqual(published);
    expect(steps.every((step) => step.args.at(-1) === "90")).toBe(true);
  });

  it("holds the Python and Rust analyzers to the same floor", () => {
    const steps = selectSteps(undefined).filter(({ name }) => /^(?:python|rust) analyzers test$/.test(name));
    expect(steps.map((step) => step.cwd)).toEqual(["kits/python/analyzers", "kits/rust/analyzers"]);
    expect(steps.every((step) => step.args.at(-1) === "90")).toBe(true);
  });

  it.each([
    ["passes a total at the floor", "a.go:1:\tf\t0.0%\ntotal:\t(statements)\t90.0%", 0, 0],
    ["fails a total under it", "a.go:1:\tf\t100.0%\ntotal:\t(statements)\t89.9%", 0, 1],
    ["fails when go tool cover stops before the total", "a.go:1:\tf\t100.0%", 1, 1],
    ["fails when go tool cover prints nothing", "", 1, 1],
  ])("%s", (_, printed, coverStatus, status) => {
    const step = selectSteps(undefined).find(({ name }) => name === "go test (kits/go/validate)");
    const dir = mkdtempSync(join(tmpdir(), "floor-"));
    try {
      const go = `#!/bin/sh\n[ "$1" = test ] && exit 0\nprintf '%s\\n' '${printed}'\nexit ${String(coverStatus)}\n`;
      writeFileSync(join(dir, "go"), go, { mode: 0o755 });
      const env = { ...process.env, PATH: `${dir}:${String(process.env["PATH"])}` };
      expect(spawnSync("sh", [...(step?.args ?? [])], { env }).status).toBe(status);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // analysistest loads real packages from source, which -race makes about four times slower. TestStrangeCode runs
  // every analyzer, so it alone keeps the race detector there.
  it.each([
    [
      "kits/go/analyzers",
      [
        "test -race -count=1 -run ^TestStrangeCode$ .",
        expect.stringMatching(/^test (?:-p \d+ )?-count=1 -coverpkg=\.\/\.\.\. -coverprofile=\S+ \.\/\.\.\.$/),
      ],
    ],
    [
      "kits/go/validate",
      [expect.stringMatching(/^test (?:-p \d+ )?-race -count=1 -coverpkg=\.\/\.\.\. -coverprofile=\S+ \.\/\.\.\.$/)],
    ],
  ])("runs the tests of %s for data races and for coverage", (module, commands) => {
    const step = selectSteps(undefined).find(({ name }) => name === `go test (${module})`);
    const dir = mkdtempSync(join(tmpdir(), "race-"));
    try {
      const log = join(dir, "log");
      writeFileSync(
        join(dir, "go"),
        `#!/bin/sh\n[ "$1" = test ] && echo "$*" >>"${log}" && exit\nprintf 'total:\\t(statements)\\t100.0%%\\n'\n`,
        { mode: 0o755 },
      );
      const env = { ...process.env, PATH: `${dir}:${String(process.env["PATH"])}` };
      expect(spawnSync("sh", [...(step?.args ?? [])], { env }).status).toBe(0);
      expect(readFileSync(log, "utf8").trim().split("\n")).toEqual(commands);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // `go test -run` passes when no test has the name.
  it("races a test that runs every analyzer", () => {
    const source = readFileSync(resolve(root, "kits/go/analyzers/strange_test.go"), "utf8");
    expect(source).toMatch(/^func TestStrangeCode\(t \*testing\.T\) \{$/m);
    expect(source).toContain("Requires: analyzers.All(),");
  });

  // -count=1 would turn off Go's test cache, which answers a second run in a second.
  it("lets Go's test cache answer for a module that a change left alone", () => {
    const steps = selectSteps(["go.mod"]).filter((step) => step.name.startsWith("go test"));
    expect(steps.map((step) => step.name)).toEqual(["go test (root)", "go test (kits/go/analyzers)"]);
    expect(steps.filter((step) => /-count|-race|-cover/.test(step.args.join(" ")))).toEqual([]);
  });

  // Two runs of Blood in one package stop each other, so each waits for the one before it.
  it("runs the Blood kit's own steps one after the other when it changes", () => {
    const steps = selectSteps(["kits/blood/src/sql.blood"]).filter((step) => step.program === "blood");
    expect(steps.map((step) => step.name)).toEqual(["blood packages", "blood check", "blood lint", "blood test"]);
    expect(steps.slice(1).map((step) => step.after)).toEqual(steps.slice(0, -1).map((step) => step.name));
  });

  // The light steps all run before the ones under the lock, so a light one that needs a locked one never waits for it.
  it("lets no light step wait for one under the lock", () => {
    const steps = selectSteps(undefined);
    const locked = new Set(steps.filter((step) => step.suite === true).map((step) => step.name));
    const wrong = steps.filter((step) => step.suite !== true && step.after !== undefined && locked.has(step.after));
    expect(wrong.map((step) => step.name)).toEqual([]);
  });

  // CI runs only the parts, so a step that is in none of them would never run there, and nothing would say so.
  it("gives each step of a full run to exactly one part", () => {
    const names = (steps: ReturnType<typeof selectSteps>): string[] => steps.map((step) => step.name).toSorted();
    const parts = VERIFY_PARTS.map((part) => selectSteps(undefined, part));
    expect(names(parts.flat())).toEqual(names(selectSteps(undefined)));
    expect(new Set(names(parts.flat())).size).toBe(parts.flat().length);
    expect(parts.filter((steps) => steps.length === 0)).toEqual([]);
  });

  // A step waits only for one of its own run, so in two parts the second would start without the first.
  it("keeps a step in one part with the step it waits for", () => {
    for (const part of VERIFY_PARTS) {
      const steps = selectSteps(undefined, part);
      const waits = steps.flatMap(({ after }) => (after === undefined ? [] : [after]));
      expect(steps.map((step) => step.name)).toEqual(expect.arrayContaining(waits));
    }
  });

  // CI installs Blood and the npm packages only for the parts that need them.
  it("puts the steps that need Blood in the blood part, and gives the Go parts nothing but Go", () => {
    expect(selectSteps(undefined, "blood").map((step) => step.name)).toEqual([
      "invariants",
      "blood packages",
      "blood check",
      "blood lint",
      "blood test",
    ]);
    const go = VERIFY_PARTS.filter((part) => part.startsWith("go-")).flatMap((part) => selectSteps(undefined, part));
    expect(go.filter((step) => !step.name.startsWith("go test ("))).toEqual([]);
  });

  it("runs the Python starter in a part of its own, because it installs packages", () => {
    expect(selectSteps(undefined, "python").map((step) => step.name)).toEqual(["python starter"]);
  });

  // CI installs Rust for the Rust part only.
  it.each(["python", "rust"] as const)("runs the %s analyzers in a part of their own", (language) => {
    const names = selectSteps(undefined, `${language}-analyzers`).map((step) => step.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => !name.startsWith(`${language} analyzers `))).toEqual([]);
  });

  it.each([
    ["a part that does not exist", "--part=go", 2, 'unknown part "go"'],
    ["a part with no name", "--part=", 2, 'unknown part ""'],
    // It would run the small check and look like the big one.
    ["an option that does not exist", "--ful", 1, "Unknown option '--ful'"],
  ])("refuses %s", (_, option, status, message) => {
    // Without the refusal it would start a full run here.
    const run = spawnSync(process.execPath, [".github/scripts/verify.ts", "--full", option], {
      encoding: "utf8",
      timeout: 4000,
    });
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain(message);
    expect(run.status).toBe(status);
  });

  // A matcher that names a moved folder runs nothing, and the diff-aware run
  // before a push then skips that folder's checks without a word.
  it("gives every tracked file a check of its own", () => {
    const missed = tracked.filter(
      (file) => !unchecked.has(file) && selectSteps([file]).every((step) => always.has(step.name)),
    );
    expect(missed).toEqual([]);
  });

  it("lists only tracked files as unchecked", () => {
    expect([...unchecked].filter((file) => !tracked.includes(file))).toEqual([]);
  });

  it("runs every check on a full run", () => {
    const names = selectSteps(undefined).map((step) => step.name);
    const changed = new Set(tracked.flatMap((file) => selectSteps([file]).map((step) => step.name)));
    expect(names.filter((name) => !changed.has(name))).toEqual([]);
  });

  it("serializes heavy test suites under the suite lock and skips unrelated Go modules on TypeScript or Blood edits", () => {
    const fullSteps = selectSteps(undefined);
    for (const name of [
      "go test (root)",
      "go test (kits/go/analyzers)",
      "go test (kits/go/validate)",
      "coding-kit package test",
      "coding-kit package check",
      "coding-kit effective config",
      "templates lint",
      "templates typecheck",
      "templates tests",
      "formal models (tla-ts)",
      "opengrep rules",
      "opengrep",
      "blood test",
      "invariants",
      "python starter",
      "python analyzers test",
      "rust analyzers clippy",
      "rust analyzers test",
    ]) {
      expect(fullSteps.find((step) => step.name === name)?.suite, name).toBe(true);
    }

    const tsOnly = selectSteps(["kits/typescript/coding-kit/src/index.ts"]).map((step) => step.name);
    expect(tsOnly).not.toContain("go test (kits/go/analyzers)");
    expect(tsOnly).not.toContain("go test (kits/go/validate)");

    const bloodOnly = selectSteps(["kits/blood/src/sql.blood"]).map((step) => step.name);
    expect(bloodOnly).not.toContain("go test (kits/go/analyzers)");
    expect(bloodOnly).not.toContain("go test (kits/go/validate)");

    const analyzersOnly = selectSteps(["kits/go/analyzers/analyzers.go"]).map((step) => step.name);
    expect(analyzersOnly).toContain("go test (kits/go/analyzers)");
    expect(analyzersOnly).not.toContain("go test (kits/go/validate)");

    // A test path is a filter on part of a path, so it also finds the same test in a checkout inside this one.
    const vitestSteps = fullSteps.filter((step) => step.program.endsWith("/vitest"));
    expect(vitestSteps).not.toStrictEqual([]);
    for (const { name, args } of vitestSteps) {
      const excluded = args.filter((_arg, index) => args[index - 1] === "--exclude");
      expect(excluded, name).toStrictEqual(expect.arrayContaining([".claude/**", ".local/**", ".worktrees/**"]));
    }

    if (process.env["CI"] === undefined) {
      const goStep = fullSteps.find((step) => step.name === "go test (root)");
      expect(goStep?.args).toContain("-p");
      const vitestStep = fullSteps.find((step) => step.name === "verify unit tests");
      expect(vitestStep?.args.some((arg) => arg.startsWith("--maxWorkers="))).toBe(true);
      const oxfmtStep = fullSteps.find((step) => step.name === "oxfmt");
      expect(oxfmtStep?.args.some((arg) => arg.startsWith("--threads="))).toBe(true);
    }
  });
});

// betterleaks reads no merge commit unless it is told to, so a secret typed while a conflict is solved stays unseen.
describe("the secret scan", () => {
  // The repository of this test has no other base than `origin/main`.
  vi.stubEnv("VERIFY_BASE", undefined);
  const step = selectSteps([]).find(({ name }) => name === "betterleaks");
  vi.unstubAllEnvs();
  const commandIn = (file: string): readonly string[] => {
    const command = /betterleaks git .*/.exec(readFileSync(resolve(root, file), "utf8"))?.[0];
    return ["sh", "-c", command ?? "exit 2"];
  };

  it.each([
    [".github/scripts/verify.ts", ["betterleaks", ...(step?.args ?? [])]],
    [
      "kits/repo/verify/verify.ts",
      [process.execPath, resolve(root, "kits/repo/verify/verify.ts"), "--base=origin/main", "--part=betterleaks"],
    ],
    ["kits/go/templates/Makefile", commandIn("kits/go/templates/Makefile")],
    ["kits/python/templates/Makefile", commandIn("kits/python/templates/Makefile")],
    ["kits/github-actions/templates/security.yml", commandIn("kits/github-actions/templates/security.yml")],
  ])("of %s finds a secret that only a merge commit adds", (_, [program = "", ...args]) => {
    const dir = mkdtempSync(join(tmpdir(), "merge-secret-"));
    const env = { ...process.env, CI: "true", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
    const git = (...given: readonly string[]): number | null =>
      spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...given], { cwd: dir, env })
        .status;
    const save = (text: string, ...commit: readonly string[]): void => {
      writeFileSync(join(dir, "a.txt"), text);
      git("add", ".");
      expect(git("commit", "-q", ...commit)).toBe(0);
    };
    const scan = (): { readonly status: number | null; readonly said: string } => {
      const { status, stdout, stderr } = spawnSync(program, args, { cwd: dir, env, encoding: "utf8" });
      return { status, said: `${stdout}${stderr}` };
    };
    try {
      git("init", "-q", "-b", "main");
      copyFileSync(resolve(root, "kits/repo/betterleaks.toml"), join(dir, ".betterleaks.toml"));
      save("base\n", "-m", "init");
      git("switch", "-q", "-c", "feature");
      save("feature\n", "-m", "feature");
      git("switch", "-q", "main");
      save("main\n", "-m", "main");
      git("update-ref", "refs/remotes/origin/main", "main");
      git("switch", "-q", "feature");
      expect(git("merge", "main")).toBe(1);
      save("both\n", "-m", "merge");
      expect(scan()).toMatchObject({ status: 0 });

      const token = `ghp_${createHash("sha256").update("made up").digest("hex").slice(0, 36)}`;
      save(`token = ${token}\n`, "--amend", "--no-edit");
      const { status, said } = scan();
      expect(said).toContain("github-pat");
      expect(status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The built-in rule for this token reports nothing unless the token's ID stands near it.
  it("finds a PlanetScale service token without its ID, even in a test", () => {
    const dir = mkdtempSync(join(tmpdir(), "planetscale-token-"));
    const config = resolve(root, "kits/repo/betterleaks.toml");
    const scan = (text: string): { readonly status: number | null; readonly found: number } => {
      writeFileSync(join(dir, "db.test.ts"), text);
      const args = [dir, `--config=${config}`, "--redact", "--jsonl", "--no-banner"];
      const { status, stdout } = spawnSync("betterleaks", args, { encoding: "utf8" });
      return { status, found: stdout.split('"rule_id":"planetscale-service-token"').length - 1 };
    };
    try {
      const token = `pscale_tkn_${createHash("sha256").update("made up").digest("hex").slice(0, 43)}`;
      const one = { status: 1, found: 1 };
      expect(scan(`const key = "${token}";`)).toStrictEqual(one);
      expect(scan(`https://id:${token}@example.com`)).toStrictEqual(one);
      expect(scan(`pscale_id = 0dm7fw8prpel\n${token}`)).toStrictEqual(one);
      const sample = `pscale_tkn_${"x".repeat(43)}`;
      const placeholder = `${"pscale_tkn"}_your-service-token-goes-here-please-replace`;
      expect(scan(`${sample} ${placeholder} pscale_tkn_abc123 my_${token}`)).toStrictEqual({ status: 0, found: 0 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
