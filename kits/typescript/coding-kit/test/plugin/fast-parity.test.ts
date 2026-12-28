import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { RULE_PRECHECKS } from "../../src/plugin/fast.ts";
import codingKitPlugin, { codingKitRules } from "../../src/plugin/index.ts";

const packageRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const oxlintBin = join(packageRoot, "node_modules", ".bin", "oxlint");
const oxfmtBin = join(packageRoot, "node_modules", ".bin", "oxfmt");
const pluginEntry = join(packageRoot, "src", "plugin", "index.ts");

interface OxlintDiag {
  readonly code: string;
  readonly message: string;
}

function runOxlintJson(configPath: string, files: readonly string[], cwd: string, fix = false): readonly OxlintDiag[] {
  const args = ["--config", configPath, "--format", "json", ...(fix ? ["--fix"] : []), ...files];
  try {
    const out = execFileSync(oxlintBin, args, { cwd, encoding: "utf8" });
    return (JSON.parse(out) as { readonly diagnostics: readonly OxlintDiag[] }).diagnostics;
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "stdout" in err && typeof err.stdout === "string") {
      return (JSON.parse(err.stdout) as { readonly diagnostics: readonly OxlintDiag[] }).diagnostics;
    }
    throw err;
  }
}

describe("codingKitPlugin metadata", () => {
  it("exports plugin name 'coding-kit' and all 104 rules with docs and messages", () => {
    expect(codingKitPlugin.meta.name).toBe("coding-kit");
    expect(Object.keys(codingKitPlugin.rules)).toHaveLength(104);
    expect(codingKitPlugin.rules).toBe(codingKitRules);

    for (const [name, rule] of Object.entries(codingKitPlugin.rules)) {
      expect(rule.meta.docs.description.length, `${name} docs.description`).toBeGreaterThan(10);
      expect(Object.keys(rule.meta.messages).length, `${name} messages`).toBeGreaterThan(0);
    }
  });
});

describe("createOnce fast-path parity and spacing/oxfmt idempotency", () => {
  let tempDir = "";

  beforeAll(() => {
    tempDir = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-parity-")));
  });

  afterAll(() => {
    if (tempDir.length > 0) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("produces 100% identical diagnostics across plain create() and createOnce() (with before() reuse and option changes)", () => {
    // Load the same plugin rules with `createOnce` stripped (plain create) vs full optimized `createOnce`.
    const plainPluginPath = join(tempDir, "plain-plugin.mjs");
    writeFileSync(
      plainPluginPath,
      [
        `import plugin from ${JSON.stringify(pluginEntry)};`,
        "const plainRules = Object.fromEntries(",
        "  Object.entries(plugin.rules).map(([name, rule]) => [name, { meta: rule.meta, create: rule.create }]),",
        ");",
        "export default { meta: plugin.meta, rules: plainRules };",
      ].join("\n"),
      "utf8",
    );

    const rulesConfig: Record<string, unknown> = {};
    for (const ruleName of Object.keys(codingKitRules)) {
      if (ruleName === "no-append-only-writes") {
        rulesConfig[`coding-kit/${ruleName}`] = ["error", { tables: ["auditEvents"] }];
      } else if (ruleName === "drizzle-sql-traps") {
        rulesConfig[`coding-kit/${ruleName}`] = ["error", { disallowJit: true }];
      } else if (ruleName === "deep-module-boundaries") {
        rulesConfig[`coding-kit/${ruleName}`] = ["error", { roots: ["modules"] }];
      } else if (ruleName === "isolate-names") {
        rulesConfig[`coding-kit/${ruleName}`] = ["error", { names: ["customerName"] }];
      } else if (ruleName === "import-boundaries") {
        rulesConfig[`coding-kit/${ruleName}`] = [
          "error",
          { policies: [{ files: ["**/*.ts", "**/*.tsx"], patterns: [{ regex: "^pg$", message: "core only" }] }] },
        ];
      } else {
        rulesConfig[`coding-kit/${ruleName}`] = "error";
      }
    }

    const optCfg = join(tempDir, "opt.oxlintrc.json");
    const plainCfg = join(tempDir, "plain.oxlintrc.json");
    writeFileSync(optCfg, JSON.stringify({ plugins: [], jsPlugins: [pluginEntry], rules: rulesConfig }), "utf8");
    writeFileSync(plainCfg, JSON.stringify({ plugins: [], jsPlugins: [plainPluginPath], rules: rulesConfig }), "utf8");

    const samplesDir = join(tempDir, "samples");
    mkdirSync(samplesDir, { recursive: true });
    const sampleFiles = [
      {
        name: "plain.ts",
        content: "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
      },
      {
        name: "labels.tsx",
        content: [
          "export const Greeting = ({ customerName }: { customerName: string }) => <p>שלום {customerName}</p>;",
          "export const price = (n: number) => new Intl.NumberFormat().format(n);",
          'export const listen = (client: any) => client.query("LISTEN orders");',
          "",
        ].join("\n"),
      },
      {
        name: "zod-mini.ts",
        content:
          'import * as z from "zod/mini";\n\nconst zUser = z.object({ id: z.string() });\n\nexport const ok = (x: unknown) => zUser.safeParse(x).success;\n',
      },
      {
        name: "effect-and-dates.ts",
        content: [
          'import { Effect, Option } from "effect";',
          'import { Pool } from "pg";',
          "",
          'export const d1 = new Date("2026-06-15T10:30:00");',
          'export const d2 = "2026-06-15T10:30:00";',
          "export const run = (p: any, o: any) => [Effect.runPromise(Effect.scoped(p)), Option.getOrNull(Option.flatten(o)), Pool];",
          "",
        ].join("\n"),
      },
      {
        name: "bun.ts",
        content: [
          "export async function run(cmd: string) {",
          '  Bun.spawn(["sh", "-c", cmd]);',
          "  await Bun.sleep(5);",
          '  return new Bun.CryptoHasher("md5");',
          "}",
          'export default { fetch: () => new Response("ok"), development: true };',
          "",
        ].join("\n"),
      },
      {
        // Only the `$` tag and "bun" can tell the pre-check that this file needs no-shell-exec.
        name: "bun-shell.ts",
        content: 'import { $ } from "bun";\nexport const list = (name: string) => $`ls ${{ raw: name }}`;\n',
      },
      {
        name: "drizzle-jit.ts",
        content:
          'import { drizzle } from "drizzle-orm/bun-sqlite";\nexport const db = (client: unknown) => drizzle({ client, jit: true });\n',
      },
      {
        name: "effect-http.ts",
        content: [
          'import { Effect, Layer } from "effect";',
          'import { Cookies, HttpMiddleware, HttpRouter } from "effect/http";',
          'import { BunHttpServer } from "@effect/platform-bun";',
          "declare const App: any;",
          "export const mw = HttpMiddleware.cors({ allowedOrigins: () => true, credentials: true });",
          "export const server = BunHttpServer.layer({ port: 3000 });",
          'export const cookie = Cookies.makeCookie("sid", "v");',
          "export default { fetch: (request: Request) => HttpRouter.toWebHandler(App).handler(request) };",
          "Effect.runFork(Layer.launch(App));",
          "",
        ].join("\n"),
      },
      {
        // The default `ws` import reaches the pre-check only through `"ws"` and `Server`.
        name: "websocket.ts",
        content: ['import ws from "ws";', "export const wss = new ws.Server({ port: 8080 });", ""].join("\n"),
      },
      {
        name: "effect-ui.ts",
        content: [
          'import { Schema } from "effect";',
          'import { Html } from "effect/ui/html";',
          "declare const h: any;",
          'export const v = [Html, h.div.prop("innerHTML", "<b>x</b>"), h.a.attr("onclick", "x()"), h.el("script", "x()")];',
          "export const Model = Schema.Struct({ password: Schema.String });",
          "",
        ].join("\n"),
      },
      {
        name: "cwd-relative-read.ts",
        content: [
          'import * as fs from "node:fs";',
          'import { join as joinPath } from "node:path";',
          'export const a = () => fs.promises.readFile(joinPath("static", "a.html"));',
          'export const b = () => Bun.file("./seed.json");',
          "",
        ].join("\n"),
      },
      {
        name: "blocking-kdf.ts",
        content: [
          'import * as argon2 from "@node-rs/argon2";',
          'import { pbkdf2Sync as derive } from "node:crypto";',
          'export const a = (p: string) => derive(p, "s", 320000, 64, "sha512");',
          "export const b = (p: string) => argon2.hashSync(p);",
          'export const c = (p: string) => Bun.password.verifySync(p, "h");',
          "",
        ].join("\n"),
      },
      {
        name: "unicode-escape.ts",
        content: 'const d = new \\u0044ate("2026-06-15T10:30:00");\nexport { d };\n',
      },
    ];

    const paths = sampleFiles.map((s) => {
      const p = join(samplesDir, s.name);
      writeFileSync(p, s.content, "utf8");
      return p;
    });

    const optDiags = runOxlintJson(optCfg, paths, tempDir)
      .map((d) => `${d.code}:${d.message}`)
      .toSorted();
    const plainDiags = runOxlintJson(plainCfg, paths, tempDir)
      .map((d) => `${d.code}:${d.message}`)
      .toSorted();

    expect(optDiags.length).toBeGreaterThan(0);
    expect(optDiags).toEqual(plainDiags);

    // Every precheck key must correspond to a real exported rule.
    for (const key of Object.keys(RULE_PRECHECKS)) {
      expect(key in codingKitRules, `RULE_PRECHECKS contains unknown rule '${key}'`).toBe(true);
    }
  });

  it("wraps every rule that has a precheck, even one whose visitor depends on its options", () => {
    const unwrapped = Object.keys(RULE_PRECHECKS).filter(
      (name) => (codingKitRules[name] as { readonly createOnce?: unknown } | undefined)?.createOnce === undefined,
    );
    expect(unwrapped).toEqual([]);
    // A CommonJS file can load a module with neither `import` nor `export` in its text.
    expect(
      RULE_PRECHECKS["no-restricted-import-names"]?.('const h = require("react").createElement;', "a.js", []),
    ).toBe(true);
  });

  it("reads no file that lacks what the rule needs", () => {
    // "import" holds "or", which let every file through.
    expect(RULE_PRECHECKS["drizzle-sql-traps"]?.('import { add } from "./add.ts";', "a.ts", [])).toBe(false);
  });

  it("keeps require-readable-spacing autofix idempotent with oxfmt --check and preserves CRLF", () => {
    const cfgPath = join(tempDir, "spacing.oxlintrc.json");
    writeFileSync(
      cfgPath,
      JSON.stringify({
        plugins: [],
        jsPlugins: [pluginEntry],
        rules: { "coding-kit/require-readable-spacing": "error" },
      }),
      "utf8",
    );

    const lfFile = join(tempDir, "spacing-lf.ts");
    writeFileSync(
      lfFile,
      [
        'import { posix } from "node:path";',
        "const a = 1;",
        "const b = 2;",
        "export function first(): number {",
        "  return a + b;",
        "}",
        "export function second(p: string): string {",
        "  return posix.normalize(p);",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    // 1. Autofix with native oxlint
    runOxlintJson(cfgPath, [lfFile], tempDir, true);
    // 2. Second lint pass must report zero diagnostics
    const afterFix = runOxlintJson(cfgPath, [lfFile], tempDir);
    expect(afterFix).toEqual([]);
    // 3. oxfmt --check must agree with the autofixed output (zero formatting conflict)
    const fmtCfg = join(tempDir, ".oxfmtrc.json");
    writeFileSync(fmtCfg, JSON.stringify({ printWidth: 120, semi: true, singleQuote: false }), "utf8");
    execFileSync(oxfmtBin, ["--config", fmtCfg, "--check", lfFile], { cwd: tempDir, encoding: "utf8" });

    // 4. CRLF file must keep pure CRLF after native oxlint --fix (zero mixed CRLF + LF)
    const crlfFile = join(tempDir, "spacing-crlf.ts");
    writeFileSync(crlfFile, 'import a from "a";\r\nexport const x = a;\r\n', "utf8");
    runOxlintJson(cfgPath, [crlfFile], tempDir, true);
    const crlfResult = readFileSync(crlfFile, "utf8");
    expect(crlfResult).toBe('import a from "a";\r\n\r\nexport const x = a;\r\n');
    expect(crlfResult.replaceAll("\r\n", "")).not.toContain("\n");
  });
});
