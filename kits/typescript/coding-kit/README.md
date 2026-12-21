<div align="center">
<img src="https://raw.githubusercontent.com/WolfieLeader/coding-kit/main/.github/assets/coding-kit-banner.svg" align="center" alt="coding-kit banner" />

<h1 align="center">coding-kit</h1>

<p align="center">
  Opinionated, composable lint, format, typecheck, and custom Oxlint plugin configs<br/>
  for TypeScript, HTML, and CSS — built for humans and coding agents.
</p>

<a href="https://opensource.org/licenses/MIT" rel="nofollow"><img src="https://img.shields.io/github/license/WolfieLeader/coding-kit?color=DC343B" alt="License"></a>
<a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/v/coding-kit?color=0078D4" alt="npm version"></a>
<a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/dt/coding-kit.svg?color=03C03C" alt="npm downloads"></a>
<a href="https://github.com/WolfieLeader/coding-kit" rel="nofollow"><img src="https://img.shields.io/github/stars/WolfieLeader/coding-kit" alt="stars"></a>

</div>

## Highlights ✨

- **Zero runtime dependencies** — pure ESM presets and dependency-free AST rules
- **One root import** — import every config helper directly from `"coding-kit"`; only `"coding-kit/plugin"` and `"coding-kit/tsconfig/*"` exist as tool-resolved subpaths
- **100% explicit rule coverage** — completeness-tested against 843 decided Oxlint rules (889 total with deferred framework plugins), 160 `@effect/tsgo` diagnostics, 154 Stylelint rules, 101 `html-validate` rules, and 13 `eslint-plugin-regexp` rules
- **89 custom Oxlint AST rules** — catches timezone-less dates, missing `fetch` timeouts & manual redirects, unconsumed `fetch` bodies, plain secret comparisons (including `Buffer.compare`/`.equals`), dynamic regexes, `JSON.parse() as T` casts, unguarded throwing builtins, type predicates outside boundaries, Drizzle missing-WHERE/outer-`db`/empty-spread/`SELECT *`/legacy-v0/column-type/append-only/clock/schema-export traps, raw SQL sinks, DOM HTML sinks (`innerHTML`, `insertAdjacentHTML`, `document.write`) fed a dynamic string, weak crypto, insecure cookies, sensitive output leaks (including raw URLs in logs), homoglyph identifiers, unconditional self-recursion, boolean sort comparators, identical branches, Zod 4.6 `.validate()` (classic + `zod/mini`) & schema naming, Hono v5 security/adapters, Effect HTTP server and Effect UI security (credentialed CORS to any origin, per-request web handlers, Bun idle timeout, raw HTML, unredacted secrets in UI state), WebSocket upgrades without an `Origin` check, uncapped or unpinged `ws` servers and Durable Object socket state lost to hibernation, Astro middleware that authorizes by URL path and `astro.config` CSRF or host checks turned off, Effect v4 stale-v3 APIs, TanStack Start/Router/Query footguns, Next.js Server Actions trusting typed input, route answers swallowed by `catch`, request APIs in `"use cache"`, response-header forwarding and unsafe `next.config` literals, secrets under public env prefixes, React leaked-zero renders, `<img>` CLS dimensions, E2E mocked-API traps, additive import boundaries (`domainPurity`/`coreOnlyImports`/`boundaries`), opt-in CRLF-safe readable spacing, module state leaks, Trojan Source Unicode, locked security disables, shell exec, disabled TLS, unbounded zlib/stream decompression, deep-module boundaries, Tailwind design-system rules, and more
- **2 Opengrep taint rules** — follow request input across functions and files to an outbound request's host (SSRF) or a `node:fs` path (path traversal), which a rule that reads one file cannot see
- **Reason-enforced exceptions** — `defineCodingKitConfig()` enforces `override({ files, rules, reason })` and `ignorePatterns: [{ files, reason }]`, records exceptions in `settings["coding-kit"].exceptions`, and ships `checkEffectiveConfig()` to verify `oxlint --print-config`
- **One stack, named keys** — say where code runs (`runtime`), how it is written (`style: "plain" | "effect"`), and what it uses (`frontend`, `framework`, `server`, `schema`); the kit bans every second way. A monorepo lists its `packages` by folder in one root config
- **Prebuilt zod parsers and Effect decoders** — `coding-kit zod-prebuild` and `coding-kit effect-prebuild` write compiled validators to a source file at build time, so they run without `new Function` on Cloudflare Workers and fast in `bun compile` executables
- **Peer version ranges** — tracks the newest stable toolchain releases while letting you install only the optional tools you actually use
- **Vendor-friendly** — use `"coding-kit/plugin"` directly or copy rules together with `src/plugin/ast.ts` into a local plugin

## Installation 📦

Requires Node.js 26 or later (ESM-only). Install the core peers alongside `coding-kit`:

```bash
pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
# or
npm install -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
```

Add optional peers only for the tools you use:

| Layer | Optional peer packages |
| --- | --- |
| **HTML & CSS** | `stylelint`, `stylelint-plugin-use-baseline`, `html-validate` |
| **Dead code** | `knip` |
| **Prebuilt zod parsers** | `zod` 4.6.6+ |
| **Effect** | `effect` 4.2.1+, `@effect/tsgo` |

## Quick Start 🚀

### `oxlint.config.ts`

Always use `defineCodingKitConfig()` as the single entry point, so the rules that depend on more than one key (like SIGTERM handling in a Node service), override reasons, `paths`, `packages`, and `settings["coding-kit"].exceptions` stay active:

```typescript
import { defineCodingKitConfig, override } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["cloudflare-workers"],
  style: "effect",
  server: "hono",
  paths: {
    config: ["src/config.ts"],
    schemaBoundary: ["src/core/schemas/**"],
  },
  ignorePatterns: [{ files: ["src/generated/**"], reason: "protoc output, regenerated by buf generate" }],
  overrides: [
    override({
      files: ["scripts/**/*.ts"],
      rules: { "eslint/no-console": "off" },
      reason: "CLI build scripts print progress to stdout.",
    }),
  ],
});
```

For a monorepo with one root config (`oxlint --disable-nested-config`), list each package by folder:

```typescript
import { defineCodingKitConfig } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["node"],
  style: "effect",
  packages: {
    "apps/api": { runtime: ["cloudflare-workers"], server: "hono" },
    "apps/web": { runtime: ["browser"], framework: "tanstack-start" },
  },
  paths: {
    config: ["apps/api/src/config.ts"],
    schemaBoundary: ["packages/shared/src/schemas/**"],
    dom: ["apps/web/src/core/dom/**"],
  },
});
```

### `tsconfig.json`

Always declare explicit `"include"` globs for your workspace sources. Include `coding-kit/tsconfig/effect.json` and run `pnpm exec effect-tsgo tsrs --noEmit` to activate the 47+ Effect 4 type-aware compiler diagnostics (such as `floatingEffect`):

```json
{
  "extends": [
    "coding-kit/tsconfig/base.json",
    "coding-kit/tsconfig/node.json",
    "coding-kit/tsconfig/effect.json"
  ],
  "include": ["src/**/*.ts", "src/**/*.tsx"]
}
```

### `oxfmt.config.ts`

```typescript
import { oxfmtConfig } from "coding-kit";

export default oxfmtConfig({
  tailwindStylesheet: "src/app.css",
});
```

## Imports 📥

Only **3 entry points** exist — no tool-by-tool subpath guessing:

```typescript
// 1. Everything for JS/TS config files (Oxlint, Oxfmt, Stylelint, html-validate, Knip, plugin)
import {
  defineCodingKitConfig,
  effectPluginConfig,
  htmlValidateConfig,
  knipConfig,
  override,
  oxfmtConfig,
  stylelintConfig,
} from "coding-kit";

// 2. Oxlint JS plugin entrypoint (wired automatically by defineCodingKitConfig(), or register manually)
// jsPlugins: ["coding-kit/plugin"]

// 3. TypeScript JSON bases (for tsconfig.json `extends`)
// "extends": ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/cloudflare-workers.json"]
```

## Stack 🧩

**One rule: say where the code runs and what it uses, and the kit bans every second way.** Each package picks one tool per job, so people and coding agents never keep two schema libraries, two servers or two error models side by side.

| Key | Values | Default | What it does |
| --- | --- | --- | --- |
| `runtime` | `node`, `bun`, `bun-compile`, `cloudflare-workers`, `browser`, `universal` (one or more) | Required in every package | Runtime globals and rules. `bun-compile` includes `bun`. `universal` means standard JavaScript only and stands alone. `cloudflare-workers` and `bun-compile` ban `z.compile()`, Effect's `SchemaJITCompiler` and Drizzle `jit: true`, and Workers ignores `worker-configuration.d.ts` |
| `style` | `effect` (recommended), `plain` | Required at the root; packages inherit it | `effect`: Effect 4 for errors, dependencies, concurrency and resources, plus the Effect rules. `plain`: plain TypeScript, and `effect` is banned |
| `frontend` | `react`, `effect-ui` | None | React 19 with the React Compiler and JSX a11y, or Effect UI (`effect/ui`, experimental), which bans React. Makes the package a web app unless `kind: "library"` |
| `framework` | `tanstack-start`, `nextjs`, `astro` | None | `tanstack-start`: TanStack Start, Router and Query picks and route-tree ignores. `nextjs`: Next.js 16 with the App Router, Next's lint rules, and Server Action and route-answer checks. Both set `frontend: "react"`. `astro`: Astro 7 on `node` or `cloudflare-workers` (add `browser` for islands; `frontend` is optional), zod from `astro/zod`, Actions that declare `input`, env through `astro:env`, and `.astro/` ignored |
| `server` | `hono`, `effect-server` | None | Makes the package a service. Bans the other server and Express, Fastify, Koa, hapi, restify and NestJS |
| `schema` | `zod`, `effect-schema`, `valibot`, `arktype`, `typebox`, `none` | `effect-schema` under `style: "effect"`, else `zod`; packages inherit it | Bans every other schema library |
| `kind` | `service`, `library`, `cli` | Set by `server` (service) | Logging, shutdown, backend and library-stability rules |

Every package also gets `eslint-plugin-regexp`'s checks, with no key: a regex that backtracks on crafted input freezes any runtime (ReDoS).

Some keys imply others, and a key that contradicts them fails when the config loads, naming the package:

- `server: "effect-server"`, `frontend: "effect-ui"` or `schema: "effect-schema"` mean `style: "effect"`.
- `server: "effect-server"` and `frontend: "effect-ui"` mean `schema: "effect-schema"`.
- `framework: "tanstack-start"` and `framework: "nextjs"` mean `frontend: "react"`.
- `framework: "astro"` means `schema: "zod"`, imported from `astro/zod` (Actions and content collections take zod 4 only); `zod`, its subpaths, `astro:schema` and `z` from `astro:content` are banned. It refuses `frontend: "effect-ui"`, `server: "effect-server"`, and runtimes other than `node`, `cloudflare-workers` and `browser`.
- Oxlint lints an `.astro` file's frontmatter and `<script>` blocks, kit rules included, but not its template: `{expressions}` and `set:html` go unchecked. Run `astro check` for types.

### What each pick bans

| Pick | Use | Banned |
| --- | --- | --- |
| `style: "effect"` | `effect`, Effect `HttpClient`, `DateTime`, `Effect.log` | `fp-ts`, `neverthrow`, Effect 3's `@effect/schema` |
| `style: "plain"` | Plain TypeScript, `fetch` with `AbortSignal.timeout`, `Temporal`, a structured logger | `effect`, `effect/*`, `@effect/*` |
| `schema: "zod"` | zod 4.6.6+ (`zod/mini` in web apps) | Effect's `Schema` exports and `effect/Schema*`, `valibot`, `arktype`, `typebox`, `yup`, `joi`, `ajv`, … |
| `schema: "effect-schema"` | `Schema` from `"effect"` | `zod`, `@hono/zod-*`, and the rest above |
| `schema: "valibot"` | Valibot 1.4.2+ | The other schema libraries, their subpaths and their Hono, Drizzle and form adapters |
| `schema: "arktype"` | ArkType 3 (`onUndeclaredKey: "delete"`; `@ark/aot` for Workers and browsers) | The same |
| `schema: "typebox"` | TypeBox 1.x (`typebox`, `typebox/schema`) | The same, plus `@sinclair/typebox` (0.34) and `typebox/compile` |
| `server: "hono"` | Hono 5 (not `hono/quick` or `hono/tiny`) | `effect/http`'s `HttpRouter` and `HttpServer`, `HttpApiBuilder`, the platform HTTP servers |
| `server: "effect-server"` | `HttpApi` served by `HttpApiBuilder` | `hono`, `hono/*`, `@hono/*` |
| `frontend: "react"` | React 19 | `effect/ui` |
| `frontend: "effect-ui"` | `effect/ui` | `react`, `react-dom` |
| `framework: "nextjs"` | The App Router (`next/navigation`, `next/link`), the Metadata API, `next/image`, Turbopack | `next/router`, `next/head`, `next/document`, `next/app` (the Pages Router), `next/legacy/image`, `webpack`, `react-router`, `react-helmet` |
| `framework: "astro"` | `z` from `astro/zod`, `astro:env` | `zod`, `zod/*`, `@zod/mini`, `astro:schema`, `z` from `astro:content`, and the other schema libraries |

A Next.js app runs on the server and in the browser, so it takes both runtimes: `runtime: ["node", "browser"]` (`["bun", "browser"]` on Bun's verified adapter, `["cloudflare-workers", "browser"]` through `@opennextjs/cloudflare`), with `coding-kit/tsconfig/nextjs.json` beside `base.json` and `react.json`. `server: "hono"` or `"effect-server"` fits a Hono app or an Effect `HttpRouter.toWebHandler` mounted in a route handler. Go Route Handlers (`route.go`, `proxy.go`, Next 16.5 `experimental.goRoutes`) are linted by the [Go kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/go/README.md#nextjs-go-routes).

Deep imports count: `effect/Schema` is banned wherever `Schema` from `"effect"` is.

Beyond the bans, each server and frontend brings its own security rule: `hono-security-and-rpc` for Hono, `effect-server-security` for Effect's HTTP server (CORS credentials, per-request web handlers, Bun idle timeout) and `effect-ui-security` for Effect UI (raw HTML, inline event attributes, unredacted secrets in server-rendered state). Every server runtime also gets `websocket-server-security` for WebSocket upgrades on `ws`, Bun, Hono and Workers. Every browser package, and every Astro page's `<script>`, gets `no-raw-html-sinks` for `innerHTML`, `insertAdjacentHTML`, `document.write` and the other DOM APIs that parse a dynamic string as HTML. A full Effect stack, `effect-ui` in the browser and `effect-server` behind it, gets both, as in the monorepo below.

Effect UI is a frontend library, in public preview, that also renders on the server: `HtmlServerVite.plugin` renders pages in `vite dev`, prerenders static routes and can emit a production web handler on `HttpRouter`. A package that serves those pages runs in both places, so it takes both keys:

```typescript
{ runtime: ["node", "browser"], style: "effect", frontend: "effect-ui", server: "effect-server" }
```

### Monorepos

List each package under `packages`, keyed by its folder relative to the config. Each file belongs to its nearest package, so a nested package wins over the one around it. The root's own keys cover only the files outside every package. Packages inherit `style` and `schema` from the root, and never `runtime`; a package that sets its own `style` gets that style's default `schema`. Root `rules` apply to every file and may only add rules the kit does not set; root `overrides` apply where their globs match.

```typescript
export default defineCodingKitConfig({
  runtime: ["node"],
  style: "effect",
  kind: "cli", // scripts/ and other root files
  packages: {
    "apps/api": { runtime: ["bun-compile"], server: "effect-server" },
    "apps/web": { runtime: ["browser"], frontend: "effect-ui" },
    "apps/edge": { runtime: ["cloudflare-workers"], server: "hono", schema: "zod" },
    "packages/codes": { runtime: ["universal"], kind: "library" },
  },
});
```

A package also takes `excludeFiles`, `rules` and `overrides`, with globs relative to its folder. Files in its `excludeFiles` get only the kit's base rules. Giving each workspace package its own `oxlint.config.ts` works too.

### Effect diagnostics

`effectPluginConfig()` takes the same stack, so share one object between the lint config and the TypeScript plugin:

```typescript
import { effectPluginConfig, type CodingKitStack } from "coding-kit";

export const stack = { runtime: ["node"], style: "effect", kind: "library" } satisfies CodingKitStack;
const plugin = effectPluginConfig(stack);
```

## Custom Oxlint Rules 🛡️

89 dependency-free AST rules registered under the `coding-kit` plugin (`coding-kit/plugin`), targeting real bug, security, cross-language (Rust/Clippy, Biome, Go, gosec), and coding-agent failure modes (74 default/scoped + 15 opt-in/helper-driven listed in `OPT_IN_KIT_RULES`):

| Rule | Scope | What it enforces |
| --- | --- | --- |
| `coding-kit/no-local-date-string` | Always | Refuse timezone-less date-time literals and ambiguous `Date` parsing |
| `coding-kit/no-plain-secret-compare` | Always | Require `crypto.timingSafeEqual` for secret, token, and signature comparisons |
| `coding-kit/no-dynamic-regexp` | Prod only | Refuse runtime-constructed `new RegExp(dynamic)`, and `match`, `matchAll` or `search` on a string with a string from input, while allowing `RegExp.escape()` and static consts |
| `coding-kit/safe-redirect` | Always | Refuse unvalidated dynamic redirect targets, `Astro.redirect` and `context.redirect` included |
| `coding-kit/require-catch-binding` | Always | Refuse empty or silently swallowed `catch` blocks |
| `coding-kit/no-junk-drawer-folders` | Always | Refuse imports from vague `/utils`, `/helpers`, `/common`, `/misc` folders |
| `coding-kit/no-json-parse-cast` | Always | Refuse `JSON.parse(...) as T` casts without runtime schema validation or narrowing from `unknown` |
| `coding-kit/disable-needs-reason` | Always | Require `-- <reason>` on every lint disable comment and refuse self-suppression |
| `coding-kit/no-invisible-characters` | Always | Refuse Trojan Source BiDi controls, zero-width chars, and Unicode Tag characters |
| `coding-kit/no-case-mismatched-compare` | Always | Refuse comparing `.toLowerCase()` against uppercase literals (or `.toUpperCase()` against lowercase) |
| `coding-kit/safe-file-mode` | Always | Require octal literals (`0o755`, `0o600`) for `node:fs` permission modes, and refuse `chmod` to a world-writable mode |
| `coding-kit/no-write-only-collection` | Always | Refuse local arrays, Sets, or Maps that are populated but never read, returned, or passed |
| `coding-kit/no-constant-lookup` | Always | Refuse `.includes({})`/`.indexOf([])` reference-identity traps and `.length < 0` / `indexOf() >= -1` constant comparisons |
| `coding-kit/require-fetch-deadline` | Prod only | Require an explicit `signal` on `fetch()` (and `redirect: "error"` or `"manual"` in services), a `signal` on every Upstash `Redis` client (a function at module scope), and `defaultTimeoutMs` on Connect transports |
| `coding-kit/no-module-state` | Prod only | Refuse mutable module-scope state (`let`, mutable `Map`/`Set`, class instances except in browser-only packages, `globalThis` writes); on `cloudflare-workers`, also Postgres, MySQL and Redis clients made at module scope |
| `coding-kit/structured-logs` | Prod only | Require structured fields + static messages, and refuse logging raw secrets or `req.headers` |
| `coding-kit/no-leaked-interval` | Prod only | Require storing/returning or `.unref()`-ing `setInterval()` handles |
| `coding-kit/no-tls-verify-off` | Always | Refuse `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED="0"`, no-op `checkServerIdentity`, and `drizzle-orm/postgres` `ssl: true` or `"require"` (on Node and Bun, also a connection with no `ssl`) |
| `coding-kit/no-shell-exec` | Always | Refuse `child_process.exec`/`execSync`, `shell: true`, and `sh -c` with a dynamic script, including `Bun.spawn` and Bun Shell (`$`) with `{ raw: dynamic }`; use `execFile`/`spawn` with argv arrays |
| `coding-kit/bounded-decompress` | Always | Require finite `maxOutputLength` on `node:zlib` buffer decompression calls (streams need a byte-counting Transform guard), and `readMaxBytes` on Connect servers (default ~4 GiB per message) |
| `coding-kit/no-type-predicates` | Prod only | Refuse `x is T` / `asserts x is T` type predicates outside boundary dirs; parse with a schema instead |
| `coding-kit/no-unguarded-throwing-builtin` | Prod only | Require `JSON.parse`, `decodeURIComponent`, `atob`, and `BigInt` inside `try/catch` or `Effect.try*` |
| `coding-kit/no-unfailable-test` | Tests only | Require at least one assertion per test and refuse constant or restated assertions |
| `coding-kit/no-real-time-wait-in-tests` | Tests only | Refuse `setTimeout`, `waitForTimeout`, `Bun.sleep`, Playwright `waitUntil: "networkidle"`, and one-shot Playwright checks (`isVisible({ timeout })`, `expect(await locator.isVisible())`) in tests |
| `coding-kit/no-leaky-test-globals` | Tests only | Refuse direct `process.env`/`globalThis`/`window` mutation in tests; use `vi.stubEnv`/`vi.stubGlobal`. Playwright's browser callbacks may set page globals |
| `coding-kit/slow-test-reason` | Tests only | Require a >=10-char reason on `test.slow()` and disallow undocumented `test.setTimeout()` |
| `coding-kit/env-only-in-config` | Backend (prod) | Restrict `process.env` / `import.meta.env` / `Bun.env` / `Deno.env` / Workers `c.env.*_SECRET` reads to the config module; with `astro: true` (on under Astro), point to `astro:env`, since Astro writes `import.meta.env` values into the build |
| `coding-kit/drizzle-no-outer-db-in-tx` | Backend | Refuse calling outer `db` inside `db.transaction((tx) => ...)` callbacks instead of `tx` |
| `coding-kit/drizzle-write-needs-where` | Backend | Require `.where(...)` on Drizzle `update` and `delete` chains, with a condition that cannot be `undefined` |
| `coding-kit/drizzle-sql-traps` | Backend | Refuse Drizzle `and(...list)` / `or(...list)` empty-spread traps that silently drop WHERE predicates; with `disallowJit` (on in `cloudflare-workers` and `bun-compile`), flag `jit: true` |
| `coding-kit/require-select-columns` | Backend (prod) | Require an explicit literal column object on Drizzle `.select()` / `.selectDistinct()` / `.selectDistinctOn()` |
| `coding-kit/fetch-body-consumed` | Backend (prod) | Require reading or cancelling every awaited `fetch` response body (except `HEAD`) |
| `coding-kit/no-raw-sql-sinks` | Backend (prod) | Refuse dynamic `sql.raw(...)`/`sql.identifier(...)`, raw string `.execute()`, and interpolated SQL |
| `coding-kit/safe-telemetry-keys` | Backend (prod) | Refuse high-cardinality/PII keys (`user_id`, `email`, `request_id`, `url.full`) on metrics and spans |
| `coding-kit/shutdown-handles-sigterm` | Node or Bun + Service (prod) | Require a `SIGTERM` listener whenever a service listens for `SIGINT`, and refuse `Effect.runFork`/`runPromise` of `Layer.launch(...)`: on `SIGTERM` it exits without running the Layer's finalizers, so use `NodeRuntime.runMain`/`BunRuntime.runMain` |
| `coding-kit/no-blocking-kdf` | Node or Bun + Service (prod) | Refuse `pbkdf2Sync`, `scryptSync`, `argon2Sync`, `@node-rs/argon2` `hashSync`/`verifySync` and `Bun.password.hashSync`/`verifySync` inside functions: with 4 logins at once they stalled the event loop for 34 to 676 ms, and their async forms for under 2 ms |
| `coding-kit/no-cwd-relative-read` | Node or Bun + Service (prod) | Refuse a relative path in `node:fs`, `fs/promises`, `fs-extra` and `Bun.file` reads, also through `path.join`/`path.resolve` and `const`s: it resolves against the start directory, so the service reads another file when started elsewhere. Start from `import.meta.dirname`, or write `process.cwd()` when the start directory is meant |
| `coding-kit/effect-pipe` | Always (Effect files) | Enforce `.pipe(...)` / `Effect.gen` over nested combinators and auto-fix trivial `.pipe()` |
| `coding-kit/effect-error-channel` | Always (Effect files) | Enforce `Data.TaggedError`, inline `Effect.try*` catch mappers, bounded concurrency, no `yield*` per list item (queue, polling and first-match loops pass), no rejecting `Effect.promise`, no unrun Effects |
| `coding-kit/try-holds-only-io` | Always (Effect files) | Keep schema `.parse()` and nested `Effect.run*()` out of `Effect.tryPromise({ try })` |
| `coding-kit/react-effect-discipline` | React | Require deps & resource cleanups on `useEffect`, refuse `fetch` in effects and sync derived-state syncing |
| `coding-kit/no-zoom-lock` | React | Refuse viewport meta tags that disable pinch-to-zoom |
| `coding-kit/no-static-element-id` | React (prod) | Refuse fixed `id="..."` props on DOM elements; use React `useId()`. Link targets (`main`, `section`, headings) keep theirs |
| `coding-kit/no-pending-disabled` | React (prod) | Refuse binding JSX `disabled` to pending/loading state (preserves keyboard focus) |
| `coding-kit/no-dynamic-member-write` | Browser / React (prod) | Refuse computed `obj[key] = val` assignments outside allowlisted DOM modules |
| `coding-kit/no-raw-html-sinks` | Browser / React / Effect UI / Astro (prod) | Refuse a dynamic string in a DOM API that parses HTML: `innerHTML`, `outerHTML` and `srcdoc` (also through `setAttribute`), `insertAdjacentHTML`, `document.write`/`writeln`, `createContextualFragment`, `setHTMLUnsafe` and `parseHTMLUnsafe`. Static strings, `textContent` and the Sanitizer API's `setHTML` pass; the one module that renders HTML through DOMPurify lifts it with `override()`, as with `react/no-danger` |
| `coding-kit/no-confusable-identifiers` | Always | Refuse mixed-script Latin/Cyrillic/Greek homoglyph identifiers |
| `coding-kit/no-unconditional-self-recursion` | Always | Refuse functions whose unconditional entry path calls itself with no base case |
| `coding-kit/no-weak-crypto` | Always | Refuse MD5/SHA-1 hashes (including `Bun.CryptoHasher`, `Bun.MD5`, `Bun.SHA1`), ECB/DES/RC4 ciphers, `createCipher`, static/zero IVs, RSA and DSA keys under 2048 bits, and `minVersion` `TLSv1` or `TLSv1.1` |
| `coding-kit/require-secure-cookie-flags` | Backend (prod) | Require `HttpOnly`, `Secure`, and `SameSite` on `Set-Cookie` headers, `setCookie()` calls, Astro's `Astro.cookies.set` / `context.cookies.set` and Effect's `Cookies.makeCookie`/`set`/`setAll` and `HttpServerResponse.setCookie`/`setCookies` (allows CSRF double-submit with `secure: true` + `sameSite`) |
| `coding-kit/no-sensitive-output` | Backend (prod) | Refuse emitting whole `env`, whole `req`, env secrets, error internals in HTTP responses (including `Bun.serve({ development: true })` without an `error` handler), or credentials |
| `coding-kit/use-tanstack-query-stable-client` | React (prod) | Refuse `new QueryClient()` inside React component render bodies |
| `coding-kit/no-tanstack-query-void-query-fn` | React (prod) | Refuse TanStack Query `queryFn` callbacks returning `undefined` |
| `coding-kit/react-no-leaked-render` | React (prod) | Refuse potentially numeric `{count && <Comp />}` / `{items.length && <Comp />}` expressions that leak `0` into HTML |
| `coding-kit/throw-route-answers` | TanStack Start, Next.js (prod) | Catch discarded TanStack `notFound()` / `redirect()` calls, and TanStack or `next/navigation` route answers (`redirect`, `permanentRedirect`, `notFound`, `forbidden`, `unauthorized`) thrown into a `catch` that neither rethrows nor calls `unstable_rethrow` (opt-in `{ requireThrow: true }` enforces `throw` over `return`) |
| `coding-kit/create-route-property-order` | TanStack Start (prod) | Enforce TanStack Router route option order (`validateSearch` -> `search` -> `loaderDeps` -> `context` -> `beforeLoad` -> `loader` -> `head`) without ESLint |
| `coding-kit/require-server-input-validation` | Backend, TanStack Start, Next.js, Astro (prod) | Validate what clients send to server functions: `.validator(...)` on `createServerFn` reading `data` (and flag the removed pre-1.0 `.inputValidator(...)`), `input` on Astro `defineAction` handlers that read their input, `unknown` or `FormData` parameters on `"use server"` functions (Next.js Server Actions), and `createValidateInterceptor()` on a Connect server whose file sets no `interceptors` and never imports protovalidate |
| `coding-kit/nextjs-security` | Next.js (prod) | Refuse `cookies()`, `headers()` or `connection()` inside a `"use cache"` function (only `connection()` under `"use cache: private"`) and `searchParams` read by a cached page, `NextResponse.next({ headers })`, `export const runtime = "edge"`, and in `next.config.*`: `"null"` in `serverActions.allowedOrigins`, inline SVG pass-through with a policy that lets scripts run, and a literal `exposeTestingApiInProductionBuild: true` |
| `coding-kit/astro-security` | Astro (prod) | Refuse middleware that decides access by matching `url.pathname` (Astro's docs say not to; four advisories bypassed it), `security.checkOrigin: false`, and `security.allowedDomains: [{}]` in `astro.config` |
| `coding-kit/design-system-footguns` | Web App (prod) | Refuse `transition-all`, `h-screen`/`min-h-screen`, `overflow-x-hidden` (opt-in RTL & z-index) |
| `coding-kit/require-image-dimensions` | Web App (prod) | Require `width`/`height` or `aspect-*`/`size-*` on `<img>` and forbid `loading="lazy"` + `fetchPriority="high"` |
| `coding-kit/no-public-env-secret` | Web App (prod) | Refuse reading `NEXT_PUBLIC_*`, `VITE_*` or `PUBLIC_*` variables named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`): the bundler inlines them into browser code |
| `coding-kit/require-readable-spacing` | Opt-in (autofix) | Require blank lines after imports and around major declarations while keeping consecutive single-line constants/types grouped (CRLF-safe) |
| `coding-kit/no-restricted-import-names` | Auto (via the stack) | Ban some of a module's exports (`forwardRef` and `createElement` from `react`, Effect's `Schema` under `schema: "zod"`) where they are read: a named import or re-export, or a member of a namespace or default import, `import()` or `require()`. Oxlint's `importNames` would also reject every `import * as React from "react"` |
| `coding-kit/import-boundaries` | Auto (via helpers) | Enforce additive import restrictions from `domainPurity()`, `coreOnlyImports()`, and `boundaries()` without clobbering `eslint/no-restricted-imports` |
| `coding-kit/no-boolean-sort-comparator` | Always | Refuse `.sort()`/`.toSorted()` comparators returning boolean comparisons (`a > b`) |
| `coding-kit/no-identical-branches` | Always | Refuse `if`/`else` and ternary expressions with identical branches |
| `coding-kit/prefer-zod-validate` | Prod only | Prefer Zod 4.6 `.validate()`/`.validateAsync()` over `.safeParse().success` and flag deprecated Zod v3 helpers; with `disallowCompile` (on in `cloudflare-workers` and `bun-compile`), flag `z.compile()` and `import "zod/compile"` |
| `coding-kit/no-mocked-api-in-journeys` | Tests only (E2E) | Refuse `page.route()`/`context.route()` answering first-party API endpoints with an invented success in E2E journey tests; injected faults and changed copies of a real answer pass |
| `coding-kit/drizzle-no-legacy-v0-api` | Backend | Flag removed Drizzle `relations()` (`defineRelations`) and deprecated `.enableRLS()` (`pgTable.withRLS`) |
| `coding-kit/drizzle-column-types` | Backend | Refuse `timestamp()` without `withTimezone: true` and the 32-bit and 16-bit `integer()`, `smallint()`, `serial()` and `smallserial()` from `drizzle-orm/pg-core`, which squawk otherwise sees only in the generated SQL |
| `coding-kit/hono-security-and-rpc` | Backend (prod) | Block `cors()` that sends credentials to any origin (`"*"`, or a function that echoes the origin), `onError` missing `HTTPException`, validators whose default 400 echoes the request (`sValidator`, `vValidator`, `arktypeValidator`, `hono-openapi`'s `validator`) without a hook, and removed Hono v4 adapters |
| `coding-kit/effect-server-security` | Backend (prod) | Block Effect `cors` with `credentials: true` and any origin, `toWebHandler` built inside `fetch` (Layers rebuilt per request), and `BunHttpServer` without `idleTimeout` (Effect sets 0) |
| `coding-kit/websocket-server-security` | Backend (prod) | Block WebSocket upgrades (`ws`, Bun `server.upgrade`, Hono `upgradeWebSocket`, Workers `WebSocketPair`) in a file that never checks `Origin`, `ws` servers without `maxPayload` (100 MiB default) or a ping heartbeat, and Durable Object sockets kept in `this.*` collections that hibernation empties |
| `coding-kit/effect-ui-security` | Effect UI (prod) | Block `innerHTML`/`outerHTML`/`srcdoc` through `.prop`/`.props`/`.attr`/`.attrs`, inline `on*` attributes, `h.el("script" \| "style")`, password, token and key fields in `Schema.Struct` that are not `Schema.Redacted`, and `@effect/ui-devtools` Layers outside a development flag or a `*.dev.*` entry |
| `coding-kit/effect-no-legacy-v3` | Always (Effect files) | Flag `ServiceMap.Service`, `Context.Tag`, `Effect.Tag`, `Cause.failureOption`, and `Effect.catchAll` in Effect v4 |
| `coding-kit/no-redacted-value` | Opt-in (Effect) | Restrict `Redacted.value()` / `makeEquivalence()` to configured `allowPaths` adapters |
| `coding-kit/no-append-only-writes` | Opt-in (Drizzle) | Refuse `UPDATE`/`DELETE`/`TRUNCATE`/`MERGE`/`onConflictDoUpdate` on configured append-only tables |
| `coding-kit/database-clock` | Opt-in (Drizzle) | Refuse app `new Date()`, tx-start `now()`, and non-creation `.defaultNow()` on DB writes |
| `coding-kit/schema-table-exports` | Opt-in (Drizzle) | Restrict DB schema files to exporting Drizzle table/enum/schema/view/relation definitions and types |
| `coding-kit/deep-module-boundaries` | Opt-in (Architecture) | Import modules only through root entry files; block cross-module test fixtures and `export *` internals |
| `coding-kit/no-style-assertions` | Opt-in (UI Tests) | Refuse asserting Tailwind classes or CSS rules in UI tests |
| `coding-kit/no-inline-styles` | Opt-in (Design System) | Allow only `--*` CSS custom properties and `style` passthrough in JSX `style` props |
| `coding-kit/no-raw-colors` | Opt-in (Design System) | Refuse raw Tailwind palette colors and hex/rgb/hsl/oklch values in favor of semantic tokens |
| `coding-kit/no-arbitrary-values` | Opt-in (Design System) | Refuse arbitrary Tailwind bracket values (`w-[347px]`) while permitting `var(--*)`/`--spacing()` |
| `coding-kit/require-openapi-routes` | Opt-in (Hono OpenAPI) | Require `createRoute()` + `c.req.valid()` + `request.body.required: true` on Hono OpenAPI routes |
| `coding-kit/zod-schema-name` | Opt-in (Zod) | Enforce `zPascalCase` naming on Zod schema declarations |
| `coding-kit/prefer-lookup-object` | Opt-in (Style) | Suggest replacing long repetitive literal-mapping `if`/`switch` chains with a `const` lookup table |
| `coding-kit/require-route-security-test` | Opt-in (Security) | Require a matching `.security.test.ts` file for every route module under a configured `routesDir` |

Opt-in architectural boundary helpers exported from `"coding-kit"`:

```ts
import { boundaries, coreOnlyImports, defineCodingKitConfig, domainPurity } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["node"],
  style: "effect",
  server: "hono",
  overrides: [
    domainPurity({ files: ["src/domain/**/*.ts"], extraBannedImports: ["^drizzle-orm"] }),
    coreOnlyImports({ files: ["src/**/*.ts"], excludeFiles: ["src/core/**"] }),
    ...boundaries([{ files: ["src/features/billing/**/*.ts"], disallow: ["^\\.\\./auth/internal/"] }]),
  ],
});
```

## Opengrep Taint Rules 🔍

The Oxlint rules read one file at a time. `opengrep/request-input.yaml` holds two [Opengrep](https://github.com/opengrep/opengrep) taint rules that follow request input through functions and files to the call that misuses it. Request input is Hono's `c.req`, what an Effect `HttpApi` handler receives, a TanStack Start server function's `data`, and a `req` or `request`: a web `Request` (Next.js, Astro, Workers, Bun) or `node:http`'s `req.url`.

| Rule | Reports | Passes |
| --- | --- | --- |
| `coding-kit.ssrf` | The input decides where `fetch`, `WebSocket`, `EventSource` or Effect's `HttpClient` connects | A written-out origin or first path segment, `encodeURIComponent`, a check of `url.hostname`, or a helper named like `safeUrl` |
| `coding-kit.path-traversal` | The input reaches a `node:fs` path, `Bun.file` or `Bun.write` | `path.basename`, a `p.startsWith(root)` check, or a helper named like `resolveInside` |

Install Opengrep with the kit's [pinned installers](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/tools/README.md), then scan:

```sh
opengrep scan --config node_modules/coding-kit/opengrep --enable-interfile --no-rewrite-rule-ids --error .
```

Opengrep skips `test/` and `tests/` folders unless a `.semgrepignore` says otherwise. A false positive takes `// nosemgrep: coding-kit.ssrf -- reason` at the end of its line. The repository template's [`verify.ts`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/verify/verify.ts) runs these rules on changed files, and across the whole repository with `--full`; the [`security.yml`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/github-actions/templates/security.yml) workflow template runs them in CI.

## Companion Configs 📖

### TypeScript Bases (`coding-kit/tsconfig/*`)

Compose strict TypeScript 7 (`tsrs`) configs via array `extends`:

| Preset | Includes |
| --- | --- |
| `base.json` | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `erasableSyntaxOnly` |
| `effect.json` | Generated `@effect/language-service` plugin config (run with `effect-tsgo tsrs --noEmit`) |
| `local-time.json` | Opt-in ambient `@deprecated` overloads for local-time `Date`/`Intl`/`Temporal` APIs (pair with explicit `"include"`) |
| `node.json` | Node 26 `nodenext` resolution & types |
| `bun.json` | Bun 1.5 types (`@types/bun`), on `base.json`'s `module: preserve` bundler resolution |
| `cloudflare-workers.json` | Cloudflare Workers `esnext` runtime settings (declare your own generated types path in consumer `tsconfig.json`) |
| `browser.json` | DOM + `esnext` + `isolatedModules` browser bundle settings |
| `react.json` | React 19 `react-jsx` |
| `tanstack-start.json` | TanStack Start bundler settings (`isolatedModules: true`, `verbatimModuleSyntax: false`) |
| `nextjs.json` | Next.js DOM `lib` and the `next` editor plugin, with no Vite types; `base.json` and `react.json` already meet what `next build` requires (`module: preserve`, `jsx: react-jsx`), and Next leaves an extending tsconfig alone. Include `next-env.d.ts` and `.next/types/**/*.ts` |
| `library.json` | `isolatedDeclarations`, declaration emit, strict public API checks |

### Stylelint, html-validate, Knip & Effect

```typescript
// stylelint.config.mjs
import { stylelintConfig } from "coding-kit";

export default stylelintConfig({
  baseline: "widely",
  tailwind: true,
  logical: true,
  motion: true,
});
```

```typescript
// .htmlvalidate.mjs
import { htmlValidateConfig } from "coding-kit";

export default htmlValidateConfig();
```

```typescript
// knip.config.ts
import { knipConfig } from "coding-kit";

export default knipConfig();
```

```typescript
// Generate @effect/language-service plugin config from decided diagnostics
import { effectPluginConfig } from "coding-kit";

const plugin = effectPluginConfig({ runtime: ["node"], style: "effect", server: "effect-server" });
```

## Prebuilt zod parsers ⚡

`z.compile()` builds a fast parser with `new Function`. Cloudflare Workers and a strict CSP refuse that, and a `bun compile` executable interprets it instead of compiling it ahead of time. `coding-kit zod-prebuild` runs zod's compiler at build time and writes the parsers to a source file, so they ship as ordinary code.

| Validating 100,000 records (Bun 1.5.0, macOS) | `bun run` | `bun compile` |
| --- | ---: | ---: |
| zod's default parser | 27 ms | 50 ms |
| `z.compile()` | 2.8 ms | 17 ms |
| Prebuilt by `coding-kit zod-prebuild` | 2.7 ms | 3.3 ms |

Source: [Bun AOT trial](https://github.com/WolfieLeader/coding-kit/blob/main/atlases/bun/aot-trial.md).

```bash
# Writes src/schemas.zod.gen.js and src/schemas.zod.gen.d.ts from every zod schema src/schemas.ts exports
pnpm exec coding-kit zod-prebuild src/schemas.ts --out src/schemas.zod.gen.js
# In CI: exit 1 when the files no longer match the schemas or the installed zod
pnpm exec coding-kit zod-prebuild src/schemas.ts --out src/schemas.zod.gen.js --check
```

Import the schemas from the generated file. Each export is a copy of your schema with the prebuilt parser attached through zod's `z.withParser()`, and keeps its type:

```typescript
import { User } from "./schemas.zod.gen.js";

const user = User.parse(body);
```

- Prebuilt: objects, arrays, tuples, records, unions, discriminated unions, intersections, enums, literals, numbers, dates, and string checks and formats (length, regex, `z.email()`, `z.url()`, `z.uuid()`, `z.iso.datetime()`).
- Prebuilt with your functions: `.refine()`, `z.custom()`, `z.instanceof()`, `.trim()`, `.toLowerCase()`, `.overwrite()`, `.catch()`, `z.lazy()` and a nested `z.coerce` field. The generated parser calls the schema's own function or field through the schemas module, so nothing is copied.
- Kept on zod's parser, with the reason in the file and in the command's output: a schema that uses a function zod builds while compiling (`.default()`, `.prefault()`, `.transform()`, `z.preprocess()`, `.superRefine()`, `z.stringbool()`), an async `.refine()`, a top-level `z.coerce`, or that refers to itself. This applies to each exported schema as a whole: one such field keeps the whole object on zod's parser.
- The schemas module must build the same schemas wherever it loads. The generated parser is the one for the schemas as the build saw them, so a schema that changes with an environment variable keeps the build's version.
- The command loads the schemas module with Node 26, so its relative imports need their file extensions (`./user.ts`). It reads no getter, so it runs none of the module's callbacks.
- The default lint and format configs ignore `*.zod.gen.js` and `*.zod.gen.d.ts`.
- Run it again after you change a schema or upgrade zod; the file records the zod version it was built with.

## Prebuilt Effect decoders ⚡

Effect's `SchemaJITCompiler` builds decoders with `new Function`, so Workers and a strict `bun compile` executable fall back to Effect's interpreter. `coding-kit effect-prebuild` writes the decoders Effect's `SchemaAOTCompiler` generates to a source file at build time, and the file installs them when it loads.

| Decoding 100,000 records, `new Function` refused | Node 26 | `bun compile` |
| --- | ---: | ---: |
| Effect's interpreter | 24 ms | 21 ms |
| Prebuilt by `coding-kit effect-prebuild` | 7.1 ms | 7.2 ms |

```bash
# Writes src/schemas.effect.gen.js and .d.ts from every schema src/schemas.ts exports
pnpm exec coding-kit effect-prebuild src/schemas.ts --out src/schemas.effect.gen.js
# In CI: exit 1 when the files no longer match the schemas or the installed effect
pnpm exec coding-kit effect-prebuild src/schemas.ts --out src/schemas.effect.gen.js --check
```

Import the schemas from the generated file. It re-exports them unchanged, after installing their decoders for decoding, encoding, `Schema.is` and `make`:

```typescript
import { Schema } from "effect";
import { User } from "./schemas.effect.gen.js";

const decodeUser = Schema.decodeUnknownSync(User);
```

- Build parsers such as `Schema.decodeUnknownSync(User)` in modules that import from the generated file. A parser built before the file loads, such as one in the schemas module itself, keeps Effect's interpreter.
- Effect marks `SchemaAOTCompiler` unstable. Run the command again after you change a schema or upgrade effect; the file records the effect version it was built with.
- The default lint and format configs ignore `*.effect.gen.js` and `*.effect.gen.d.ts`, and `cloudflare-workers` and `bun-compile` ban importing `SchemaJITCompiler`.

## Compiled Bun services 🥟

`runtime: ["bun-compile"]` is for programs built with `bun compile`. Three steps keep the build, the tests and production the same program:

1. **Build with `--disallow-code-generation-from-strings=strict`.** Only the code inside the executable runs, and a library that tries `new Function` takes its plain-code path, which the executable compiles ahead of time. Drizzle's `/postgres` client decoded rows 3.5x faster that way.
2. **Test under the same flag, compiled.** A library that needs code built from strings then fails in CI, not in production.
3. **Start the image in CI the way production runs it.** A missing system library shows only at start: on distroless `base`, `@node-rs/argon2` exits with `libgcc_s.so.1: cannot open shared object file`.

```json
{
  "scripts": {
    "typecheck": "tsrs --noEmit && bun check --aot src/server.ts",
    "test": "bun test --aot --disallow-code-generation-from-strings=strict"
  }
}
```

`pnpm verify` runs both scripts. `bun check --aot` reports every error `bun compile` would, without building. Tests that import from `"vitest"` run unchanged under `bun test`. If you prebuild zod parsers or Effect decoders, add their `--check` commands from the sections above.

| Copy | What it does |
| --- | --- |
| [`kits/docker/templates/bun.Dockerfile`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/docker/templates/bun.Dockerfile) | Installs with pnpm, builds the executable with the flag, and ships it alone on distroless `cc` as user `65532` |
| [`kits/github-actions/templates/image.yml`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/github-actions/templates/image.yml) | Builds the image, fails on vulnerabilities its distribution has fixed, starts it read-only with no Linux capabilities, waits for its health route, and fuzzes its OpenAPI operations; on `main` it pushes the image and signs its build provenance |

For a CPU-bound Effect program, also measure `bun compile --no-aot`: on Bun 1.5.0, Effect programs ran 1.3x to 2x slower compiled ahead of time.

Source: [Bun dependency survey](https://github.com/WolfieLeader/coding-kit/blob/main/atlases/bun/dependencies.md).

## Type Exports 🏷️

```typescript
import type {
  AllOxlintDecisions,
  BuiltinOxlintPlugin,
  CodingKitConfigOptions,
  CodingKitPackage,
  CodingKitPlugin,
  CodingKitStack,
  EffectDiagnosticDecision,
  EffectLanguageServicePluginConfig,
  HtmlValidateConfigOptions,
  OverrideInput,
  OxfmtConfigOptions,
  RuleDecision,
  RuleModule,
  StylelintConfigOptions,
} from "coding-kit";
```

## Contributions 🤝

See [STACK.md](./STACK.md) for the complete recommended TypeScript stack (Effect, Hono, React 19, TanStack Start & Query, Drizzle + PG 18/19, Valkey, queues, Kafka/NATS, and Vitest/Playwright testing).

- Open an [issue](https://github.com/WolfieLeader/coding-kit/issues) or feature request
- Submit a PR to improve a preset, rule, or decision
- Star the repo if you find it useful

**Help improve `coding-kit` (optional, zero telemetry):** this package bundles the `coding-kit` skill (`skills/coding-kit/SKILL.md`) for native package-manager skill discovery (for example `pnpm` 12). Add this one-liner to your repo's `AGENTS.md` to close the feedback loop (always anonymize and ask a maintainer before posting):

```markdown
- When `coding-kit` reports a false positive or misses a universal bug or check, remove every private name, path and secret, and draft an anonymized issue or red-first PR for `WolfieLeader/coding-kit` (ask a maintainer before posting).
```

<div align="center">
<br/>

**⚒️ Crafted carefully by [WolfieLeader](https://github.com/WolfieLeader)**

*This project is licensed under the [MIT License](https://opensource.org/licenses/MIT).*

***Thank you!***

</div>
