# Bun atlas

Bun 1.5's built-in toolchain: `bun check`, `bun lint`, `bun fmt`, `bun test`, `bun install` and `bun compile`. For each: what it ports, which upstream release it follows, how it differs from that tool, and how it ran on this repository's own TypeScript package. Also the practices Bun's own docs and lint rules state, above all for ahead-of-time compilation.

## Snapshot

- Date: 2026-12-20, for release metadata, documentation and measurements.
- Reference versions:
  - Bun 1.5.0: tag `bun-v1.5.0` (commit `9749a871ac9f4fec0bc51eea60116890314e5e37`), GitHub release published 2026-12-18T22:02:22Z, npm `bun@1.5.0` published 2026-12-18T22:12:44Z;
  - the tools it was compared with, as pinned in `packages/coding-kit/package.json` at commit `0c34e55`: oxlint 1.98.0, oxfmt 0.83.0, tsrs 7.1.0 (TypeScript 7.1.2) and Vitest 5.1.2.

## Numbers

| Count | What was counted |
| ---: | --- |
| 1.87 | The oxlint release whose rules `bun lint` implements, "whatever version you had installed". coding-kit pins oxlint 1.98.0. |
| 0.72 | The oxfmt release whose output `bun fmt` prints, "whatever version you had installed". coding-kit pins oxfmt 0.83.0. |
| 7.1.2 | The TypeScript version `bun check` follows, from `process.versions.typescript`. tsrs 7.1.0 reports the same TypeScript version. |
| 1 | Rules in coding-kit's own oxlint config that `bun lint` does not support: `typescript/no-unsafe-class-instance-assignment`, added in oxlint 1.95.0. With it, `bun lint` exits with code 2. |
| 78 of 78 | coding-kit custom rules that fired with their exact IDs under `bun lint`, which also reported nothing on the clean fixture. |
| 81 of 81 | Files that `bun fmt` and oxfmt 0.83.0 formatted to byte-identical output with the same config. |
| 1046 of 1046 | Tests that passed under both `vitest run` and `bun test`, in the same 9 files. |
| 1.8x, 2.0x, 1.8x | Mean wall-time speed-up of `bun lint`, `bun fmt` and `bun check` over oxlint, oxfmt and tsrs on the package. |
| 2.0x | Mean wall-time slow-down of `bun test` against Vitest on the same 9 files. |
| 0 | Options in Bun's docs that match pnpm's `trustPolicy`, `blockExoticSubdeps`, `strictDepBuilds` or `minimumReleaseAgeStrict`. |
| 29 | Rules in Bun's own `bun` lint plugin, all off by default. 7 of them overlap a coding-kit rule or pick ([practices.md](practices.md#buns-bun-lint-plugin)). |
| 15 | Slow patterns, with Bun's fix, from the compiler's `--explain` and types pages ([practices.md](practices.md#code-that-compiles-well)). |
| 2.8x | Faster cold start of a compiled Hono + zod + Drizzle service than `bun run`, with throughput 0–7% lower under load ([aot-trial.md](aot-trial.md#findings)). |
| 15x | Faster zod validation in a compiled CLI with a parser written to a source file at build time, against zod's default ([aot-trial.md](aot-trial.md#zod)). |
| 4.4x | Slower row decoding in Drizzle's `/postgres` client in an AOT executable than under `bun run`, with its default `decode: 'auto'`. Building with `--disallow-code-generation-from-strings` made it 3.5x faster ([dependencies.md](dependencies.md#findings)). |
| 3.1x | Faster Effect Schema decoding in an AOT executable with a decoder written at build time by Effect's unstable `SchemaAOTCompiler` ([dependencies.md](dependencies.md#effect)). |
| 2.1x | Faster argon2id with `@node-rs/argon2` than with `Bun.password` at the same settings; 1.6x faster than `crypto.argon2` on Node 26 ([dependencies.md](dependencies.md#tokens-and-passwords)). |

## Files

| File | Contents |
| --- | --- |
| [toolchain.md](toolchain.md) | `bun check`, `bun lint`, `bun fmt`, `bun test` and `bun install`: the upstream each follows, configs read, documented differences, exit codes, flags that mean something else, and Bun's own benchmark claims. |
| [compile.md](compile.md) | `bun compile`: its experimental status, what changes against `bun run`, packages that don't work, what it doesn't support, the numbers Bun states, and the runtime's breaking changes in 1.5. |
| [practices.md](practices.md) | What Bun's docs and lint rules tell you to do: when to compile ahead of time, code that compiles well, hardening, startup and size, testing compiled code, libraries, containers, the server, the recommended tsconfig, and the `bun` lint plugin, each with the closest coding-kit rule. |
| [aot-trial.md](aot-trial.md) | `bun compile` on a small Hono + zod + Drizzle service and a CLI: build time, size, cold start, throughput, memory, `--aot-harden`, the `--explain` report, and four ways to speed up zod, with the source to repeat it. |
| [dependencies.md](dependencies.md) | Drizzle, Effect, Hono, jose, argon2 and native add-ons under `bun run` and in `bun compile` executables, with Drizzle and argon2 on Node 26: code built from strings, the options that avoid it, timings, and what the build tools report, with the source to repeat it. |
| [measurements.md](measurements.md) | Bun 1.5.0 against oxlint, oxfmt, tsrs and Vitest on `packages/coding-kit`: timings, rule support, custom-rule parity, format output, type errors and test results, with the commands to repeat them. |

## Method

- Docs: Bun's documentation is read from the `docs/` folder of [oven-sh/bun](https://github.com/oven-sh/bun/tree/bun-v1.5.0/docs) at tag `bun-v1.5.0`. Links point to that tag and its lines. To check that an option is absent, all 1406 `.mdx` files under `docs/` at that tag were searched.
- Release post: [bun.com/blog/bun-v1.5](https://bun.com/blog/bun-v1.5), fetched as text on 2026-12-20. Its benchmark numbers are Bun's own and were not reproduced.
- Release metadata: the GitHub REST API (tag, release, assets) and the npm registry (publish time, license, provenance attestations), read on 2026-12-20.
- Measurements: the darwin-arm64 binary from npm `@oven/bun-darwin-aarch64@1.5.0` (`bun --revision`: `1.5.0+9749a871a`), run on this repository at commit `0c34e55`. The setup and commands are in [measurements.md](measurements.md#method).

## Coverage limits

- One machine (Apple M5 Pro, 18 cores, macOS 27.0.1) and one codebase. `packages/coding-kit` is small: 103 files to lint and 111 to type check. Bun's own benchmarks use much larger codebases.
- [compile.md](compile.md) comes from docs and the release post. `bun compile` was run on one small service and CLI ([aot-trial.md](aot-trial.md#not-checked)), not on a large codebase.
- The Bun runtime APIs (`Bun.serve`, `Bun.SQL`, `bun:sqlite`, `Bun.redis`) are not covered beyond the trial's `Bun.serve`, and in-memory `bun:sqlite` and `Bun.SQL` (SQLite) under Drizzle ([dependencies.md](dependencies.md#drizzle-query-builder-jit-and-prepare)). [open-picks.md](../typescript/open-picks.md) has Hono and Effect facts for Bun.
- No public repositories were surveyed for Bun use.
- Type errors were compared on two planted errors, not on a corpus.
- `bun test` was compared on Node-targeted tests that spawn many child processes. Bun's own benchmark uses DOM tests.
- Linux was measured only for `--aot-order`, in a container on the same machine ([aot-trial.md](aot-trial.md#--aot-order-on-linux)). Windows was not measured.
