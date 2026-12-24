# Tools

The type checkers, linters, formatters, dead-code and dependency-graph tools, and dependency and code scanners that TypeScript projects run, as of 2026-12-13. For each: version and date, license, distribution and provenance, rules, configuration, output formats, inline suppression and whether it can be refused, offline behaviour, TypeScript 7 status and release cadence. Snapshot basis and method: [README.md](README.md).

## Method

- **Version, date, license, provenance, release count**: npm registry metadata (`https://registry.npmjs.org/<package>`), read on 2026-12-13. **Provenance** is "yes" when the registry's attestations endpoint for the latest version returns an SLSA provenance statement (`https://slsa.dev/provenance/v1`). **2026 releases** counts stable versions published from 2026-01-01 to 2026-12-13. Tools not on npm come from their GitHub release or PyPI.
- **Source facts**: read from the tagged source. Each link is pinned to a tag or commit. Documentation sites are cited through their source repository at a commit: the oxc website at [`36a3aca`](https://github.com/oxc-project/website/tree/36a3aca1283d6fdcbb253f7c59f0949609cb9537) and pnpm.io at [`27a5c5c`](https://github.com/pnpm/pnpm.io/tree/27a5c5cf4697005459240ea80c4908f09d706c60).
- **Survey**: counts out of the 355 repositories in [repos.md](repos.md). "Runs" uses the repos.md rule (configuration file, or a dependency that a script, workflow or hook runs). "Declares" means the package is in `dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies` of a `package.json` that the survey read.
- No binary was run. Behaviour is read from source and documentation.

## Summary

| Tool | Latest (date) | License | Written in; distribution | npm provenance | 2026 releases | Rules or checks | Survey |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| TypeScript `tsc` | 7.0.2 (2026-07-08) | Apache-2.0 | Go; npm `typescript` plus 20 optional `@typescript/typescript-<platform>` packages | no | 3 | 135 compiler options ([tsconfig.md](tsconfig.md)) | TypeScript 7 declared by 69; `@typescript/native-preview` declared by 17 |
| oxlint | 1.97.0 (2026-12-07) | MIT | Rust; npm plus 19 binding packages; GitHub release assets | yes | 61 | 889 rules, 62 type-aware ([rules.md](rules.md)) | runs: 120 (9 through Vite+) |
| oxlint-tsgolint | 7.0.2009 (2026-11-26) | MIT | Go on TypeScript 7.0; npm plus 6 platform packages | yes | 42 | runs oxlint's 62 type-aware rules | declares: 50; oxlint type-aware on: 52 |
| tsrs | 7.1.0 (2026-12-18) | Apache-2.0 | Rust port of TypeScript 7.1; npm | yes | — | second backend for oxlint's type-aware rules | declares: 23 |
| oxfmt | 0.82.0 (2026-12-07) | MIT | Rust; npm plus 19 binding packages | yes | 60 | formatter | runs: 97 |
| Biome | 2.6.11 (2026-12-12) | MIT OR Apache-2.0 | Rust; npm `@biomejs/biome` plus 10 platform packages | yes | 50 | 895 lint rules in the schema, 402 of them nursery | runs: 40 as linter, 40 as formatter |
| ESLint | 10.17.0 (2026-12-11) | MIT | JavaScript; npm | no | 28 | 269 core rules | runs: 195 |
| typescript-eslint | 8.75.0 (2026-12-07) | MIT | TypeScript; npm | yes | 42 | 136 rules, 64 type-checked ([rules.md](rules.md)) | typed setup: 80 |
| Prettier | 3.10.2 (2026-12-03) | MIT | JavaScript; npm, no runtime dependencies | no | 20 | formatter | runs: 166 |
| knip | 6.56.0 (2026-12-13) | ISC | TypeScript; npm | no | 103 | 18 issue types | runs: 61; in CI: 29 |
| dependency-cruiser | 18.9.1 (2026-12-08) | MIT | JavaScript; npm | yes | 23 | rules are user-written; 7 rule files ship in `configs/rules` | runs: 5; declares: 7 |
| @rslint/core | 0.11.0 (2026-12-04) | MIT | Go on a TypeScript 7 fork; npm plus 8 native packages | yes | 38 | 852 rule folders (README: "600+") | declares: 0 |
| tsl | 1.1.0 (2026-12-06) | MIT | TypeScript on the TypeScript 6 API; npm | yes | 3 | 34 rules | declares: 1 |
| @effect/language-service | 0.87.5 (2026-10-16) | MIT | TypeScript language-service plugin; npm | yes | 48 | 77 diagnostics in the README table | declares: 6; `@effect/tsgo` declared by 7 |
| osv-scanner | v2.7.1 (2026-11-09) | Apache-2.0 | Go; GitHub release (8 assets, with `osv-scanner_SHA256SUMS` and an in-toto `.jsonl` file) | — | — | OSV advisories against lockfiles | in CI: 5 |
| `pnpm audit` | pnpm 12.29.0 (2026-12-10) | MIT | npm `pnpm` plus 16 optional packages | yes | 140 | registry advisories | any package-manager audit in CI: 21 |
| Opengrep | v2.1.0 (2026-11-25) | LGPL-2.1 | OCaml; GitHub release (15 assets, `.sig` and `.cert` per binary) | — | — | user or registry rules | Semgrep or Opengrep in CI: 23 |
| Semgrep CE | 1.189.0 (2026-12-09) | LGPL-2.1-or-later (PyPI) | OCaml and Python; PyPI `semgrep`; no GitHub release assets | — | — | user or registry rules | (counted with Opengrep) |

Sources for the counts: oxlint [rules.md](rules.md); Biome [`configuration_schema.json`](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/packages/@biomejs/biome/configuration_schema.json) (493 rules outside nursery: a11y 39, complexity 58, correctness 113, performance 17, security 8, style 118, suspicious 140); ESLint [`lib/rules/index.js`](https://github.com/eslint/eslint/blob/v10.17.0/lib/rules/index.js); knip [`constants.ts:286-305`](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/constants.ts#L286-L305); dependency-cruiser [`configs/rules`](https://github.com/sverweij/dependency-cruiser/tree/v18.9.1/configs/rules); rslint folders `internal/rules/<rule>/` and `internal/plugins/<plugin>/rules/<rule>/` holding both `<rule>.go` and `<rule>.md` at [`v0.11.0`](https://github.com/web-infra-dev/rslint/tree/v0.11.0/internal), README claim at [`README.md:32`](https://github.com/web-infra-dev/rslint/blob/v0.11.0/README.md#L32); tsl folders in [`src/rules`](https://github.com/ArnaudBarre/tsl/tree/v1.1.0/src/rules) minus `_utils`; Effect [`README.md:59-138`](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L59-L138). Release dates for osv-scanner, Opengrep and Semgrep are GitHub release `published_at`; Semgrep's PyPI upload is 2026-12-09.

## Suppression and its controls

| Tool | Inline syntax | Reason text | Refuse inline suppressions | Report unused suppressions | Baseline file |
| --- | --- | --- | --- | --- | --- |
| tsc | `// @ts-expect-error`, `// @ts-ignore` ([scanner.go:1003-1005](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/scanner/scanner.go#L1003-L1005)); `// @ts-nocheck` ([parser.go:6655](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/parser/parser.go#L6655)) | free text after the directive | no compiler option names these directives (0 matches for `ts-ignore`, `expect-error` or `directive` in `declscompiler.go`); lint rules below ban them | unused `@ts-expect-error` is error 2578, "Unused '@ts-expect-error' directive." ([diagnostics_generated.go:1463](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/diagnostics/diagnostics_generated.go#L1463)) | none |
| oxlint | `oxlint-disable`, `oxlint-enable`, `-line`, `-next-line`; the same with `eslint-` ([disable_directives.rs:22-45](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/disable_directives.rs#L22-L45)) | optional, after `--` or a lone `-` ([disable_directives.rs:952-955](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/disable_directives.rs#L952-L955)) | no `noInlineConfig` option; `respectEslintDisableDirectives: false` drops only the `eslint-` form ([oxlintrc.rs:60-66](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/config/oxlintrc.rs#L60-L66)) | `reportUnusedDisableDirectives`, root config only ([oxlintrc.rs:59](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/config/oxlintrc.rs#L59)); off by default ([docs](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/ignore-comments.md#L72)) | `oxlint-suppressions.json` ([lint.rs:419](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxlint/src/lint.rs#L419)) via hidden `--suppress-all` and `--prune-suppressions` ([command/lint.rs:76-85](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxlint/src/command/lint.rs#L76-L85)) |
| Biome | `// biome-ignore <category>: <reason>`, `biome-ignore-all`, `biome-ignore-start` / `biome-ignore-end` ([lib.rs:11](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_suppression/src/lib.rs#L11), [analyze lib.rs:721-723](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_analyze/src/lib.rs#L721-L723)) | required: "A reason is mandatory: try to explain why the suppression is needed." ([lib.rs:267](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_suppression/src/lib.rs#L267)); the placeholder `<explanation>` is reported ([analyze lib.rs:642-647](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_analyze/src/lib.rs#L642-L647)) | no schema key containing `suppress` | `suppressions/unused` ([analyze lib.rs:275](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_analyze/src/lib.rs#L275)) | none; `biome lint --suppress [--reason]` writes comments ([commands/mod.rs:262-268](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_cli/src/commands/mod.rs#L262-L268)) |
| ESLint | `eslint-disable`, `eslint-enable`, `-line`, `-next-line`, `/* eslint rule: ... */` | optional, kept as the directive's `justification` ([linter.js:86](https://github.com/eslint/eslint/blob/v10.17.0/lib/linter/linter.js#L86)); `require-description` in `@eslint-community/eslint-plugin-eslint-comments` [v4.8.1](https://github.com/eslint-community/eslint-plugin-eslint-comments/tree/v4.8.1/lib/rules) | `linterOptions.noInlineConfig` ([flat-config-schema.js:732](https://github.com/eslint/eslint/blob/v10.17.0/lib/config/flat-config-schema.js#L732)), `--no-inline-config` ([options.js:238](https://github.com/eslint/eslint/blob/v10.17.0/lib/options.js#L238)) | `reportUnusedDisableDirectives`, default `1` (warn) ([default-config.js:62](https://github.com/eslint/eslint/blob/v10.17.0/lib/config/default-config.js#L62)); `reportUnusedInlineConfigs` ([flat-config-schema.js:734](https://github.com/eslint/eslint/blob/v10.17.0/lib/config/flat-config-schema.js#L734)) | `eslint-suppressions.json` ([suppressions-service.js:34](https://github.com/eslint/eslint/blob/v10.17.0/lib/services/suppressions-service.js#L34)) via `--suppress-all`, `--suppress-rule`, `--prune-suppressions`, `--pass-on-unpruned-suppressions` ([options.js:300-325](https://github.com/eslint/eslint/blob/v10.17.0/lib/options.js#L300-L325)) |
| rslint | `rslint-disable`, `-line`, `-next-line`, and the `eslint-` forms ([directive_comment.go:26-29](https://github.com/web-infra-dev/rslint/blob/v0.11.0/internal/rule/directive_comment.go#L26-L29)) | — | no such flag in [`lint_options.go`](https://github.com/web-infra-dev/rslint/blob/v0.11.0/cmd/rslint/lint_options.go) | no such flag in `lint_options.go` | `rslint-suppressions.json` ([file.go:18](https://github.com/web-infra-dev/rslint/blob/v0.11.0/internal/suppressions/file.go#L18)) via `--suppress-all`, `--prune-suppressions` ([lint_options.go:181-182](https://github.com/web-infra-dev/rslint/blob/v0.11.0/cmd/rslint/lint_options.go#L181-L182)) |
| tsl | `// tsl-ignore [rules][: reason]` for the next line; a one-line `/* tsl-ignore */` block comment for the whole file ([README.md:204-216](https://github.com/ArnaudBarre/tsl/blob/v1.1.0/README.md#L204-L216)) | optional, after `:` | — | — | none |
| Effect LS | `// @effect-diagnostics <rule>:<severity>`, `*` wildcard, `@effect-diagnostics-next-line` ([README.md:364-383](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L364-L383)) | — | — | `missingDiagnosticNextLine`, default `"warning"` ([README.md:206](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L206)) | none |
| knip | JSDoc tags `@public`, `@internal`, `@beta`, `@alias` on exports ([constants.ts:22-25](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/constants.ts#L22-L25)); `--tags` filters them | — | `--treat-tag-hints-as-errors` exits 1 on tag hints ([cli-arguments.ts:60](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/cli-arguments.ts#L60)) | `--check-suppressions` fails when the file needs updating ([cli-arguments.ts:47](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/cli-arguments.ts#L47)) | `.knip-suppressions.json`, `.strict` and `.production` variants ([create-options.ts:128](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/create-options.ts#L128), [244](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/create-options.ts#L244)), via `--suppress-all`, `--prune-suppressions` |
| dependency-cruiser | none found in the CLI documentation | — | — | — | `.dependency-cruiser-known-violations.json` ([defaults.mjs:11-12](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/src/cli/defaults.mjs#L11-L12)) via `--baseline` or `depcruise-baseline`, read with `--ignore-known` ([cli.md:832-913](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/doc/cli.md#L832-L913)) |
| Prettier | `// prettier-ignore` skips the next AST node ([ignore.md:52](https://github.com/prettier/prettier/blob/3.10.2/docs/ignore.md#L52)) | — | — | — | — |
| oxfmt | `oxfmt-ignore` in each language's comment syntax; `prettier-ignore` also accepted ([ignore-comments.md:8-54](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/formatter/ignore-comments.md#L8-L54)) | — | — | — | — |
| Opengrep | `nosem`, `nosemgrep`, `noopengrep`, optionally `: rule-id,...`; `--opengrep-ignore-pattern` adds a fourth word ([Nosemgrep.ml:40-57](https://github.com/opengrep/opengrep/blob/v2.1.0/src/reporting/Nosemgrep.ml#L40-L57)) | — | `--disable-nosem` ([Scan_CLI.ml:547-551](https://github.com/opengrep/opengrep/blob/v2.1.0/src/osemgrep/cli_scan/Scan_CLI.ml#L547-L551)) | — | — |
| Semgrep CE | `nosem`, `nosemgrep` | — | `--disable-nosem` ([Scan_CLI.ml:551-553](https://github.com/semgrep/semgrep/blob/v1.189.0/src/osemgrep/cli_scan/Scan_CLI.ml#L551-L553)) | — | — |
| osv-scanner | `[[IgnoredVulns]]` in `osv-scanner.toml`, with optional `reason` and `effectiveUntil` ([configuration.md:27-41](https://github.com/google/osv-scanner/blob/v2.7.1/docs/configuration.md#L27-L41)) | optional | — | — | — |
| `pnpm audit` | `audit.ignore` list of GHSA IDs in `pnpm-workspace.yaml`, written by `--ignore` and `--ignore-unfixable` ([audit.md:123-133](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/cli/audit.md#L123-L133)) | — | — | — | — |

Lint rules that ban the TypeScript directives: typescript-eslint and oxlint `ban-ts-comment`, Biome `suspicious/noTsIgnore` (`@ts-ignore` only), rslint `typescript/ban-ts-comment`. Survey use of these controls is in [repos.md](repos.md#suppression-controls).

## Configuration

| Tool | Configuration files | Nested configurations | Warnings fail the run |
| --- | --- | --- | --- |
| tsc | `tsconfig.json`, `extends` | project references (`--build`) | no warning level |
| oxlint | `.oxlintrc.json`, `.oxlintrc.jsonc`, `oxlint.config.ts`, `oxlint.config.mts` | nearest file wins; not merged; `extends` takes file paths; `--disable-nested-config` or `-c` turns lookup off ([nested-config.md:8-49](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/nested-config.md#L8-L49)) | `--deny-warnings`, `--max-warnings`, `options.denyWarnings`, `options.maxWarnings` ([oxlintrc.rs:47-52](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/config/oxlintrc.rs#L47-L52)) |
| oxfmt | `.oxfmtrc.json`, `.oxfmtrc.jsonc`, `oxfmt.config.ts`, `oxfmt.config.mts`; one per folder | nearest file wins; `--disable-nested-config` or `-c` turns lookup off ([config.md:22-45](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/formatter/config.md#L22-L45)) | `--check` |
| Biome | `biome.json`, `biome.jsonc` ([lib.rs:145](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_configuration/src/lib.rs#L145)) | `"root": false` marks a nested file; `"extends": "//"` extends the root at any depth ([lib.rs:161-172](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_configuration/src/lib.rs#L161-L172)) | `--error-on-warnings` ([cli_options.rs:52](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_cli/src/cli_options.rs#L52)) |
| ESLint | `eslint.config.{js,mjs,cjs,ts,mts,cts}` ([config-loader.js:43-50](https://github.com/eslint/eslint/blob/v10.17.0/lib/config/config-loader.js#L43-L50)) | config files are looked up "from the file being linted" ([config-loader.js:282-286](https://github.com/eslint/eslint/blob/v10.17.0/lib/config/config-loader.js#L282-L286)) | `--max-warnings` ([options.js:207](https://github.com/eslint/eslint/blob/v10.17.0/lib/options.js#L207)) |
| Prettier | `.prettierrc` (JSON or YAML), `.prettierrc.{json,yml,yaml,json5,toml}`, `.prettierrc.*` and `prettier.config.*` in JS and TS ([configuration.md:9-14](https://github.com/prettier/prettier/blob/3.10.2/docs/configuration.md#L9-L14)) | resolved from each formatted file upward ([configuration.md:22](https://github.com/prettier/prettier/blob/3.10.2/docs/configuration.md#L22)) | `--check` |
| knip | `knip.json`, `knip.jsonc`, `.knip.json`, `.knip.jsonc`, `knip.ts`, `knip.js`, `knip.config.ts`, `knip.config.js` ([constants.ts:5-14](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/constants.ts#L5-L14)) | per-workspace sections in one file | `--max-issues` (default 0), `--treat-config-hints-as-errors` ([cli-arguments.ts:57-63](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/cli-arguments.ts#L57-L63)) |
| dependency-cruiser | `.dependency-cruiser.{json,js,cjs,mjs,ts,cts,mts}` ([defaults.mjs:2-10](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/src/cli/defaults.mjs#L2-L10)) | `extends` | rule `severity` `error`, `warn`, `info`, `ignore` ([shared-types.d.mts:33](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/types/shared-types.d.mts#L33)) |
| rslint | `rslint.config.{js,mjs,ts,mts}`; `rslint.json` and `rslint.jsonc` are no longer loaded ([configuration-file.md:13-16, 125](https://github.com/web-infra-dev/rslint/blob/v0.11.0/website/docs/en/config/configuration-file.md#L13-L16)) | nearest `rslint.config.*` per folder ([configuration-file.md:32-35](https://github.com/web-infra-dev/rslint/blob/v0.11.0/website/docs/en/config/configuration-file.md#L32-L35)) | `--max-warnings` ([lint_options.go:174](https://github.com/web-infra-dev/rslint/blob/v0.11.0/cmd/rslint/lint_options.go#L174)) |
| tsl | `tsl.config.ts` at the project root; without one, all core rules run (CLI only) ([README.md:53](https://github.com/ArnaudBarre/tsl/blob/v1.1.0/README.md#L53)) | `overrides` by file path | — |
| Effect LS | `plugins` entry in `tsconfig.json`, `diagnosticSeverity` map | — | `ignoreEffectWarningsInTscExitCode` default `false` ([README.md:208](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L208)) |
| osv-scanner | `osv-scanner.toml` in the scanned file's folder; it does not apply to child folders; `--config` overrides all ([configuration.md:9-23](https://github.com/google/osv-scanner/blob/v2.7.1/docs/configuration.md#L9-L23)) | one file per folder | exit code on findings |
| `pnpm audit` | `audit` block in `pnpm-workspace.yaml` | — | `--audit-level` ([audit.md:71-76](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/cli/audit.md#L71-L76)) |

## Output formats

| Tool | Formats | Source |
| --- | --- | --- |
| tsc | plain or `--pretty` text; no JSON or SARIF option among the 135 options | [declscompiler.go:73](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/tsoptions/declscompiler.go#L73) |
| oxlint | default, json, unix, agent, checkstyle, github, gitlab, stylish, junit, sarif | [output_formatter/mod.rs:52-61](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxlint/src/output_formatter/mod.rs#L52-L61) |
| Biome | default, json, json-pretty, summary, github, junit, gitlab, checkstyle, rdjson, sarif, concise | [cli_options.rs:182-192](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_cli/src/cli_options.rs#L182-L192) |
| ESLint | built in: html, json, json-with-metadata, stylish; SARIF through `@microsoft/eslint-formatter-sarif` (3.1.0, 2024-04-12, npm) | [`lib/cli-engine/formatters`](https://github.com/eslint/eslint/tree/v10.17.0/lib/cli-engine/formatters) |
| knip | symbols (default), compact, codeowners, cycles, disclosure, codeclimate, json, markdown, sarif, github-actions | [reporters/index.ts:12-23](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/reporters/index.ts#L12-L23) |
| dependency-cruiser | 23 output types, among them err (default), err-long, json, html, markdown, mermaid, dot, d2, csv, teamcity, azure-devops, metrics, baseline | [shared-types.d.mts:5-28](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/types/shared-types.d.mts#L5-L28), [defaults.mjs:18](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/src/cli/defaults.mjs#L18) |
| rslint | default, jsonline, github, gitlab | [lint_options.go:111](https://github.com/web-infra-dev/rslint/blob/v0.11.0/cmd/rslint/lint_options.go#L111) |
| osv-scanner | table, html, vertical, json, markdown, sarif, gh-annotations, cyclonedx-1-4 to 1-7, spdx-2-3 | [reporter/format.go:10](https://github.com/google/osv-scanner/blob/v2.7.1/internal/reporter/format.go#L10) |
| `pnpm audit` | text, `--json` | [audit.md:96-100](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/cli/audit.md#L96-L100) |
| Opengrep | text, json, emacs, vim, sarif, gitlab-sast, gitlab-secrets, junit-xml, files-with-matches, incremental output | [Scan_CLI.ml:565-628](https://github.com/opengrep/opengrep/blob/v2.1.0/src/osemgrep/cli_scan/Scan_CLI.ml#L565-L628) |

## Offline behaviour

- **No network option**: the CLI option sources read for oxlint ([`command/lint.rs`](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxlint/src/command/lint.rs)), oxfmt ([`cli/command.rs`](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxfmt/src/cli/command.rs)), Biome ([`cli_options.rs`](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_cli/src/cli_options.rs)), ESLint ([`lib/options.js`](https://github.com/eslint/eslint/blob/v10.17.0/lib/options.js)), Prettier ([`cli-options.evaluate.js`](https://github.com/prettier/prettier/blob/3.10.2/src/cli/cli-options.evaluate.js)), knip ([`cli-arguments.ts`](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/cli-arguments.ts)), rslint ([`lint_options.go`](https://github.com/web-infra-dev/rslint/blob/v0.11.0/cmd/rslint/lint_options.go)) and tsc (`declscompiler.go`) contain no network, offline, registry, download or telemetry option.
- **osv-scanner**: `--offline` "disabling any features requiring network access" ([flags.go:126-127](https://github.com/google/osv-scanner/blob/v2.7.1/cmd/osv-scanner/internal/helper/flags.go#L126-L127)). With it, "OSV-Scanner will not download or update the local database, nor will it send any project or dependency information anywhere" ([offline-mode.md:49](https://github.com/google/osv-scanner/blob/v2.7.1/docs/offline-mode.md#L49)). `--download-offline-databases` fetches the database; `--offline-vulnerabilities` uses only the local database for advisories ([offline-mode.md:55-59](https://github.com/google/osv-scanner/blob/v2.7.1/docs/offline-mode.md#L55-L59)).
- **`pnpm audit`**: queries "the registry's `/-/npm/v1/security/advisories/bulk` endpoint" ([audit.md:22](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/cli/audit.md#L22)). `--ignore-registry-errors` exits 0 on a non-200 response ([audit.md:118-121](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/cli/audit.md#L118-L121)). `pnpm audit signatures` checks registry signatures against `/-/npm/v1/keys` ([audit.md:31-43](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/cli/audit.md#L31-L43)).
- **Semgrep CE**: `--metrics` defaults to `auto`: "metrics are sent whenever the --config value pulls from the Semgrep server or if the user is logged in" ([Scan_CLI.ml:140-153](https://github.com/semgrep/semgrep/blob/v1.189.0/src/osemgrep/cli_scan/Scan_CLI.ml#L140-L153)).
- **Opengrep**: has no `--metrics` option; "Opengrep never contacts a server to compare versions" ([Scan_CLI.ml:120-133](https://github.com/opengrep/opengrep/blob/v2.1.0/src/osemgrep/cli_scan/Scan_CLI.ml#L120-L133)).

## TypeScript 7 status

TypeScript 7.0 (2026-07-08) "does not ship with an API. We expect TypeScript 7.1 to ship with a new (and different) API" ([announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), 2026-07-08). The compatibility package `@typescript/typescript6` (6.0.2, 2026-07-06, Apache-2.0) provides `tsc6` and re-exports the 6.0 API. The announcement adds that "workflows that use Vue, MDX, Astro, Svelte, and others will likely not yet be able to leverage TypeScript 7".

| Tool | Status with TypeScript 7 | Source |
| --- | --- | --- |
| tsc | 7.0 is the Go compiler; `--checkers` (default 4), `--builders`, `--singleThreaded` are new. The announcement: "varying the number of `--checkers` may surface order-dependent results". | [declscompiler.go:233-251](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/tsoptions/declscompiler.go#L233-L251) |
| oxlint + oxlint-tsgolint | tsgolint "targets **TypeScript 7**"; its version encodes the TypeScript version (`7.0.2` + patch `009`). | [tsgolint README:16, 139-146](https://github.com/oxc-project/tsgolint/blob/v7.0.2009/README.md#L139-L146) |
| oxlint + tsrs | "`tsgolint` uses the Go implementation of TypeScript 7.0. `tsrs` is a Rust port based on TypeScript 7.1. You do not need to install TypeScript separately to use either backend." Oxlint uses `tsrs` automatically when it is installed. | [type-aware.md:24-25, 242](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/type-aware.md#L242) |
| Biome | no TypeScript dependency; 27 lint rules use Biome's own type inference (`RuleDomain::Types`): 23 nursery, 2 suspicious, 1 complexity, 1 style | [`crates/biome_js_analyze/src/lint`](https://github.com/biomejs/biome/tree/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_js_analyze/src/lint) |
| typescript-eslint | peer `typescript >=4.8.4 <6.1.0`; optional peer `@typescript/native` aliased to `typescript@>=7.1.0-dev.20261009.1 \|\| >=7.1.0-beta <7.1.0-dev`. Issue [#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940) "Use TS 7 (tsgo / typescript-go) for type information" is open (last update 2026-09-29). | [typescript-eslint/package.json:61](https://github.com/typescript-eslint/typescript-eslint/blob/v8.75.0/packages/typescript-eslint/package.json#L61), [typescript-estree/package.json:76-84](https://github.com/typescript-eslint/typescript-eslint/blob/v8.75.0/packages/typescript-estree/package.json#L76-L84) |
| ESLint | no TypeScript dependency in `eslint` 10.17.0 | npm metadata |
| Prettier | bundles its own parsers: the repository lists `typescript` 6.0.3, `@typescript-eslint/typescript-estree` 8.72.2 and `oxc-parser` 0.158.0 as dependencies; the npm package declares none | [package.json:58, 107, 125](https://github.com/prettier/prettier/blob/3.10.2/package.json#L125) |
| oxfmt | no TypeScript dependency; depends on `tinypool` only | npm metadata |
| knip | no `typescript` dependency or peer; parses with `oxc-parser` `^0.162.0` | [package.json](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/package.json) |
| dependency-cruiser | `supportedTranspilers.typescript` is `>=2.0.0 <7.0.0\|\|>=7.1.0 <8.0.0`: 7.0 is excluded. For >=7.1 it calls the native API through `typescript/sync` and `typescript/ast`, which "talks to a separate process running the compiler". | [package.json:338](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/package.json#L338), [typescript-facade.mjs:7-11](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/src/utl/typescript-facade.mjs#L7-L11) |
| rslint | compiled against a `microsoft/TypeScript` submodule at commit [`1f70213`](https://github.com/microsoft/TypeScript/commit/1f70213d4922b434345f639b441681e470c7cfc1) (2026-09-04), 236 commits ahead of and 10 behind `v7.0.2`; README credits tsgolint as the project it was forked from | [.gitmodules](https://github.com/web-infra-dev/rslint/blob/v0.11.0/.gitmodules), [README.md:73](https://github.com/web-infra-dev/rslint/blob/v0.11.0/README.md#L73) |
| tsl | peer `typescript ~5.8.3 \|\| ~5.9.2 \|\| ~6.0.0`; "runs first tsc via the Node API" | [package.json:34-35](https://github.com/ArnaudBarre/tsl/blob/v1.1.0/package.json#L34-L35), [README.md:131](https://github.com/ArnaudBarre/tsl/blob/v1.1.0/README.md#L131) |
| Effect LS | "If you are using TypeScript 7.0 or newer, use `@effect/tsgo` instead." [`Effect-TS/tsgo`](https://github.com/Effect-TS/tsgo) (MIT): "TSRS, TypeScript-go and Oxlint enhanced with the Effect LSP experience"; latest release `@effect/tsgo@0.78.0` (2026-12-13). | [README.md:4](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L4) |
| osv-scanner, `pnpm audit`, Opengrep, Semgrep | read lockfiles or parse source themselves; no TypeScript package dependency | — |

## Tool notes

### TypeScript `tsc` 7.0

- The npm package `typescript` 7.0.2 ships the `tsc` bin and 20 optional platform packages. Its dist-tags on 2026-12-13: `rc` 7.1.1-rc, `beta` 7.1.0-beta, `next` 7.2.0-dev.20261213.1.
- No npm provenance attestation for 7.0.2. 3 stable releases in 2026.
- Strictness options, 7.0 default changes and removals are in [tsconfig.md](tsconfig.md).
- Unused-code checks are compiler errors when enabled: `noUnusedLocals` ([declscompiler.go:646](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/tsoptions/declscompiler.go#L646)) and `noUnusedParameters` ([655](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/tsoptions/declscompiler.go#L655)) report 6133 "'{0}' is declared but its value is never read." and 6192 "All imports in import declaration are unused." ([diagnostics_generated.go:2601](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/diagnostics/diagnostics_generated.go#L2601), [2695](https://github.com/microsoft/TypeScript/blob/v7.0.2/tsc/internal/diagnostics/diagnostics_generated.go#L2695)).

### oxlint 1.97.0

- 889 rules in 15 plugins, 7 categories; 111 on by default; 62 type-aware. Per-rule data is in [rules.md](rules.md).
- Type-aware linting: `--type-aware` and `--type-check` ([command/lint.rs:53-59](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxlint/src/command/lint.rs#L53-L59)). `--type-check` "includes TypeScript compiler diagnostics". `options.typeAware` and `options.typeCheck` are root-config-only ([nested-config.md:49](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/nested-config.md#L49)). "`--type-check` reports type errors only in files Oxlint lints" ([type-aware.md:146](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/type-aware.md#L146)).
- Type-aware linting was announced stable on 2026-07-22 ([tsgolint README:137](https://github.com/oxc-project/tsgolint/blob/v7.0.2009/README.md#L137)). The `tsrs` backend was announced on 2026-11-17 as "the Rust port of TypeScript" ([blog](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/blog/2026-11-17-faster-type-aware-linting-with-tsrs.md#L10)). `tsrs` 7.1.0-rc.4 ships the bins `tsrs` and `tsrs-lint`.
- JS plugins: the standalone binary runs "without external linter (no JS plugins)" ([main.rs:41](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxlint/src/main.rs#L41)). Configs that reference JS plugins "are accepted but the plugins themselves are not loaded" when the plugin store is disabled ([config_builder.rs:254-257](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/config/config_builder.rs#L254-L257)).
- Inline comments "cannot change rule options" ([ignore-comments.md:66-68](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/ignore-comments.md#L66-L68)).
- npm `oxlint` has optional peers `vite-plus` and `oxlint-tsgolint >=7.0.2008`. See [Vite+](#vite-1120).
- GitHub artifact attestations exist for the 16 release assets of `oxlint_v1.97.0`. 61 stable npm releases in 2026.

### oxfmt 0.82.0

- Released from the same commit as oxlint 1.97.0 (tag `oxfmt_v0.82.0` points to `574b02e`).
- "Oxfmt uses Prettier's output as its baseline" and "about 99% of files match Prettier's output exactly, and every remaining difference is a recorded divergence" ([formatter.md:68-71](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/formatter.md#L68-L71)). [`DIVERGENCES.md`](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxfmt/DIVERGENCES.md) lists 48 divergences.
- `--migrate` reads a Prettier or Biome configuration and writes `.oxfmtrc.json` ([command.rs](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/apps/oxfmt/src/cli/command.rs)). The schema has `sortImports`, `sortPackageJson` and `sortTailwindcss` keys ([configuration_schema.json](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/npm/oxfmt/configuration_schema.json)).
- Optional peers: `svelte`, `vite-plus`, `@astrojs/compiler-rs`. 60 stable releases in 2026.

### Vite+ 1.12.0

Read 2026-12-24.

- npm [`vite-plus`](https://www.npmjs.com/package/vite-plus) 1.12.0 (2026-12-24, MIT, SLSA provenance) is one CLI, `vp`, over Vite, Rolldown, Vitest, Oxlint and Oxfmt. It pins `oxlint =1.99.0`, `oxfmt =0.84.0`, `tsrs =7.1.0` and `vitest 5.1.2`, and brings its own build of Vite (`@voidzero-dev/vite-plus-core` 8.4.5000). `vp lint` and `vp fmt` run the pinned Oxlint and Oxfmt, set up under `lint` and `fmt` in `vite.config.ts`.
- Seven minor versions came out from 2026-11-11 (1.6.0) to 2026-12-24.
- Open issues about monorepos and Workers:

  | Issue | Fact |
  | --- | --- |
  | [#3295](https://github.com/voidzero-dev/vite-plus/issues/3295) | No rules for which workspace package may depend on which, as `turbo boundaries` has. |
  | [#2903](https://github.com/voidzero-dev/vite-plus/issues/2903) | `vp run --filter` has no changed-since selector (`...[<ref>]`). It reads one as a name that matches nothing, and exits 0. |
  | [#2635](https://github.com/voidzero-dev/vite-plus/issues/2635) | A task that declares no `output` is cached too. A cache hit then reports success and doesn't bring its files back. |
  | [#3374](https://github.com/voidzero-dev/vite-plus/issues/3374) | `vp build` and `vp pack` miss the task cache in a checkout at another path. |
  | [#2481](https://github.com/voidzero-dev/vite-plus/issues/2481) | With `@cloudflare/vite-plugin`, the dev server hangs for good when a request arrives during a restart. Reported on 0.2.5. |

### Rolldown 1.6.0

Read 2026-12-24, from the [release notes](https://github.com/rolldown/rolldown/releases/tag/v1.6.0) and the [docs at v1.6.0](https://github.com/rolldown/rolldown/tree/v1.6.0/docs).

- npm `rolldown` 1.6.0 (2026-12-23, MIT). Vite 8.4.6 (2026-12-24) depends on `rolldown ~1.6.0`.
- **Memory:** "peak memory is 9% to 27% lower on our benchmarks" than with 1.5.1, and build times stay about the same.
- **Standard decorators:** Oxc compiles them, and `accessor` fields, when `transform.target` is a version such as `es2022`. With `esnext` or no target they stay as written.
- **[`@rolldown/workerd`](https://www.npmjs.com/package/@rolldown/workerd)** 0.1.0 (2026-12-23) runs Rolldown on one thread, in Cloudflare Workers and in web pages.
- **`renderBundle`** (experimental) is a plugin hook that sees every chunk of an output at once, before minification and hashing.
- **Breaking:** in CJS, IIFE and UMD output, an entry's `export * from '<external>'` is now an export. With a default export beside it, `require()` used to return the default, and now returns an object with `.default`.
- **Fixed:** a panic on an unused re-export with `codeSplitting.inlineChunks` ([#12415](https://github.com/rolldown/rolldown/pull/12415)).

What Rolldown has for a faster build, or a faster page:

| Tool | State | Fact |
| --- | --- | --- |
| [Hook filters](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/apis/plugin-api/hook-filters.md) | stable | A plugin's `filter` is tested in Rust, so a module that doesn't match never calls JavaScript. In [Rolldown's benchmark](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/in-depth/why-plugin-hook-filter.md), 10 plugins without filters made a build 3.74 times slower. |
| [`bundleAnalyzerPlugin`](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/builtin-plugins/bundle-analyzer.md) | experimental, from `rolldown/experimental` | Writes the chunks, modules and what reaches them as JSON, or as Markdown for a language model. |
| [`@rolldown/perf-kit`](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/in-depth/perf-kit.md) 0.1.0 (2026-11-05) | experimental | Measures a page, a Node or Deno server or a Worker against a fixed baseline, and checks that the page still renders the same. It doesn't build the app. |
| [`output.codeSplitting`](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/in-depth/manual-code-splitting.md) with [`inlineChunks`](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/in-depth/inline-chunks.md) | `inlineChunks` is off by default (`maxSize: 0`) | Copies a small common chunk into the files that use it, with one shared state. ESM output only. It turns on `strictExecutionOrder`, which can add files. |
| [`experimental.lazyBarrel`](https://github.com/rolldown/rolldown/blob/v1.6.0/docs/in-depth/lazy-barrel-optimization.md) | experimental, off by default | Skips the re-exports of a side-effect-free barrel that nothing uses. For one `Button` from `antd`: 250 modules in place of 2,986. |
| [`experimental.chunkImportMap`](https://github.com/rolldown/rolldown/blob/v1.6.0/packages/rolldown/src/options/input-options.ts), in Vite [`build.chunkImportMap`](https://github.com/vitejs/vite/blob/v8.4.6/docs/config/build-options.md) | experimental, off by default | A changed chunk no longer changes the name of each chunk that imports it. Vite puts the map into the HTML that it builds. A server that renders its own HTML has to add `importmap.json` [before the first module script](https://github.com/vitejs/vite/blob/v8.4.6/docs/guide/backend-integration.md). |

### Vitest 5.1.2, performance

Read 2026-12-24, from the [docs at v5.1.2](https://github.com/vitest-dev/vitest/tree/v5.1.2/docs). npm `vitest` 5.1.2 (2026-11-25, MIT).

| Topic | Fact |
| --- | --- |
| [Phases](https://github.com/vitest-dev/vitest/blob/v5.1.2/docs/guide/improving-performance.md#profile-first) | The `Duration` line gives each phase its share: `environment`, `import`, `transform`, `setup`, `worker` and `tests`. The shares are of the sum over all workers, which is usually longer than the run. "A run dominated by this phase [`tests`] has little to gain from configuration changes." |
| [`vitest doctor`](https://github.com/vitest-dev/vitest/blob/v5.1.2/docs/guide/cli.md#vitest-doctor) | A command of Vitest itself. It runs the whole suite under other settings (`pool`, `isolate: false`, then fewer `maxWorkers`) and recommends the fastest one that passes. It runs `isolate: false` twice in a shuffled file order, and stops when the suite fails as it is. The npm package [`vitest-doctor`](https://www.npmjs.com/package/vitest-doctor) (0.4.3, 2026-09-18) is another project, and lists no repository. |
| [`pool`](https://github.com/vitest-dev/vitest/blob/v5.1.2/docs/config/pool.md) | `forks` (child processes) is the default. `threads` talks to the main process faster, but has no `process.chdir()`, a change of `process.env.TZ` does nothing there, and some native libraries (`Prisma`, `bcrypt`, `canvas`) can crash. |
| [`isolate`](https://github.com/vitest-dev/vitest/blob/v5.1.2/docs/config/isolate.md) | `true` by default: a new process or thread for each test file. With `false`, the files in one worker share modules and globals. It has no effect on `vmThreads` and `vmForks`. |
| [`maxWorkers`](https://github.com/vitest-dev/vitest/blob/v5.1.2/docs/config/maxworkers.md) | All cores but one by default, and half of them in watch mode. Takes a number or a percentage. Every worker sends its transforms through one Vite server, "so past a certain count more workers make the run slower, not faster". |

[perf.voidzero.dev](https://perf.voidzero.dev) has a prompt for coding agents for the first two rows: "Fix the slowest phase of your test run" and "Let vitest doctor tune your test suite".

### Biome 2.6.11

- 895 lint rules in the schema; the docs metadata (`numberOrRules` 961) counts rules per language: js 569, html 141, jsx 102, ts 58, css 53, graphql 19, json 19 (879 unique group/rule names).
- Plugins are GritQL files (`plugins` key in the schema).
- GitHub artifact attestations exist for the 8 assets of the 2.6.11 release. 50 stable npm releases in 2026.

### ESLint 10.17.0 and typescript-eslint 8.75.0

- The config loader knows only the six `eslint.config.*` names; `ConfigLoader` is the one loader class in [`config-loader.js`](https://github.com/eslint/eslint/blob/v10.17.0/lib/config/config-loader.js#L286). `builtinRules` is exported from `eslint/use-at-your-own-risk` ([unsupported-api.js](https://github.com/eslint/eslint/blob/v10.17.0/lib/unsupported-api.js)).
- `--report-unused-disable-directives`, `--report-unused-disable-directives-severity`, `--report-unused-inline-configs` are CLI flags ([options.js:244-262](https://github.com/eslint/eslint/blob/v10.17.0/lib/options.js#L244-L262)).
- No npm provenance attestation for `eslint` 10.17.0; `typescript-eslint` 8.75.0 has one. 28 and 42 stable releases in 2026.
- [repos.md](repos.md) counts 23 repositories that alias `typescript` to `npm:@typescript/typescript6`, the setup the TypeScript 7 announcement describes for tools that still need the 6.0 API.

### knip 6.56.0

- 18 issue types: files, subpaths, dependencies, devDependencies, optionalPeerDependencies, unlisted, binaries, unresolved, exports, nsExports, types, nsTypes, enumMembers, namespaceMembers, duplicates, catalog, catalogReferences, cycles ([constants.ts:286-305](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/constants.ts#L286-L305)).
- `--production` analyses only production files; `--strict` considers only direct dependencies ([cli-arguments.ts:23-24](https://github.com/webpro-nl/knip/blob/knip@6.56.0/packages/knip/src/util/cli-arguments.ts#L23-L24)).
- No npm provenance attestation. 103 stable releases in 2026, the most of any tool here.

### dependency-cruiser 18.9.1

- Rules are written in the configuration. The 7 shipped rule files: `no-circular`, `no-deprecated-core`, `no-duplicate-dependency-types`, `no-non-package-json`, `no-orphans`, `not-to-deprecated`, `not-to-unresolvable` ([configs/rules](https://github.com/sverweij/dependency-cruiser/tree/v18.9.1/configs/rules)).
- Node engines `^22||^24||>=26` ([package.json:329](https://github.com/sverweij/dependency-cruiser/blob/v18.9.1/package.json#L329)).

### @rslint/core 0.11.0

- README: "high-performance, ESLint-compatible linter" with "600+ high-performance rules ... including all typescript-eslint rules and all rules from `@eslint/js`" ([README.md:15, 32](https://github.com/web-infra-dev/rslint/blob/v0.11.0/README.md#L32)).
- Rule folders with code and docs: 852 (eslint 201, unicorn 144, typescript 131, react 102, rstest 80, jest 69, import 44, jsx_a11y 36, node 26, promise 17, react_hooks 2).
- `--type-check` "enable TypeScript type checking" ([lint_options.go:165](https://github.com/web-infra-dev/rslint/blob/v0.11.0/cmd/rslint/lint_options.go#L165)). Optional peer `jiti`.

### tsl 1.1.0

- "tsl is an extension of tsc for type-aware linting" for use next to linters "that can't leverage type information" ([README.md:3](https://github.com/ArnaudBarre/tsl/blob/v1.1.0/README.md#L3)).
- Its README lists the 61 typescript-eslint type-aware rules with a status: 34 implemented, 14 not implemented, 9 not planned, 3 out of core (styling or TS-only), 1 merged ([README.md:324-389](https://github.com/ArnaudBarre/tsl/blob/v1.1.0/README.md#L324-L389)).
- Editor diagnostics come from a TypeScript plugin, `tsl/plugin`, set in `tsconfig.json` `plugins`.

### @effect/language-service 0.87.5

- A TypeScript language-service plugin. `effect-language-service patch` patches the local `typescript` so `tsc` reports Effect diagnostics at build time ([README.md:248-269, 293-297](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L293-L297)).
- `ignoreEffectWarningsInTscExitCode` (default `false`), `ignoreEffectErrorsInTscExitCode` (default `false`) and `ignoreEffectSuggestionsInTscExitCode` (default `true`) set whether Effect diagnostics change the `tsc` exit code ([README.md:208-210](https://github.com/Effect-TS/language-service/blob/cb91d700a10e86de46d57b94261d4dcc9c92fc20/README.md#L208-L210)).

### osv-scanner v2.7.1

- JavaScript lockfiles read: `bun.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` ([supported_languages_and_lockfiles.md:56](https://github.com/google/osv-scanner/blob/v2.7.1/docs/supported_languages_and_lockfiles.md#L56)).
- Release assets carry `osv-scanner_SHA256SUMS` and an in-toto provenance file (`.jsonl`).

### pnpm install policy (pnpm.io docs at `27a5c5c`)

| Setting | Default | Source |
| --- | --- | --- |
| `minimumReleaseAge` | 1440 minutes; applies to all dependencies, including transitive ones | [dependency-resolution.md:457-465](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/dependency-resolution.md#L457-L465) |
| `minimumReleaseAgeStrict` | `true` if `minimumReleaseAge` is set explicitly, else `false` | [dependency-resolution.md:556-558](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/dependency-resolution.md#L556-L558) |
| `trustPolicy` | `off`; `no-downgrade` fails when a package's trust level drops | [dependency-resolution.md:571-576](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/dependency-resolution.md#L571-L576) |
| `blockExoticSubdeps` | `true`; only direct dependencies may use git or tarball URLs | [dependency-resolution.md:626-631](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/dependency-resolution.md#L626-L631) |
| `strictDepBuilds` | `true`; unreviewed build scripts fail the install | [build.md:434-439](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/build.md#L434-L439) |
| `allowBuilds` | map of package matchers to `true` or `false` | [build.md:441](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/build.md#L441) |
| `dangerouslyAllowAllBuilds` | `false` | [build.md:579-581](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/build.md#L579-L581) |

"The following settings have been removed in v11 and replaced by `allowBuilds`: `onlyBuiltDependencies`, `onlyBuiltDependenciesFile`, `neverBuiltDependencies`, `ignoredBuiltDependencies`, and `ignoreDepScripts`." ([build.md:487](https://github.com/pnpm/pnpm.io/blob/27a5c5cf4697005459240ea80c4908f09d706c60/docs/settings/build.md#L487)). Survey settings are in [repos.md](repos.md#package-managers-and-supply-chain).

### Opengrep v2.1.0 and Semgrep CE 1.189.0

- Opengrep README: "Self-contained, Cosign-signed binaries for Linux, macOS, and Windows" ([README.md:30](https://github.com/opengrep/opengrep/blob/v2.1.0/README.md#L30)). The release has a `.sig` and `.cert` file per binary.
- Semgrep's rules repository `semgrep/semgrep-rules` is under "Semgrep Rules License v1.0" ([LICENSE](https://github.com/semgrep/semgrep-rules/blob/42b26ef1bb1f6335270e25cc27133deb16edd416/LICENSE)); GitHub reports its license as `NOASSERTION`.

## Overlap

The same finding reported by more than one tool. Rule IDs come from the rule sources named in [Summary](#summary): oxlint rule files, Biome schema groups, ESLint `lib/rules/index.js`, typescript-eslint `index.ts`, rslint and tsl rule folders, knip `ISSUE_TYPES`, dependency-cruiser `configs/rules`. "(ta)" marks a typescript-eslint or oxlint rule that needs type information. The five Biome `nursery` rules in the floating-promise, misused-promise, `await`, assertion and `switch` rows are in Biome's `types` domain, which uses Biome's own type inference.

| Finding | Tools | Rules or checks |
| --- | ---: | --- |
| Unused local or import | 6 | tsc `noUnusedLocals` (6133, 6192); ESLint `no-unused-vars`; typescript-eslint `no-unused-vars`; oxlint `eslint/no-unused-vars`; Biome `correctness/noUnusedVariables`, `correctness/noUnusedImports`; rslint `no-unused-vars`, `typescript/no-unused-vars` |
| Unused export or file | 2 | knip `exports`, `types`, `files`; dependency-cruiser `no-orphans` (files only) |
| Import cycle | 5 | oxlint `import/no-cycle`; Biome `suspicious/noImportCycles`; knip `cycles`; dependency-cruiser `no-circular`; rslint `import/no-cycle` |
| Import that does not resolve | 4 | tsc 2307 "Cannot find module '{0}' or its corresponding type declarations."; Biome `correctness/noUnresolvedImports`; knip `unresolved`; dependency-cruiser `not-to-unresolvable` |
| Dependency used but not in `package.json` | 3 | Biome `correctness/noUndeclaredDependencies`; knip `unlisted`; dependency-cruiser `no-non-package-json` |
| Floating promise | 5 | typescript-eslint `no-floating-promises` (ta); oxlint `typescript/no-floating-promises` (ta); Biome `nursery/noFloatingPromises`; rslint `typescript/no-floating-promises`; tsl `noFloatingPromises` |
| Promise passed where a value or void callback is expected | 5 | typescript-eslint `no-misused-promises` (ta); oxlint `typescript/no-misused-promises` (ta); Biome `nursery/noMisusedPromises`; rslint `typescript/no-misused-promises`; tsl `noMisusedPromises` |
| `await` on a non-thenable | 5 | typescript-eslint `await-thenable` (ta); oxlint `typescript/await-thenable` (ta); Biome `nursery/useAwaitThenable`; rslint `typescript/await-thenable`; tsl `awaitThenable` |
| Unnecessary type assertion | 5 | typescript-eslint `no-unnecessary-type-assertion` (ta); oxlint `typescript/no-unnecessary-type-assertion` (ta); Biome `nursery/noUselessTypeAssertion`; rslint `typescript/no-unnecessary-type-assertion`; tsl `noUnnecessaryTypeAssertion` |
| Non-exhaustive `switch` | 5 | typescript-eslint `switch-exhaustiveness-check` (ta); oxlint `typescript/switch-exhaustiveness-check` (ta); Biome `nursery/useExhaustiveSwitchCases`; rslint `typescript/switch-exhaustiveness-check`; tsl `switchExhaustivenessCheck` |
| Explicit `any` | 4 | typescript-eslint `no-explicit-any`; oxlint `typescript/no-explicit-any`; Biome `suspicious/noExplicitAny`; rslint `typescript/no-explicit-any` |
| `@ts-ignore` and other TS directives | 4 | typescript-eslint `ban-ts-comment`; oxlint `typescript/ban-ts-comment`; Biome `suspicious/noTsIgnore`; rslint `typescript/ban-ts-comment` |
| Unused suppression comment | 5 | tsc 2578 (`@ts-expect-error`); ESLint `reportUnusedDisableDirectives`; oxlint `reportUnusedDisableDirectives`; Biome `suppressions/unused`; Effect LS `missingDiagnosticNextLine` |
| `eval` | 4 | ESLint `no-eval`; oxlint `eslint/no-eval`; Biome `security/noGlobalEval`; rslint `no-eval` |
| Implied `eval` (`setTimeout("...")`) | 5 | ESLint `no-implied-eval`; typescript-eslint `no-implied-eval` (ta); oxlint `eslint/no-implied-eval`, `typescript/no-implied-eval` (ta); rslint `no-implied-eval`, `typescript/no-implied-eval`; tsl `noImpliedEval` |
| `console` call | 4 | ESLint `no-console`; oxlint `eslint/no-console`; Biome `suspicious/noConsole`; rslint `no-console` |
| Use of a deprecated API | 4 | typescript-eslint `no-deprecated` (ta); oxlint `typescript/no-deprecated` (ta); Biome `suspicious/noDeprecatedImports` (imports only); rslint `typescript/no-deprecated` |
| Type error | 4 | tsc; oxlint `--type-check`; rslint `--type-check`; tsl (runs `tsc` first) |
| Formatting | 3 | Prettier `--check`; oxfmt `--check`; Biome formatter |
| Known-vulnerable dependency version | 2 | osv-scanner (OSV database); `pnpm audit` (registry advisories) |

## Not verified

- No tool was run. Exit codes, output and the effect of each flag are as documented or as read in source, not observed.
- The oxc type-aware docs say oxlint supports "60 of the 62" typescript-eslint type-aware rules ([type-aware.md:10](https://github.com/oxc-project/website/blob/36a3aca1283d6fdcbb253f7c59f0949609cb9537/src/docs/guide/usage/linter/type-aware.md#L10)); the tsgolint README prose says 61 of 63; its checklist and oxlint's source both have 62 ([rules.md](rules.md#coverage-against-typescript-eslint-and-tsgolint)). The figures disagree; 62 is the count from source.
- rslint's README says "600+" rules; the folder count is 852. Folders were counted, not registered rules.
- Survey counts for tools other than linters, formatters, knip and dependency-cruiser are dependency declarations, which do not show that the tool runs.
