# Compile and runtime

`bun compile`, Bun 1.5's ahead-of-time (AOT) compiler, and the runtime changes in 1.5. Docs are cited at tag `bun-v1.5.0`. "The post" is [bun.com/blog/bun-v1.5](https://bun.com/blog/bun-v1.5), fetched on 2026-12-20. Nothing here was run. Snapshot basis and method: [README.md](README.md).

## Status

- "Ahead-of-time compilation is experimental." ([aot.mdx:8](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L8), [compatibility.mdx:6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L6)). "`--trim` and ahead-of-time compilation are experimental." ([size.mdx:6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/size.mdx#L6)). The post does not use the word.
- `bun compile` is the short form of `bun build --compile --aot` (the post). With `--no-aot`, "the executable contains your JavaScript and runs it with the JIT" ([aot.mdx:51-54](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L51-L54)).

## What changes against `bun run`

- Type errors stop the build: "If there's a type error, it writes no executable and exits with code `1`." ([aot.mdx:108](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L108)). The compiler uses the types to generate code. A value that doesn't match its type takes a slower path and gives the same result as `bun run` (the post).
- "Untyped code can run slower than under the JIT." `bun compile --explain` lists those lines, worst first ([aot.mdx:39](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L39)).
- The executable "doesn't read `.env` or `bunfig.toml` from the folder it runs in" without `--compile-autoload-dotenv` and `--compile-autoload-bunfig` ([compatibility.mdx:235](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L235)).
- Files read with `node:fs` or `Bun.file()` must be embedded with `--asset`. Built-in methods can't be replaced. `require()` hooks don't apply ([compatibility.mdx:12-23](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L12-L23)).
- It builds for production unless `--development` is passed (the post).

## Not supported

From [compatibility.mdx:418-436](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/compatibility.mdx#L418-L436):

- cross-compiling with `--target`: "Build on the target platform, or pass `--no-aot`";
- macros, breakpoints and `debugger`;
- `preload` in `bunfig.toml`, and `--preload` or `--import` in `BUN_OPTIONS`;
- `ShadowRealm`;
- `?raw` and `?url` imports;
- more than 32 GB of objects in one thread, without `--aot-huge-heap`.

## Packages that don't work

From [libraries.mdx:10-48](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/libraries.mdx#L10-L48):

- Packages that replace built-in methods mostly throw `TypeError: Cannot assign to ...`. Among them are `core-js` 2, `zone.js`, `nock`, `timezone-mock`, `tar` 6 and `chai.should()`.
- `require-in-the-middle` and `@opentelemetry/instrumentation`: "No replacement. They instrument nothing." ([libraries.mdx:44](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/libraries.mdx#L44)).
- `module-alias` and `tsconfig-paths`: use `paths` in `tsconfig.json`.
- `express`, `pino` and `require-directory` work, but need help finding their files.
- Next.js (`output: "standalone"`), Nuxt, Astro and SvelteKit builds can be compiled ([libraries.mdx:49-60](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/libraries.mdx#L49-L60)).

## Numbers Bun states

From the post. Not reproduced.

| Claim | Workload |
| --- | --- |
| Starts 3.5x faster and uses 39% less memory than on Bun's JIT | A compiled Express server |
| 2.7x as many requests in its first second | The chart's first tab (Express), one core; the chart also has Fastify, Hono and `node:http` tabs |
| After warm-up, 11% slower than the JIT; Fastify 20% slower | Express; Fastify |
| 19.4 MB with `--trim`, against 160.5 MB with `bun build --compile` | Hello world, Linux x64 |
| 0.6 MB with `--no-compile-runtime`; build and run with the same Bun version | Hello world |
| 5.2 s, against 17.9 s on Bun's JIT and 4.0 s for single-threaded TypeScript 7.1 | TypeScript 6 checking Effect 4.1 |
| 23,244 programs checked on every pull request against `bun run` output | Bun's CI ([`test/aot`](https://github.com/oven-sh/bun/tree/bun-v1.5.0/test/aot)) |

## Runtime changes in 1.5

From the post's "Upgrading to 1.5" section:

- `Bun.serve()` runs in production mode unless `--hot` or `--watch` is used. `NODE_ENV=development` no longer turns on development mode. `development: false` no longer turns on `reusePort`.
- `bun build` builds for production whatever `NODE_ENV` is. `--env` inlines values from `.env.production`, even with `NODE_ENV=test`.
- A top-level `await` that nothing can settle exits with code 13, as in Node.js.
- CSS targets Chrome 111, Edge 111, Firefox 114 and Safari 16.4. `light-dark()` and `:dir()` are no longer polyfilled.
- JSX options passed to Bun override `tsconfig.json`.
- In a bundle, assigning through an `import * as` object throws in strict mode.
- `bun check` moved from TypeScript 7.0 to 7.1, and the default `target` is `es2026`.

The post's security section lists fixes since 1.4.5 in TLS, HTTP/1.1, HTTP/2, HTTP/3, WebSocket, `Bun.SQL`, `Bun.RedisClient`, `Bun.S3Client`, `node:crypto`, `fetch`, `bun install`, `bunx` and `bun publish`, among others. "We recommend that everyone upgrades."
