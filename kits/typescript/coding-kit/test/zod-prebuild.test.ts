import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";
import * as z from "zod";
import * as zm from "zod/mini";

import { preferZodValidate } from "../src/plugin/rules/prefer-zod-validate.ts";
import { prebuildZodParsers } from "../src/zod/prebuild.ts";
import * as schemas from "./fixtures/zod-prebuild/schemas.ts";
import * as prebuilt from "./fixtures/zod-prebuild/schemas.zod.gen.js";

const fixtureDir = path.resolve(import.meta.dirname, "fixtures/zod-prebuild");
const bin = path.resolve(import.meta.dirname, "../src/bin/coding-kit.ts");

/** Deterministic 32-bit PRNG (Mulberry32): every failure reproduces from its seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Values near every boundary in the fixture schemas, valid and invalid. */
function candidate(next: () => number, depth = 0): unknown {
  // Pick lists hold no `undefined`, so a miss can only mean an empty list.
  const pick = <T extends NonNullable<unknown> | null>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new Error("empty pick list");
    return item;
  };
  const text = (): string => "aZ_0 é😀@.".repeat(Math.floor(next() * 4)).slice(0, pick([0, 1, 2, 5, 20, 21, 100, 101]));
  const scalar = (): unknown =>
    pick<() => unknown>([
      text,
      () =>
        pick(["a@b.co", "user.name+tag@example.com", "no-at-sign", "a@b", "", "ada_99", "Ada", "x", "12345", "1234"]),
      () => pick([0, -1, 1, 0.5, 1.25, 150, 151, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY, -0]),
      () => pick(["admin", "member", "owner", "click", "key"]),
      () =>
        pick([
          "https://example.com/a?b=1",
          "http://localhost:3000",
          "javascript:alert(1)",
          "https://exa mple.com",
          "//x",
        ]),
      () => pick([null, true, false, 1n]),
      () => undefined,
    ])();
  const vary = (valid: Record<string, unknown>): Record<string, unknown> => {
    if (next() < 0.5) {
      const key = pick(Object.keys(valid));
      valid[key] = next() < 0.2 ? candidate(next, depth + 1) : scalar();
    }
    if (next() < 0.1) delete valid[pick(Object.keys(valid))];
    if (next() < 0.1) valid["extra"] = scalar();
    return valid;
  };
  const user = (): Record<string, unknown> =>
    vary({
      name: pick(["Ada", "A", "😀".repeat(100)]),
      email: pick(["ada@example.com", "a.b@c.io"]),
      age: pick([0, 36, 150]),
      role: pick(["admin", "member"]),
      handle: pick(["ada_99", "abc", "a23456789012345z"]),
      score: next() < 0.3 ? undefined : pick([0, 2.5]),
      website: next() < 0.5 ? undefined : pick(["https://example.com", "mailto:ada@example.com"]),
      tags: pick([[], ["x"], Array.from({ length: 10 }, () => "tag")]),
      address: pick([null, { city: "Paris", zip: "75001" }]),
    });
  const profile = (): Record<string, unknown> =>
    vary({
      nickname: pick([" Ada ", "ADA", "ab", " a ", "", "😀😀"]),
      visits: pick([0, 3, "3", " 7 ", "-1", "x", "", 1.5, null, true]),
      theme: next() < 0.2 ? undefined : pick(["light", "dark", "blue", 1]),
      color: pick(["#fff", "fff", "#", 1]),
      since: pick([new Date(0), new Date(Number.NaN), "2020-01-01", 0]),
    });
  if (depth > 2) return scalar();
  return pick<() => unknown>([
    scalar,
    user,
    user,
    profile,
    profile,
    () => ({ profile: profile() }),
    () => Array.from({ length: Math.floor(next() * 4) }, user),
    () => (next() < 0.5 ? { kind: "click", x: scalar(), y: 2 } : { kind: pick(["key", "scroll"]), key: scalar() }),
    () => [candidate(next, depth + 1)],
  ])();
}

function fastPath(schema: z.core.$ZodType): (input: unknown) => unknown {
  const parser = schema._zod.bag["validator"];
  if (typeof parser !== "function") throw new Error("schema has no prebuilt parser");
  return (input) => Reflect.apply(parser, undefined, [input]);
}

describe("prebuildZodParsers", () => {
  const result = prebuildZodParsers(schemas, { schemasImport: "./schemas.ts" });

  it("matches the committed fixture, so the fixture is what the generator writes today", () => {
    expect(result.js).toBe(fs.readFileSync(path.join(fixtureDir, "schemas.zod.gen.js"), "utf8"));
    expect(result.dts).toBe(fs.readFileSync(path.join(fixtureDir, "schemas.zod.gen.d.ts"), "utf8"));
  });

  it("prebuilds schemas with callbacks and keeps zod's parser for a function zod builds or a cycle", () => {
    expect(result.built).toEqual([
      "Even",
      "Event",
      "Named",
      "Ok",
      "Pending",
      "Profile",
      "ProfilePatch",
      "Tagged",
      "User",
      "Users",
    ]);
    expect(result.skipped).toEqual([
      { name: "Paged", reason: expect.stringContaining(".default()") },
      { name: "Tree", reason: expect.stringContaining("reference cycle") },
    ]);
    expect(prebuilt.Paged).toBe(schemas.Paged);
    expect(prebuilt.Tree).toBe(schemas.Tree);
    expect(Object.keys(prebuilt).sort()).toEqual([
      "Even",
      "Event",
      "Named",
      "Ok",
      "Paged",
      "Pending",
      "Profile",
      "ProfilePatch",
      "Tagged",
      "Tree",
      "User",
      "Users",
    ]);
    expect(result.js).not.toMatch(/new Function|\bFunction\(|\beval\(/);
  });

  it("gives the same result as zod on 5,000 seeded inputs, through the fast path and through safeParse", () => {
    const pairs = {
      User: [prebuilt.User, schemas.User],
      Users: [prebuilt.Users, schemas.Users],
      Event: [prebuilt.Event, schemas.Event],
      Named: [prebuilt.Named, schemas.Named],
      Profile: [prebuilt.Profile, schemas.Profile],
      ProfilePatch: [prebuilt.ProfilePatch, schemas.ProfilePatch],
      Tagged: [prebuilt.Tagged, schemas.Tagged],
      Even: [prebuilt.Even, schemas.Even],
    } as const;
    const accepted = new Map<string, number>(Object.keys(pairs).map((name) => [name, 0]));
    for (let seed = 1; seed <= 5000; seed++) {
      const input = candidate(mulberry32(seed));
      for (const [name, [fast, original]] of Object.entries(pairs)) {
        const expected = original.safeParse(input);
        const actual = fast.safeParse(input);
        expect(actual, `seed ${String(seed)}`).toEqual(expected);
        const out = fastPath(fast)(input);
        if (out === z.INVALID) continue;
        accepted.set(name, (accepted.get(name) ?? 0) + 1);
        expect(expected.success, `seed ${String(seed)}: fast path accepted what zod rejects`).toBe(true);
        expect(out, `seed ${String(seed)}`).toEqual(expected.data);
      }
    }
    // Every schema's fast path accepts enough inputs for the comparison to mean something.
    for (const [name, count] of accepted) expect(count, name).toBeGreaterThan(20);
  });

  it("answers validate() as zod does on 2,000 seeded inputs, and runs no second parse for a certain no", () => {
    const names = ["User", "Users", "Event", "Named", "Profile", "ProfilePatch", "Tagged", "Even"] as const;
    for (let seed = 1; seed <= 2000; seed++) {
      const input = candidate(mulberry32(seed));
      for (const name of names) {
        expect(prebuilt[name].validate(input), `${name}, seed ${String(seed)}`).toBe(schemas[name].validate(input));
      }
    }
    const validatorOf = (schema: z.core.$ZodType): unknown => Reflect.get(schema._zod.bag, "validator");
    expect(validatorOf(prebuilt.Event)).toHaveProperty("definite", true);
    // `Even` calls a function of its own, which can throw where zod would.
    expect(validatorOf(prebuilt.Even)).not.toHaveProperty("definite");
  });

  it("writes a validator of its own with assertOnly, which builds no output", async () => {
    const Point = z.object({ x: z.number(), y: z.number() });
    const { js } = prebuildZodParsers({ Point }, { schemasImport: "./schemas.ts", assertOnly: true });
    const [, parser = "", validator = ""] =
      /^const \$Point = ([^]*?);\n\$Point\._zod\.bag\.validator = ([^]*?);\n\n/mu.exec(js) ?? [];
    expect(parser).toContain('{ "x": v0, "y": v1 }');
    expect(validator).toContain("return true;");
    expect(validator).toContain("{ definite: true }");
    expect(validator).not.toContain('"x": v0');
    const tmp = fs.mkdtempSync(path.join(import.meta.dirname, "fixtures/zod-assert-"));
    try {
      fs.writeFileSync(
        path.join(tmp, "schemas.ts"),
        'import * as z from "zod";\nexport const Point = z.object({ x: z.number(), y: z.number() });\n',
      );
      fs.writeFileSync(path.join(tmp, "schemas.zod.gen.js"), js);
      const made: unknown = await import(pathToFileURL(path.join(tmp, "schemas.zod.gen.js")).href);
      const Fast = (made as { readonly Point: typeof Point }).Point;
      expect(Fast.validate({ x: 1, y: 2 })).toBe(true);
      expect(Fast.validate({ x: 1, y: "2" })).toBe(false);
      expect(Fast.parse({ x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 2 });
    } finally {
      fs.rmSync(tmp, { recursive: true });
    }
  });

  it("imports zod/mini when each schema is a mini one, and what zodImport says otherwise", () => {
    const from = (input: object, zodImport?: "zod" | "zod/mini"): string | undefined => {
      const options = { schemasImport: "./schemas.ts", ...(zodImport === undefined ? {} : { zodImport }) };
      return /^import \{ .+ \} from "(.+)";$/mu.exec(prebuildZodParsers(input, options).js)?.[1];
    };
    const mini = { Id: zm.object({ id: zm.string() }) };
    expect(from(mini)).toBe("zod/mini");
    expect(from({ Id: z.object({ id: z.string() }) })).toBe("zod");
    expect(from({ ...mini, Name: z.string() })).toBe("zod");
    expect(from(mini, "zod")).toBe("zod");
    expect(from({ Name: z.string() }, "zod/mini")).toBe("zod/mini");
    // The generated file takes the same names from either one.
    for (const name of ["INVALID", "core", "regexes", "util", "withParser"] as const) expect(zm[name]).toBe(z[name]);
  });

  it("runs none of the schemas module's getters, so a throwing .default() or z.lazy() callback keeps one schema", () => {
    let defaults = 0;
    const run = prebuildZodParsers(
      {
        Plain: z.object({ id: z.string().refine((id) => id.length > 1) }),
        Port: z.object({
          port: z.number().default(() => {
            defaults++;
            throw new Error("PORT is not set");
          }),
        }),
        Late: z.object({
          value: z.lazy(() => {
            throw new Error("not registered yet");
          }),
        }),
      },
      { schemasImport: "./s.ts" },
    );
    expect(run.built).toEqual(["Plain"]);
    expect(run.skipped.map((skip) => skip.name)).toEqual(["Late", "Port"]);
    expect(defaults).toBe(0);
  });

  it("ends on a z.lazy() that builds a new schema on every call", () => {
    const node = (): z.ZodType => z.object({ children: z.array(z.lazy(node)) });
    const run = prebuildZodParsers({ Node: node() }, { schemasImport: "./s.ts" });
    expect(run.skipped).toEqual([{ name: "Node", reason: expect.stringContaining("reference cycle") }]);
  });

  it("writes the same file after something read and parsed with the schemas", () => {
    const fresh = {
      Named: z.object({
        name: z
          .string()
          .trim()
          .refine((name) => name.length > 0),
      }),
    };
    const before = prebuildZodParsers(fresh, { schemasImport: "./s.ts" }).js;
    expect(Object.keys(fresh.Named.shape)).toEqual(["name"]);
    expect(fresh.Named.parse({ name: " Ada " })).toEqual({ name: "Ada" });
    expect(prebuildZodParsers(fresh, { schemasImport: "./s.ts" }).js).toBe(before);
  });

  it("calls a RegExp subclass's own test(), which a copy would lose", () => {
    expect(fastPath(prebuilt.Ok)("ok")).toBe("ok");
    expect(fastPath(prebuilt.Ok)("")).toBe(z.INVALID);
    expect(prebuilt.Ok.safeParse("").success).toBe(false);
  });

  it("throws for a check that hands back a promise, as zod does", () => {
    expect(() => schemas.Pending.parse(2)).toThrow(z.core.$ZodAsyncError);
    expect(() => fastPath(prebuilt.Pending)(2)).toThrow(z.core.$ZodAsyncError);
  });

  it("prebuilds every schema whose functions the schema holds, and keeps the ones zod builds while compiling", () => {
    const field = (schema: z.ZodType): z.ZodType => z.object({ id: z.string(), field: schema });
    const features = prebuildZodParsers(
      {
        refine: field(z.number().refine((n) => n > 0)),
        custom: field(z.custom<string>((value) => typeof value === "string")),
        instance: field(z.instanceof(Date)),
        trim: field(z.string().trim().toLowerCase()),
        overwrite: field(z.string().overwrite((text) => text.slice(1))),
        coerce: field(z.coerce.number()),
        catchValue: field(z.number().catch(0)),
        lazy: field(z.lazy(() => z.string())),
        unionRefine: field(z.union([z.string().refine((text) => text.length > 1), z.number()])),
        defaultValue: field(z.number().default(1)),
        prefault: field(z.number().prefault(1)),
        transform: field(z.string().transform((text) => text.length)),
        preprocess: field(z.preprocess(String, z.string())),
        superRefine: field(z.number().superRefine(() => undefined)),
        stringbool: field(z.stringbool()),
      },
      { schemasImport: "./s.ts" },
    );
    expect(features.built).toEqual([
      "catchValue",
      "coerce",
      "custom",
      "instance",
      "lazy",
      "overwrite",
      "refine",
      "trim",
      "unionRefine",
    ]);
    expect(features.skipped.map((skip) => skip.name)).toEqual([
      "defaultValue",
      "prefault",
      "preprocess",
      "stringbool",
      "superRefine",
      "transform",
    ]);
  });

  it("writes numbers, dates and big integers that JSON has no form for, and answers as zod does", async () => {
    const values = {
      Literals: z.literal(['a\u2028"b', 0, 1.5, Number.NaN, Number.NEGATIVE_INFINITY, 10n, true, null, undefined]),
      Range: z.number().gt(Number.NEGATIVE_INFINITY).lt(Number.POSITIVE_INFINITY).multipleOf(0.1),
      Big: z.bigint().min(10n).multipleOf(5n),
      Since: z.date().min(new Date(0)).max(new Date(86_400_000)),
      Pair: z.tuple([z.literal(1), z.string()]).rest(z.boolean()),
      Kind: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("__proto__") }),
        z.object({ kind: z.literal(1n) }),
      ]),
      notASchema: 3,
    };
    const { js, built, skipped } = prebuildZodParsers(values, { schemasImport: "./schemas.ts" });
    expect(skipped).toEqual([]);
    expect(built).toEqual(["Big", "Kind", "Literals", "Pair", "Range", "Since"]);

    // The generated module takes the schemas from an import, which a data: URL cannot hold, so the test passes them in.
    const holder = globalThis as unknown as Record<string, unknown>;
    holder["prebuildSchemas"] = values;
    const source = js
      .replace(/import \* as schemas from "[^"]+";/u, "const schemas = globalThis.prebuildSchemas;")
      .replaceAll(/from "(zod[^"]*)"/gu, (_all, name: string) => `from ${JSON.stringify(import.meta.resolve(name))}`);
    const generated = (await import(`data:text/javascript,${encodeURIComponent(source)}`)) as Record<string, z.ZodType>;
    delete holder["prebuildSchemas"];

    const inputs = [
      ...['a\u2028"b', "b", 0, -0, 1.5, 0.3, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
      ...[10n, 12n, 15n, true, null, undefined, {}, { kind: "__proto__" }, { kind: 1n }, { kind: 1 }],
      ...[new Date(0), new Date(-1), new Date(1e12), new Date(Number.NaN), [1, "a", true], [1], [2, "a"]],
    ];
    for (const name of built) {
      const prebuiltSchema = generated[name] ?? z.never();
      const original = Reflect.get(values, name) as z.ZodType;
      for (const input of inputs) {
        const { success, data } = original.safeParse(input);
        expect(fastPath(prebuiltSchema)(input), name).toEqual(success ? data : z.INVALID);
      }
    }
  });

  it("writes an object without a prototype and a key named __proto__ as they are", () => {
    // zod keeps what a check was made from, and the parser reads it.
    const write = (extra: unknown): string =>
      prebuildZodParsers({ Link: z.url({ extra } as never) }, { schemasImport: "./s.ts" }).js;
    expect(write({ a: 1 })).toContain('"extra": { "a": 1 }');
    expect(write(Object.create(null))).toContain('"extra": { __proto__: null }');
    expect(write(Object.assign(Object.create(null) as object, { a: 1 }))).toContain(
      '"extra": { __proto__: null, "a": 1 }',
    );
    // `{ "__proto__": … }` would set the prototype.
    expect(write(JSON.parse('{ "__proto__": { "isAdmin": true } }'))).toContain(
      '"extra": { ["__proto__"]: { "isAdmin": true } }',
    );
  });

  it("uses the schema's own value when it leads back to itself, or when its class has no name", () => {
    const loop: Record<string, unknown> = {};
    loop["again"] = [loop];
    for (const extra of [loop, new Set([Object.create(Object.create(null))])]) {
      const { built, js } = prebuildZodParsers({ Link: z.url({ extra } as never) }, { schemasImport: "./s.ts" });
      expect(built).toEqual(["Link"]);
      expect(js).toMatch(/schemas\.Link\._zod\.def/u);
    }
  });

  it("keeps a reason with line breaks in one comment", () => {
    const Late = z.string();
    Object.defineProperty(Late._zod.def, "checks", {
      get: () => {
        throw new Error("not registered\nprocess.exit(1)\u2028process.exit(2)");
      },
    });
    const { js, skipped } = prebuildZodParsers({ Late }, { schemasImport: "./s.ts" });
    expect(skipped).toHaveLength(1);
    expect(js).toMatch(/^\/\/ Keeps zod's parser: .*not registered process\.exit\(1\) process\.exit\(2\)\.$/mu);
    expect(js).not.toMatch(/^process|\u2028/mu);
  });

  it("refuses an export that generated code could not name", () => {
    expect(() => prebuildZodParsers({ "user-name": z.string() }, { schemasImport: "./s.ts" })).toThrow(
      'export "user-name" is not an identifier',
    );
  });

  it("prebuilds schemas that use zod's own helper functions", () => {
    const helpers = prebuildZodParsers(
      { Jwt: z.jwt(), Url: z.url(), Base64: z.base64(), Ipv6: z.ipv6() },
      { schemasImport: "./s.ts" },
    );
    expect(helpers.skipped).toEqual([]);
  });
});

describe("coding-kit zod-prebuild", () => {
  const run = (args: readonly string[]): { readonly code: number; readonly output: string } => {
    try {
      return { code: 0, output: execFileSync(process.execPath, [bin, ...args], { encoding: "utf8", stdio: "pipe" }) };
    } catch (err: unknown) {
      const e = err as { readonly status?: number; readonly stdout?: string; readonly stderr?: string };
      return { code: e.status ?? -1, output: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  };

  it("passes --check on the committed fixture and fails it on a stale file", () => {
    const fixture = path.join(fixtureDir, "schemas.ts");
    const out = path.join(fixtureDir, "schemas.zod.gen.js");
    expect(run(["zod-prebuild", fixture, "--out", out, "--check"])).toEqual({ code: 0, output: expect.any(String) });

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-zod-prebuild-"));
    try {
      const staleOut = path.join(tmp, "schemas.zod.gen.js");
      fs.writeFileSync(staleOut, "export {};\n");
      const stale = run(["zod-prebuild", fixture, "--out", staleOut, "--check"]);
      expect(stale.code).toBe(1);
      expect(stale.output).toMatch(
        /^Out of date: .*schemas\.zod\.gen\.js, .*schemas\.zod\.gen\.d\.ts\. Run coding-kit zod-prebuild /u,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("writes a module that loads for default and keyword exports, from a schemas file in a dot folder", async () => {
    // Inside the package, so the schemas module and the generated one resolve zod.
    const tmp = fs.mkdtempSync(path.join(fixtureDir, ".tmp-"));
    const out = `${tmp}.zod.gen.js`;
    try {
      const schemasFile = path.join(tmp, "schemas.ts");
      fs.writeFileSync(
        schemasFile,
        'import * as z from "zod";\nconst Flag = z.boolean();\nexport default z.object({ ok: Flag });\nexport { Flag as if };\n',
      );
      expect(run(["zod-prebuild", schemasFile, "--out", out]).code).toBe(0);
      const generated: unknown = await import(pathToFileURL(out).href);
      const loaded = z.object({ default: z.instanceof(z.ZodObject), if: z.instanceof(z.ZodBoolean) }).parse(generated);
      expect(loaded.default.parse({ ok: true })).toEqual({ ok: true });
      expect(loaded.if.safeParse("yes").success).toBe(false);
      expect(fastPath(loaded.default)({ ok: true })).toEqual({ ok: true });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(out, { force: true });
      fs.rmSync(`${tmp}.zod.gen.d.ts`, { force: true });
    }
  });

  it("writes a second function for validate() with --assert-only", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-zod-prebuild-"));
    try {
      const args = [path.join(fixtureDir, "schemas.ts"), "--out", path.join(tmp, "x.zod.gen.js"), "--assert-only"];
      expect(run(["zod-prebuild", ...args]).code).toBe(0);
      expect(fs.readFileSync(path.join(tmp, "x.zod.gen.js"), "utf8")).toContain("$User._zod.bag.validator = ");
      const effect = [path.join(fixtureDir, "schemas.ts"), "--out", path.join(tmp, "x.effect.gen.js"), "--assert-only"];
      expect(run(["effect-prebuild", ...effect])).toEqual({
        code: 2,
        output: expect.stringMatching(/^effect-prebuild has no --assert-only\./),
      });
    } finally {
      fs.rmSync(tmp, { recursive: true });
    }
  });

  it("answers a wrong call with its usage, and no stack trace", () => {
    const fixture = path.join(fixtureDir, "schemas.ts");
    const calls = [
      ["toString"],
      ["__proto__", fixture, "--out", "x.zod.gen.js"],
      ["zod-prebuild", fixture, "--output", "x.zod.gen.js"],
      ["zod-prebuild", fixture, "--out"],
      ["zod-prebuild", fixture, "--out", "x.zod.gen.js", "--check=yes"],
    ];
    for (const args of calls) {
      const { code, output } = run(args);
      expect(code, args.join(" ")).toBe(2);
      expect(output, args.join(" ")).toMatch(
        /^(?:.+\n)?usage: coding-kit zod-prebuild .*\nusage: coding-kit effect-prebuild .*\nusage: coding-kit pr-stats .*\nusage: coding-kit ratchet-diff .*\n$/u,
      );
    }
  });

  it("makes the folder of the output, and only when it writes", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-zod-prebuild-"));
    try {
      const out = path.join(tmp, "generated", "deep", "schemas.zod.gen.js");
      const args = ["zod-prebuild", path.join(fixtureDir, "schemas.ts"), "--out", out];
      expect(run([...args, "--check"]).code).toBe(1);
      expect(fs.readdirSync(tmp)).toEqual([]);
      expect(run(args)).toEqual({ code: 0, output: expect.stringContaining("Prebuilt") });
      expect(run([...args, "--check"]).code).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("refuses an output name that the kit's ignore patterns would not cover", () => {
    const bad = run(["zod-prebuild", path.join(fixtureDir, "schemas.ts"), "--out", path.join(os.tmpdir(), "x.js")]);
    expect(bad.code).toBe(2);
    expect(bad.output).toContain(".zod.gen.js");
  });
});

describe("why disallowCompile points to prebuilt parsers", () => {
  it("z.compile() hands back the same schema where code generation is refused, and prefer-zod-validate says so", () => {
    // `--disallow-code-generation-from-strings` refuses `new Function` the way Workers and a strict CSP do.
    const probe = [
      'import * as z from "zod";',
      "const schema = z.object({ id: z.string() });",
      'let strict = "no throw";',
      "try { z.compile(schema, { strict: true }); } catch (error) { strict = error.constructor.name; }",
      "console.log(JSON.stringify({ same: z.compile(schema) === schema, strict }));",
    ].join("\n");
    const output = execFileSync(
      process.execPath,
      ["--disallow-code-generation-from-strings", "--input-type=module", "-e", probe],
      { cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8" },
    );
    expect(JSON.parse(output)).toEqual({ same: true, strict: "ZodCompileUnsupportedError" });

    const message = preferZodValidate.meta.messages["disallowCompile"] ?? "";
    expect(message).toContain("hands back the schema on its runtime parser");
    expect(message).toContain("ZodCompileUnsupportedError");
    expect(message).not.toContain("EvalError");
  });
});
