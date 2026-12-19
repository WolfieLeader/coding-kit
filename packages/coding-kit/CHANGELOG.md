# Changelog

All notable changes to `coding-kit` are documented in this file.

## 0.2.0

### Breaking Changes
- **Single TypeScript style (`effect`):** Removed the `plain` style layer. Effect 4 (core + `HttpClient`, paired with React 19, TanStack Start/Query, Zod 4/`zod/mini`, Drizzle 1.0, and Hono 5) is the single TypeScript architecture. Effect custom rules activate automatically on files importing `"effect"` or `"effect/*"`, keeping config files and UI components zero-friction. Migration: replace `"plain"` / `plain` in `layers` with `"effect"` / `effect` (or drop it on UI/CLI configs).
- **Reason-enforced config exceptions (K4):** `defineCodingKitConfig()` now requires every entry in `overrides` to come from `override({ files, rules, reason })`, `domainPurity()`, or `boundaries()` (typed as `ReasonedOverride`), and refuses top-level `rules` or custom layer overrides that change a rule configured by `coding-kit`. Migration: wrap raw overrides in `override({ files, rules, reason })` and move kit-rule changes out of `rules` into `override()`.

### Added
- **13 new zero-dependency custom Oxlint AST rules** (33 total):
  - `coding-kit/disable-needs-reason` (`base`, always) — requires `-- <reason>` on lint disable comments and blocks self-suppression.
  - `coding-kit/no-invisible-characters` (`base`, always) — blocks Trojan Source BiDi controls, Hangul fillers (`U+3164`), zero-width chars, Unicode Tag block, and stacked variation selectors.
  - `coding-kit/no-case-mismatched-compare` (`base`, always) — catches `.toLowerCase()` compared to uppercase literals (and `.toUpperCase()` to lowercase).
  - `coding-kit/no-decimal-file-mode` (`base`, always) — requires octal literals (`0o755`, `0o600`) for `node:fs` permission modes.
  - `coding-kit/no-write-only-collection` (`base`, always) — catches local arrays, Sets, and Maps that are mutated but never read, returned, or passed.
  - `coding-kit/no-constant-lookup` (`base`, always) — catches `.includes({})`/`.indexOf([])` reference-identity traps and `.length < 0` / `indexOf() >= -1` constant comparisons.
  - `coding-kit/no-leaked-interval` (`base`, prod-only) — requires storing, returning, or `.unref()`-ing `setInterval()` handles.
  - `coding-kit/no-tls-verify-off` (`base`, prod-only) — blocks `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED="0"`, and no-op `checkServerIdentity`.
  - `coding-kit/no-shell-exec` (`base`, prod-only) — blocks `child_process.exec`/`execSync`, enabled `shell:` options, and `spawn("sh", ["-c", dynamic])` (including `promisify`, inline `require`, and `await import`).
  - `coding-kit/bounded-decompress` (`base`, prod-only) — requires finite `maxOutputLength` on `node:zlib` buffer decompression calls (including `require`, `await import`, and `promisify`; streaming constructors ignore `maxOutputLength` in Node.js and need a byte-counting Transform).
  - `coding-kit/no-leaky-test-globals` (`base`, tests-only) — requires `vi.stubEnv`/`vi.stubGlobal` instead of mutating `process.env`/`globalThis`/`window`.
  - `coding-kit/safe-telemetry-keys` (`service`/`node`/`workers`/`effect`, prod-only) — blocks high-cardinality/PII keys on metrics and spans.
  - `coding-kit/shutdown-handles-sigterm` (`node` + `service`, prod-only) — requires a `SIGTERM` handler whenever a Node service listens for `SIGINT`.
- **Opt-in architectural boundary helpers:** `domainPurity()` and `boundaries()` exported from `"coding-kit"`.
- **Configurable Effect unstable API allowlist:** `DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS` (`["effect/http", "effect/observability"]`) and `EffectPluginConfigOptions` on `effectPluginConfig()`.

### Changed
- `coding-kit/structured-logs` now accepts `{ allowConsole: true }` (used automatically by the `cli` layer) and flags raw secrets (`password`, `token`, `apiKey`, `authorization`, `cookie`) and `req.headers` in structured log objects.
- `coding-kit/require-fetch-deadline` now rejects `signal: null`/`undefined`, respects spread ordering, and ignores locally shadowed `fetch`.
- `coding-kit/no-real-time-wait-in-tests` now permits timeout-budget methods (`test.setTimeout()`, `socket.setTimeout()`) and catches aliased/namespace imports from `node:timers/promises`.
- `coding-kit/no-module-state` now allows private read-only lookup `Set`/`Map` constants that are never mutated in scope.
- Enabled `unicorn/no-abusive-eslint-disable`, Stylelint `report*Disables`, `html-validate` `no-unused-disable`, and `@effect/tsgo` `globalFetchInEffect` + `unstableApiUsage`.
- Added `bundler`, `mikro-orm`, and `ts-jest` import bans to `picks.ts` so every `pick.packages` entry is enforced mechanically.

## 0.1.1

- Initial published release with composable Oxlint, Oxfmt, Stylelint, html-validate, Knip, TypeScript tsconfig presets, and 20 custom Oxlint rules.
