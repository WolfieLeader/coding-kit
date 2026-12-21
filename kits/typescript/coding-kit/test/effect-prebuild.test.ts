import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Schema, SchemaAST } from "effect";
import { describe, expect, it } from "vitest";

import { prebuildEffectDecoders } from "../src/effect/prebuild.ts";
import * as prebuilt from "./fixtures/effect-prebuild/schemas.effect.gen.js";
import * as schemas from "./fixtures/effect-prebuild/schemas.ts";

const fixtureDir = path.resolve(import.meta.dirname, "fixtures/effect-prebuild");
const bin = path.resolve(import.meta.dirname, "../src/bin/coding-kit.ts");

/** Whether Effect's registry holds a compiled decoder for `ast`. The registry is internal, so its types are not published. */
async function isCompiled(ast: SchemaAST.AST): Promise<boolean> {
  const mod: unknown = await import("effect/schema/SchemaCompiler/runtime");
  const registry: unknown = typeof mod === "object" && mod !== null ? Reflect.get(mod, "runtime") : undefined;
  const resolve: unknown =
    typeof registry === "object" && registry !== null ? Reflect.get(registry, "resolve") : undefined;
  if (typeof resolve !== "function") throw new Error("Effect's compiler registry moved");
  const entry: unknown = Reflect.apply(resolve, registry, [ast]);
  return typeof entry === "object" && entry !== null && Reflect.get(entry, "compiled") !== undefined;
}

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
function candidate(next: () => number): unknown {
  // Pick lists hold no `undefined`, so a miss can only mean an empty list.
  const pick = <T extends NonNullable<unknown> | null>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new Error("empty pick list");
    return item;
  };
  const scalar = (): unknown =>
    pick([0, -1, 1, 2, 1.5, 150, 151, 80, 65_536, Number.NaN, "", "a", "80", "0", "65536", " 80", "x", null, true]);
  const user = (): Record<string, unknown> => {
    const value: Record<string, unknown> = {
      name: pick(["Ada", "", "😀".repeat(100), "x".repeat(101)]),
      age: pick([0, 36, 150, 151, -1, 2.5]),
      role: pick(["admin", "member", "owner"]),
      tags: pick([[], ["x"], ["x".repeat(21)], [1]]),
      nickname: pick(["Ace", 1]),
    };
    if (next() < 0.4) delete value["nickname"];
    if (next() < 0.3) value[pick(Object.keys(value))] = scalar();
    if (next() < 0.1) value["extra"] = scalar();
    return value;
  };
  return pick<() => unknown>([
    scalar,
    user,
    user,
    () => Array.from({ length: Math.floor(next() * 3) }, user),
    () => (next() < 0.5 ? { kind: "click", x: scalar(), y: 2 } : { kind: pick(["key", "scroll"]), key: scalar() }),
  ])();
}

type Outcome = { readonly ok: unknown } | { readonly error: string };

function outcome(run: () => unknown): Outcome {
  try {
    return { ok: run() };
  } catch (error: unknown) {
    return { error: String(error) };
  }
}

describe("prebuildEffectDecoders", () => {
  const result = prebuildEffectDecoders(schemas, { schemasImport: "./schemas.ts" });

  it("matches the committed fixture, so the fixture is what the generator writes today", () => {
    expect(result.js).toBe(fs.readFileSync(path.join(fixtureDir, "schemas.effect.gen.js"), "utf8"));
    expect(result.dts).toBe(fs.readFileSync(path.join(fixtureDir, "schemas.effect.gen.d.ts"), "utf8"));
    expect(result.js).not.toMatch(/new Function|\bFunction\(|\beval\(/u);
  });

  it("re-exports every schema unchanged", () => {
    expect(result.schemas).toEqual(["Even", "Event", "Port", "User", "Users"]);
    expect(Object.keys(prebuilt).sort()).toEqual(["Even", "Event", "Port", "User", "Users"]);
    for (const name of result.schemas) expect(Reflect.get(prebuilt, name)).toBe(Reflect.get(schemas, name));
  });

  it("installs compiled decoders for decoding, encoding, is and make when the module loads", async () => {
    for (const schema of [prebuilt.Even, prebuilt.Event, prebuilt.Port, prebuilt.User, prebuilt.Users]) {
      expect(await isCompiled(schema.ast)).toBe(true);
    }
    expect(await isCompiled(SchemaAST.toType(prebuilt.Port.ast))).toBe(true);
    expect(await isCompiled(SchemaAST.flip(prebuilt.Port.ast))).toBe(true);
    // A copy built after loading has its own ASTs, which nothing compiled.
    expect(await isCompiled(schemas.build().User.ast)).toBe(false);
  });

  it("gives the same results as Effect's interpreter on 3,000 seeded inputs", () => {
    const interpreted = schemas.build();
    const pairs = [
      [prebuilt.User, interpreted.User],
      [prebuilt.Users, interpreted.Users],
      [prebuilt.Event, interpreted.Event],
      [prebuilt.Port, interpreted.Port],
      [prebuilt.Even, interpreted.Even],
    ] as const;
    let decoded = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const input = candidate(mulberry32(seed));
      for (const [compiled, original] of pairs) {
        const expected = outcome(() => Schema.decodeUnknownSync(original)(input));
        expect(
          outcome(() => Schema.decodeUnknownSync(compiled)(input)),
          `seed ${String(seed)}`,
        ).toEqual(expected);
        expect(Schema.is(compiled)(input), `seed ${String(seed)}`).toBe(Schema.is(original)(input));
        expect(
          outcome(() => Schema.encodeUnknownSync(compiled)(input)),
          `seed ${String(seed)}`,
        ).toEqual(outcome(() => Schema.encodeUnknownSync(original)(input)));
        if ("ok" in expected) decoded++;
      }
    }
    expect(decoded).toBeGreaterThan(500);
  });
});

describe("coding-kit effect-prebuild", () => {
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
    const out = path.join(fixtureDir, "schemas.effect.gen.js");
    expect(run(["effect-prebuild", fixture, "--out", out, "--check"])).toEqual({ code: 0, output: expect.any(String) });

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-effect-prebuild-"));
    try {
      const staleOut = path.join(tmp, "schemas.effect.gen.js");
      fs.writeFileSync(staleOut, "export {};\n");
      const stale = run(["effect-prebuild", fixture, "--out", staleOut, "--check"]);
      expect(stale.code).toBe(1);
      expect(stale.output).toMatch(
        /^Out of date: .*schemas\.effect\.gen\.js, .*schemas\.effect\.gen\.d\.ts\. Run coding-kit effect-prebuild /u,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("refuses an output name that the kit's ignore patterns would not cover", () => {
    const bad = run([
      "effect-prebuild",
      path.join(fixtureDir, "schemas.ts"),
      "--out",
      path.join(os.tmpdir(), "x.zod.gen.js"),
    ]);
    expect(bad.code).toBe(2);
    expect(bad.output).toContain(".effect.gen.js");
  });
});
