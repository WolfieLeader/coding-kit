# Measurements

Bun 1.5.0's built-in tools against the tools coding-kit pins, run on `packages/coding-kit` at commit `0c34e55` on 2026-12-20. Snapshot basis: [README.md](README.md).

## Method

- Machine: Apple M5 Pro, 18 cores, macOS 27.0.1.
- Bun: the darwin-arm64 binary from npm `@oven/bun-darwin-aarch64@1.5.0` (`bun --revision`: `1.5.0+9749a871a`). Every Bun command passed `--no-script`, because the package has `check`, `lint` and `fmt` scripts, which `bun <name>` would run instead ([toolchain.md](toolchain.md#summary)).
- Compared tools, from the package's `node_modules`: oxlint 1.98.0, oxfmt 0.83.0, tsrs 7.1.0 (`Version 7.1.2 (tsrs 7.1.0, microsoft/TypeScript@715a8bf8d11b)`) and Vitest 5.1.2.
- Timings: `hyperfine -N`, with 2 warm-up runs and 10 measured runs (tests: 1 and 5). Memory is the peak resident memory hyperfine reports for the command.
- Tests: 9 of the package's 10 test files. `test/consumer-e2e.test.ts` packs the package into a temporary consumer. On this machine it failed the same 6 tests under both runners, with "Failed to find type-aware linter executable", so it was left out. It passes in this repository's CI.
- No source, test or config file was changed. Temporary files were removed after each run.

## Timings

| Job | Command | Mean ± σ | Peak memory | Against the pinned tool |
| --- | --- | ---: | ---: | --- |
| Lint | `oxlint --type-aware -c oxlint.config.ts src` | 268.0 ± 1.8 ms | 214.9 MiB | — |
| Lint | `bun lint --type-aware --allow-unsupported -c oxlint.config.ts src` | 152.6 ± 0.5 ms | 187.2 MiB | 1.8x faster |
| Format | `oxfmt --check src test` | 56.4 ± 0.9 ms | 110.9 MiB | — |
| Format | `bun fmt --check src test` | 27.6 ± 1.8 ms | 20.3 MiB | 2.0x faster |
| Type check | `tsrs --noEmit -p tsconfig.json` | 64.5 ± 1.0 ms | 88.0 MiB | — |
| Type check | `bun check -p tsconfig.json` | 36.0 ± 0.8 ms | 119.3 MiB | 1.8x faster |
| Test | `vitest run <9 files>` | 955.6 ± 3.6 ms | 188.9 MiB | — |
| Test | `bun test <9 files>` | 1905.4 ± 5.5 ms | 202.4 MiB | 2.0x slower |

`bun lint` needs `--allow-unsupported` to exit with code 0 on this config: one rule does not run (next section). Without the flag, it lints everything else and exits with code 2.

## Rule support

`bun lint --doctor -c oxlint.config.ts` in the package:

```text
Using oxlint.config.ts (oxlint config)

  103 files to lint

  215 rules run natively
   44 rules run in JavaScript
        src/plugin/index.ts   44
    1 rule does not run
        1 is not supported: typescript/no-unsafe-class-instance-assignment

You can remove: eslint-plugin-regexp
Still needed:   oxlint (the "lint" script runs it)
Not checked:    other tools' configs, CI files, Git hooks
```

`typescript/no-unsafe-class-instance-assignment` was added in oxlint 1.95.0 ([typescript/rules.md](../typescript/rules.md)). `bun lint` implements oxlint 1.87's rules ([toolchain.md](toolchain.md#bun-lint)).

## Custom rules

`test/plugin/cli-integration.test.ts` runs the real oxlint binary, with `--format json`, on fixtures for all 78 coding-kit rules. A temporary copy pointed that binary at a wrapper running `bun lint --no-script --allow-unsupported "$@"`. Bun prints `-f json` "exactly" as oxlint does ([migrate-from-oxlint.mdx:53](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/lint/migrate-from-oxlint.mdx#L53)). The copy passed all 3 tests, as the original does with oxlint 1.98.0:

- each of the 78 rules fired with its exact `coding-kit/<rule>` ID and a message longer than 20 characters;
- the clean fixture produced no diagnostics;
- an inline disable-line directive did not silence `coding-kit/disable-needs-reason`.

## Format

- In the package, `--check src test` found its config without a flag. Both tools reported all 117 files formatted.
- On the 81 tracked `.ts` and `.tsx` files in `scripts/` and `templates/`, with `--config packages/coding-kit/oxfmt.config.ts`, both tools flagged the same 55 files. After `--write` on two copies of those files, `diff -r` found no difference in any of the 81.
- With `-c` in place of `--config`, `bun fmt` flagged 73 of the 81 files and wrapped lines at 80 columns, because `-c` means `--check` in `bun fmt` ([toolchain.md](toolchain.md#bun-fmt)).

## Type errors

A planted `src/` file with two errors:

```ts
export const port: number = "8080";
export async function load(): Promise<string> {
  return 42;
}
```

- tsrs reported `TS2322` at 1:14 and `TS2322` at 3:3, and exited with code 2.
- `bun check` reported the same two codes at the same lines and columns, and exited with code 1. The shell had an agent environment variable set, so it printed tagged blocks ([check.mdx:584-586](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L584-L586)).
- Effect diagnostics were not compared. coding-kit's `tsconfig/effect.json` sets the `plugins` compiler option, which `bun check` ignores ([toolchain.md](toolchain.md#bun-check)).

## Tests

- `vitest run` on the 9 files: 1046 passed.
- `bun test` on the same 9 files, unchanged, importing from `"vitest"`: 1046 passed, 0 failed.
- `bun test` does not read `vitest.config.ts` ([toolchain.md](toolchain.md#bun-test)). The package's config sets `environment: "node"` and `sequence.shuffle: true`.

## Reproduce

Check out `0c34e55` first: the package has moved since. From its `packages/coding-kit`, with `BUN` set to a Bun 1.5.0 binary:

```sh
$BUN lint --no-script --doctor -c oxlint.config.ts
hyperfine -N --warmup 2 --runs 10 \
  -n oxlint "./node_modules/.bin/oxlint --type-aware -c oxlint.config.ts src" \
  -n "bun lint" "$BUN lint --no-script --type-aware --allow-unsupported -c oxlint.config.ts src"
hyperfine -N --warmup 2 --runs 10 \
  -n oxfmt "./node_modules/.bin/oxfmt --check src test" \
  -n "bun fmt" "$BUN fmt --no-script --check src test"
hyperfine -N --warmup 2 --runs 10 \
  -n tsrs "./node_modules/.bin/tsrs --noEmit -p tsconfig.json" \
  -n "bun check" "$BUN check --no-script -p tsconfig.json"
```
