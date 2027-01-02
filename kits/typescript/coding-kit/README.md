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
- **One root import** — import every config helper directly from `"coding-kit"`; `"coding-kit/plugin"` and `"coding-kit/tsconfig/*"` exist for the tools that load them, `"coding-kit/architecture"` for a boundary test, and `"coding-kit/vite-plus"` for Vite+ repos
- **100% explicit rule coverage** — completeness-tested against 889 decided Oxlint rules, 162 `@effect/tsgo` diagnostics, 154 Stylelint rules, 101 `html-validate` rules, and 13 `eslint-plugin-regexp` rules
- **103 custom Oxlint AST rules** — each stops a bug, a leak or a security hole that upstream rules miss, and [has a page](docs/rules/README.md) with a bad and a good example: security, Hono, Effect, React, TanStack, Next.js, Astro, Vue, Nuxt, Svelte, SvelteKit, React Native, Drizzle, Zod, tests and core TypeScript
- **3 Opengrep taint rules** — follow request input across functions and files to an outbound request's host (SSRF), a `node:fs` path (path traversal) or the text of a query (SQL injection), which a rule that reads one file cannot see
- **Reason-enforced exceptions** — `defineCodingKitConfig()` enforces `override({ files, rules, reason })` and `ignorePatterns: [{ files, reason }]`, records exceptions in `settings["coding-kit"].exceptions`, and ships `checkEffectiveConfig()` to verify `oxlint --print-config`
- **One stack, named keys** — say where code runs (`runtime`), how it is written (`style: "plain" | "effect"`), and what it uses (`frontend`, `framework`, `server`, `schema`); the kit bans every second way. A monorepo lists its `packages` by folder in one root config
- **Prebuilt zod parsers and Effect decoders** — `coding-kit zod-prebuild` and `coding-kit effect-prebuild` write compiled validators to a source file at build time, so they run without `new Function` on Cloudflare Workers and fast in `bun compile` executables
- **A ratchet for old code** — `coding-kit ratchet-diff` fails when a branch adds suppressions, `TODO`s or a linter's findings to the files that it touches, and `--shadow` tries a stricter rule without stopping anyone
- **Pull request size** — `coding-kit pr-stats` counts code, tests and docs from git, so nobody has to trust a number that was written by hand
- **Peer version ranges** — tracks the newest stable toolchain releases while letting you install only the optional tools you actually use
- **Vendor-friendly** — use `"coding-kit/plugin"` directly or copy rules together with `src/plugin/ast.ts` into a local plugin

## Installation 📦

Requires Node.js 26 or later (ESM-only). Install the core peers alongside `coding-kit`:

```bash
pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
# or
npm install -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
```

Add these only for what you use:

| Layer | Packages |
| --- | --- |
| **HTML & CSS** | `stylelint`, `stylelint-plugin-use-baseline`, `html-validate` |
| **`tsconfig/node.json`** | `@types/node` |
| **Dead code** | `knip` |
| **[Module boundaries](#module-boundaries)** | `oxc-parser` 0.162.x (the one that Knip 6 uses), `oxc-resolver` 11.25+ |
| **Prebuilt zod parsers** | `zod` 4.6.6+ |
| **Effect** | `effect` 4.2.1+, `@effect/tsgo` |

**Coming from 0.2?** `layers` and `scopes` are gone. Name your stack with `runtime`, `style`, `server` and the other [stack keys](#stack-); the [0.3.0 changelog](./CHANGELOG.md#030) maps each old setting to its new one.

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

An `override()` or an ignore is permanent unless you give it an end. With `expires`, `defineCodingKitConfig()` throws from the day after that date, and names the files, the rules, the issue and what it waited for. `expires` needs `issue` and `deleteWhen` beside it:

```typescript
override({
  files: ["src/legacy-client.ts"],
  rules: { "typescript/no-explicit-any": "off" },
  reason: "The v1 client has no types.",
  expires: "2027-01-20", // the last day it holds, in UTC, at most 30 days ahead
  issue: "#42", // or owner/repo#42, or an https:// link
  deleteWhen: "Remove once the v1 client is gone",
});
```

A disable comment ends the same way: `-- expires: 2027-01-20 (#42) remove once the v1 client is gone` ([`disable-needs-reason`](docs/rules/disable-needs-reason.md)).

For a monorepo with one root config (`oxlint --disable-nested-config`), list each package by folder:

```typescript
import { defineCodingKitConfig } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["node"],
  style: "effect",
  packages: {
    "apps/api": { runtime: ["cloudflare-workers"], server: "hono" },
    "apps/web": { runtime: ["node", "browser"], framework: "tanstack-start" },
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

With `style: "plain"`, leave out `effect.json` and run `pnpm exec tsrs --noEmit`.

### `oxfmt.config.ts`

```typescript
import { oxfmtConfig } from "coding-kit";

export default oxfmtConfig({
  tailwindStylesheet: "src/app.css", // only with Tailwind
});
```

### Run them

```bash
pnpm exec tsrs --noEmit
pnpm exec oxlint --type-aware
pnpm exec oxfmt --check .
# For coding-agent loops (one-line summary + concise findings):
pnpm exec oxlint --type-aware --format agent
```

`defineCodingKitConfig({ …, typeCheck: true })` makes Oxlint report the TypeScript compiler's own errors as well. It is off by default, because `tsrs --noEmit` already reports them.

## Imports 📥

Only **5 entry points** exist — no tool-by-tool subpath guessing:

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

// 4. The import policy of a module boundary test
import { checkArchitecture } from "coding-kit/architecture";

// 5. Vite+ unified config (vite.config.ts -> { lint, fmt } with zero vite-plus runtime dep)
import { defineVitePlusCodingKit } from "coding-kit/vite-plus";
```

With Vite+, one `vite.config.ts` holds both the lint and the format settings. There `typeCheck` is on, because `vp check` reports the TypeScript compiler's errors only with it. Set `typeCheck: false` when you run `tsrs` by itself:

```typescript
import { defineVitePlusCodingKit } from "coding-kit/vite-plus";
import { defineConfig } from "vite-plus";

export default defineConfig(defineVitePlusCodingKit({ lint: { runtime: ["node"], style: "plain" } }));
```

`vp build` reads that file too, so an exception that is past its `expires` doesn't throw there, and an old release still builds. `defineVitePlusCodingKit()` leaves the exception out instead: `vp check` reports what it hid, and `checkEffectiveConfig()` names the exception. `defineCodingKitConfig()` throws in every file, so keep it out of `vite.config.ts`.

## Stack 🧩

**One rule: say where the code runs and what it uses, and the kit bans every second way.** Each package picks one tool per job, so people and coding agents never keep two schema libraries, two servers or two error models side by side.

| Key | Values | Default | What it does |
| --- | --- | --- | --- |
| `runtime` | `node`, `bun`, `bun-compile`, `cloudflare-workers`, `browser`, `react-native`, `universal` (one or more) | Required in every package | Runtime globals and rules. `bun-compile` includes `bun`. `universal` means standard JavaScript only and stands alone. `cloudflare-workers` and `bun-compile` ban `z.compile()`, Effect's `SchemaJITCompiler` and Drizzle `jit: true`, and Workers ignores `worker-configuration.d.ts`. `react-native` is code on a phone: no DOM or Node, and the React Native rules |
| `style` | `effect` (recommended), `plain` | Required at the root; packages inherit it | `effect`: Effect 4 for errors, dependencies, concurrency and resources, plus the Effect rules. `plain`: plain TypeScript, and `effect` is banned |
| `frontend` | `react`, `effect-ui`, `vue`, `svelte` | None | React 19 with the React Compiler and JSX a11y, Effect UI (`effect/ui`, experimental), Vue 3 with Oxlint's Vue rules, or Svelte 5 with runes. Each bans the others. Makes the package a web app unless `kind: "library"` |
| `framework` | `tanstack-start`, `nextjs`, `astro`, `nuxt`, `sveltekit`, `expo` | None | `tanstack-start`: TanStack Start, Router and Query picks and route-tree ignores. `nextjs`: Next.js 16 with the App Router, Next's lint rules, and Server Action and route-answer checks. Both set `frontend: "react"`. `astro`: Astro 7 on `node` or `cloudflare-workers` (add `browser` for islands; `frontend` is optional), zod from `astro/zod`, Actions that declare `input`, env through `astro:env`, and `.astro/` ignored. `nuxt`: Nuxt 4 with checks on route middleware, cached routes and server state; sets `frontend: "vue"`. `sveltekit`: SvelteKit 3 with checks on `handle`, `load`, remote functions and the CSRF setting; sets `frontend: "svelte"`. `expo`: Expo with Expo Router on `react-native` (add `browser` when the app also ships to the web, and a server runtime for API routes); it sets `frontend: "react"` and ignores `.expo/` |
| `nativeModules` | `expo`, `nitro`, `turbo` | None | How the package writes its own native modules, on `react-native`: the Expo Modules API, Nitro Modules or Turbo Modules. Bans the other two and the legacy bridge. Leave it out when you only install native libraries |
| `server` | `hono`, `effect-server` | None | Makes the package a service. Bans the other server and Express, Fastify, Koa, hapi, restify and NestJS |
| `schema` | `zod`, `effect-schema`, `valibot`, `arktype`, `typebox`, `none` | `effect-schema` under `style: "effect"`, else `zod`; packages inherit it | Bans every other schema library |
| `kind` | `service`, `library`, `cli` | Set by `server` (service) | Logging, shutdown, backend and library-stability rules |

Every package also gets `eslint-plugin-regexp`'s checks, with no key: a regex that backtracks on crafted input freezes any runtime (ReDoS). `regexp/no-super-linear-move` is off in tests and scripts.

Some keys imply others, and a key that contradicts them fails when the config loads, naming the package:

- `server: "effect-server"`, `frontend: "effect-ui"` or `schema: "effect-schema"` mean `style: "effect"`.
- `server: "effect-server"` and `frontend: "effect-ui"` mean `schema: "effect-schema"`.
- `framework: "tanstack-start"`, `framework: "nextjs"` and `framework: "expo"` mean `frontend: "react"`, `"nuxt"` means `"vue"`, and `"sveltekit"` means `"svelte"`.
- `framework: "expo"` and `nativeModules` need `runtime: "react-native"`, and no other framework runs on it.
- `framework: "astro"` means `schema: "zod"`, imported from `astro/zod` (Actions and content collections take zod 4 only); `zod`, its subpaths, `astro:schema` and `z` from `astro:content` are banned. It refuses `frontend: "effect-ui"`, `server: "effect-server"`, and runtimes other than `node`, `cloudflare-workers` and `browser`.
- Oxlint lints an `.astro` file's frontmatter and `<script>` blocks, kit rules included, but not its template: `{expressions}` and `set:html` go unchecked. Run `astro check` for types.
- It reads `.vue` and `.svelte` files the same way: every `<script>` block, and no markup. `v-html` and `{@html}` go unchecked, and so do accessibility mistakes that `svelte-check` warns about.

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
| `frontend: "vue"` | Vue 3, Pinia | `vuex`, and the other UI libraries |
| `frontend: "svelte"` | Svelte 5 runes, callback props | `createEventDispatcher`, `beforeUpdate`, `afterUpdate`, `svelte/legacy`, and the other UI libraries |
| `framework: "sveltekit"` | `$app/env`, `$app/state`, `Response.json()` | `$env/*`, `$app/stores`, `$app/environment`, `json` from `@sveltejs/kit` |
| `framework: "nextjs"` | The App Router (`next/navigation`, `next/link`), the Metadata API, `next/image`, Turbopack | `next/router`, `next/head`, `next/document`, `next/app` (the Pages Router), `next/legacy/image`, `webpack`, `react-router`, `react-helmet` |
| `framework: "astro"` | `z` from `astro/zod`, `astro:env` | `zod`, `zod/*`, `@zod/mini`, `astro:schema`, `z` from `astro:content`, and the other schema libraries |

A Next.js app runs on the server and in the browser, so it takes both runtimes: `runtime: ["node", "browser"]` (`["bun", "browser"]` on Bun's verified adapter, `["cloudflare-workers", "browser"]` through `@opennextjs/cloudflare`), with `coding-kit/tsconfig/nextjs.json` beside `base.json` and `react.json`. `server: "hono"` or `"effect-server"` fits a Hono app or an Effect `HttpRouter.toWebHandler` mounted in a route handler. Go Route Handlers (`route.go`, `proxy.go`, Next 16.5 `experimental.goRoutes`) are linted by the [Go kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/go/README.md#nextjs-go-routes).

A Nuxt or SvelteKit app runs in both places too: `runtime: ["node", "browser"]`.

- **Nuxt** writes its own tsconfigs, so there is no preset for it. Run `nuxt typecheck`, which runs `vue-tsc` and so needs TypeScript 6 too ([`vue.json`](#typescript-bases-coding-kittsconfig)).
- **SvelteKit** has `$app/tsconfig`. List it last: `"extends": ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/browser.json", "$app/tsconfig"]`. A `types` after it breaks `$app/env/private`.
- **Types in `.svelte` files** need a second file, `tsconfig.svelte.json`: `{ "extends": ["./tsconfig.json", "coding-kit/tsconfig/svelte.json"] }`, with `@sveltejs/ts-content-mapper` installed. Run `tsrs --noEmit --runExternalCode -p tsconfig.svelte.json`, or `svelte-check --tsconfig tsconfig.svelte.json`, which also checks the markup's accessibility. In `tsconfig.json` itself, that preset stops `oxlint --type-aware` from checking anything.

Deep imports count: `effect/Schema` is banned wherever `Schema` from `"effect"` is.

Beyond the bans, each server and frontend brings its own security rule: `hono-security-and-rpc` for Hono, `effect-server-security` for Effect's HTTP server (CORS credentials, per-request web handlers, Bun idle timeout) and `effect-ui-security` for Effect UI (raw HTML, inline event attributes, unredacted secrets in server-rendered state). Nuxt gets `nuxt-security`, SvelteKit `sveltekit-security`, and every Svelte package `svelte-runes`. Every server runtime also gets `websocket-server-security` for WebSocket upgrades on `ws`, Bun, Hono and Workers. Every browser package, and every Astro page's `<script>`, gets `no-raw-html-sinks` for `innerHTML`, `insertAdjacentHTML`, `document.write` and the other DOM APIs that parse a dynamic string as HTML. A full Effect stack, `effect-ui` in the browser and `effect-server` behind it, gets both, as in the monorepo below.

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

103 dependency-free AST rules registered under the `coding-kit` plugin (`coding-kit/plugin`), targeting real bug, security, cross-language (Rust/Clippy, Biome, Go, gosec), and coding-agent failure modes (86 default/scoped + 17 opt-in/helper-driven listed in `OPT_IN_KIT_RULES`).

**[Every rule has a page](docs/rules/README.md): why it is there, a bad example and a good one.** The tests run each example. When a report says `coding-kit(no-shell-exec)`, open `docs/rules/no-shell-exec.md`, also in `node_modules/coding-kit`.

- **By stack:** [core TypeScript](docs/rules/README.md#core-typescript), [security](docs/rules/README.md#security), [services](docs/rules/README.md#services), [Hono](docs/rules/README.md#hono), [Effect](docs/rules/README.md#effect), [Effect UI](docs/rules/README.md#effect-ui), [React](docs/rules/README.md#react), [TanStack](docs/rules/README.md#tanstack), [Next.js](docs/rules/README.md#nextjs), [Astro](docs/rules/README.md#astro), [Vue and Nuxt](docs/rules/README.md#vue--nuxt), [Svelte and SvelteKit](docs/rules/README.md#svelte--sveltekit), [React Native](docs/rules/README.md#react-native), [Drizzle](docs/rules/README.md#drizzle), [Zod](docs/rules/README.md#zod), [design system](docs/rules/README.md#design-system), [tests](docs/rules/README.md#tests) and [architecture](docs/rules/README.md#architecture).
- **The rules of Oxlint, Effect, Stylelint and `html-validate`:** [one list per tool](docs/rules/README.md#rules-of-other-tools) says which are on, where and why. Each name opens that rule's own docs.
- **Prod only:** off in test files. `paths.tests` names yours, when they aren't `*.test.*`, `*.spec.*` or in a `tests`, `__tests__`, `__mocks__`, `e2e`, `e2e-tests`, `playwright` or `test-utils` folder.
- **Scripts:** `scripts`, `script`, `bench`, `benchmarks` and `examples` at the root and in a package, `apps/scripts`, and `.github/scripts` get no rule about code that serves people: logs, deadlines, state between requests, what a stranger can send, how a regex grows with a long text (`regexp/no-super-linear-move`), the config module. Neither does what stands in for a real service: `fake-server.ts`, `mail.mock.ts`, `__fixtures__`. The rules on secrets in the code, SQL, shells and TLS stay on. `paths.scripts` names more folders. `checkEffectiveConfig()` refuses a whole package there, such as `apps/backend/**`, unless a folder in its path says what it is: `packages/scripts/**`, `tools/**`. A site for people, such as `apps/docs/**` or `apps/playground/**`, is no such folder.
- **A rule asks for proof.** It reports what this file shows, and stays silent when another file decides, so a report is worth reading. [What each rule reports on 7 public repositories](https://github.com/WolfieLeader/coding-kit/blob/main/corpus/SCORES.md) says how often it is right.

### Module boundaries

`checkArchitecture()` holds one line: **a module imports another only through an edge that says why.** Write it as a test, and `vitest run` holds it:

```ts
// test/architecture.test.ts
import { checkArchitecture } from "coding-kit/architecture";
import { expect, it } from "vitest";

it("keeps the modules apart", () => {
  expect(
    checkArchitecture({
      modules: ["src/features/*"], // each folder is a module
      roots: ["src/main.ts", "src/routes", "test"], // these may import every module
      edges: [{ from: "src/features/orders", to: "src/features/billing", why: "An order holds funds first." }],
    }),
  ).toStrictEqual([]);
});
```

- **It follows an import to its file:** a `tsconfig.json` path, a longer relative path, a type import, `import()`, `require()` and a workspace package all count as what they reach. An alias that it can't follow is reported, and so is a file that it can't read.
- **Shared code** (neither a module nor a root) imports no module. Through it, every module would reach that one.
- **A module is imported through its `index.ts`**, or through a path that its package's `exports` offers. `entries` names other files, and `entries: []` opens them all.
- **Nothing goes stale:** an edge that nothing uses and a folder that matches nothing are reported.
- **Install** `oxc-parser` and `oxc-resolver` beside the kit: `pnpm add -D -E oxc-parser@0.165.1 oxc-resolver@11.25.1`. It reads 2,500 files in under a second.

The Go kit's [`architecture_test.go`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/go/templates/architecture/architecture_test.go.tmpl) holds the same policy with the same words.

### Banned imports

Helpers from `"coding-kit"` that ban packages and globals in some folders. They read the text of an import, so use them for package names, and `checkArchitecture()` for folders:

```ts
import { coreOnlyImports, defineCodingKitConfig, domainPurity } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["node"],
  style: "effect",
  server: "hono",
  overrides: [
    domainPurity({ files: ["src/domain/**/*.ts"], extraBannedImports: ["^drizzle-orm"] }),
    coreOnlyImports({ files: ["src/**/*.ts"], excludeFiles: ["src/core/**"] }),
  ],
});
```

- **`domainPurity()` keeps a folder the same on each run:** no `node:*`, `bun:*` or `cloudflare:*`, no `fetch`, `process` or timers, no clock (`new Date()`, `Date.now()`, `performance.now()`), and no random values (`Math.random()`, `crypto.randomUUID()`), also through `globalThis`. `allowDate` and `allowMathRandom` allow the last two.
- **A ban stays on:** `checkEffectiveConfig()` refuses an override that turns these rules off, or drops one of the root's bans, without a `reason`.

## Opengrep Taint Rules 🔍

The Oxlint rules read one file at a time. `opengrep/request-input.yaml` holds three [Opengrep](https://github.com/opengrep/opengrep) taint rules that follow request input through functions and files to the call that misuses it. Request input is Hono's `c.req`, what an Effect `HttpApi` handler receives, a TanStack Start server function's `data`, the `input` of a tRPC procedure, the arguments of a Next.js Server Action, the context of an Astro endpoint, and a `req` or `request`: Express's and Fastify's `req.query`, `req.params` and `req.body`, a web `Request` (Next.js, Workers, Bun) or `node:http`'s `req.url`. [Bad and good code for each](docs/opengrep.md).

| Rule | Reports | Passes |
| --- | --- | --- |
| `coding-kit.ssrf` | The input decides where `fetch`, `WebSocket`, `EventSource` or Effect's `HttpClient` connects | A written-out origin or first path segment, `encodeURIComponent`, a check of `url.hostname`, or a helper named like `safeUrl` |
| `coding-kit.path-traversal` | The input reaches a `node:fs` path, `Bun.file` or `Bun.write` | `path.basename`, a `p.startsWith(root + path.sep)` check, or a helper named like `resolveInside` |
| `coding-kit.sql-injection` | The input is part of the text that `db.query`, `db.execute`, `sql.raw`, `sql.unsafe` or Prisma's `$queryRawUnsafe` runs | A value beside the text (`$1`, `` sql`… ${id}` ``), `sql.identifier`, and placeholders made from a count (`` ids.map((_, i) => `$${i + 1}`) ``) |

All three also pass input that can't hold an address or a `../`: a number, the key of a fixed table, a value from an allowed list (`if (!ALLOWED.has(x)) return`), a schema such as `z.uuid()` or `z.enum([...])`, or a regex for the whole text, such as `/^[\w-]+$/`.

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
| `browser.json` | DOM + `esnext` + `isolatedModules` browser bundle settings, with Vite's client types. Without Vite, set `"types": []` in your own `compilerOptions` |
| `react.json` | React 19 `react-jsx` |
| `react-native.json` | The `react-native` export condition that Metro resolves with. Put it after `base.json` and `react.json` |
| `tanstack-start.json` | TanStack Start bundler settings (`isolatedModules: true`, `verbatimModuleSyntax: false`) |
| `nextjs.json` | Next.js DOM `lib`, `@types/node` for `process` and `Buffer`, and the `next` editor plugin, with no Vite types; `base.json` and `react.json` already meet what `next build` requires (`module: preserve`, `jsx: react-jsx`), and Next leaves an extending tsconfig alone. Include `next-env.d.ts` and `.next/types/**/*.ts` |
| `vue.json` | Vue's JSX, and `strictTemplates`: `vue-tsc` then reports a component, prop or event that a template misspells. `vue-tsc` 3.4 can't run on TypeScript 7.1: install `typescript` as `npm:@typescript/typescript6@^6` for it. Nuxt sets its own |
| `svelte.json` | The content mapper that lets TypeScript 7.1 read `.svelte` files. Only for [a file of its own](#what-each-pick-bans), never in `tsconfig.json` |
| `library.json` | `isolatedDeclarations`, declaration emit, strict public API checks |

### Stylelint, html-validate, Knip & Effect

```typescript
// stylelint.config.mjs
import { stylelintConfig } from "coding-kit";

export default stylelintConfig({
  baseline: "widely",
  baselineIgnore: { ignoreAtRules: ["view-transition"] }, // optional per-feature Baseline opt-ins
  tailwind: true,
  logical: true,
  motion: true,
});
```

```typescript
// .htmlvalidate.mjs
import { htmlValidateConfig } from "coding-kit";

export default htmlValidateConfig({
  mode: "document", // or "fragment" for htmx/component partials
  htmx: false, // true registers hx-* global attributes; validate server-rendered HTML too
  exceptions: [
    // optional `files` scopes an exception instead of disabling the rule globally
    { rule: "wcag/h37", files: ["templates/email/**/*.html"], reason: "Decorative tracking pixel in transactional email." },
  ],
});
```

`htmlValidateConfig()` bundles 5 zero-dependency `coding-kit/*` rules alongside the 64 enabled upstream rules (from 101 decided): `coding-kit/no-zoom-lock`, `coding-kit/no-positive-tabindex`, `coding-kit/no-target-blank-opener`, `coding-kit/no-javascript-url`, and `coding-kit/no-unsafe-iframe-sandbox`. For server-rendered or htmx apps, run `html-validate` both on fragment templates (`mode: "fragment", htmx: true`) and on rendered full-page HTML (`mode: "document"`) so cross-partial IDs, headings, and doctypes are checked end to end.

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
# In CI: exit 1 when the files no longer match the schemas or the installed zod, 2 when it could not check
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
- With only `zod/mini` schemas, the file imports `zod/mini`, so `zod` doesn't end up in the bundle.
- `validate()` answers no without a second parse where zod says that the parser is certain. `--assert-only` also writes a function for `validate()` that builds no output. The file gets about twice as long, so use it where `validate()` runs often on large input.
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
# In CI: exit 1 when the files no longer match the schemas or the installed effect, 2 when it could not check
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

## Ratchet what a branch adds 📉

A strict rule in an old repository finds hundreds of old problems. `coding-kit ratchet-diff` lets them be, and stops new ones. It counts in the files that a branch touches, now and where the branch started: 3 → 3 and 3 → 2 pass, 3 → 4 and a new file with 1 fail.

```bash
# Suppressions (oxlint-disable, @ts-expect-error, noqa, nolint, #[allow(…)]) and TODO or FIXME markers
pnpm exec coding-kit ratchet-diff --base origin/main
# Each rule of a stricter config, as a trial: it says what it would stop, and exits 0
pnpm exec coding-kit ratchet-diff --shadow --config oxlint.shadow.config.ts \
  --command "oxlint --config=oxlint.shadow.config.ts --format=json"
```

```text
error: src/cart.ts: suppressions 3 -> 4 (+1)
ratchet-diff: suppressions 3 -> 4 (+1) in the files that this branch touches, against origin/main. Fix the code, or turn the rule off for the file in the linter's config and say why there.
```

- **Code can move.** Each count is the sum over the touched files, so a renamed file or one that is split in two passes. It lists what moved. So a file that you delete or clean up also makes room for as many suppressions in another.
- **A comment counts once,** also when a branch adds a rule to it, or makes it turn all of them off.
- **`--command`** runs your linter in the working tree and in a copy of the files where the branch started, without a shell. It reads the JSON of Oxlint, Ruff and golangci-lint, or a map that you print: `{ "src/a.ts": { "no-console": 2 } }`. Name the config files that this branch adds or changes with `--config`, by their path from the root of the repository. Then both runs have the same rules, and a rule that you turn on stops only what is new.
- **Lift the limits of golangci-lint.** It prints only 3 findings with the same text, and 50 of a linter, so 3 → 9 looks like 3 → 3:

  ```bash
  pnpm exec coding-kit ratchet-diff --command "golangci-lint run --max-same-issues=0 --max-issues-per-linter=0 --output.json.path=stdout --show-stats=false ./..."
  ```

- **`--metrics overrides`** counts the rules that an Oxlint, ESLint, Biome or html-validate config turns off. It isn't counted unless you ask, since a config can say why.
- **Not counted:** generated, vendored and minified files, fixtures, and `@ts-expect-error` in a test, which asserts that code doesn't compile. It reads text, and no syntax, so a suppression inside a template string counts.
- **Exit codes:** `1` when a count went up, `2` when it could not compare, also with `--shadow`. `--json` prints the counts. In a GitHub job, what went up is also in the summary of the run.
- **In CI,** copy [`ratchet-diff.yml`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/github-actions/templates/ratchet-diff.yml): one job that stops a pull request, and one that only reports. A repository without npm copies [the same code as a script](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/verify/ratchet-diff.ts).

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

## Pull request size 📏

```bash
# What this branch changed since it left origin/main: paste it into the pull request
pnpm exec coding-kit pr-stats
# Another base and limit, as JSON
pnpm exec coding-kit pr-stats --base origin/develop --max-app-lines 300 --json
```

```markdown
**Size:** `███▓▓▓▓▓░░` █ app +47 / -15 · ▓ tests +90 / -10 · ░ docs +38 / -0 · 5 files

| Area | App | Tests | Docs | Files |
| --- | --- | --- | --- | --- |
| `src/billing` | +45 / -15 | +90 / -10 | 0 | 3 |
| `src/orders` | +2 / -0 | 0 | 0 | 1 |
| `(root)` | 0 | 0 | +38 / -0 | 1 |

**Read:** `src/billing/charge.ts` (+30 / -10), `src/billing/refund.ts` (+15 / -5), `src/orders/list.ts` (+2 / -0)
```

- It reads commits, so commit first. In CI, fetch the base and its history.
- `tests` are test files and what they read, such as fixtures and snapshots. `docs` are Markdown, folders of docs, licenses and lockfiles. Everything else is `app`, also generated code and settings.
- Above 500 added and deleted `app` lines it adds a warning. It ends with 2 when it can't compare, and never fails for the size.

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
  TemporaryException,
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
