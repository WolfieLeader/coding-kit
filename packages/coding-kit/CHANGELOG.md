# Changelog

All notable changes to `coding-kit` are documented in this file.

## Unreleased

### Breaking
- **The config names the stack instead of listing layers.** `defineCodingKitConfig()` takes `runtime`, `style`, `frontend`, `framework`, `server`, `schema` and `kind`, and bans every second way to do each job. `runtime` is required in every package, and `style` (`"effect"` or `"plain"`) at the root. A config that still sets `layers` or `scopes` fails with the new shape written out.

  | 0.2 | 0.3 |
  | --- | --- |
  | `layers: ["node", "effect", "service"]` | `runtime: ["node"], style: "effect", schema: "zod", server: "hono"` (or `kind: "service"` with no HTTP server) |
  | `layers: ["workers", ...]` | `runtime: ["cloudflare-workers"]` |
  | `layers: ["bun", "bunCompile", ...]` | `runtime: ["bun-compile"]` |
  | `layers: ["browser", "react", "tanstackStart", "webApp"]` | `runtime: ["browser"], style: "plain", framework: "tanstack-start"` |
  | `layers: ["node", "cli"]` (no `effect`) | `runtime: ["node"], style: "plain", kind: "cli"` |
  | `scopes: [{ files: ["apps/api/**"], layers: [...] }]` | `packages: { "apps/api": { runtime: [...], ... } }` |
  | `effectPluginConfig(["effect", "library"])` | `effectPluginConfig({ runtime: ["node"], style: "effect", kind: "library" })` |
  | `import { node, service, ... } from "coding-kit"` | Removed: the 14 layer presets, `CodingKitLayerName` and `CodingKitScope` |
  | `coding-kit/tsconfig/workers.json` | `coding-kit/tsconfig/cloudflare-workers.json` |

- **`eslint-plugin-regexp` runs in every config.** The `regexp` layer is gone: install `eslint-plugin-regexp` beside `oxlint`. Its 13 rules, which catch regexes that backtrack on crafted input (ReDoS), added 0.14 s to linting this package's 121 files. `regexp/no-invalid-regexp`, `regexp/no-empty-character-class` and `regexp/no-useless-backreference` are dropped: Oxlint's own rules of those names already run.
- **`style: "plain"` bans `effect`**, and `style: "effect"` with `schema: "zod"` bans Effect's `Schema` exports, so one package keeps one schema library.
- **Each package's file set is its own.** With `packages`, each file belongs to its nearest package, and the root's own keys cover only the files outside every package. Packages inherit `style` and `schema`, and a package's `excludeFiles` and `overrides` globs are relative to its folder.
- **`style: "effect"` no longer adds the backend rules** (`env-only-in-config`, `no-raw-sql-sinks`, …) to browser or `universal` code; a server runtime or `kind: "service"` does.
- **`tanstack-start-server-fn-validator` is now `require-server-input-validation`.** One rule holds one invariant, "a server function that clients can call validates its input", for TanStack Start (`createServerFn().validator`), Astro (`defineAction({ input })`) and `"use server"` functions (Next.js Server Actions). Rename it in `// oxlint-disable` comments and `override()` rule keys.

### Added
- **`framework: "nextjs"`:** Next.js 16 with the App Router. It sets `frontend: "react"` and refuses `frontend: "effect-ui"`. It turns on Oxlint's `nextjs` plugin (3 of its 21 rules; the rest are Pages Router checks or speed hints, each decided with its reason), bans the Pages Router's modules (`next/router`, `next/head`, `next/document`, `next/app`), `next/legacy/image`, `webpack`, `react-router` and `react-helmet`, ignores `next-env.d.ts`, and adds `coding-kit/tsconfig/nextjs.json`. Run it as `runtime: ["node", "browser"]`; Bun and Cloudflare Workers (through `@opennextjs/cloudflare`) work the same way.
- **`"use server"` functions in `require-server-input-validation`** (Next.js, prod): a Server Action is a public POST endpoint, so its parameters must be typed `unknown` or `FormData`. Next's own `createUser(data: { name: string; email: string })` example passes `data` to `db.user.create`, which stores any field the caller adds.
- **`throw-route-answers` catches swallowed route answers:** `redirect`, `permanentRedirect`, `notFound`, `forbidden` and `unauthorized` from `next/navigation` throw, so one inside a `try` whose `catch` neither calls `unstable_rethrow(error)` nor rethrows never redirects. A thrown TanStack `redirect()` or `notFound()` in such a `try` is reported too.
- **`safe-redirect` reads `next/navigation`:** `redirect(next)` and `permanentRedirect(next)` with a target from the request are reported; Next accepts absolute URLs there.
- **`no-public-env-secret`** (web apps, prod): flags `NEXT_PUBLIC_*`, `VITE_*` and `PUBLIC_*` variables named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`). Bundlers inline those prefixes into the browser code every visitor downloads.
- **`framework: "astro"`:** Astro 7 on `node` or `cloudflare-workers`, with `browser` for islands and `frontend` optional. Schemas come from `astro/zod`, which re-exports the zod 4 that Actions and content collections parse with, so `zod`, its subpaths, the deprecated `astro:schema` and `z` from `astro:content` are banned there; other packages keep their own `schema`. `effect-ui`, `effect-server`, `bun` and `bun-compile` are refused: Astro has no Effect UI integration or official Bun adapter, and serves through its own pipeline. Generated `.astro/` files are ignored. Under Astro:
  - `require-server-input-validation` flags a `defineAction` handler that reads its input with no `input` schema: Actions are public endpoints, and Astro passes the raw JSON or `FormData` through.
  - `env-only-in-config` points to `astro:env`: in a build, Astro replaces `import.meta.env.SECRET` with its value, so the secret lands in the server bundle; `astro:env/server` secrets do not. `SITE` and `ASSETS_PREFIX` count as built-in.
- **Astro APIs in existing rules:** `safe-redirect` reads `Astro.redirect`, `require-secure-cookie-flags` reads `Astro.cookies.set` and `context.cookies.set` (Astro sets no cookie flags by default), and `prefer-zod-validate` and `zod-schema-name` read `astro/zod` imports.
- **Effect UI DevTools only in development:** `effect-ui-security` flags `DevTools.layer`, `DevToolsServer.layer` and `DevToolsHeadless` Layers from `@effect/ui-devtools` unless a development flag (`import.meta.env.DEV`, `NODE_ENV`, `isDev`) chooses them or the file is a `*.dev.*` entry. Shipped, they mount the inspector for every visitor and register page tools that read the app's state.
- **Hono validators that echo the request:** `hono-security-and-rpc` requires a hook on `sValidator`, `vValidator`, `arktypeValidator` and `hono-openapi`'s `validator`. Without one, a failed check answers with a 400 that carries the input back: a login body with its password, or the request headers with `authorization` (only `cookie` is stripped). `zValidator` and `tbValidator` return only their errors.
- **A deadline on every Upstash client:** `require-fetch-deadline` flags `new Redis(...)` and `Redis.fromEnv(...)` from `@upstash/redis` (and its `/node`, `/cloudflare` and `/fastly` entries) with no `signal`: the client sets no deadline of its own, so a stalled command holds its request. At module scope it also flags a `signal` that is one AbortSignal: after it fires, every later command fails or returns `null`. `signal: () => AbortSignal.timeout(ms)` gives each command a fresh one. On Workers, `Redis.fromEnv(env, opts)` takes the options second.
- **Drizzle TLS that skips the certificate check:** `no-tls-verify-off` flags `ssl: true` and `ssl: "require"` in files that import `drizzle-orm/postgres`, its `/client`, `/client/node` or Effect `/client/effect` entries. On Node and Bun, drizzle-orm 1.0.0-rc.6 maps both to `rejectUnauthorized: false`. Use `ssl: "verify-full"`, or `ssl: { ca }` for a provider with its own CA. The Workers entries are left alone: `startTls` checks the certificate. On `node` and `bun` it also flags a `drizzle(url)`, `createPool(url)` or `connect(...)` with no `ssl`: the connection string then decides, so no `sslmode` means plaintext and `sslmode=require` skips the check. Set `ssl` explicitly (`false` for a local database).
- **Socket clients at module scope on Workers:** with `runtime: "cloudflare-workers"`, `no-module-state` flags Drizzle (`drizzle-orm/postgres`, `node-postgres`, `postgres-js`, `mysql2`), `postgres`, `mysql2` and `redis` clients made at module scope. Workers tie a socket to the request that opened it, so the second request fails with "Cannot perform I/O on behalf of a different request".
- **Effect choices:** `server: "effect-server"` (`HttpApi` served by `HttpApiBuilder`, bans Hono), `schema: "effect-schema"` (bans zod), and `frontend: "effect-ui"` (`effect/ui`, bans React). React packages ban `effect/ui`.
- **Deep imports:** `effect/Schema`, `effect/schema/*`, `effect/http/HttpRouter` and the platform `*HttpServer` modules are banned wherever their root exports are.
- **`schema: "valibot" | "arktype" | "typebox"`:** Each bans the other schema libraries with their subpaths, companions (`@valibot/*`, `@ark/*`, `arkregex`) and Hono, Drizzle and form adapters. `typebox` also bans TypeBox 0.34 (`@sinclair/typebox`), the deprecated `@sinclair/typemap`, and `typebox/compile`, which TypeBox's docs phase out for `typebox/schema`. The messages say what each needs: ArkType and TypeBox keep undeclared keys, `__proto__` included, unless configured not to, and Valibot's errors hold the raw input.
- **`bun` runtime and `tsconfig/bun.json`:** Code that runs on Bun 1.5 (under `bun run` or compiled by `bun compile`) gets the backend rules, `node/no-path-concat`, and, in a service, `shutdown-handles-sigterm`, as Node code does. `bun.json` adds Bun's types (`@types/bun`) on top of `base.json`.
- **`coding-kit zod-prebuild` command:** Writes the parsers zod 4.6.6+ compiles (`z.compile()`) to `<name>.zod.gen.js` and `.zod.gen.d.ts` at build time and attaches them with `z.withParser()`, so they run without `new Function`. The generated parsers call the schema's own functions, such as `.refine()`, `.catch()` and `.trim()` callbacks, through the schemas module. Schemas that zod cannot compile, or whose parser calls a function zod builds while compiling (`.default()`, `.transform()`), keep zod's parser. `--check` exits 1 when the files are out of date. `zod` is a new optional peer.
- **`coding-kit effect-prebuild` command:** Writes the decoders Effect 4.2's `SchemaAOTCompiler` generates for every exported schema to `<name>.effect.gen.js` and `.effect.gen.d.ts`, covering decoding, encoding, `Schema.is` and `make`. The file installs them when it loads and re-exports the schemas. With `new Function` refused, they decoded 100,000 records in 7.1 ms on Node 26 and 7.2 ms in a `bun compile` executable, against 24 ms and 21 ms for Effect's interpreter. `--check` exits 1 when the files are out of date. `effect` is a new optional peer. Each `coding-kit` command now loads only its own peer.
- **`cloudflare-workers` and `bun-compile` runtimes:** Ban importing `SchemaJITCompiler` from `effect/schema`. It builds decoders with `new Function`: on Workers Effect falls back to its interpreter without a warning, and in a `bun compile` executable on Bun 1.5.0 it decoded 100,000 records in 22.8 ms against 9.0 ms for a module `SchemaAOTCompiler` wrote at build time.
- **`bun-compile` runtime:** For programs built with `bun compile`. It includes `bun` and turns on `prefer-zod-validate`'s `disallowCompile`, as `cloudflare-workers` does.
- **`prefer-zod-validate`:** With `disallowCompile`, it also flags `import "zod/compile"`, and the message points to `coding-kit zod-prebuild`.
- **Generated-file ignores:** The base lint config and the default format config ignore `**/*.zod.gen.js`, `**/*.zod.gen.d.ts`, `**/*.effect.gen.js` and `**/*.effect.gen.d.ts`.
- **Bun APIs in the security and test rules:**
  - `no-shell-exec` flags `Bun.spawn` / `Bun.spawnSync` with `sh -c` and a dynamic script, and Bun Shell (`$`) with `{ raw: dynamic }` or `bash -c` and an interpolation.
  - `no-weak-crypto` flags MD5, SHA-1, MD4 and RIPEMD-160 through `Bun.CryptoHasher`, `Bun.MD5` and `Bun.SHA1`.
  - `no-sensitive-output` flags `Bun.serve({ development: true })` with no `error` handler, whose error page sends source code and file paths to the client.
  - `no-real-time-wait-in-tests` flags `Bun.sleep` in a file without fake timers, which drive it as they drive `setTimeout`, and `Bun.sleepSync` always, because it blocks for real.
  - The `passwords` pick names `Bun.password` for Bun code.
- **`drizzle-sql-traps`:** With `disallowJit` (on in `cloudflare-workers` and `bun-compile`), it flags `jit: true` in a `drizzle()` config. Workers refuse the row mappers it builds from strings, so Drizzle logs an error and falls back, and on Bun 1.5.0 a compiled executable ran all 6 measured queries 1.2x to 2.3x slower with it.
- **`server: "hono"`:** Bans `hono/quick` and `hono/tiny`. Hono's docs keep them for platforms that start the app on every request or have little memory; with 200 routes on Bun 1.5.0 a request took 23 µs and 4 µs against 0.8 µs with `hono`.
- **`no-blocking-kdf`:** On in services on `node` or `bun`, outside test files. It flags `pbkdf2Sync`, `scryptSync`, `argon2Sync`, and the `hashSync` and `verifySync` of `@node-rs/argon2` and `Bun.password`, inside a function. With 4 logins at once at OWASP's settings, they stalled the event loop for 34 to 676 ms on Node 26 and Bun 1.5; their async forms stalled it for under 2 ms. Module-level calls, which run once at load, pass.
- **`no-cwd-relative-read`:** On in services on `node` or `bun`, outside test files. It flags a read (`readFile`, `readdir`, `stat`, `existsSync`, `createReadStream`, `fs-extra`'s `readJson` and others, and `Bun.file`) of a relative path, also when built with `path.join` or `path.resolve` or kept in a `const`. A service that reads `static/error.html` works only when started in its own folder. A survey of 36 open-source server repositories found reads like these in 11. Run on those files, the rule flagged 14 reads: 11 bugs in 5 repositories and 3 reads that meant the start directory. It skips writes and folder creation, because every hit there meant the start directory. The fix is `import.meta.dirname` for a file that ships with the code, or `path.join(process.cwd(), …)` when the start directory is meant.
- **`effect-server-security`:** On in backends, outside test files, in files that import Effect's HTTP modules. It flags:
  - `HttpMiddleware.cors` or `HttpRouter.cors` with `credentials: true` and no `allowedOrigins`, `[]`, `"*"` or a predicate that returns `true`. Effect then sends `*`, which browsers refuse with credentials, or sends credentials back to every origin.
  - `HttpRouter.toWebHandler` and `HttpEffect.toWebHandlerLayer(With)` called inside a `fetch` handler, which builds the app's Layers on every request and never disposes them.
  - `BunHttpServer.layer`, `make` or `layerServer` without `idleTimeout`. Effect sets it to 0, which turns off Bun's 10 s idle timeout (`@effect/platform-bun` 4.2.1 `BunHttpServer.ts:142-159`).
- **`effect-ui-security`:** On in `frontend: "effect-ui"` packages, outside test files, in files that import `effect/ui`. It flags `innerHTML`, `outerHTML` and `srcdoc` through `.prop`, `.props`, `.attr` and `.attrs`; `on*` attributes, which Effect UI writes verbatim; `h.el("script")` and `h.el("style")`, which write raw text; and password, token and key fields in `Schema.Struct` that are not `Schema.Redacted`, since server-rendered state ships every Model field to the browser. Run on Effect 4.2.1's 136 `ai-docs` examples (74 of them Effect UI), it reported nothing.
- **`shutdown-handles-sigterm`:** Also flags `Effect.runFork`, `runPromise` and the other runners of `Layer.launch(…)`, unless the file registers its own `SIGTERM` listener. On Effect 4.2.1, `SIGTERM` ended such a process with exit code 143 and the Layer's finalizer never ran; under `NodeRuntime.runMain` it ran.
- **`require-secure-cookie-flags`:** Also checks Effect's `Cookies.makeCookie`, `makeCookieUnsafe`, `set`, `setUnsafe`, `setAll` and `setAllUnsafe`, and `HttpServerResponse.setCookie`, `setCookieUnsafe`, `setCookies` and `setCookiesUnsafe`. Effect writes `Secure` and `HttpOnly` only when they are passed.
- **Compiled Bun services (README):** The build flag, test and type-check scripts, Dockerfile and image smoke test for programs built with `bun compile`.

### Changed
- **`http-client` pick under `style: "effect"`:** bound Effect `HttpClient` once with `HttpClient.timeout` in the Layer that provides it. `FetchHttpClient` adds no timeout, and `NodeHttpClient`'s undici client waits up to an hour for response headers. No lint rule: a client is often bounded in one file and used in another, so no single file shows whether it is bounded.
- **`@effect/tsgo` 0.79.0:** 160 diagnostics, all decided. The two new ones, `optionMatchBooleanToPredicate` and `optionMatchToCombinator`, stay off as taste. 0.79.0 also stops `missingPipeableSignature` from flagging Effect UI components.
- **Effect diagnostics:** The default `allowedUnstableApis` adds `effect/http-api`, `@effect/platform-node`, `@effect/platform-bun` and `@effect/platform-browser`. `effect/http` does not cover `effect/http-api`.
- **Rule messages name no schema library:** `no-type-predicates` and `tanstack-start-server-fn-validator` point to the package's schema library.
- **`passwords` pick:** `@node-rs/argon2` comes first, on Node and Bun. At OWASP's settings it ran 2.1x as fast as `Bun.password` and 1.6x as fast as Node's `crypto.argon2`, which returns raw bytes with no `verify`. The built-ins remain the choice where native add-ons are not allowed.

### Fixed
- **`prefer-zod-validate` message:** It said `z.compile()` throws `EvalError` on Cloudflare Workers and under a strict CSP. zod 4.6.7 hands back the schema on its runtime parser there, so the call buys nothing; only `{ strict: true }` throws, with `ZodCompileUnsupportedError`. A test now runs `z.compile()` under `--disallow-code-generation-from-strings` and checks the message against what it does.
- **The `sql` pick's advice:** It said to set the pool's TLS "on". In drizzle-orm 1.0.0-rc.6, `ssl: true` and `"require"` encrypt without checking the certificate (`rejectUnauthorized: false`), so the advice now names `ssl: "verify-full"`.
- **`require-secure-cookie-flags`:** No longer flags Effect's `Cookies.setCookie(cookies, cookie)` and `setAllCookie`. They store a finished `Cookie`, whose flags were checked where `makeCookie` built it.
- **Slow regexes in the kit's own rules:** 18 regexes in 13 files could take quadratic time on crafted text in the code being linted. On `"SET a ="` followed by 4,000 spaces, a `no-raw-sql-sinks` regex took 12 s, growing with the cube of the length; it now takes 0.2 ms on 40,000. Three others took 640 to 760 ms on 40,000 characters and now take 0.2 ms. The kit now lints itself with `eslint-plugin-regexp`.

## 0.2.2

### Fixed
- **`no-redacted-value`:** Stopped reporting non-computed member, key and type names that match a `Redacted` alias (`Config.Redacted("API_KEY")`, `Schema.Redacted(Schema.String)`, `{ Redacted: 1 }`, class members, interface/type-literal members, enum members) when `Redacted` is imported as a value, while still flagging bare, computed, and shorthand uses of the alias (#142).

## 0.2.1

### Added
- **Bundled package skills (`skills/`):** The published `coding-kit` npm tarball now ships `skills/adopt-coding-kit/SKILL.md` and `skills/kit-feedback/SKILL.md` (generated at build time from repo-root `skills/` so there is one source of truth), enabling native package-manager skill discovery (e.g. `pnpm` 12).
- **Opt-in onboarding feedback loop:** Added an opt-in feedback-loop step, pasteable `AGENTS.md` one-liner (with anonymization and maintainer sign-off before GitHub writes), and `atlases/` pointer to `skills/adopt-coding-kit/SKILL.md`, `README.md`, and `packages/coding-kit/README.md`.
- **Cloudflare Workers `scheduler.wait()` detection (`no-real-time-wait-in-tests`):** Flags `scheduler.wait()` (including `globalThis`/`self`, const aliases, and destructuring) even when `vi.useFakeTimers()` is active, while respecting lexical shadowing.

### Fixed
- **`no-raw-sql-sinks`:** Anchored standalone SQL template detection to statement start (allowing leading SQL comments, `(`, `EXPLAIN`, and `BEGIN;`/`SET ...;` prefixes) and skipped direct `new *Error(...)`, allowlisted test titles, and `expect`/`expect.soft` messages, eliminating false positives on plain English error and assertion strings while preserving full SQLi sink checks (including `const`-held and wrapped templates).
- **`no-sensitive-output`:** Exempted inline token bodies passed directly to Cache API `.put(key, new Response(token, ...))` (`cache`, `*Cache`, `caches.default`, `caches.open()`), while keeping `wholeEnv`, `envSecret`, `wholeRequest`, `errorResponse`, returned responses, and non-cache `.put` sinks (`R2`/`KV`/HTTP) strictly enforced.
- **`no-plain-secret-compare`:** Exempted curated non-secret status/outcome literals (`matched`, `expired`, `missing`, `valid`, `invalid`, `revoked`, `not_found`, etc.) without exempting weak/default credentials (`default`, `guest`, `anonymous`, `none`, `admin`, `hunter2`); added optional `allowLiterals` guarded by `checkEffectiveConfig` (forbidden in root config or un-reasoned/catch-all overrides).
- **`effect-error-channel`:** Allowed explicit `Effect.succeed(undefined)` recovery inside `Effect.catchTag` and `Effect.catchTags` while continuing to flag `Effect.void`, `Effect.succeed()`, `Effect.succeed(void 0)`, and broad `catchAll`/`catch` error swallowing.
- **`no-dynamic-member-write` / `isAllowedRelativePath`:** Resolved `allowPaths` against both `context.cwd` and the nearest workspace root (`pnpm-workspace.yaml` / `.git`) via `path.relative` + `realpathSync`, rejecting `..` traversal and paths outside the workspace root; added catch-all `allowPaths` guard in `checkEffectiveConfig`.

## 0.2.0

### Breaking Changes
- **Single TypeScript style (`effect`):** Removed the `plain` style layer. Effect 4 (core + `HttpClient`, paired with React 19, TanStack Start/Query, Zod 4/`zod/mini`, Drizzle 1.0, and Hono 5) is the single TypeScript architecture. Effect custom rules activate automatically on files importing `"effect"` or `"effect/*"`, keeping config files and UI components zero-friction. Migration: replace `"plain"` / `plain` in `layers` with `"effect"` / `effect` (or drop it on UI/CLI configs).
- **Reason-enforced config exceptions (K4):** `defineCodingKitConfig()` now requires every entry in `overrides` to come from `override({ files, rules, reason })`, `domainPurity()`, or `boundaries()` (typed as `ReasonedOverride`), and refuses top-level `rules` or custom layer overrides that change a rule configured by `coding-kit`. Migration: wrap raw overrides in `override({ files, rules, reason })` and move kit-rule changes out of `rules` into `override()`.
- **Ambient local-time deprecations moved to opt-in preset:** `coding-kit/tsconfig/base.json` no longer sets `"files": ["./local-time.d.ts"]` (which previously shadowed implicit project discovery when consumers omitted `"include"`). Consumers that want deprecated ambient `Date` local-time method warnings should extend or include `coding-kit/tsconfig/local-time.json`.

### Added
- **Multi-scope config composition & effective-config verification:**
  - `defineCodingKitConfig()` now supports `scopes` (`CodingKitScope[]`) for multi-app/monorepo configs, customizable `paths` (`tests`, `config`, `schemaBoundary`, `dom`), and preserves `settings` (serializing declared override reasons into `settings["coding-kit"].exceptions`).
  - Exported `checkEffectiveConfig()`, `LOCKED_KIT_RULES`, and `OPT_IN_KIT_RULES` so CI can validate `oxlint --print-config` output and catch any weakening of locked rules or unreasoned exceptions.
- **Generated Effect compiler preset (`coding-kit/tsconfig/effect.json`):** Generated directly from `effectPluginConfig(["effect", "service"])` at build time so `effect-tsgo tsrs --noEmit` enforces Effect diagnostics (`floatingEffect`, `returnEffectInGen`, `globalFetchInEffect`, `unstableApiUsage`, etc.) out of the box.
- **57 new zero-dependency custom Oxlint AST rules** (77 total) backed by a shared `const`/alias resolver (`resolveConstExpr`, `createModuleImportTracker`):
  - `coding-kit/disable-needs-reason` (`base`, always) — requires meaningful `-- <reason>` on single-line lint disables (rejects placeholder/repeated filler), refuses file-wide disables, locks critical security/data-integrity rules against inline suppression, and supports opt-in `disallowNonDirectiveComments`.
  - `coding-kit/no-invisible-characters` (`base`, always) — blocks Trojan Source BiDi controls, Hangul fillers (`U+3164`), zero-width chars, Unicode Tag block, stacked variation selectors, and joiners/variation selectors inside identifiers.
  - `coding-kit/no-confusable-identifiers` (`base`, always) — blocks mixed-script Latin/Cyrillic/Greek and IPA/Latin-extended homoglyph identifiers.
  - `coding-kit/no-case-mismatched-compare` (`base`, always) — catches `.toLowerCase()` compared to uppercase literals (and `.toUpperCase()` to lowercase).
  - `coding-kit/no-decimal-file-mode` (`base`, always) — requires octal literals (`0o755`, `0o600`) for `node:fs` permission modes.
  - `coding-kit/no-write-only-collection` (`base`, always) — catches local arrays, Sets, and Maps that are mutated but never read, returned, or passed.
  - `coding-kit/no-constant-lookup` (`base`, always) — catches `.includes({})`/`.indexOf([])` reference-identity traps and `.length < 0` / `indexOf() >= -1` constant comparisons.
  - `coding-kit/no-unconditional-self-recursion` (`base`, always) — catches guaranteed infinite self-recursion with no base case.
  - `coding-kit/no-tls-verify-off` (`base`, always) — blocks `rejectUnauthorized: false` (including const/`!1`), `NODE_TLS_REJECT_UNAUTHORIZED="0"`, and no-op `checkServerIdentity`.
  - `coding-kit/no-shell-exec` (`base`, always) — blocks `child_process.exec`/`execSync`, enabled `shell:` options, and `spawn("sh", ["-c", dynamic])` / `/usr/bin/env sh -c` across imports, `createRequire`, `import =`, destructured aliases, indirect calls, and const-held options/argv.
  - `coding-kit/bounded-decompress` (`base`, always) — requires finite `maxOutputLength` on `node:zlib` buffer decompression, bounded `{ out }` on `fflate`, and downstream byte-limiting `TransformStream` on `new DecompressionStream()`.
  - `coding-kit/no-weak-crypto` (`base`, always) — bans MD5/SHA-1 (including `pbkdf2`/`createSign`/`subtle.digest`), ECB/DES/RC4, `createCipher`, and static/zero IVs (including `subtle.encrypt`).
  - `coding-kit/no-leaked-interval` (`base`, prod-only) — requires storing, returning, or `.unref()`-ing `setInterval()` handles.
  - `coding-kit/no-type-predicates` (`base`, prod-only) — disallows `x is T` and `asserts x is T` outside configured boundary paths (`allowPaths`), with opt-in `disallowIsHelpers: true`.
  - `coding-kit/no-unguarded-throwing-builtin` (`base`, prod-only) — requires `JSON.parse`, `decodeURIComponent`, `atob`, and `BigInt` inside `try/catch` or `Effect.try`/`Effect.tryPromise`.
  - `coding-kit/try-holds-only-io` (`base`/`effect`, always) — disallows schema `.parse()`/`Schema.decode*` and nested `Effect.run*()` inside `Effect.tryPromise({ try })` (including aliased `Effect` imports).
  - `coding-kit/drizzle-sql-traps` (`service`/`node`/`workers`, always) — rejects Drizzle `and(...list)` and `or(...list)` spreads without a fixed non-spread predicate.
  - `coding-kit/require-select-columns` (`service`/`node`/`workers`, prod-only) — requires explicit literal columns on Drizzle `.select()`, `.selectDistinct()`, `.selectDistinctOn()`, and relational `db.query.<table>.findMany()`/`findFirst()`.
  - `coding-kit/fetch-body-consumed` (`service`/`node`/`workers`, prod-only) — requires consuming or cancelling awaited `fetch` response bodies (including inline `(await fetch(u)).status`, excluding `HEAD`).
  - `coding-kit/no-dynamic-member-write` (`browser`/`react`/`webApp`, prod-only) — disallows computed `obj[key] = value` writes outside allowlisted DOM paths.
  - `coding-kit/no-static-element-id` (`react`, prod-only) — disallows static literal `id="..."` props in JSX; use `useId()`.
  - `coding-kit/no-pending-disabled` (`react`, prod-only) — disallows binding JSX `disabled` to pending/loading state.
  - `coding-kit/no-leaky-test-globals` (`base`, tests-only) — requires `vi.stubEnv`/`vi.stubGlobal` instead of mutating `process.env`/`globalThis`/`window`.
  - `coding-kit/slow-test-reason` (`base`, tests-only) — requires a >=10-char reason on `test.slow()` and disallows `test.setTimeout()`.
  - `coding-kit/safe-telemetry-keys` (`service`/`node`/`workers`/`effect`, prod-only) — blocks high-cardinality/PII keys on metrics, spans, and Effect `Metric.withAttributes`.
  - `coding-kit/shutdown-handles-sigterm` (`node` + `service`, prod-only) — requires a `SIGTERM` handler whenever a Node service listens for `SIGINT`.
  - `coding-kit/require-secure-cookie-flags` (`service`/`node`/`workers`, prod-only) — requires `HttpOnly`, `Secure`, and `SameSite` on `Set-Cookie` headers, `setCookie()`, `res.cookie()`, and `cookies().set()` (allowing CSRF double-submit when both `secure: true` and `sameSite: "Lax" | "Strict"` are set).
  - `coding-kit/no-sensitive-output` (`service`/`node`/`workers`, prod-only) — blocks emitting whole `env`, whole `req`, `req.headers`, env secrets, caught error internals (`catch (e)` / `String(e)`), or credentials into logs, `Console.log`, or HTTP responses (including `HttpServerResponse.json`), while exempting non-secret pagination tokens (`nextPageToken`, `cursorToken`).
  - `coding-kit/throw-route-answers` (`tanstackStart`, prod-only) — catches discarded `notFound()`/`redirect()` calls by default, with opt-in `requireThrow: true`.
  - `coding-kit/design-system-footguns` (`webApp`, prod-only) — bans `transition-all`, `h-screen`/`min-h-screen`/`max-h-screen`, and `overflow-x-hidden` (with opt-in logical RTL and numeric z-index checks).
  - `coding-kit/require-readable-spacing` (opt-in, autofixable, CRLF-safe) — requires blank lines after imports and around major declarations (`function`, `class`, `interface`, `enum`, large multiline constants/types) while keeping consecutive single-line constants, types, and function-body statements tightly grouped.
  - `coding-kit/import-boundaries` (automatic when using `domainPurity()`, `coreOnlyImports()`, or `boundaries()`) — composes overlapping architectural import policies additively via a linear-time matcher without clobbering `scopes`'s `eslint/no-restricted-imports` bans.
  - `coding-kit/no-boolean-sort-comparator` (`base`, always) — catches `.sort()`/`.toSorted()` comparators returning booleans (`a > b`).
  - `coding-kit/no-identical-branches` (`base`, always) — catches identical `if`/`else` and ternary branches.
  - `coding-kit/prefer-zod-validate` (`base`, prod-only) — prefers Zod 4.6 `.validate()`/`.validateAsync()` over `.safeParse().success`, flags deprecated Zod v3 1-arg `z.record`, `z.string().email()`/`uuid()`/`url()`, and `z.nativeEnum`, and blocks `z.compile()` (`unsafe-eval`) in the `workers` layer via `{ disallowCompile: true }`.
  - `coding-kit/no-mocked-api-in-journeys` (`base`, tests-only, E2E files) — blocks `page.route()`/`context.route()` mocking first-party APIs in E2E journey tests.
  - `coding-kit/drizzle-no-legacy-v0-api` (`service`/`node`/`workers`, always) — flags removed Drizzle `relations()` (`defineRelations`) and deprecated `.enableRLS()` (`pgTable.withRLS`).
  - `coding-kit/hono-security-and-rpc` (`service`/`node`/`workers`, prod-only) — blocks `cors({ origin: "*", credentials: true })`, `onError` handlers missing `HTTPException`, and removed Hono v4 runtime adapter imports (`hono/cloudflare-pages`, `hono/cloudflare-workers`, `hono/bun`, `hono/deno`, `hono/vercel`).
  - `coding-kit/effect-no-legacy-v3` (`base`/`effect`, always) — flags `ServiceMap.Service`, `Context.Tag`, `Effect.Tag`, `Cause.failureOption`, and `Effect.catchAll` in Effect v4 codebases.
  - `coding-kit/react-no-leaked-render`, `coding-kit/use-tanstack-query-stable-client`, `coding-kit/no-tanstack-query-void-query-fn` (`react`, prod-only) — prevents JSX `{count && <Comp />}` zero-leaks and TanStack Query client/queryFn footguns.
  - `coding-kit/create-route-property-order` & `coding-kit/tanstack-start-server-fn-validator` (`tanstackStart`, prod-only) — enforces TanStack Router property order (TS 7 compatible) and Start v1 `.validator(...)` on `createServerFn`.
  - `coding-kit/require-image-dimensions` (`webApp`, prod-only) — requires `width`/`height` or `aspect-*`/`size-*` on `<img>` and rejects `loading="lazy"` + `fetchPriority="high"`.
  - 13 configurable opt-in rules shipped in `coding-kit/plugin`: `no-redacted-value`, `no-append-only-writes`, `database-clock`, `schema-table-exports`, `deep-module-boundaries`, `no-style-assertions`, `no-inline-styles`, `no-raw-colors`, `no-arbitrary-values`, `require-openapi-routes`, `zod-schema-name`, `prefer-lookup-object`, and `require-route-security-test`.
- **Opt-in architectural boundary helpers:** `domainPurity()`, `boundaries()`, and `coreOnlyImports()` exported from `"coding-kit"`.
- **Configurable Effect unstable API allowlist:** `DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS` (`["effect/http", "effect/observability"]`) and `EffectPluginConfigOptions` on `effectPluginConfig()`.

### Changed
- **Hardened existing security & Effect rules:**
  - `coding-kit/no-plain-secret-compare` now catches Bearer template literals, `+` concatenation, and `req.headers.get("authorization")` / `c.req.header(...)` comparisons.
  - `coding-kit/safe-redirect` now catches TanStack bare `redirect({ href })`, untrusted `new URL(path, userBase)` bases, and const-folded targets.
  - `coding-kit/no-raw-sql-sinks` now catches `+`/`.concat()`/const-held SQL in query sinks, non-`sql` tagged templates (`dedent`, `String.raw`), and aliased sinks.
  - `coding-kit/drizzle-write-needs-where` now rejects `.where(undefined)`/`.where(null)` and resolves const-held query builders.
  - `coding-kit/drizzle-no-outer-db-in-tx` now catches `db.run`/`all`/`get`/`values`/`with` and passing outer `db` into helper calls inside `.transaction()`.
  - `coding-kit/env-only-in-config` now catches `import { env } from "node:process" | "cloudflare:workers"`, destructured `const { env } = process`, and Workers `c.env.*_SECRET` reads while auto-exempting `*.config.*` and `{ ...process.env }`.
  - `coding-kit/effect-error-channel` now catches bare `Effect.ignore`, `Effect.promise(() => db.select()...)`, and `Promise.all`/`Promise.allSettled`/`Promise.race` inside Effect modules, while allowing sequential cursor-pagination `while` loops.
  - `coding-kit/no-redacted-value` now supports Effect 4 `Redacted.wipeUnsafe` and blocks `Schema.encode*(Schema.RedactedFromValue(...))`.
  - `coding-kit/structured-logs` now accepts `{ allowConsole: true }` (`cli` layer) and `{ allowStructuredConsole: true }` (`workers` layer) and flags raw secrets (`password`, `token`, `jwt`, `bearer`, `apiKey`, `authorization`, `cookie`) and `req.headers`.
  - `coding-kit/require-fetch-deadline` now resolves const `init` objects, tracks `fetch` aliases, rejects `signal: null`/`undefined`, respects spread ordering, and ignores locally shadowed `fetch`.
  - `coding-kit/no-real-time-wait-in-tests` now respects `vi.useFakeTimers()`, permits timeout-budget methods (`test.setTimeout()`, `socket.setTimeout()`), and catches aliased/namespace imports from `node:timers/promises`.
  - `coding-kit/no-module-state` now allows `ReadonlySet`/`ReadonlyMap`/`ReadonlyArray` and private non-mutated lookup constants.
  - `coding-kit/no-dynamic-regexp` now permits `RegExp.escape()` and static `const` patterns.
  - `coding-kit/react-effect-discipline` now allows ref-sync-only `useEffect(() => { ref.current = cb; })` without deps.
- **Balanced `TEST_FILES` matching:** Matches `**/*.{test,spec}.*`, `**/__tests__/**`, `**/tests/**`, `**/test-utils/**`, and `**/e2e/**` so both co-located tests and dedicated `tests/` folders work seamlessly with `paths.tests` validation.
- **Tsconfig presets:** Added `"allowImportingTsExtensions": true` to `base.json`, `"isolatedModules": true` to `browser.json` and `tanstack-start.json`, and removed hardcoded `"types": ["./worker-configuration.d.ts"]` from `workers.json`.
- **Peer range & runtime guards:** Updated `peerDependencies.tsrs` to `>=7.1.0 <8`, banned `Promise.allKeyed` / `Promise.allSettledKeyed` in `base` until Node/workerd implement them at runtime, and optimized `coding-kit/plugin` with Oxlint's native `createOnce` + `before()` fast-skip hooks.
- Enabled `unicorn/no-abusive-eslint-disable`, Stylelint `report*Disables`, `html-validate` `no-unused-disable`, and `@effect/tsgo` `globalFetchInEffect` + `unstableApiUsage`.
- Added `bundler`, `mikro-orm`, and `ts-jest` import bans to `picks.ts` so every `pick.packages` entry is enforced mechanically.

## 0.1.1

- Initial published release with composable Oxlint, Oxfmt, Stylelint, html-validate, Knip, TypeScript tsconfig presets, and 20 custom Oxlint rules.
