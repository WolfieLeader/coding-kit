import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Copy-and-adapt architecture boundary test for TypeScript repositories.
 *
 * Enforces deep-module boundaries via plain `vitest run` with zero extra deps:
 * 1. `src/domain/**` never imports `src/infra/**` or `src/routes/**`.
 * 2. Feature slices (`src/features/<A>/**`) never import another slice's `/internal/` files.
 * 3. No file imports from vague junk-drawer folders (`/utils/`, `/helpers/`, `/common/`, `/misc/`).
 *
 * Supports relative imports AND configured path aliases (e.g. `@/` or `#/` mapped to `srcDir`),
 * and strips line/block comments before scanning so commented examples never false-positive.
 *
 * In a consumer repository, add:
 *   it("enforces boundaries across src/", () => {
 *     expect(checkArchitectureBoundaries(resolve("src"), { aliases: { "@/": "" } })).toEqual([]);
 *   });
 */

const COMMENT_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const IMPORT_RE = /(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const JUNK_FOLDER_RE = /(?:^|\/)(?:utils?|helpers?|common|misc)(?:\/|$)/i;

export interface BoundaryViolation {
  readonly file: string;
  readonly target: string;
  readonly rule: string;
}

export interface ArchitectureCheckOptions {
  /** Path-alias prefixes mapped relative to `srcDir` (e.g. `{ "@/": "", "#/": "" }`). */
  readonly aliases?: Readonly<Record<string, string>>;
}

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      out.push(...listTsFiles(full));
    } else if (/\.(?:ts|tsx|mts|cts)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function resolveImportTarget(
  root: string,
  absFile: string,
  specifier: string,
  aliases: Readonly<Record<string, string>>,
): string | undefined {
  if (specifier.startsWith(".")) {
    return relative(root, resolve(dirname(absFile), specifier)).replaceAll("\\", "/");
  }
  for (const [prefix, targetPrefix] of Object.entries(aliases)) {
    if (specifier.startsWith(prefix)) {
      const rest = specifier.slice(prefix.length);
      return join(targetPrefix, rest).replaceAll("\\", "/");
    }
  }
  return undefined;
}

export function checkArchitectureBoundaries(
  srcDir: string,
  options: ArchitectureCheckOptions = {},
): BoundaryViolation[] {
  const violations: BoundaryViolation[] = [];
  const root = resolve(srcDir);
  const aliases = options.aliases ?? { "@/": "", "#/": "" };

  for (const absFile of listTsFiles(root)) {
    const relFile = relative(root, absFile).replaceAll("\\", "/");
    const stripped = readFileSync(absFile, "utf8").replace(COMMENT_RE, "");

    for (const match of stripped.matchAll(IMPORT_RE)) {
      const specifier = match[1] ?? match[2];
      if (!specifier) continue;

      const resolvedRel = resolveImportTarget(root, absFile, specifier, aliases);
      if (resolvedRel === undefined) continue;

      if (JUNK_FOLDER_RE.test(resolvedRel)) {
        violations.push({
          file: relFile,
          target: specifier,
          rule: "no-junk-drawer-folder: name modules by domain responsibility instead of utils/helpers/common/misc",
        });
      }

      if (relFile.startsWith("domain/") && (resolvedRel.startsWith("infra/") || resolvedRel.startsWith("routes/"))) {
        violations.push({
          file: relFile,
          target: specifier,
          rule: "domain-purity: src/domain/** must not depend on src/infra/** or src/routes/**",
        });
      }

      const fileSlice = /^features\/([^/]+)\//.exec(relFile)?.[1];
      const targetSliceMatch = /^features\/([^/]+)\/internal(?:\/|$)/.exec(resolvedRel);
      if (fileSlice && targetSliceMatch && targetSliceMatch[1] !== fileSlice) {
        violations.push({
          file: relFile,
          target: specifier,
          rule: `slice-encapsulation: feature "${fileSlice}" cannot import internal files of feature "${targetSliceMatch[1]}"`,
        });
      }
    }
  }

  return violations;
}

describe("architecture boundary rules", () => {
  it("accepts clean layered imports, ignores commented imports, and flags relative + alias violations", () => {
    const root = mkdtempSync(join(tmpdir(), "coding-kit-arch-"));
    try {
      mkdirSync(join(root, "domain"), { recursive: true });
      mkdirSync(join(root, "infra"), { recursive: true });
      mkdirSync(join(root, "features", "billing", "internal"), { recursive: true });
      mkdirSync(join(root, "features", "orders"), { recursive: true });
      mkdirSync(join(root, "utils"), { recursive: true });

      writeFileSync(join(root, "infra", "db.ts"), "export const db = {};\n");
      writeFileSync(join(root, "features", "billing", "index.ts"), "export const charge = () => true;\n");
      writeFileSync(join(root, "features", "billing", "internal", "ledger.ts"), "export const rawLedger = [];\n");
      writeFileSync(join(root, "utils", "misc.ts"), "export const x = 1;\n");

      // Clean files (including commented-out example import that must not trigger)
      writeFileSync(
        join(root, "domain", "order.ts"),
        '// import { db } from "../infra/db.ts";\n/* import { x } from "@/utils/misc.ts"; */\nexport type OrderId = string;\n',
      );
      writeFileSync(
        join(root, "features", "orders", "service.ts"),
        'import { charge } from "@/features/billing/index.ts";\nexport { charge };\n',
      );
      expect(checkArchitectureBoundaries(root)).toEqual([]);

      // Introduce relative and alias violations
      writeFileSync(join(root, "domain", "bad.ts"), 'import { db } from "@/infra/db.ts";\nexport { db };\n');
      writeFileSync(
        join(root, "features", "orders", "bad.ts"),
        'import { rawLedger } from "../billing/internal/ledger.ts";\nimport { x } from "#/utils/misc.ts";\nexport { rawLedger, x };\n',
      );

      const violations = checkArchitectureBoundaries(root);
      expect(violations).toHaveLength(3);
      expect(violations.map((v) => v.rule.split(":")[0]).sort()).toEqual([
        "domain-purity",
        "no-junk-drawer-folder",
        "slice-encapsulation",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
