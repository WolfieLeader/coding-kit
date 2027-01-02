import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  auditBaseline,
  auditBaselines,
  auditConflicts,
  auditDiff,
  auditMarkup,
  auditStrict,
} from "./check-diff-integrity.ts";

/** A diff of one file, as `git diff --unified=0` prints it. */
function change(file: string, ...lines: readonly string[]): string {
  return [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, "@@ -1 +1 @@", ...lines, ""].join("\n");
}
const deleted = (file: string, ...lines: readonly string[]): string =>
  change(file, ...lines).replace("\n---", "\ndeleted file mode 100644\n---");

describe("auditStrict", () => {
  const ON = '{ "strict": true }';
  const stop = (option: string): string => `tsconfig.json turns off "${option}": say why in a comment on that line`;

  it.each([
    ["on its own", '{ "strict": false }', "strict"],
    ["on the next line", '{\n  "strict":\n    false,\n  // loose for now\n}', "strict"],
    ["after a comment", '{ "strict": /* */ false }', "strict"],
    ["with an escape in its name", String.raw`{ "\u0073trict": false }`, "strict"],
    ["with one letter as the reason", '{ "strict": false // x\n}', "strict"],
    ["with a word that says nothing", '{ "strict": false /* legacy */ }', "strict"],
    ["beside the comment of another option", '{ "strict": false, "target": "esnext" // Bun reads it\n}', "strict"],
    ["before a second one elsewhere in the file", '{ "strict": false, "ts-node": { "strict": true } }', "strict"],
    ["beside a web address", '{ "strict": false, "$schema": "https://json.schemastore.org/tsconfig" }', "strict"],
  ])("stops a strict option turned off without a reason, %s", (_, after, option) => {
    expect(auditStrict("tsconfig.json", ON, after)).toStrictEqual({
      stops: [stop(option)],
      looks: [],
    });
  });

  it.each(["noImplicitThis", "strictBuiltinIteratorReturn"])("stops %s turned off, which strict turns on", (option) => {
    expect(auditStrict("tsconfig.json", ON, `{ "strict": true, "${option}": false }`).stops).toStrictEqual([
      stop(option),
    ]);
  });

  it.each([
    ["a line comment", '{ "strict": false // the generated client\n}'],
    ["a line comment after the comma", '{ "strict": false, // the generated client\n "target": "esnext" }'],
    ["a block comment", '{ "strict": false /* the generated client */ }'],
    ["a block comment after the comma", '{ "strict": false, /* the generated client */ "target": "esnext" }'],
  ])("takes the reason from %s", (_, after) => {
    expect(auditStrict("tsconfig.json", ON, after)).toStrictEqual({
      stops: [],
      looks: ['tsconfig.json turns off "strict": the generated client'],
    });
  });

  it("lists one with a reason, and one that is no longer set", () => {
    const after = '{ "strict": true, "noImplicitAny": false // the generated client\n}';
    expect(auditStrict("tsconfig.json", ON, after)).toStrictEqual({
      stops: [],
      looks: ['tsconfig.json turns off "noImplicitAny": the generated client'],
    });
    expect(auditStrict("tsconfig.json", ON, "{}").looks).toStrictEqual(["tsconfig.json no longer sets strict"]);
  });

  it.each([
    ["the same options", ON, '{\n  // tidy\n  "strict": true,\n}'],
    ["one that was off before", '{ "strict": false }', '{ "strict": false, "target": "esnext" }'],
    ["one in a comment", ON, '{ "strict": true /* "noImplicitAny": false */ }'],
  ])("says nothing about %s", (_, before, after) => {
    expect(auditStrict("tsconfig.json", before, after)).toStrictEqual({ stops: [], looks: [] });
  });
});

describe("auditConflicts", () => {
  const [ours, theirs] = ["<".repeat(7), ">".repeat(7)];

  it.each([
    ["a whole conflict", [`+${ours} HEAD`, "+a", "+=======", "+b", `+${theirs} 1a2b3c4 (fix: b)`]],
    ["half of one", [`+${theirs} feat/b`]],
  ])("stops %s", (_, lines) => {
    expect(auditConflicts(change("CHANGELOG.md", ...lines))).toStrictEqual([
      "CHANGELOG.md has a conflict marker: finish the merge, or indent it when it is an example",
    ]);
  });

  it.each([
    ["a heading's underline", ["+Changes", "+======="]],
    ["a marker that the branch takes away", [`-${ours} HEAD`]],
    ["an example that is indented", [`+    ${ours} HEAD`]],
    ["a longer line", [`+${ours}<`, `+${theirs}>> quoted`]],
  ])("says nothing about %s", (_, lines) => {
    expect(auditConflicts(change("README.md", ...lines))).toStrictEqual([]);
  });
});

describe("auditMarkup", () => {
  // html-validate reads each of these: the brackets are optional, and a reason follows `--` or `:`.
  it.each([
    ["with no rule's name", "<!-- html-validate-disable -->"],
    ["with no rule's name, but a reason", "<!-- [html-validate-disable-next -- the vendor's own markup] -->"],
    ["with no reason", "<p><!-- [html-validate-disable-block no-inline-style] --></p>"],
    ["with a reason that says nothing", "<!--[html-validate-disable-next void-style: todo]-->"],
  ])("stops an html-validate comment %s", (_, comment) => {
    const markup = comment.slice(comment.indexOf("<!--"), comment.indexOf("-->") + 3);
    expect(auditMarkup(change("web/index.html", `+${comment}`))).toStrictEqual([
      `web/index.html turns html-validate off in "${markup}": name the rule, and say why after \` -- \``,
    ]);
    expect(auditMarkup(change("web/index.html", `-${comment}`))).toStrictEqual([]);
    expect(auditMarkup(change("docs/html.md", `+${comment}`))).toStrictEqual([]);
  });

  it.each([
    "<!-- [html-validate-disable-next void-style -- the vendor's own markup] -->",
    "<!-- html-validate-disable void-style, no-inline-style: the vendor's own markup -->",
    "<!-- [html-validate-enable void-style] -->",
    "<!-- html-validate reads this -->",
  ])("says nothing about %s", (comment) => {
    expect(auditMarkup(change("web/index.html", `+${comment}`))).toStrictEqual([]);
  });
});

describe("auditDiff", () => {
  it.each(["orders.e2e.ts", "orders.e2e.tsx"])("recognizes %s", (file) => {
    expect(auditDiff(deleted(file)).join()).toContain("test files deleted");
  });

  it("extends the defaults for custom test and config paths", () => {
    const diff = deleted("cases/order.ts") + change("policy.yml") + change("a.test.ts", "+it.skip('order')");
    const looks = auditDiff(diff, { test: /^cases\//, config: /^policy\.yml$/ });
    expect(looks.join()).toMatch(/cases\/order.*a\.test.*policy\.yml/);
    expect(auditDiff(diff)).toHaveLength(1);
  });

  it.each([
    ["with git's own settings", {}],
    ["with other names for the two sides", { "diff.mnemonicPrefix": "true" }],
    ["with no names for them", { "diff.noprefix": "true" }],
    ["in color", { "color.ui": "always" }],
  ])("reads a file that .gitattributes keeps out of a diff, %s", (_, settings) => {
    const dir = mkdtempSync(join(tmpdir(), "integrity-"));
    const run = (command: string, ...args: readonly string[]): ReturnType<typeof spawnSync> =>
      spawnSync(command, args, {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, GITHUB_STEP_SUMMARY: undefined },
      });
    try {
      run("git", "init", "-q", "-b", "main");
      run("git", "config", "user.name", "Test");
      run("git", "config", "user.email", "test@example.com");
      for (const [name, value] of Object.entries(settings)) run("git", "config", name, value);
      writeFileSync(join(dir, "tsconfig.json"), '{ "strict": true }\n');
      mkdirSync(join(dir, "typescript-config"));
      writeFileSync(join(dir, "typescript-config", "base.json"), '{ "strict": true }\n');
      run("git", "add", ".");
      run("git", "commit", "-q", "-n", "-m", "a");
      writeFileSync(join(dir, ".gitattributes"), "tsconfig.json -diff\n");
      writeFileSync(join(dir, "tsconfig.json"), '{ "strict": false }\n');
      writeFileSync(join(dir, "typescript-config", "base.json"), '{ "strict": false }\n');
      run("git", "add", ".");
      const { status, stdout, stderr } = run("node", join(import.meta.dirname, "check-diff-integrity.ts"), "main");
      expect(stderr).toContain('error: tsconfig.json turns off "strict"');
      expect(stderr).toContain('error: typescript-config/base.json turns off "strict"');
      expect(stdout).toContain("files that decide what passes: .gitattributes");
      expect(status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails when it can't read what git prints", () => {
    const dir = mkdtempSync(join(tmpdir(), "integrity-"));
    try {
      writeFileSync(join(dir, "git"), "#!/bin/sh\necho changed\n", { mode: 0o755 });
      const env = { ...process.env, PATH: `${dir}:${process.env["PATH"] ?? ""}` };
      const script = join(import.meta.dirname, "check-diff-integrity.ts");
      const { status, stderr } = spawnSync(process.execPath, [script], {
        cwd: dir,
        encoding: "utf8",
        env,
      });
      expect(stderr).toContain("can't read what git diff printed");
      expect(status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads no skip in a query's options", () => {
    expect(auditDiff(change("a.test.ts", "+list({ skip: 10, skipped: true });", "+ctx.skipped();"))).toStrictEqual([]);
  });

  it("lists deleted tests, and none that only moved", () => {
    expect(auditDiff(deleted("src/pay.test.ts", "-pay();"))).toStrictEqual(["test files deleted: src/pay.test.ts"]);
    const moved =
      "diff --git a/src/pay.test.ts b/src/billing/pay.test.ts\nsimilarity index 100%\nrename from src/pay.test.ts\n";
    expect(auditDiff(moved)).toStrictEqual([]);
    expect(auditDiff(deleted("src/pay.ts", "-pay();"))).toStrictEqual([]);
  });

  it("lists a file that decides what passes, or a test, that lost its name", () => {
    const renamed = (from: string, to: string): string =>
      `diff --git a/${from} b/${to}\nsimilarity index 100%\nrename from ${from}\nrename to ${to}\n`;
    for (const from of [".claude/settings.json", ".githooks/pre-push", ".golangci.yml"]) {
      expect(auditDiff(renamed(from, "old/file"))).toStrictEqual([
        `files that decide what passes: ${from} (now old/file)`,
      ]);
    }
    expect(auditDiff(renamed("src/pay.test.ts", "src/pay.old.ts"))).toStrictEqual([
      "test files deleted: src/pay.test.ts",
    ]);
    expect(auditDiff(renamed("src/pay.ts", "src/billing/pay.ts"))).toStrictEqual([]);
  });

  it("reads the name of a file in a folder with a space", () => {
    for (const dir of ["my app", "plan b", "a b/b b"]) {
      expect(auditDiff(deleted(`${dir}/pay.test.ts`))).toStrictEqual([`test files deleted: ${dir}/pay.test.ts`]);
    }
  });

  it("reads what skips a JavaScript test as plain code in Rust", () => {
    expect(auditDiff(change("src/model.rs", "+let line = model.fit(&points);"))).toStrictEqual([]);
  });

  it("counts assertions over the whole branch, so a moved one isn't lost", () => {
    const removed = change("a.test.ts", "-expect(total).toBe(3);", "-expect(tax).toBe(1);");
    expect(auditDiff(removed)).toStrictEqual(["assertions down by 2: a.test.ts (-2)"]);
    expect(auditDiff(removed + change("b.test.ts", "+expect(total).toBe(3);", "+expect(tax).toBe(1);"))).toStrictEqual(
      [],
    );
    expect(auditDiff(change("pay_test.go", '-	t.Fatalf("got %d", got)', "+	// t.Fatal(got)"))).toStrictEqual([
      "assertions down by 1: pay_test.go (-1)",
    ]);
  });

  it("reads an exact assertion turned into a loose one as one fewer", () => {
    expect(auditDiff(change("a.test.ts", "-expect(total).toBe(3);", "+expect(total).toBeTruthy();"))).toStrictEqual([
      "assertions down by 1: a.test.ts (-1)",
    ]);
  });

  it.each([
    ["a.test.ts", 'it.skip("pays", pay);'],
    ["a.test.ts", 'test.concurrent.only("pays", pay);'],
    ["a.spec.tsx", 'xit("pays", pay);'],
    ["a.test.ts", 'it("pays", { skip: true }, pay);'],
    ["a.test.ts", 'it("pays", { timeout: 5, todo: true }, pay);'],
    ["a.test.ts", 'ctx.skip("needs Docker");'],
    ["pay_test.go", 't.Skip("needs Docker")'],
    ["pay_test.go", "//go:build ignore"],
    ["tests/orders.rs", "#[ignore]"],
    ["tests/orders.rs", '#[ignore = "slow"]'],
    ["tests/common/mod.rs", "#[ignore]"],
    // A unit test sits in the file that it tests.
    ["src/orders.rs", "#[ignore]"],
    ["crates/api/src/main.rs", '#[test] #[ignore = "slow"]'],
  ])("lists a test that may not run: %s %s", (file, line) => {
    expect(auditDiff(change(file, `+${line}`))).toStrictEqual([`tests that may not run: ${file}: ${line}`]);
    expect(auditDiff(change(file, `+// ${line}`))).toStrictEqual([]);
  });

  it.each([
    ["tests/test_pay.py", "@pytest.mark.skip"],
    ["tests/test_pay.py", '@pytest.mark.skipif(sys.platform == "win32", reason="no fork")'],
    ["pay_test.py", '@pytest.mark.xfail(reason="flaky")'],
    ["pay_test.py", 'pytest.skip("needs Docker")'],
    ["tests/test_pay.py", 'docker = pytest.importorskip("docker")'],
    ["tests/test_pay.py", '@unittest.skip("later")'],
  ])("lists a Python test that may not run: %s %s", (file, line) => {
    expect(auditDiff(change(file, `+${line}`))).toStrictEqual([`tests that may not run: ${file}: ${line}`]);
    expect(auditDiff(change(file, `+# ${line}`))).toStrictEqual([]);
  });

  it("reads a Python test as a test", () => {
    expect(auditDiff(deleted("tests/test_pay.py", "-pay()"))).toStrictEqual(["test files deleted: tests/test_pay.py"]);
    const checks = ["assert total == 3", "with pytest.raises(ValueError):", "send.assert_called_once_with(3)"];
    const removed = checks.map((line) => `-${line}`);
    expect(auditDiff(change("pay_test.py", ...removed, "+# assert total == 3"))).toStrictEqual([
      "assertions down by 3: pay_test.py (-3)",
    ]);
    expect(auditDiff(change("pay_test.py", ...removed, ...checks.map((line) => `+    ${line}`)))).toStrictEqual([]);
    // A name or a text with the word in it checks nothing.
    expect(auditDiff(change("pay_test.py", '-print("assert it")', "-assertions = 3"))).toStrictEqual([]);
  });

  it.each([
    ".github/workflows/ci.yml",
    ".githooks/pre-push",
    "scripts/verify.ts",
    "apps/web/oxlint.config.ts",
    "tsconfig.json",
    ".claude/settings.json",
    ".golangci.yml",
    "scripts/check-migrations.sh",
    "scripts/suite-lock.ts",
    ".tflint.hcl",
    ".hadolint.yaml",
    "kube-linter.yaml",
    "sqlc.yaml",
    ".mcp.json",
    ".coding-kit.json",
    ".claude/hooks/guard.sh",
    "AGENTS.md",
    "apps/web/CLAUDE.md",
    "REVIEW.md",
    // The rules of Ruff and ty, pytest's settings and uv's wait for a new release.
    "pyproject.toml",
    "services/orders/ruff.toml",
    ".ruff.toml",
    "ty.toml",
    "uv.toml",
    "pytest.ini",
    "pytest.toml",
    "tests/test_architecture.py",
    "tests/conftest.py",
    "deploy/kubernetes_test.go",
    "deploy/chart/helm_drain_test.go",
    "architecture_test.go",
    "Makefile",
    "blood-lint.json",
    "buf.yaml",
    "zizmor.yml",
    ".github/actionlint.yaml",
    "scripts/code-shape.ts",
    "scripts/install-blood.sh",
    "scripts/install-rust.sh",
    "Cargo.toml",
    "clippy.toml",
    "deny.toml",
    "rustfmt.toml",
    "rust-toolchain.toml",
    ".cargo/config.toml",
    // The version and the SHA-256 of each tool that checks.
    "tools/tools.tsv",
    "kits/repo/tools/tools.tsv",
    // What drives the app, and the list of flows it must reach.
    "scripts/verify-cli.ts",
    "scripts/feature-map.ts",
    "scripts/verify-tla.ts",
    "scripts/ratchet-diff.ts",
    "scripts/signoff.ts",
    // How long a file may be, and which install scripts and new releases may run.
    "scripts/file-size-exceptions.txt",
    "pnpm-workspace.yaml",
    // Where the kit keeps them: a link such as `.githooks` makes these run as they are.
    "kits/repo/githooks/pre-push",
    "kits/repo/verify/verify.ts",
    "kits/repo/verify/check-diff-integrity.ts",
    "kits/repo/claude/settings.json",
    // `verify` and `test` are scripts, and `"verify": "true"` passes everything.
    "package.json",
    "packages/api/package.json",
    "turbo.json",
    ".npmrc",
    ".semgrepignore",
    "typos.toml",
    ".typos.toml",
    "lychee.toml",
    ".github/rulesets/main.json",
    // `.betterleaks.toml` can be a link to it.
    "kits/repo/betterleaks.toml",
    ".htmlvalidate.mjs",
    ".htmlvalidate.config.ts",
    ".htmlvalidate.json",
    ".stylelintrc",
    ".stylelintrc.json",
    ".stylelintrc.yaml",
    ".stylelintrc.cjs",
    "stylelint.config.mjs",
  ])("lists a file that decides what passes: %s", (file) => {
    expect(auditDiff(change(file, "+x"))).toStrictEqual([`files that decide what passes: ${file}`]);
  });

  it("says nothing about ordinary work", () => {
    const work =
      [
        "src/verify.ts",
        "src/verify/feature-map.ts",
        "src/githooks/parse.ts",
        "scripts/seed.sh",
        "scripts/verify-email.ts",
        "docs/hooks/use-pay.md",
        "deploy/pay_test.go",
        "deploy/web.yaml",
        "deploy/buf-values.yaml",
        "docs/Makefile.md",
        "scripts/install-fonts.sh",
        "src/architecture.go",
        "src/test_data/pay.py",
        "src/latest_prices.py",
        "docs/ruff.toml.md",
        "src/code-shape.ts",
        "data/tools.tsv",
        "docs/file-size-exceptions.txt",
        "docs/pnpm-workspace.yaml.md",
        "src/verify-tla.ts",
        "src/package.json.ts",
        "docs/rulesets/main.json",
        "src/htmlvalidate.ts",
        "docs/stylelintrc.md",
      ]
        .map((file) => change(file, "+pay();"))
        .join("") + change("a.test.ts", "-expect(a).toBe(1);", "+expect(a).toBe(2);");
    expect(auditDiff(work)).toStrictEqual([]);
  });
});

describe("a mock's switch that nothing sets", () => {
  const MOCK = "test/mock-agent.ts";
  type Files = Readonly<Record<string, string>>;

  /** What the guard says about the switches of a repository with `before`, after a branch writes `after`. */
  function switches(before: Files, after: Files): readonly string[] {
    const dir = mkdtempSync(join(tmpdir(), "integrity-"));
    const env = { ...process.env, GITHUB_STEP_SUMMARY: undefined };
    const run = (command: string, ...args: readonly string[]): string => {
      const { status, stdout, stderr } = spawnSync(command, args, {
        cwd: dir,
        encoding: "utf8",
        env,
      });
      expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
      return stdout;
    };
    const write = (files: Files): void => {
      for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
      run("git", "add", ".");
    };
    try {
      mkdirSync(join(dir, "test"));
      mkdirSync(join(dir, "src"));
      run("git", "init", "-q", "-b", "main");
      run("git", "config", "user.name", "Test");
      run("git", "config", "user.email", "test@example.com");
      write(before);
      run("git", "commit", "-q", "-n", "--allow-empty", "-m", "a");
      write(after);
      const said = run(process.execPath, join(import.meta.dirname, "check-diff-integrity.ts"), "main");
      return said.split("\n").filter((line) => line.includes("switches"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const read = (name: string): string => `if (process.env.${name} === "1") fail();\n`;
  const sets = (name: string): string => `spawn("agent", { env: { ${name}: "1" } });\n`;
  const look = (name: string): string => `look: switches of a mock that nothing sets: ${MOCK}: ${name}`;

  it("lists one whose last test the branch deletes", () => {
    const before = {
      [MOCK]: read("MOCK_FAIL_LOGIN"),
      "test/login.test.ts": sets("MOCK_FAIL_LOGIN"),
    };
    expect(switches(before, { "test/login.test.ts": "// gone\n" })).toStrictEqual([look("MOCK_FAIL_LOGIN")]);
  });

  it.each([
    ["with a dot", read("MOCK_FAIL_LOGIN")],
    ["with brackets", `if (process.env["MOCK_FAIL_LOGIN"]) fail();\n`],
    ["twice", read("MOCK_FAIL_LOGIN").repeat(2)],
    ["with a default", `const fail = process.env["MOCK_FAIL_LOGIN"] ?? process.env.MOCK_FAIL_LOGIN || "0";\n`],
  ])("lists a new one, read %s", (_, text) => {
    expect(switches({}, { [MOCK]: text })).toStrictEqual([look("MOCK_FAIL_LOGIN")]);
  });

  it.each([
    ["a test sets", { [MOCK]: read("MOCK_FAIL"), "test/a.test.ts": sets("MOCK_FAIL") }],
    ["the README tells people to set", { [MOCK]: read("MOCK_FAIL"), "README.md": "Set `MOCK_FAIL=1`.\n" }],
    ["the mock itself sets", { [MOCK]: `process.env.MOCK_FAIL = "1";\n${read("MOCK_FAIL")}` }],
    ["the product reads too", { [MOCK]: read("API_REGION"), "src/a.ts": read("API_REGION") }],
    ["the system or a tool sets", { [MOCK]: `${read("HOME")}${read("NODE_ENV")}${read("GITHUB_ACTIONS")}` }],
    ["someone sets by hand", { [MOCK]: `${read("MOCK_RECORD")}${read("PERF_RUNS")}${read("BENCH_MOCK")}` }],
    ["is no switch of a mock", { "src/a.ts": read("API_REGION") }],
  ])("says nothing about one that %s", (_, after) => {
    expect(switches({}, after)).toStrictEqual([]);
  });

  // `noPropertyAccessFromIndexSignature` asks for the brackets.
  it.each(["=", "??=", "||=", "&&="])("says nothing about one that the mock itself sets with %s", (sign) => {
    for (const target of ["process.env.MOCK_FAIL", 'process.env["MOCK_FAIL"]']) {
      expect(switches({}, { [MOCK]: `${target} ${sign} "1";\n${read("MOCK_FAIL")}` })).toStrictEqual([]);
    }
  });

  it("says nothing about an old one that the branch leaves alone", () => {
    expect(switches({ [MOCK]: read("MOCK_FAIL") }, { "src/a.ts": "pay();\n" })).toStrictEqual([]);
  });
});

describe("auditBaseline", () => {
  const baseline = (files: Readonly<Record<string, Readonly<Record<string, number>>>>): string =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(files).map(([file, rules]) => [
          file,
          Object.fromEntries(Object.entries(rules).map(([rule, count]) => [rule, { count }])),
        ]),
      ),
    );
  const before = baseline({ "a.ts": { eqeqeq: 2 }, "b.ts": { eqeqeq: 1 } });
  const audit = (after: string, was: string | undefined = before): readonly string[] =>
    auditBaseline("oxlint-suppressions.json", was, after);

  it("accepts one that shrinks, or whose files move", () => {
    expect(audit(baseline({ "a.ts": { eqeqeq: 1 } }))).toStrictEqual([]);
    expect(audit(baseline({ "new/a.ts": { eqeqeq: 3 } }))).toStrictEqual([]);
  });

  it("stops one that grows", () => {
    expect(audit(baseline({ "a.ts": { eqeqeq: 4 } }))[0]).toContain("grew for eqeqeq, from 3 to 4");
    expect(audit(baseline({ "a.ts": { "no-debugger": 1 } }))[0]).toContain("grew for no-debugger, from 0 to 1");
  });

  it("accepts a first one, without the locked rules", () => {
    expect(auditBaseline("x.json", undefined, before)).toStrictEqual([]);
    expect(
      auditBaseline("x.json", undefined, baseline({ "a.ts": { "coding-kit/no-tls-verify-off": 1 } })),
    ).toStrictEqual(["x.json silences coding-kit/no-tls-verify-off, which is locked: fix the code"]);
  });

  describe("of a whole repository", () => {
    const root = "oxlint-suppressions.json";
    const nested = "packages/api/oxlint-suppressions.json";
    const all = (was: Readonly<Record<string, string>>, is: Readonly<Record<string, string>>): readonly string[] =>
      auditBaselines(new Map(Object.entries(was)), new Map(Object.entries(is)));
    const one = baseline({ "a.ts": { eqeqeq: 1 } });
    const two = baseline({ "a.ts": { eqeqeq: 2 } });

    it("stops a new file beside one that is there, which would take what that one refuses", () => {
      expect(all({ [root]: before }, { [root]: before, [nested]: one })).toStrictEqual([
        `${nested} grew for eqeqeq, from 0 to 1: fix the code, and run oxlint --prune-suppressions`,
      ]);
    });

    it("accepts the first ones, and one that is split up or moved", () => {
      expect(all({}, { [root]: before, [nested]: one })).toStrictEqual([]);
      expect(all({ [root]: before }, { [nested]: before })).toStrictEqual([]);
      expect(all({ [root]: before }, { [root]: one, [nested]: two })).toStrictEqual([]);
    });

    it("counts what several new ones take together", () => {
      const other = "packages/web/oxlint-suppressions.json";
      expect(all({ [root]: before }, { [nested]: two, [other]: two })).toStrictEqual([
        `${nested}, ${other} grew for eqeqeq, from 3 to 4: fix the code, and run oxlint --prune-suppressions`,
      ]);
    });
  });
});

describe("a clone without the base", () => {
  const LOCKED = JSON.stringify({ "a.ts": { "coding-kit/no-tls-verify-off": { count: 1 } } });
  const conflict = `${"<".repeat(7)} HEAD\n`;

  function audit(
    files: Readonly<Record<string, string>>,
    args: readonly string[],
    { ci, commits = 2 }: { readonly ci?: string; readonly commits?: number } = {},
  ): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
    const dir = mkdtempSync(join(tmpdir(), "integrity-"));
    const env = { ...process.env, CI: ci, GITHUB_STEP_SUMMARY: undefined, VERIFY_BASE: undefined };
    const run = (command: string, ...given: readonly string[]) =>
      spawnSync(command, given, { cwd: dir, encoding: "utf8", env });
    try {
      run("git", "init", "-q", "-b", "master");
      run("git", "config", "user.name", "Test");
      run("git", "config", "user.email", "test@example.com");
      for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
      run("git", "add", ".");
      for (let i = 0; i < commits; i += 1) run("git", "commit", "-q", "-n", "--allow-empty", "-m", "a");
      return run(process.execPath, join(import.meta.dirname, "check-diff-integrity.ts"), ...args);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("still finds a locked rule and a conflict in a full run, and says what it didn't compare", () => {
    expect(audit({ "a.md": "ok\n" }, ["--full"])).toMatchObject({
      status: 0,
      stdout: "look: no commit in common with origin/main, so nothing was compared with it\n",
      stderr: "",
    });
    const { status, stderr } = audit({ "a.md": conflict, "oxlint-suppressions.json": LOCKED }, ["--full"]);
    expect(stderr).toContain("a.md has a conflict marker");
    expect(stderr).toContain("coding-kit/no-tls-verify-off, which is locked");
    expect(status).toBe(1);
  });

  // CI decides what merges: a checkout that is too shallow must not turn the comparison off.
  it.each([
    ["in CI", ["--full"], { ci: "true" }, 2],
    ["without --full, as with a mistyped base", ["origin/mian"], {}, 2],
    ["except on the first commit of a repository, which has none before it", ["--full"], { ci: "true", commits: 1 }, 0],
  ])("fails %s", (_, args, options, status) => {
    expect(audit({ "a.md": "ok\n" }, args, options).status).toBe(status);
  });
});
