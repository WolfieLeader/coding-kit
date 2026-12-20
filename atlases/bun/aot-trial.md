# AOT trial

A small Hono + zod + Drizzle service and a CLI, built three ways (`bun run`, `bun compile --no-aot`, `bun compile`) and measured for build time, size, cold start, throughput, memory and zod validation speed. Run on 2026-12-20. The same service was built with `--aot-order` on Linux the same day ([`--aot-order` on Linux](#--aot-order-on-linux)). Snapshot basis: [README.md](README.md).

## Findings

| Count | What was measured |
| ---: | --- |
| 2.8x | Faster cold start of the AOT server than `bun run` (14.1 against 39.7 ms to listening), with 2.3x less peak memory (25.2 against 57.7 MiB). |
| 0.93x–1.00x | AOT throughput against `bun run`, per endpoint. AOT was not faster under load. |
| 2.4x | Less memory in the AOT server after load than under `bun run` (44 against 107 MiB). |
| 2.8x | Throughput gained on `GET /user/:id` in the AOT server by preparing the Drizzle query once at startup (2.5x under `bun run`). |
| 28–30% | Throughput lost to `--aot-harden=proof-checks,bounds-checks` on the endpoints that query the database. |
| 15x | Faster zod validation in the AOT executable with a parser written to a source file at build time, against zod's default (3.3 against 50 ms for 100,000 records, medians). |
| 6x | Slower `z.compile()` in the AOT executable than under `bun run` (17 against 2.8 ms, medians), because the AOT executable interprets the parser zod builds with `new Function`. |
| 2 | `--explain` warnings in the service's own code that remain after every query is prepared once. Both are Drizzle query-builder calls. |
| −0.10 ms | Median change in cold start from `--aot-order` on Linux, over 100 interleaved pairs (17.04 against 17.27 ms). The ordered build was faster in 54 of 100. Bun's docs report 1.67 s to 0.69 s for one large CLI. |

## Method

- Machine: Apple M5 Pro, 18 cores, macOS 27.0.1. Linux only for `--aot-order` ([`--aot-order` on Linux](#--aot-order-on-linux)).
- Bun: the darwin-arm64 binary from npm `@oven/bun-darwin-aarch64@1.5.0` (`bun --revision`: `1.5.0+9749a871a`).
- Packages: `hono` 5.0.3, `zod` 4.6.7, `drizzle-orm` 0.45.4 and `@types/bun` 1.5.0, the `latest` npm tags on 2026-12-20, each published more than 24 hours before.
- The service: `Bun.serve` with `idleTimeout: 30` around a Hono app, and Drizzle on an in-memory `bun:sqlite` database seeded with 1,000 rows. Routes: `GET /health`, `GET /user/:id`, `GET /users?limit=50`, `POST /validate` (zod `safeParse` of a 4-field object) and `POST /users` (validate and insert). The `app` variant builds each query per request; the `prepared` variant builds and prepares each query once at startup. Source: [Reproduce](#reproduce).
- The CLI: reads a JSON file of records, validates it with a zod array schema, and prints totals. Inputs of 10 and 100,000 records (8.7 MB).
- tsconfig: Bun's recommended options ([practices.md](practices.md#tsconfig)) plus `exactOptionalPropertyTypes`.
- Correctness: 10 `bun:test` tests over both service variants passed under `bun test`, `bun test --aot` and `bun test --aot` with `ZOD_JITLESS=1`. Every zod mode of the CLI printed byte-identical output for the 100,000 valid records, and the same `ZodError` for an invalid record, under `bun run` and in both AOT builds (10 of 10 runs for each input).
- Cold start: `hyperfine 2.0.0 -N`, 3 warm-up runs and 30 measured runs (CLI on 100,000 records: 10). The server exits as soon as `Bun.serve` returns. Memory is the peak resident memory hyperfine reports.
- Load: `bombardier` 1.2.6, 50 connections, 8 s per endpoint after a 3 s warm-up, one run per variant, started when the 1-minute load average had stayed under 4 for 30 s. The load generator ran on the same machine. An earlier full run, before the by-id route got its current path, agreed within 5% on 30 of 32 endpoint runs. A run made while other work loaded the machine was discarded, and the last variant was run again alone after the machine got busy during it. Memory is the server's resident memory after the last endpoint.

## Build

| Build | Command | Bundle + check + compile | Server size | CLI size |
| --- | --- | ---: | ---: | ---: |
| No AOT | `bun compile --no-aot` | 12 + — + 24 ms | 139.8 MB | 139.7 MB |
| AOT | `bun compile` | 48 + 42 + 156 ms | 61.4 MB | 60.2 MB |
| AOT, trimmed | `bun compile --trim` | 39 + 40 + 157 ms | 53.0 MB | 44.9 MB |
| AOT, no eval | `bun compile --disallow-code-generation-from-strings` | — | 57.0 MB | 36.3 MB with `--trim` |

- `--trim` kept APIs the code doesn't call, and its build log gave the reason: "the program calls eval() or new Function()", at `node_modules/zod/v4/core/util.js:229`. That line is zod's `new Function("")` probe. With `--disallow-code-generation-from-strings` as well, the CLI shrank from 44.9 to 36.3 MB.
- Every AOT build log ended with "3 regular expressions in hono are compiled at run time" and "10 regular expressions in zod are compiled at run time".

## Cold start

| Build | Server to listening | Peak memory | CLI, 10 records | CLI, 100,000 records |
| --- | ---: | ---: | ---: | ---: |
| `bun run` | 39.7 ± 7.3 ms | 57.7 MiB | 20.7 ± 1.3 ms | 67.8 ± 1.7 ms |
| `--no-aot` | 24.2 ± 2.1 ms | 36.0 MiB | 12.0 ± 1.4 ms | 69.9 ± 5.1 ms |
| AOT | 14.1 ± 1.0 ms | 25.2 MiB | 10.1 ± 1.6 ms | 81.5 ± 3.3 ms |
| AOT `--trim` | 14.3 ± 1.4 ms | 25.0 MiB | 9.7 ± 1.1 ms | 82.4 ± 3.8 ms |
| AOT `--disallow-code-generation-from-strings` | 13.3 ± 1.0 ms | 26.1 MiB | 8.6 ± 0.7 ms (with `--trim`) | 73.1 ± 3.5 ms (with `--trim`) |
| AOT `--aot-harden` | 16.4 ± 1.0 ms | 29.3 MiB | — | — |

On 100,000 records, the AOT CLI was 20% slower than `bun run`: the time goes to zod validation ([Zod](#zod)).

## Load

Requests per second, and the server's resident memory after all four endpoints.

| Build | `/health` | `/user/42` | `/users?limit=50` | `/validate` | Memory |
| --- | ---: | ---: | ---: | ---: | ---: |
| `bun run` | 187,932 | 70,794 | 34,675 | 165,239 | 107 MiB |
| `bun run`, prepared | 188,188 | 178,569 | 47,819 | 159,958 | 82 MiB |
| `--no-aot` | 187,706 | 70,594 | 34,262 | 170,267 | 94 MiB |
| AOT | 188,737 | 65,533 | 32,934 | 161,624 | 44 MiB |
| AOT, `ZOD_JITLESS=1` | 188,130 | 64,720 | 32,908 | 159,731 | 42 MiB |
| AOT `--disallow-code-generation-from-strings` | 185,410 | 64,642 | 31,894 | 155,546 | 42 MiB |
| AOT `--aot-harden` | 189,676 | 46,989 | 22,966 | 141,915 | 44 MiB |
| AOT, prepared | 189,946 | 181,455 | 48,694 | 163,842 | 44 MiB |

p99 latency stayed between 0.5 and 4.2 ms; no request failed. The full table, with mean, p50 and p99 latency, is in [Reproduce](#reproduce).

## Zod

Zod 4.6.7 has three ways to speed up parsing, and all of them generate JavaScript with `new Function` at runtime:

- By default, an object schema generates its own parser when `new Function("")` works (`v4/core/schemas.js:1194-1196` and `v4/core/util.js:218-234` in the npm package `zod@4.6.7`).
- `z.compile(schema)` returns a copy with one generated parser for the whole schema. Invalid input falls back to the regular parser, "so error reporting stays identical" (README "AOT compilation"). The parser is built with `new F(...constantNames, factoryCode)` (`v4/core/compile.js:184`).
- `import "zod/compile"` does the same for every schema created after it. It is off when `z.config({ jitless: true })` is set; a direct `z.compile()` call is not.

`z.withParser(schema, parser)` installs a parser that was made elsewhere. Its doc comment: "This is for a build-time or native compiler that produces a parser where `new Function` is unavailable" (`v4/core/compile.d.ts:56-57`). The trial wrote the parser that `compileFn(schema, { debug: true })` generates (`@internal` in `compile.d.ts:60-64`) to a `.js` file at build time, so `bun compile` compiled it like the rest of the program. For this schema the parser needed two values from zod: `util.codePointLength` and `regexes.email`.

Validation time for 100,000 records, after a first parse, over 10 more parses:

| Mode | `bun run` | AOT | AOT `--disallow-code-generation-from-strings` |
| --- | ---: | ---: | ---: |
| zod default | 25.1–28.6 ms | 48.8–58.5 ms | 42.7–46.6 ms |
| `ZOD_JITLESS=1` | 30.7–34.2 ms | 42.8–45.8 ms | — |
| `z.compile()` | 2.7–4.6 ms | 16.4–18.2 ms | 43.5–47.2 ms (fell back) |
| Prebuilt parser with `z.withParser()` | 2.6–4.3 ms | 2.7–4.2 ms | 2.7–4.4 ms |

The whole CLI on 100,000 records, cold:

| Mode | `bun run` | AOT |
| --- | ---: | ---: |
| zod default | 67.1 ± 1.0 ms | 79.2 ± 1.1 ms |
| `ZOD_JITLESS=1` | 73.9 ± 1.0 ms | 72.3 ± 1.0 ms |
| `z.compile()` | 42.8 ± 2.1 ms | 37.9 ± 0.2 ms |
| `import "zod/compile"` | 42.5 ± 1.1 ms | 37.4 ± 0.6 ms |
| Prebuilt parser | 41.2 ± 0.5 ms | 24.6 ± 0.4 ms |

| Says | Actually, in this trial |
| --- | --- |
| Bun: for zod 4, "Call `z.config({ jitless: true })` before you create a schema" ([compatibility.mdx:319](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L319)). | `jitless` made AOT validation about 11% faster (44.7 against 50.4 ms, medians). A prebuilt parser made it 15x faster (3.3 ms). |
| Zod's README calls `z.compile` "AOT compilation". | The parser is generated at runtime with `new Function`. In a Bun AOT executable it runs interpreted, at 17 ms against 2.8 ms under `bun run`. With `--disallow-code-generation-from-strings` it falls back to the regular parser without an error. |

## Explain report

`bun check --aot --explain src/server.ts`:

| Service variant | Own code at full speed | Packages at full speed | Warnings in own code |
| --- | ---: | ---: | ---: |
| Builds each query per request | 62.5% (10 of 16) | 39.8% (2,192 of 5,503) | 2 |
| Prepares each query once at startup | 85% (17 of 20) | 39.5% (2,193 of 5,543) | 2 |

- Both warnings read "Code that the compiler can't see can change the fields of 'SQLiteInsertBuilder' objects" (and `'SQLiteSelectBase'`), on the Drizzle builder calls, with the fix "Pass on only the values that are needed". In the prepared variant they point at the calls made once at startup.
- The report also listed 13 `TS100058` warnings ("the pattern of this regular expression isn't a constant") in `hono` and `zod`, and left out 859 places in packages (zod 403, drizzle-orm 295, hono 161).
- Preparing the queries left the warning count at 2 and raised `/user/42` from 65,533 to 181,455 requests per second.

## `--aot-order` on Linux

Run on 2026-12-20 in a container from `oven/bun:1.5.0` (Debian 13, arm64, `bun --revision`: `1.5.0+9749a871a`) on Linux 7.0.12-linuxkit, with 18 CPUs and 8 GB, in Docker Desktop 29.8.0 on the machine above. Same packages and service, the variant that builds each query per request. The server exits as soon as `Bun.serve` returns.

```sh
bun compile src/server.ts --outfile out/server-aot
bun compile src/server.ts --aot-record-order --outfile out/server-recording
EXIT_AFTER_LISTEN=1 PORT=0 BUN_AOT_ORDER_OUT=prof/server.order ./out/server-recording
bun compile src/server.ts --aot-order=prof/server.order --outfile out/server-ordered
```

| | `bun compile` | `--aot-order` |
| --- | ---: | ---: |
| Executable | 73,584,304 B | 73,584,304 B |
| Warm start, median of 200 | 5.67 ms | 5.57 ms |
| Cold start, median of 120 | 18.25 ms | 17.43 ms |
| Cold start, mean ± sd of 120 | 18.63 ± 3.14 ms | 17.57 ± 1.24 ms |
| Cold start, median of 100 interleaved pairs | 17.27 ms | 17.04 ms |
| Peak memory, mean of the 120 cold starts | 30.9 MiB | 30.0 MiB |
| Disk blocks read per cold start, median | 142,400 | 142,400 |

- The profile was 11,473 bytes: `aot-order v1`, 98 module lines and 276 function lines.
- The two builds differed in 2,205,651 bytes. Two plain builds made back to back differed in 21 bytes, the build id. Both map a 2,555,904-byte program section at file offset `0x43a0000` (`strace`). The rest of the file is the Bun runtime.
- Warm and cold: `hyperfine 2.0.0 -N`, 4 rounds with the order swapped each round, 50 warm runs after 5 warm-ups, and 30 cold runs with `--prepare 'sync; echo 3 > /proc/sys/vm/drop_caches'`, per build and round. Round medians ranged 5.34 to 6.83 ms warm and 16.43 to 18.58 ms cold, for either build.
- Interleaved pairs: drop the page cache, start one build, drop it again, start the other, alternating which goes first. Ordered minus plain: median −0.10 ms (p25 −0.82, p75 0.43).
- On an ext4 volume instead of the overlay filesystem: −0.41 ms with the default 8 MiB readahead (ordered faster in 60 of 100), and −0.18 ms with 128 KiB (58 of 100). At 128 KiB the ordered build read 2.1% fewer blocks (51,104 against 52,192) and left 24.0 against 24.6 MiB of the executable in the page cache after one start (`fincore`).
- The 1-minute load average stayed between 0.14 and 0.51.
- `drop_caches` empties the Linux page cache. Docker Desktop's disk image sits in the macOS page cache, so a cold read here comes from host memory, not from the SSD.

| Bun's docs | In this trial |
| --- | --- |
| "In one large CLI application, cold start went from 1.67s to 0.69s and memory at startup dropped by 66 MB." ([aot.mdx:149](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L149)) | A small service started 0.1 to 0.4 ms faster, inside the spread of the runs, with 0.9 MiB less peak memory. |
| "builds stay reproducible" ([aot.mdx:174](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L174)) | Two plain builds of the same source, made back to back, differ in 21 bytes, the build id. |
| "A recording run is several times slower." ([aot.mdx:175](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L175)) | One recording start took 47 ms, against about 6 ms warm for the plain build. |

## Not checked

- A disk cache that is cold on the host as well, x86-64 Linux, and a large program, where Bun's docs report the `--aot-order` gain.
- Node.js 26 as a baseline.
- A real database over the network. SQLite in memory makes the database cost small and the framework cost large.
- Timed schemas with callbacks such as `refine` or `transform`. The timed schema has none.

## Reproduce

<details>
<summary>Service and CLI source</summary>

`package.json` dependencies: `"drizzle-orm": "0.45.4"`, `"hono": "5.0.3"`, `"zod": "4.6.7"`, dev `"@types/bun": "1.5.0"`. `tsconfig.json` as in [practices.md](practices.md#tsconfig).

```ts
// src/config.ts: must run before any schema is created.
import { z } from "zod";
if (process.env.ZOD_JITLESS === "1") z.config({ jitless: true });

// src/schemas.ts
import { z } from "zod";
export const NewUser = z.object({
  name: z.string().min(1).max(100),
  email: z.email(),
  age: z.int().min(0).max(150),
  tags: z.array(z.string().min(1).max(20)).max(10),
});
export const Records = z.array(NewUser);

// src/db.ts
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  age: integer("age").notNull(),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull(),
});
export function createDb(seed: number) {
  const client = new Database(":memory:");
  client.run(
    "create table users (id integer primary key autoincrement, name text not null, email text not null, age integer not null, tags text not null)",
  );
  const db = drizzle({ client });
  const rows = Array.from({ length: seed }, (_, i) => ({
    name: `user ${i}`,
    email: `user${i}@example.com`,
    age: i % 90,
    tags: ["a", "b"],
  }));
  for (let i = 0; i < rows.length; i += 500) db.insert(users).values(rows.slice(i, i + 500)).run();
  return db;
}
export type Db = ReturnType<typeof createDb>;

// src/app-prepared.ts (src/app.ts builds the same queries inside each handler)
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { type Db, users } from "./db.ts";
import { NewUser } from "./schemas.ts";
export function createApp(db: Db) {
  const byId = db.select().from(users).where(eq(users.id, sql.placeholder("id"))).prepare();
  const list = db.select().from(users).limit(sql.placeholder("limit")).prepare();
  const insert = db
    .insert(users)
    .values({
      name: sql.placeholder("name"),
      email: sql.placeholder("email"),
      age: sql.placeholder("age"),
      tags: sql.placeholder("tags"),
    })
    .returning()
    .prepare();
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/user/:id", (c) => {
    const row = byId.get({ id: Number(c.req.param("id")) });
    return row ? c.json(row) : c.json({ error: "not found" }, 404);
  });
  app.get("/users", (c) => c.json(list.all({ limit: Math.min(Number(c.req.query("limit") ?? 50), 200) })));
  app.post("/validate", async (c) => {
    const parsed = NewUser.safeParse(await c.req.json());
    return parsed.success ? c.json(parsed.data) : c.json({ error: parsed.error.issues.length }, 400);
  });
  app.post("/users", async (c) => {
    const parsed = NewUser.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.issues.length }, 400);
    return c.json(insert.get(parsed.data), 201);
  });
  return app;
}

// src/server.ts (src/server-prepared.ts imports ./app-prepared.ts)
import "./config.ts";
import { createApp } from "./app.ts";
import { createDb } from "./db.ts";
const app = createApp(createDb(1000));
const server = Bun.serve({ port: Number(process.env.PORT ?? 3000), idleTimeout: 30, fetch: app.fetch });
if (process.env.EXIT_AFTER_LISTEN === "1") {
  await server.stop();
  process.exit(0);
}

// src/cli-variants.ts
import "./config.ts";
import { parseArgs } from "node:util";
import * as z from "zod";
import { parseRecords } from "./records.gen.js";
import { Records } from "./schemas.ts";
const { values } = parseArgs({
  options: { file: { type: "string" }, mode: { type: "string" }, repeat: { type: "string" } },
});
if (!values.file) throw new Error("usage: cli --file <records.json> --mode default|compile|prebuilt [--repeat N]");
const schema =
  values.mode === "compile" ? z.compile(Records) : values.mode === "prebuilt" ? z.withParser(Records, parseRecords) : Records;
const input: unknown = await Bun.file(values.file).json();
const times: number[] = [];
let records = schema.parse(input);
for (let i = 1; i < Number(values.repeat ?? 1); i++) {
  const start = performance.now();
  records = schema.parse(input);
  times.push(Math.round((performance.now() - start) * 10) / 10);
}
if (times.length > 0) console.error(JSON.stringify({ mode: values.mode ?? "default", times }));
const byTag = new Map<string, number>();
let ageSum = 0;
for (const r of records) {
  ageSum += r.age;
  for (const t of r.tags) byTag.set(t, (byTag.get(t) ?? 0) + 1);
}
console.log(JSON.stringify({ count: records.length, meanAge: ageSum / records.length, tags: Object.fromEntries(byTag) }));

// src/cli.ts, used for the cold-start table, is cli-variants.ts without --mode and --repeat.

// src/cli-shim.ts
import "zod/compile";
import "./cli-variants.ts";
```

</details>

<details>
<summary>Prebuilt parser generator</summary>

```ts
// gen-parser.ts: bun gen-parser.ts src/records.gen.js
import { compileFn } from "zod/v4/core";
import { Records } from "./src/schemas.ts";
const fn = compileFn(Records, { debug: true });
if (!fn.definite) throw new Error("parser is not definite");
const [header, ...body] = fn.code!.split("\n");
if (header !== "// Constants: INVALID, c0, c1") throw new Error(`unexpected constants: ${header}`);
await Bun.write(
  process.argv[2]!,
  `import { INVALID, regexes, util } from "zod";
const c0 = util.codePointLength;
const c1 = regexes.email;
export function parseRecords(input) {
${body.join("\n")}
}
`,
);
```

</details>

<details>
<summary>Commands</summary>

```sh
bun check --aot --explain src/server.ts
bun test && bun test --aot && ZOD_JITLESS=1 bun test --aot
bun compile src/server.ts --outfile out/server-aot
bun compile src/server.ts --no-aot --outfile out/server-noaot
bun compile src/server.ts --aot-harden=proof-checks,bounds-checks --outfile out/server-aot-harden
EXIT_AFTER_LISTEN=1 PORT=0 hyperfine -N -w 3 -r 30 \
  -n "bun run" "bun run src/server.ts" -n aot out/server-aot
PORT=38080 out/server-aot &
bombardier -c 50 -d 8s -l http://127.0.0.1:38080/user/42
bombardier -c 50 -d 8s -l -m POST -H 'content-type: application/json' \
  -b '{"name":"Ada Lovelace","email":"ada@example.com","age":36,"tags":["math","engines","poetry"]}' \
  http://127.0.0.1:38080/validate
```

</details>

<details>
<summary>Load results with latency</summary>

| Build | Endpoint | req/s | Mean | p50 | p99 |
| --- | --- | ---: | ---: | ---: | ---: |
| `bun run` | `/health` | 187,932 | 265 µs | 236 µs | 523 µs |
| `bun run` | `/user/42` | 70,794 | 705 µs | 644 µs | 1,429 µs |
| `bun run` | `/users?limit=50` | 34,675 | 1,441 µs | 1,341 µs | 2,836 µs |
| `bun run` | `/validate` | 165,239 | 302 µs | 273 µs | 639 µs |
| `bun run`, prepared | `/health` | 188,188 | 264 µs | 237 µs | 524 µs |
| `bun run`, prepared | `/user/42` | 178,569 | 279 µs | 253 µs | 578 µs |
| `bun run`, prepared | `/users?limit=50` | 47,819 | 1,045 µs | 969 µs | 2,074 µs |
| `bun run`, prepared | `/validate` | 159,958 | 312 µs | 281 µs | 685 µs |
| `--no-aot` | `/health` | 187,706 | 265 µs | 238 µs | 522 µs |
| `--no-aot` | `/user/42` | 70,594 | 707 µs | 647 µs | 1,418 µs |
| `--no-aot` | `/users?limit=50` | 34,262 | 1,458 µs | 1,446 µs | 2,830 µs |
| `--no-aot` | `/validate` | 170,267 | 293 µs | 266 µs | 594 µs |
| AOT | `/health` | 188,737 | 264 µs | 238 µs | 508 µs |
| AOT | `/user/42` | 65,533 | 762 µs | 733 µs | 1,475 µs |
| AOT | `/users?limit=50` | 32,934 | 1,517 µs | 1,477 µs | 2,961 µs |
| AOT | `/validate` | 161,624 | 308 µs | 285 µs | 612 µs |
| AOT, `ZOD_JITLESS=1` | `/health` | 188,130 | 264 µs | 239 µs | 510 µs |
| AOT, `ZOD_JITLESS=1` | `/user/42` | 64,720 | 772 µs | 735 µs | 1,489 µs |
| AOT, `ZOD_JITLESS=1` | `/users?limit=50` | 32,908 | 1,518 µs | 1,471 µs | 2,948 µs |
| AOT, `ZOD_JITLESS=1` | `/validate` | 159,731 | 312 µs | 283 µs | 652 µs |
| AOT `--disallow-code-generation-from-strings` | `/health` | 185,410 | 268 µs | 242 µs | 530 µs |
| AOT `--disallow-code-generation-from-strings` | `/user/42` | 64,642 | 773 µs | 737 µs | 1,491 µs |
| AOT `--disallow-code-generation-from-strings` | `/users?limit=50` | 31,894 | 1,567 µs | 1,499 µs | 3,006 µs |
| AOT `--disallow-code-generation-from-strings` | `/validate` | 155,546 | 320 µs | 290 µs | 677 µs |
| AOT `--aot-harden` | `/health` | 189,676 | 262 µs | 236 µs | 504 µs |
| AOT `--aot-harden` | `/user/42` | 46,989 | 1,063 µs | 1,026 µs | 2,063 µs |
| AOT `--aot-harden` | `/users?limit=50` | 22,966 | 2,176 µs | 2,135 µs | 4,247 µs |
| AOT `--aot-harden` | `/validate` | 141,915 | 351 µs | 331 µs | 681 µs |
| AOT, prepared | `/health` | 189,946 | 262 µs | 236 µs | 499 µs |
| AOT, prepared | `/user/42` | 181,455 | 275 µs | 251 µs | 547 µs |
| AOT, prepared | `/users?limit=50` | 48,694 | 1,026 µs | 994 µs | 1,994 µs |
| AOT, prepared | `/validate` | 163,842 | 304 µs | 284 µs | 593 µs |

</details>
