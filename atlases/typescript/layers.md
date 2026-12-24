# First-slice layers

This file holds the facts a kit needs for each layer of the first TypeScript slice in [ROADMAP.md](../../ROADMAP.md): Node 26, Cloudflare Workers, React 19, Effect 4.2 and Zod 4.6. Each layer ends with the lint rules and checks that exist for it today.

Data as of 2026-12-13. Sources are pinned to tags or commits where a repository exists. Docs pages were read on 2026-12-13. Short names used below:

- **NODE** is `https://github.com/nodejs/node/blob/v26.15.0/`. v26.15.0 is the newest v26.x tag, published 2026-12-09.
- **CFD** is `https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/`, the head of the `production` branch on 2026-12-13. Each file is published at `developers.cloudflare.com/<path without docs/ and .mdx>/`.
- **EFFECT** is `https://github.com/Effect-TS/effect/blob/effect@4.2.1/`.

## Node 26

### Release dates

| Field | Value | Source |
| --- | --- | --- |
| First release (26.0.0) | 2026-05-05 | [nodejs/Release schedule.json @c3e8696](https://github.com/nodejs/Release/blob/c3e8696312969c95643cb52f05f124c161db87b2/schedule.json) |
| Active LTS start | 2026-10-28 (codename "Lithium") | same |
| Maintenance start | 2027-10-20 | same |
| End of life | 2029-04-30 | same |
| Newest tag | v26.15.0, 2026-12-09 | `gh api repos/nodejs/node/releases` |

Release cadence: "Starting with 27.x, Node.js will move from two major releases per year to one." Also: "Node.js 26 follows the existing schedule. This is the last release line under the current model." ([nodejs.org blog, "Evolving the Node.js release schedule"](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule), last updated 2026-03-10). In schedule.json, v27 has an alpha on 2026-10-28, a start on 2027-04-22, LTS on 2027-10-20 and an end on 2030-04-30.

### Type stripping (NODE `doc/api/typescript.md`)

- Stability: "> Stability: 2 - Stable" (L30). "Type stripping is now stable" in v25.2.0 and v24.12.0. v26.0.0 "Removed `--experimental-transform-types` flag." (L5-7). `cli.md` has no mention of that flag.
- Syntax that needs a transform and fails: the doc lists "The most prominent features that require transformation" as `Enum` declarations, `namespace` with runtime code, parameter properties and import aliases (L150-155). Type-only namespaces work. Decorators give a parser error. The error code is `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`.
- Type imports: "the `type` keyword is necessary to correctly strip type imports. Without the `type` keyword, Node.js will treat the import as a value import, which will result in a runtime error. The tsconfig option `verbatimModuleSyntax` can be used to match this behavior." (L185-190)
- tsconfig: "Node.js ignores `tsconfig.json` files" (L90). "`tsconfig` "paths" won't be transformed and will therefore produce an error." The closest feature is subpath imports starting with `#` (L234-236).
  - The doc's suggested tsconfig, for TypeScript 5.8 or newer: `target` esnext, `module` nodenext, `rewriteRelativeImportExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`.
- Files:
  - `.ts` follows `package.json` `"type"`. `.mts` is ESM. `.cts` is CommonJS.
  - "`.tsx` files are unsupported." (L133)
  - Imports need the file extension.
  - Not supported in the REPL, `--check` or `inspect`.
- Dependencies: "Node.js refuses to handle TypeScript files inside folders under a `node_modules` path." (L222). `--experimental-strip-private-modules` (added v26.14.0) relaxes this for packages with `"private": true`.
- TypeScript's matching option is `erasableSyntaxOnly`, added in TypeScript 5.8 ([tsconfig reference](https://www.typescriptlang.org/tsconfig/erasableSyntaxOnly.html); [5.8 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-8.html)).

### `--experimental-*` flags still in Node 26

NODE `doc/api/cli.md` has 33 flag headings that start with `--experimental-` or `--no-experimental-`. Counted with `grep -E '^#{2,4} \`--(no-)?experimental-'`.

- `--experimental-*` (25): `addon-modules`, `bench`, `dtls`, `eventsource`, `import-meta-resolve`, `import-text`, `inspector-network-resource`, `loader`, `network-inspection`, `package-map`, `print-required-tla`, `quic`, `sea-config`, `shadow-realm`, `storage-inspection`, `stream-iter`, `strip-private-modules`, `test-coverage`, `test-module-mocks`, `test-tag-filter`, `vfs`, `vm-modules`, `wasi-unstable-preview1`, `web-worker`, `worker-inspection`.
- `--no-experimental-*` (8): `detect-module`, `ffi`, `global-navigator`, `repl-await`, `require-module`, `sqlite`, `websocket`, `webstorage`.
- Added during the v26 line: `bench`, `dtls`, `web-worker` (v26.9.0); `import-text` (v26.5.0); `package-map`, `vfs` (v26.4.0); `test-tag-filter` (v26.2.0); `strip-private-modules` (v26.14.0); `no-experimental-ffi` (v26.1.0).
- `--experimental-config-file` and `--experimental-default-config-file` remain as aliases: the flag was "renamed ... to `--config-file` and is now stable" in v26.12.0.

### Built-in test runner (NODE `doc/api/test.md`)

| Feature | Stability or status | Flag |
| --- | --- | --- |
| `node:test` module | "Stability: 2 - Stable" | `--test` |
| Watch mode | 2 Stable since v26.14.0 | `--watch` |
| Snapshot testing | no longer experimental since v23.4.0 | `--test-update-snapshots` |
| Code coverage | "Stability: 1 - Experimental" | `--experimental-test-coverage`, `--test-coverage-{branches,functions,lines}`, `--test-coverage-include`, `--test-coverage-exclude` |
| Module mocks (`mock.module`) | 1.0 Early development | `--experimental-test-module-mocks` |
| Test tags | 1.0 Early development | `--experimental-test-tag-filter` |
| Global setup and teardown | 1.0 Early development | `--test-global-setup` |
| Randomized order | 1.0 Early development (v26.1.0) | `--test-randomize`, `--test-random-seed` |
| Isolation | `--test-isolation=process` (default) or `none` | |
| Mocks | `mock.fn`, `mock.method`, `mock.getter`, `mock.setter`, `mock.property`, `MockTimers` (with `Date`) | |

### `node:sqlite` (NODE `doc/api/sqlite.md`)

"> Stability: 1.2 - Release candidate." (L18), since v25.7.0. It needs no flag; it has been "no longer behind `--experimental-sqlite`" since v23.4.0 and v22.13.0. `--no-experimental-sqlite` turns it off.

### Permission model (NODE `doc/api/permissions.md`)

- "> Stability: 2 - Stable" (L41), since v23.5.0 and v22.13.0. It is turned on with `--permission`. `--permission-audit` (v25.8.0) logs violations through `diagnostics_channel` and denies nothing.
- What it restricts, with the flag that grants each:

  | Resource | Flag |
  | --- | --- |
  | File system | `--allow-fs-read`, `--allow-fs-write` |
  | Network | `--allow-net` |
  | Child processes | `--allow-child-process` |
  | Worker threads | `--allow-worker` |
  | WASI | `--allow-wasi` |
  | Native addons | `--allow-addons` |
  | FFI | `--allow-ffi` |
  | OpenSSL STORE loaders | `--allow-openssl-store` |

- Limits stated in the doc:
  - "This feature does not protect against malicious code." (L14)
  - "Using existing file descriptors via the `node:fs` module bypasses the Permission Model." (L392)
  - "Symbolic links will be followed even to locations outside of the set of paths that access has been granted to." (L421)
  - `--env-file` and `--openssl-config` "are not subject to the rules of the Permission Model".

### `fetch`

Node v26.15.0 bundles undici 8.14.1 (NODE `src/undici_version.h`). `globals.md` marks `fetch` "No longer experimental" since v21.0.0. [open-picks.md](open-picks.md) has the client comparison.

### Lint rules and checks for Node

| Tool | Version (date) | Downloads/week | What it has for Node |
| --- | --- | ---: | --- |
| `eslint-plugin-n` | 18.6.0 (2026-11-25) | 10,809,229 | 46 rules in the README table, 2 of them deprecated ([README v18.6.0](https://github.com/eslint-community/eslint-plugin-n/blob/v18.6.0/README.md)). |
| oxlint `node` plugin | 1.97.0 (2026-12-07) | 60,350,789 (`oxlint`) | 11 rules: `callback-return`, `exports-style`, `global-require`, `handle-callback-err`, `no-exports-assign`, `no-mixed-requires`, `no-new-require`, `no-path-concat`, `no-process-env`, `no-sync`, `no-top-level-await` ([oxc @oxlint_v1.97.0 rules/node](https://github.com/oxc-project/oxc/tree/oxlint_v1.97.0/crates/oxc_linter/src/rules/node)). |
| oxlint `typescript` plugin | 1.97.0 | (same package) | 113 rule files. Those that match type stripping are `consistent-type-imports`, `consistent-type-exports`, `no-import-type-side-effects`, `no-namespace`, `parameter-properties` and `no-require-imports` ([rules/typescript](https://github.com/oxc-project/oxc/tree/oxlint_v1.97.0/crates/oxc_linter/src/rules/typescript)). |
| typescript-eslint | 8.75.0 (2026-12-07) | 188,341,389 | The same rule names ([v8.75.0 rules](https://github.com/typescript-eslint/typescript-eslint/tree/v8.75.0/packages/eslint-plugin/src/rules)). The `consistent-type-imports` doc says "using both this rule and `verbatimModuleSyntax` at the same time can lead to conflicting and/or duplicate reports". |
| `eslint-plugin-erasable-syntax-only` | 0.7.3 (2026-11-24) | 139,518 | Rules: `enums`, `export-aliases`, `import-aliases`, `namespaces`, `parameter-properties`. |
| TypeScript compiler | 5.8 and later | | `erasableSyntaxOnly` and `verbatimModuleSyntax` are compiler options, so `tsc` reports the syntax that type stripping rejects. |

## Cloudflare Workers

### Versions

| Package | Version (date) | Notes |
| --- | --- | --- |
| `wrangler` | 4.173.1 (2026-12-10) | `engines` `node >=22.19.0`; license `MIT OR Apache-2.0`; 54,752,442 downloads/week |
| `@cloudflare/workers-types` | 5.20261210.1 (2026-12-11) | "version 5 exposes only the latest runtime types. The dated entrypoints, such as `@cloudflare/workers-types/2022-11-30`, are removed." (CFD `docs/workers/languages/typescript/index.mdx` L22) |
| `@cloudflare/vitest-plugin` | 1.11.3 (2026-12-10) | Peers `vitest ^4.1.0 \|\| ^5.0.0`. 1.0.0 was published 2026-08-20. 3,809,611 downloads/week. |
| `@cloudflare/vitest-pool-workers` | 0.23.0 (2026-10-07) | Deprecated in the registry: "@cloudflare/vitest-pool-workers has been renamed to @cloudflare/vitest-plugin. This package will not receive future updates." It still has 3,224,122 downloads/week. |

### `compatibility_date` and flags

- CFD `docs/workers/configuration/compatibility-dates.mdx`:
  - "The Workers runtime will support old compatibility dates forever." (L21)
  - Through the API, a missing date "defaults to the oldest compatibility date, before any flags took effect (2021-11-02)" (L53).
- Flags "will often have a date in which they are enabled by default", and `compatibility_flags` can turn such changes off (CFD `docs/workers/configuration/compatibility-flags.mdx`).
- `nodejs_compat`:
  - "For compatibility dates of `2026-08-04` or later, Workers enables both `nodejs_compat` and `nodejs_compat_v2` by default."
  - "Wrangler, Miniflare, the Cloudflare Vite plugin, and the Workers Vitest plugin ignore these redundant flags when starting the runtime." (L63)
  - Turning it off on such a date takes `no_nodejs_compat` and `no_nodejs_compat_v2`.
- Date-gated Node behaviour, from the flag files' `enable_date` in CFD `docs/workers/configuration/compatibility-flags/`:

  | Date | Behaviour |
  | --- | --- |
  | 2025-04-01 | `process.env` populated |
  | 2025-08-15 | `node:http`/`node:https` clients |
  | 2025-09-01 | HTTP server modules and `node:http2` |
  | 2025-09-15 | `node:fs`, `node:os` and process v2 |
  | 2025-10-01 | `node:vm` |
  | 2026-02-10 | global timers |
  | 2026-11-24 | `process.version` reports Node 24 (`nodejs_process_version_24`) |

### Bindings and their documented limits

| Binding | Consistency or delivery | Limits that bound a design | Source (CFD) |
| --- | --- | --- | --- |
| KV | "KV achieves high performance by being eventually-consistent." "Changes may take up to 60 seconds or more to be visible in other global network locations" | 1 write per second per key; value 25 MiB; key 512 bytes; 1,000 operations per invocation | `docs/kv/concepts/how-kv-works.mdx` L45-51; `docs/kv/platform/limits.mdx` |
| R2 | "R2 can be described as "strongly consistent"" | Object 5 TiB; single-part upload 5 GiB; 1 concurrent write per second per key | `docs/r2/reference/consistency.mdx`; `docs/r2/platform/limits.mdx` |
| D1 | SQLite | Database "10 GB (Workers Paid) / 500 MB (Free)"; 1,000 queries per invocation on Paid (a `db.batch()` "counts as a single query"); 100 bound parameters; 30 s per query | `docs/d1/platform/limits.mdx` L16 |
| Queues | "Queues provides *at least once* delivery by default" | Message 128 KB; 100 retries; batch of 100; 5,000 messages/s per queue; retention up to 14 days | `docs/queues/reference/delivery-guarantees.mdx` L15; `docs/queues/platform/limits.mdx` |
| Durable Objects | SQLite storage per object | "Storage per Durable Object \| 10 GB"; CPU 30 s by default, up to 5 min. On the Free plan, "Only Durable Objects with SQLite storage backend are available". | `docs/durable-objects/platform/limits.mdx` L27 |
| Workflows | durable steps | Steps per Workflow: 1,024 on Free and "10,000 (default) / configurable up to 25,000" on Paid; step result 1 MiB; state 1 GB per instance on Paid; `step.sleep` up to 365 days | `docs/workflows/reference/limits.mdx` L33 |

### Testing: `@cloudflare/vitest-plugin`

- "`@cloudflare/vitest-plugin` replaces `@cloudflare/vitest-pool-workers`." (CFD `docs/workers/testing/vitest-integration/migration-guides/migrate-to-vitest-plugin.mdx` L13). A codemod exists: `@cloudflare/codemods vitest:pool-workers-to-vitest-plugin`.
- "KV, D1, R2, Durable Objects, Queues, Workflows | Simulated locally". It "Implements isolated per-test-file storage." (CFD `docs/workers/testing/vitest-integration/index.mdx`)
- Isolation "per test file, not per individual test" (`isolation-and-concurrency.mdx` L30).
- `cloudflare:test` helpers (`test-apis.mdx`):
  - Durable Objects: `runInDurableObject`, `runDurableObjectAlarm`, `listDurableObjectIds`
  - D1: `applyD1Migrations`
  - Queues: `createMessageBatch`, `getQueueResult`
  - Workflows: `introspectWorkflowInstance`, `introspectWorkflow` ("Available in `@cloudflare/vitest-plugin` version 1.0.0 and later")
- Known issue: "Native code coverage via V8 is not supported. You must use instrumented code coverage via Istanbul" (`known-issues.mdx` L18).

### Types: `wrangler types`

- "This will generate a `d.ts` file and (by default) save it to `worker-configuration.d.ts`. This will include `Env` types based on your Worker bindings _and_ runtime types based on your Worker's compatibility date and flags." (CFD `docs/workers/languages/typescript/index.mdx` L54)
- "We recommend you use `wrangler types` to generate runtime types, rather than using the `@cloudflare/workers-types` package" (L72). "There are no plans to stop publishing the `@cloudflare/workers-types` package, which will still be the recommended way to type libraries and shared packages in the workers environment." (L76)
- `wrangler types --check` "Exits with code 0 if types are up-to-date, or code 1 if types are out-of-date" (CFD `docs/workers/wrangler/commands/workers.mdx`).

### Node compatibility (CFD `docs/workers/runtime-apis/nodejs/index.mdx`)

- The support table has 32 rows: 25 supported and 7 partially supported.
  - Partially supported: Console, DNS, Module, OS, Performance hooks, Test runner, TLS/SSL.
- Non-functional stub modules (16): `http2`, `vm`, `cluster`, `domain`, `trace_events`, `wasi`, `_stream_wrap`, `dgram`, `inspector`, `sqlite`, `child_process`, `readline`, `repl`, `tty`, `v8`, `worker_threads`.
- The APIs are "intended to match the implementation in the Current release of Node.js" (L83).

### Lint rules and checks for Workers

| Check | Source | What it says or does |
| --- | --- | --- |
| `no-floating-promises` | CFD `docs/workers/best-practices.mdx` L776 | "Enable the `no-floating-promises` lint rule to catch these at development time. If you use ESLint, enable `@typescript-eslint/no-floating-promises`. If you use oxlint, enable `typescript/no-floating-promises`." |
| `@cloudflare/oxlint-config` 0.4.0 (2026-12-23, Apache-2.0) | [cloudflare/oxlint-config v0.4.0 index.js](https://github.com/cloudflare/oxlint-config/blob/v0.4.0/index.js) | Sets `typescript/consistent-type-imports`, `typescript/no-misused-promises` and `typescript/no-floating-promises` to `error`. New in 0.4.0: `import/no-duplicates`, `promise/no-new-statics` and `typescript/no-useless-empty-export` are errors, and `no-console` is off. Peers, all optional: `oxlint ^1.94.0`, `tsrs ^7.1.0`, `vite-plus >=1.7.0`. The README calls it a "Shared Oxlint config for JavaScript and TypeScript projects", so it is not specific to Workers. Read 2026-12-24. |
| `wrangler types --check` | above | Fails when `worker-configuration.d.ts` is stale. |
| `wrangler check startup` | CFD `docs/workers/wrangler/commands/workers.mdx` | Reports bundle size and a local CPU profile. |
| `wrangler deploy --dry-run` | same | "Compile a project without actually deploying". |

npm searches for a Cloudflare-published ESLint or Oxlint plugin for Workers returned none. `eslint-plugin-cloudflare-workers` and `@cloudflare/eslint-config` return 404.

## React 19

Short names used in this section:

- **REACTDEV** is `https://github.com/reactjs/react.dev/blob/<sha>/src/content/`. The SHA is given in each row.
- **RH** is the npm tarball `https://registry.npmjs.org/eslint-plugin-react-hooks/-/eslint-plugin-react-hooks-7.1.1.tgz`. Its `gitHead` is react/react commit `1ddff43c41147b880c22eb363e07aade5a71c5d9`.
- **OXC** is `https://github.com/oxc-project/oxc/tree/oxlint_v1.97.0/`, commit `574b02ecbd6084c438b4b07d73afa7cae43c514c`.

### Versions

| Package | Version (date) | Downloads/week |
| --- | --- | ---: |
| `react`, `react-dom` | 19.3.1 (2026-10-14). 19.3.0 was released 2026-09-09. | 292,772,599 (`react`) |
| `babel-plugin-react-compiler` | 1.0.0 (2025-10-07) | 32,826,034 |
| `eslint-plugin-react-hooks` | 7.1.1 (2026-04-17) | 124,459,922 |
| `@vitejs/plugin-react` | 6.4.0 (2026-12-22), read 2026-12-24 | 155,462,849 |
| `oxc-transform-react` | 0.164.0 (2026-12-21), read 2026-12-24 | 4,009,437 |

### React Compiler

- **Status:**
  - "We are releasing the compiler's first stable release today. React Compiler works on both React and React Native" (react.dev blog, 2025-10-07; [REACTDEV @c3c956b blog/2025/10/07/react-compiler-1.md](https://github.com/reactjs/react.dev/blob/c3c956bef083142ea94dd04068b389195db98dad/src/content/blog/2025/10/07/react-compiler-1.md)).
  - "While it is implemented as a Babel plugin currently, the compiler is largely decoupled from Babel".
- **React versions:**
  - "React Compiler is compatible with React 17 and up." (same post)
  - The `target` option takes `'17' | '18' | '19'` and defaults to `'19'`. Targets 17 and 18 need `react-compiler-runtime` ([REACTDEV @be77c2a reference/react-compiler/target.md](https://github.com/reactjs/react.dev/blob/be77c2a257c8137d030538eb3db4e8c8926f20a8/src/content/reference/react-compiler/target.md)).
  - `react@19.3.1` exports `./compiler-runtime`.
- **How it is turned on:**

  | Build path | Fact | Source |
  | --- | --- | --- |
  | Babel | "React Compiler must run **first** in your Babel plugin pipeline." | [REACTDEV @c3c956b learn/react-compiler/installation.md](https://github.com/reactjs/react.dev/blob/c3c956bef083142ea94dd04068b389195db98dad/src/content/learn/react-compiler/installation.md) |
  | Vite | With `@vitejs/plugin-react` 6, `reactCompilerPreset()` plus `@rolldown/plugin-babel`: "In `@vitejs/plugin-react@6.0.0`, the inline Babel option was removed." | same |
  | Next.js | `reactCompiler: true`. "`v16.0.0` \| `reactCompiler` stabilized and moved from `experimental.reactCompiler` to the top-level `reactCompiler` option." "Next.js uses a custom SWC optimization that only applies the React Compiler to relevant files". | [nextjs.org reactCompiler](https://nextjs.org/docs/app/api-reference/config/next-config-js/reactCompiler) (updated 2026-10-02) |
  | Expo | "Babel is automatically configured in Expo SDK 54 and later." "React Compiler lint rules are included by default with `eslint-config-expo` in SDK 55 and later." | [docs.expo.dev/guides/react-compiler](https://docs.expo.dev/guides/react-compiler/) |
  | Oxc (no Babel) | "The package `oxc-transform-react` applies React Compiler's automatic memoization. It is more than 10 times faster than Babel in our preliminary benchmark." It is turned on in `@vitejs/plugin-react` 6.1.0+ (Vite 8) with `react({ compiler: true })`, which the post calls "the experimental integration". The post also says the React team's Rust port "was also unfinished, had bugs, and did not yet conform to the original Babel implementation". | [oxc.rs blog, 2026-08-18](https://oxc.rs/blog/2026-08-18-react-compiler-support.html) |

  `@vitejs/plugin-react` 6.4.0 widened the optional peer `oxc-transform-react` from `>=0.152.0 <0.157.0` to `>=0.152.0 <0.165.0`, so the latest, 0.164.0, is inside it. It also added `compiler.experimentalSsrTransform` ([CHANGELOG](https://github.com/vitejs/vite-plugin-react/blob/plugin-react@6.4.0/packages/plugin-react/CHANGELOG.md)).
- **The Rust port has its own repository** (read 2026-12-24): [react/compiler](https://github.com/react/compiler), "Rust port of the React Compiler on top of Oxc", MIT, created 2026-12-19 in the `react` organization. Its [README](https://github.com/react/compiler/blob/1b0219680d63876a5254cb44dea15bc566f69f43/README.md) says "This repo is the source of truth", that it holds the `oxc-transform-react` npm package, and that "Oxlint's React rules use this compiler": Oxc keeps a copy of the crate. Open there:

  | Issue or PR | Fact |
  | --- | --- |
  | [#4](https://github.com/react/compiler/issues/4) | With `outputMode: 'ssr'`, an object method returned from `useMemo` makes the transform panic, and the Node process exits. |
  | [#5](https://github.com/react/compiler/issues/5) | With `outputMode: 'ssr'`, 0.164.0 drops the setter of `useState` and still passes it as a prop. The build reports nothing, and rendering throws a `ReferenceError`. |
  | [#22](https://github.com/react/compiler/pull/22) | Spread children lose their spread: `<List>{...items}</List>` compiles to `<List>{items}</List>`, so `List` gets one value in place of one child for each item. Open fix. |
  | [#29](https://github.com/react/compiler/pull/29) | `break label` in a `switch` inside the labeled loop compiles to a bare `break`, which ends only the `switch`, so the loop goes on: over `["a", "stop", "b"]`, a loop that ends at `"stop"` also collects `"b"`. Open fix. |
  | [#31](https://github.com/react/compiler/pull/31) | In a file with its own `Symbol` (`const Symbol = '₹'`), the compiled component calls `Symbol.for` on that one and throws `TypeError: Symbol.for is not a function`. Open fix. |
  | [#38](https://github.com/react/compiler/issues/38) | `const $ = _c(N)` has no source mapping, so a component stack in an error tracker stays minified. |
  | [#42](https://github.com/react/compiler/issues/42) | From 0.157.0 to 0.163.0, memory grows with the square of the component's size when a nested function assigns a captured variable. The issue is open, and 0.164.0 no longer does it: its reproduction with 500 ternaries, run here on Node 26.15.1 (macOS arm64), peaked at 160 MiB on 0.156.0, 1,745 MiB on 0.163.0 and 74 MiB on 0.164.0. |
  | [#43](https://github.com/react/compiler/issues/43) | Since 0.156.0, a callback `() => items?.[0].run()` passed to a hook makes the render read `items?.[0].run` as a cache key: with an empty list, it throws a `TypeError`. |
  | [#50](https://github.com/react/compiler/pull/50) | A pull request that takes a shared core out of the Oxc crate and adds an experimental SWC frontend. |

  #22, #29, #31 and #43 were run here on 0.164.0 (Node 26.15.1, `react` 19.3.1, `reportDiagnostics: true`): each compiled with an empty `errors`, and rendered another result than the same component without the compiler.
- **React 19.3:** the word "compiler" appears neither in the 19.3 blog post ([REACTDEV @fde7662 blog/2026/09/09/react-19-3.md](https://github.com/reactjs/react.dev/blob/fde76629141c5879fa67dd5c0266f39afbb984b6/src/content/blog/2026/09/09/react-19-3.md)) nor in the `19.3.0` CHANGELOG section ([react/react @e8738f0 CHANGELOG.md](https://github.com/react/react/blob/e8738f0c628b4c321c5ce8077390ba48a8208341/CHANGELOG.md)). The CHANGELOG has no 19.3.1 entry.

### Hook rules as implemented

**`eslint-plugin-react-hooks` 7.1.1** (RH, `src/index.ts`; rule names from `compiler/packages/babel-plugin-react-compiler/src/CompilerError.ts` at `1ddff43`):

| Preset | Rules |
| --- | --- |
| `recommended` (16) | Not compiler-based: `rules-of-hooks` (error), `exhaustive-deps` (warn). Compiler-based: `config`, `error-boundaries`, `gating`, `globals`, `immutability`, `preserve-manual-memoization`, `purity`, `refs`, `set-state-in-effect`, `set-state-in-render`, `static-components`, `use-memo` (error); `unsupported-syntax`, `incompatible-library` (warn). |
| `recommended-latest` (17) | `recommended` plus `void-use-memo` (error) |
| In no preset (11) | `capitalized-calls`, `memoized-effect-dependencies`, `exhaustive-effect-dependencies`, `no-deriving-state-in-effects`, `fbt`, `hooks`, `invariant`, `rule-suppression`, `syntax`, `todo`, `memo-dependencies` |
| Deprecated no-op | `component-hook-factories`: "Deprecated: this rule has been removed in 7.1.0" |

The exported `rules` object has 29 keys: 2 standalone, 26 compiler rules (one per `ErrorCategory` member) and 1 deprecated. The react.dev rule reference still lists `component-hook-factories` under "Recommended Rules" ([REACTDEV @be77c2a reference/eslint-plugin-react-hooks/index.md](https://github.com/reactjs/react.dev/blob/be77c2a257c8137d030538eb3db4e8c8926f20a8/src/content/reference/eslint-plugin-react-hooks/index.md)). The built plugin's `meta.version` string reads `7.0.0`.

**oxlint 1.97.0:**

- The `react` plugin has 85 rules (files in OXC `crates/oxc_linter/src/rules/react`, matching the 85 `pub mod` lines in `rules.rs`).
- Native hook rules:
  - `react/rules-of-hooks`: category `pedantic`, flagged `recommended`, added in 0.3.3.
  - `react/exhaustive-deps`: category `correctness`, `recommended`, added in 0.12.0.
- React Compiler rules: 22 files use `declare_react_compiler_lint!`, all added in 1.79.0. They call the vendored `oxc_react_compiler` crate.
  - `correctness`, flagged `recommended`: `error-boundaries`, `globals`, `immutability`, `incompatible-library`, `preserve-manual-memoization`, `purity`, `refs`, `set-state-in-effect`, `set-state-in-render`, `static-components`, `use-memo`.
  - Other categories: `void-use-memo` (correctness); `unsupported-syntax` (restriction, recommended); `invariant`, `rule-suppression`, `syntax`, `todo` (restriction); `capitalized-calls`, `exhaustive-effect-dependencies`, `hooks`, `memo-dependencies` (suspicious); `no-deriving-state-in-effects` (perf).
- Not ported, per the oxc blog post above: `config` ("Oxlint uses fixed, valid compiler options."), `gating`, `fbt` and `memoized-effect-dependencies`.
- Defaults ([oxc.rs plugins page](https://oxc.rs/docs/guide/usage/linter/plugins.html)):
  - The `react` plugin is "Default: No".
  - "The React Compiler rules ... are experimental and off by default, so the React plugin and the desired rule categories must be enabled explicitly."
- JS plugins ([oxc.rs js-plugins page](https://oxc.rs/docs/guide/usage/linter/js-plugins.html)):
  - "JS plugins are currently in alpha, and remain under active development."
  - `eslint-plugin-react-hooks` is listed as known-supported.
  - The conformance snapshot at OXC `apps/oxlint/conformance/snapshots/react-hooks.md` was "Tested against" react-hooks at 19.2.3-era source: 5,021 tests, 5,007 passing, 0 failing, 14 skipped. No result was found for 7.1.1.

### Server Components boundaries

- `'use client'` ([REACTDEV @b440d66 reference/rsc/use-client.md L50-55](https://github.com/reactjs/react.dev/blob/b440d6698f6e21d56a78b10f625bd23191183588/src/content/reference/rsc/use-client.md?plain=1#L50-L55)):
  - "`'use client'` must be at the very beginning of a file, above any imports or other code (comments are OK). They must be written with single or double quotes, but not backticks."
  - "When a `'use client'` module is imported from another client-rendered module, the directive has no effect."
- `'use server'` ([REACTDEV @dc8eb1e reference/rsc/use-server.md L41-51](https://github.com/reactjs/react.dev/blob/dc8eb1ed6370b16bde0d3ea61981519e5282de09/src/content/reference/rsc/use-server.md?plain=1#L41-L51)):
  - "`'use server'` can only be used in server-side files."
  - "`'use server'` can only be used on async functions."
  - "Arguments to Server Functions are fully client-controlled."
- React 19.3: "In React 19.3, Server Components can import and render Context directly from a `'use client'` module" (19.3 blog post above).
- Marker packages, with downloads for the week of 2026-12-06:
  - `server-only` 0.0.1 (2022-09-03), 36,555,608/week. Its `react-server` export is an empty module; the default export throws "This module cannot be imported from a Client Component module. It should only be used from a Server Component."
  - `client-only` 0.0.1 (2022-09-03), 97,452,957/week.

**Server Components advisories.** `gh api repos/react/react/security-advisories` lists 10. All affect `react-server-dom-webpack`, `-parcel` and `-turbopack`.

| GHSA | Severity | Published | Summary | Fixed in |
| --- | --- | --- | --- | --- |
| [GHSA-fv66-9v8q-g76r](https://github.com/react/react/security/advisories/GHSA-fv66-9v8q-g76r) | critical | 2025-12-03 | Remote code execution ("rated CVSS 10.0" on react.dev) | 19.0.1, 19.1.2, 19.2.1 |
| [GHSA-925w-6v3x-g4j4](https://github.com/react/react/security/advisories/GHSA-925w-6v3x-g4j4) | medium | 2025-12-11 | Source code exposure | 19.0.2, 19.1.3, 19.2.2 |
| [GHSA-2m3v-v2m8-q956](https://github.com/react/react/security/advisories/GHSA-2m3v-v2m8-q956) | high | 2025-12-11 | Denial of service | 19.0.2, 19.1.3, 19.2.2 |
| [GHSA-7gmr-mq3h-m5h9](https://github.com/react/react/security/advisories/GHSA-7gmr-mq3h-m5h9) | high | 2025-12-12 | Denial of service | 19.0.3, 19.1.4, 19.2.3 |
| [GHSA-83fc-fqcc-2hmg](https://github.com/react/react/security/advisories/GHSA-83fc-fqcc-2hmg) | high | 2026-01-26 | Denial of service | 19.0.4, 19.1.5, 19.2.4 |
| [GHSA-479c-33wc-g2pg](https://github.com/react/react/security/advisories/GHSA-479c-33wc-g2pg) | high | 2026-04-08 | Denial of service | 19.0.5, 19.1.6, 19.2.5 |
| [GHSA-rv78-f8rc-xrxh](https://github.com/react/react/security/advisories/GHSA-rv78-f8rc-xrxh) | high | 2026-05-06 | Denial of service | 19.0.6, 19.1.7, 19.2.6 |
| [GHSA-wx67-qw84-cm4g](https://github.com/react/react/security/advisories/GHSA-wx67-qw84-cm4g) | high | 2026-07-21 | "Denial of Service in Server Functions" | 19.0.8, 19.1.9, 19.2.8 |
| [GHSA-h3gv-c5rc-p453](https://github.com/react/react/security/advisories/GHSA-h3gv-c5rc-p453) | high | 2026-10-14 | "Denial of Service in Server Functions" | 19.0.9, 19.1.10, 19.2.9, 19.3.1 |
| [GHSA-xqc2-xf4c-x3h3](https://github.com/react/react/security/advisories/GHSA-xqc2-xf4c-x3h3) | critical | 2026-10-14 | "Unauthenticated Remote Code Execution in React Server Components" (affects 19.3.0) | 19.0.9, 19.1.10, 19.2.9, 19.3.1 |

On 2026-12-13, OSV returned 9 of the 10 for each `react-server-dom-*` package; GHSA-h3gv-c5rc-p453 was missing. The react.dev blog index has no post for the 2026-10-14 advisories.

### Lint rules and checks for React

| Tool | Version (date) | Downloads/week | What it checks |
| --- | --- | ---: | --- |
| `eslint-plugin-react-hooks` | 7.1.1 (2026-04-17) | 124,459,922 | 16 rules in `recommended`, 17 in `recommended-latest` (above) |
| oxlint `react` plugin | 1.97.0 (2026-12-07) | 60,350,789 (`oxlint`) | 85 rules, including `rules-of-hooks`, `exhaustive-deps` and 22 React Compiler rules. Off by default. |
| `@next/eslint-plugin-next` | 16.5.1 (2026-12-07) | 52,594,464 | 22 rules. The only Server Components boundary rule is `no-async-client-component` ("Prevent Client Components from being async functions."), `warn` in `recommended`. |
| oxlint `nextjs` plugin | 1.97.0 | | 21 rules, including `no-async-client-component` (OXC `crates/oxc_linter/src/rules/nextjs`) |
| `eslint-plugin-react-rsc` | 5.30.9 (2026-12-12) | 2,510,218 | 1 rule, `function-definition`, `error` in `recommended`. One of its messages: "Functions exported from files with `use server` directive are React Server Functions and therefore must be async." |
| `eslint-plugin-react-server-components` | 1.2.0 (2024-05-26) | 24,390 | `use-client`, `react-events`. Its README calls it an "Experiment in making an ESLint rule for enforcing `"use client"` in client components". |
| `eslint-config-expo` | SDK 55+ | | Includes the React Compiler lint rules by default (Expo guide above) |

## Effect 4.2

### Module layout (`effect@4.2.1`, 2026-12-06)

- One package. "In v4, functionality that previously lived in separate packages ships inside `effect` under the `effect/*` namespaces, including `http`, `http-api`, `rpc`, `cluster`, `workflow`, `cli`, `ai`, `sql`, and `reactivity`." (EFFECT `packages/effect/README.md`)
- The root entry `effect` re-exports 149 modules (EFFECT `packages/effect/src/index.ts`). Their labels: 121 `stable`, 22 `unstable` and 6 `experimental`.
  - Unstable: `Bytes`, `ByteSize`, `ChannelSchema`, `ErrorReporter`, `ExecutionPlan`, `FileSystem`, `Graph`, `HashRing`, `LayerMap`, `LayerRef`, `Newtype`, `PartitionedSemaphore`, `Path`, `PathFilter`, `PlatformError`, `Rational`, `SemVer`, `SemVerRange`, `Stdio`, `Terminal`, `TxChunk`, `Version`.
  - Experimental: `Codegen`, `FiberDiagnostics`, `Glob`, `IgnoreFile`, `Supervisor`, `TextDiff`.
- 26 namespace entries (`effect/<name>`): `ai`, `chat`, `cli`, `cluster`, `crypto`, `devtools`, `encoding`, `eventlog`, `graphql`, `http`, `http-api`, `jose`, `net`, `observability`, `persistence`, `process`, `protobuf`, `reactivity`, `rpc`, `schema`, `socket`, `sql`, `testing`, `ui`, `workers`, `workflow`.
  - Every entry in their barrels is `unstable` or `experimental`, except four `stable` entries in `encoding` and one in `testing`.
  - `graphql`, `protobuf` and `ui` are `experimental` throughout.
  - Counted from the `@stability` tags in each `src/<name>/index.ts` of the 4.2.1 npm tarball.
- Platform packages at 4.2.1: `@effect/platform-node` (depends on `undici ^8.14.0`), `@effect/platform-node-shared`, `@effect/platform-bun`, `@effect/platform-browser`, `@effect/platform-deno` and `@effect/platform-cloudflare` (Cluster on Durable Objects, "experimental"). There are also `@effect/sql-*` drivers, among them `@effect/sql-d1` and `@effect/sql-sqlite-do`, plus `@effect/opentelemetry` and `@effect/vitest` (EFFECT `packages/`).
- Requirements (README): "TypeScript 5.9 or newer. TypeScript 7 is recommended for the best performance and compatibility with Effect's TypeScript tooling"; "Node.js 22.19 or newer"; "the `strict` flag must be enabled".

### The unstable-module convention

- Paths: unstable modules once lived under `effect/unstable/*`. 4.0.0-rc.118 (PR #8354) moved them to `effect/*` and removed the old paths: "These APIs remain `@stability unstable`." (EFFECT `packages/effect/CHANGELOG.md` L3096)
- Labels (EFFECT `MIGRATION.md` L40-67):
  - "`@stability unstable` means an API may receive new features in patch releases and breaking changes in minor releases."
  - "`@stability experimental` means it may receive new features and breaking changes across patch versions."
  - "`@stability stable` and APIs without a stability tag follow strict semver. Every module and directly importable export declares its stability explicitly."
- Third-party exposure: "APIs that expose a third-party dependency are also marked `@stability unstable`". The examples include `@effect/platform-node/Undici` and the `@effect/opentelemetry` integration.
- Across the 149 root module files (`src/*.ts` without `index.ts`), there are 6,635 `stable`, 1,083 `unstable` and 141 `experimental` tags.
- Checks: the Effect language service reports `unstableApiUsage` ("Warns when using an API marked @stability unstable") and `experimentalApiUsage`, both `warning` by default. A third rule, `apiStabilityLeak`, "Reports exported APIs whose public surface exposes a less stable type" (off by default). In `tsc` mode, `ignoreEffectWarningsInTscExitCode` defaults to `false`, so warnings change the exit code ([tsgo README L338-343](https://github.com/Effect-TS/tsgo/blob/@effect/tsgo@0.78.0/README.md?plain=1#L338-L343)).

### Effect Schema and Zod

| Fact | Effect `Schema` | Zod |
| --- | --- | --- |
| Where | `effect` core module `Schema`, labelled `stable` at module level. `src/Schema.ts` holds 472 `stable`, 194 `unstable` and 48 `experimental` export tags. Extra compilers (`SchemaJITCompiler`, `SchemaAOTCompiler`) sit in the `unstable` `effect/schema` namespace. | Separate package `zod` (see [Zod 4.6](#zod-46)) |
| Role in Effect's own guidance | "All validation and domain modeling in Effect is done with `Schema`." "**AVOID using predicates or manual parsing**" (`AGENTS.md` in the 4.2.1 tarball) | Not mentioned in the package's `AGENTS.md` |
| Standard Schema | `Schema.toStandardSchemaV1` and `Schema.toStandardJSONSchemaV1` (EFFECT `packages/effect/src/Schema.ts` L1397, L1418) | See [data-and-validation.md](data-and-validation.md) |
| Encode and decode | Both directions: "decode unknown input into typed values, and encode typed values back into their external representation" (`AGENTS.md` L118-120 in the 4.2.1 tarball) | `z.codec()` with `z.encode()` and `z.decode()` (see [Zod 4.6](#encode-and-decode)) |
| Size | Effect CI bundle report: the `schema.ts` fixture is 21.75 KB and `schema-class.ts` 22.62 KB (Rollup, minified, gzip; [PR #11805](https://github.com/Effect-TS/effect/pull/11805), 2026-12-10) | See [data-and-validation.md](data-and-validation.md) |
| Used by Effect's HTTP API | `HttpApiEndpoint` holds `params`, `query`, `headers`, `payload`, `success` and `error` as `Schema` values (EFFECT `packages/effect/src/http-api/HttpApiEndpoint.ts` L311-316) | |

### Effect language service diagnostics

Two packages provide them:

| Package | Version (date) | Downloads/week | Use |
| --- | --- | ---: | --- |
| `@effect/tsgo` | 0.78.0 (2026-12-13) | 3,206,935 | Wraps TypeScript-Go and tsrs, and patches Oxlint. Supports TypeScript `7.0.2`, `7.1.0-beta`, `7.1.1-rc`, `7.2.0-dev.20261210.1`; Oxlint `1.96.0`, `1.97.0`; `oxlint-tsgolint` `7.0.2009` ([README @0.78.0](https://github.com/Effect-TS/tsgo/blob/@effect/tsgo@0.78.0/README.md)). |
| `@effect/language-service` | 0.87.5 (2026-10-16) | 1,059,021 | TypeScript plugin for the JavaScript compiler, with 77 diagnostics in its README table. Its README says: "If you are using TypeScript 7.0 or newer, use [`@effect/tsgo`] instead." |

How CI runs them (tsgo README L65-73):

- "Linting can occur either during the `tsc` typecheck phase (with the benefit of running typechecking only once and caching the output), or via a dedicated `npx @effect/tsgo diagnostics --project tsconfig.json` command (with typechecking occurring again), or via the Oxlint Patch."
- Patch-free runners: `effect-tsgo tsc -p tsconfig.json` and `effect-tsgo oxlint --type-aware`.
- Diagnostic codes are `TS377xxx`. For example, `floatingEffect` is `TS377001` and `TS377058`, and its Oxlint name is `effecttsgo/floating-effect` ([docs/rules/floating-effect.md](https://github.com/Effect-TS/tsgo/blob/@effect/tsgo@0.78.0/docs/rules/floating-effect.md)).
- The classic package has `effect-language-service diagnostics --project` and `effect-language-service patch`.

All 158 diagnostics in `@effect/tsgo` 0.78.0, by README category and default severity. Categories come from the README diagnostics table; defaults come from `schema.json` (`effectLanguageServicePluginDiagnosticSeverityDefinition`) at the same tag. Totals: 13 error, 20 warning, 68 suggestion, 57 off.

| Category | error | warning | suggestion | off |
| --- | --- | --- | --- | --- |
| Correctness (27) | `classSelfMismatch`, `effectFnImplicitAny`, `floatingEffect`, `floatingEffectInVitest`, `missingEffectContext`, `missingEffectError`, `missingLayerContext`, `missingReturnYieldStar`, `missingStarInYieldEffectGen`, `nonObjectEffectServiceType`, `overriddenSchemaConstructor`, `schemaLiteralNonFinite`, `schemaOpaqueInstanceMember` | `duplicatePackage`, `experimentalApiUsage`, `genericEffectServices`, `obsoleteMatchImport`, `obsoleteSchemaImport`, `outdatedApi`, `promiseInEffectSuccess`, `schemaClassObjectLiteral`, `unstableApiUsage` | `emptySchemaStructInTool`, `errorPayloadShadowsName`, `schemaClassMissingBrand` | `anyUnknownInErrorContext`, `unsafeEffectTypeAssertion` |
| Anti-pattern (21) | none | `effectFnIife`, `effectGenUsesAdapter`, `effectInFailure`, `effectInVoidSuccess`, `globalErrorInEffectCatch`, `globalErrorInEffectFailure`, `layerMergeAllWithDependencies`, `lazyPromiseInEffectSync`, `multipleEffectProvide`, `scopeInLayerEffect`, `unknownInEffectCatch` | `catchUnfailableEffect`, `lazyEffect`, `leakingRequirements`, `preferUnsafeConstructor`, `returnEffectInGen`, `runEffectInsideEffect`, `schemaSyncInEffect`, `tryCatchInEffectGen` | `effectTryWithoutCatch`, `strictEffectProvide` |
| Effect-native (30) | none | none | `abortControllerInEffect` | `asyncFunction`, `cryptoRandomUUID`, `cryptoRandomUUIDInEffect`, `extendsNativeError`, `globalConsole`, `globalConsoleInEffect`, `globalDate`, `globalDateInEffect`, `globalFetch`, `globalFetchInEffect`, `globalJson`, `globalJsonInEffect`, `globalRandom`, `globalRandomInEffect`, `globalTimers`, `globalTimersInEffect`, `instanceOfSchema`, `newPromise`, `nodeBuiltinImport`, `preferEffectArray`, `preferEffectNumber`, `preferEffectRecord`, `preferEffectString`, `preferSchemaOverJson`, `processEnv`, `processEnvInEffect`, `promiseAllInEffect`, `promiseRaceInEffect`, `schemaSync` |
| Style (79) | none | none | `acquireReleaseDisposable`, `allOfMapToForEach`, `catchAllTagDispatchToCatchTag`, `catchAllToMapError`, `catchChainToFirstSuccessOf`, `catchConditionalRefailToCatchIf`, `catchDieToOrDie`, `catchIfTagToCatchTag`, `catchRefailToTapError`, `catchTagToCatchReason`, `catchToIgnore`, `catchToOrElseSucceed`, `effectFnOpportunity`, `effectMapFlatten`, `effectMapVoid`, `effectSleepZeroToYieldNow`, `effectSucceedWithUndefined`, `effectSucceedWithVoid`, `failCauseToConstructor`, `flatMapConditionalToFilterOrFail`, `flatMapIdentityToFlatten`, `flatMapIgnoredParamToAndThen`, `flatMapMapToZipWith`, `flatMapProvideServiceToProvideServiceEffect`, `flatMapToMap`, `flatMapToTap`, `manualMetricTapToTrack`, `mapConstToAs`, `mapSomeCatchNoSuchElement`, `mapSomeToAsSome`, `matchBooleanToIsSuccess`, `matchEffectToMapBoth`, `matchEffectToMatch`, `matchToResultOrOption`, `multipleCatchTag`, `onExitFailureToOnError`, `optionMatchToFromOption`, `preferSucceedSomeOrNone`, `preferTypedSchemaDecoder`, `provideLayerSucceedToProvideService`, `raceFirstWithSleepToTimeout`, `redundantMapError`, `redundantOrDie`, `redundantSchemaTagIdentifier`, `resultMatchToFromResult`, `runOfExitToRunExit`, `schemaNumber`, `schemaStructWithTag`, `suspendFailToFailSync`, `syncToSucceed`, `timeoutCatchTagToTimeoutOrElse`, `unnecessaryEffectGen`, `unnecessaryFailYieldableError`, `unnecessaryPipe`, `unnecessaryPipeChain`, `unnecessaryTypeofType` | `deterministicKeys`, `effectDoNotation`, `forLoopPushToForEach`, `mapMapErrorToMapBoth`, `missedPipeableOpportunity`, `missingConcurrencyOption`, `missingEffectServiceDependency`, `missingPipeableSignature`, `nestedEffectGenYield`, `newSchemaClass`, `noStaticLayerOnService`, `preferBarrelImport`, `preferNamespaceImport`, `preferSchemaTaggedError`, `preferSchemaTypeProperty`, `provideMergeAllToArray`, `schemaUnionOfLiterals`, `serviceNotAsClass`, `sqlTaggedRowTypeToSqlSchema`, `strictBooleanExpressions`, `typeUnionToSchemaUnion`, `unnecessaryArrowBlock`, `yieldInCallArgument` |
| Maintainers (1) | none | none | none | `apiStabilityLeak` |

Rules that concern the HTTP client choice: `globalFetch`, "Warns when using the global fetch function outside Effect generators instead of the Effect HTTP client", and `globalFetchInEffect`. Both are off by default.

### Official agent docs and skills

| Item | What | Source |
| --- | --- | --- |
| `AGENTS.md` and `CLAUDE.md` in the `effect` package | Byte-identical, 22,033 bytes. They open with: "When you need to find information about Effect, use this documentation and the Effect source code available in your environment." | npm tarball `effect-4.2.1.tgz` |
| `ai-docs/` in the `effect` package | Example-backed guides: `01_effect` to `90_ui`, including `50_http-client`, `51_http-server`, `40_sql` and `09_testing` | same |
| `Effect-TS/skills` | Two skills: `effect-ts`, which "directs agents to the guidance shipped with the installed Effect package at `node_modules/effect/AGENTS.md`", and `effect-v3-to-v4` | [README @155c50c](https://github.com/Effect-TS/skills/blob/155c50c911f9c99c294ef8a4461981c5bbe6453e/README.md) |
| Effect-TS/effect `.agents/skills/` | Contributor skills such as `jsdocs`, `changesets` and `bundle-analysis` | EFFECT `.agents/skills/` |

### Lint rules and checks for Effect

| Tool | Version (date) | Downloads/week | Notes |
| --- | --- | ---: | --- |
| `@effect/tsgo` diagnostics | 0.78.0 | 3,206,935 | 158 rules, listed above |
| `@effect/eslint-plugin` | 0.3.2 (2025-04-24) | not measured | Two rules in the repository: `dprint` and `no-import-from-barrel-package` ([Effect-TS/eslint-plugin @44bba8a src/rules](https://github.com/Effect-TS/eslint-plugin/tree/44bba8afb40ad3f36be7acc35d70afe067e424f9/src/rules)) |
| `oxlint-plugin-effect` (third party) | 0.32.4 (2026-11-17) | 82,165 | 73 rules, loaded through Oxlint `jsPlugins` |
| `@effect/vitest` | 4.2.1 (2026-12-06) | 4,446,925 | `it.effect` and `it.layer` test helpers. The `floatingEffectInVitest` diagnostic covers Effects returned from Vitest callbacks that are not Effect-aware. |

## Zod 4.6

Short names used in this section:

- **ZNPM** is the npm tarball `https://registry.npmjs.org/zod/-/zod-4.6.7.tgz`, files under `package/src/`.
- Release notes are the zod repository's GitHub releases for each tag (`v4.4.0`, `v4.5.0`, `v4.6.0`, `v4.6.7`), read through `gh api`. The repository is under a personal account, so this file gives no URL.
- Docs pages on zod.dev were read on 2026-12-13.

### Versions

| Release | Date | Notes |
| --- | --- | --- |
| 4.6.7 | 2026-10-12 | `latest`; 480,598,448 downloads/week; no runtime dependencies |
| 4.6.0 | 2026-09-09 | `.validate()` "up to 35x faster than `.safeParse().success` on a compiled schema"; `z.withParser()` for environments without `new Function`; error maps "run when `result.error` is first read, not at parse time" |
| 4.5.0 | 2026-08-28 | "`z.compile()` — the flagship feature of Zod 4.5": "On objects, arrays, and unions, this speeds up parsing by a factor of ~3–9." The compiled snippet "can be executed via `new Function()`". |
| 4.4.0 | 2026-04-29 | "a wide set of correctness and soundness fixes. Some fixes intentionally make Zod stricter"; `sideEffects: false` |

The Workers runtime does not allow `new Function`: "For security reasons, the following are not allowed: `eval()`, `new Function`" (CFD `docs/workers/runtime-apis/web-standards.mdx` L18-20). Zod's compile page: "Compilation uses `new Function`, which is unavailable in CSP/no-`eval` environments". The escape hatch is `z.config({ jitless: true })` ([zod.dev/compile](https://zod.dev/compile)).

### `zod/mini`

- "Zod Mini is a tree-shakable variant of Zod." Its API uses functions where `zod` uses methods, for example `z.string().check(z.minLength(5), z.maxLength(10), z.trim())` ([zod.dev/packages/mini](https://zod.dev/packages/mini)).
- `@zod/mini` 4.6.7 "re-exports `zod/mini` from a peer dependency on `zod`".
- "Zod Mini does not load any locale by default; instead all error messages default to `Invalid input`."
- Size claims (gzip):

  | Page | Script | Zod Mini | Zod |
  | --- | --- | --- | --- |
  | mini page | `z.boolean().parse(true)` | 2.12 kb | 5.91 kb |
  | mini page | 3-key object | 4.0 kb | 13.1 kb |
  | [zod.dev/v4](https://zod.dev/v4) | the same boolean script | 1.88 kb | 5.36 kb (Zod 3: 12.47 kb) |

  The mini page also says "run your own benchmarks" and "In general you should probably use regular Zod unless you have uncommonly strict constraints around bundle size."

### JSON Schema

- `z.toJSONSchema()` takes `target: "draft-04" | "draft-07" | "draft-2020-12" | "openapi-3.0"`, and "By default, Zod will target Draft 2020-12." ([zod.dev/json-schema](https://zod.dev/json-schema); ZNPM `v4/core/to-json-schema.ts` L49)
- `z.fromJSONSchema()` is "**Experimental** ... not considered part of Zod's stable API" (ZNPM `v4/classic/from-json-schema.ts`). It reads draft-2020-12, draft-7, draft-4 and openapi-3.0, and is not exported from `zod/mini`.

### Error customization

- `error` parameter: "Virtually every Zod API accepts an optional error message", as a string or as `(iss) => ...` ([zod.dev/error-customization](https://zod.dev/error-customization)).
- Precedence, highest first: the check's `error`, then the schema's, then the per-parse `error`, then the global `z.config({ customError })`, then the locale (`z.config(en())`).
- "The regular `zod` library loads the `en` locale automatically". `zod/locales` has 61 locales at 4.6.7: 63 exports, of which 2 are deprecated aliases.
- Formatting ([zod.dev/error-formatting](https://zod.dev/error-formatting)):
  - `z.treeifyError()`, `z.prettifyError()` and `z.flattenError()`.
  - `z.formatError()` is "Deprecated. Use `z.treeifyError()` instead."

### Performance claims

| Claim | Source | Caveat stated |
| --- | --- | --- |
| "14x faster string parsing", "7x faster array parsing", "6.5x faster object parsing" against Zod 3 | [zod.dev/v4](https://zod.dev/v4) | "runtime: node v22.13.0 (arm64-darwin)". The object figure uses the community typescript-runtime-type-benchmarks suite. |
| "100x reduction in `tsc` instantiations" (>25,000 to ~175) | zod.dev/v4 | "The exact numbers may change as the implementation evolves." |
| `z.compile()` ~3–9x; `z.validate()` "up to 16x faster on invalid data" | v4.5.0 release notes | Needs `new Function` |
| `.validate()` up to 35x on a compiled schema; "Without compilation it is up to 5.9x faster" | v4.6.0 release notes | |

### Encode and decode

`z.codec()` (ZNPM `v4/classic/schemas.ts` L2581) with `z.encode()` and `z.decode()` (`v4/classic/parse.ts` L38-45) runs a schema in both directions.

### Lint rules for Zod

npm search for `eslint-plugin zod`, top 20 reviewed. Downloads are for the week of 2026-12-06; rule counts come from the tarballs.

| Package | Version (date) | Downloads/week | Rules | Notes |
| --- | --- | ---: | ---: | --- |
| `eslint-plugin-zod` | 5.5.0 (2026-12-11) | 425,704 | 48 | Peer `zod ^4`. Also runs in Oxlint through `jsPlugins` (peer `oxlint ^1.59.0`). |
| `eslint-plugin-import-zod` | 1.2.1 (2025-11-14) | 146,458 | 1 | `prefer-zod-namespace` |
| `oxlint-plugin-import-zod` | 1.0.1 (2026-07-16) | 32,917 | 1 | |
| `eslint-plugin-zod-v4` | 0.4.1 (2026-09-26) | 13,891 | 17 | Migration from v3 to v4 |
| `eslint-plugin-zod-x` | 2.1.0 (2026-01-14) | 4,118 | 17 | Deprecated: "Use eslint-plugin-zod >=3." |
| `eslint-plugin-zod-mini` | 2.4.0 (2026-12-11) | 1,695 | 31 | Peer `zod ^4` |

Oxlint 1.97.0 and Biome 2.6.11 have no native Zod rules. This was checked by rule file names only.

## Coverage limits

- The Cloudflare facts come from the docs source at one commit and were not checked against the rendered site.
- Rule counts for eslint-plugin-n and oxlint are counts of README rows and rule files, not of the rules registered at runtime.
- Effect stability counts are `@stability` tag counts in source. A module-level tag and the tags of its exports are counted separately.
- `@cloudflare/vitest-pool-workers` 0.23.0 has no git tag in workers-sdk. Its facts come from the registry manifest only.
