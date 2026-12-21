# Runtimes atlas

Node 26, Bun 1.5 and Cloudflare Workers side by side: what each ships with no package installed, how each restricts code, Workers' limits, how Node and Bun compare on one machine for startup, memory, CPU work and HTTP throughput, and how common service dependencies behave on each.

## Snapshot

- Date: 2026-12-20, for documentation, release metadata and measurements.
- Reference versions:
  - Node 26.15.0 (V8 14.6.202.34), the 26.x Active LTS line;
  - Bun 1.5.0, tag `bun-v1.5.0` (commit `9749a871ac9f4fec0bc51eea60116890314e5e37`);
  - Cloudflare Workers as documented on 2026-12-20, with `workerd` 1.20261217.1 (commit `12d79f4236ce9115700f348e7fb9dbd31246c6fc`) and Wrangler 4.176.0.

## Numbers

| Count | What was counted |
| ---: | --- |
| 6.7x | Faster start of a Hono + zod HTTP server compiled with `bun compile` than the same server built to JavaScript and run by Node: 8.0 ms against 53.5 ms, to listening and exit ([measurements.md](measurements.md#startup-and-memory)). |
| 4.9x | Less peak memory for that start: 16.4 MiB against 79.8 MiB. |
| 1.3x to 1.4x | More requests a second for the same Hono + zod server under Bun than under Node, with 2x to 4x less memory after load ([measurements.md](measurements.md#http-throughput)). |
| 2.0x to 2.9x | Faster `JSON.parse` and `JSON.stringify` of a 0.6 MB document under Bun than under Node; 1.7x to 3.0x for a regular expression ([measurements.md](measurements.md#cpu-work)). |
| 1.0x | `sha256` of 1 MiB: within 5% on every runtime. |
| 1.3x slower | zod 4's default parser in a `bun compile` executable against Node; 1.5x faster than Node under `bun run`. |
| 6 | Rows of the built-ins table where Bun has something built in and Node has nothing: type checking, a WebSocket server, SQL clients, Redis, S3 and scheduled jobs ([built-ins.md](built-ins.md#built-ins)). |
| 0 | Permission models in Bun 1.5's docs. Node 26 has `--permission`; Workers allow only what their APIs and bindings expose ([built-ins.md](built-ins.md#security)). |
| 100,000 | PBKDF2 iterations `workerd` allows. OWASP's Password Storage Cheat Sheet asks for 220,000 with SHA-512 and 600,000 with SHA-256 ([L169-L170](https://github.com/OWASP/CheatSheetSeries/blob/fe6d2b9c85927e99747f56fc5256afa60c184597/cheatsheets/Password_Storage_Cheat_Sheet.md#L169-L170)). Workers have no Argon2 ([built-ins.md](built-ins.md#built-ins)). |
| 10 ms | CPU time per request on the Workers Free plan; 30 s by default on Paid, up to 5 min ([built-ins.md](built-ins.md#workers-limits)). |

## Files

| File | Contents |
| --- | --- |
| [built-ins.md](built-ins.md) | Engines and support windows; what each runtime has built in for TypeScript, tests, packages, executables, HTTP, WebSockets, databases, storage, passwords, processes, native code, threads, env and debugging; the permission model and code from strings; Workers' limits. |
| [measurements.md](measurements.md) | Node 26, `bun run` and `bun compile` on one machine: startup, memory, CPU work and HTTP throughput, with the source to repeat it. |
| [websockets.md](websockets.md) | WebSocket servers on `ws`, `@hono/node-ws`, Effect, Bun, Workers and Durable Objects, and the browser client: message size, `Origin`, auth at the upgrade, idle connections, backpressure, compression and hibernation, with a lint run over 38 public server files. |
| [dependencies.md](dependencies.md) | Hono 5, zod 4.6, Drizzle 1.0 `/postgres`, the Valkey and Redis clients, TanStack Start and Vite 8 on Node 26, `bun run`, `bun compile`, Workers and browsers: entry points, defaults that change behaviour, runtime advisories, and four probes (module-scope clients on `workerd`, Bun's idle timeout on SSE, Upstash signals, Drizzle and KV load against real Postgres and Valkey), with the source to repeat them. |

## Method

- Node: the docs at [nodejs.org/docs/v26.15.0/api](https://nodejs.org/docs/v26.15.0/api/), the v25 and v26 changelogs at tag `v26.15.0`, and [nodejs/Release](https://github.com/nodejs/Release) for the schedule. Globals were checked on the installed binary.
- Bun: the `docs/` folder at tag [`bun-v1.5.0`](https://github.com/oven-sh/bun/tree/bun-v1.5.0/docs), all 1406 `.mdx` files of it searched for an absence. Globals were checked on the darwin-arm64 binary.
- Workers: pages on [developers.cloudflare.com](https://developers.cloudflare.com/workers/), fetched as Markdown on 2026-12-20, and the `workerd` source at release `v1.20261217.1`. npm metadata for `workerd`, `wrangler` and `@cloudflare/vitest-plugin` was read the same day.
- Measurements: Node and Bun on one Apple M5 Pro (18 cores, macOS 27.0.1). The setup and commands are in [measurements.md](measurements.md#method).

## Coverage limits

- Workers were not measured. Their numbers here are Cloudflare's documented limits, not timings. [dependencies.md](dependencies.md) probed behaviour on local `workerd` through `wrangler dev`, not on hosted Workers.
- One machine, one small service and one CPU script. A larger service, other libraries or Linux may rank the runtimes differently.
- The machine was shared with other work during the runs; [measurements.md](measurements.md#method) gives the load average for each.
- Other runtimes are not covered.
- [../bun](../bun/README.md) covers Bun's toolchain and `bun compile` in depth; this atlas does not repeat it.
