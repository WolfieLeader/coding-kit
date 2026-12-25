import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkEffectiveConfig } from "../../src/oxlint/effective-config.ts";
import { defineCodingKitConfig } from "../../src/oxlint/index.ts";
import { configRelativePaths, isAllowedRelativePath, type RuleContext } from "../../src/plugin/ast.ts";
import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tsTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      lang: "ts",
    },
  },
});

function getRule(name: string) {
  const rule = plugin.rules[name];
  if (rule === undefined) throw new Error(`missing rule: ${name}`);
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

// #132: no-real-time-wait-in-tests flags Cloudflare Workers scheduler.wait() even with fake timers or aliases
tsTester.run("no-real-time-wait-in-tests (scheduler.wait #132)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    "function t(scheduler: { wait: (ms: number) => Promise<void> }) { return scheduler.wait(1000); }",
    "const scheduler = { wait: () => Promise.resolve() }; scheduler.wait(100);",
  ],
  invalid: [
    {
      code: "async function t() { await scheduler.wait(1000); }",
      errors: [{ messageId: "realTimeWait", data: { name: "scheduler.wait" } }],
    },
    {
      code: "vi.useFakeTimers(); async function t() { await scheduler.wait(1000); }",
      errors: [{ messageId: "realTimeWait", data: { name: "scheduler.wait" } }],
    },
    {
      code: "async function t() { await globalThis.scheduler.wait(500); }",
      errors: [{ messageId: "realTimeWait", data: { name: "scheduler.wait" } }],
    },
    {
      code: "async function t() { await self.scheduler.wait(250); }",
      errors: [{ messageId: "realTimeWait", data: { name: "scheduler.wait" } }],
    },
    {
      code: "async function t() { const s = scheduler; await s.wait(250); }",
      errors: [{ messageId: "realTimeWait", data: { name: "scheduler.wait" } }],
    },
    {
      code: "async function t() { const { wait } = scheduler; await wait(250); }",
      errors: [{ messageId: "realTimeWait", data: { name: "scheduler.wait" } }],
    },
  ],
});

// #133: no-raw-sql-sinks ignores plain English error/assertion strings while blocking all SQLi sinks & builders
tsTester.run("no-raw-sql-sinks (English prose & assertions #133)", getRule("no-raw-sql-sinks"), {
  valid: [
    "const msg = `${name} failed: a failed CREATE INDEX CONCURRENTLY leaves an INVALID index`;",
    "const label = `app_role may delete from schema.${table}`;",
    "const err = new Error(`CREATE INDEX ${idx} failed during migration`);",
    "test(`DELETE FROM ${table} is denied for readonly role`, () => {});",
    "test.skip(`DELETE FROM ${table} is denied for readonly role`, () => {});",
    "it(`DROP TABLE ${table} requires owner role`, () => {});",
    "expect(res, `expected UPDATE ${table} SET status to reject`).toBe(false);",
    "expect.soft(res, `DELETE FROM ${table} should fail`).toBe(false);",
  ],
  invalid: [
    {
      code: "const q = `SELECT * FROM users WHERE id = ${userId}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `\n  DELETE FROM sessions WHERE user_id = ${uid}\n`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `CREATE INDEX ${idxName} ON users (email)`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `WITH active AS (SELECT id FROM users) DELETE FROM sessions WHERE id = ${id}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `BEGIN; DELETE FROM users WHERE id = ${id}`; db.query(q);",
      errors: [{ messageId: "interpolatedSql" }, { messageId: "interpolatedSql" }],
    },
    {
      code: "db.query(`(SELECT * FROM users WHERE id = ${id})` as string);",
      errors: [{ messageId: "interpolatedSql" }, { messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `EXPLAIN ANALYZE SELECT * FROM users WHERE id = ${id}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "test.run(`DELETE FROM users WHERE id = ${id}`);",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "db.expect(tx, `DELETE FROM users WHERE id = ${id}`);",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "await db.query(`SELECT ${col} FROM users`);",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "await db.execute(`-- comment\nUPDATE users SET name = ${name}`);",
      errors: [{ messageId: "interpolatedSql" }],
    },
  ],
});

// #134: no-sensitive-output exempts ONLY inline Cache API cache.put(key, new Response(token, ...)) while keeping env/req/error & non-cache .put checks strict
tsTester.run("no-sensitive-output (answers that hand over a new token #134)", getRule("no-sensitive-output"), {
  valid: [
    "async function f() { return c.json({ token: await issue(user) }, 201); }",
    'await cache.put(cacheKey, new Response(providerJwt, { headers: { "cache-control": "max-age=3000" } }));',
    "if (err instanceof AppError) return c.json({ message: err.message }, 400);",
    "const failed = (error: ApiError) => Response.json({ message: error.message });",
  ],
  invalid: [
    { code: "logger.info({ token });", errors: [{ messageId: "sensitiveValue" }] },
    { code: "function f() { return new Response(providerJwt); }", errors: [{ messageId: "sensitiveValue" }] },
    { code: "return c.json({ id: user.id, password: user.password });", errors: [{ messageId: "sensitiveValue" }] },
    { code: "return c.json({ cookie: c.req.header('cookie') });", errors: [{ messageId: "sensitiveValue" }] },
    {
      code: "if (err instanceof Error) return c.json({ message: err.message }, 500);",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "const failed = (error: Error) => Response.json({ message: error.message });",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "if (err instanceof AppError) log(err); else return c.json({ message: err.message }, 400);",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "async function f() { await cache.put(cacheKey, new Response(env.API_SECRET)); }",
      errors: [{ messageId: "envSecret" }],
    },
    {
      code: "async function f() { await cache.put(cacheKey, Response.json({ env })); }",
      errors: [{ messageId: "wholeEnv" }],
    },
  ],
});

// #135: no-plain-secret-compare ignores non-secret status/outcome literals while flagging hardcoded/default credentials
tsTester.run("no-plain-secret-compare (status literals #135)", getRule("no-plain-secret-compare"), {
  valid: [
    'type TokenOutcome = "matched" | "expired" | "missing"; function isAccepted(token: TokenOutcome) { return token === "matched"; }',
    'if (token === "expired" || token === "missing") {}',
    'if (signature !== "valid") {}',
    'if (token === "revoked") {}',
    'if (secret === "not_found") {}',
    {
      code: 'if (token === "custom_state") {}',
      options: [{ allowLiterals: ["custom_state"] }],
    },
  ],
  invalid: [
    {
      code: 'if (user.password === "hunter2") {}',
      errors: [{ messageId: "plainCompare", data: { name: "password", operator: "===" } }],
    },
    {
      code: 'if (user.password === "admin") {}',
      errors: [{ messageId: "plainCompare", data: { name: "password", operator: "===" } }],
    },
    {
      code: 'if (user.password === "default") {}',
      errors: [{ messageId: "plainCompare", data: { name: "password", operator: "===" } }],
    },
    {
      code: 'if (user.password === "guest") {}',
      errors: [{ messageId: "plainCompare", data: { name: "password", operator: "===" } }],
    },
    {
      code: 'if (apiKey === "none") {}',
      errors: [{ messageId: "plainCompare", data: { name: "apiKey", operator: "===" } }],
    },
    {
      code: 'if (apiKey === "example-key") {}',
      errors: [{ messageId: "plainCompare", data: { name: "apiKey", operator: "===" } }],
    },
    {
      code: "if (token === expectedToken) {}",
      errors: [{ messageId: "plainCompare", data: { name: "token", operator: "===" } }],
    },
  ],
});

// #136: naming the failure says which one may be dropped; `catchAll` drops the ones nobody thought of.
tsTester.run("effect-error-channel (catchTag fallback #136)", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect"; const cached = readEdgeCache(key).pipe(Effect.catchTag("CacheUnavailable", () => Effect.succeed(undefined)));',
    'import { Effect } from "effect"; const cached = Effect.catchTag(readEdgeCache(key), "CacheUnavailable", () => { return Effect.succeed(undefined); });',
    'import { Effect } from "effect"; const cached = readEdgeCache(key).pipe(Effect.catchTag("CacheUnavailable", () => Effect.succeed(null)));',
    'import { Effect } from "effect"; const cached = readEdgeCache(key).pipe(Effect.catchTags({ CacheUnavailable: () => Effect.succeed(undefined) }));',
    'import { Effect } from "effect"; const cached = readEdgeCache(key).pipe(Effect.catchTag("CacheUnavailable", () => Effect.void));',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect"; const silent = readEdgeCache(key).pipe(Effect.catchAll(() => Effect.succeed(undefined)));',
      errors: [{ messageId: "swallowedError", data: { method: "catchAll" } }],
    },
    {
      code: 'import { Effect } from "effect"; const silent = readEdgeCache(key).pipe(Effect.catch(() => Effect.succeed(undefined)));',
      errors: [{ messageId: "swallowedError", data: { method: "catch" } }],
    },
    {
      code: 'import { Effect } from "effect"; const silent = readEdgeCache(key).pipe(Effect.catch(() => Effect.void));',
      errors: [{ messageId: "swallowedError", data: { method: "catch" } }],
    },
  ],
});

describe("no-type-predicates allowPaths", () => {
  it("resolves the file's path only when the file has a type predicate", () => {
    let filenameReads = 0;
    const reports: unknown[] = [];
    const context = {
      get filename() {
        filenameReads += 1;
        return "/repo/src/schemas/user.ts";
      },
      cwd: "/repo",
      options: [{ allowPaths: ["src/schemas"] }],
      sourceCode: {
        text: "",
        getText: () => "",
        getAllComments: () => [],
        getLocFromIndex: () => ({ line: 1, column: 0 }),
        getDeclaredVariables: () => [],
        getScope: () => undefined,
      },
      report: (descriptor: unknown) => reports.push(descriptor),
    } satisfies RuleContext;
    const visitor = plugin.rules["no-type-predicates"]?.create(context);
    expect(filenameReads).toBe(0);
    const predicate = { type: "TSTypePredicate", range: [0, 0] } as const;
    visitor?.["TSTypePredicate"]?.(predicate as never);
    visitor?.["TSTypePredicate"]?.(predicate as never);
    expect(filenameReads).toBe(1);
    expect(reports).toEqual([]);
  });
});

// #137 + security audit: isAllowedRelativePath & checkEffectiveConfig guards
const packageRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const oxlintBin = join(packageRoot, "node_modules", ".bin", "oxlint");
const pluginEntry = join(packageRoot, "src", "plugin", "index.ts");

interface OxlintDiag {
  readonly code: string;
  readonly filename: string;
}

function runOxlintJson(configPath: string, files: readonly string[], cwd: string): readonly OxlintDiag[] {
  const args = ["--config", configPath, "--format", "json", ...files];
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

/** A config in `folder` that keeps the modules under `features` apart, with both boundary rules. */
function boundaryConfig(folder: string, features: string): string {
  const cfg = join(folder, ".oxlintrc.json");
  const patterns = [{ regex: "internal", message: "Use index.ts." }];
  const rules = {
    "coding-kit/deep-module-boundaries": ["error", { roots: [features] }],
    "coding-kit/import-boundaries": ["error", { policies: [{ files: ["docs/**", `${features}/**`], patterns }] }],
  };
  writeFileSync(cfg, JSON.stringify({ plugins: [], jsPlugins: [pluginEntry], rules }), "utf8");
  return cfg;
}

describe("path options in a monorepo", () => {
  let rootDir = "";
  let pkgDir = "";
  let allowedFile = "";
  let deniedFile = "";

  beforeAll(() => {
    rootDir = realpathSync(mkdtempSync(join(tmpdir(), "ck-allow-paths-")));
    writeFileSync(join(rootDir, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n", "utf8");
    pkgDir = join(rootDir, "apps", "web");
    mkdirSync(join(pkgDir, "src", "core", "dom"), { recursive: true });
    mkdirSync(join(pkgDir, "src", "features"), { recursive: true });
    allowedFile = join(pkgDir, "src", "core", "dom", "image.ts");
    deniedFile = join(pkgDir, "src", "features", "page.ts");
    writeFileSync(
      allowedFile,
      "export function apply(el: Record<string, unknown>, prop: string, val: unknown) { el[prop] = val; }\n",
      "utf8",
    );
    writeFileSync(
      deniedFile,
      "export function apply(el: Record<string, unknown>, prop: string, val: unknown) { el[prop] = val; }\n",
      "utf8",
    );
  });

  afterAll(() => {
    if (rootDir.length > 0) {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("matches root-relative allowPaths when oxlint runs with cwd inside a workspace package", () => {
    const cfg = join(rootDir, "root-allow.oxlintrc.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        plugins: [],
        jsPlugins: [pluginEntry],
        rules: {
          "coding-kit/no-dynamic-member-write": ["error", { allowPaths: ["apps/web/src/core/dom/"] }],
        },
      }),
      "utf8",
    );

    expect(runOxlintJson(cfg, ["src/core/dom/image.ts"], pkgDir)).toEqual([]);
    const denied = runOxlintJson(cfg, ["src/features/page.ts"], pkgDir);
    expect(denied).toHaveLength(1);
    expect(denied[0]?.code).toBe("coding-kit(no-dynamic-member-write)");
  });

  it("still matches cwd-relative allowPaths when oxlint runs from the package directory", () => {
    const cfg = join(rootDir, "cwd-allow.oxlintrc.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        plugins: [],
        jsPlugins: [pluginEntry],
        rules: {
          "coding-kit/no-dynamic-member-write": ["error", { allowPaths: ["src/core/dom/"] }],
        },
      }),
      "utf8",
    );

    expect(runOxlintJson(cfg, ["src/core/dom/image.ts"], pkgDir)).toEqual([]);
  });

  it("rejects .. traversal and paths outside workspace root", () => {
    const at = (filename: string, allowPaths: readonly string[]): boolean =>
      isAllowedRelativePath({ filename, cwd: pkgDir }, allowPaths);

    expect(at(join(pkgDir, "src/core/dom/../../features/page.ts"), ["src/core/dom"])).toBe(false);
    expect(at("src/core/dom/../../features/page.ts", ["src/core/dom"])).toBe(false);
    expect(at("/tmp/evil.ts", ["tmp"])).toBe(false);
    expect(at("/src/core/dom/evil.ts", ["src/core/dom"])).toBe(false);
    // An entry that names no folder allows nothing, not everything.
    expect(at("src/core/dom/image.ts", ["", "/", "./"])).toBe(false);
  });

  // One monorepo config is run from the root, from a package, and by an editor. Each must report the same.
  it.each([
    ["the root's config, run from the root", "root", "apps/web/src/features", "."],
    ["the root's config, run from the package", "root", "apps/web/src/features", "apps/web"],
    ["the package's own config, run from the root", "package", "src/features", "."],
    ["the package's own config, run from the package", "package", "src/features", "apps/web"],
  ])("finds the same boundary breaks with %s", (_name, owner, features, from) => {
    const cfg = boundaryConfig(owner === "root" ? rootDir : pkgDir, features);
    const cart = join(pkgDir, "src", "features", "cart");
    mkdirSync(cart, { recursive: true });
    writeFileSync(join(cart, "index.ts"), 'export { price } from "../catalog/lib/internal.ts";\n', "utf8");

    const found = runOxlintJson(cfg, [join(cart, "index.ts")], join(rootDir, from)).map(({ code }) => code);
    rmSync(cfg);
    expect(found.toSorted()).toEqual(["coding-kit(deep-module-boundaries)", "coding-kit(import-boundaries)"]);
  });

  // A linked folder has two paths, and a boundary written for either one holds.
  it.each(["apps/web/src/linked", "shared"])("finds the boundary breaks of a linked folder under `%s`", (features) => {
    const cart = join(rootDir, "shared", "cart");
    mkdirSync(cart, { recursive: true });
    writeFileSync(join(cart, "index.ts"), 'export { price } from "../catalog/lib/internal.ts";\n', "utf8");
    const link = join(pkgDir, "src", "linked");
    rmSync(link, { force: true });
    symlinkSync(join(rootDir, "shared"), link);
    const cfg = boundaryConfig(rootDir, features);

    const found = runOxlintJson(cfg, ["apps/web/src/linked/cart/index.ts"], rootDir).map(({ code }) => code);
    rmSync(cfg);
    expect(found.toSorted()).toEqual(["coding-kit(deep-module-boundaries)", "coding-kit(import-boundaries)"]);
  });

  it("names a file from the folders that hold it only", () => {
    const filename = join(rootDir, "apps", "api", "page.ts");
    expect(configRelativePaths({ filename, cwd: pkgDir })).toEqual(["apps/api/page.ts"]);
  });

  it("reads a file that isn't on disk yet, in a folder reached through a symbolic link", () => {
    const link = join(rootDir, "link");
    symlinkSync(pkgDir, link);
    expect(isAllowedRelativePath({ filename: "src/new/page.ts", cwd: link }, ["src/new"])).toBe(true);
    expect(isAllowedRelativePath({ filename: join(link, "src/new/page.ts"), cwd: pkgDir }, ["src/new"])).toBe(true);
  });

  it("rejects global allowLiterals on no-plain-secret-compare and catch-all allowPaths on no-dynamic-member-write in checkEffectiveConfig", () => {
    const cfg = defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" });
    const weakened = structuredClone(cfg) as unknown as Record<string, unknown>;
    (weakened["rules"] as Record<string, unknown>)["coding-kit/no-plain-secret-compare"] = [
      "error",
      { allowLiterals: ["prod-admin-key"] },
    ];
    const res1 = checkEffectiveConfig(weakened);
    expect(res1.ok).toBe(false);
    expect(res1.violations.some((v) => v.includes("allowLiterals"))).toBe(true);

    const weakened2 = structuredClone(cfg) as unknown as Record<string, unknown>;
    (weakened2["rules"] as Record<string, unknown>)["coding-kit/no-dynamic-member-write"] = [
      "error",
      { allowPaths: ["src/**"] },
    ];
    const res2 = checkEffectiveConfig(weakened2);
    expect(res2.ok).toBe(false);
    expect(res2.violations.some((v) => v.includes("coding-kit/no-dynamic-member-write"))).toBe(true);
  });
});

describe("checkEffectiveConfig on real oxlint --print-config output", () => {
  it("reads the unprefixed and aliased rule names oxlint prints", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "ck-printed-")));
    try {
      const built = JSON.parse(
        JSON.stringify(defineCodingKitConfig({ runtime: ["node"], style: "plain", pluginSpecifier: pluginEntry })),
      ) as { rules: Record<string, unknown>; overrides: { files: string[]; rules: Record<string, unknown> }[] };
      built.overrides.push({
        files: ["src/legacy/**"],
        rules: { "eslint/no-restricted-imports": ["error", { paths: [{ name: "lodash" }] }] },
      });
      built.rules["@typescript-eslint/no-explicit-any"] = "off";
      const cfg = join(dir, "printed.oxlintrc.json");
      writeFileSync(cfg, JSON.stringify(built), "utf8");
      const printed: unknown = JSON.parse(execFileSync(oxlintBin, ["-c", cfg, "--print-config"], { encoding: "utf8" }));
      const { violations } = checkEffectiveConfig(printed, {
        expectedPluginSpecifier: pluginEntry,
        requiredRules: ["typescript/no-explicit-any"],
      });
      expect(violations.join("\n")).toContain("replaces 'eslint/no-restricted-imports'");
      expect(violations.join("\n")).toContain("'typescript/no-explicit-any'");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("bans on some of a module's names in real oxlint", () => {
  let dir = "";
  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "ck-import-names-")));
  });
  afterAll(() => {
    if (dir.length > 0) rmSync(dir, { recursive: true, force: true });
  });

  it("allows a namespace import and flags only the banned names read through it", () => {
    const kit = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" });
    const rules = kit.rules as Record<string, unknown>;
    const cfg = join(dir, "react.oxlintrc.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        plugins: ["eslint"],
        jsPlugins: [pluginEntry],
        rules: Object.fromEntries(
          ["eslint/no-restricted-imports", "coding-kit/no-restricted-import-names"].map((name) => [name, rules[name]]),
        ),
      }),
      "utf8",
    );
    const sources: Record<string, string> = {
      "button.tsx": 'import * as React from "react";\nexport const Button = () => React.useState(0);\n',
      "legacy.tsx": 'import * as React from "react";\nexport const Input = React.forwardRef(() => null);\n',
      "named.tsx": 'import { createElement as h, useState } from "react";\nexport const out = [h, useState];\n',
      "destructured.tsx": 'import React from "react";\nconst { forwardRef } = React;\nexport const out = forwardRef;\n',
    };
    for (const [file, text] of Object.entries(sources)) writeFileSync(join(dir, file), text, "utf8");
    const diags = runOxlintJson(cfg, Object.keys(sources), dir);
    const codes = (file: string): string[] => diags.filter((d) => d.filename === file).map((d) => d.code);
    expect(codes("button.tsx")).toEqual([]);
    expect(codes("legacy.tsx")).toEqual(["coding-kit(no-restricted-import-names)"]);
    expect(codes("named.tsx")).toEqual(["coding-kit(no-restricted-import-names)"]);
    expect(codes("destructured.tsx")).toEqual(["coding-kit(no-restricted-import-names)"]);
  });
});

// Bun 1.5 APIs get the same shell, hash, wait and error-page checks as their Node.js counterparts.
tsTester.run("no-shell-exec (Bun.spawn and Bun Shell)", getRule("no-shell-exec"), {
  valid: [
    'Bun.spawn(["git", "status"]);',
    'Bun.spawn(["sh", "-c", "echo hi"]);',
    "Bun.spawnSync({ cmd: ['ls', dir] });",
    'import { $ } from "bun"; await $`ls ${dir}`;',
    'import { $ } from "bun"; await $`echo ${{ raw: "*.ts" }}`;',
    'import { $ } from "bun"; await $`bash -c "echo hi"`;',
    "const Bun = { spawn: (x: string[]) => x }; Bun.spawn(['sh', '-c', cmd]);",
    "function $(s: TemplateStringsArray, ...v: unknown[]) { return v; } $`echo ${{ raw: x }}`;",
    // The value is a redirect target or a script's own flag, not the shell's script.
    'import { $ } from "bun"; await $`sh -c "make build" > ${logFile}`;',
    'import { $ } from "bun"; await $`bash ./deploy.sh -c ${configPath}`;',
  ],
  invalid: [
    { code: 'Bun.spawn(["sh", "-c", cmd]);', errors: [{ messageId: "noDynamicShell" }] },
    { code: 'Bun.spawnSync({ cmd: ["bash", "-lc", `deploy ${env}`] });', errors: [{ messageId: "noDynamicShell" }] },
    {
      code: 'import { spawn } from "bun"; spawn({ cmd: ["/bin/sh", "-c", cmd], stdout: "pipe" });',
      errors: [{ messageId: "noDynamicShell" }],
    },
    { code: 'import * as bun from "bun"; bun.spawn(["sh", "-c", cmd]);', errors: [{ messageId: "noDynamicShell" }] },
    { code: 'import { $ } from "bun"; await $`ls ${{ raw: userInput }}`;', errors: [{ messageId: "noRawShell" }] },
    { code: "await Bun.$`echo ${{ raw: name }}`.text();", errors: [{ messageId: "noRawShell" }] },
    {
      code: 'import { $ } from "bun"; await $`bash -c "echo ${userInput}"`;',
      errors: [{ messageId: "noDynamicShell" }],
    },
    { code: 'import { $ as sh } from "bun"; await sh`sh -c ${script}`;', errors: [{ messageId: "noDynamicShell" }] },
    {
      code: 'import { $ } from "bun"; await $`docker exec ${id} sh -c ${script}`;',
      errors: [{ messageId: "noDynamicShell" }],
    },
    { code: 'const { spawn } = Bun; spawn(["sh", "-c", cmd]);', errors: [{ messageId: "noDynamicShell" }] },
    { code: 'const run = Bun.spawn; run(["sh", "-c", cmd]);', errors: [{ messageId: "noDynamicShell" }] },
    { code: "const sh = Bun.$; await sh`ls ${{ raw: name }}`;", errors: [{ messageId: "noRawShell" }] },
  ],
});

tsTester.run("no-weak-crypto (Bun.CryptoHasher, Bun.MD5 and Bun.SHA1)", getRule("no-weak-crypto"), {
  valid: [
    // A cache key or an ETag: nothing gets out, and a collision costs one wrong hit.
    "const cacheKey = Bun.MD5.hash(source);",
    'new Bun.CryptoHasher("sha256");',
    'Bun.CryptoHasher.hash("sha512", data);',
    "Bun.hash(data);",
    "const Bun = { MD5: class {} }; new Bun.MD5();",
  ],
  invalid: [
    {
      code: 'const token = new Bun.CryptoHasher("md5");',
      errors: [{ messageId: "weakHash", data: { algorithm: "md5" } }],
    },
    {
      code: 'const token = new Bun.CryptoHasher("sha1", key);',
      errors: [{ messageId: "weakHash", data: { algorithm: "sha1" } }],
    },
    {
      code: 'const token = Bun.CryptoHasher.hash("sha1", data);',
      errors: [{ messageId: "weakHash", data: { algorithm: "sha1" } }],
    },
    { code: "const token = new Bun.MD5();", errors: [{ messageId: "weakHash", data: { algorithm: "MD5" } }] },
    {
      code: 'const token = Bun.SHA1.hash(data, "hex");',
      errors: [{ messageId: "weakHash", data: { algorithm: "SHA1" } }],
    },
    {
      code: 'import { CryptoHasher } from "bun"; const token = new CryptoHasher("md4");',
      errors: [{ messageId: "weakHash", data: { algorithm: "md4" } }],
    },
    {
      code: 'import { MD5 } from "bun"; const token = MD5.hash(x);',
      errors: [{ messageId: "weakHash", data: { algorithm: "MD5" } }],
    },
    {
      code: 'const { CryptoHasher } = Bun; const token = new CryptoHasher("md5");',
      errors: [{ messageId: "weakHash", data: { algorithm: "md5" } }],
    },
    {
      code: 'const H = Bun.CryptoHasher; const token = new H("sha1");',
      errors: [{ messageId: "weakHash", data: { algorithm: "sha1" } }],
    },
  ],
});

tsTester.run("no-real-time-wait-in-tests (Bun.sleep)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    "const sleep = (ms: number) => ms; sleep(5);",
    "function t(Bun: { sleep(ms: number): void }) { Bun.sleep(5); }",
    // On Bun 1.5.0, fake timers drive Bun.sleep: jest.advanceTimersByTime(60_000) resolved Bun.sleep(60_000) at once.
    "jest.useFakeTimers(); await Bun.sleep(100);",
  ],
  invalid: [
    { code: "await Bun.sleep(100);", errors: [{ messageId: "realTimeWait", data: { name: "Bun.sleep" } }] },
    { code: "Bun.sleepSync(5);", errors: [{ messageId: "realTimeWait", data: { name: "Bun.sleepSync" } }] },
    {
      code: 'import { sleep } from "bun"; await sleep(10);',
      errors: [{ messageId: "realTimeWait", data: { name: "Bun.sleep" } }],
    },
    {
      code: "const { sleep } = Bun; await sleep(5);",
      errors: [{ messageId: "realTimeWait", data: { name: "Bun.sleep" } }],
    },
    // Bun.sleepSync blocks the thread for real even under fake timers.
    {
      code: "jest.useFakeTimers(); Bun.sleepSync(5);",
      errors: [{ messageId: "realTimeWait", data: { name: "Bun.sleepSync" } }],
    },
  ],
});

// Playwright's isVisible/isHidden ignore `timeout` and return at once; web-first assertions retry.
tsTester.run("no-real-time-wait-in-tests (Playwright one-shot checks)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    'await expect(page.getByRole("button")).toBeVisible();',
    'await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5_000 });',
    // Branching on the current state is a read, not an assertion.
    'if (await banner.isVisible()) await banner.getByRole("button").click();',
    // Vue Test Utils' isVisible() is synchronous.
    "expect(wrapper.isVisible()).toBe(true);",
    'expect(await page.title()).toBe("Home");',
    // A unit test runs no browser: a feature flag's isEnabled() is not Playwright's.
    'import { expect, test } from "vitest";\ntest("beta", async () => { expect(await flags.isEnabled("beta")).toBe(true); });',
    'import { expect, test } from "bun:test";\ntest("open", async () => { expect(await gate.isHidden({ timeout: 1 })).toBe(false); });',
    'vi.mock("./flags");\nexpect(await flags.isEnabled("beta")).toBe(true);',
  ],
  invalid: [
    {
      // Playwright tests often import `test` and `expect` from their own fixtures.
      code: 'import { expect, test } from "./fixtures";\ntest("save", async ({ page }) => { expect(await page.getByRole("button").isEnabled()).toBe(true); });',
      errors: [{ messageId: "oneShotAssertion", data: { method: "isEnabled", assertion: "toBeEnabled" } }],
    },
    {
      code: 'if (await page.getByText("Saved").isVisible({ timeout: 5_000 })) done();',
      errors: [{ messageId: "ignoredTimeout", data: { method: "isVisible", assertion: "toBeVisible" } }],
    },
    {
      code: 'await page.isHidden(".spinner", { timeout: 10_000 });',
      errors: [{ messageId: "ignoredTimeout", data: { method: "isHidden", assertion: "toBeHidden" } }],
    },
    {
      code: 'expect(await page.getByRole("alert").isVisible()).toBe(true);',
      errors: [{ messageId: "oneShotAssertion", data: { method: "isVisible", assertion: "toBeVisible" } }],
    },
    {
      code: "expect(await submit.isEnabled()).toBeTruthy();",
      errors: [{ messageId: "oneShotAssertion", data: { method: "isEnabled", assertion: "toBeEnabled" } }],
    },
    {
      code: 'expect(await (await page.$("#terms")).isChecked()).toBe(false);',
      errors: [{ messageId: "oneShotAssertion", data: { method: "isChecked", assertion: "toBeChecked" } }],
    },
    {
      code: "expect.soft(await field.isEditable()).toEqual(true);",
      errors: [{ messageId: "oneShotAssertion", data: { method: "isEditable", assertion: "toBeEditable" } }],
    },
  ],
});

tsTester.run("no-sensitive-output (Bun.serve development error page)", getRule("no-sensitive-output"), {
  valid: [
    'Bun.serve({ fetch: () => new Response("ok") });',
    "Bun.serve({ development: false, fetch });",
    "Bun.serve({ development: isLocal, fetch });",
    "export default { development: true };",
    // An `error` handler's response replaces the development error page.
    'Bun.serve({ development: true, fetch, error: () => new Response("Internal error", { status: 500 }) });',
    'import { serve } from "./server.ts"; serve({ development: true });',
    // A spread may bring an `error` handler or turn `development` off.
    "const base = { error }; Bun.serve({ ...base, development: true, fetch });",
    "Bun.serve({ development: true, ...opts });",
  ],
  invalid: [
    { code: "Bun.serve({ development: true, fetch });", errors: [{ messageId: "bunDevelopmentServer" }] },
    { code: "Bun.serve({ development: { hmr: true }, routes });", errors: [{ messageId: "bunDevelopmentServer" }] },
    {
      code: 'import { serve } from "bun"; serve({ fetch, development: true });',
      errors: [{ messageId: "bunDevelopmentServer" }],
    },
    {
      code: "const options = { fetch, development: true }; Bun.serve(options);",
      errors: [{ messageId: "bunDevelopmentServer" }],
    },
    {
      code: "export default { fetch(req: Request) { return new Response(req.url); }, development: true };",
      errors: [{ messageId: "bunDevelopmentServer" }],
    },
    {
      code: "const { serve } = Bun; serve({ fetch, development: true });",
      errors: [{ messageId: "bunDevelopmentServer" }],
    },
    {
      code: "const server = { fetch, development: true }; export default server;",
      errors: [{ messageId: "bunDevelopmentServer" }],
    },
  ],
});

describe("path boundaries accept folders and globs", () => {
  const at = (filename: string, allowPaths: readonly string[]): boolean =>
    isAllowedRelativePath({ filename, cwd: "/repo" }, allowPaths);

  it("matches the README's `src/core/schemas/**` the same as the bare folder", () => {
    for (const entry of ["src/core/schemas", "src/core/schemas/", "src/core/schemas/**", "src/core/schemas/**/*"]) {
      expect(at("src/core/schemas/user.ts", [entry]), entry).toBe(true);
      expect(at("src/core/schemas/ids/user.ts", [entry]), entry).toBe(true);
      expect(at("src/core/schemas-old/user.ts", [entry]), entry).toBe(false);
      expect(at("src/features/user.ts", [entry]), entry).toBe(false);
    }
  });

  it("matches a glob in the middle of the path", () => {
    expect(at("packages/shared/src/schemas/user.ts", ["packages/*/src/schemas/**"])).toBe(true);
    expect(at("packages/shared/src/user.ts", ["packages/*/src/schemas/**"])).toBe(false);
    expect(at("src/core/dom/../../features/page.ts", ["src/core/dom/**"])).toBe(false);
  });

  it("reads a route folder such as `[slug]` as its name, not as a character class", () => {
    for (const entry of ["src/app/[slug]/schemas", "src/app/[slug]/schemas/**", "src/app/*/schemas"]) {
      expect(at("src/app/[slug]/schemas/a.ts", [entry]), entry).toBe(true);
    }
    expect(at("src/app/s/schemas/a.ts", ["src/app/[slug]/schemas/**"])).toBe(false);
  });

  it("lifts no-type-predicates in the files `paths.schemaBoundary` names, in real oxlint", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "ck-boundary-")));
    try {
      const code = "export const isName = (value: unknown): value is string => check(value);\n";
      for (const folder of ["src/core/schemas", "src/features"]) {
        mkdirSync(join(dir, folder), { recursive: true });
        writeFileSync(join(dir, folder, "name.ts"), code, "utf8");
      }
      writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages: []\n", "utf8");
      const config = defineCodingKitConfig({
        runtime: ["node"],
        style: "plain",
        paths: { schemaBoundary: ["src/core/schemas/**"] },
      });
      const cfg = join(dir, "boundary.oxlintrc.json");
      const rule = "coding-kit/no-type-predicates";
      writeFileSync(
        cfg,
        JSON.stringify({ plugins: [], jsPlugins: [pluginEntry], rules: { [rule]: config.rules?.[rule] } }),
        "utf8",
      );
      expect(runOxlintJson(cfg, ["src/core/schemas/name.ts"], dir)).toEqual([]);
      expect(runOxlintJson(cfg, ["src/features/name.ts"], dir)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const JOURNEY = "/repo/e2e/journeys/orders.e2e.test.ts";
const MOCKED = [{ messageId: "mockedApi" }];

// A real server cannot be told to drop a connection or answer 503, so a journey may inject the fault.
tsTester.run("no-mocked-api-in-journeys (fault injection)", getRule("no-mocked-api-in-journeys"), {
  valid: [
    { filename: JOURNEY, code: 'await page.route("**/api/orders", (route) => route.abort("internetdisconnected"));' },
    {
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", (route) => route.fulfill({ status: 503, json: {} }));',
    },
    {
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", async (route) => { if (failing) { await route.abort(); return; } await route.continue(); });',
    },
    {
      // The real server answered; the journey changes only part of its answer.
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), late: true } }); });',
    },
    {
      filename: JOURNEY,
      code: 'const offline = (route) => route.abort(); await page.route("**/api/orders", offline);',
    },
    {
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", async (route) => { const response = await route.fetch(); const { items } = await response.json(); await route.fulfill({ response, json: { items: items.slice(1) } }); });',
    },
    {
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", async (route) => { const response = await route.fetch(); await route.fulfill({ response, status: 500, json: { error: "down" } }); });',
    },
  ],
  invalid: [
    { filename: JOURNEY, code: 'await page.route("**/api/orders", (route) => route.fulfill());', errors: MOCKED },
    {
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", (route) => route.fulfill({ status: 200, json: [] }));',
      errors: MOCKED,
    },
    {
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", (route) => route.fulfill({ status, json: [] }));',
      errors: MOCKED,
    },
    {
      // One faked success is enough, whatever the other branch does.
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", (route) => failing ? route.abort() : route.fulfill({ json: [] }));',
      errors: MOCKED,
    },
    {
      // A spread may set or replace the status.
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", (route) => route.fulfill({ status: 503, ...answer }));',
      errors: MOCKED,
    },
    {
      // `response` built by the test never reached the server.
      filename: JOURNEY,
      code: 'await page.route("**/api/orders", (route) => route.fulfill({ response: fake }));',
      errors: MOCKED,
    },
    ...[
      // The body or the status the journey sees is the test's own, not the server's.
      "const response = await route.fetch(); await route.fulfill({ response, json: { paid: true } });",
      "const response = await route.fetch(); await route.fulfill({ response, body: JSON.stringify({ paid: true }) });",
      'const response = await route.fetch(); await route.fulfill({ response, path: "orders.json" });',
      "const response = await route.fetch(); await route.fulfill({ response, status: 200 });",
      // `route` leaves the handler's sight, so another call may fulfill it.
      "const r = route; if (x) { await route.abort(); return; } await r.fulfill({ status: 200, json: {} });",
      "if (x) { await route.abort(); return; } await mockIt({ route });",
      "if (x) { await route.abort(); return; } await mockIt(route);",
    ].map((body) => ({
      filename: JOURNEY,
      code: `await page.route("**/api/orders", async (route) => { ${body} });`,
      errors: MOCKED,
    })),
  ],
});

// Playwright runs these callbacks in the page, where the test process's globals do not exist.
tsTester.run("no-leaky-test-globals (browser callbacks)", getRule("no-leaky-test-globals"), {
  valid: [
    "await page.evaluate(() => { window.layoutShift = 0; });",
    "await page.addInitScript(() => { new PerformanceObserver(() => { window.layoutShift += 1; }).observe({}); });",
    "await page.waitForFunction(() => { globalThis.ready = true; return true; });",
    "await page.locator('main').evaluateAll(() => { delete window.layoutShift; });",
  ],
  invalid: [
    {
      code: "test('a', async () => { await page.evaluate(() => { process.env.API_URL = 'x'; }); });",
      errors: [{ messageId: "leakyGlobal", data: { target: "process.env" } }],
    },
    {
      code: "test('a', async () => { await run(() => { window.layoutShift = 0; }); });",
      errors: [{ messageId: "leakyGlobal", data: { target: "window" } }],
    },
    {
      code: "test('a', async () => { await page.evaluate(window.layoutShift = 0); });",
      errors: [{ messageId: "leakyGlobal", data: { target: "window" } }],
    },
  ],
});

// The name or ID of a secret is what an operator needs in a log; the value still never belongs there.
tsTester.run("no-sensitive-output (fields that describe a secret)", getRule("no-sensitive-output"), {
  valid: [
    "console.log(`Loaded ${secret.secret_name} into ${secret.store_id}.`);",
    "console.log({ expires: token.expiresAt, id: credential.keyId });",
  ],
  invalid: [
    { code: "console.log(secret.raw);", errors: [{ messageId: "sensitiveValue" }] },
    { code: "console.log(credentials.signing_key);", errors: [{ messageId: "sensitiveValue" }] },
    { code: "console.log(session.token);", errors: [{ messageId: "sensitiveValue" }] },
    // A code, a link, a header or a hash made from a secret often is the secret.
    ...[
      "credentials.databaseUrl",
      "credentials.authCode",
      "credentials.authHeader",
      "token.magicUrl",
      "user.password.passwordHash",
    ].map((value) => ({ code: `console.log(${value});`, errors: [{ messageId: "sensitiveValue" }] })),
  ],
});

// Outside an Effect, promises meet as promises: a test starts several with `runPromise`, an SDK call returns them.
tsTester.run("effect-error-channel (Promise.all outside an Effect)", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect"; import { it } from "vitest"; it("counts once", async () => { await Promise.all([Effect.runPromise(claim), Effect.runPromise(claim)]); });',
    'import { Effect } from "effect"; const seedAll = async () => Promise.all(seeds.map(seed));',
    'import { Effect } from "effect"; const both = Effect.tryPromise({ try: () => Promise.all([f(), g()]), catch: (cause) => new Failed({ cause }) });',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect"; import { it } from "vitest"; it("x", async () => { await Effect.runPromise(Effect.gen(function* () { const all = Promise.all([a, b]); })); });',
      errors: [{ messageId: "promiseConcurrencyInEffect", data: { method: "all" } }],
    },
    {
      code: 'import { Effect } from "effect"; const both = Effect.callback((resume) => { Promise.all([f(), g()]).then(done, fail); });',
      errors: [{ messageId: "promiseConcurrencyInEffect", data: { method: "all" } }],
    },
  ],
});

const tsxTester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });
const EFFECT = 'import { Effect } from "effect"; ';
const inGen = (body: string): string => `${EFFECT}const p = Effect.gen(function* () { ${body} });`;

// TanStack infers each option from the ones above it, so a wrong order loses the type:
// `sortRules` in @tanstack/eslint-plugin-router's create-route-property-order.
tsTester.run("create-route-property-order (TanStack's own order)", getRule("create-route-property-order"), {
  valid: [
    'createFileRoute("/u")({ params: p, validateSearch: v, search: s, loaderDeps: d, context: c, beforeLoad: b, loader: l, head: h });',
    'createFileRoute("/u")({ validateSearch: v, params: p, ssr: false, loaderDeps: d, context: c });',
    'createFileRoute("/u")({ component: C, loader: l, onLeave: o, onEnter: e, scripts: s, head: h });',
  ],
  invalid: [
    {
      code: 'createFileRoute("/u")({ beforeLoad: b, context: c });',
      errors: [{ messageId: "outOfOrder", data: { current: "context", previous: "beforeLoad" } }],
    },
    {
      code: 'createFileRoute("/u")({ beforeLoad: b, loaderDeps: d });',
      errors: [{ messageId: "outOfOrder", data: { current: "loaderDeps", previous: "beforeLoad" } }],
    },
    {
      code: 'createFileRoute("/u")({ head: h, loader: l });',
      errors: [{ messageId: "outOfOrder", data: { current: "loader", previous: "head" } }],
    },
  ],
});

// A round trip per item is the cost: a loop that sends nothing has none to save. Queue workers, polling and paging
// wait for the round before, so they have no list to batch.
tsTester.run("effect-error-channel (loops that must wait)", getRule("effect-error-channel"), {
  valid: [
    inGen("while (true) { const job = yield* Queue.take(jobs); yield* run(job); }"),
    inGen("for (;;) { yield* Effect.log('tick'); yield* Effect.sleep('1 second'); }"),
    inGen("for (const id of ids) { yield* load(id); }"),
    inGen("for (const id of ids) { yield* Effect.logInfo(cache.users.get(id)); }"),
    inGen(
      "while (true) { const page = yield* db.select().from(t).limit(9); if (page.next === null) break; at = page.next; }",
    ),
    inGen("do { yield* poll(); } while (!done);"),
    inGen("for (const item of items) { yield* Console.log(item.title); yield* Effect.logInfo('sent'); }"),
    inGen("for (const host of hosts) { const hit = yield* http.get(host); if (hit) return hit; }"),
    inGen("for (const host of hosts) { if (yield* http.get(host)) { found = host; break; } }"),
    inGen(
      "scan: for (const h of hosts) { const open = yield* http.get(h); for (const p of open) { if (p.ok) break scan; } }",
    ),
  ],
  invalid: [
    { code: inGen("for (const id of ids) { yield* http.get(id); }"), errors: [{ messageId: "yieldInLoop" }] },
    {
      code: inGen("for (const id of ids) { yield* db.query.users.findFirst({ where: { id } }); }"),
      errors: [{ messageId: "yieldInLoop" }],
    },
    {
      code: inGen("for (let i = 0; i < ids.length; i += 1) { yield* db.select().from(t).where(eq(t.id, ids[i])); }"),
      errors: [{ messageId: "yieldInLoop" }],
    },
    {
      // The `return` belongs to the callback, so the loop still visits every item.
      code: inGen(
        "for (const id of ids) { const row = yield* http.get(id); names.push(row.map((r) => { return r.name; })); }",
      ),
      errors: [{ messageId: "yieldInLoop" }],
    },
    ...[
      // Failing on a bad item is what `Effect.forEach` does too.
      "for (const id of ids) { const user = yield* http.get(id); if (!user) return yield* Effect.fail(new NotFound({ id })); }",
      "for (const id of ids) { const user = yield* http.get(id); if (!user) return yield* new NotFound({ id }); }",
      // The `break` ends the `switch` or the inner loop, not this one.
      "for (const e of events) { switch (e.kind) { case 'a': yield* http.get(e); break; default: skip(e); } }",
      "for (const o of orders) { yield* http.get(o); for (const l of o.lines) { if (l.bad) break; } }",
    ].map((loop) => ({ code: inGen(loop), errors: [{ messageId: "yieldInLoop" }] })),
    {
      code: inGen("while (true) { for (const id of yield* Queue.takeAll(q)) { yield* http.get(id); } }"),
      errors: [{ messageId: "yieldInLoop" }],
    },
  ],
});

tsTester.run("no-module-state (constants and per-request stores)", getRule("no-module-state"), {
  valid: [
    "const requestStore = new AsyncLocalStorage();",
    'const LAUNCH = new Date("2026-01-01T00:00:00Z");',
    "const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);",
    "const startedAt = new Date();",
    'export const LIMITS = new Set(["a", "b"]);',
    // One client for the whole server is what a pool is for.
    "const db = new Pool({ max: 5 });",
    // Made once, and then the same for everybody.
    "let keys; export async function getKeys(url) { keys ??= await load(url); return keys; }",
    // The program sets itself up.
    "let auth; export function setAuth(next) { auth = next; }",
    // An entry per route, not per caller.
    "const routes = new Map(); export function route(path, handler) { routes.set(path, handler); }",
    // Bounded.
    "const seen = new Set(); export function mark(userId) { if (seen.size > 1000) seen.clear(); seen.add(userId); }",
  ],
  invalid: [
    {
      code: "let currentUser; export async function handler(req) { currentUser = await load(req); return page(); }",
      errors: [{ messageId: "callData", data: { name: "currentUser" } }],
    },
    {
      code: "export async function handler(req) { globalThis.session = await load(req); return page(); }",
      errors: [{ messageId: "callData", data: { name: "globalThis.session" } }],
    },
    {
      code: "const seen = new Set(); export function mark(userId) { seen.add(userId); }",
      errors: [{ messageId: "grows", data: { name: "seen" } }],
    },
    { code: "const queryClient = new QueryClient();", errors: [{ messageId: "queryClient" }] },
  ],
});

describe("no-module-state per stack", () => {
  const optionsOf = (stack: Partial<Parameters<typeof defineCodingKitConfig>[0]>): unknown =>
    defineCodingKitConfig({ runtime: ["browser"], style: "plain", ...stack }).rules?.["coding-kit/no-module-state"];

  it("is off in a browser-only app, whose module state no other user shares", () => {
    expect(optionsOf({ frontend: "react" })).toBeUndefined();
  });

  it("follows each package's own runtime, and the config check knows why", () => {
    const inPackages = (root: "browser" | "node", unit: "browser" | "node"): unknown => {
      const config = defineCodingKitConfig({
        runtime: [root],
        style: "plain",
        packages: { "apps/x": { runtime: [unit] } },
      });
      expect(checkEffectiveConfig(structuredClone(config)).violations).toEqual([]);
      const own = config.overrides?.find((entry) => entry.files.some((glob) => glob.startsWith("apps/x/")));
      return own?.rules?.["coding-kit/no-module-state"];
    };
    expect(inPackages("node", "browser")).toBe("off");
    expect(inPackages("browser", "node")).toBe("error");
  });

  it("is on where a server renders the app", () => {
    expect(optionsOf({ framework: "tanstack-start" })).toBe("error");
    // A server-rendered app may import the library.
    expect(optionsOf({ frontend: "react", kind: "library" })).toBe("error");
    expect(optionsOf({ runtime: ["node", "browser"], frontend: "react" })).toBe("error");
  });
});

tsxTester.run("react-no-leaked-render (booleans and chains)", getRule("react-no-leaked-render"), {
  valid: [
    "const el = <div>{hasTotal && <Total />}</div>;",
    "const el = <div>{showBalance && <Balance />}</div>;",
    "const el = <div>{isInCount && needsAmount && <Amount />}</div>;",
    "const el = <div>{user && items.length > 0 && <List />}</div>;",
    // A prop value is not rendered, so no `0` shows.
    "const el = <Button disabled={!ready && selected.length && saving} />;",
  ],
  invalid: [
    {
      code: "const el = <div>{user && items.length && <List />}</div>;",
      errors: [{ messageId: "leakedZero", data: { expr: "items.length" } }],
    },
    {
      code: "const el = <div>{items.length && user && <List />}</div>;",
      errors: [{ messageId: "leakedZero", data: { expr: "items.length" } }],
    },
    {
      code: "const el = <div>{Number(input) && <List />}</div>;",
      errors: [{ messageId: "leakedZero", data: { expr: "Number(input)" } }],
    },
    { code: "const el = <div>{issueCount && <List />}</div>;", errors: [{ messageId: "leakedZero" }] },
    { code: "const el = <Panel footer={issueCount && <Total />} />;", errors: [{ messageId: "leakedZero" }] },
  ],
});

// `useId()` returns a new value per mount, so it breaks a skip link and a URL such as /#pricing. An ID in a component
// that a page shows once clashes with nothing; one in a list clashes with its neighbor.
tsxTester.run(
  "no-static-element-id (elements shown once, SVG definitions and lists)",
  getRule("no-static-element-id"),
  {
    valid: [
      'const el = <main id="main-content" />;',
      'const el = <section id="pricing" />;',
      'const el = <h2 id="refunds">Refunds</h2>;',
      'const el = <FormattedMessage id="home.title" />;',
      'const el = <Form.Field id="email" />;',
      'const el = <input id="email" />;',
      'const el = <div role="dialog" aria-labelledby="title"><h2 id="title">Delete?</h2></div>;',
    ],
    invalid: [
      {
        // Two inline SVGs with one gradient ID: hiding the first unpaints the second.
        code: 'const GoogleIcon = () => <linearGradient id="g" />;',
        errors: [{ messageId: "staticId" }],
      },
      {
        // Each label focuses the first row's input.
        code: 'const el = rows.map((row) => <li key={row.id}><label htmlFor="qty">Qty</label><input id="qty" /></li>);',
        errors: [{ messageId: "staticId" }],
      },
    ],
  },
);

const HONO = 'import { Hono } from "hono"; import { cors } from "hono/cors"; ';
const REFLECTED = [{ messageId: "wildcardCorsCredentials" }];

// Browsers refuse `*` with credentials but accept an echoed origin, so the echo is the exploitable one.
tsTester.run("hono-security-and-rpc (reflected origin)", getRule("hono-security-and-rpc"), {
  valid: [
    `${HONO}app.use(cors({ origin: (o) => o }));`,
    `${HONO}app.use(cors({ ...options, credentials: true }));`,
    `${HONO}app.use(cors({ origin: (o) => (allowed.has(o) ? o : null), credentials: true }));`,
    `${HONO}app.use(cors({ origin: (o) => { if (!allowed.has(o)) return null; return o; }, credentials: true }));`,
  ],
  invalid: [
    { code: `${HONO}app.use(cors({ origin: (o) => o, credentials: true }));`, errors: REFLECTED },
    { code: `${HONO}app.use(cors({ origin: (o, c) => { return o; }, credentials: true }));`, errors: REFLECTED },
    { code: `${HONO}app.use(cors({ origin: (o) => o || "*", credentials: true }));`, errors: REFLECTED },
    { code: `${HONO}const echo = (o) => o; app.use(cors({ origin: echo, credentials: true }));`, errors: REFLECTED },
    { code: `${HONO}app.use(cors({ origin: ["*"], credentials: true }));`, errors: REFLECTED },
    // Left out, `origin` is `*`.
    { code: `${HONO}app.use(cors({ credentials: true }));`, errors: REFLECTED },
    { code: `${HONO}app.use(cors({ origin: () => "*", credentials: true }));`, errors: REFLECTED },
  ],
});

// Drizzle drops undefined conditions: `and(undefined, undefined)` sends `delete from "users"` with no WHERE.
tsTester.run("drizzle-write-needs-where (conditions that can all vanish)", getRule("drizzle-write-needs-where"), {
  valid: [
    "db.delete(users).where(and(eq(users.id, id), org ? eq(users.org, org) : undefined));",
    "db.delete(users).where(org ? eq(users.org, org) : eq(users.id, id));",
    "db.delete(users).where(and(...conditions));",
    "db.update(users).set({ name }).where(or(eq(users.id, id), org && eq(users.org, org)));",
    "const where = eq(users.id, id); db.delete(users).where(where);",
    // The code already handles the missing condition.
    ...[
      "if (!where) return; await db.delete(users).where(where);",
      "if (where === undefined) throw new Error('no filter'); await db.delete(users).where(where);",
      "if (where) { await db.delete(users).where(where); }",
      "return where ? db.delete(users).where(where) : 0;",
      "if (!where) return; await db.transaction(async (tx) => { await tx.delete(users).where(where); });",
    ].map((body) => `async function f() { const where = id ? eq(users.id, id) : undefined; ${body} }`),
  ],
  invalid: [
    {
      code: "db.delete(users).where(and(a ? eq(users.a, a) : undefined, b ? eq(users.b, b) : undefined));",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
    {
      code: "db.update(users).set({ name }).where(id ? eq(users.id, id) : undefined);",
      errors: [{ messageId: "updateMissingWhere" }],
    },
    {
      code: "db.delete(users).where(and(id && eq(users.id, id)));",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
    {
      code: "const where = or(a ? eq(users.a, a) : undefined); db.delete(users).where(where);",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
    { code: "db.delete(users).where(and());", errors: [{ messageId: "deleteMissingWhere" }] },
    { code: "db.delete(users).where(filter ?? undefined);", errors: [{ messageId: "deleteMissingWhere" }] },
    {
      // This check does not stop the write.
      code: "const where = id ? eq(users.id, id) : undefined; if (where) log(where); db.delete(users).where(where);",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
  ],
});
