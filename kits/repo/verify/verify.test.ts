import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  bufSteps,
  buildStepEnv,
  detectChangedFiles,
  findDisallowedDisables,
  localGoPackages,
  shouldRunFull,
  localWorkerLimit,
  OutputTail,
  parseArgs,
  runChecks,
  runSteps,
  runSuiteSteps,
  selectStepsByPart,
  type Step,
  versionWarning,
} from "./verify.ts";

function git(cwd: string, args: readonly string[]): void {
  execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
    cwd,
    stdio: "pipe",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
}

describe("detectChangedFiles", () => {
  // Git quotes a name with a quote, a tab, a newline or a letter outside ASCII, and then no check knows its ending.
  it("names every file by its own name, whatever happened to it", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-names-"));
    const put = (names: readonly string[], text: string) => {
      for (const name of names) writeFileSync(join(repo, name), text);
    };
    const odd = [" a", "a b", "a ", "é", "\u{1F600}", 'a "b"', "a\tb", "a\nb", "a\\b", "-a", "$(a)", "'a'", "*"];
    const named = (kind: string) => odd.map((name) => `${name}.${kind}.ts`);
    try {
      git(repo, ["init", "-b", "main"]);
      for (const kind of ["edited", "deleted", "moved", "relinked", "same"]) put(named(kind), `${kind}\n`);
      git(repo, ["add", "-A"]);
      git(repo, ["commit", "-m", "init"]);
      git(repo, ["checkout", "-b", "feat/change"]);
      put(named("edited"), "2\n");
      for (const name of [...named("deleted"), ...named("relinked")]) unlinkSync(join(repo, name));
      for (const name of named("relinked")) symlinkSync("a b.same.ts", join(repo, name));
      for (const name of named("moved")) renameSync(join(repo, name), join(repo, name.replace("moved", "new")));
      git(repo, ["add", "-A"]);
      git(repo, ["commit", "-m", "change"]);
      put(named("untracked"), "");
      // What main got after the branch left it is not the branch's change.
      git(repo, ["checkout", "main"]);
      put(["later.ts"], "");
      git(repo, ["add", "later.ts"]);
      git(repo, ["commit", "-m", "later"]);
      git(repo, ["checkout", "feat/change"]);

      const kinds = ["edited", "deleted", "moved", "new", "relinked", "untracked"];
      expect(detectChangedFiles("main", repo).files.toSorted()).toStrictEqual(kinds.flatMap(named).toSorted());
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("reports deletions, both sides of renames, and falls back to full on unknown base", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-verify-"));
    try {
      git(repo, ["init", "-b", "main"]);
      mkdirSync(join(repo, "packages", "a"), { recursive: true });
      mkdirSync(join(repo, "kits", "b"), { recursive: true });
      writeFileSync(join(repo, "packages", "a", "one.ts"), "export const one = 1;\n");
      writeFileSync(join(repo, "kits", "b", "old.ts"), "export const oldVal = 1;\n");
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "init"]);

      git(repo, ["checkout", "-b", "feat/change"]);
      // Delete the only file in packages/a
      unlinkSync(join(repo, "packages", "a", "one.ts"));
      // Rename across directories
      mkdirSync(join(repo, "apps", "c"), { recursive: true });
      git(repo, ["mv", "kits/b/old.ts", "apps/c/moved.ts"]);
      git(repo, ["add", "-A"]);
      git(repo, ["commit", "-m", "delete and move"]);

      const detected = detectChangedFiles("main", repo);
      expect(detected.fallbackFull).toBe(false);
      expect(detected.files).toContain("packages/a/one.ts");
      expect(detected.files).toContain("kits/b/old.ts");
      expect(detected.files).toContain("apps/c/moved.ts");

      // Missing base ref must fall back to full verification instead of returning empty.
      const missingBase = detectChangedFiles("origin/does-not-exist", repo);
      expect(missingBase.fallbackFull).toBe(true);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("a repository", () => {
  /** What `verify` says it would run, from the message for a check that doesn't exist. */
  const checks = (repo: string): string =>
    spawnSync(process.execPath, [join(import.meta.dirname, "verify.ts"), "--full", "--quiet", "--part=none"], {
      cwd: repo,
      encoding: "utf8",
    }).stderr;

  it("with more file names than 1 MB is read whole", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-large-"));
    try {
      git(repo, ["init", "-b", "main"]);
      const empty = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo, encoding: "utf8", input: "" });
      const names = Array.from({ length: 6000 }, (_, i) => `packages/${"a".repeat(200)}/${String(i)}.md`);
      execFileSync("git", ["update-index", "--index-info"], {
        cwd: repo,
        input: names.map((name) => `100644 ${empty.trim()}\t${name}\n`).join(""),
      });
      git(repo, ["commit", "-q", "-m", "docs: many"]);
      const detected = detectChangedFiles("main", repo); // None of them is on disk, so each one reads as deleted.
      expect({ ...detected, files: detected.files.length }).toStrictEqual({ fallbackFull: false, files: 6000 });

      writeFileSync(join(repo, "script.sh"), "echo hi\n");
      git(repo, ["add", "script.sh"]);
      expect(checks(repo)).toContain("shellcheck");
      const shape = spawnSync(process.execPath, [join(import.meta.dirname, "code-shape.ts")], { cwd: repo });
      expect(shape.status).toBe(0);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  // Oxlint lints the frontmatter and the scripts of an Astro file, and follows the comments there.
  it("with a locked rule disabled in an Astro file fails, changed or not, and one with a reason passes", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-astro-"));
    const said = (...args: readonly string[]): string =>
      spawnSync(process.execPath, [join(import.meta.dirname, "verify.ts"), "--quiet", "--part=none", ...args], {
        cwd: repo,
        encoding: "utf8",
      }).stderr;
    const page = (rule: string): string =>
      [
        "---",
        "const { run } = Astro.props;",
        "---",
        "<style>a { background: url(//cdn.example.com/a.png); }</style>",
        "<p>Don't panic</p>",
        "<script>",
        `  // oxlint-disable-next-line ${rule} -- a protocol's bit mask`,
        "  run();",
        "</script>",
        "",
      ].join("\n");
    try {
      git(repo, ["init", "-b", "main"]);
      git(repo, ["commit", "--allow-empty", "-m", "init"]);
      writeFileSync(join(repo, "index.astro"), page("coding-kit/no-shell-exec"));
      const locked = "index.astro:7: inline disable of locked rule coding-kit/no-shell-exec";
      expect(said("--base=main")).toContain(locked);
      expect(said("--full")).toContain(locked);
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "page"]);
      expect(said("--full")).toContain(locked);

      writeFileSync(join(repo, "index.astro"), page("eslint/no-bitwise"));
      expect(said("--base=main")).not.toContain("locked");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("with no workflow gets no check of workflows", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-plain-"));
    try {
      git(repo, ["init", "-b", "main"]);
      mkdirSync(join(repo, ".github"));
      writeFileSync(join(repo, ".github/CODEOWNERS"), "* @example/team\n");
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "init"]);
      expect(checks(repo)).not.toMatch(/actionlint|zizmor/);

      writeFileSync(join(repo, ".github/dependabot.yml"), "version: 2\nupdates: []\n");
      expect(checks(repo)).toContain("zizmor");
      expect(checks(repo)).not.toContain("actionlint");

      mkdirSync(join(repo, ".github/workflows"));
      writeFileSync(join(repo, ".github/workflows/ci.yml"), "on: push\n");
      expect(checks(repo)).toMatch(/actionlint.*zizmor/);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it.each([
    ["a.ts", true],
    ["a.mts", true],
    ["a.cts", true],
    ["web/a.tsx", true],
    ["data.json", true],
    ["pnpm-lock.yaml", true],
    ["README.md", false],
    ["compose.yaml", false],
  ])("that changed only %s: its scripts run is %s", (file, runs) => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-trigger-"));
    try {
      git(repo, ["init", "-b", "main"]);
      const scripts = { typecheck: "tsc", lint: "oxlint", test: "vitest run" };
      writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts }));
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "init"]);
      mkdirSync(join(repo, "web"));
      writeFileSync(join(repo, file), "{}\n");
      const planned = (): readonly string[] =>
        spawnSync(process.execPath, [join(import.meta.dirname, "verify.ts"), "--base=main", "--quiet", "--part=none"], {
          cwd: repo,
          encoding: "utf8",
        }).stderr.match(/pnpm (?:typecheck|lint|test)|turbo \(affected\)/g) ?? [];
      expect(planned()).toStrictEqual(runs ? ["pnpm typecheck", "pnpm lint", "pnpm test"] : []);

      writeFileSync(join(repo, "turbo.json"), "{}\n");
      git(repo, ["add", "turbo.json"]);
      git(repo, ["commit", "-m", "turbo"]);
      git(repo, ["update-ref", "refs/heads/main", "HEAD"]);
      expect(planned()).toStrictEqual(runs ? ["turbo (affected)"] : []);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("gives the shell checks its hooks, and none of the files beside them", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-hooks-"));
    try {
      const bin = join(repo, "bin");
      mkdirSync(bin);
      for (const tool of ["shellcheck", "shfmt"]) {
        writeFileSync(join(bin, tool), `#!/bin/sh\necho "$@" >>${tool}.args\n`, { mode: 0o755 });
      }
      git(repo, ["init", "-b", "main"]);
      git(repo, ["commit", "--allow-empty", "-m", "init"]);
      mkdirSync(join(repo, ".githooks/lib"), { recursive: true });
      for (const file of ["pre-push", "hooks.test.ts", "README.md", "lib/run.sh", "lib/notes"]) {
        writeFileSync(join(repo, ".githooks", file), "");
      }
      // Nothing here is committed: a full run has to see these files too.
      for (const full of [[], ["--full"]]) {
        const { status, stderr } = spawnSync(
          process.execPath,
          [join(import.meta.dirname, "verify.ts"), "--base=main", "--part=shellcheck,shfmt", ...full],
          { cwd: repo, encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? ""}` } },
        );
        expect(status, stderr).toBe(0);
        const given = readFileSync(join(repo, "shellcheck.args"), "utf8").trim().split(" ").slice(2);
        expect(given.toSorted()).toStrictEqual([".githooks/lib/run.sh", ".githooks/pre-push"]);
        expect(readFileSync(join(repo, "shfmt.args"), "utf8")).not.toContain("README");
        for (const tool of ["shellcheck", "shfmt"]) rmSync(join(repo, `${tool}.args`));
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("that Git can't read is an error, and not an empty one", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-none-"));
    try {
      expect(checks(repo)).toContain("git ls-files failed");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("bufSteps", () => {
  const userProto = (fields: string): string =>
    `syntax = "proto3";\n\npackage acme.user.v1;\n\nmessage User {\n${fields}}\n`;
  const run = (repo: string): Record<string, number | null> =>
    Object.fromEntries(
      bufSteps("main", repo).map((step) => [
        step.name,
        spawnSync(step.program, [...step.args], { cwd: step.cwd, stdio: "pipe" }).status,
      ]),
    );

  it("passes an added field and fails a renumbered one against the merge base, and fails an unformatted file, with the template buf.yaml", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-buf-"));
    try {
      git(repo, ["init", "-b", "main"]);
      // No buf.yaml on the base: nothing to break yet, so only lint runs.
      writeFileSync(join(repo, "README.md"), "app\n");
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "init"]);
      git(repo, ["checkout", "-b", "feat/proto"]);
      copyFileSync(new URL("../../go/templates/proto/buf.yaml", import.meta.url), join(repo, "buf.yaml"));
      mkdirSync(join(repo, "proto", "acme", "user", "v1"), { recursive: true });
      const proto = join(repo, "proto", "acme", "user", "v1", "user.proto");
      writeFileSync(proto, userProto("  string id = 1;\n  string email = 2;\n"));
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "add proto"]);
      expect(run(repo)).toStrictEqual({ "buf format": 0, "buf lint": 0 });

      git(repo, ["checkout", "main"]);
      git(repo, ["merge", "--ff-only", "feat/proto"]);
      git(repo, ["checkout", "-b", "feat/change"]);
      writeFileSync(proto, userProto("  string id = 1;\n  string email = 2;\n  string name = 3;\n"));
      git(repo, ["commit", "-am", "add a field"]);
      expect(run(repo)).toStrictEqual({ "buf format": 0, "buf lint": 0, "buf breaking": 0 });

      writeFileSync(proto, userProto("  string id = 1;\n  string email = 4;\n  string name = 3;\n"));
      git(repo, ["commit", "-am", "renumber a field"]);
      expect(run(repo)).toStrictEqual({ "buf format": 0, "buf lint": 0, "buf breaking": 100 });

      writeFileSync(proto, userProto("  string id = 1;\n  string   email = 4;\n  string name = 3;\n"));
      git(repo, ["commit", "-am", "misformat a field"]);
      expect(run(repo)["buf format"]).not.toBe(0);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("versionWarning", () => {
  it("warns when local tool version diverges from CI workflow or tools.tsv pin and stays quiet when aligned", () => {
    const workflow = "      - name: Install actionlint 1.7.12\n";
    expect(versionWarning("actionlint", "1.7.12", workflow)).toBeUndefined();
    expect(versionWarning("actionlint", "1.7.9", workflow)).toContain("1.7.12");
    expect(versionWarning("zizmor", "1.33.1", workflow)).toBeUndefined();

    const toolsTsv = "zizmor\t1.33.1\tsha256\n";
    expect(versionWarning("zizmor", "zizmor 1.33.1", toolsTsv)).toBeUndefined();
    expect(versionWarning("zizmor", "zizmor 1.30.0", toolsTsv)).toContain("1.33.1");
  });

  // What each tool prints, beside the pin of the kit's own `tools.tsv`, where some have a `v` and some don't.
  it.each([
    ["actionlint", (version: string) => `${version}\ninstalled by downloading from release page`],
    ["betterleaks", (version: string) => version],
    ["zizmor", (version: string) => `zizmor ${version}`],
  ])("knows the pinned release of %s, with or without a v", (tool, print) => {
    const tsv = readFileSync(new URL("../tools/tools.tsv", import.meta.url), "utf8");
    const pin = new RegExp(`^${tool}\\tv?(\\S+)`, "m").exec(tsv)?.[1] ?? "";
    for (const installed of [pin, `v${pin}`]) expect(versionWarning(tool, print(installed), tsv)).toBeUndefined();
    expect(versionWarning(tool, print("0.0.1"), tsv)).toContain(pin);
  });
});

describe("findDisallowedDisables", () => {
  it("catches blanket disables (including with -- reason), multi-line block disables, template interpolation disables, and locked rules while surviving JSX apostrophes and regex quotes", () => {
    const src = [
      "/* oxlint-disable */",
      "/* oxlint-disable -- blanket with reason */",
      "const r = /'/;",
      "const tick = /`/;",
      "const el = <p>Don't panic</p>;",
      "const jsx = <div>hi</div>; // oxlint-disable-next-line coding-kit/no-shell-exec -- bypass after JSX close tag",
      "const tpl = `$" + "{/* oxlint-disable coding-kit/no-shell-exec */ 1}`;",
      "/*\n oxlint-disable coding-kit/no-weak-crypto -- bypass\n*/",
      "const a = 1; // oxlint-disable-line coding-kit/disable-needs-reason -- bypass",
      "// oxlint-disable-next-line coding-kit/no-raw-sql-sinks -- bypass",
      "// oxlint-disable-next-line coding-kit/no-sensitive-output -- bypass",
      "// oxlint-disable-next-line eslint/no-bitwise -- protocol mask requires bitwise OR",
      'const docExample = "// oxlint-disable-next-line coding-kit/no-shell-exec -- docs only";',
    ].join("\n");

    const findings = findDisallowedDisables("src/db.tsx", src);
    expect(findings).toHaveLength(8);
    expect(findings[0]).toContain("blanket lint disable");
    expect(findings[1]).toContain("blanket lint disable");
    expect(findings[2]).toContain("coding-kit/no-shell-exec");
    expect(findings[3]).toContain("coding-kit/no-shell-exec");
    expect(findings[4]).toContain("coding-kit/no-weak-crypto");
    expect(findings[5]).toContain("coding-kit/disable-needs-reason");
    expect(findings[6]).toContain("coding-kit/no-raw-sql-sinks");
    expect(findings[7]).toContain("coding-kit/no-sensitive-output");
  });

  it.each(["require-secure-cookie-flags", "no-confusable-identifiers", "no-append-only-writes", "no-redacted-value"])(
    "refuses an inline disable of %s",
    (rule) => {
      expect(
        findDisallowedDisables("src/a.ts", `// oxlint-disable-next-line coding-kit/${rule} -- bypass`),
      ).toStrictEqual([`src/a.ts:1: inline disable of locked rule coding-kit/${rule}`]);
    },
  );

  // https://github.com/oxc-project/oxc/blob/oxlint_v1.100.0/crates/oxc_linter/src/loader/partial_loader/astro.rs
  it.each<[string, readonly string[]]>([
    ["text that looks like a comment", ["<p>accepts image/* files</p>", "<script>"]],
    ["a template's backtick", ["<p>Press ` to open</p>", "<script>"]],
    ["a script in an HTML comment", ["<!-- <script> --><p>image/*</p>", "<script>"]],
    ["a script with no end tag", ['<script src="/a.js" /><p>image/*</p>', "<script>"]],
    ["a script whose tag holds a >", ["<p>image/*</p>", '<script data-a="/>" onload={() => {}}>']],
    ["another script that ends in a comment", ["<script>/* open</script><p></p>", "<script is:inline>"]],
  ])("finds a disable in an Astro script after %s, on its own line", (_, before) => {
    const lines = [
      "---",
      "const a = 1;",
      "---",
      ...before,
      "// oxlint-disable-next-line coding-kit/no-shell-exec -- x",
    ];
    expect(findDisallowedDisables("a.astro", [...lines, "run();", "</script>"].join("\r\n"))).toStrictEqual([
      `a.astro:${String(lines.length)}: inline disable of locked rule coding-kit/no-shell-exec`,
    ]);
  });

  it("reads the frontmatter of an Astro file, and none of the text around its scripts", () => {
    const disable = "// oxlint-disable-next-line coding-kit/no-shell-exec -- x";
    expect(findDisallowedDisables("a.astro", ["", "---", disable, "---", ""].join("\n"))).toStrictEqual([
      "a.astro:3: inline disable of locked rule coding-kit/no-shell-exec",
    ]);
    const text = [
      `<pre>${disable}</pre>`,
      `<!-- <script>${disable}`,
      "</script> -->",
      "<script>run();</script>",
      disable,
    ];
    expect(findDisallowedDisables("a.astro", ["---", "---", ...text].join("\n"))).toStrictEqual([]);
    expect(findDisallowedDisables("a.astro", text.join("\n"))).toStrictEqual([]);
  });

  // What a slash means depends on what stands before it, and a regex that is read as a division can open a template
  // which hides every comment after it.
  it.each([
    ["a regex after the head of an if", "if (0) /`/;"],
    ["a regex after the head of a while and a for", "while (0) /`/; for await (const a of b) /`/;"],
    ["a regex after a block", "if (0) {} /`/;"],
    ["a regex after a function whose type is an object", "function f(): { a: 1 } { return x; } /`/;"],
    ["a regex after a function with a generic type", "function f(): Promise<T> { return x; } /`/;"],
    ["a regex after a class", "class A {} /`/;"],
    ["a division after a value that is not null", "const a = b! / 2;"],
    ["a division after a count", "const a = i++ / 2;"],
    ["a division after an object", "const a = {} / 2;"],
    ["a division after a call to a method named if", "const a = b.if(c) / 2;"],
    ["a division after a function that is a value", "const a = function () { return 1; } / 2;"],
    ["a division after a function with a name and parts", "f(function g({ a }) { if (a) {} return a; } / 2);"],
    ["a regex after a function that is a statement", "function f() { return 1; } /`/;"],
    ["a JSX tag that ends itself after spread props", "const a = <A {...b} />;"],
    ["a JSX text between two values", "const a = <p>of {b} / {c}</p>;"],
  ])("sees a disable after %s", (_, code) => {
    const disable = "oxlint-disable-line coding-kit/no-shell-exec -- x";
    const found = [1, 2].map((line) => `a.tsx:${String(line)}: inline disable of locked rule coding-kit/no-shell-exec`);
    expect(
      findDisallowedDisables("a.tsx", `${code} // ${disable}\nrun(); // ${disable}\nconst t = \`a\`;`),
    ).toStrictEqual(found);
  });

  it.each(["\r", "\u2028", "\u2029"])("reads the line after a comment that %j ends", (end) => {
    const code = `// a${end}// oxlint-disable-line coding-kit/no-shell-exec -- x`;
    expect(findDisallowedDisables("a.ts", code)).toHaveLength(1);
  });

  it("sees a disable after a backtick that no other one ends, as in a JSX text", () => {
    const code = "const a = <p>Press ` to open</p>; // oxlint-disable-line coding-kit/no-shell-exec -- x";
    expect(findDisallowedDisables("a.tsx", code)).toHaveLength(1);
  });

  it.each([
    ["a string", 'const doc = "// oxlint-disable-line coding-kit/no-shell-exec";'],
    ["a template after an object", "const a = {}; const doc = `// oxlint-disable-line coding-kit/no-shell-exec`;"],
    ["a template after a block", "if (a) { b(); }\nconst doc = `\n// oxlint-disable-line coding-kit/no-shell-exec\n`;"],
    ["a regex", "const re = /[/]/ ; const two = /\\/\\/ oxlint-disable-line coding-kit\\/no-shell-exec/;"],
  ])("says nothing about a disable that %s only quotes", (_, code) => {
    expect(findDisallowedDisables("a.ts", code)).toStrictEqual([]);
  });

  // Oxlint 1.99 reads `eslint-plugin-unicorn/no-null` in a disable comment as `unicorn/no-null`.
  it.each(["eslint-plugin-", "oxlint-plugin-"])("reads a locked rule behind %s", (prefix) => {
    expect(
      findDisallowedDisables("a.ts", `// oxlint-disable-next-line ${prefix}coding-kit/no-shell-exec -- x`),
    ).toStrictEqual(["a.ts:1: inline disable of locked rule coding-kit/no-shell-exec"]);
  });

  // Rust's `char::is_whitespace` has no U+FEFF, and `\s` does.
  it("reads U+FEFF as Oxlint does: as part of a word, and no space", () => {
    const locked = "coding-kit/no-shell-exec";
    expect(findDisallowedDisables("a.ts", `/* oxlint-disable no-console \uFEFF- ${locked} */`)).toStrictEqual([
      `a.ts:1: inline disable of locked rule ${locked}`,
    ]);
    expect(findDisallowedDisables("a.ts", `/*\uFEFFoxlint-disable ${locked} */`)).toStrictEqual([]);
  });

  it.each(['const s = "</script>";', "const s = `</script>`;", "// not the end: </script>"])(
    "finds a disable in an Astro script after %j",
    (line) => {
      const page = [
        "<script>",
        line,
        "// oxlint-disable-next-line coding-kit/no-shell-exec -- x",
        "run();",
        "</script>",
      ];
      expect(findDisallowedDisables("a.astro", page.join("\n"))).toStrictEqual([
        "a.astro:3: inline disable of locked rule coding-kit/no-shell-exec",
      ]);
    },
  );

  it("ends the rule list at the first -- like Oxlint, so `rule-- reason` still names the rule", () => {
    const findings = findDisallowedDisables(
      "src/a.ts",
      [
        "// oxlint-disable-next-line coding-kit/no-shell-exec-- glued reason",
        "/* oxlint-disable coding-kit/no-weak-crypto--reason */",
        "// oxlint-disable-next-line eslint/no-bitwise-- protocol mask",
      ].join("\n"),
    );
    expect(findings).toHaveLength(2);
    expect(findings[0]).toContain("coding-kit/no-shell-exec");
    expect(findings[1]).toContain("coding-kit/no-weak-crypto");
  });

  it("catches comma-only, single-dash, and U+0085 whitespace disables that Oxlint accepts", () => {
    const findings = findDisallowedDisables(
      "src/a.ts",
      [
        "/* oxlint-disable , */",
        "/* oxlint-disable - some reason */",
        "// oxlint-disable-next-line - reason",
        "/* oxlint-disable coding-kit/no-shell-exec - reason */",
        "/* oxlint-disable\u0085*/",
        "// oxlint-disable-next-line no-console\u0085coding-kit/no-shell-exec -- reason",
      ].join("\n"),
    );
    expect(findings).toHaveLength(6);
    expect(findings[0]).toContain("blanket lint disable");
    expect(findings[1]).toContain("blanket lint disable");
    expect(findings[2]).toContain("blanket lint disable");
    expect(findings[3]).toContain("coding-kit/no-shell-exec");
    expect(findings[4]).toContain("blanket lint disable");
    expect(findings[5]).toContain("coding-kit/no-shell-exec");
  });

  it("reads a dash before a last space as the end of an empty rule list, as Oxlint does", () => {
    expect(findDisallowedDisables("a.ts", "// oxlint-disable-next-line - \neval(code);\n")).toStrictEqual([
      "a.ts:1: blanket lint disable without explicit rule names",
    ]);
  });

  it.each(["-\uFEFF ", "\uFEFF- "])("reads on after %j, which ends no rule list in Oxlint", (dash) => {
    const line = `// oxlint-disable-next-line no-console ${dash}coding-kit/no-shell-exec -- a valid reason here`;
    expect(findDisallowedDisables("a.ts", `${line}\nexecSync("id");\n`)).toStrictEqual([
      "a.ts:1: inline disable of locked rule coding-kit/no-shell-exec",
    ]);
  });
});

describe("parseArgs & buildStepEnv", () => {
  it("refuses an option it doesn't know", () => {
    expect(() => parseArgs(["--ful"])).toThrow('verify: unknown option "--ful"');
  });

  it("parses --fast, --part, --full, and sets NODE_COMPILE_CACHE and TURBO_SCM_BASE", () => {
    const parsed = parseArgs(["--fast", "--part", "lint", "--base=origin/release"], {});
    expect(parsed).toStrictEqual({ full: false, fast: true, quiet: false, baseRef: "origin/release", part: "lint" });

    const env = buildStepEnv({ PATH: process.env["PATH"] }, parsed, 18);
    expect(env["NODE_COMPILE_CACHE"]).toBeTruthy();
    expect(env["TURBO_SCM_BASE"]).toBe("origin/release");
    // Turborepo multiplies this by the workers that each package's own test run takes.
    expect(env["TURBO_CONCURRENCY"]).toBe("4");
    expect(env["GOMAXPROCS"]).toBe("9");
    expect(env["RAYON_NUM_THREADS"]).toBe("9");

    // CI keeps full runner capacity; explicit caller overrides always win locally.
    const ciEnv = buildStepEnv({ PATH: process.env["PATH"], CI: "true" }, parsed, 18);
    expect(ciEnv["TURBO_CONCURRENCY"]).toBeUndefined();
    // Without a go.work of its own, a Go module must not join the one of a folder above it.
    expect(ciEnv["GOWORK"]).toBe("off");
    expect(buildStepEnv({ PATH: process.env["PATH"], GOWORK: "/src/go.work" })["GOWORK"]).toBe("/src/go.work");
    expect(ciEnv["GOMAXPROCS"]).toBeUndefined();
    expect(ciEnv["RAYON_NUM_THREADS"]).toBeUndefined();

    const customEnv = buildStepEnv(
      { PATH: process.env["PATH"], TURBO_CONCURRENCY: "2", GOMAXPROCS: "3", RAYON_NUM_THREADS: "4" },
      parsed,
      18,
    );
    expect(customEnv["TURBO_CONCURRENCY"]).toBe("2");
    expect(customEnv["GOMAXPROCS"]).toBe("3");
    expect(customEnv["RAYON_NUM_THREADS"]).toBe("4");

    expect([localWorkerLimit(2), localWorkerLimit(8), localWorkerLimit(18)]).toStrictEqual([2, 4, 9]);
    expect([localGoPackages(2), localGoPackages(4), localGoPackages(8), localGoPackages(18)]).toStrictEqual([
      2, 2, 2, 4,
    ]);

    const steps = [{ name: "betterleaks" }, { name: "pnpm lint" }, { name: "pnpm test" }];
    expect(selectStepsByPart(steps, "pnpm lint").matched.map((s) => s.name)).toStrictEqual(["pnpm lint"]);
    expect(selectStepsByPart(steps, "betterleaks,pnpm test").matched.map((s) => s.name)).toStrictEqual([
      "betterleaks",
      "pnpm test",
    ]);
    // Substring match, unknown parts, and mixed valid+unknown parts must ALL fail loudly.
    expect(selectStepsByPart(steps, "lint").error).toContain("unknown step");
    expect(selectStepsByPart(steps, "nonexistent").error).toContain("unknown step");
    const mixed = selectStepsByPart(steps, "pnpm lint,database-1");
    expect(mixed.matched).toStrictEqual([]);
    expect(mixed.error).toContain("database-1");
  });
});

describe("OutputTail", () => {
  const lines = (from: number, to: number): string =>
    Array.from({ length: to - from }, (_, i) => `line ${String(from + i)}\n`).join("");

  it("keeps the last whole lines, and counts the others", () => {
    const tail = new OutputTail(100);
    for (let i = 0; i < 1000; i += 1) tail.push(Buffer.from(`line ${String(i)}\n`));
    const kept = tail.text.split("\n").length - 1;
    expect(kept).toBeGreaterThan(5);
    expect(tail.text).toBe(lines(1000 - kept, 1000));
    expect(tail.omitted).toBe(1000 - kept);
  });

  // A tool that prints in a loop filled the memory until the whole run died.
  it("holds a bounded part of an endless stream, also when it is one line", () => {
    for (const chunk of [Buffer.alloc(1000, "x"), Buffer.from(`${"é".repeat(500)}\n`)]) {
      const tail = new OutputTail(5000);
      for (let i = 0; i < 1000; i += 1) {
        tail.push(chunk);
        expect(tail.size).toBeLessThanOrEqual(10_000);
      }
      expect(tail.text.length).toBeGreaterThan(1000);
      expect(tail.text).not.toContain("\uFFFD");
    }
  });

  it("changes nothing in a short output", () => {
    const tail = new OutputTail(100);
    tail.push(Buffer.from("a\n"));
    tail.push(Buffer.from("b"));
    expect([tail.text, tail.omitted]).toStrictEqual(["a\nb", 0]);
  });
});

describe("runSteps", () => {
  const step = (name: string, script: string, more: Partial<Step> = {}): Step => ({
    name,
    program: "node",
    args: ["-e", script],
    ...more,
  });

  async function run(steps: readonly Step[], quiet = false, limit = 4): Promise<{ failed: number; said: string[] }> {
    const said: string[] = [];
    const print = (text: string): void => void said.push(text.replaceAll(/ \(\d+ms\)/g, ""));
    const log = vi.spyOn(console, "log").mockImplementation(print);
    const error = vi.spyOn(console, "error").mockImplementation(print);
    try {
      return { failed: await runSteps(steps, { quiet, env: process.env, limit }), said };
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  }

  it("runs steps side by side, and prints them in order", async () => {
    // Each waits for the file that the other writes, so one at a time neither would end.
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-steps-"));
    const meet = (mine: string, other: string): string =>
      `const fs = require("node:fs"); fs.writeFileSync("${mine}", ""); const wait = () => fs.existsSync("${other}") || setTimeout(wait, 5); wait();`;
    try {
      const steps = [step("one", meet("a", "b"), { cwd: dir }), step("two", meet("b", "a"), { cwd: dir })];
      expect(await run(steps)).toStrictEqual({ failed: 0, said: ["ok    one", "ok    two"] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("starts a step only when the one it needs has ended", async () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-steps-"));
    try {
      const steps = [
        step("build", 'setTimeout(() => require("node:fs").writeFileSync("built", ""), 100)', { cwd: dir }),
        step("test", 'require("node:fs").readFileSync("built")', { cwd: dir, after: "build" }),
      ];
      expect((await run(steps)).failed).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("doesn't start a step whose needed one failed, nor what needs that, and says why", async () => {
    const { failed, said } = await run([
      step("build", 'console.log("why"); process.exitCode = 1;'),
      step("test", 'console.log("ran")', { after: "build" }),
      step("deploy", 'console.log("ran")', { after: "test" }),
      step("lint", 'console.log("ran")', { waitsFor: "build" }),
    ]);
    expect(failed).toBe(1);
    expect(said).toStrictEqual([
      "FAIL  build\n  why",
      "skip  test: nothing checked this, since build failed",
      "skip  deploy: nothing checked this, since test didn't run",
      "ok    lint",
    ]);
  });

  it("counts failures, and shows the end of what a failed step printed", async () => {
    const { failed, said } = await run([
      step("long", 'for (let i = 0; i < 100; i += 1) console.log(i); console.error("why"); process.exitCode = 1;'),
      step("missing", "", { program: "no-such-tool" }),
    ]);
    expect(failed).toBe(2);
    expect(said[0]).toMatch(/^FAIL {2}long\n {2}\.\.\. \(21 earlier lines omitted\)\n[^]*\n {2}why$/);
    expect(said[1]).toBe("FAIL  missing\n  missing required tool: no-such-tool");
  });

  it("counts the lines it threw away while the step ran", async () => {
    const { said } = await run([
      step("endless", 'console.log(Array.from({ length: 300_000 }, (_, i) => i).join("\\n")); process.exitCode = 1;'),
    ]);
    expect(said[0]).toMatch(
      /^FAIL {2}endless\n {2}\.\.\. \(299920 earlier lines omitted\)\n {2}299920\n[^]*\n {2}299999$/,
    );
    expect(said[0]?.split("\n")).toHaveLength(82);
  });

  it("is silent about a passing step with quiet, unless the step speaks", async () => {
    const steps = [step("a", 'console.log("x")'), step("b", 'console.log("look: y")', { speaks: true })];
    expect((await run(steps, true)).said).toStrictEqual(["ok    b\n  look: y"]);
    expect((await run(steps)).said).toStrictEqual(["ok    a", "ok    b\n  look: y"]);
  });

  it("says that it skips a step whose program is optional and missing, also with quiet", async () => {
    const said = ["skip  scan: nothing checked this, since no-such-tool isn't installed"];
    expect(await run([step("scan", "", { program: "no-such-tool", optional: true })], true)).toStrictEqual({
      failed: 0,
      said,
    });
  });
});

describe("runChecks", () => {
  const quietly = async (steps: readonly Step[], options: { limit?: number; suiteLimit?: number }): Promise<string> => {
    const said: string[] = [];
    const print = (text: string): void => void said.push(text.replaceAll(/ \(\d+ms\)/g, ""));
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error")].map((spy) => spy.mockImplementation(print));
    try {
      await runChecks(steps, { quiet: false, env: process.env, ...options }, []);
      return said.join("\n");
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  };
  const node = (name: string, script: string, more: Partial<Step> = {}): Step => ({
    name,
    program: "node",
    args: ["-e", script],
    ...more,
  });

  it("skips a suite whose light step failed before the lock was taken", async () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-checks-"));
    vi.stubEnv("SUITE_LOCK_DIR", dir);
    try {
      const steps = [
        node("packages", "process.exitCode = 1;"),
        node("test", "", { suite: true, after: "packages" }),
        node("lint", "", { suite: true }),
      ];
      const said = await quietly(steps, {});
      expect(said).toContain("skip  test: nothing checked this, since packages failed\nok    lint");
      expect(said).toContain("1 of 3 checks failed");
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives the light steps their limit", async () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-checks-"));
    try {
      // Fails when another one is there.
      const alone = `const fs = require("node:fs"); fs.mkdirSync("in"); setTimeout(() => fs.rmdirSync("in"), 60);`;
      const steps = ["a", "b", "c"].map((name) => node(name, alone, { cwd: dir }));
      expect(await quietly(steps, { limit: 1 })).toBe("ok    a\nok    b\nok    c");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("runSuiteSteps", () => {
  const passing: Step = { name: "tests", program: "true", args: [] };

  function lockFile(text?: string): { readonly lockPath: string; readonly [Symbol.dispose]: () => void } {
    const folder = mkdtempSync(join(tmpdir(), "coding-kit-suites-"));
    const lockPath = join(folder, "suite.lock");
    if (text !== undefined) writeFileSync(lockPath, text);
    return { lockPath, [Symbol.dispose]: () => rmSync(folder, { recursive: true, force: true }) };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs the steps under the lock, leaves it free, and counts failures", async () => {
    using lock = lockFile();
    const said = vi.spyOn(console, "error").mockReturnValue();
    const held: Step = { name: "held", program: "test", args: ["-e", lock.lockPath] };
    const free: Step = { name: "free", program: "test", args: ["!", "-e", lock.lockPath] };
    expect(await runSuiteSteps({ lockPath: lock.lockPath }, [held, free], { quiet: true, env: process.env })).toBe(1);
    expect(said.mock.calls).toStrictEqual([[expect.stringMatching(/^FAIL {2}free /)]]);
    expect(existsSync(lock.lockPath)).toBe(false);
  });

  it("tells a verify inside a step to wait half as long", async () => {
    using lock = lockFile();
    vi.stubEnv("SUITE_LOCK_WAIT_MS", undefined);
    const nested: Step = { name: "nested", program: "sh", args: ["-c", 'test "$SUITE_LOCK_WAIT_MS" = 600'] };
    const options = { lockPath: lock.lockPath, timeoutMs: 600 };
    expect(await runSuiteSteps(options, [nested], { quiet: true, env: process.env })).toBe(0);
    vi.unstubAllEnvs();
  });

  it("fails every step in one line, with no stack trace, when the lock never comes free", async () => {
    using lock = lockFile(
      JSON.stringify({ pid: process.pid, token: "a", acquiredAt: new Date().toISOString(), name: "x" }),
    );
    const said = vi.spyOn(console, "error").mockReturnValue();
    const options = { name: "tests", lockPath: lock.lockPath, timeoutMs: 20, pollIntervalMs: 5 };
    expect(await runSuiteSteps(options, [passing, passing], { quiet: true, env: process.env })).toBe(2);
    expect(said.mock.calls).toStrictEqual([
      [expect.stringMatching(/^waiting for tests lock /)],
      [expect.stringMatching(/^FAIL {2}tests, tests\n {2}Timed out waiting for tests lock .*$/)],
    ]);
  });

  it("passes on any other error", async () => {
    using lock = lockFile();
    const lockPath = join(lock.lockPath, "no-such-folder", "suite.lock");
    await expect(runSuiteSteps({ lockPath }, [passing], { quiet: true, env: process.env })).rejects.toThrow("ENOENT");
  });
});

// A tool that outlives a cancelled run takes a core for days, and nobody knows what it belongs to.
describe.skipIf(process.platform === "win32")("a run that is cancelled", () => {
  it.each([
    ["SIGINT", 130, "sleep 60"],
    ["SIGTERM", 143, "sleep 60"],
    // The terminal was closed. It tells only its own processes, and a step's group is no longer one of them.
    ["SIGHUP", 129, "sleep 60"],
    ["SIGTERM", 143, "trap '' TERM; while :; do sleep 0.1; done"],
  ] as const)("by %s ends with %i, and stops its step and what that started: %s", async (signal, code, grandchild) => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-cancel-"));
    const pidOf = (name: string): number => Number(readFileSync(join(dir, name), "utf8"));
    const names = ["child", "grandchild"];
    const script = `trap 'sleep 0.2; touch cleaned; exit' TERM; (${grandchild}) > /dev/null 2>&1 & echo $! > grandchild; echo $$ > child; wait`;
    const source = `
      const { runSuiteSteps } = await import(${JSON.stringify(join(import.meta.dirname, "verify.ts"))});
      const steps = [
        { name: "stuck", program: "sh", args: ["-c", ${JSON.stringify(script)}] },
        { name: "next", program: "touch", args: ["next"] },
      ];
      await runSuiteSteps({ lockPath: "suite.lock" }, steps, { quiet: false, env: process.env, limit: 1 });`;
    const runner = spawn(process.execPath, ["--input-type=module", "-e", source], { cwd: dir, stdio: "pipe" });
    const said: string[] = [];
    runner.stdout.on("data", (chunk: Buffer) => said.push(chunk.toString()));
    runner.stderr.on("data", (chunk: Buffer) => said.push(chunk.toString()));
    const ended = once(runner, "close");
    try {
      await vi.waitFor(() => expect(names.map(pidOf).every((pid) => pid > 0)).toBe(true), 5000);
      runner.kill(signal);
      const how = await ended;
      // The system may take a moment to clear a dead process, and signal 0 asks whether it is there.
      for (const name of names)
        await vi.waitFor(() => expect(() => process.kill(pidOf(name), 0), name).toThrow("ESRCH"));
      expect(how).toStrictEqual([code, null]);
      // Its tool had the time to clean up.
      expect(existsSync(join(dir, "cleaned"))).toBe(true);
      expect(existsSync(join(dir, "suite.lock"))).toBe(false);
      // Nothing started after the signal, and a step that was stopped is no step that failed.
      expect(existsSync(join(dir, "next"))).toBe(false);
      expect(said.join("")).toBe("");
    } finally {
      for (const name of names) {
        try {
          process.kill(pidOf(name), "SIGKILL");
        } catch {
          // Gone, as it should be.
        }
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("listens for signals only while steps run", async () => {
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
    const listeners = (): readonly number[] => signals.map((signal) => process.listenerCount(signal));
    const before = listeners();
    const running = runSteps([{ name: "a", program: "true", args: [] }], { quiet: true, env: process.env });
    expect(listeners()).toStrictEqual(before.map((count) => count + 1));
    await running;
    expect(listeners()).toStrictEqual(before);
  });
});

// Two worktrees that lint and scan at once take every core and most of the memory, as two test suites do.
describe("the machine-wide lock", () => {
  it("is held by one name while the heavy steps run, and by nobody while the light ones do", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-locked-"));
    try {
      const bin = join(repo, "bin");
      mkdirSync(bin);
      symlinkSync(process.execPath, join(bin, "node"));
      const held = 'test -e "$TMPDIR/suite-lock-verify-suite-$(id -u).lock"';
      for (const tool of ["opengrep", "pnpm"]) writeFileSync(join(bin, tool), `#!/bin/sh\n${held}\n`, { mode: 0o755 });
      writeFileSync(join(bin, "shellcheck"), `#!/bin/sh\n! ${held}\n`, { mode: 0o755 });
      git(repo, ["init", "-b", "main"]);
      git(repo, ["commit", "--allow-empty", "-m", "init"]);
      mkdirSync(join(repo, "node_modules/coding-kit/opengrep"), { recursive: true });
      const scripts = { typecheck: "tsc", lint: "oxlint", test: "vitest run" };
      writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts }));
      writeFileSync(join(repo, "app.ts"), "");
      writeFileSync(join(repo, "run.sh"), "");

      const steps = ["shellcheck", "opengrep", "pnpm typecheck", "pnpm lint", "pnpm test"];
      const { stdout, stderr } = spawnSync(
        "node",
        [join(import.meta.dirname, "verify.ts"), "--base=main", `--part=${steps.join(",")}`],
        { cwd: repo, encoding: "utf8", env: { HOME: repo, TMPDIR: repo, PATH: `${bin}:/usr/bin:/bin` } },
      );
      expect(`${stdout}${stderr}`.replaceAll(/ \(\d+ms\)/g, "").trim()).toBe(
        steps.map((name) => `ok    ${name}`).join("\n"),
      );
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("a computer without the tools", () => {
  it.each([
    ["is told what nothing checked", [], {}, 0, /^skip {2}betterleaks: nothing checked this/m],
    ["fails with --full", ["--full"], {}, 1, /^FAIL {2}betterleaks\n {2}missing required tool/m],
    ["fails in CI", [], { CI: "true" }, 1, /^FAIL {2}betterleaks\n {2}missing required tool/m],
  ])("%s", (_, args, env, status, said) => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-bare-"));
    try {
      const bin = join(repo, "bin");
      mkdirSync(bin);
      symlinkSync(process.execPath, join(bin, "node"));
      git(repo, ["init", "-b", "main"]);
      git(repo, ["commit", "--allow-empty", "-m", "init"]);
      const verify = join(import.meta.dirname, "verify.ts");
      const result = spawnSync("node", [verify, "--base=main", ...args], {
        cwd: repo,
        encoding: "utf8",
        env: { HOME: repo, PATH: `${bin}:/usr/bin:/bin`, ...env },
      });
      expect(`${result.stdout}${result.stderr}`).toMatch(said);
      expect(result.status).toBe(status);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("a computer without the linters of shell, workflows and protobuf", () => {
  const names = ["shellcheck", "shfmt", "actionlint", "zizmor", "buf format", "buf lint"];
  it.each([
    ["skips them", [], 0, "skip"],
    ["fails with --full", ["--full"], 1, "FAIL"],
  ])("%s", (_, args, status, said) => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-linters-"));
    try {
      // Only what verify itself needs: /usr/bin has a shellcheck on some computers, such as the runners of GitHub.
      const bin = join(repo, "bin");
      mkdirSync(bin);
      symlinkSync(process.execPath, join(bin, "node"));
      for (const tool of ["git", "sh"])
        symlinkSync(execFileSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).trim(), join(bin, tool));
      git(repo, ["init", "-b", "main"]);
      git(repo, ["commit", "--allow-empty", "-m", "init"]);
      mkdirSync(join(repo, ".github/workflows"), { recursive: true });
      for (const file of ["run.sh", ".github/workflows/ci.yml", "buf.yaml", "a.proto"])
        writeFileSync(join(repo, file), "");
      const result = spawnSync(
        "node",
        [join(import.meta.dirname, "verify.ts"), "--base=main", `--part=${names.join(",")}`, ...args],
        { cwd: repo, encoding: "utf8", env: { HOME: repo, PATH: bin } },
      );
      for (const name of names) expect(`${result.stdout}${result.stderr}`).toContain(`${said}  ${name}`);
      expect(result.status).toBe(status);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

// Each starts verify, and most a linter too. Beside the rest of the suite, that takes longer than Vitest's 5 seconds.
describe("copied checks", { timeout: 30_000 }, () => {
  const repo = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "verify-steps-"));
    git(dir, ["init", "-b", "main"]);
    mkdirSync(join(dir, "scripts"));
    return dir;
  };
  const run = (cwd: string, part: string, ci?: string) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "verify.ts"), "--base=main", "--quiet", "--part=" + part], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, CI: ci },
    });

  it("lists failures in step order and returns the first code", () => {
    const dir = repo();
    try {
      writeFileSync(join(dir, "scripts/check-migrations.sh"), "exit 7");
      writeFileSync(join(dir, "scripts/check-workflows.ts"), "process.exit(3)");
      writeFileSync(join(dir, "scripts/check-docker.ts"), "process.exit(0)");
      writeFileSync(
        join(dir, "scripts/check-terraform.ts"),
        "process.exit(process.argv.includes('--engine=terraform') ? 0 : 1)",
      );
      const result = run(dir, "migrations,workflows,docker,terraform");
      expect(result.status, result.stderr).toBe(7);
      expect(result.stderr).toMatch(/2 of 4 checks failed\s+migrations \(exit 7\)\s+workflows \(exit 3\)\s*$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs checks and units for an empty CI diff only", () => {
    const dir = repo();
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { lint: "true", test: "true" } }));
      git(dir, ["add", "."]);
      git(dir, ["commit", "-m", "feat: start"]);
      expect(run(dir, "none").stderr).not.toContain("pnpm test");
      expect(run(dir, "none", "true").stderr).toContain("pnpm lint, pnpm test");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails when the drift check is gone and its manifest is still there", () => {
    const dir = repo();
    try {
      writeFileSync(join(dir, ".coding-kit.json"), "{}");
      const result = run(dir, "drift");
      expect(result.stderr).toMatch(/check-drift\.ts/);
      expect(result.stderr).toMatch(/drift \(exit 1\)/);
      expect(result.status).toBe(1);
      unlinkSync(join(dir, ".coding-kit.json"));
      expect(run(dir, "drift").stderr).not.toContain("drift (exit");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives each check the arguments that the project sets for it", () => {
    const dir = repo();
    try {
      writeFileSync(join(dir, "scripts/check-migrations.sh"), 'echo "$@" >migrations.args\n');
      for (const name of ["workflows", "docker", "terraform", "deps", "mcp", "drift"]) {
        const source = `require("node:fs").writeFileSync("${name}.args", process.argv.slice(2).join(" "))`;
        writeFileSync(join(dir, `scripts/check-${name}.ts`), source);
      }
      writeFileSync(
        join(dir, "scripts/code-shape.ts"),
        'require("node:fs").writeFileSync("shape.args", process.argv.slice(2).join(" "))',
      );
      const names = ["migrations", "workflows", "docker", "terraform", "deps", "mcp", "shape", "drift"];
      const saidWith = (env: NodeJS.ProcessEnv): readonly string[] => {
        const script = join(import.meta.dirname, "verify.ts");
        const { status, stderr } = spawnSync(process.execPath, [script, "--base=main", `--part=${names.join(",")}`], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, ...env },
        });
        expect(status, stderr).toBe(0);
        return names.map((name) => readFileSync(join(dir, `${name}.args`), "utf8").trim());
      };
      expect(saidWith({ TF_ENGINE: undefined })).toStrictEqual(["", "", "", "--engine=terraform", "", "", "", ""]);
      expect(
        saidWith({
          CHECK_MIGRATIONS_ARGS: " db/migrations  drizzle ",
          CHECK_WORKFLOWS_ARGS: ".github --source-cache=~/src",
          CHECK_DOCKER_ARGS: "--target api api/Dockerfile",
          CHECK_TERRAFORM_ARGS: "--platforms=linux_amd64",
          CHECK_DEPS_ARGS: "web/package.json pnpm-lock.yaml",
          CHECK_MCP_ARGS: ".cursor/mcp.json",
          CHECK_SHAPE_ARGS: "--allow-raise",
          CHECK_DRIFT_ARGS: "--kit=../coding-kit",
          TF_ENGINE: "tofu",
        }),
      ).toStrictEqual([
        "db/migrations drizzle",
        ".github --source-cache=~/src",
        "--target api api/Dockerfile",
        "--engine=tofu --platforms=linux_amd64",
        "web/package.json pnpm-lock.yaml",
        ".cursor/mcp.json",
        "--allow-raise",
        "--kit=../coding-kit",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The words that a project allows decide what is a mistake in files that nobody changed.
  it("reads every text again when typos.toml changes, and otherwise the changed ones", () => {
    const dir = repo();
    try {
      const bin = join(dir, "bin");
      mkdirSync(bin);
      writeFileSync(join(bin, "typos"), '#!/bin/sh\necho "$@" >typos.args\n', { mode: 0o755 });
      writeFileSync(join(dir, "old.md"), "");
      git(dir, ["add", "old.md"]);
      git(dir, ["commit", "-m", "docs"]);
      const readWith = (file: string): string => {
        writeFileSync(join(dir, file), "");
        const args = [join(import.meta.dirname, "verify.ts"), "--base=main", "--part=typos"];
        const env = { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? ""}` };
        const { status, stderr } = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8", env });
        expect(status, stderr).toBe(0);
        return readFileSync(join(dir, "typos.args"), "utf8").trim();
      };
      expect(readWith("new.md")).toBe("--format brief --force-exclude new.md");
      expect(readWith("typos.toml")).toBe("--format brief --force-exclude new.md old.md");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["is skipped on a computer without squawk", [], {}, 0, /^skip {2}migrations: .*squawk isn't installed$/m],
    ["fails with --full", ["--full"], {}, 1, /^FAIL {2}migrations\n {2}missing required tool: squawk$/m],
    ["fails in CI", [], { CI: "true" }, 1, /^FAIL {2}migrations\n {2}missing required tool: squawk$/m],
  ])("check of migrations %s", (_, args, env, status, said) => {
    const dir = repo();
    try {
      const bin = join(dir, "bin");
      mkdirSync(bin);
      symlinkSync(process.execPath, join(bin, "node"));
      copyFileSync(
        join(import.meta.dirname, "../../sql/scripts/check-migrations.sh"),
        join(dir, "scripts/check-migrations.sh"),
      );
      const script = join(import.meta.dirname, "verify.ts");
      const result = spawnSync("node", [script, "--base=main", "--part=migrations", ...args], {
        cwd: dir,
        encoding: "utf8",
        env: { HOME: dir, PATH: `${bin}:/usr/bin:/bin`, ...env },
      });
      expect(`${result.stdout}${result.stderr}`).toMatch(said);
      expect(result.status).toBe(status);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("zizmor", () => {
    const actions = join(import.meta.dirname, "../../github-actions");
    /** A repository with one of the kit's fixtures as its workflow, and with the kit's filter or without it. */
    const audited = (fixture: string, filtered: boolean, path = process.env["PATH"]) => {
      const dir = repo();
      try {
        mkdirSync(join(dir, ".github/workflows"), { recursive: true });
        copyFileSync(join(actions, "testdata/fixtures", fixture), join(dir, ".github/workflows/build.yml"));
        copyFileSync(join(actions, "zizmor.yml"), join(dir, "zizmor.yml"));
        if (filtered) {
          copyFileSync(join(actions, "scripts/check-workflows.ts"), join(dir, "scripts/check-workflows.ts"));
        }
        const script = join(import.meta.dirname, "verify.ts");
        const { status, stdout, stderr } = spawnSync(process.execPath, [script, "--base=main", "--part=zizmor"], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined, PATH: path },
        });
        return { status, said: `${stdout}${stderr}` };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it.each([true, false])("passes a workflow that the kit calls clean, with the kit's filter: %s", (filtered) => {
      const { status, said } = audited("clean/superfluous-actions.pedantic.yml", filtered);
      expect(status, said).toBe(0);
    });

    it.each([true, false])("fails an injection, with the kit's filter: %s", (filtered) => {
      const { status, said } = audited("flagged/template-injection.yml", filtered);
      expect(said).toContain("template-injection");
      // The filter says 1, and zizmor itself a number for the worst finding: https://docs.zizmor.sh/usage/#exit-codes
      expect(status).toBe(filtered ? 1 : 14);
    });

    // The severity alone would let it pass, and the kit keeps this audit up to its most cautious persona.
    it("fails with the filter what only a persona above the default shows", () => {
      const { status, said } = audited("flagged/concurrency-limits.yml", true);
      expect(said).toContain("concurrency-limits");
      expect(status).toBe(1);
    });

    it("names the tool that is missing, also behind the filter", () => {
      const { status, said } = audited("clean/superfluous-actions.pedantic.yml", true, "/usr/bin:/bin");
      expect(said).toContain("skip  zizmor: nothing checked this, since zizmor isn't installed");
      expect(status).toBe(0);
    });

    it("loads .github/zizmor.yml when root zizmor.yml is absent", () => {
      const dir = repo();
      try {
        mkdirSync(join(dir, ".github/workflows"), { recursive: true });
        copyFileSync(
          join(actions, "testdata/fixtures/clean/superfluous-actions.pedantic.yml"),
          join(dir, ".github/workflows/build.yml"),
        );
        writeFileSync(join(dir, ".github/zizmor.yml"), "rules: [\n");
        const script = join(import.meta.dirname, "verify.ts");
        const result = spawnSync(process.execPath, [script, "--base=main", "--part=zizmor"], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined },
        });
        expect(result.status, `${result.stdout}${result.stderr}`).not.toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("docker gate", () => {
    const dockerKit = join(import.meta.dirname, "../../docker");
    const verify = join(import.meta.dirname, "verify.ts");

    const runDocker = (
      setup: (dir: string) => void,
      args: readonly string[] = ["--part=hadolint,docker"],
      env: NodeJS.ProcessEnv = {},
    ) => {
      const dir = repo();
      try {
        setup(dir);
        const result = spawnSync(process.execPath, [verify, "--base=main", ...args], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined, ...env },
        });
        return { status: result.status, said: `${result.stdout}${result.stderr}` };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("runs both hadolint and check-docker.ts on a clean Dockerfile", () => {
      const { status, said } = runDocker((dir) => {
        copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile"), join(dir, "Dockerfile"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
      });
      expect(status, said).toBe(0);
      expect(said).toMatch(/ok {4}docker /);
      expect(said).toMatch(/ok {4}hadolint /);
    });

    it("catches FROM debian:latest + USER root through check-docker.ts alongside .hadolint.yaml", () => {
      const { status, said } = runDocker((dir) => {
        copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
        writeFileSync(join(dir, "Dockerfile"), "FROM debian:latest\nUSER root\n");
      });
      expect(status, said).toBe(1);
      expect(said).toContain("pinned-image");
      expect(said).toContain("final-user");
    });

    it("catches hadolint violations (ignoring inline pragmas) alongside check-docker.ts", () => {
      const { status, said } = runDocker((dir) => {
        copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
        writeFileSync(
          join(dir, "Dockerfile"),
          `# hadolint ignore=DL3004\nFROM debian:13@sha256:${"0".repeat(64)}\nRUN sudo true\nUSER 65532:65532\n`,
        );
      });
      expect(status, said).toBe(1);
      expect(said).toContain("DL3004");
    });

    it("rejects inline hadolint ignore pragmas even without .hadolint.yaml", () => {
      const { status, said } = runDocker((dir) => {
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
        writeFileSync(
          join(dir, "Dockerfile"),
          `FROM debian:13@sha256:${"0".repeat(64)}\n# hadolint ignore=DL3004\nRUN sudo true\nUSER 65532:65532\n`,
        );
      });
      expect(status, said).toBe(1);
      expect(said).toContain("DL3004");
    });

    it("passes non-root, suffixed, Containerfile, and Compose files (including spaced paths) to check-docker.ts and ignores templates", () => {
      const { status, said } = runDocker(
        (dir) => {
          copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
          copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
          copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
          mkdirSync(join(dir, "services/api"), { recursive: true });
          mkdirSync(join(dir, "my dir"), { recursive: true });
          writeFileSync(join(dir, "services/api/Dockerfile"), "FROM debian:latest\nUSER root\n");
          writeFileSync(join(dir, "Dockerfile.prod"), "FROM debian:latest\nUSER root\n");
          writeFileSync(join(dir, "Dockerfile.node-22.1"), "FROM debian:latest\nUSER root\n");
          writeFileSync(join(dir, "Containerfile"), "FROM debian:latest\nUSER root\n");
          writeFileSync(join(dir, "app.dockerfile"), "FROM debian:latest\nUSER root\n");
          writeFileSync(join(dir, "Dockerfile.j2"), "NOT A DOCKERFILE {{ jinja }}\n");
          writeFileSync(join(dir, "Dockerfile.tmpl"), "NOT A DOCKERFILE {{ tmpl }}\n");
          writeFileSync(join(dir, "Dockerfile.tpl"), "NOT A DOCKERFILE {{ tpl }}\n");
          writeFileSync(join(dir, "Dockerfile.jinja"), "NOT A DOCKERFILE {{ jinja }}\n");
          writeFileSync(join(dir, "Dockerfile.example"), "FROM debian:latest\nUSER root\n");
          writeFileSync(
            join(dir, "my dir/compose.dev.yml"),
            `services:\n  app:\n    image: nginx:1.27@sha256:${"0".repeat(64)}\n    privileged: true\n`,
          );
        },
        ["--part=hadolint,docker"],
        { CI: "1" },
      );
      expect(status, said).toBe(1);
      expect(said).toContain("services/api/Dockerfile");
      expect(said).toContain("Dockerfile.prod");
      expect(said).toContain("Dockerfile.node-22.1");
      expect(said).toContain("Containerfile");
      expect(said).toContain("app.dockerfile");
      expect(said).toContain("my dir/compose.dev.yml");
      expect(said).toContain("compose-privileged");
      expect(said).not.toContain("Dockerfile.j2");
      expect(said).not.toContain("Dockerfile.tmpl");
      expect(said).not.toContain("Dockerfile.tpl");
      expect(said).not.toContain("Dockerfile.jinja");
      expect(said).not.toContain("Dockerfile.example");
    });

    it("passes -- before file args to hadolint and ./ before -h.Dockerfile for check-docker.ts", () => {
      const { status, said } = runDocker(
        (dir) => {
          copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
          copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
          writeFileSync(join(dir, "-h.Dockerfile"), "FROM debian:latest\nUSER root\n");
        },
        ["--part=hadolint,docker"],
      );
      expect(status, said).toBe(1);
      expect(said).toContain("DL3007");
      expect(said).toContain("pinned-image");
      expect(said).not.toContain("is no flag this script takes");
    });

    it("scopes CHECK_DOCKER_ARGS --target to matching Dockerfiles while still checking the rest", () => {
      const pinned = `FROM debian:13@sha256:${"0".repeat(64)}`;
      const rootWithProd = `${pinned} AS build\nUSER root\n${pinned} AS prod\nUSER 65532:65532\n`;
      const cleanNested = `${pinned}\nUSER 65532:65532\n`;
      const badNested = `${pinned}\nUSER root\n`;
      const setup = (dir: string, rootDf: string, nestedDf: string) => {
        copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
        mkdirSync(join(dir, "api"), { recursive: true });
        writeFileSync(join(dir, "Dockerfile"), rootDf);
        writeFileSync(join(dir, "api/Dockerfile"), nestedDf);
      };

      const ok = runDocker((dir) => setup(dir, rootWithProd, cleanNested), ["--part=docker"], {
        CHECK_DOCKER_ARGS: "--target prod",
      });
      expect(ok.status, ok.said).toBe(0);

      const badOther = runDocker((dir) => setup(dir, rootWithProd, badNested), ["--part=docker"], {
        CHECK_DOCKER_ARGS: "--target prod",
      });
      expect(badOther.status, badOther.said).toBe(1);
      expect(badOther.said).toContain("api/Dockerfile");
      expect(badOther.said).toContain("final-user");

      const noMatch = runDocker((dir) => setup(dir, cleanNested, cleanNested), ["--part=docker"], {
        CHECK_DOCKER_ARGS: "--target prod",
      });
      expect(noMatch.status, noMatch.said).toBe(1);
      expect(noMatch.said).toContain("no stage named prod to deploy");
    });

    it("checks each --target only in the Dockerfiles that have its stage", () => {
      const pinned = `FROM debian:13@sha256:${"0".repeat(64)}`;
      const run = (workerUser: string) =>
        runDocker(
          (dir) => {
            copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
            copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
            for (const [name, user] of [
              ["web", "65532"],
              ["worker", workerUser],
            ] as const) {
              writeFileSync(
                join(dir, `${name}.Dockerfile`),
                `${pinned} AS ${name}\nUSER ${user}\n${pinned}\nUSER 65532\n`,
              );
            }
          },
          ["--part=docker"],
          { CHECK_DOCKER_ARGS: "--target web --target WORKER" },
        );
      const clean = run("65532");
      expect(clean.status, clean.said).toBe(0);
      const bad = run("root");
      expect(bad.status, bad.said).toBe(1);
      expect(bad.said).toContain("worker.Dockerfile:2: final-user: stage worker runs as USER root");
      expect(bad.said).not.toContain("no stage named");
    });

    it("rescans untouched Dockerfiles when only .hadolint.yaml changes", () => {
      const dir = repo();
      try {
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
        writeFileSync(join(dir, ".hadolint.yaml"), "failure-threshold: style\nignored:\n  - DL3004\n");
        writeFileSync(
          join(dir, "Dockerfile"),
          `FROM debian:13@sha256:${"0".repeat(64)}\nRUN sudo true\nUSER 65532:65532\n`,
        );
        git(dir, ["add", "."]);
        git(dir, ["commit", "-m", "init"]);
        git(dir, ["checkout", "-b", "feat/tighten-hadolint"]);
        writeFileSync(join(dir, ".hadolint.yaml"), "failure-threshold: style\n");
        git(dir, ["commit", "-am", "tighten hadolint"]);
        const result = spawnSync(process.execPath, [verify, "--base=main", "--part=hadolint"], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined },
        });
        const said = `${result.stdout}${result.stderr}`;
        expect(result.status, said).toBe(1);
        expect(said).toContain("DL3004");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("fails CI when a PR deletes scripts/check-docker.ts without touching Dockerfile", () => {
      const dir = repo();
      try {
        copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
        copyFileSync(join(dockerKit, "scripts/check-docker.ts"), join(dir, "scripts/check-docker.ts"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile"), join(dir, "Dockerfile"));
        copyFileSync(join(dockerKit, "templates/go.Dockerfile.dockerignore"), join(dir, ".dockerignore"));
        git(dir, ["add", "."]);
        git(dir, ["commit", "-m", "init"]);
        git(dir, ["checkout", "-b", "feat/drop-docker-check"]);
        git(dir, ["rm", "scripts/check-docker.ts"]);
        git(dir, ["commit", "-m", "drop check-docker"]);
        const result = spawnSync(process.execPath, [verify, "--base=main"], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: "1" },
        });
        const said = `${result.stdout}${result.stderr}`;
        expect(result.status, said).toBe(1);
        expect(said).toContain("scripts/check-docker.ts");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("fails when .hadolint.yaml disables DL3002/DL3006/DL3007 without scripts/check-docker.ts", () => {
      const { status, said } = runDocker((dir) => {
        copyFileSync(join(dockerKit, ".hadolint.yaml"), join(dir, ".hadolint.yaml"));
        writeFileSync(join(dir, "Dockerfile"), "FROM debian:latest\nUSER root\n");
      });
      expect(status, said).toBe(1);
      expect(said).toContain("scripts/check-docker.ts");
    });

    it.each([
      ["CRLF block sequence", "ignored:\r\n  - DL3006\r\n"],
      ["double-quoted key", '"ignored":\n  - DL3002\n'],
      ["single-quoted key", "'ignored':\n  - DL3007\n"],
      ["inline flow array", "ignored: [DL3006]\n"],
      ["inline flow mapping", "{failure-threshold: style, ignored: [DL3006]}\n"],
      ["multi-line JSON", '{\n  "ignored": [\n    "DL3006"\n  ]\n}\n'],
    ])("detects disabled DL3002/DL3006/DL3007 in .hadolint.yaml with %s", (_, cfg) => {
      const { status, said } = runDocker((dir) => {
        writeFileSync(join(dir, ".hadolint.yaml"), cfg);
        writeFileSync(join(dir, "Dockerfile"), "FROM debian\nUSER 65532:65532\n");
      });
      expect(status, said).toBe(1);
      expect(said).toContain("scripts/check-docker.ts");
    });

    it("ignores YAML comments inside ignored: when checking if DL3002/DL3006/DL3007 are disabled", () => {
      const cfg = "ignored:\n  # DL3006 stays on here\n  - DL3008\n";
      const { status, said } = runDocker(
        (dir) => {
          writeFileSync(join(dir, ".hadolint.yaml"), cfg);
          writeFileSync(join(dir, "Dockerfile"), `FROM debian:13@sha256:${"0".repeat(64)}\nUSER 65532:65532\n`);
        },
        ["--part=hadolint"],
      );
      expect(status, said).toBe(0);
      const planned = runDocker(
        (dir) => {
          writeFileSync(join(dir, ".hadolint.yaml"), cfg);
          writeFileSync(join(dir, "Dockerfile"), `FROM debian:13@sha256:${"0".repeat(64)}\nUSER 65532:65532\n`);
        },
        ["--part=none"],
      );
      expect(planned.said).not.toContain("docker");
    });

    it.each([
      [
        "skips locally when hadolint is missing",
        ["--part=hadolint"],
        {},
        0,
        /^skip {2}hadolint: .*hadolint isn't installed$/m,
      ],
      [
        "fails with --full when hadolint is missing",
        ["--full", "--part=hadolint"],
        {},
        1,
        /^FAIL {2}hadolint\n {2}missing required tool: hadolint$/m,
      ],
      [
        "fails in CI when hadolint is missing",
        ["--part=hadolint"],
        { CI: "1" },
        1,
        /^FAIL {2}hadolint\n {2}missing required tool: hadolint$/m,
      ],
    ])("%s", (_, args, env, status, pattern) => {
      const dir = repo();
      try {
        const bin = join(dir, "bin");
        mkdirSync(bin);
        symlinkSync(process.execPath, join(bin, "node"));
        writeFileSync(join(dir, "Dockerfile"), `FROM debian:13@sha256:${"0".repeat(64)}\nUSER 65532:65532\n`);
        const result = spawnSync("node", [verify, "--base=main", ...args], {
          cwd: dir,
          encoding: "utf8",
          env: { HOME: dir, PATH: `${bin}:/usr/bin:/bin`, ...env },
        });
        expect(`${result.stdout}${result.stderr}`).toMatch(pattern);
        expect(result.status).toBe(status);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("terraform gate", () => {
    const tfKit = join(import.meta.dirname, "../../terraform");
    const verify = join(import.meta.dirname, "verify.ts");
    const cleanTf = 'terraform {\n  required_version = ">= 1.13.0"\n}\n';

    const runTf = (
      tfContent: string,
      args: readonly string[] = ["--part=tofu fmt,tflint,terraform"],
      env: NodeJS.ProcessEnv = { TF_ENGINE: "tofu" },
    ) => {
      const dir = repo();
      try {
        copyFileSync(join(tfKit, "scripts/check-terraform.ts"), join(dir, "scripts/check-terraform.ts"));
        copyFileSync(join(tfKit, "tflint/terraform.hcl"), join(dir, ".tflint.hcl"));
        mkdirSync(join(dir, "infra"), { recursive: true });
        writeFileSync(join(dir, "infra/main.tf"), tfContent);
        git(dir, ["add", "."]);
        const result = spawnSync(process.execPath, [verify, "--base=main", ...args], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined, ...env },
        });
        return { status: result.status, said: `${result.stdout}${result.stderr}` };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("runs tofu fmt, tflint, and check-terraform.ts together on clean HCL", () => {
      const { status, said } = runTf(cleanTf);
      expect(status, said).toBe(0);
      expect(said).toMatch(/ok {4}tofu fmt /);
      expect(said).toMatch(/ok {4}tflint /);
      expect(said).toMatch(/ok {4}terraform /);
    });

    it("catches unformatted HCL with tofu fmt", () => {
      const { status, said } = runTf('terraform {\nrequired_version = ">= 1.13.0"\n}\n');
      expect(status, said).toBe(3);
      expect(said).toMatch(/FAIL {2}tofu fmt /);
    });

    it("catches TFLint findings in nested directories using the root .tflint.hcl", () => {
      const { status, said } = runTf('variable "unused" {\n  type = string\n}\n');
      expect(status, said).toBe(2);
      expect(said).toMatch(/FAIL {2}tflint /);
      expect(said).toContain("terraform_unused_declarations");
    });

    it("catches check-terraform.ts violations alongside fmt and tflint", () => {
      const { status, said } = runTf(`${cleanTf}# tflint-ignore: all\n`);
      expect(status, said).toBe(1);
      expect(said).toMatch(/FAIL {2}terraform /);
      expect(said).toContain("inline-suppression");
    });

    it("uses terraform fmt by default when TF_ENGINE is unset", () => {
      const { status, said } = runTf(cleanTf, ["--part=terraform fmt,tflint,terraform"], { TF_ENGINE: undefined });
      expect(status, said).toBe(0);
      expect(said).toMatch(/ok {4}terraform fmt /);
    });

    it("triggers terraform checks in diff mode when only a .tf.json or .tofu.json file changes", () => {
      const dir = repo();
      try {
        copyFileSync(join(tfKit, "tflint/terraform.hcl"), join(dir, ".tflint.hcl"));
        copyFileSync(join(tfKit, "scripts/check-terraform.ts"), join(dir, "scripts/check-terraform.ts"));
        git(dir, ["add", "."]);
        git(dir, ["commit", "-m", "init"]);
        git(dir, ["checkout", "-b", "feat/tf-json"]);
        mkdirSync(join(dir, "infra"), { recursive: true });
        writeFileSync(join(dir, "infra/main.tf.json"), '{"variable":{"unused":{"type":"string"}}}\n');
        git(dir, ["add", "infra/main.tf.json"]);
        git(dir, ["commit", "-m", "add tf.json"]);
        const tfJsonRes = spawnSync(process.execPath, [verify, "--base=main", "--part=tofu fmt,tflint"], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined, TF_ENGINE: "tofu" },
        });
        const tfJsonSaid = `${tfJsonRes.stdout}${tfJsonRes.stderr}`;
        expect(tfJsonRes.status, tfJsonSaid).toBe(2);
        expect(tfJsonSaid).toContain("terraform_unused_declarations");

        git(dir, ["checkout", "main"]);
        git(dir, ["checkout", "-b", "feat/tofu-json"]);
        mkdirSync(join(dir, "infra"), { recursive: true });
        writeFileSync(join(dir, "infra/main.tofu.json"), '{"terraform":{"required_version":">= 1.13.0"}}\n');
        git(dir, ["add", "infra/main.tofu.json"]);
        git(dir, ["commit", "-m", "add tofu.json"]);
        const tofuJsonRes = spawnSync(process.execPath, [verify, "--base=main", "--part=tofu fmt,tflint,terraform"], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, CI: undefined, TF_ENGINE: "tofu" },
        });
        const tofuJsonSaid = `${tofuJsonRes.stdout}${tofuJsonRes.stderr}`;
        expect(tofuJsonRes.status, tofuJsonSaid).toBe(1);
        expect(tofuJsonSaid).toMatch(/ok {4}tofu fmt /);
        expect(tofuJsonSaid).toMatch(/ok {4}tflint /);
        expect(tofuJsonSaid).toContain("tofu-files");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it.each([
      [
        "skips locally when tofu and tflint are missing",
        ["--part=tofu fmt,tflint"],
        {},
        0,
        /skip {2}tofu fmt:[\s\S]*skip {2}tflint:/,
      ],
      [
        "fails with --full when tofu and tflint are missing",
        ["--full", "--part=tofu fmt,tflint"],
        {},
        1,
        /FAIL {2}tofu fmt\n {2}missing required tool: tofu[\s\S]*FAIL {2}tflint\n {2}missing required tool: tflint/,
      ],
      [
        "fails in CI when tofu and tflint are missing",
        ["--part=tofu fmt,tflint"],
        { CI: "1" },
        1,
        /FAIL {2}tofu fmt\n {2}missing required tool: tofu[\s\S]*FAIL {2}tflint\n {2}missing required tool: tflint/,
      ],
    ])("%s", (_, args, env, status, pattern) => {
      const dir = repo();
      try {
        const bin = join(dir, "bin");
        mkdirSync(bin);
        symlinkSync(process.execPath, join(bin, "node"));
        writeFileSync(join(dir, "main.tf"), cleanTf);
        const result = spawnSync("node", [verify, "--base=main", ...args], {
          cwd: dir,
          encoding: "utf8",
          env: { HOME: dir, PATH: `${bin}:/usr/bin:/bin`, TF_ENGINE: "tofu", ...env },
        });
        expect(`${result.stdout}${result.stderr}`).toMatch(pattern);
        expect(result.status).toBe(status);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("shouldRunFull", () => {
    it("promotes to full when verify scripts, verify.yml, or tools.tsv change", () => {
      expect(shouldRunFull(["scripts/verify.ts"])).toBe(true);
      expect(shouldRunFull([".github/workflows/verify.yml"])).toBe(true);
      expect(shouldRunFull(["tools/tools.tsv"])).toBe(true);
      expect(shouldRunFull(["README.md", "src/app.ts"])).toBe(false);
    });
  });
});
