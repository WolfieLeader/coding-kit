# Dependencies

What common service dependencies do under Bun 1.5.0, in `bun run` and in executables built with `bun compile`: where they build code from strings at run time, the options that avoid it, and how fast each choice runs. Drizzle and argon2 were also run on Node 26.15.0. Run on 2026-12-20. Snapshot basis: [README.md](README.md).

## Findings

| Count | What was measured |
| ---: | --- |
| 4.4x | Slower row decoding in Drizzle's `/postgres` client in an AOT executable than under `bun run`, with the default `decode: 'auto'` (37.5 against 8.6 ms for 50 × 1,000 rows). The executable interprets the decoder Drizzle builds with `new Function`. |
| 3.5x | Faster row decoding in the AOT executable when built with `--disallow-code-generation-from-strings`, which makes `'auto'` pick the interpreted decoder (10.7 against 37.5 ms). `decode: 'interpreted'` gives the same. |
| 1.27x | Faster 1,000-row selects end to end over the wire for the same change (11.9 against 15.1 ms for 20 selects). Single-row selects did not change. |
| 1.2x–2.3x | Slower queries with Drizzle's `jit: true` than without it in the AOT executable, in all 6 measured cases. |
| 2.9x | Slower single-row lookups built per call with `jit: true` under `bun run` (92.1 against 31.3 ms). Prepared 100-row reads took 8% less time with it. |
| 1.29x | Slower single-row lookups built per call with `jit: true` on Node 26 (97.4 against 75.5 ms). The other 3 cases were 1.08x to 1.15x faster with it. |
| 3.1x / 3.7x / 7.4x | Faster single-row lookups with Drizzle's `.prepare()` than with the query built per call, under `bun run`, in the AOT executable and on Node 26. |
| 3.1x | Faster Effect Schema decoding in the AOT executable with a decoder written at build time by `SchemaAOTCompiler` than with Effect's interpreter (9.0 against 28.0 ms for 100,000 records). 2.1x under `bun run`. Effect marks the API unstable. |
| 1.26x–1.98x | Slower Effect programs (`Effect.gen`, `pipe`, `runSync`) in the AOT executable than under `bun run`. `--no-aot` ran them at `bun run` speed. |
| 2.1x | Faster argon2id hash and verify with `@node-rs/argon2` than with `Bun.password`, at the same settings (136 against 286 ms for 10). |
| 1.6x | Faster argon2id hash and verify with `@node-rs/argon2` than with `crypto.argon2` on Node 26 (178 against 292 ms for 10). |
| 28x / 5x | Slower requests with `hono/quick` and `hono/tiny` than with `hono`, with 200 routes, after the first request (455 and 81 against 16 ms for 20,000). |
| 1.00x–1.02x | `jose` HS256 and EdDSA sign and verify time in the AOT executable against `bun run`. |
| 0 | Warnings from `bun check --aot --explain` for the `new Function` sites above. `bun compile --trim --explain=trim` names each of them. |

## Method

- Machine: Apple M5 Pro, 18 cores, macOS 27. Linux was not measured. The machine was shared with other work: 1-minute load averages before each set were 2.2 to 8.1, and are listed per set below.
- Bun: the darwin-arm64 binary from npm `@oven/bun-darwin-aarch64@1.5.0`. Node: 26.15.0.
- Packages, each published more than 24 hours before: `hono` 5.0.3, `effect` 4.2.1, `drizzle-orm` 1.0.0-rc.6 (npm tag `rc`; `latest` is 0.45.4, used in [aot-trial.md](aot-trial.md)), `jose` 6.3.1, `@node-rs/argon2` 2.2.2, `@valkey/valkey-glide` 2.7.0, `redis` 6.4.0, `@electric-sql/pglite` 0.6.3 (only as the test database server) and `@types/bun` 1.5.0.
- Builds: each program was built three ways: `bun compile` (AOT), `bun compile --no-aot`, and `bun compile --disallow-code-generation-from-strings`.
- Timing: each program prints the median of 7 to 11 batches per case, after a warm-up. On Bun, `bun run` and the three executables ran 5 times each, interleaved, and a table cell is the median of the 5. On Node, Drizzle ran 4 times, 2 in each order of `jit`, and a cell is the mean of the middle 2; argon2 ran 5 times.
- Correctness: the three Effect decoders returned the same output for 100,000 records and the same error text for an invalid one. `crypto.argon2` and `@node-rs/argon2` returned the same bytes for the same input and salt. Each Hono app answered the first request with the right route parameters.

## Code built from strings

A search of each package's published files for `new Function`, `Function(`, `eval` and computed `import()`.

| Package | Site | What |
| --- | --- | --- |
| `drizzle-orm` 1.0.0-rc.6 | `postgres/client/dist/decode.js:650`, `:667` | Row and result-set decoders built with `new Function`. The default `decode: 'auto'` uses them when `new Function` works (`mapper.js:149-155`); `decode: 'jit'` throws at client creation when it doesn't (`mapper.js:152`). |
| `drizzle-orm` 1.0.0-rc.6 | `postgres/client/dist/encode.js:568` | Parameter encoder built with `new Function`, with the same `encode: 'auto'` default. |
| `drizzle-orm` 1.0.0-rc.6 | `utils.js:52`, `:125` | Row mappers built with `Object.getPrototypeOf(() => null).constructor`, which is `Function`, when the `drizzle()` config sets `jit: true` (`utils.d.ts:58`; off by default). A search for `new Function(` misses it. When building fails, `jitCompatCheck` logs a warning and the error, and falls back (`utils.js:128-142`). The D1 and Durable Object drivers leave `jit` out of their config type (`d1/driver.d.ts:38`, `durable-sqlite/driver.d.ts:14`). |
| `effect` 4.2.1 | `dist/schema/SchemaJITCompiler.js:19-36` | Schema decoders built with `globalThis.Function`, only after `SchemaJITCompiler.enable(ast)`. |
| `hono` 5.0.3 | `dist/router/reg-exp-router/trie.js:71` and the other routers | `new RegExp` while routes are added. No code built from strings. |
| `@node-rs/argon2` 2.2.2, `@valkey/valkey-glide` 2.7.0 | `index.js:66`, `build-ts/native.js:66` | `require(process.env.NAPI_RS_NATIVE_LIBRARY_PATH)`, the napi-rs loader. |
| `jose` 6.3.1, `redis` 6.4.0 | — | None found. |

## Options that avoid it

- Drizzle `/postgres`: `decode?: 'auto' | 'jit' | 'interpreted'` and `encode?: …` (`postgres/client/dist/types.d.ts:161-169`): "'auto' (default) uses jit where eval is available, else interpreted". Building with `--disallow-code-generation-from-strings` makes `'auto'` pick `'interpreted'` everywhere in the program.
- Drizzle ORM: `jit?: boolean` in the `drizzle()` config, off by default.
- Effect Schema: `SchemaAOTCompiler.compile(targets)` returns a module's source "for environments that disallow dynamic function construction" (`dist/schema/SchemaAOTCompiler.d.ts`), marked `@stability unstable` on 2026-12-20.
- Hono: the [presets page](https://hono.dev/docs/api/presets) says `hono` "is highly recommended for most use cases" and "ideal for long-life servers built with Deno, Bun, or Node.js", and suitable on Cloudflare Workers "because the isolations persist for a certain amount of time after booting". `hono/quick` "is designed for environments where the application is initialized for every request", and `hono/tiny` "is suitable for environments where resources are limited". `hono/quick` uses `LinearRouter`, which checks routes one by one (`dist/preset/quick.js:8-12`).

## Measurements

Times in ms; each cell is the median batch time described in [Method](#method). "No eval" is `bun compile --disallow-code-generation-from-strings`.

### Drizzle `/postgres` row decoding

`RowMappers` from `drizzle-orm/postgres/client/dist/mapper.js` alone: 50 × 1,000 text-format rows of 8 columns (int4, text ×2, int4, bool, float8, timestamptz, jsonb). Load before: 6.03.

| `decode` | bun run | --no-aot | AOT | AOT, no eval |
| --- | ---: | ---: | ---: | ---: |
| `auto`, object rows | 8.55 | 8.56 | 37.46 | 10.68 |
| `auto`, array rows | 8.51 | 8.66 | 37.25 | 10.10 |
| `jit`, object rows | 8.55 | 8.63 | 37.48 | throws |
| `interpreted`, object rows | 10.26 | 10.13 | 10.72 | 10.66 |
| `interpreted`, array rows | 9.43 | 9.42 | 10.13 | 10.03 |

Built with `--disallow-code-generation-from-strings=strict` instead, `auto` with object rows took 10.26 to 10.31 ms in 3 runs, against 35.23 to 37.80 ms for the default AOT build in 3 runs alongside (load before: 1.98).

End to end: Drizzle on `drizzle-orm/postgres` over the Postgres wire protocol, with PGlite in the same process as the server, prepared `select … limit 1000` (20 per batch) and `limit 1` (500 per batch). Load before: 7.62 and 6.36. PGlite's wasm did not load in the `--no-aot` executable.

| Case | bun run | AOT | AOT, no eval |
| --- | ---: | ---: | ---: |
| 1,000 rows, `decode: 'auto'` | 10.49 | 15.12 | 11.93 |
| 1,000 rows, `decode: 'interpreted'` | 11.00 | 11.89 | 11.97 |
| 1 row, `decode: 'auto'` | 28.89 | 26.40 | 26.38 |
| 1 row, `decode: 'interpreted'` | 28.73 | 26.25 | 26.56 |

### Drizzle query builder, `jit` and `.prepare()`

An in-memory SQLite table of 1,000 rows and 5 columns. "Built per call" builds the query on every call; "prepared" calls `.prepare()` once. Single-row lookups: 20,000 per batch; 100-row reads: 2,000 per batch (1,000 for `bun-sql`). On Bun: `drizzle-orm/bun-sqlite` and `drizzle-orm/bun-sql/sqlite`, load before 3.81. On Node: `drizzle-orm/node-sqlite`, load before 2.21.

| Case | `jit` | bun run | AOT | AOT, no eval | Node 26 |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 row, built per call | off | 31.28 | 38.35 | 37.29 | 75.52 |
| 1 row, built per call | on | 92.07 | 88.14 | 37.73 | 97.35 |
| 1 row, prepared | off | 10.25 | 10.35 | 10.29 | 10.22 |
| 1 row, prepared | on | 10.36 | 12.34 | 10.23 | 9.49 |
| 100 rows, built per call | off | 45.98 | 44.68 | 43.55 | 71.87 |
| 100 rows, built per call | on | 56.92 | 59.89 | 44.73 | 65.67 |
| 100 rows, prepared | off | 42.70 | 40.54 | 40.06 | 61.33 |
| 100 rows, prepared | on | 39.15 | 48.44 | 41.94 | 53.20 |
| `bun-sql`, 100 rows, built per call | off | 25.77 | 25.17 | 24.69 | — |
| `bun-sql`, 100 rows, built per call | on | 30.27 | 32.75 | 24.98 | — |
| `bun-sql`, 100 rows, prepared | off | 24.28 | 21.60 | 22.45 | — |
| `bun-sql`, 100 rows, prepared | on | 22.46 | 26.12 | 22.55 | — |

- In the no-eval executable, `jit: true` ran at the speed of `jit: false`: Drizzle fell back after logging the error.
- Building a single-row query took about 1.1 µs per call under `bun run`, 1.4 µs in the AOT executable and 3.3 µs on Node 26: the `jit`-off time built per call, less the prepared time, over 20,000 calls.

### Effect

Decoding 100,000 records with three identical `Schema.Array(Schema.Struct(...))` schemas: Effect's interpreter, `SchemaJITCompiler.enable`, and a 5.3 KB module written at build time by `SchemaAOTCompiler.compile`. Then small programs run with `Effect.runSync`, 100,000 per batch. Load before: 3.06 and 5.37.

| Case | bun run | --no-aot | AOT | AOT, no eval |
| --- | ---: | ---: | ---: | ---: |
| Schema, interpreter | 16.78 | 15.16 | 27.99 | 27.95 |
| Schema, `SchemaJITCompiler` | 8.18 | 7.70 | 22.82 | 27.52 |
| Schema, `SchemaAOTCompiler` module | 7.99 | 7.62 | 9.01 | 8.97 |
| `Effect.gen`, 4 yields | 25.97 | 25.51 | 38.03 | 39.62 |
| `Effect.gen`, 3 yields | 28.54 | 24.92 | 36.01 | 36.74 |
| The same program with `pipe` and `flatMap` | 15.27 | 12.62 | 28.05 | 28.45 |
| `Effect.runSync` of a prebuilt `Effect.gen` | 10.31 | 8.87 | 20.40 | 20.20 |
| A plain generator, 3 steps | 0.78 | 0.89 | 0.08 | 0.08 |

The plain generator ran 9x faster in the AOT executable, so generators are not the cause. `--explain=json` on the Effect program listed 2,095 notes, none a warning and none naming a change in Effect.

### Hono

200 routes (50 resources × 4 paths, 2 of them with parameters), `app.fetch` and `c.json`, 20,000 requests per batch. "First request" is building the app and answering one request, in ms, from one process start. Load before: 2.20.

| Router | First request, bun run | First request, AOT | 20,000 requests, bun run | 20,000 requests, AOT |
| --- | ---: | ---: | ---: | ---: |
| `hono` (SmartRouter: RegExpRouter, TrieRouter) | 2.45 | 1.02 | 16.21 | 14.88 |
| `PreparedRegExpRouter`, built at build time | 0.74 | 0.16 | 16.39 | 15.20 |
| `TrieRouter` | 1.21 | 0.23 | 16.84 | 12.18 |
| `LinearRouter` | 0.52 | 0.16 | 465.08 | 323.21 |
| `hono/quick` (SmartRouter: LinearRouter, TrieRouter) | 0.33 | 0.13 | 454.95 | 324.89 |
| `hono/tiny` (PatternRouter) | 1.20 | 0.83 | 81.02 | 63.82 |

### Tokens and passwords

argon2id at OWASP's minimum: m=19456 KiB, t=2, p=1 (`Bun.password` writes p=1 into its hashes, [hashing.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/hashing.mdx)). One case is 10 hashes, each verified. On Bun, load before 4.78; on Node, 8.08.

| Case | bun run | --no-aot | AOT | Node 26 |
| --- | ---: | ---: | ---: | ---: |
| `Bun.password` | 286.37 | 282.65 | 293.41 | — |
| `node:crypto` `argon2`, compared with `timingSafeEqual` | 277.63 | 283.82 | 304.89 | 292.28 |
| `@node-rs/argon2` `hash` and `verify` | 135.96 | 139.95 | 147.96 | 178.43 |
| `jose` HS256 sign and verify, 5,000 | 89.65 | 87.63 | 91.13 | — |
| `jose` EdDSA sign and verify, 2,000 | 90.81 | 90.51 | 90.77 | — |

- `crypto.argon2` returns the raw tag: it writes no PHC string and has no `verify`. `@node-rs/argon2` and `Bun.password` both hash to a PHC string and verify against one.
- `@node-rs/argon2` 2.2.2 has no dependencies, and npm lists provenance attestations for it and its platform packages (`@node-rs/argon2-darwin-arm64`, `@node-rs/argon2-linux-x64-gnu`), read on 2026-12-20.

## Native add-ons in an executable

An executable built with `bun compile` and one built with `--no-aot` were each copied to a folder with no `node_modules` and run there.

- `@node-rs/argon2` hashed and verified.
- `@valkey/valkey-glide` loaded its add-on and failed to connect to `127.0.0.1:1` with `ClosingError`, as expected.
- `redis` 6 failed to connect with `ECONNREFUSED`, as expected.
- The AOT build printed 18 warnings: 2 × TS100064 for the napi-rs loader's `require`, and 16 × TS100150 for the other platforms' binding packages, `@opentelemetry/api` and `@node-rs/xxhash`.

## What the build tools report

- `bun check --aot --explain=json`: 2 warnings across all programs, both in the generated Effect module. The `new Function` sites at `decode.js:650` and `SchemaJITCompiler.js:36` appear only as notes ("can't tell which function gets called"). The 4.4x slower decoding gets no warning.
- `bun compile --trim --explain=trim` names them: "blocked by eval: the program calls eval() or new Function() … at node_modules/drizzle-orm/postgres/client/dist/decode.js:650:17", and `mapper.js:22:7`, the check whether `new Function` works. For Effect: `SchemaJITCompiler.js:22:7` and `:36:27`. For Drizzle's `jit` it points at `drizzle-orm/entity.js:11:27` (`Function.prototype[Symbol.hasInstance]`), not at `utils.js:52`.
- Build logs: "4 regular expressions in hono are compiled at run time".

## Not checked

- Linux, and other machines.
- A Postgres server: the wire-protocol runs used PGlite in the same process.
- Node for Hono, Effect and Drizzle's `/postgres` decoding; Cloudflare Workers for anything. What Drizzle does where `new Function` throws comes from its source above.
- Drizzle's `.prepare()` behind a connection pooler such as PgBouncer.
- Throughput under concurrent load: every case ran one request or query at a time.

## Reproduce

<details>
<summary>Build and run</summary>

```sh
bun compile src/<name>.ts --outfile out/<name>-aot
bun compile src/<name>.ts --no-aot --outfile out/<name>-noaot
bun compile src/<name>.ts --disallow-code-generation-from-strings --outfile out/<name>-noeval
bun run src/<name>.ts; out/<name>-aot; out/<name>-noaot; out/<name>-noeval   # 5 times, interleaved
node src/drizzle-node.ts; node src/drizzle-node.ts rev                        # 2 times each
node src/argon2-node.ts                                                       # 5 times
bun src/effect-gen-aot.ts                                                     # before building effect.ts
```

</details>

<details>
<summary>Source</summary>

```ts
// src/bench.ts: prints one JSON line per case, the median ms per batch of `iters` calls.
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]!; };
export function bench(name: string, fn: () => unknown, iters: number, samples = 9): void {
  for (let i = 0; i < Math.min(iters, 1000); i++) fn();
  const t: number[] = [];
  for (let s = 0; s < samples; s++) {
    const t0 = Bun.nanoseconds();
    for (let i = 0; i < iters; i++) fn();
    t.push((Bun.nanoseconds() - t0) / 1e6);
  }
  console.log(JSON.stringify({ name, iters, ms: +med(t).toFixed(3) }));
}
export async function benchAsync(name: string, fn: () => Promise<unknown>, iters: number, samples = 9): Promise<void> {
  for (let i = 0; i < Math.min(iters, 200); i++) await fn();
  const t: number[] = [];
  for (let s = 0; s < samples; s++) {
    const t0 = Bun.nanoseconds();
    for (let i = 0; i < iters; i++) await fn();
    t.push((Bun.nanoseconds() - t0) / 1e6);
  }
  console.log(JSON.stringify({ name, iters, ms: +med(t).toFixed(3) }));
}
```

```ts
// src/pgdecode.ts
import { RowMappers } from "drizzle-orm/postgres/client/dist/mapper";
import { defaultDecoders } from "drizzle-orm/postgres/client/dist/decode";
import { bench } from "./bench";

const cols: { name: string; oid: number; format: "text" }[] = [
  { name: "id", oid: 23, format: "text" }, { name: "name", oid: 25, format: "text" },
  { name: "email", oid: 25, format: "text" }, { name: "age", oid: 23, format: "text" },
  { name: "active", oid: 16, format: "text" }, { name: "score", oid: 701, format: "text" },
  { name: "created_at", oid: 1184, format: "text" }, { name: "meta", oid: 3802, format: "text" },
];
const rows: Buffer[] = [];
for (let i = 0; i < 1000; i++) {
  const cells = [String(i), `user ${i}`, `u${i}@example.com`, String(20 + (i % 50)), i % 2 ? "t" : "f",
    String(i * 1.5), "2026-12-20 11:43:00.123+00", JSON.stringify({ plan: "pro", n: i })];
  const parts: Buffer[] = [Buffer.from([0, cells.length])];
  for (const c of cells) { const b = Buffer.from(c); const l = Buffer.alloc(4); l.writeInt32BE(b.length); parts.push(l, b); }
  rows.push(Buffer.concat(parts));
}
let sink: unknown;
for (const decode of ["auto", "jit", "interpreted"] as const) {
  let m: RowMappers;
  try { m = new RowMappers(decode, defaultDecoders); } catch { console.error(`${decode}: refused`); continue; }
  for (const mode of ["object", "array"] as const) {
    const map = m.forCols(cols, mode);
    bench(`pg-decode ${decode} ${mode} 1000 rows`, () => { for (const r of rows) sink = map(r, 0); }, 50);
  }
}
if (!sink) throw new Error("no rows");
```

```ts
// src/pgwire.ts: run with PG_DECODE=auto and PG_DECODE=interpreted.
import { PGlite } from "@electric-sql/pglite";
import { createPool } from "drizzle-orm/postgres/client/pglite";
import { drizzle } from "drizzle-orm/postgres";
import { integer, pgTable, text, boolean, doublePrecision, timestamp, jsonb } from "drizzle-orm/pg-core";
import { gt, sql } from "drizzle-orm";
import { benchAsync } from "./bench";

const users = pgTable("users", {
  id: integer("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull(), age: integer("age").notNull(),
  active: boolean("active").notNull(), score: doublePrecision("score").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  meta: jsonb("meta").$type<{ plan: string; n: number }>().notNull(),
});
const pg = await PGlite.create();
await pg.exec(`create table users (id int primary key, name text not null, email text not null, age int not null, active bool not null, score float8 not null, created_at timestamptz not null, meta jsonb not null);
insert into users select i, 'user '||i, 'u'||i||'@example.com', 20+i%50, i%2=1, i*1.5, now(), jsonb_build_object('plan','pro','n',i) from generate_series(1,5000) i;`);
let sink: unknown;
const decode = (process.env.PG_DECODE ?? "auto") as "auto" | "jit" | "interpreted";
const db = drizzle({ client: createPool(pg, { decode }) });
const page = db.select().from(users).where(gt(users.id, sql.placeholder("after"))).limit(1000).prepare("page");
let n = 0;
await benchAsync(`pg-wire drizzle select 1000 rows decode=${decode}`, async () => { sink = await page.execute({ after: (n++ % 4) * 1000 }); }, 20, 9);
const one = db.select().from(users).where(gt(users.id, sql.placeholder("after"))).limit(1).prepare("one");
await benchAsync(`pg-wire drizzle select 1 row decode=${decode}`, async () => { sink = await one.execute({ after: n++ % 4000 }); }, 500, 9);
if (!(sink as unknown[]).length) throw new Error("no rows");
await pg.close();
```

```ts
// src/drizzle.ts (Bun). src/drizzle-node.ts is the same for `bun-sqlite` with `DatabaseSync` from "node:sqlite",
// `drizzle` from "drizzle-orm/node-sqlite", `client.exec(ddl)`, and `performance.now()` in place of `Bun.nanoseconds()`;
// its first argument "rev" runs `jit: true` first.
import { Database } from "bun:sqlite";
import { SQL } from "bun";
import { eq, gt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { drizzle as drizzleBunSql } from "drizzle-orm/bun-sql/sqlite";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { bench, benchAsync } from "./bench";

const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  age: integer("age").notNull(),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull(),
});
const ddl = "create table users (id integer primary key autoincrement, name text not null, email text not null, age integer not null, tags text not null)";
const seed = Array.from({ length: 1000 }, (_, i) => ({ name: `user ${i}`, email: `u${i}@example.com`, age: i % 90, tags: ["a", "b"] }));
let sink: unknown;

for (const jit of [false, true]) {
  const client = new Database(":memory:");
  client.run(ddl);
  const db = drizzle({ client, jit });
  for (let i = 0; i < seed.length; i += 500) db.insert(users).values(seed.slice(i, i + 500)).run();
  const byId = db.select().from(users).where(eq(users.id, sql.placeholder("id"))).prepare();
  const page = db.select().from(users).where(gt(users.id, sql.placeholder("after"))).limit(100).prepare();
  let n = 0;
  bench(`bun-sqlite jit=${jit} by-id built per call`, () => { sink = db.select().from(users).where(eq(users.id, (n++ % 1000) + 1)).get(); }, 20000);
  bench(`bun-sqlite jit=${jit} by-id prepared`, () => { sink = byId.get({ id: (n++ % 1000) + 1 }); }, 20000);
  bench(`bun-sqlite jit=${jit} 100 rows built per call`, () => { sink = db.select().from(users).where(gt(users.id, n++ % 900)).limit(100).all(); }, 2000);
  bench(`bun-sqlite jit=${jit} 100 rows prepared`, () => { sink = page.all({ after: n++ % 900 }); }, 2000);
  client.close();
}
for (const jit of [false, true]) {
  const client = new SQL({ adapter: "sqlite", filename: ":memory:", safeIntegers: true });
  await client.unsafe(ddl);
  const db = drizzleBunSql({ client, jit });
  for (let i = 0; i < seed.length; i += 500) await db.insert(users).values(seed.slice(i, i + 500));
  const page = db.select().from(users).where(gt(users.id, sql.placeholder("after"))).limit(100).prepare();
  let n = 0;
  await benchAsync(`bun-sql-sqlite jit=${jit} 100 rows prepared`, async () => { sink = await page.all({ after: n++ % 900 }); }, 1000);
  await benchAsync(`bun-sql-sqlite jit=${jit} 100 rows built per call`, async () => { sink = await db.select().from(users).where(gt(users.id, n++ % 900)).limit(100); }, 1000);
  await client.close();
}
if (!sink) throw new Error("no rows");
```

```ts
// src/effect-schemas.ts
import { Schema } from "effect";
const mk = () =>
  Schema.Array(
    Schema.Struct({
      name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
      email: Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
      age: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 150 })),
      tags: Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(20))).check(Schema.isMaxLength(10)),
    }),
  );
export const Interp = mk();
export const Jit = mk();
export const Aot = mk();

// src/effect-gen-aot.ts: the build step, writes the decoder for `Aot` to a source file.
import { SchemaAOTCompiler } from "effect/schema";
import { Aot } from "./effect-schemas";
await Bun.write(new URL("./effect-schemas.aot.js", import.meta.url), SchemaAOTCompiler.compile([{ ast: Aot.ast, operations: ["decode"] }]));

// src/effect.ts
import { Effect, Schema } from "effect";
import { SchemaJITCompiler } from "effect/schema";
import { Aot, Interp, Jit } from "./effect-schemas";
import { install } from "./effect-schemas.aot.js";
import { bench } from "./bench";

SchemaJITCompiler.enable(Jit.ast);
install([Aot.ast]);
const records = Array.from({ length: 100_000 }, (_, i) => ({ name: `user ${i}`, email: `u${i}@example.com`, age: i % 90, tags: ["a", "b"] }));
const bad = [...records.slice(0, 10), { name: "", email: "x", age: 1.5, tags: [] }];
let sink: unknown;
const errs: string[] = [];
for (const [mode, s] of [["interpreted", Interp], ["jit", Jit], ["aot-module", Aot]] as const) {
  const decode = Schema.decodeUnknownSync(s);
  const out = decode(records);
  if (JSON.stringify(out) !== JSON.stringify(records)) throw new Error(`${mode}: output differs`);
  try { decode(bad); errs.push("no error"); } catch (e) { errs.push(String(e)); }
  bench(`schema decode ${mode} 100k records`, () => { sink = decode(records); }, 1, 11);
}
if (new Set(errs).size !== 1) throw new Error(`error text differs:\n${errs.join("\n---\n")}`);
const prog = (n: number) =>
  Effect.gen(function* () {
    const a = yield* Effect.succeed(n);
    const b = yield* Effect.sync(() => a + 1);
    const c = yield* Effect.map(Effect.succeed(b), (x) => x * 2);
    if (c < 0) return yield* Effect.fail("neg");
    return c;
  });
let n = 0;
bench("Effect.gen 4 yields runSync", () => { sink = Effect.runSync(prog(n++)); }, 100_000);

// src/effectgen.ts
function* g(n: number) { const a: number = yield n; const b: number = yield a + 1; return b * 2; }
bench("plain generator 3 steps", () => { const it = g(n++); let r = it.next(); r = it.next(r.value as number); r = it.next(r.value as number); sink = r.value; }, 100_000);
const viaGen = (x: number) => Effect.gen(function* () { const a = yield* Effect.succeed(x); const b = yield* Effect.sync(() => a + 1); return yield* Effect.map(Effect.succeed(b), (y) => y * 2); });
const viaPipe = (x: number) => Effect.succeed(x).pipe(Effect.flatMap((a) => Effect.sync(() => a + 1)), Effect.flatMap((b) => Effect.map(Effect.succeed(b), (y) => y * 2)));
bench("Effect.gen 3 yields runSync", () => { sink = Effect.runSync(viaGen(n++)); }, 100_000);
bench("Effect pipe/flatMap same program runSync", () => { sink = Effect.runSync(viaPipe(n++)); }, 100_000);
const fixed = Effect.gen(function* () { const a = yield* Effect.succeed(1); return a + 1; });
bench("Effect.runSync of a prebuilt Effect.gen", () => { sink = Effect.runSync(fixed); }, 100_000);
```

```ts
// src/hono.ts. src/hono-router.gen.js holds PreparedRegExpRouter's parameters for `paths`,
// written at build time with `serializeInitParams(buildInitParams({ paths }))` from "hono/router/reg-exp-router".
import { Hono } from "hono";
import { Hono as Quick } from "hono/quick";
import { Hono as Tiny } from "hono/tiny";
import { PreparedRegExpRouter } from "hono/router/reg-exp-router";
import { LinearRouter } from "hono/router/linear-router";
import { TrieRouter } from "hono/router/trie-router";
import params from "./hono-router.gen.js";
import { benchAsync } from "./bench";

export const paths: string[] = [];
for (let i = 0; i < 50; i++) paths.push(`/api/v1/res${i}`, `/api/v1/res${i}/:id`, `/api/v1/res${i}/:id/items`, `/api/v1/res${i}/:id/items/:itemId`);
const make = (app: Hono) => {
  for (const p of paths) app.get(p, (c) => c.json({ path: p, id: c.req.param("id") ?? null, item: c.req.param("itemId") ?? null }));
  return app;
};
const apps: [string, () => Hono][] = [
  ["default (Smart: RegExp+Trie)", () => make(new Hono())],
  ["prepared RegExpRouter (build step)", () => make(new Hono({ router: new PreparedRegExpRouter(...(params as unknown as ConstructorParameters<typeof PreparedRegExpRouter>)) as never }))],
  ["TrieRouter", () => make(new Hono({ router: new TrieRouter() }))],
  ["LinearRouter", () => make(new Hono({ router: new LinearRouter() }))],
  ["hono/quick", () => make(new Quick() as unknown as Hono)],
  ["hono/tiny", () => make(new Tiny() as unknown as Hono)],
];
const urls = Array.from({ length: 64 }, (_, i) => `http://x/api/v1/res${(i * 7) % 50}/${i}/items/${i * 3}`);
urls.push("http://x/api/v1/res49", "http://x/api/v1/res25/9");
for (const [name, mk] of apps) {
  const t0 = Bun.nanoseconds();
  const app = mk();
  const r = await app.fetch(new Request(urls[0]!));
  console.log(JSON.stringify({ name: `hono first request ${name}`, iters: 1, ms: +((Bun.nanoseconds() - t0) / 1e6).toFixed(3) }));
  if (((await r.json()) as { item: string }).item !== "0") throw new Error(name);
  let n = 0;
  await benchAsync(`hono fetch+json ${name}`, async () => { const res = await app.fetch(new Request(urls[n++ % urls.length]!)); await res.text(); }, 20_000);
}
```

```ts
// src/argon2-node.ts (Node; on Bun, src/auth.ts runs the same cases with `benchAsync`, plus `Bun.password` and jose).
import { argon2 as nodeArgon2, argon2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import * as rs from "@node-rs/argon2";

const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
async function bench(name: string, fn: () => Promise<unknown>, iters: number, samples = 7): Promise<void> {
  for (let i = 0; i < Math.min(iters, 200); i++) await fn();
  const t: number[] = [];
  for (let s = 0; s < samples; s++) {
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) await fn();
    t.push(performance.now() - t0);
  }
  console.log(JSON.stringify({ name, iters, ms: +med(t).toFixed(3) }));
}
const pw = "correct horse battery staple";
const p = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const salt = Buffer.alloc(16, 7);
const viaRs = rs.hashRawSync(pw, { algorithm: rs.Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32, salt });
if (!argon2Sync("argon2id", { message: pw, nonce: salt, ...p }).equals(viaRs)) throw new Error("outputs differ");
const argon2 = promisify(nodeArgon2);
let ok = 0;
await bench("node:crypto argon2id hash+verify", async () => {
  const s = randomBytes(16);
  const h = await argon2("argon2id", { message: pw, nonce: s, ...p });
  ok += timingSafeEqual(h, await argon2("argon2id", { message: pw, nonce: s, ...p })) ? 1 : 0;
}, 10);
await bench("@node-rs/argon2 argon2id hash+verify", async () => {
  const h = await rs.hash(pw, { algorithm: rs.Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  ok += (await rs.verify(h, pw)) ? 1 : 0;
}, 10);
if (ok === 0) throw new Error("nothing verified");
// On Bun: await Bun.password.hash(pw, { algorithm: "argon2id", memoryCost: 19456, timeCost: 2 }) and Bun.password.verify(pw, h).
```

</details>
