# Toolchain

Bun 1.5.0's built-in type checker, linter, formatter, test runner and package manager. For each: the upstream it follows, what it reads, how it differs, and the numbers Bun states. Docs are cited at tag `bun-v1.5.0`. "The post" is [bun.com/blog/bun-v1.5](https://bun.com/blog/bun-v1.5), fetched on 2026-12-20. Snapshot basis and method: [README.md](README.md).

## Summary

| Command | Built from (the post) | Follows | Reads | Language server | Shipped in |
| --- | --- | --- | --- | --- | --- |
| `bun check` | a port of typescript-go | TypeScript 7.1 ([check.mdx:6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L6)) | `tsconfig.json` | no; editors keep TypeScript | 1.4.3; incremental mode in 1.5.0 |
| `bun lint` | 1,048 rules from ESLint, typescript-eslint, oxlint and plugins | oxlint 1.87 ([migrate-from-oxlint.mdx:145](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L145)) | `eslint.config.*`, `.eslintrc.*`, `.oxlintrc.json`, `oxlint.config.ts`, `[lint]` in `bunfig.toml` | no; `--lsp` is an error ([migrate-from-oxlint.mdx:155](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L155)) | 1.5.0 |
| `bun fmt` | a port of Prettier; its JavaScript printer is a port of `oxc_formatter` | oxfmt 0.72 ([migrate-from-oxfmt.mdx:105](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/format/migrate-from-oxfmt.mdx#L105)) | `.prettierrc`, `.oxfmtrc.json`, `.oxfmtrc.jsonc`, `oxfmt.config.ts`, `[fmt]` in `bunfig.toml` | no ([migrate-from-oxfmt.mdx:97](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/format/migrate-from-oxfmt.mdx#L97)) | 1.4.4 |
| `bun test` | its own runner, with `"vitest"` as a built-in module | checked against Vitest 5.0.3 and Jest 30.5.2 (the post) | `[test]` in `bunfig.toml`; not `vitest.config.ts` | — | `"vitest"` behaviour in 1.5.0 |

If `package.json` has a script named `check`, `lint`, `fmt` or `compile`, `bun <name>` runs that script. `--no-script` runs the built-in command (the post; [lint/index.mdx:304](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/lint/index.mdx#L304), [format/index.mdx:311](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/format/index.mdx#L311)).

## `bun check`

- "`bun check` behaves like TypeScript 7.1, whichever version of `typescript` you have installed." ([check.mdx:92](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L92)). The `typescript` package is not needed.
- Exit codes: `1` if it finds an error, `0` if not ([check.mdx:17](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L17)). On the same planted errors, tsrs 7.1.0 exited with `2` ([measurements.md](measurements.md#type-errors)).
- It only checks. It writes no JavaScript or `.d.ts` files: "Keep `tsc` to generate `.d.ts` files." ([check.mdx:88](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L88)).
- "**Language service plugins do not load.** `bun check` ignores the `plugins` compiler option." ([check.mdx:798](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L798)).
- "There is no `bun check --watch`." ([check.mdx:790](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L790)). `bun --watch --check` reruns it.
- Output: when the output is not a terminal, errors use the format of `tsc --pretty false` ([check.mdx:171](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L171)). With one of three agent environment variables set, it prints each error as a tagged block with the source lines instead ([check.mdx:584-586](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L584-L586)).
- `--incremental` saves results in `tsconfig.bun-check.tsbuildinfo` ([check.mdx:301](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L301)). "Bun trusts the saved results, so a forged file can hide errors." ([check.mdx:311](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L311)).
- `--no-follow-imports` reports errors only in the named files, after loading the whole project ([check.mdx:247](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L247)).
- Content mappers (TypeScript 7.1) check `.vue`, `.svelte` and other files. Bun runs them only with `--runExternalCode` ([check.mdx:709](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L709), [check.mdx:731](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L731)).
- Parity, per the post: output matches `tsc` on "all 14,132 test configurations" of TypeScript's own suite. For 1.4.3, 1,102 of 1,103 deliberately broken configs from 72 repositories gave identical results.

## `bun lint`

- "`bun lint` reads your `.oxlintrc.json` and reports the same problems as oxlint 1.87." ([migrate-from-oxlint.mdx:7](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L7)). "**The rules are oxlint 1.87's**, whatever version you had installed." ([:145](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L145)).
- Unknown rules: "**An unknown rule doesn't stop the run.** oxlint rejects the config. Bun runs the other rules, then exits with code `2`. `--allow-unsupported` turns that into a warning." ([:147](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L147)). There are no `jsdoc/*` or `vue/*` rules ([:146](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L146)).
- JavaScript plugins: "`jsPlugins` work. Bun runs them in JavaScript." ([:117](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L117)). JavaScript rules get only a narrow type API. A rule that reads more "doesn't run, and `bun lint` says what it read and exits with code `2`" ([plugins.mdx:232](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/lint/plugins.mdx#L232)). "A rule that throws ends the run" with exit code `2`. With an oxlint config, Bun reports the error for that file and continues ([plugins.mdx:236](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/lint/plugins.mdx#L236)).
- Type-aware rules: `--type-aware` works without `oxlint-tsgolint`. "The types come from Bun's built-in type checker" ([:108](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L108)).
- `--doctor` shows which rules run natively, which run in JavaScript and which don't run, without linting ([:57](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L57)).
- `-c` and `--config` choose the config file, as in oxlint. Output formats include `json`, `github`, `sarif`, `junit` and `agent` (`bun lint --help --all`).
- Rule count and parity, per the post: 1,048 rules. On oxlint 1.87's rule tests, 27,694 of 27,765 cases pass, 8 fail and 63 are skipped. On ESLint 10.12, typescript-eslint 8.71 and plugin rule tests, 71,349 of 71,685 pass.

## `bun fmt`

- "`bun fmt` reads your `.oxfmtrc.json` and prints what oxfmt 0.72 prints." ([migrate-from-oxfmt.mdx:7](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/format/migrate-from-oxfmt.mdx#L7)). "**The output is oxfmt 0.72's**, whatever version you had installed." ([:105](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/format/migrate-from-oxfmt.mdx#L105)).
- It reads `.oxfmtrc.json`, `.oxfmtrc.jsonc` and `oxfmt.config.ts`, with `overrides` and `ignorePatterns` ([:79](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/format/migrate-from-oxfmt.mdx#L79)). It takes every flag of oxfmt 0.72 except `--lsp` and `--migrate` ([:83](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/format/migrate-from-oxfmt.mdx#L83)).
- Short flags: in `bun fmt`, `-c` is `--check`. In oxfmt 0.83.0, `-c` is `--config` (each tool's `--help`). A command copied from oxfmt with `-c <config>` runs without that config ([measurements.md](measurements.md#format)).
- Parity, per the post: Bun matches Prettier 3.9.9's output byte for byte on 9,648 of 9,731 formatting tests.

## `bun test`

- `"vitest"` is a built-in module. A file that imports it gets Vitest's behaviour ([writing-tests.mdx:493](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/test/writing-tests.mdx#L493)). Without the `vitest` package installed, types come from `bun-types/vitest` ([writing-tests.mdx:527-532](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/test/writing-tests.mdx#L527-L532)).
- `clearMocks` is on for tests that use `test` from `"vitest"`, "like in Vitest 5" ([configuration.mdx:349](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/test/configuration.mdx#L349)).
- The post: "`bun test` doesn't read your `vitest.config.ts`, so you'll need to move those options to `bunfig.toml`". "We don't support browser mode, `bench`, in-source tests, Chai chains like `expect(x).to.equal(y)` or subpaths like `vitest/config` yet."
- Breaking in 1.5.0, per the post: `.resolves`, `.rejects` and async `toThrow()` return a promise that must be awaited. Top-level `vi.mock()` and `jest.mock()` are hoisted above imports.
- Parity, per the post: 512 of 514 tests with Vitest-written snapshots pass, and 799 of 800 generated module-mock graphs behave as in Vitest.

## `bun install`

| Topic | Bun 1.5.0 | Source |
| --- | --- | --- |
| Lifecycle scripts | Not run by default, except for packages on a built-in allow list. `trustedDependencies` in `package.json` replaces that list; `[]` allows none. `--ignore-scripts` turns all off. `bun pm untrusted` lists what was blocked. | [lifecycle.mdx:13](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/lifecycle.mdx#L13), [:47](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/lifecycle.mdx#L47), [:58-64](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/lifecycle.mdx#L58-L64), [:74](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/lifecycle.mdx#L74), [pm.mdx:468-473](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/cli/pm.mdx#L468-L473) |
| Release age | `minimumReleaseAge` defaults to off. It filters out versions newer than the threshold, in seconds or with a unit (`3d`). Exclusions take a package or exact versions. "A version that has no `time` in the registry passes the gate." | [bunfig.mdx:1272](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/bunfig.mdx#L1272), [install.mdx:302](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/cli/install.mdx#L302), [:312](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/cli/install.mdx#L312), [:336](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/cli/install.mdx#L336), [bunfig.mdx:1284](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/bunfig.mdx#L1284) |
| Layout | `isolated` for new workspaces. `hoisted` for new single-package projects and projects made before 1.3.2. | [bunfig.mdx:1169](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/bunfig.mdx#L1169) |
| Lockfile | Text `bun.lock` by default since Bun 1.2. | [lockfile.mdx:53](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/lockfile.mdx#L53) |
| Install-time scanning | A security scanner package set in `bunfig.toml` can cancel an install on fatal advisories. | [security-scanner-api.mdx:12-23](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/security-scanner-api.mdx#L12-L23) |
| Publish provenance | "`bun publish` cannot generate provenance statements yet." `--provenance` is an error. | [publish.mdx:49-50](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/cli/publish.mdx#L49-L50) |
| Trust downgrade, exotic subdependencies, strict builds, strict release age | No matching option in the docs. All 1406 `.mdx` files under `docs/` were searched for `trustPolicy`, `trust policy`, `downgrade`, `exotic`, `strictDepBuilds`, `ReleaseAgeStrict` and `provenance`. The only hits were `bun audit` and `bun update` downgrades, the publish note above and a deployment guide. | `docs/` at `bun-v1.5.0` |

pnpm's settings for the same jobs, with sources: [typescript/tools.md](../typescript/tools.md#pnpm-install-policy-pnpmio-docs-at-27a5c5c).

Distribution of Bun itself: npm `bun@1.5.0` (MIT) has 12 optional platform packages. The npm attestations endpoint returns 404 for it, so it has no npm provenance; for `oxlint@1.98.0` the endpoint returns 200. The GitHub release has 38 assets, including `SHASUMS256.txt` and `SHASUMS256.txt.asc`.

## Bun's benchmark claims

From the post. Not reproduced. This repository's numbers are in [measurements.md](measurements.md#timings).

| Claim | Workload |
| --- | --- |
| `bun check` 3.7x faster than `tsc` 7.1 (0.86 s against 3.22 s) | Effect, 905 files |
| `bun lint` 1.6x to 5.1x faster than oxlint 1.94 | VS Code `src` and Effect, same config |
| `bun lint` 0.64 s against ESLint 36.9 s | Effect source, typescript-eslint `recommendedTypeChecked` |
| `bun fmt --check` 2.8x to 4.2x faster than oxfmt 0.81.0 | vite, redocly-cli, RSSHub |
| `bun test --parallel=16` 11.3 s against Vitest 3.2.7 `vmThreads` 45.3 s | 320 generated files with jsdom and React |
