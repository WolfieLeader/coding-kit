import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { LANGUAGES } from "../cases.ts";
import {
  computeCoverageTargets,
  renderCrossKitCoverage,
  renderKitOwaspSection,
  spliceReadmeOwaspBlock,
} from "./coverage.ts";
import { type AttackManifest, evaluateAll, evaluateSample, OWASP_CATEGORIES, validateManifest } from "./evaluate.ts";
import { loadAllAttackSamples, materializeSampleCode, syntheticSecretLiteral } from "./samples.ts";

const MANIFEST_PATH = join(import.meta.dirname, "manifest.json");
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as AttackManifest;
const samples = loadAllAttackSamples();

describe("attack proof manifest and samples", () => {
  it("loads all 71 attacks from the security atlas and Python/Rust companion samples", () => {
    expect(manifest.attacks).toHaveLength(71);
    expect(samples.size).toBe(71);
    expect(validateManifest(manifest, samples)).toEqual([]);
  });

  it("covers every OWASP Top 10:2025 category across code attacks and supply chain", () => {
    const seen = new Set(manifest.attacks.map((a) => a.owasp));
    for (const cat of OWASP_CATEGORIES) {
      if (cat === "A03") {
        for (const lang of LANGUAGES) {
          expect(manifest.supplyChain[lang].checks.length).toBeGreaterThan(0);
        }
      } else {
        expect(seen.has(cat)).toBe(true);
      }
    }
  });

  it("materializes Go packages, Blood namespaces, and synthetic secret literals cleanly", () => {
    const goSql = samples.get("sql-request")?.get("Go");
    expect(goSql).toBeDefined();
    const goCode = materializeSampleCode(goSql!);
    expect(goCode).toContain("package attack_sql_request");
    expect(goCode).toContain('"github.com/jackc/pgx/v5/pgxpool"');

    const tsSecret = samples.get("secret-literal")?.get("TypeScript");
    expect(tsSecret).toBeDefined();
    const secretCode = materializeSampleCode(tsSecret!);
    expect(secretCode).toContain(syntheticSecretLiteral());
    expect(secretCode).not.toContain("8f3k…");
  });

  it("rejects manifest/sample mismatches and invalid expectations", () => {
    const broken: AttackManifest = {
      ...manifest,
      attacks: [
        ...manifest.attacks.slice(0, 1).map((a) => ({
          ...a,
          languages: {
            ...a.languages,
            TypeScript: { status: "caught" as const, rules: [] },
          },
        })),
      ],
    };
    const errors = validateManifest(broken, samples);
    expect(errors.some((e) => e.includes("lists no expected rules"))).toBe(true);
    expect(errors.some((e) => e.includes("missing from manifest.json"))).toBe(true);
  });
});

describe("attack proof evaluator (red before green)", () => {
  it("fails when a previously-caught rule stops reporting its attack sample", () => {
    const issues = evaluateSample(
      "sql-request",
      "TypeScript",
      { status: "caught", rules: ["no-raw-sql-sinks", "coding-kit.sql-injection"] },
      new Set(["no-raw-sql-sinks"]),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe("dropped-detection");
    expect(issues[0]?.message).toContain("coding-kit.sql-injection");
  });

  it("fails when a previously-missed attack starts being caught by a security rule", () => {
    const issues = evaluateSample(
      "prompt-injection",
      "TypeScript",
      { status: "missed", rules: [] },
      new Set(["no-prompt-injection"]),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe("unexpected-detection");
    expect(issues[0]?.message).toContain("update manifest.json");
  });

  it("fails when a runtime-only attack starts being caught statically", () => {
    const issues = evaluateSample(
      "no-auth",
      "Go",
      { status: "runtime-only", rules: [], template: "kits/go/templates/routes/walk_test.go" },
      new Set(["authcheck"]),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe("unexpected-detection");
  });

  it("ignores non-security style noise and documented unrelatedRules on missed samples", () => {
    const noiseIssues = evaluateSample(
      "no-auth",
      "Go",
      { status: "runtime-only", rules: [], template: "kits/go/templates/routes/walk_test.go" },
      new Set(["unused", "gofumpt", "goimports"]),
    );
    expect(noiseIssues).toEqual([]);

    const unrelatedIssues = evaluateSample(
      "graphql",
      "TypeScript",
      {
        status: "missed",
        rules: [],
        unrelatedRules: ["require-server-input-validation"],
        note: "reports JSON body validation, not GraphQL query depth",
      },
      new Set(["require-server-input-validation"]),
    );
    expect(unrelatedIssues).toEqual([]);
  });

  it("fails when a Blood sample fails compilation unexpectedly", () => {
    const issues = evaluateSample(
      "redirect",
      "Blood",
      { status: "caught", rules: ["request-url"] },
      new Set(["blood check"]),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe("compile-error");
  });

  it("passes when every expected rule reports and missed entries remain quiet", () => {
    const reports = new Map<string, Set<string>>();
    for (const attack of manifest.attacks) {
      for (const lang of LANGUAGES) {
        const exp = attack.languages[lang];
        if (exp?.status === "caught") {
          reports.set(`${lang}:${attack.id}`, new Set(exp.rules));
        }
      }
    }
    expect(evaluateAll(manifest, LANGUAGES, reports)).toEqual([]);
  });
});

describe("OWASP Top 10:2025 coverage table generator", () => {
  it("renders deterministic tables with explicit rules, runtime templates, and nothing yet", () => {
    const tsSection = renderKitOwaspSection(manifest, "TypeScript", "kits/typescript/README.md");
    expect(tsSection).toContain("A01 Broken Access Control");
    expect(tsSection).toContain("A03 Software Supply Chain Failures");
    expect(tsSection).toContain("`no-raw-sql-sinks`");
    expect(tsSection).toContain("route-walk.ts");
    expect(tsSection).toContain("nothing yet");

    const cross = renderCrossKitCoverage(manifest);
    expect(cross).toContain("# OWASP Top 10:2025 Attack Proof Coverage");
    expect(cross).toContain("Static rule cells");
    expect(cross).toContain("copyable runtime test templates");
    expect(cross).toContain("A03 Software Supply Chain Failures");
    for (const lang of LANGUAGES) expect(cross).toContain(`| ${lang} |`);
  });

  it("splices generated blocks idempotently and detects drift", () => {
    const block = renderKitOwaspSection(manifest, "Go", "kits/go/README.md");
    const first = spliceReadmeOwaspBlock("# Go kit\n\nHello.\n", block);
    const second = spliceReadmeOwaspBlock(first, block);
    expect(second).toBe(first);

    const targets = computeCoverageTargets(manifest);
    expect(targets.filter((t) => t.drifted).map((t) => t.pathRel)).toEqual([]);
  });
});
