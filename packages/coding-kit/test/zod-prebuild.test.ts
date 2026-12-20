import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";
import * as z from "zod";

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
  const user = (): Record<string, unknown> => {
    const valid: Record<string, unknown> = {
      name: pick(["Ada", "A", "😀".repeat(100)]),
      email: pick(["ada@example.com", "a.b@c.io"]),
      age: pick([0, 36, 150]),
      role: pick(["admin", "member"]),
      handle: pick(["ada_99", "abc", "a23456789012345z"]),
      score: next() < 0.3 ? undefined : pick([0, 2.5]),
      website: next() < 0.5 ? undefined : pick(["https://example.com", "mailto:ada@example.com"]),
      tags: pick([[], ["x"], Array.from({ length: 10 }, () => "tag")]),
      address: pick([null, { city: "Paris", zip: "75001" }]),
    };
    if (next() < 0.5) {
      const key = pick(Object.keys(valid));
      valid[key] = next() < 0.2 ? candidate(next, depth + 1) : scalar();
    }
    if (next() < 0.1) delete valid[pick(Object.keys(valid))];
    if (next() < 0.1) valid["extra"] = scalar();
    return valid;
  };
  if (depth > 2) return scalar();
  return pick<() => unknown>([
    scalar,
    user,
    user,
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

  it("prebuilds the plain schemas and keeps zod's parser for a callback or a cycle", () => {
    expect(result.built).toEqual(["Event", "Named", "User", "Users"]);
    expect(result.skipped).toEqual([
      { name: "Even", reason: expect.stringContaining("refine") },
      { name: "Tree", reason: expect.stringContaining("reference cycle") },
    ]);
    expect(prebuilt.Even).toBe(schemas.Even);
    expect(prebuilt.Tree).toBe(schemas.Tree);
    expect(Object.keys(prebuilt).sort()).toEqual(["Even", "Event", "Named", "Tree", "User", "Users"]);
    expect(result.js).not.toMatch(/new Function|\bFunction\(|\beval\(/);
  });

  it("gives the same result as zod on 5,000 seeded inputs, through the fast path and through safeParse", () => {
    const pairs = [
      [prebuilt.User, schemas.User],
      [prebuilt.Users, schemas.Users],
      [prebuilt.Event, schemas.Event],
      [prebuilt.Named, schemas.Named],
    ] as const;
    let fastAccepted = 0;
    for (let seed = 1; seed <= 5000; seed++) {
      const input = candidate(mulberry32(seed));
      for (const [fast, original] of pairs) {
        const expected = original.safeParse(input);
        const actual = fast.safeParse(input);
        expect(actual, `seed ${String(seed)}`).toEqual(expected);
        const out = fastPath(fast)(input);
        if (out === z.INVALID) continue;
        fastAccepted++;
        expect(expected.success, `seed ${String(seed)}: fast path accepted what zod rejects`).toBe(true);
        expect(out, `seed ${String(seed)}`).toEqual(expected.data);
      }
    }
    expect(fastAccepted).toBeGreaterThan(1000);
  });

  it("keeps zod's parser for a RegExp subclass, whose own test() a copy would lose", () => {
    class Exact extends RegExp {
      override test(text: string): boolean {
        return text === "ok";
      }
    }
    const subclass = prebuildZodParsers({ Ok: z.string().regex(new Exact("^$")) }, { schemasImport: "./s.ts" });
    expect(subclass.skipped).toEqual([{ name: "Ok", reason: expect.stringContaining("Exact") }]);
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

  it("refuses an output name that the kit's ignore patterns would not cover", () => {
    const bad = run(["zod-prebuild", path.join(fixtureDir, "schemas.ts"), "--out", path.join(os.tmpdir(), "x.js")]);
    expect(bad.code).toBe(2);
    expect(bad.output).toContain(".zod.gen.js");
  });
});
