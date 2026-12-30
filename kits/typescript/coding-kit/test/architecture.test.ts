import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type ArchitecturePolicy, checkArchitecture } from "../src/architecture/index.ts";

let cwd = "";
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "coding-kit-architecture-"));
  execFileSync("git", ["init", "-q"], { cwd });
});
afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

const BASE = {
  "tsconfig.json": '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  "src/main.ts": 'import "./features/orders/index.ts";\nimport "./features/billing/index.ts";',
  "src/platform/log.ts": "export const log = 1;",
  "src/features/orders/index.ts": 'export * from "./internal/order.ts";\nimport "../../platform/log.ts";',
  "src/features/orders/internal/order.ts": "export const order = 1;",
  "src/features/billing/index.ts": "export const charge = 1;",
  "src/features/billing/internal/ledger.ts": "export const ledger = 1;",
};
const POLICY = { modules: ["src/features/*"], roots: ["src/main.ts"] };

function check(files: Readonly<Record<string, string>>, policy: Partial<ArchitecturePolicy> = {}): string[] {
  for (const [file, code] of Object.entries({ ...BASE, ...files })) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), code);
  }
  return checkArchitecture({ cwd, ...POLICY, ...policy });
}
const ORDERS_TO_BILLING =
  "src/features/orders may not import src/features/billing: move what both need to shared code, or add an edge that says why";

describe("checkArchitecture", () => {
  it("accepts modules that import themselves and shared code, and a root that imports them all", () => {
    expect(check({})).toEqual([]);
  });

  it.each([
    ["a relative path", 'import "../../billing/index.ts";'],
    ["a longer relative path", 'import "./../../billing/index.ts";'],
    ["a tsconfig alias", 'import "@/features/billing/index.ts";'],
    ["no extension", 'import "@/features/billing";'],
    [".js for a .ts file", 'import "../../billing/index.js";'],
    ["a type import", 'import type { A } from "@/features/billing/index.ts";'],
    ["a type in place", 'type A = import("@/features/billing/index.ts").A;'],
    ["a dynamic import", 'await import("@/features/billing/index.ts");'],
    ["import = require()", 'import a = require("../../billing/index.ts");'],
    ["require()", 'const a = require("../../billing/index.ts");'],
    ["require.resolve()", 'const a = require.resolve("../../billing/index.ts");'],
    ["a template with nothing in it", "await import(`../../billing/index.ts`);"],
    ["a re-export", 'export { charge } from "@/features/billing/index.ts";'],
    ["a path in two parts", 'await import("../../" + "billing/index.ts");'],
    ["a path with a cast", 'await import("../../billing/index.ts" as string);'],
    ["a path in brackets", 'await import(("../../billing/index.ts") satisfies string);'],
    ["a path in a const", 'await import(path); const path = "../../billing/index.ts";'],
    ["parts of a path in consts", 'const up = "../.."; await import(`${up}/${"billing"}/index.ts`);'],
    ["a require() of a const", 'const path = "../../billing/index.ts"; require(path);'],
  ])("reports a module that imports another through %s", (_, code) => {
    expect(check({ "src/features/orders/deep/a.ts": `\n${code}` })).toEqual([
      `src/features/orders/deep/a.ts:2: ${ORDERS_TO_BILLING}`,
    ]);
  });

  it("says so when it can't read a file, whose imports it would miss", () => {
    const problems = check({ "src/features/orders/broken.ts": 'const a = ;\nimport "../billing/index.ts";' });
    expect(problems.join("\n")).toMatch(/^src\/features\/orders\/broken\.ts: can't read it: /m);
  });

  it("takes a file right in the folder of the roots for a root", () => {
    const files = { "src/routes/index.ts": 'import "../features/billing/index.ts";' };
    expect(check(files, { roots: ["src/main.ts", "src/routes/*"] })).toEqual([]);
  });

  it("asks a package's `exports` for each path in it", () => {
    const manifest = (exports: unknown): Readonly<Record<string, string>> => ({
      "packages/auth/package.json": JSON.stringify({ name: "@acme/auth", exports }),
      "packages/auth/src/index.ts": "export const auth = 1;",
      "packages/web/package.json": JSON.stringify({ name: "@acme/web" }),
    });
    const importing = (exports: unknown, specifier: string): string[] =>
      check(
        { ...manifest(exports), "packages/web/src/a.ts": `import "${specifier}";` },
        {
          modules: ["packages/*"],
          roots: [],
          edges: [{ from: "packages/web", to: "packages/auth", why: "Pages ask who is signed in." }],
        },
      ).filter((problem) => problem.includes("through its"));
    const paths = {
      ".": "./src/index.ts",
      "./client": "./src/client.ts",
      "./ui/*": "./src/ui/*.ts",
      "./ui/internal/*": null,
    };
    for (const specifier of ["@acme/auth", "@acme/auth/client", "@acme/auth/ui/button"]) {
      expect(importing(paths, specifier), specifier).toEqual([]);
    }
    for (const specifier of ["@acme/auth/src/internal/secret", "@acme/auth/ui/internal/a", "@acme/auth/clients"]) {
      expect(importing(paths, specifier), specifier).toHaveLength(1);
    }
    for (const exports of ["./src/index.ts", { import: "./src/index.ts" }, ["./src/index.ts"]]) {
      expect(importing(exports, "@acme/auth")).toEqual([]);
      expect(importing(exports, "@acme/auth/src/internal/secret")).toHaveLength(1);
    }
  });

  it("reads JavaScript too", () => {
    expect(check({ "src/features/orders/a.mjs": 'import "../billing/index.ts";' })).toEqual([
      `src/features/orders/a.mjs:1: ${ORDERS_TO_BILLING}`,
    ]);
  });

  it("reports an alias that it can't follow, and no package that isn't installed", () => {
    expect(
      check({ "src/features/orders/a.ts": 'import "~/features/billing";\nimport "hono";\nimport "node:fs";' }),
    ).toEqual([`src/features/orders/a.ts:1: can't find "~/features/billing": add its path to tsconfig.json`]);
  });

  it("reads no path that only the running program knows", () => {
    const code = [
      'let path = "../billing/index.ts";',
      "path = pick();",
      "await import(path);",
      'const a = () => { const name = "../billing/index.ts"; return name; };',
      "const b = (name = pick()) => { const own = name; return import(own); };",
      "await import(`../${pick()}/index.ts`);",
      "const loop = loop + 1; await import(loop);",
    ].join("\n");
    expect(check({ "src/features/orders/a.ts": code })).toEqual([]);
  });

  it.each([
    ["a parameter", "const load = ({ path }) => import(path);"],
    ["a parameter with a default", "const load = ({ file: path = pick() } = {}) => import(path);"],
    ["a list", "const load = ([, path]) => import(path);"],
    ["the rest", "const load = (...path) => import(path);"],
    ["a variable", "const load = () => { const { path } = pick(); return import(path); };"],
    ["the rest of a variable", "const load = () => { const { a, ...path } = pick(); return import(path); };"],
    ["a loop", "for (const { path } of pick()) await import(path);"],
    ["a catch", "try { run(); } catch ({ path }) { await import(path); }"],
  ])("takes no const of the file for a name that %s has too", (_, load) => {
    const own = 'const show = () => { const path = "../billing/index.ts"; return path; };';
    expect(check({ "src/features/orders/a.ts": `${own}\n${load}` })).toEqual([]);
    expect(check({ "src/features/orders/a.ts": `${load}\n${own}` })).toEqual([]);
  });

  it("asks no path for the modules that SvelteKit makes", () => {
    const own = ["$app/navigation", "$app/state", "$env/static/private", "$service-worker"];
    const code = [...own, "$lib/log.ts", "$apps/log.ts"].map((name) => `import "${name}";`).join("\n");
    expect(check({ "src/features/orders/a.ts": code })).toEqual([
      `src/features/orders/a.ts:5: can't find "$lib/log.ts": add its path to tsconfig.json`,
      `src/features/orders/a.ts:6: can't find "$apps/log.ts": add its path to tsconfig.json`,
    ]);
  });

  it("names the line of each import, also when a return type is read after the body", () => {
    const code = 'function a():\n  import("@/features/billing").A {\n  return import("../billing/index.ts");\n}';
    expect(check({ "src/features/orders/a.ts": code })).toEqual([
      `src/features/orders/a.ts:2: ${ORDERS_TO_BILLING}`,
      `src/features/orders/a.ts:3: ${ORDERS_TO_BILLING}`,
    ]);
  });

  it("ignores an import in a comment or a string", () => {
    expect(
      check({
        "src/features/orders/a.ts": `// import "../billing/index.ts";\nconst a = 'import "../billing/index.ts"';`,
      }),
    ).toEqual([]);
  });

  it("accepts an import with an edge, and reports an edge that says nothing or that nothing uses", () => {
    const edge = { from: "src/features/orders", to: "src/features/billing", why: "An order holds funds first." };
    const files = { "src/features/orders/a.ts": 'import "../billing/index.ts";' };
    expect(check(files, { edges: [edge] })).toEqual([]);
    expect(check(files, { edges: [{ ...edge, why: " " }] })).toEqual([
      "the edge from src/features/orders to src/features/billing doesn't say why",
    ]);
    rmSync(join(cwd, "src/features/orders/a.ts"));
    expect(check({}, { edges: [edge] })).toEqual([
      "nothing uses the edge from src/features/orders to src/features/billing: remove it",
    ]);
  });

  it("reports shared code that imports a module, since every module could reach it through there", () => {
    expect(check({ "src/platform/bus.ts": 'import "@/features/billing/index.ts";' })).toEqual([
      "src/platform/bus.ts:1: shared code may not import the module src/features/billing: pass in what it needs, or move this file into a module",
    ]);
  });

  it("reports a way into a module past its entry file, also from a root", () => {
    expect(check({ "src/main.ts": 'import "@/features/billing/internal/ledger.ts";' })).toEqual([
      'src/main.ts:1: import src/features/billing through its index.ts, and not "@/features/billing/internal/ledger.ts"',
    ]);
    expect(
      check(
        { "src/main.ts": 'import "@/features/billing/api.ts";', "src/features/billing/api.ts": "" },
        { entries: ["api.ts"] },
      ),
    ).toEqual([]);
  });

  it("opens every file of a module with no entry files", () => {
    expect(check({ "src/main.ts": 'import "@/features/billing/internal/ledger.ts";' }, { entries: [] })).toEqual([]);
  });

  it("reads workspace packages by name, without a build", () => {
    const files = {
      "packages/auth/package.json": '{ "name": "@acme/auth", "exports": { ".": "./dist/index.js" } }',
      "packages/mail/package.json": '{ "name": "@acme/mail" }',
      "packages/mail/src/a.ts": 'import "@acme/auth";',
      "apps/web/a.ts": 'import "@acme/auth";\nimport "@acme/mail/src/a";',
    };
    const policy = { modules: ["packages/*"], roots: ["apps/*", "src/main.ts"] };
    expect(check(files, policy)).toEqual([
      'apps/web/a.ts:2: import packages/mail through its index.ts, and not "@acme/mail/src/a"',
      "packages/mail/src/a.ts:1: packages/mail may not import packages/auth: move what both need to shared code, or add an edge that says why",
    ]);
  });

  it("reports a pattern that matches nothing, which would hold nothing", () => {
    expect(check({}, { modules: ["src/feature/*"] })).toEqual([
      '"src/feature/*" matches no file: correct it, or remove it from the policy',
    ]);
  });

  it("reads files that git doesn't track yet, and none that it ignores", () => {
    const files = { ".gitignore": "gen/\n", "src/platform/gen/a.ts": 'import "@/features/billing/index.ts";' };
    expect(check(files)).toEqual([]);
  });
});
