import { readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { RULE_PRECHECKS } from "../../src/plugin/fast.ts";
import { createTester, getRule } from "./rule-tester.ts";
import { variants } from "./variants.ts";

// `createTester()` runs each rule without its precheck on the variants of every invalid case that the precheck skips.
describe("the variants that every precheck is tested on", () => {
  it("writes the same code with escapes, comments and spaces", () => {
    expect(variants('import cp from "cp"; cp.exec(`ls ${dir}`);', "ts")).toStrictEqual([
      String.raw`import cp from "\x63\x70"; cp.exec(${"`"}\x6c\x73 ${"${dir}`"});`,
      String.raw`import cp from "\u0063\u0070"; cp.exec(${"`"}\u006c\u0073 ${"${dir}`"});`,
      String.raw`import cp from "\u{63}\u{70}"; cp.exec(${"`"}\u{6c}\u{73} ${"${dir}`"});`,
      String.raw`import cp from "\c\p"; cp.exec(${"`"}\l\s\ ${"${dir}`"});`,
      'import cp from "c\\\np"; cp.exec(`ls\\\n ${dir}\\\n`);',
      String.raw`import \u0063p from "cp"; \u0063p.\u0065xec(${"`ls ${"}\u0064ir${"}`"});`,
      'import  /**/ cp /**/  from  /**/ "cp" /**/ ;  /**/ cp /**/ . /**/ exec /**/ (`ls ${ /**/ dir /**/ }`);',
      'import   cp   from   "cp"  ;   cp  .  exec  (`ls ${  dir  }`);',
    ]);
  });

  it("puts strings together from two parts, and writes octal escapes", () => {
    expect(variants('const cp = require("cp"); run({ "a b": cp["exec"] });', "ts")).toStrictEqual(
      expect.arrayContaining([
        String.raw`const cp = require("\143\160"); run({ "\141 \142": cp["\145\170\145\143"] });`,
        'const cp = require(("c" + "p")); run({ "a b": cp[("ex" + "ec")] });',
        'const cp = require((`${"c"}${"p"}`)); run({ "a b": cp[(`${"ex"}${"ec"}`)] });',
        'const part0 = "c"; const part1 = "ex"; const cp = require((part0 + "p")); run({ "a b": cp[(part1 + "ec")] });',
      ]),
    );
  });

  it.each([
    ["<img", 'const a = <img src="a.png" />;'],
    ["disabled=", "const a = <button disabled={isPending} />;"],
    ["style=", "const a = <p style={{ top: 1 }} />;"],
    ["it(", 'it("works", () => {});'],
    ["child_process", 'import { exec } from "child_process";'],
    ["chmodSync", 'fs["chmodSync"](path, 0o777);'],
    ["Date", "new Date(text);"],
  ])("show that a search for %j alone misses code", (needle, code) => {
    expect(code).toContain(needle);
    expect(variants(code, "tsx").some((variant) => !variant.includes(needle))).toBe(true);
  });
});

const tester = createTester("tsx");

tester.run("no-weak-crypto (a module with an escape in its name)", getRule("no-weak-crypto"), {
  valid: [],
  invalid: [
    String.raw`import { createCipher } from "node:crypt\x6f"; createCipher("aes192", password);`,
    String.raw`import { createCipher } from "node:crypt\u006f"; createCipher("aes192", password);`,
    String.raw`import { createCipher } from "node:cr\ypto"; createCipher("aes192", password);`,
    'import { createCipher } from "node:cry\\\npto"; createCipher("aes192", password);',
    {
      // TypeScript refuses an octal escape, and a script in JavaScript doesn't.
      code: String.raw`const { createCipher } = require("node:crypt\157"); createCipher("aes192", password);`,
      filename: "file.cjs",
      languageOptions: { sourceType: "commonjs" as const, parserOptions: { lang: "js" as const } },
    },
  ].map((given) => ({
    ...(typeof given === "string" ? { code: given } : given),
    errors: [{ messageId: "deprecatedCreateCipher" }],
  })),
});

tester.run("no-weak-crypto (a version put together from parts)", getRule("no-weak-crypto"), {
  valid: ['connect({ minVersion: "TLS" + "v1.3" });'],
  invalid: [
    'connect({ minVersion: "TLS" + "v1.1" });',
    "const v = '1'; connect({ minVersion: `TLSv${v}` });",
    'import tls from "node:tls"; tls.DEFAULT_MIN_VERSION = "TLS" + "v1.1";',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("safe-file-mode (a method with an escape in its name)", getRule("safe-file-mode"), {
  valid: [],
  invalid: [
    String.raw`import fs from "node:fs"; fs["ch\x6dodSync"](path, 0o777);`,
    String.raw`import fs from "node:fs"; fs["ch\modSync"](path, 0o777);`,
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-raw-html-sinks (a property with an escape in its name)", getRule("no-raw-html-sinks"), {
  valid: [],
  invalid: [{ code: String.raw`el["inner\HTML"] = html;`, errors: 1 }],
});

tester.run("drizzle-no-outer-db-in-tx (a method with an escape in its name)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [],
  invalid: [{ code: String.raw`db["trans\action"](async (t) => { await db.insert(items).values(row); });`, errors: 1 }],
});

tester.run("no-zoom-lock (a rule with an escape in it)", getRule("no-zoom-lock"), {
  valid: [],
  invalid: [{ code: String.raw`const tag = <meta name="viewport" content={"maximum\-scale=1"} />;`, errors: 1 }],
});

describe("what a precheck needs before the rule reads a file", () => {
  const reads = (rule: string, text: string, options: readonly unknown[] = []): boolean | undefined =>
    RULE_PRECHECKS[rule]?.(text, "src/app.tsx", options);

  it.each([
    ["require-image-dimensions", "const a = <p>text</p>;"],
    ["no-pending-disabled", "const a = <button onClick={save} />;"],
    ["no-pending-disabled", "const disabled = isPending;"],
    ["no-inline-styles", "const a = <p className={box} />;"],
    ["no-inline-styles", 'const style = "bold";'],
    ["react-no-leaked-render", "const a = <p>{count > 0 ? count : null}</p>;"],
    ["react-no-leaked-render", "const isReady = isOpen && count;"],
    ["no-weak-crypto", 'const description = "the design of a modest address"; digest(description);'],
    ["drizzle-no-outer-db-in-tx", "const context = ctx.text; const txt = extra;"],
    ["no-leaky-test-globals", "globalThis.fetch = load; export const latest = 1;"],
    // A backslash or a joined string alone is no reason to read a file.
    ["no-weak-crypto", String.raw`const row = /^\d+\s\w\/$/; const text = "it\'s\n" + "done\\x63rypto";`],
    // An escape is exact: an upper-case X makes no code of a character.
    ["no-weak-crypto", String.raw`const text = "\X63rypto";`],
  ])("%s skips %j", (rule, text) => {
    expect(reads(rule, text)).toBe(false);
  });

  it.each([
    ["require-image-dimensions", "const a = <\n  img src={src} />;"],
    ["no-pending-disabled", "const a = <button disabled = {isPending} />;"],
    ["no-inline-styles", "const a = <p style = {{ top: 1 }} />;"],
    ["react-no-leaked-render", "const a = <p>{count&&<b />}</p>;"],
    ["no-weak-crypto", 'connect({ minVersion: "TLSv1.1" });'],
    ["no-weak-crypto", 'crypto.subtle.digest("SHA-1", token);'],
    ["no-weak-crypto", 'new Bun.CryptoHasher("md5");'],
    ["no-weak-crypto", "Bun.MD5.hash(token); "],
    ["no-weak-crypto", "new Bun.SHA1();"],
    ["drizzle-no-outer-db-in-tx", "withRetries(async (tx) => {});"],
    ["drizzle-no-outer-db-in-tx", "withRetries(async (trx) => {});"],
    ["drizzle-no-outer-db-in-tx", "db.transaction(async (t) => {});"],
    ["no-leaky-test-globals", 'it("loads", () => {});'],
    ["no-leaky-test-globals", 'test.each([1])("loads", () => {});'],
  ])("%s reads %j", (rule, text) => {
    expect(reads(rule, text)).toBe(true);
  });

  it.each([
    ["no-plain-http", "const rows = load(url);"],
    ["no-host-header-link", "const page = `<a>${name}</a>`;"],
    ["no-public-cache-with-cookie", 'c.header("Vary", "Cookie");'],
    ["no-constant-lookup", "const isLate = age > 3;"],
    ["no-junk-drawer-folders", "export const a = 1;"],
    ["no-write-only-collection", "const rows = [1, 2];"],
    ["no-identical-branches", "if (ready) start();"],
    [
      "no-code-from-input",
      'import { a } from "./a.ts"; import * as b from "b"; import "c"; import type { D } from "d";',
    ],
    ["no-dropped-check", "save(user);"],
    ["no-proto-merge", "target.name = source.name;"],
    ["no-raw-html-answer", "const sender = append(text);"],
    ["no-raw-sql-sinks", "export interface User { readonly id: string }"],
    ["no-stale-write", "seen.set(id, count);"],
    ["require-origin-check", "const site = origin === own;"],
    ["require-token-checks", "const token = read(request);"],
    ["safe-telemetry-keys", "cart.add({ user_id: id });"],
    ["env-only-in-config", "export const port = config.port;"],
    ["structured-logs", 'showDialog("catalog"); login(user);'],
    ["no-dynamic-member-write", "user.name = name;"],
    ["no-sensitive-output", "export const catalog = login(user.password);"],
    ["no-plain-secret-compare", "if (color === chosen) return;"],
    ["no-unfailable-test", "export const items = [1];"],
    ["disable-needs-reason", "// a comment about eslint\nconst a = 1;"],
    ["design-system-footguns", "export class List<Item> { value?: Item }"],
    ["no-raw-colors", "export function first<T>(rows: T[]): T | undefined { return rows[0]; }"],
    ["no-arbitrary-values", 'const a = <p className="w-4" />;'],
    ["no-static-element-id", "function first<T>(rows: T[]): T | undefined { return rows[0]; }"],
    ["no-type-predicates", "export const isOpen = (x: Item): boolean => x.open;"],
    ["prefer-lookup-object", "const a = b;"],
    ["require-openapi-routes", 'app.get("/users", list);'],
    ["schema-table-exports", "const a = 1;"],
    ["database-clock", "db.insert(rows).values(row);"],
    ["no-append-only-writes", "const events = load();"],
  ])("%s skips %j", (rule, text) => {
    expect(reads(rule, text)).toBe(false);
  });

  it("reads each file for a rule that has no words to look for, and says why", () => {
    const readsAll = {
      "deep-module-boundaries": "it reports a file for its place too, whatever is in it",
      "no-mocked-api-in-journeys": "it stops at the name of the file, before it reads it",
      "no-module-state": "any `let` or collection at module scope can hold what a caller sent",
      "no-unconditional-self-recursion": "any function can call itself",
      "require-route-security-test": "it stops at the name of the file, before it reads it",
    };
    const rules = readdirSync(new URL("../../src/plugin/rules/", import.meta.url)).map((file) => file.slice(0, -3));
    expect(rules.filter((rule) => RULE_PRECHECKS[rule] === undefined)).toEqual(Object.keys(readsAll));
  });

  it("knows the options that make a rule look for more", () => {
    const comment = "// why\nconst a = 1;";
    expect(reads("disable-needs-reason", comment, [{ disallowNonDirectiveComments: true }])).toBe(true);
    expect(reads("no-type-predicates", "const isOpen = 1;", [{ disallowIsHelpers: true }])).toBe(true);
    expect(reads("no-plain-secret-compare", "given === seat;", [{ extraSecretNames: ["seat"] }])).toBe(true);
    expect(reads("no-sensitive-output", "track(user);", [{ extraLogCallees: ["telemetry.track"] }])).toBe(true);
    expect(reads("no-raw-colors", 'tw("bg-red-500");', [{ classFunctions: ["tw"] }])).toBe(true);
    expect(reads("no-append-only-writes", "pg`x`;", [{ tables: ["a"], sqlTags: ["pg"] }])).toBe(true);
  });

  it("reads a file that names an opener of the options", () => {
    const text = "withTenant(id, async (scoped) => { await db.insert(items); });";
    expect(reads("drizzle-no-outer-db-in-tx", text)).toBe(false);
    expect(reads("drizzle-no-outer-db-in-tx", text, [{ openers: ["withTenant"] }])).toBe(true);
  });
});
