# Astro 7.5: versions, islands, validation, runtimes, advisories, lint

What changed in Astro 6 and 7 that touches config and linting, how islands and Actions pass data, which validators Astro accepts, where it runs, which advisories hit it in 2025 and 2026, and what linters and type checkers see in `.astro` files. Facts only, dated 2026-12-20. Read from installed packages, docs and the GitHub advisory API; the Oxlint results under [Tooling and lint](#tooling-and-lint) were run.

- **Versions:** `npm view <pkg> version time --json` on 2026-12-20.
- **Installed and read:** in a scratch folder with pnpm (`minimumReleaseAge: 1440`, build scripts ignored; the `workerd` build was refused): `astro@7.5.2`, `@astrojs/node@11.2.1`, `@astrojs/cloudflare@15.0.0`, `@astrojs/react@7.1.10`, `@astrojs/check@0.9.12`, `eslint-plugin-astro@3.2.3`, `astro-eslint-parser@3.2.0`; their `package.json`, `.d.ts` and `dist/*.js`. `@astrojs/ts-content-mapper@0.2.1` through `npm pack`, README only.
- **Changelogs:** `packages/astro/CHANGELOG.md` and `CHANGELOG-v6.md` on `withastro/astro` main (`a41bed2`).
- **Docs:** docs.astro.build pages read as Markdown: actions, environment-variables, content-collections, sessions, middleware, server-islands, routing and advanced routing, authentication, framework-components, directives, typescript, editor-setup, upgrade-to/v6, upgrade-to/v7, upgrade-astro, configuration-reference, node, cloudflare, react, bun.
- **Advisories:** every GitHub advisory affecting `astro` and `@astrojs/{node,cloudflare,react,vercel,netlify,mdx,db,check,language-server,markdown-remark,compiler}`, through `gh api /advisories`.
- **Run:** `oxlint@1.98.0` on hand-written `.astro` and `.ts` fixtures. No downloaded package code was run.

<details>
<summary>Sources</summary>

- npm: `astro`, `@astrojs/*`, `eslint-plugin-astro`, `@astrojs/ts-content-mapper`, `@nurodev/astro-bun`
- <https://github.com/withastro/astro/blob/main/packages/astro/CHANGELOG.md> (and `CHANGELOG-v6.md`)
- <https://docs.astro.build/en/guides/upgrade-to/v6/>, <https://docs.astro.build/en/guides/upgrade-to/v7/>
- <https://docs.astro.build/en/guides/actions/>, <https://docs.astro.build/en/reference/modules/astro-zod/>
- <https://docs.astro.build/en/guides/environment-variables/>
- <https://docs.astro.build/en/guides/routing/#advanced-routing>, <https://docs.astro.build/en/guides/authentication/>
- <https://docs.astro.build/en/reference/configuration-reference/#security>
- `https://docs.astro.build/en/guides/integrations-guide/{node,cloudflare,react}/`, <https://docs.astro.build/en/recipes/bun/>
- <https://docs.astro.build/en/guides/typescript/>, <https://docs.astro.build/en/editor-setup/>
- <https://docs.astro.build/en/upgrade-astro/> (support policy)
- <https://oxc.rs/docs/guide/usage/linter.html>, <https://oxc.rs/docs/guide/usage/linter/js-plugins.html>
- `withastro/roadmap` issue #1428 and PR #1438; `withastro/astro` PR #17892 and issue #17268
- The GitHub advisories under [Security advisories](#security-advisories-2025-and-2026), at `https://github.com/advisories/<GHSA>`

</details>

## Versions and support

| Version | Date (npm `time`) |
| --- | --- |
| 5.0.0 | 2024-12-03 |
| 6.0.0 | 2026-03-10 |
| 7.0.0 | 2026-06-22 |
| 7.1.0 / 7.2.0 / 7.3.0 / 7.4.0 / 7.5.0 | 2026-07-16 / 08-06 / 09-03 / 10-15 / 12-10 |
| **7.5.2 (latest)** | 2026-12-15 |

- Two majors in 2026 (March, June); minors every 3 to 8 weeks; patches several times a week.
- Support: "The Core team will provide extended maintenance **for security fixes only** for one previous major version." (docs /upgrade-astro/). So 6.x gets security backports only; 5.x is unsupported.
- `astro@7.5.2` dependencies (`package.json:144–159`): `vite ^8.4.2`, `rolldown ~1.5.0`, `zod ^4.6.7`, `@astrojs/compiler-rs ^0.6.0`, `shiki ^4.6.1`, `unstorage ^1.17.6`; optional `sharp ^0.35.4`; `engines.node >=22.23.4` (`package.json:200`). devDependency `hono ^5.0.1` (`package.json:187`).
- Adapters: `@astrojs/node@11.2.1` and `@astrojs/cloudflare@15.0.0` both peer `astro ^7.5.0`. `@astrojs/react@7.1.11` (2026-12-21, read 2026-12-24) peers `astro ^7.4.9`, React 17, 18 and 19 and `oxc-transform-react >=0.145.0 <0.157.0`.

## What changed in 6 and 7

Astro 6.0 (CHANGELOG-v6 `## 6.0.0`, upgrade guide):

- Zod 4: "Astro v6.0 upgrades to Zod v4 for schema validation."
- "Deprecates `astro:schema` and `z` from `astro:content` in favor of `astro/zod`." Both still exist in 7.5.2, marked `@deprecated` (`astro@7.5.2/client.d.ts:158-168`, `templates/content/module.mjs:17`).
- "`import.meta.env` values are always inlined and never coerced." Earlier, "non-public environment variables were replaced by a reference to `process.env`." Env guide: env vars "are statically replaced at build time".
- Removed: legacy content collections, `Astro.glob()`, `<ViewTransitions />`, CommonJS config, `emitESMImage()`, the session `test` driver, `rewrite()` from the Actions context. Deprecated: `Astro` inside `getStaticPaths()`.
- Vite 7, Node >= 22.12.0, Shiki 4.
- New config: `security.serverIslandBodySizeLimit` (6.0.0), `security.csp` (6.0.0).

Astro 7.0 (CHANGELOG `## 7.0.0`, upgrade guide v7):

- Vite 8. A Rust compiler (`@astrojs/compiler-rs`) replaces the Go one: "more strict regarding invalid syntax. For example, unclosed HTML tags will now throw an error".
- Sätteri is the default Markdown processor; remark and rehype move to the optional `@astrojs/markdown-remark`.
- `compressHTML` defaults to `'jsx'` whitespace rules.
- `@astrojs/db` is removed.
- **Advanced routing is stable:** `src/fetch.ts` (configurable through `fetchFile`) replaces the built-in pipeline. Handlers come from `astro/fetch`, or from Hono wrappers in `astro/hono` (`astro`, `trailingSlash`, `middleware`, `redirects`, `notFound`, `actions`, `pages`, `sessions`, `cache`, `i18n`; `dist/core/hono/index.d.ts`). "Reserved: src/fetch.ts filename".
- A stable custom logger (`logger`, `logHandlers.json()`) and stable route caching (`cache`, `routeRules`).
- When "an AI coding agent is detected, `astro dev` now automatically starts the dev server as a detached background process" with a lock file `.astro/dev.json`; `astro dev stop|status|logs`; opt out with `ASTRO_DEV_BACKGROUND=0`.
- 7.2.0 adds `session: false`; 7.4.0 raises the Node minimum to 22.22.0 (then 22.23.4 in the 7.5.x engines); 7.5.0 adds `serverIslands.routePrefix`.

## Islands and directives

- Client directives: "`client:load`, `client:idle`, `client:visible`, `client:media={QUERY}` and `client:only={FRAMEWORK}`" (framework-components).
- Hydrated props are serialized: "passing functions to hydrated components is not supported". Supported types: plain object, number, string, Array, Map, Set, RegExp, Date, BigInt, URL, typed arrays, Infinity.
- Server islands (`server:defer`): props travel "as an encrypted string in the URL query" through GET; the key is "generated on each build and embedded in the server bundle"; set `ASTRO_KEY` for rolling deploys and multi-region. Inside an island, `Astro.url` is the island route, not the page; the docs read the page URL from `Referer`.

## Validation and the data boundary

| Topic | Fact | Cite |
| --- | --- | --- |
| Actions accept zod only | `defineAction`'s `input` is typed `z.$ZodType` from `zod/v4/core` and parsed with `z.safeParseAsync(inputSchema, input)`. Classic zod and `zod/mini` schemas type-check; Valibot, ArkType and Effect Schema do not. | `astro@7.5.2/dist/actions/runtime/server.d.ts:1,5`; `server.js:49,61` |
| Action without `input` | The handler's input is `any`: `(input: any, context: ActionAPIContext) => ...` | `dist/actions/runtime/types.d.ts:6` |
| Content collections accept zod only | `BaseSchema = zCore.$ZodType`, parsed with `schema.safeParseAsync(...)`. | `dist/content/config.d.ts:44`; `dist/content/utils.js:123` |
| `astro/zod` | Re-exports `zod/v4`. Docs: it "ensures that your project uses the same API versions as Astro when using features such as Content Collections or Actions." The scratch install had two zod copies (4.6.6 and 4.6.7) once other packages pulled their own. | `dist/zod.js` |
| Other validators | Roadmap RFC "Support more validators" (issue #1428, accepted 2026-08-26): "Astro only supports zod as a validator. This proposal aims to decouple Astro from zod" and "we can't only use Standard Schema (#1116) because we do things not covered by this spec." The stage 3 RFC (roadmap PR #1438) and the implementation (astro PR #17892) are **open and unmerged** on 2026-12-20. | `withastro/roadmap` #1428, #1438; `withastro/astro` #17892 |
| Actions are public | "Actions are accessible as public endpoints based on the name of the action ... you **must** use the same authorization checks that you would consider for API endpoints". | actions docs |
| Body limits | `security.actionBodySizeLimit` defaults to 1 MB (since 5.18.0); `security.serverIslandBodySizeLimit` to 1 MB (6.0.0). `@astrojs/node` `bodySizeLimit` defaults to `1073741824` (1 GB). | — |
| CSRF and host | `security.checkOrigin` defaults to `true` (CSRF through `Sec-Fetch-Site` and `Origin`, only for on-demand pages). `security.allowedDomains` defaults to `[]`; `[{}]` allows any `X-Forwarded-Host` ("use this only when necessary"). | — |

## `astro:env`

- `envField.{string,number,enum,boolean}` with `context: "client" | "server"` and `access: "public" | "secret"`.
- "Secret server variables: These variables are not part of your final bundle". "Secret client variables are not supported". Secrets validate whenever `astro:env/server` is imported; `env.validateSecrets: true` validates at start.
- Importing `astro:env/server` from a client environment throws `ServerOnlyModule` at build (`dist/env/vite-plugin-env.js:50-54`).
- Plain `import.meta.env`: only `PUBLIC_*` reach client code; all are "statically replaced at build time". In `astro build`, server code's non-public keys are replaced with their values through Oxc's `define` (`import.meta.env.KEY` -> the value), so they are written into the server bundle (`dist/env/vite-plugin-import-meta-env.js:107-113`).
- Sessions: "session drivers are configured at build time, and any environment variables used will be inlined into the build."
- Cloudflare: bindings through `import { env } from 'cloudflare:workers'`, also readable through `astro:env/server`. Adapter v13 and later removed `Astro.locals.runtime`.

## Middleware, auth and sessions

- Docs (authentication, routing): "Do not authorize requests by matching `context.url.pathname` against a string (e.g. `context.url.pathname === "/dashboard"` or `context.url.pathname.startsWith("/dashboard")`). Instead, restrict access on a router that matches routes for you." Their pattern is Hono routes in `src/fetch.ts` (`app.use("/dashboard/*", requireAuth)` then `app.use(astro())`).
- `astro/hono` ordering: "`pages()` always returns a response and must be mounted last." "`actions()` returns the response for action RPC requests without calling `next()`. If your middleware needs to run for these requests, mount `middleware()` before `actions()`." The same docs page's own example mounts `actions()` before `middleware()`.
- Sessions: the Node adapter defaults to a filesystem driver, Cloudflare to the KV binding `SESSION`. `session: false` (7.2) drops the runtime.
- `AstroCookies.set(key, value, options)` sets only the attributes passed; there is no default `HttpOnly`, `Secure` or `SameSite` (`dist/core/cookies/cookies.js:120-146`).
- Frontmatter runs per render, not once per module: the docs use a top-level `return Astro.redirect("/404")` and per-request `Astro.params` in it (content-collections guide).

## Runtimes

| Runtime | How | Status |
| --- | --- | --- |
| Node 26 | `@astrojs/node` (`standalone` or `middleware`) | Official. Astro supports active and maintenance LTS and "can support odd versions". |
| Cloudflare Workers | `@astrojs/cloudflare@15` | Official. Dev and prerender run in `workerd` (`prerenderEnvironment: 'workerd' \| 'node'`). |
| Bun 1.5 | No official adapter. Docs recipe: "Using Bun with Astro may reveal rough edges." The community `@nurodev/astro-bun@2.1.2` peers `astro ^5.1.1`. | No adapter for SSR on Astro 7. |
| Browser | Islands hydrated by the UI integration | Official |

## UI frameworks

- Official integrations: `@astrojs/react`, `preact`, `solid-js`, `svelte`, `vue`, `alpinejs`. Several JSX frameworks need `include` and `exclude` globs.
- `@astrojs/react` v7 removed the `babel` option; JSX compiles with Oxc. The React Compiler is opt-in through `react({ compiler: true })`, using "the experimental Oxc React Compiler" (`oxc-transform-react`); "It skips server rendering, dependencies, and `.astro` files."
- There is no Effect UI integration.

## Tooling and lint

| Tool | Fact | Cite |
| --- | --- | --- |
| Oxlint (docs) | Supports "Framework files (`.vue`, `.svelte`, `.astro`) by linting only their `<script>` blocks". JS plugins: "Not supported yet: Custom file formats and parsers". Oxlint has `env.astro` (Astro globals) and no Astro rule plugin. | oxc.rs linter docs; `dist/index.d.ts:678` |
| Oxlint 1.98.0 on `.astro` fixtures (**run**) | Lints the frontmatter as TypeScript and every `<script>` body, `is:inline` included (`no-debugger`, `no-eval`, `no-var`, `typescript/no-explicit-any` and `no-restricted-imports` on `astro:schema` all fired). Does **not** see template expressions: `<p>{import.meta.env.OTHER}</p>` went unreported. `no-undef` flags `Astro` unless `env: { astro: true }`. `no-unused-vars` did not flag frontmatter values used only in the template. A top-level `return Astro.redirect(...)` parses cleanly. JS plugin rules also run there: `coding-kit`'s `safe-redirect`, `require-secure-cookie-flags` and `env-only-in-config` fired on frontmatter and `<script>` lines, and not on the same calls in template expressions. | run |
| `eslint-plugin-astro@3.2.3` | Peers `eslint >=10`, `typescript-eslint >=8.61`. Rules include `no-set-html-directive` (off by default), `no-unsafe-inline-scripts`, `missing-client-only-directive-value`, `no-conflict-set-directives`, `no-exports-from-components`, `no-prerender-export-outside-pages`, `valid-compile`, plus `jsx-a11y/*` mirrors. Its parser `astro-eslint-parser@3.2.0` depends on `@astrojs/compiler-rs ^0.4.0 \|\| ^0.5.0`, while `astro@7.5.2` uses `^0.6.0`. | `package.json` |
| `astro check` | `@astrojs/check@0.9.12` (peer `typescript ^5.0.0 \|\| ^6.0.0`) runs the Volar language server. Docs: "When running `tsc` in the terminal, `.astro` files are ignored entirely." | typescript docs |
| TypeScript 7 | Issue #17268, a maintainer: "TypeScript 7 does not currently support languages like Astro, Vue, Svelte." Then `@astrojs/ts-content-mapper` (0.2.1, created 2026-09-17) "lets TypeScript 7.1+ (`tsc`) parse and type-check Astro components directly", registered under tsconfig `contentMappers` and run with `--runExternalCode`. `tsrs@7.1.0` exposes `runExternalCode` ("Allow trusted projects to execute configured external content mapper processes"). Not run end to end. | `tsrs/dist/api/options.d.ts:22-23` |
| tsconfig presets | `astro/tsconfigs/{base,strict,strictest}`: `moduleResolution: Bundler`, `verbatimModuleSyntax: true`, `allowImportingTsExtensions`, `jsx: preserve`, include `.astro/types.d.ts`. The React docs add `"jsx": "react-jsx", "jsxImportSource": "react"`. | typescript docs; react docs |
| Agent docs | Astro's docs list an official Docs MCP server (`https://mcp.docs.astro.build/mcp`) for agents. | — |

## Security advisories, 2025 and 2026

43 advisories in 2025 and 2026 across `astro` and the `@astrojs/*` packages listed above: 1 critical, 7 high, 25 medium, 10 low. Most are framework bugs fixed by upgrading. The pathname-auth family (4 advisories) and the `astro/hono` ordering one hit **application code patterns**.

| GHSA / CVE | Severity | Fixed in | Pattern |
| --- | --- | --- | --- |
| GHSA-ggxq-hp9w-j794 / CVE-2025-64765 | medium | astro 5.15.8 | Middleware auth on `context.url.pathname === "/admin"` bypassed with `/%61dmin`. |
| GHSA-whqg-ppgf-wp8c / CVE-2025-66202 | medium | 5.15.8 | Double-encoding bypass of the same check. |
| GHSA-vj59-8hwv-xxmv / CVE-2026-59731 | high | 6.4.8 | Pathname check plus a `next(context.url)` rewrite bypassed by deep encoding. |
| GHSA-376h-93r7-7g6f / CVE-2026-84376 | medium | 7.2.4 | Auth bypass when stripping the configured `base`. |
| GHSA-8mv7-9c27-98vc / CVE-2026-73423 | medium | 7.0.6 | `astro/hono`: `actions()` before `middleware()`, or no `middleware()`, skipped `checkOrigin` (CSRF). |
| GHSA-jm64-8m5q-4qh8 / CVE-2026-27729 | medium | `@astrojs/node` 9.5.4 | Actions buffered unbounded bodies (DoS); now `actionBodySizeLimit`. |
| GHSA-3rmj-9m5h-8fpv / CVE-2026-29772 | medium | `@astrojs/node` 10.0.0 | The same for server islands. |
| GHSA-5ff5-9fcw-vg88 / CVE-2025-61925 | medium | 5.14.3 | `X-Forwarded-Host` reflected in `Astro.url` (canonical links); now `allowedDomains`. |
| GHSA-qpr4-c339-7vq8 / CVE-2025-58179 | high | `@astrojs/cloudflare` 12.6.6 | SSRF through `/_image`. |
| GHSA-qcpr-679q-rhm2 / CVE-2025-59837 | high | 5.13.10 | Image proxy domain bypass. |
| GHSA-g735-7g2w-hh3f / CVE-2026-33769 | low | 5.18.1 | Unanchored `remotePatterns` `/*` wildcard. |
| GHSA-26w7-cxv4-gfx2 | critical | 7.2.8 (sharp 0.35.4) | RCE through libheif when optimizing an untrusted AVIF. |
| GHSA-j687-52p2-xcff / CVE-2026-41067 | medium | 6.1.6 | XSS in `define:vars` (`</script>`). |
| GHSA-98hj-9722-w3j8 / CVE-2026-114128 | medium | 7.3.2 | `<script>{value}</script>` in JSX or MDX unescaped. |
| GHSA-8hv8-536x-4wqp / CVE-2026-50146 | high | 6.3.3 | Reflected XSS through a slot name. |
| GHSA-jrpj-wcv7-9fh9, GHSA-f48w-9m4c-m7f5 | medium | 6.4.6, 7.0.6 | XSS through spread attribute names `{...obj}`. |
| GHSA-mh32-jxcr-mh9f / CVE-2026-126361 | low | 7.4.5 | XSS through dynamic tag names. |
| GHSA-wrwg-2hg8-v723 / CVE-2025-64764 | high | 5.15.8 | Reflected XSS through server islands. |
| GHSA-xr5h-phrj-8vxv / CVE-2026-45028 | low | 6.1.10 | Server island props and slots ciphertext replay. |
| GHSA-2pvr-wf23-7pc7 / CVE-2026-54299 | high | 6.4.6 | Host-header SSRF in the prerendered error page. |
| GHSA-qh8j-hqjv-7m4x / CVE-2026-102984 | high | `@astrojs/node` 11.1.3 | A malformed Host port crashes the Node adapter. |
| GHSA-r3h5-4585-7x3w / CVE-2026-126364 | medium | astro 7.4.7; `@astrojs/node` <=11.1.11 lists no patched version | The image endpoint reads a case-variant sibling directory. |

<details>
<summary>All 46 advisories returned, 3 of them from 2024: date, IDs, severity, affected range and fix, and the title as published</summary>

| Published | GHSA | CVE | Severity | Range -> fixed | Title |
| --- | --- | --- | --- | --- | --- |
| 2024-10-14 | GHSA-m85w-3h95-hcf9 | CVE-2024-47885 | medium | `astro >= 3.0.0, < 4.16.1 -> 4.16.1` | DOM Clobbering Gadget found in astro's client-side router that leads to XSS |
| 2024-12-18 | GHSA-c4pw-33h3-35xw | CVE-2024-56140 | medium | `astro < 4.16.17 -> 4.16.17` | Atro CSRF Middleware Bypass (`security.checkOrigin`) |
| 2024-12-19 | GHSA-49w6-73cw-chjr | CVE-2024-56159 | high | `astro <= 4.16.17 -> 4.16.18; astro >= 5.0.0-alpha.0, < 5.0.8 -> 5.0.8` | Astro's server source code is exposed to the public if sourcemaps are enabled |
| 2025-08-07 | GHSA-cq8c-xv66-36gw | CVE-2025-54793 | medium | `astro >= 5.2.0, < 5.12.8 -> 5.12.8` | Astros's duplicate trailing slash feature leads to an open redirection security issue |
| 2025-08-15 | GHSA-9x9c-ghc5-jhw9 | CVE-2025-55207 | medium | `@astrojs/node <= 9.4.0 -> 9.4.1` | `@astrojs/node`'s trailing slash handling causes open redirect issue |
| 2025-08-19 | GHSA-xf8x-j4p2-f749 | CVE-2025-55303 | medium | `@astrojs/node <= 9.1.0 -> 9.1.1; astro <= 4.16.18 -> 4.16.19; astro >= 5.0.0-alpha.0, < 5.13.2 -> 5.13.2` | Astro allows unauthorized third-party images in `_image` endpoint |
| 2025-09-04 | GHSA-qpr4-c339-7vq8 | CVE-2025-58179 | high | `@astrojs/cloudflare >= 11.0.3, < 12.6.6 -> 12.6.6` | Server-Side Request Forgery via `/_image` endpoint in Astro Cloudflare adapter |
| 2025-10-10 | GHSA-5ff5-9fcw-vg88 | CVE-2025-61925 | medium | `astro < 5.14.3 -> 5.14.3` | Astro's `X-Forwarded-Host` is reflected without validation |
| 2025-10-28 | GHSA-qcpr-679q-rhm2 | CVE-2025-59837 | high | `astro >= 5.13.4, < 5.13.10 -> 5.13.10` | Astro's bypass of image proxy domain validation leads to SSRF and potential XSS |
| 2025-11-13 | GHSA-hr2q-hp5q-x767 | CVE-2025-64525 | medium | `astro >= 2.16.0, < 5.15.5 -> 5.15.5` | Astro vulnerable to URL manipulation via headers, leading to middleware and CVE-2025-61925 bypass |
| 2025-11-13 | GHSA-w2vj-39qv-7vh7 | CVE-2025-64745 | low | `astro >= 5.2.0, < 5.15.6 -> 5.15.6` | Astro development server error page is vulnerable to reflected Cross-site Scripting |
| 2025-11-19 | GHSA-x3h8-62x9-952g | CVE-2025-64757 | low | `astro < 5.14.3 -> 5.14.3` | Astro Development Server has Arbitrary Local File Read |
| 2025-11-19 | GHSA-ggxq-hp9w-j794 | CVE-2025-64765 | medium | `astro < 5.15.8 -> 5.15.8` | Astro's middleware authentication checks based on `url.pathname` can be bypassed via url encoded values |
| 2025-11-19 | GHSA-fvmw-cj7j-j39q | CVE-2025-65019 | medium | `astro < 5.15.9 -> 5.15.9` | Astro Cloudflare adapter has Stored Cross-site Scripting vulnerability in `/_image` endpoint |
| 2025-11-19 | GHSA-wrwg-2hg8-v723 | CVE-2025-64764 | high | `astro <= 5.15.6 -> 5.15.8` | Astro vulnerable to reflected XSS via the server islands feature |
| 2025-12-08 | GHSA-whqg-ppgf-wp8c | CVE-2025-66202 | medium | `astro < 5.15.8 -> 5.15.8` | Astro has an Authentication Bypass via Double URL Encoding, a bypass for CVE-2025-64765 |
| 2026-02-23 | GHSA-qq67-mvv5-fw3g | CVE-2026-25545 | medium | `@astrojs/node < 9.5.4 -> 9.5.4` | Astro has Full-Read SSRF in error rendering via Host: header injection |
| 2026-02-25 | GHSA-jm64-8m5q-4qh8 | CVE-2026-27729 | medium | `@astrojs/node >= 9.0.0, < 9.5.4 -> 9.5.4` | Astro has memory exhaustion DoS due to missing request body size limit in Server Actions |
| 2026-02-25 | GHSA-cj9f-h6r6-4cx2 | CVE-2026-27829 | medium | `@astrojs/node >= 9.0.0, < 9.5.4 -> 9.5.4` | Astro is vulnerable to SSRF due to missing allowlist enforcement in remote image inferSize |
| 2026-03-24 | GHSA-3rmj-9m5h-8fpv | CVE-2026-29772 | medium | `@astrojs/node < 10.0.0 -> 10.0.0` | Astro: Memory exhaustion DoS due to missing request body size limit in Server Islands |
| 2026-03-26 | GHSA-mr6q-rp88-fx84 | CVE-2026-33768 | medium | `@astrojs/vercel < 10.0.2 -> 10.0.2` | Astro: Unauthenticated Path Override via `x-astro-path` / `x_astro_path` |
| 2026-03-26 | GHSA-g735-7g2w-hh3f | CVE-2026-33769 | low | `astro >= 2.10.10, < 5.18.1 -> 5.18.1` | Astro: Remote allowlist bypass via unanchored matchPathname wildcard |
| 2026-04-21 | GHSA-j687-52p2-xcff | CVE-2026-41067 | medium | `astro < 6.1.6 -> 6.1.6` | Astro: XSS in `define:vars` via incomplete `</script>` tag sanitization |
| 2026-04-23 | GHSA-88gm-j2wx-58h6 | CVE-2026-41321 | low | `@astrojs/cloudflare < 13.1.10 -> 13.1.10` | Cloudflare has SSRF via redirect following through its image-binding-transform endpoint (incomplete fix for GHSA-qpr4) |
| 2026-04-23 | GHSA-c57f-mm3j-27q9 | CVE-2026-41322 | medium | `@astrojs/node < 10.0.5 -> 10.0.5` | Astro: Cache Poisoning due to incorrect error handling when if-match header is malformed |
| 2026-05-13 | GHSA-xr5h-phrj-8vxv | CVE-2026-45028 | low | `astro < 6.1.10 -> 6.1.10` | Astro: Server island encrypted parameters vulnerable to cross-component replay |
| 2026-06-16 | GHSA-529g-xq4f-cw38 | CVE-2026-54300 | medium | `@astrojs/netlify < 7.0.13 -> 7.0.13` | `@astrojs/netlify` broadens Astro `image.remotePatterns` in Netlify Image CDN config |
| 2026-06-16 | GHSA-8hv8-536x-4wqp | CVE-2026-50146 | high | `astro < 6.3.3 -> 6.3.3` | Astro: Reflected XSS via unescaped slot name |
| 2026-06-16 | GHSA-2pvr-wf23-7pc7 | CVE-2026-54299 | high | `astro < 6.4.6 -> 6.4.6` | Astro: Host header SSRF in prerendered error page fetch |
| 2026-06-16 | GHSA-jrpj-wcv7-9fh9 | CVE-2026-54298 | medium | `astro < 6.4.6 -> 6.4.6` | Astro: XSS via Unescaped Attribute Names in Spread Props |
| 2026-07-20 | GHSA-hp3v-mfqw-h74c | CVE-2026-73425 | low | `@astrojs/netlify < 8.1.2 -> 8.1.2` | `@astrojs/netlify` generates an overly-broad Netlify Image CDN allowlist because `remotePatterns.pathname` metacharacters are not escaped |
| 2026-07-20 | GHSA-r557-wffq-wvrc | CVE-2026-59730 | low | `@astrojs/node >= 8.1.0, < 11.0.2 -> 11.0.2` | `@astrojs/node`: Backslash-prefixed paths not recognized as internal by trailing-slash redirect |
| 2026-07-20 | GHSA-x27w-589x-frm2 | CVE-2026-73424 | medium | `@astrojs/vercel >= 10.0.3, < 11.0.3 -> 11.0.3` | Astro: Unauthenticated path override in the `@astrojs/vercel` ISR function |
| 2026-07-20 | GHSA-f48w-9m4c-m7f5 | CVE-2026-59729 | medium | `astro < 7.0.6 -> 7.0.6` | Astro: XSS via unescaped spread attribute names in renderHTMLElement (incomplete fix for CVE-2026-54298) |
| 2026-07-20 | GHSA-4g3v-8h47-v7g6 | CVE-2026-73422 | medium | `astro >= 2.9.0, <= 7.0.9 -> 7.1.0` | Astro: Reflected XSS via unescaped View Transition animation properties |
| 2026-07-20 | GHSA-7pw4-f3q4-r2p2 | CVE-2026-59727 | low | `astro >= 3.10.0, < 7.0.4 -> 7.0.4` | Astro: Cross-site scripting via unescaped `transition:*` directive values on hydrated islands |
| 2026-07-20 | GHSA-vj59-8hwv-xxmv | CVE-2026-59731 | high | `astro >= 6.4.7, < 6.4.8 -> 6.4.8` | Astro: Authorization Bypass via Decode Iteration Limit and Rewrite Path Canonicalization Mismatch |
| 2026-07-20 | GHSA-8mv7-9c27-98vc | CVE-2026-73423 | medium | `astro >= 7.0.0, < 7.0.6 -> 7.0.6` | Astro: composable `astro/hono` pipeline bypasses `security.checkOrigin` when `middleware()` is absent or misordered |
| 2026-09-08 | GHSA-26w7-cxv4-gfx2 | — | critical | `astro < 7.2.8 -> 7.2.8` | Astro: Remote code execution through AVIF image optimization |
| 2026-09-08 | GHSA-376h-93r7-7g6f | CVE-2026-84376 | medium | `astro <= 7.2.3 -> 7.2.4` | Astro: Authorization bypass from missing path-segment boundary check when stripping the configured base |
| 2026-09-30 | GHSA-4233-jc72-56c5 | CVE-2026-102983 | medium | `@astrojs/netlify >= 5.2.0, <= 8.2.3 -> 8.2.4` | Astro: Netlify Image CDN allowlist bypass enables SSRF |
| 2026-09-30 | GHSA-qh8j-hqjv-7m4x | CVE-2026-102984 | high | `@astrojs/node <= 11.1.2 -> 11.1.3` | Astro: Malformed port in the Host header can crash the Node adapter |
| 2026-10-22 | GHSA-98hj-9722-w3j8 | CVE-2026-114128 | medium | `astro < 7.3.2 -> 7.3.2` | Astro: Reflected/Stored XSS via unescaped `<script>/<style>` tag content in JSX/MDX rendering |
| 2026-10-22 | GHSA-mpr7-6m5w-76rw | CVE-2026-114127 | low | `astro >= 7.1.0, <= 7.3.2 -> 7.3.3` | Astro: Arbitrary CSS injection in Astro View Transitions |
| 2026-11-13 | GHSA-r3h5-4585-7x3w | CVE-2026-126364 | medium | `@astrojs/node <= 11.1.11 -> ?; astro >= 5.14.3, <= 7.4.6 -> 7.4.7` | Astro: Image endpoint in `@astrojs/node` can read files from a case-variant sibling of the output directory on case-sensitive filesystems |
| 2026-11-13 | GHSA-mh32-jxcr-mh9f | CVE-2026-126361 | low | `astro <= 7.4.4 -> 7.4.5` | Astro: XSS via attribute injection in dynamic tag names |

</details>

## Not determined

- Whether `tsrs@7.1.0 --runExternalCode` with `@astrojs/ts-content-mapper@0.2.1` type-checks `.astro` files cleanly under strict settings. Not run, because it would execute downloaded code.
- Whether the `astro/hono` ordering is still a security issue after 7.0.6. The advisory says the origin check is now "order-independent"; user middleware still does not run for action RPC if `actions()` comes first.
- Whether an Effect `HttpApp` or web handler can be the `src/fetch.ts` `Fetchable` and still call `astro/fetch` handlers. Not tested.
- Which schema libraries RFC #1438 and PR #17892 will accept once merged, and whether Effect Schema is among them.
- A patched `@astrojs/node` version for GHSA-r3h5-4585-7x3w: none listed.
- Whether `astro-eslint-parser` 3.2.0 parses Astro 7.5 syntax correctly with its older `@astrojs/compiler-rs` (0.5).
