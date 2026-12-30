# Vue 3.5 and Nuxt 4.7: versions, SSR state, runtime config, server routes, advisories, lint

What Vue, Nuxt, Nitro and Pinia ship today, which Nuxt helpers must be returned, what reaches the browser, where the server shares state between visitors, which advisories hit the stack, and what type checkers, linters and formatters see in `.vue` files. Facts only, dated 2026-12-30. Read from installed packages, docs and the GitHub advisory API; the results under [Tooling and lint](#tooling-and-lint) were run.

- **Versions:** `npm view <pkg> version time --json` on 2026-12-30.
- **Installed and read:** in a scratch folder with pnpm, build scripts ignored: `nuxt@4.7.1`, `@nuxt/nitro-server@4.7.1`, `nitropack@2.14.0`, `h3@1.15.11`, `vue@3.5.48`, `vue-router@5.7.7`, `pinia@4.1.1`, `vue-tsc@3.4.5`, `eslint-plugin-vue@10.14.0`.
- **Docs:** nuxt.com pages for 4.x read as Markdown: state management, runtime config, `navigateTo`, route middleware, `server/`, TypeScript, sessions and authentication, upgrade; vuejs.org security.
- **Advisories:** every GitHub advisory affecting `nuxt`, `@nuxt/nitro-server`, `nitropack`, `nitro`, `h3`, `vue`, `pinia`, `vue-router` and `@nuxt/devtools`, through `gh api /advisories`.
- **Run:** `oxlint@1.99.0`, `oxfmt@0.84.0`, `stylelint@18.3.0`, `vue-tsc@3.4.5` and `tsrs@7.1.0` on a hand-written Nuxt app.

<details>
<summary>Sources</summary>

- npm: `vue`, `nuxt`, `nitropack`, `nitro`, `h3`, `pinia`, `@pinia/nuxt`, `vue-router`, `vue-tsc`, `@vue/language-core`, `@vue/content-mapper`, `@vue/tsconfig`, `eslint-plugin-vue`, `@nuxt/eslint`, `@typescript/typescript6`
- <https://nuxt.com/docs/4.x/getting-started/state-management>
- <https://nuxt.com/docs/4.x/guide/going-further/runtime-config>
- <https://nuxt.com/docs/4.x/api/utils/navigate-to>
- <https://nuxt.com/docs/4.x/directory-structure/app/middleware>, <https://nuxt.com/docs/4.x/directory-structure/server>
- <https://nuxt.com/docs/4.x/guide/recipes/sessions-and-authentication>
- <https://nuxt.com/docs/4.x/guide/concepts/typescript>, <https://nuxt.com/docs/4.x/directory-structure/tsconfig>
- <https://nuxt.com/docs/4.x/directory-structure/app/app-config>
- <https://vuejs.org/guide/best-practices/security.html>, <https://router.vuejs.org/guide/essentials/route-matching-syntax.html>
- <https://github.com/oxc-project/oxc/tree/oxlint_v1.99.0/crates/oxc_linter/src/rules/vue>
- The GitHub advisories under [Security advisories](#security-advisories), at `https://github.com/advisories/<GHSA>`

</details>

## Versions and support

| Package | Latest | Date | Other tags |
| --- | --- | --- | --- |
| `vue` | 3.5.48 | 2026-12-18 | 3.6.0-rc.21 (2026-12-25); 3.5.0 was 2024-09-03 |
| `nuxt` | 4.7.1 | 2026-11-30 | 5.0.0-alpha.1 (2026-12-23); `3x` 3.21.11 (2026-08-05); 4.0.0 was 2025-07-15 |
| `nitropack` (Nitro 2) | 2.14.0 | 2026-11-23 | Nuxt 4 runs on this one |
| `nitro` (Nitro 3) | 3.0.26122300 | 2026-12-23 | — |
| `h3` | 2.1.2 | 2026-12-18 | `1x` 1.15.11, which Nuxt 4 runs on |
| `pinia` | 4.1.1 | 2026-12-16 | 4.0.0 was 2026-07-14; `@pinia/nuxt` 1.0.4 |
| `vue-router` | 5.7.7 | 2026-12-24 | — |
| `vue-tsc` | 3.4.5 | 2026-12-26 | `@vue/language-core` alpha 4.0.0-alpha.5 |

- `nuxt@4.7.1` engines: Node `^22.22.3 || ^24.15 || >=26`. It depends on `@nuxt/nitro-server` 4.7.1, which depends on `h3 ^1.15.11` and `nitropack ^2.14.0`; also `vue ^3.5.46`, `vue-router ^5.5.3`.
- `pinia@4.1.1` peers `vue ^3.5.11` and `typescript >=5.6`.

## State on the server

- Docs (state management): "Never define `const state = ref()` outside of `<script setup>` or `setup()` function. For example, doing `export myState = ref({})` would result in state shared across requests on the server and can lead to memory leaks." The documented replacement is `useState`, whose `init` should "return a new object ... on each call instead of a shared constant".
- The top level of `<script setup>` runs once per component instance. The top level of a plain `<script>` block runs once per module.
- Pinia setup stores call `ref()` inside `defineStore`'s function, which runs once per Pinia instance; `@pinia/nuxt` makes one per request.

## Runtime config

- "When adding `apiBase` to the `runtimeConfig.public`, Nuxt adds it to each page payload." Every other key of `runtimeConfig` is server-only.
- `NUXT_PUBLIC_<NAME>` overrides `runtimeConfig.public.<name>` at runtime; `NUXT_<NAME>` overrides a private key. A name must already be declared in `nuxt.config` to be overridden.
- `app.config.ts` (`defineAppConfig`): "Do not put any secret values inside `app.config` file. It is exposed to the user client bundle."

## Navigation

| Topic | Fact | Cite |
| --- | --- | --- |
| Return it | Route middleware: "redirect or route cancellation is handled by returning a value from the middleware". `navigateTo` and `abortNavigation` both return that value; `abortNavigation(error)` throws the error instead. | middleware docs; `nuxt@4.7.1` `dist/app/composables/router.js:261` |
| External URLs | An absolute URL throws without `{ external: true }`. With it, any host is accepted: the option is a boolean, with no list of allowed hosts. Script protocols are refused. | `nuxt@4.7.1/dist/app/composables/router.js:154-156` |
| `sendRedirect` | h3 1's `sendRedirect(event, location, code)` writes any location. | `h3@1.15.11/dist/index.mjs` |
| `createError` | It makes an error and returns it. Nothing happens until it is thrown. | `h3@1.15.11/dist/index.mjs` |

## Server routes

- `readBody(event)` returns whatever was sent; `readBody<T>(event)` only names a type. `readValidatedBody(event, parse)`, `getValidatedQuery` and `getValidatedRouterParams` run a validator and answer 400 when it fails.
- `event.path` and `getRequestURL(event).pathname` hold the path as it was sent. Seven Nuxt advisories in 2026 are about a path that a check and the router read in two ways: a dot segment, a double slash, another case, or an encoded slash.
- `vue-router`: "By default, all routes are case-insensitive and match routes with or without a trailing slash."
- `defineCachedEventHandler` (`cachedEventHandler` is its older name) caches by URL, plus the headers in `varies`, or by `getKey`. Request headers that `varies` doesn't list are removed before the handler runs, so a cookie or an `authorization` header reads as missing. `event.context` is passed through unchanged, so a user that middleware put there is the first caller's (`nitropack@2.14.0/dist/runtime/internal/cache.mjs:135-167,298`).

## HTML

- Vue escapes `{{ }}` and attribute bindings. `v-html`, `h("div", { innerHTML })` and JSX `innerHTML` do not. Docs (security): "User-provided HTML can never be considered 100% safe unless it's in a sandboxed iframe or in a part of the app where only the user who wrote that HTML can ever be exposed to it."

## Tooling and lint

| Tool | On `.vue` files | How it was read |
| --- | --- | --- |
| `vue-tsc` 3.4.5 | Checks script and template. With `typescript` 7.1.2 it stops at start: `ERR_PACKAGE_PATH_NOT_EXPORTED: './lib/tsc'`. It runs when `typescript` is TypeScript 6, also as the alias `npm:@typescript/typescript6@^6` (`vue-tsc/index.js`, `resolveTscPath`). | run |
| `vueCompilerOptions.strictTemplates` | Off by default. Off: `<Child titel="y" @nothing="f" />` and an unknown component `<Chidl />` pass. On: three errors. It is inherited through `extends`. | run |
| `tsrs` 7.1.0 | Doesn't read `.vue`. A `.ts` file that imports one gets TS2307 unless a shim declares it. | run |
| TypeScript 7.1 content mappers | `@vue/content-mapper` is 4.0.0-alpha.0 (2026-10-23), and `@vue/language-core` 4 is an alpha that peers `typescript >=7.1.0-beta`. No stable release. | npm |
| Nuxt | Writes `.nuxt/tsconfig.{app,server,shared,node}.json`, which the root `tsconfig.json` lists as `references`. Options are set through `typescript.tsConfig` in `nuxt.config`. | run, docs |
| Oxlint 1.99.0 | Lints each `<script>` block as a program of its own, with built-in rules and JS plugins. The template is not read, so no rule sees `v-html`. A JS plugin gets the real file name and only that block's text; nothing tells it whether the block is `setup`. | run |
| Oxlint's `vue` plugin | 46 rules, all about the script: 31 correctness, 10 style, 3 restriction and 2 suspicious. None reads the template. `no-async-in-computed-properties` and `return-in-computed-property` know `computed` only by its import from `vue`, so they are silent where Nuxt imports it by itself. | run, source |
| `eslint-plugin-vue` 10.14.0 as an Oxlint JS plugin | Loads. `no-v-html` and `no-mutating-props` report "Use the latest vue-eslint-parser" on every file, since Oxlint has no parser option. | run |
| Oxfmt 0.84.0 | Formats template, script and style. `vueIndentScriptAndStyle` defaults to `false`. | run |
| Stylelint 18.3.0 | Fails on `.vue` with `CssSyntaxError` without a custom syntax. `stylelint-config-html` 2.0.0 (2026-08-01) sets `postcss-html` for Vue, Svelte and Astro. | run, npm |

## Security advisories

Listed on 2026-12-30: 33 for `nuxt`, 7 for `@nuxt/nitro-server` (6 of them also for `nuxt`), 11 for `h3`, 3 for `@nuxt/devtools`, 2 for `nitropack` (the same two for `nitro`), 1 for `vue` (Vue 2), none for `pinia` or `vue-router`. Three of Nuxt's are duplicates of another.

| Subject | Advisories | Fixed in |
| --- | --- | --- |
| A path check that another spelling of the path gets past | GHSA-9v7c-q64q-vv33, GHSA-f3x9-2chm-73c8, GHSA-vjh5-4x84-xrqp, GHSA-hxvh-4h3w-prp9, GHSA-6gq8-jgmh-3ffp, GHSA-mm7m-92g8-7m47, GHSA-r99w-jh2x-3mg9 | 4.6.4 for the last of them |
| Middleware not run for `.server.vue` pages | GHSA-hg3f-28rg-4jxj | 4.4.6 |
| One visitor's data served to another | GHSA-wm8w-6qjm-cv43 (payload cache), GHSA-g8wj-3cr3-6w7v, GHSA-hf59-9xwc-2g4p (islands) | 4.6.4 |
| Redirects and script URLs | GHSA-c9cv-mq2m-ppp3, GHSA-fx6j-w5w5-h468, GHSA-934w-87qh-qr26, GHSA-jjm6-p2m9-9w4x, GHSA-vf6r-87q4-2vjf | 4.6.0 |
| Code execution on the server | GHSA-9473-5f9j-94wq (island props with the runtime compiler) | 4.5.1 |
| Error text shown to visitors | GHSA-96x6-fvhx-49hg | 4.6.4 |
| Nitro route rules | GHSA-9phm-9p8f-hw5m (open redirect), GHSA-5w89-w975-hf9q (proxy scope) | nitropack 2.13.4 |
| Developer machines | GHSA-279x-mwfv-vcqv (`@nuxt/devtools`, critical) | 3.3.1 |

`nuxt@4.7.1`, `nitropack@2.14.0` and `h3@1.15.11` are outside every listed range. Several 2026 advisories list no fixed version for Nuxt 3.

## Not determined

- When Vue's TypeScript 7 content mapper becomes stable.
- Whether Oxlint will read `.vue` templates.
