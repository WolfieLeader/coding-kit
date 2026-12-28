# Measurements: Node 26, `bun run` and `bun compile`

One small Hono + zod service and one CPU script, run on Node 26.15.0, under `bun run` on Bun 1.5.0, and as `bun compile` executables, on 2026-12-20. Workers were not measured.

## Findings

| | Node 26 | `bun run` | `bun compile` | Section |
| --- | ---: | ---: | ---: | --- |
| Server start to listening, median | 53.5 ms | 18.8 ms | 8.0 ms | [Startup and memory](#startup-and-memory) |
| Peak memory of that start | 79.8 MiB | 33.2 MiB | 16.4 MiB | [Startup and memory](#startup-and-memory) |
| `JSON.parse` of 0.6 MB, ×10 | 13.62 ms | 6.74 ms | 4.76 ms | [CPU work](#cpu-work) |
| zod 4 parse of 100,000 records | 40.57 ms | 26.93 ms | 45.64 ms | [CPU work](#cpu-work) |
| `GET /json`, requests a second | 145,963 | 184,483 | 187,847 | [HTTP throughput](#http-throughput) |
| `POST /validate` with zod, requests a second | 118,552 | 168,932 | 167,469 | [HTTP throughput](#http-throughput) |
| Memory after load | 125.6 MiB | 65.2 MiB | 32.0 MiB | [HTTP throughput](#http-throughput) |

The `bun compile` column is the build with `--disallow-code-generation-from-strings=strict`. The CPU table also gives the build without it.

## Method

- Machine: Apple M5 Pro, 18 cores, macOS 27.0.1. The machine was shared with other work; each section gives the 1-minute load average.
- Runtimes: Node 26.15.0, and Bun 1.5.0 from npm `@oven/bun-darwin-aarch64@1.5.0`.
- Packages: `hono` 5.0.3, `@hono/node-server` 2.1.13 and `zod` 4.6.7, installed with pnpm.
- Node runs JavaScript built by tsdown 0.23.10 (`tsdown src/node-server.ts src/empty.ts src/cpu.ts --format esm --platform node --out-dir out/node --no-dts`), with dependencies left in `node_modules`. The CPU script runs from TypeScript with Node's type stripping.
- Bun executables: `bun compile src/<name>.ts --outfile out/<name>`, and again with `--disallow-code-generation-from-strings=strict` into `out/<name>-strict`. `bun compile` builds ahead of time by default.
- The same `app.ts` serves both runtimes: through `@hono/node-server` on Node and `Bun.serve` on Bun. The source is under [Reproduce](#reproduce).

## Startup and memory

hyperfine 2.0.0: `-N --warmup 3 --runs 30`, with `EXIT_ON_LISTEN=1` so each server exits once it listens. Median wall time and median peak resident memory. Load average about 3.9.

| Program | Wall, median | Range | Peak memory |
| --- | ---: | ---: | ---: |
| Node, empty file, `.ts` | 34.3 ms | 32.6–38.0 ms | 69.6 MiB |
| Node, empty file, `.mjs` | 23.6 ms | 21.5–25.9 ms | 51.4 MiB |
| `bun run`, empty file | 7.2 ms | 6.7–8.2 ms | 9.5 MiB |
| `bun compile`, empty file | 6.8 ms | 5.7–10.9 ms | 9.6 MiB |
| Node, server, `.ts` | 68.4 ms | 65.8–72.8 ms | 97.0 MiB |
| Node, server, `.mjs` | 53.5 ms | 51.8–61.2 ms | 79.8 MiB |
| Node, server, `.mjs`, with `NODE_COMPILE_CACHE` | 51.6 ms | 49.4–54.1 ms | 80.0 MiB |
| `bun run`, server | 18.8 ms | 17.3–24.3 ms | 33.2 MiB |
| `bun compile`, server | 8.2 ms | 7.3–11.4 ms | 16.5 MiB |
| `bun compile` strict, server | 8.0 ms | 7.4–10.7 ms | 16.4 MiB |

## CPU work

`cpu.ts` times each case 9 times after one warm-up run and prints the median. [`run-cpu.sh`](#reproduce) ran the 4 variants in turn, 5 times; the table gives the median of the 5 medians, in milliseconds. Load average about 3.5.

| Case | Node 26 | `bun run` | `bun compile` | `bun compile` strict |
| --- | ---: | ---: | ---: | ---: |
| `JSON.parse` of 0.6 MB, ×10 | 13.62 | 6.74 | 4.87 | 4.76 |
| `JSON.stringify` of 0.6 MB, ×10 | 4.73 | 2.16 | 1.62 | 1.68 |
| `sha256` of 1 MiB, ×100 | 30.17 | 30.87 | 30.02 | 31.50 |
| zod 4 parse of 100,000 records | 40.57 | 26.93 | 53.08 | 45.64 |
| Regular expression over 100,000 emails | 2.37 | 1.38 | 0.79 | 0.79 |

- Against Node, `bun run` was 2.0x to 2.2x as fast on JSON and 1.7x on the regular expression; `bun compile` was 2.8x to 2.9x and 3.0x.
- zod was 1.5x as fast under `bun run` as under Node, and 1.3x slower in the `bun compile` executable. [../bun/aot-trial.md](../bun/aot-trial.md#zod) measures zod in executables in depth.
- In 18 of the 20 cells, the 5 runs were within 10% of each other. The widest was Node's regular expression: 2.23 to 2.60 ms, 16%.

## HTTP throughput

[bombardier](https://github.com/codesenberg/bombardier) on the same machine: 50 connections, a 3 s warm-up on `/json`, then 8 s on `GET /json` (a 1 KB JSON body) and 8 s on `POST /validate` (zod parses a 4-field body). Resident memory was read with `ps` after each 8 s. [`run-http.sh`](#reproduce) ran 5 rounds and changed which runtime went first each round. Medians of the 5 rounds, with the range. No request failed.

| Route | Runtime | Requests a second | Range | p50 | p99 | Memory |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `GET /json` | Node 26 | 145,963 | 141,242–148,116 | 323 µs | 663 µs | 108.2 MiB |
| `GET /json` | `bun run` | 184,483 | 22,710–188,119 | 238 µs | 566 µs | 51.9 MiB |
| `GET /json` | `bun compile` strict | 187,847 | 168,060–189,678 | 236 µs | 530 µs | 26.6 MiB |
| `POST /validate` | Node 26 | 118,552 | 117,490–119,075 | 404 µs | 811 µs | 125.6 MiB |
| `POST /validate` | `bun run` | 168,932 | 121,184–171,620 | 266 µs | 621 µs | 65.2 MiB |
| `POST /validate` | `bun compile` strict | 167,469 | 139,850–168,513 | 275 µs | 588 µs | 32.0 MiB |

- Against Node: 1.26x to 1.29x the requests on `/json`, and 1.41x to 1.42x on `/validate`. Memory after load was 2.1x lower under `bun run` and 3.9x to 4.1x lower in the executable.
- Round 1 ran at a load average of 10.8 to 14.5, from other work on the machine, and holds every low end of the Bun ranges. Rounds 2 to 5 ran at 6.0 to 10.0.
- An earlier 2-round run, with Node always first, gave Node 82,633 and 142,586 requests a second on `/json`. That spread is why the run above has 5 rounds and rotates the order.

## Not checked

- Workers. `wrangler dev` runs `workerd` locally, which is not the hosted runtime, and the hosted runtime limits CPU time per request ([built-ins.md](built-ins.md#workers-limits)).
- Linux, and the glibc container from [kits/docker](../../kits/docker/README.md). Bun's AOT output and Node's JIT may rank differently there.
- More than one process: Node's `cluster`, Bun's `reusePort`, or one process per core.
- A database or any other I/O. Each route answers from memory.
- Node with a bundle (all dependencies in one file), and Node's startup snapshot.

## Notes on load tests with a database

Read on 2026-12-28, for a service that isn't the one above. The numbers are the authors' own, and none was run again here.

- **Hold the load for five minutes or more.** PostgreSQL's docs: "never believe any test that runs for only a few seconds" ([pgbench](https://www.postgresql.org/docs/18/pgbench.html)). A checkpoint comes every five minutes by default ([`checkpoint_timeout`](https://www.postgresql.org/docs/18/runtime-config-wal.html)), so a shorter run may see none. In one test of a job queue, two indexes were nearly equal for 30 seconds. At 2,000 jobs a second for 15 minutes, one kept up and the other fell to 1,204 ([Şafak, 2026-09-16](https://sade.dev/en/notes/sizing-a-postgres-queue-table-by-its-live-set/)).
- **Test on a database that has aged.** A table that was just loaded and vacuumed has its visibility map set, and an index-only scan then reads no table page. After updates it does, until vacuum runs ([index-only scans](https://www.postgresql.org/docs/18/indexes-index-only-scans.html)): `EXPLAIN (ANALYZE)` counts them as `Heap Fetches`. In the queue test above, 1.75 million dead rows weren't enough to start autovacuum on a table of 10 million.
- **Check the load generator's own limits first.** Each open connection takes a file descriptor (`ulimit -n`) and, to one address, a local port of its own: at most about 65,000, and fewer in the default range. k6 lists the Linux settings ([running large tests](https://grafana.com/docs/k6/latest/testing-guides/running-large-tests/)). pgbench "can itself become the bottleneck" too. A generator at its limit looks like a slow server.

## Reproduce

<details>
<summary>Source and scripts</summary>

The source and scripts are as run, with two changes: `B` and `BOMB` pointed at local copies of Bun 1.5.0 and bombardier, and the `/items/:id` route, which no measurement calls, had another path.

`src/app.ts`:

```ts
// One Hono app for every runtime: a health route, a ~1 KB JSON response, a route parameter, and zod validation.
import { Hono } from "hono";
import { z } from "zod";

const NewUser = z.object({ name: z.string().min(1).max(100), email: z.email(), age: z.int().min(0).max(150), tags: z.array(z.string().min(1).max(20)).max(10) });
const payload = { items: Array.from({ length: 10 }, (_, i) => ({ id: i, name: `item ${i}`, price: i * 1.5, tags: ["a", "b"], active: i % 2 === 0 })) };

export const app = new Hono();
app.get("/health", (c) => c.json({ ok: true }));
app.get("/json", (c) => c.json(payload));
app.get("/items/:id", (c) => c.json({ id: c.req.param("id") }));
app.post("/validate", async (c) => c.json({ ok: NewUser.safeParse(await c.req.json()).success }));
```

`src/node-server.ts`:

```ts
import { serve } from "@hono/node-server";
import { app } from "./app.ts";

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, () => {
  if (process.env.EXIT_ON_LISTEN === "1") process.exit(0);
});
```

`src/bun-server.ts`:

```ts
import { app } from "./app.ts";

Bun.serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) });
if (process.env.EXIT_ON_LISTEN === "1") process.exit(0);
```

`src/empty.ts` is `export {};`.

`src/cpu.ts`:

```ts
// CPU work that runs the same on Node and Bun: JSON, SHA-256 and zod's default parser. Median ms per batch.
import { createHash } from "node:crypto";
import { z } from "zod";

const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
function bench(name: string, fn: () => unknown, samples = 9): void {
  fn();
  const t: number[] = [];
  for (let s = 0; s < samples; s++) {
    const t0 = performance.now();
    fn();
    t.push(performance.now() - t0);
  }
  console.log(JSON.stringify({ name, ms: +med(t).toFixed(3) }));
}
const doc = { users: Array.from({ length: 5000 }, (_, i) => ({ id: i, name: `user ${i}`, email: `u${i}@example.com`, age: i % 90, tags: ["a", "b", "c"], meta: { plan: "pro", score: i * 1.5 } })) };
const text = JSON.stringify(doc);
let sink: unknown;
bench(`JSON.parse ${(text.length / 1e6).toFixed(1)} MB x10`, () => { for (let i = 0; i < 10; i++) sink = JSON.parse(text); });
bench(`JSON.stringify ${(text.length / 1e6).toFixed(1)} MB x10`, () => { for (let i = 0; i < 10; i++) sink = JSON.stringify(doc); });
const buf = Buffer.alloc(1 << 20, 7);
bench("sha256 1 MiB x100", () => { for (let i = 0; i < 100; i++) sink = createHash("sha256").update(buf).digest(); });
const Users = z.array(z.object({ name: z.string().min(1).max(100), email: z.email(), age: z.int().min(0).max(150), tags: z.array(z.string().min(1).max(20)).max(10) }));
const records = Array.from({ length: 100_000 }, (_, i) => ({ name: `user ${i}`, email: `u${i}@example.com`, age: i % 90, tags: ["a", "b"] }));
if (!Users.safeParse(records).success) throw new Error("invalid");
bench("zod parse 100k records", () => { sink = Users.parse(records); });
const re = /^(?<user>[\w.+-]+)@(?<host>[\w-]+(?:\.[\w-]+)+)$/u;
const emails = records.map((r) => r.email);
bench("regex 100k emails", () => { let n = 0; for (const e of emails) if (re.test(e)) n++; sink = n; });
if (sink === undefined) throw new Error("no result");
```

Startup, with `B` set to the Bun binary:

```sh
EXIT_ON_LISTEN=1 PORT=38201 hyperfine -N --warmup 3 --runs 30 --export-json start.json \
  -n "node empty" "node src/empty.ts" -n "bun run empty" "$B src/empty.ts" -n "compiled empty" "out/empty" \
  -n "node server" "node src/node-server.ts" -n "bun run server" "$B src/bun-server.ts" \
  -n "compiled server" "out/bun-server" -n "compiled strict server" "out/bun-server-strict"
EXIT_ON_LISTEN=1 PORT=38201 hyperfine -N --warmup 3 --runs 30 --export-json start-js.json \
  -n "node empty js" "node out/node/empty.mjs" -n "node server js" "node out/node/node-server.mjs" \
  -n "node server js, compile cache" "env NODE_COMPILE_CACHE=$PWD/.cache node out/node/node-server.mjs"
```

`run-cpu.sh` (run as `run-cpu.sh 5`):

```bash
#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
B=bun
: > cpu.jsonl
for r in $(seq 1 "$1"); do
  node src/cpu.ts | sed 's/^{/{"v":"node",/' >> cpu.jsonl
  "$B" src/cpu.ts | sed 's/^{/{"v":"bunrun",/' >> cpu.jsonl
  out/cpu | sed 's/^{/{"v":"aot",/' >> cpu.jsonl
  out/cpu-strict | sed 's/^{/{"v":"strict",/' >> cpu.jsonl
done
```

`run-http.sh` (run as `run-http.sh 5`):

```bash
#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
B=bun
BOMB=bombardier
PORT=38210
: > http.jsonl
body='{"name":"ada","email":"ada@example.com","age":36,"tags":["a","b"]}'
for round in $(seq 1 "$1"); do
  order=(node bunrun strict)
  for i in 0 1 2; do
    v=${order[$(( (i + round) % 3 ))]}
    case $v in
      node) PORT=$PORT node out/node/node-server.mjs & ;;
      bunrun) PORT=$PORT "$B" src/bun-server.ts & ;;
      strict) PORT=$PORT out/bun-server-strict & ;;
    esac
    pid=$!; trap 'kill $pid 2>/dev/null || true' EXIT
    curl --silent --retry 20 --retry-all-errors --retry-delay 0 --max-time 1 "http://127.0.0.1:$PORT/health" > /dev/null
    "$BOMB" -c 50 -d 3s -p r "http://127.0.0.1:$PORT/json" > /dev/null
    for route in json validate; do
      if [ "$route" = validate ]; then
        out=$("$BOMB" -c 50 -d 8s -l -o json -p r -m POST -H 'content-type: application/json' -b "$body" "http://127.0.0.1:$PORT/validate")
      else
        out=$("$BOMB" -c 50 -d 8s -l -o json -p r "http://127.0.0.1:$PORT/json")
      fi
      rss=$(ps -o rss= -p "$pid" | tr -d ' ')
      echo "$out" | python3 -c "import json,sys; d=json.load(sys.stdin)['result']; print(json.dumps({'v':'$v','route':'$route','round':$round,'rps':d['rps']['mean'],'p50':d['latency']['percentiles']['50'],'p99':d['latency']['percentiles']['99'],'ok':d['req2xx'],'other':d['req1xx']+d['req3xx']+d['req4xx']+d['req5xx']+d['others'],'rss_kib':int('$rss'),'load':float('$(sysctl -n vm.loadavg | cut -d" " -f2)')}))" >> http.jsonl
    done
    kill "$pid"; wait "$pid" 2>/dev/null || true
  done
done
```

</details>
