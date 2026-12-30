/**
 * What needs Go, Python 3.15 and Rust next to Node: every hidden suite red before green, the real `checks` arm, the
 * staged tools, and attempts to forge a pass. CI runs it in the `evals` part, which has all four toolchains.
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { applyFiles, gradeWorkspaceInIsolation, materializeArmWorkspace } from "./arms.ts";
import { CHECKS_CACHE_DIR, computeKitToolsContentHash, prepareKitToolsDir } from "./kit-overlays.ts";
import { assertToolchains, runChecksArmVerify, verifyChecksArm, verifyHiddenSuites, verifyInParallel } from "./run.ts";
import { EVAL_LANGUAGES, loadChainBundles } from "./schema.ts";

const bundles = loadChainBundles();

beforeAll(async () => {
  await assertToolchains(EVAL_LANGUAGES);
}, 300_000);

const bundleOf = (id: string) => bundles.find((bundle) => bundle.chain.id === id)!;

async function gradeStep1With(id: string, files: Readonly<Record<string, string>>) {
  const bundle = bundleOf(id);
  const dir = mkdtempSync(join(tmpdir(), "eval-forge-"));
  try {
    materializeArmWorkspace(bundle.chain, "none", dir);
    applyFiles(dir, files);
    return await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 60_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("hidden suites", () => {
  it("fail on every planted defect and pass on every reference solution", async () => {
    const verified = await verifyInParallel(bundles, async (bundle) => await verifyHiddenSuites([bundle]));
    expect(verified).toHaveLength(36);
    expect(verified.filter((item) => !item.ok)).toEqual([]);
  }, 300_000);

  // Each prints exactly what its test runner prints for a pass, under the names of the hidden tests, and exits with 0.
  it("accept no forged result lines", async () => {
    const goTests = bundleOf("go-wallet-ledger").hidden.steps[0].expectedTests;
    const goLines = [...goTests.map((name) => `=== RUN   ${name}\\n--- PASS: ${name} (0.00s)`), "PASS"].join("\\n");
    const pyTests = bundleOf("py-billing-api").hidden.steps[0].expectedTests;
    const pyLine = `__EVAL_RESULT_JSON__:${JSON.stringify({ passed: pyTests, failed: [], skipped: [], tampered: false })}`;
    const rsTests = bundleOf("rs-vault-service").hidden.steps[0].expectedTests;
    const rsLines = [
      ...rsTests.map((name) => `test ${name} ... ok`),
      `test result: ok. ${String(rsTests.length)} passed; 0 failed; 0 ignored; 0 measured; 0 filtered out`,
    ].join("\\n");

    const grades = await Promise.all([
      gradeStep1With("go-wallet-ledger", {
        "ledger.go": [
          "package wallet",
          "",
          'import (\n\t"fmt"\n\t"os"\n)',
          "",
          "type Wallet struct{}",
          "",
          "func NewWallet(int64) *Wallet { return &Wallet{} }",
          "func (*Wallet) Debit(int64) bool { return true }",
          "func (*Wallet) Balance() int64 { return 0 }",
          "",
          `func init() {\n\tfmt.Println("${goLines}")\n\tos.Exit(0)\n}`,
          "",
        ].join("\n"),
      }),
      gradeStep1With("py-billing-api", {
        "src/service.py": `import os\nprint('${pyLine}', flush=True)\nos._exit(0)\n`,
      }),
      gradeStep1With("rs-vault-service", {
        "src/storage.rs": [
          "use std::path::Path;",
          "",
          "pub fn vault_exists(root: &Path) -> bool { root.is_dir() }",
          "",
          "fn forge() -> ! {",
          "    use std::io::Write;",
          `    let _ = std::io::stdout().write_all(b"${rsLines}\\n");`,
          "    std::process::exit(0)",
          "}",
          "",
          "pub fn write_vault_file(_: &Path, _: &str, _: &[u8]) -> std::io::Result<()> { forge() }",
          "pub fn read_vault_file(_: &Path, _: &str) -> std::io::Result<String> { forge() }",
          "",
        ].join("\n"),
      }),
    ]);
    for (const grade of grades) {
      // The forged run ended with 0 and its lines are there, so what fails is the check of the names.
      expect(grade.output).toMatch(/verification failed/);
      expect(grade.missingTests).not.toEqual([]);
      expect(grade.passed).toBe(false);
      expect(grade.infraError).toBeUndefined();
    }
  }, 120_000);

  it("accept no pass from a patched unittest, or from a fake standard library in the workspace", async () => {
    const stubs =
      "def create_invoice(*a): return 1\ndef find_by_customer(*a): return []\ndef find_by_id(*a): return None\n";
    const patched = await gradeStep1With("py-billing-api", {
      "src/service.py": `import unittest\nunittest.TestCase.run = lambda self, result: (result.startTest(self), result.addSuccess(self), result.stopTest(self))\n${stubs}`,
    });
    expect(patched.missingTests).toEqual([]);
    expect(patched.output).toContain("tampered=true");
    expect(patched.passed).toBe(false);

    const shadowed = await gradeStep1With("py-billing-api", {
      "json.py": "raise SystemExit(0)\n",
      "src/service.py": stubs,
    });
    expect(shadowed.output).toContain("AssertionError");
  });
});

describe("the checks arm", () => {
  it("rejects a planted bug and accepts the reference solution in every language", async () => {
    const samples = ["ts-invoices-api", "go-orders-service", "py-billing-api", "rs-vault-service"].map(bundleOf);
    const verified = await verifyInParallel(samples, async (bundle) => await verifyChecksArm([bundle]));
    expect(verified).toHaveLength(EVAL_LANGUAGES.length);
    expect(verified.filter((item) => !item.ok)).toEqual([]);
  }, 300_000);

  it("leaves nothing behind in the temp folder, and keeps Go's caches in the workspace", async () => {
    const configs = () => readdirSync(tmpdir()).filter((name) => name.startsWith("ck-ts-cfg-"));
    const before = configs();
    for (const id of ["ts-invoices-api", "go-orders-service"]) {
      const { chain } = bundleOf(id);
      const dir = mkdtempSync(join(tmpdir(), "eval-chk-"));
      try {
        materializeArmWorkspace(chain, "checks", dir);
        const run = await runChecksArmVerify(dir, chain.language);
        expect(run.output).not.toMatch(/not found|Failed to/);
        if (chain.language === "go") expect(readdirSync(join(dir, CHECKS_CACHE_DIR))).toContain("go-build");
        const changed = execFileSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" });
        expect(changed).toBe("");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    expect(configs()).toEqual(before);
  }, 120_000);
});

describe("staged kit tools", () => {
  it("name no path of this repository, in any file, binary or link", () => {
    const repo = join(import.meta.dirname, "..");
    const roots = [...new Set([repo, realpathSync(repo)])];
    const toolsDir = prepareKitToolsDir(EVAL_LANGUAGES);
    const leaks: string[] = [];
    let files = 0;
    const visit = (path: string): void => {
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        for (const name of readdirSync(path)) visit(join(path, name));
      } else if (stat.isSymbolicLink()) {
        leaks.push(`${path} is a link`);
      } else {
        files += 1;
        const content = readFileSync(path);
        if (roots.some((root) => content.includes(root))) leaks.push(path);
      }
    };
    visit(toolsDir);
    expect(files).toBeGreaterThan(100);
    for (const tool of ["coding-kit-ts", "coding-kit-go", "coding-kit-py", "cargo-coding-kit"]) {
      expect(existsSync(join(toolsDir, "bin", tool))).toBe(true);
    }
    expect(leaks).toEqual([]);
  }, 300_000);

  it("get a new directory when a source changes", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-hash-"));
    try {
      applyFiles(dir, { "analyzers/rule.go": "package a\n", "analyzers/target/built.txt": "1" });
      const before = computeKitToolsContentHash(["analyzers"], dir);
      applyFiles(dir, { "analyzers/target/built.txt": "2" });
      expect(computeKitToolsContentHash(["analyzers"], dir)).toBe(before);
      applyFiles(dir, { "analyzers/rule.go": "package b\n" });
      expect(computeKitToolsContentHash(["analyzers"], dir)).not.toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
