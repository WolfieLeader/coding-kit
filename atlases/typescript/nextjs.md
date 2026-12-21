# Next.js 16.5: versions, runtimes, data boundary, advisories, lint

What changed in Next.js 16 that touches config and linting, where Next runs, what its docs say about the server and client boundary, which advisories hit it in 2025 and 2026, and what its lint plugins cover. Facts only, dated 2026-12-20. Read from installed packages, docs and the GitHub advisory API; nothing here was run except `oxlint --rules` and the Go route trial in [Go Route Handlers](#go-route-handlers-165-experimental).

- **Versions:** `npm view <pkg> version time --json` on 2026-12-20.
- **Installed and read:** in a scratch folder (pnpm, `minimumReleaseAge: 1440`, build scripts ignored): `next@16.5.3`, `@next/eslint-plugin-next@16.5.3`, `eslint-config-next@16.5.3`, `@opennextjs/cloudflare@1.21.2`, `react@19.3.1`, `server-only@0.0.1`, `client-only@0.0.1`. Read the docs Next ships in `next/dist/docs/` (756 files; the same tree as nextjs.org/docs), the ESLint plugin source, and `next/dist/lib/typescript/writeConfigurationDefaults.js`.
- **Oxlint:** ran `oxlint@1.98.0 --rules` and read its `configuration_schema.json`.
- **Advisories:** every GitHub advisory for `next` (`gh api /advisories?ecosystem=npm&affects=next`, 84) and the repository's own list (`gh api /repos/vercel/next.js/security-advisories`, 87). Release notes for v16.3.0, v16.5.0, v16.5.2 and v16.5.3.
- **Web pages:** nextjs.org/support-policy, opennext.js.org/cloudflare (and get-started), bun.com/docs/guides/ecosystem/nextjs, hono.dev/docs/getting-started/nextjs, TanStack Query "Advanced Server Rendering", oxc.rs nextjs rule pages.
- **Citations:** doc paths are relative to `next@16.5.3/dist/docs/`; each maps 1:1 to `https://nextjs.org/docs/<path minus .md>`. Earlier Next facts in [layers.md](layers.md), [agents.md](agents.md) and [companies.md](companies.md) are not repeated.

## Versions and support

| Package | Latest (date) | Notes |
| --- | --- | --- |
| `next` | 16.5.3 (2026-12-17) | dist-tags: `canary` 16.6.0-canary.27, `backport` 15.5.31 (2026-12-15), `rc` 16.5.0-rc.6 |
| `@next/eslint-plugin-next`, `eslint-config-next` | 16.5.3 | Released in lockstep with `next` |
| `@opennextjs/cloudflare` | 1.21.2 (modified 2026-12-18) | Peer `next: ">=15.5.31 <16 \|\| >=16.5.2"`, `wrangler: ^4.160.1` |
| `react` | 19.3.1 | `next` peer: `react ^18.2.0 \|\| ^19.0.0` |
| `babel-plugin-react-compiler` | 1.0.0 | Optional peer of `next` |

- 16.x minors: 16.0.0 on 2025-10-22, 16.1.0 on 2025-12-18, 16.2.0 on 2026-03-18, 16.3.0 on 2026-08-03, 16.4.0 on 2026-10-06, 16.5.0 on 2026-12-02. Patches land every 1 to 3 weeks, often as security releases.
- `next` engines: `node >=20.9.0`. The v16 guide: "Node.js 20.9+ … TypeScript 5+ Minimum version now `5.1.0`", browsers "Chrome 111+, Edge 111+, Firefox 111+, Safari 16.4+" (`app/guides/upgrading/version-16.md:94-100`).
- Support policy (nextjs.org/support-policy): "16.x (**Active LTS**)", "15.x (**Maintenance LTS**)". "Maintenance LTS for Next.js 15 has been extended beyond its original end date of Oct. 21, 2026. We'll continue publishing security releases for Next.js 15 through Jan. 31, 2027."
- Fixed floors on 2026-12-20: 16.5.2 (2026-12-15) for 16.x and 15.5.31 for 15.x. The OpenNext peer range matches.

## What changed from 15 to 16

| Topic | Fact | Cite |
| --- | --- | --- |
| Turbopack | "Starting with **Next.js 16**, Turbopack is stable and used by default with `next dev` and `next build`." A custom `webpack` config makes `next build` "**fail** to prevent misconfiguration issues"; opt out with `--webpack`. 16.5.0 notes: "Reland experimental custom webpack support: #99234". | `version-16.md:102-138` |
| Async request APIs | "Starting with **Next.js 16**, synchronous access is fully removed" for `cookies`, `headers`, `draftMode`, `params`, `searchParams`. They return Promises, so TypeScript catches sync use. | `version-16.md:259-271` |
| `middleware` to `proxy` | "The `middleware` filename is deprecated, and has been renamed to `proxy`" (PR #84119, merged 2025-10-09). Proxy "defaults to using the Node.js runtime. The `runtime` config option is not available in Proxy files". "We recommend users avoid relying on Middleware unless no other options exist" (`proxy.md`, "How to Migrate"). | `version-16.md:596`; `app/api-reference/file-conventions/proxy.md:255-257` |
| Edge runtime | `runtime.md`: "**`'edge'`** (deprecated) … The Edge Runtime is deprecated. Remove the `runtime` export from your route files." `next build` logs "The Edge Runtime is deprecated. You can use the "nodejs" runtime instead". Shipped in v16.3.0 ("Deprecate edge runtime: #93369"). With Cache Components on, "remove the `runtime` export, including `runtime = 'nodejs'`". | `dist/build/warn-about-edge-runtime.js:71` |
| React Compiler | "`reactCompiler` … promoted from `experimental` to stable. It is not enabled by default"; needs `babel-plugin-react-compiler`. "Next.js uses a custom SWC optimization that only applies the React Compiler to relevant files". | `version-16.md:375-385`; `app/api-reference/config/next-config-js/reactCompiler.md:12` |
| Cache Components | `experimental.dynamicIO` and `experimental.useCache` are removed; use top-level `cacheComponents: true`, which "is not a rename-only change". New in 16.x: `'use cache: private'`, `'use cache: remote'`, `io()`, `catchError` from `next/error`. | `version-16.md:1253-1297`; `app/api-reference/functions/io.md` |
| Linting | "The `next lint` command has been removed. Use Biome or ESLint directly. `next build` no longer runs linting." The `eslint` key in `next.config` is removed. `eslint-config-next@16` bundles `eslint-plugin-react-hooks` v7 recommended, which "enables additional rules as errors, such as `react-hooks/set-state-in-effect`". | `version-16.md:1133-1165`, `:951-955` |
| Removed and deprecated | Removed: `serverRuntimeConfig` and `publicRuntimeConfig` ("Use environment variables instead"), AMP, the `next/config` and `next/amp` entry points (absent from the 16.5.3 package). Deprecated: `next/legacy/image`, `images.domains`. | — |
| Build Adapters API | `adapterPath` "promoted to a stable, top-level option in 16.2.0". | `version-16.md:1077-1093` |
| Agent files | `agentRules` (16.3.0, on by default): "`next dev` creates or updates this managed block in `AGENTS.md`" between `<!-- BEGIN:nextjs-agent-rules -->` markers; `agentRules: false` removes it. `experimental.agentUpgrade` "uses the `security` policy by default"; `experimental.agentFeedback` "requires Next.js Telemetry to be enabled". | `app/api-reference/config/next-config-js/agentRules.md` |
| tsconfig rewrite | `next dev` and `next build` write defaults into `tsconfig.json`: a suggested `strict: false` when absent (lines 116-117); required `jsx: react-jsx`, `isolatedModules` (skipped when `verbatimModuleSyntax: true`, line 172), and `module` in {preserve (TS ≥5.4), es2020, esnext, commonjs, amd, nodenext, node16}. It bails out entirely: "Bail automatic setup when the user has extended or referenced another config" (lines 239-242). | `dist/lib/typescript/writeConfigurationDefaults.js` |
| Type checking | `typescript.ignoreBuildErrors: true` "skips the type-checking step". `typedRoutes` is stable. TypeScript 7 is supported in `next build`. | `app/api-reference/config/typescript.md:40` |

What the build or TypeScript already refuses: sync `cookies()` and `params` (Promise types); non-async exports from a `"use server"` file (build error "Invalid "use server" Value"); `server-only` imported into a client module (build error); `next lint` and the `eslint` config key (removed); `next/config` and `next/amp` (no longer exported, TS2307).

## Runtimes

| Runtime | Status | Source |
| --- | --- | --- |
| Node 26 | Default runtime; `engines.node >=20.9.0`. | `npm view next engines` |
| Bun 1.5 | Listed as a **verified adapter** beside Vercel ("Verified adapters are open source, run the full Next.js compatibility test suite"). Bun's guide runs `bun --bun next dev/build/start`. | `app/getting-started/deploying.md:80-86`; bun.com/docs/guides/ecosystem/nextjs |
| Cloudflare Workers | Not through Next itself: "Cloudflare and Netlify are working on verified adapters built on the Adapter API." Today: `@opennextjs/cloudflare`, which uses "the Node.js "runtime" from Next.js", needs `nodejs_compat` and a compatibility date ≥ `2024-09-23`, and "The edge runtime is not supported yet". `proxy.ts`: "experimental support since `@opennextjs/cloudflare` 1.20.3". `@cloudflare/next-on-pages` is npm-deprecated: "Please use the OpenNext adapter instead". | `deploying.md:87`; opennext.js.org/cloudflare; opennext.js.org/cloudflare/get-started |
| Browser | Only as `output: 'export'` (static export; Proxy "Static export: No"). | `proxy.md` "Platform support" |
| `bun compile` | No source found for Next in a single-file Bun executable. | — |

## Data boundary: what Next's docs say

From `app/guides/data-security.md` and `app/guides/server-actions.md`, unless a row cites another file.

| Topic | Fact (quoted) | Cite |
| --- | --- | --- |
| Data Access Layer | "For new projects, we recommend creating a dedicated **Data Access Layer (DAL)** … Only run on the server. Perform authorization checks. Return safe, minimal **Data Transfer Objects (DTOs)**." "Secret keys should be stored in environment variables, but only the Data Access Layer should access `process.env`." | `data-security.md`, `server-actions.md` |
| Server Actions are public | "when a Server Action is created and exported, it is reachable via a direct POST request … verify authentication and authorization inside each one." "A page-level authentication check does not extend to the Server Actions defined within it." "Treat every action as an untrusted entry point." | `data-security.md`, `server-actions.md` |
| Action input | "**Validate inputs.** Treat `FormData`, query parameters, and headers as untrusted." "Schema validation (zod or similar) only checks the _shape_ of the input. A well-formed `Item` object can still refer to a row the caller does not own." | `data-security.md`, `server-actions.md` |
| Action output | "Server Action return values are serialized and sent to the client. Only return what the UI needs, not raw database records." | `data-security.md`, `server-actions.md` |
| Proxy is not the auth boundary | "A matcher change or a refactor that moves a Server Function to a different route can silently remove Proxy coverage. Always verify authentication and authorization inside each Server Function rather than relying on Proxy alone" | `proxy.md:251-253` |
| `server-only`, `client-only` | "causing a build error if the module is imported in the client environment. Next.js handles `server-only` imports internally. The contents of these packages from NPM are not used." `client-only` marks browser-only modules. | `app/getting-started/server-and-client-components.md:530-584` |
| Environment variables | "Non-`NEXT_PUBLIC_` environment variables are only available in the Node.js environment"; `NEXT_PUBLIC_` values are inlined at `next build` and "frozen"; "dynamic lookups will _not_ be inlined". | `app/guides/environment-variables.md:177-212` |
| Closures | Captured variables of inline actions are encrypted, but "We don't recommend relying on encryption alone". Multi-instance self-hosting needs a shared `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`. | `data-security.md`, `server-actions.md` |
| CSRF and body size | Actions are POST-only and compare `Origin` to `Host` or `X-Forwarded-Host`; extra hosts go in `experimental.serverActions.allowedOrigins`. Body limit 1 MB by default. | `data-security.md`, `server-actions.md` |
| Side effects in render | "Next.js explicitly prevents setting cookies or triggering cache revalidation within render methods." | `data-security.md`, `server-actions.md` |
| `use cache` | "Cached functions and components **cannot** access runtime APIs like `cookies()`, `headers()`, or `searchParams` … On a dynamically rendered route this surfaces when the route runs, so it can pass `next build` and fail under `next start`" (line 252). "Custom error classes and properties, such as `code` or `status`, are not preserved, so checks like `error instanceof CustomError` fail" (line 240); "return a serializable value, such as `{ ok: false, code: 'NOT_FOUND' }`" (line 244). | `app/api-reference/directives/use-cache.md` |
| `redirect` | "`redirect` throws an error so it should be called **outside** the `try` block"; it "also accepts absolute URLs and can be used to redirect to external links". `notFound`, `redirect`, `permanentRedirect` (and request APIs under PPR) throw internal errors that a `catch` must pass to `unstable_rethrow(err)` "at the top of the catch block". | `app/api-reference/functions/redirect.md:51-56`; `unstable_rethrow.md` |
| Audit list | "Verify that database packages and environment variables are not imported outside the Data Access Layer"; "Folders with brackets are user input. Are params validated?"; "`proxy.ts` and `route.ts`: Have a lot of power." | `data-security.md`, `server-actions.md` |
| Images | Omitting `search` or `pathname` in `remotePatterns` "could allow malicious actors to optimize urls you did not intend"; "Instead of using `dangerouslyAllowSVG`, we recommend using the `unoptimized` prop". | `app/api-reference/components/image.md:537,595,936-948` |

## Security advisories, 2025 and 2026

73 distinct advisories published from 2025-01-01 to 2026-12-15 (14 in 2025, 59 in 2026): 7 critical, 23 high. By summary keyword: cache 20, image 14, middleware or proxy 10, Server Action or Function 10, Server Components or RSC 8, rewrite or redirect 5.

| Date | GHSA / CVE | Severity | What | Code pattern it hits |
| --- | --- | --- | --- | --- |
| 2025-03-21 | GHSA-f82v-jwr5-mffw / CVE-2025-29927 | critical | "Authorization Bypass in Next.js Middleware" via `x-middleware-subrequest` | Auth only in middleware |
| 2025-08-29 | GHSA-4342-x723-ch2f / CVE-2025-57822 | medium | SSRF "when request headers were directly passed into `NextResponse.next()`" | `NextResponse.next({ headers: request.headers })` |
| 2025-12-03 | GHSA-9qr9-h5gf-34mp / CVE-2025-55182 | critical | RCE in the React flight protocol (`react-server-dom-*`) | An unpatched version |
| 2025-12-11 | GHSA-w37m-7fhw-fmv9 / CVE-2025-55183 | medium | Server Function source exposure; "would not expose secrets unless they were hardcoded directly into Server Function code" | Secrets in action source |
| 2026-03-17 | GHSA-mq59-m269-xvcx / CVE-2026-27978 | medium | `origin: null` bypassed Server Action CSRF; workaround "Do not allow `'null'` in `serverActions.allowedOrigins`" | `allowedOrigins: ['null']` |
| 2026-05-11 | GHSA-492v-c6pp-mqqv / CVE-2026-44574; GHSA-267c-6grr-h53f; GHSA-26hh-7cqf-hhc6; GHSA-36qx-fr4f-26g5 | high | Proxy bypasses (param injection, segment prefetch, i18n); workaround "enforce authorization in route or page logic instead of relying solely on middleware" | Auth only in proxy |
| 2026-05-11 | GHSA-gx5p-jg67-6x7h / CVE-2026-44580 | medium | XSS: "do not pass untrusted data into `beforeInteractive` scripts" | Dynamic content in `<Script strategy="beforeInteractive">` |
| 2026-07-22 | GHSA-p9j2-gv94-2wf4 / CVE-2026-64645 | high | SSRF or open redirect when a `rewrites()` or `redirects()` destination "puts a dynamic segment in the hostname" (`https://:tenant.api.example.com`) | `:param` in a destination host |
| 2026-07-22 | GHSA-955p-x3mx-jcvp / CVE-2026-64643 | medium | Action IDs disclosed; "Never assume any authentication claims at the `use cache` or `use server` boundary. Always authenticate within the boundary." | No auth inside the action |
| 2026-07-22 | GHSA-89xv-2m56-2m9x / CVE-2026-64649 | high | SSRF in Server Actions when Host is client-controlled (custom servers) | Custom server without a pinned Host |
| 2026-07-22 | GHSA-4c39-4ccg-62r3 / CVE-2026-64646 | medium | "Unbounded Server Action payload in Edge runtime" | `runtime = 'edge'` |
| 2026-10-22 | GHSA-673q-mjm6-r5xr | critical | RCE: "a `use cache` function that returns multiple typed arrays" | Binary values through `use cache` |
| 2026-10-22; 2026-09-08 | GHSA-2464-fhr4-w9xw; GHSA-2xp9-vwfh-vxw4 | critical | RCE in the Image Optimization API (SVG, AVIF) | Self-hosted `next/image` optimizer |
| 2026-11-19 | GHSA-rhh4-g77r-r9qj / CVE-2026-119349 | medium | Binary arguments to `use cache` "can produce identical cache keys … cross-user disclosure" | `Uint8Array` or `Blob` arguments to `use cache` |
| 2026-11-19 | GHSA-f3mh-rxg3-f5g2 / CVE-2026-119346 | medium | HttpOnly cookie copied into `x-middleware-set-cookie` "on Edge runtime routes" | `runtime = 'edge'` with cookies |
| 2026-11-19 | GHSA-pc58-hwjq-p385 / CVE-2026-119348 | medium | Route handlers that "return a fetched upstream response unchanged" desync behind HTTP/1.1 proxies | `return fetch(upstream)` |
| 2026-12-15 | GHSA-4f2j-f7g9-g3gf / CVE-2026-154798 | high | Credential headers leak when a Server Action redirect chains to a route that redirects off-site | Action `redirect()` to an open-redirect route |
| 2026-12-15 | GHSA-rq6j-fh97-5944 / CVE-2026-154808 | high | "Do not set `distDir` to a location inside `public/`": it exposes the Server Action encryption key | `distDir` under `public/` |
| 2026-12-15 | GHSA-v3w4-h9c5-whmh / CVE-2026-154809 | medium | Proxy authorization bypass "via duplicate query parameters"; "Enforce authorization in the destination route" | Auth in proxy `has` query matchers |

## Lint tooling

| Tool | Fact | Cite |
| --- | --- | --- |
| `@next/eslint-plugin-next@16.5.3` | 22 rules. `recommended` sets 16 to `warn` and 6 to `error` (`inline-script-id`, `no-assign-module-variable`, `no-document-import-in-page`, `no-duplicate-head`, `no-head-import-in-document`, `no-script-component-in-head`); `core-web-vitals` raises `no-html-link-for-pages` and `no-sync-scripts` to `error`. | `dist/index.js:78-105` |
| `eslint-config-next` | Adds `eslint-plugin-react` recommended, `eslint-plugin-react-hooks` v7 recommended, `jsx-a11y` and `import`; `/typescript` adds `typescript-eslint` recommended. | package source |
| Oxlint 1.98.0 `nextjs` plugin | 21 rules, all in Correctness, all `RuleNoConfig`; setting `settings.next.rootDir`. Missing against ESLint: `no-location-assign-relative-destination` (added to Next in PR #92900, 2026-04-19; oxc issue #30210 open). | `oxlint --rules`, `configuration_schema.json` |
| Rule scope | About half the rules target the Pages Router only (`no-document-import-in-page`, `no-head-import-in-document`, `no-duplicate-head`, `no-styled-jsx-in-document`, `no-title-in-document-head`, `no-page-custom-font`, `no-typos` on `getStaticProps`, `no-before-interactive-script-outside-document` "shouldn't fire in `app/`", `no-head-element` "Only lint the <head> element in pages directory"). The only Server Components rule is `no-async-client-component`. | plugin source |
| Gaps | No rule in either plugin covers Server Action input or auth, `server-only`, `NEXT_PUBLIC_`, `use cache`, or `redirect` inside `try`. | plugin source |
| TypeScript plugin | `plugins: [{ name: "next" }]` warns on invalid segment config and covers "Ensuring the `'use client'` directive is used correctly"; editor only. | `app/api-reference/config/typescript.md:65-69` |

## Fit with other libraries

| Library | Fact | Cite |
| --- | --- | --- |
| React 19 and React Compiler | Native: `reactCompiler: true` plus `babel-plugin-react-compiler`. React form actions are Server Actions. | `reactCompiler.md` |
| Routing and head tags | The App Router (`next/navigation`, `next/link`) does the routing; the Metadata API (`metadata`, `generateMetadata`) writes head tags. `next/router` is the Pages Router: "The `useRouter` hook should be imported from `next/navigation` and not `next/router` when using the App Router". | `use-router.md:138` |
| Vite and Vitest | Turbopack builds the app. Next's Vitest guide installs `vitest @vitejs/plugin-react` and notes "Vitest currently does not support" async Server Components; "we recommend using **E2E tests** for `async` components". | `app/guides/testing/vitest.md:9,41` |
| TanStack Query | Supported in the App Router through `HydrationBoundary` ("Server Components & Next.js app router"). | tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr |
| Hono | Hono 5.0.3 mounts in `app/api/[[...route]]/route.ts` with `handle` from `@hono/vercel`. | hono.dev/docs/getting-started/nextjs |
| Effect | `HttpRouter.toWebHandler(layer)` returns `{ handler(request) }` (`effect@4.2.1 src/http/HttpRouter.ts:1585`), usable as a route handler. Typed Effect errors do not survive the `use cache` boundary (see [Data boundary](#data-boundary-what-nexts-docs-say)). | — |
| `effect/ui` | `effect/ui` has no React API ([effect-stack.md](effect-stack.md)); Next renders React. | — |
| Validation | Next names "zod or similar" for action input and ships no validator hook. | `data-security.md`, `server-actions.md` |

## Go Route Handlers (16.5, experimental)

From `app/api-reference/file-conventions/route-go.md`, `proxy-go.md` and `dist/lib/go-sdk.js` in `next@16.5.3`, and the blog post nextjs.org/blog/native-languages-in-nextjs (read 2026-12-20).

| Topic | Fact | Cite |
| --- | --- | --- |
| Setup | `experimental: { goRoutes: true }`, Turbopack only ("Webpack is unsupported"), Go 1.24+ on `PATH` or `TURBOPACK_GO`; `go.mod` with `go 1.21` or newer when the SDK is imported. `next start` runs the compiled executable without Go. | `route-go.md:25,49-51` |
| `go.mod` | `next dev` and `next build` add `require nextjs.org/go v0.0.0` and a directory replacement to `<next>/go`, refreshed "when the installed SDK moves"; "This can update a committed `go.mod` during CI builds." The blog: "keeping editors, linters, and coding agents in sync". | `route-go.md:51-53`; `go-sdk.js:83-90,319-324`; blog line 152 |
| Handlers | Top-level `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` taking `(http.ResponseWriter, *http.Request)` and returning nothing; `HEAD` falls back to `GET`, `OPTIONS` is automatic. | `route-go.md:59-70` |
| Package | "Each route directory is an ordinary Go package, such as `package route`. It cannot be `package main`"; handlers must be in `route.go`; `zz_next_route_*.go` names are reserved. | `route-go.md:130` |
| Folder names | "Brackets, parentheses, and other characters in route directory names do not need to form valid Go import paths: Next.js compiles the route package from a virtual directory". "Direct `go run` and `go test` do not inject the generated wrapper or `ParamValues` helper." | `route-go.md:134` |
| One process | `next build` compiles every route directory into one executable with one main module; package initialization of every route runs at server start; registrations on `http.DefaultServeMux`, `flag` or a global metrics registry "conflict when two routes make the same one". | `route-go.md:136-138` |
| `MaxDuration` | A positive integer literal `const` or `var`; a `time.Duration` type, calls, arithmetic and environment reads are build errors. JS segment config (`dynamic`, `revalidate`, `runtime`) does not apply. | `route-go.md:465-473` |
| Adapters | The platform selects a Go output by `x-matched-path` and "must set `x-matched-path` and remove any value the client sent; otherwise a client could select any Go output". | `route-go.md:483` |
| Limits | No WebSocket upgrades or HTTP trailers; runtime file reads are not traced (use `go:embed`); `next.config` env inlining does not apply; CGO disabled; no Go workspaces, vendoring or cross-compilation; `page.go` and `layout.go` unsupported. | `route-go.md:487-494` |
| `proxy.go` | `package proxy` with `func Proxy(w, r)`; `proxy.Next`, `proxy.Rewrite`, `proxy.WithRequestHeaders` from `nextjs.org/go/proxy`; `var Config = proxy.Config{Matcher: ...}` read statically from `proxy.go` only, literals only. One proxy file per project. A build fails when the project also has Pages Router routes or `i18n`. | `proxy-go.md:17-61,120,128` |
| Performance | Blog: cumulative CPU over 200 requests 23.412 s (`route.ts`) to 4.546 s (`route.go`); with `--experimental-new-server`, 5,956 to 25,818 requests/s. | blog lines 84, 170 |

Trial, 2026-12-20, Go 1.27.5 and `golangci-lint` v2.16.0 with this repository's `kits/go/profiles/service.golangci.yml`, on the docs' examples in one module (`app/api/*`, `app/items/[slug]`, `app/blog/[...slug]`, `app/(admin)/stats`, root `proxy.go`, `replace nextjs.org/go => ./node_modules/next/go`):

| Command | Result |
| --- | --- |
| `go list ./...`, `go vet ./...`, `go mod tidy -diff` | Exit 1: `malformed import path "example.com/app/app/items/[slug]": invalid char '['` (and `'('` for the route group). |
| `golangci-lint run ./...` | Exit 7, "0 issues": a typechecking error per such folder, nothing linted. |
| `golangci-lint run 'app/items/[slug]/route.go'` | Lints the file (G705 reported). |
| The same on `app/blog/[...slug]/route.go` | `undefined: ParamValues (typecheck)`. |
| `golangci-lint run . ./app/api/...` | `gomoddirectives` "local replacement are not allowed: nextjs.org/go"; `depguard` on `encoding/json`; `errcheck` on `json.NewEncoder(w).Encode`; `gosec` G705 on `fmt.Fprint(w, cookie.Value)` and G124 on the docs' cookie (no `Secure`). Nothing on `package route`, `GET`, `MaxDuration`, `var Config` or `func Proxy`. |
| `kit-vet` | Nothing on the docs' examples; `boundedio` on an `io.ReadAll(r.Body)` without `http.MaxBytesReader`. |
| `gomoddirectives` v0.10.0 source | A local replacement passes only with `replace-local: true`, for every module; `replace-allow-list` is checked only for non-local ones (`gomoddirectives.go:274-292`). |

## Not determined

- A date for a verified Cloudflare adapter on the Adapter API: announced, none found. OpenNext supports Next 16, with `proxy.ts` "experimental".
- Next inside a `bun compile` single-file executable: no source found.
- Whether the `eslint-plugin-react-hooks` v7 compiler rules have Oxlint equivalents: not checked.
- Effect inside Server Actions: no official Next or Effect guide found for running `Effect.runPromise` per action with a shared `ManagedRuntime`; the error shape across the action boundary is untested.
