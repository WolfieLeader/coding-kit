# Changelog

All notable changes to `coding-kit` are documented in this file.

## 0.2.0

### Breaking Changes
- **Single TypeScript style (`effect`):** Removed the `plain` style layer. Effect 4 (core + `HttpClient`, paired with React 19, TanStack Start/Query, Zod 4/`zod/mini`, Drizzle 1.0, and Hono 5) is the single TypeScript architecture. Effect custom rules activate automatically on files importing `"effect"` or `"effect/*"`, keeping config files and UI components zero-friction. Migration: replace `"plain"` / `plain` in `layers` with `"effect"` / `effect` (or drop it on UI/CLI configs).
- **Reason-enforced config exceptions (K4):** `defineCodingKitConfig()` now requires every entry in `overrides` to come from `override({ files, rules, reason })`, `domainPurity()`, or `boundaries()` (typed as `ReasonedOverride`), and refuses top-level `rules` or custom layer overrides that change a rule configured by `coding-kit`. Migration: wrap raw overrides in `override({ files, rules, reason })` and move kit-rule changes out of `rules` into `override()`.

### Added
- **43 new zero-dependency custom Oxlint AST rules** (63 total):
  - `coding-kit/disable-needs-reason` (`base`, always) — requires `-- <reason>` on single-line lint disables, refuses file-wide disables, locks critical security/data-integrity rules against inline suppression, and supports opt-in `disallowNonDirectiveComments`.
  - `coding-kit/no-invisible-characters` (`base`, always) — blocks Trojan Source BiDi controls, Hangul fillers (`U+3164`), zero-width chars, Unicode Tag block, and stacked variation selectors.
  - `coding-kit/no-case-mismatched-compare` (`base`, always) — catches `.toLowerCase()` compared to uppercase literals (and `.toUpperCase()` to lowercase).
  - `coding-kit/no-decimal-file-mode` (`base`, always) — requires octal literals (`0o755`, `0o600`) for `node:fs` permission modes.
  - `coding-kit/no-write-only-collection` (`base`, always) — catches local arrays, Sets, and Maps that are mutated but never read, returned, or passed.
  - `coding-kit/no-constant-lookup` (`base`, always) — catches `.includes({})`/`.indexOf([])` reference-identity traps and `.length < 0` / `indexOf() >= -1` constant comparisons.
  - `coding-kit/no-leaked-interval` (`base`, prod-only) — requires storing, returning, or `.unref()`-ing `setInterval()` handles.
  - `coding-kit/no-tls-verify-off` (`base`, prod-only) — blocks `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED="0"`, and no-op `checkServerIdentity`.
  - `coding-kit/no-shell-exec` (`base`, prod-only) — blocks `child_process.exec`/`execSync`, enabled `shell:` options, and `spawn("sh", ["-c", dynamic])` (including `promisify`, inline `require`, and `await import`).
  - `coding-kit/bounded-decompress` (`base`, prod-only) — requires finite `maxOutputLength` on `node:zlib` buffer decompression calls (including `require`, `await import`, and `promisify`; streaming constructors ignore `maxOutputLength` in Node.js and need a byte-counting Transform).
  - `coding-kit/no-type-predicates` (`base`, prod-only) — disallows `x is T` and `asserts x is T` outside configured boundary paths (`allowPaths`); parse untrusted values with a schema instead.
  - `coding-kit/no-unguarded-throwing-builtin` (`base`, prod-only) — requires `JSON.parse`, `decodeURIComponent`, `atob`, and `BigInt` inside `try/catch` or `Effect.try`/`Effect.tryPromise`.
  - `coding-kit/try-holds-only-io` (`base`/`effect`, always) — disallows schema `.parse()` and nested `Effect.run*()` inside `Effect.tryPromise({ try })`.
  - `coding-kit/drizzle-sql-traps` (`service`/`node`/`workers`, always) — rejects Drizzle `and(...list)` and `or(...list)` spreads that silently drop empty predicates.
  - `coding-kit/require-select-columns` (`service`/`node`/`workers`, prod-only) — requires an explicit literal column object on Drizzle `.select()`, `.selectDistinct()`, and `.selectDistinctOn()`.
  - `coding-kit/fetch-body-consumed` (`service`/`node`/`workers`, prod-only) — requires consuming or cancelling awaited `fetch` response bodies (except `HEAD`).
  - `coding-kit/no-dynamic-member-write` (`browser`/`react`/`webApp`, prod-only) — disallows computed `obj[key] = value` writes outside allowlisted DOM paths.
  - `coding-kit/no-static-element-id` (`react`, prod-only) — disallows static literal `id="..."` props in JSX; use `useId()`.
  - `coding-kit/no-pending-disabled` (`react`, prod-only) — disallows binding JSX `disabled` to pending/loading state.
  - `coding-kit/no-leaky-test-globals` (`base`, tests-only) — requires `vi.stubEnv`/`vi.stubGlobal` instead of mutating `process.env`/`globalThis`/`window`.
  - `coding-kit/slow-test-reason` (`base`, tests-only) — requires a >=10-char reason on `test.slow()` and disallows `test.setTimeout()`.
  - `coding-kit/safe-telemetry-keys` (`service`/`node`/`workers`/`effect`, prod-only) — blocks high-cardinality/PII keys on metrics and spans.
  - `coding-kit/shutdown-handles-sigterm` (`node` + `service`, prod-only) — requires a `SIGTERM` handler whenever a Node service listens for `SIGINT`.
  - `coding-kit/no-boolean-sort-comparator` (`base`, always) — rejects boolean `.sort((a, b) => a > b)` / `.toSorted()` comparators.
  - `coding-kit/no-confusable-identifiers` (`base`, always) — blocks mixed-script Latin/Cyrillic/Greek homoglyph identifiers.
  - `coding-kit/no-unconditional-self-recursion` (`base`, always) — catches guaranteed infinite self-recursion with no base case.
  - `coding-kit/no-weak-crypto` (`base`, prod-only) — bans MD5/SHA-1, ECB/DES/RC4, `createCipher`, and static/zero IVs.
  - `coding-kit/require-secure-cookie-flags` (`service`/`node`/`workers`, prod-only) — requires `HttpOnly`, `Secure`, and `SameSite` on `Set-Cookie` headers and `setCookie()`.
  - `coding-kit/no-sensitive-output` (`service`/`node`/`workers`, prod-only) — blocks emitting whole `env`, whole `req`, env secrets, raw error internals in HTTP responses, or credentials.
  - `coding-kit/use-tanstack-query-stable-client` (`react`, prod-only) — blocks `new QueryClient()` inside React component render bodies.
  - `coding-kit/no-tanstack-query-void-query-fn` (`react`, prod-only) — rejects `queryFn` callbacks returning `undefined`.
  - `coding-kit/throw-route-answers` (`tanstackStart`, prod-only, autofixable) — requires `throw` on TanStack Router `notFound()` and `redirect()`.
  - `coding-kit/design-system-footguns` (`webApp`, prod-only) — bans `transition-all`, `h-screen`/`min-h-screen`/`max-h-screen`, and `overflow-x-hidden` (with opt-in logical RTL and numeric z-index checks).
  - 10 configurable opt-in universal rules shipped in `coding-kit/plugin`: `no-redacted-value`, `no-append-only-writes`, `database-clock`, `schema-table-exports`, `deep-module-boundaries`, `no-style-assertions`, `no-inline-styles`, `no-raw-colors`, `no-arbitrary-values`, and `require-openapi-routes`.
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
