# Svelte 5.63 and SvelteKit 3.7: versions, runes, server-only code, redirects, CSRF, advisories, lint

What Svelte 5 deprecates, what SvelteKit 3 changed in configuration, environment variables and redirects, how it keeps server code out of the browser, how it checks form posts, which advisories hit it, and what type checkers, linters and formatters see in `.svelte` files. Facts only, dated 2026-12-30. Read from installed packages, docs and the GitHub advisory API; the results under [Tooling and lint](#tooling-and-lint) were run.

- **Versions:** `npm view <pkg> version time --json` on 2026-12-30.
- **Installed and read:** in a scratch folder with pnpm, build scripts ignored: `@sveltejs/kit@3.7.0`, `svelte@5.63.1` (run: 5.63.0), `@sveltejs/vite-plugin-svelte@7.4.0`, `@sveltejs/adapter-node@6.0.8`, `svelte-check@4.8.2`, `@sveltejs/ts-content-mapper@0.2.2`, `eslint-plugin-svelte@3.24.1`. Paths below are inside `@sveltejs/kit@3.7.0/src` unless they name another package.
- **Docs:** svelte.dev pages read as Markdown: load, auth, state management, server-only modules, environment variables, remote functions, `$app/state`, project types, TypeScript, migrating to SvelteKit 3, Svelte legacy overview, `.svelte.js` files; the `svelte-check` README.
- **Advisories:** every GitHub advisory affecting `svelte`, `@sveltejs/kit`, `@sveltejs/adapter-node`, `@sveltejs/adapter-vercel`, `devalue` and `svelte-check`, through `gh api /advisories`.
- **Run:** `oxlint@1.99.0`, `oxfmt@0.84.0`, `stylelint@18.3.0`, `svelte-check@4.8.2`, `typescript@7.1.2` and `tsrs@7.1.0` on a hand-written SvelteKit app.

<details>
<summary>Sources</summary>

- npm: `svelte`, `@sveltejs/*`, `svelte-check`, `eslint-plugin-svelte`, `svelte-eslint-parser`, `devalue`
- <https://svelte.dev/docs/kit/migrating-to-sveltekit-3>
- <https://svelte.dev/docs/kit/load>, <https://svelte.dev/docs/kit/auth>, <https://svelte.dev/docs/kit/state-management>
- <https://svelte.dev/docs/kit/environment-variables>, <https://svelte.dev/docs/kit/server-only-modules>
- <https://svelte.dev/docs/kit/remote-functions>, <https://svelte.dev/docs/kit/typescript>
- <https://svelte.dev/docs/svelte/legacy-overview>, <https://svelte.dev/docs/svelte/svelte-js-files>
- <https://github.com/sveltejs/language-tools/blob/master/packages/svelte-check/README.md>
- The GitHub advisories under [Security advisories](#security-advisories), at `https://github.com/advisories/<GHSA>`

</details>

## Versions and support

| Package | Latest | Date | Earlier |
| --- | --- | --- | --- |
| `svelte` | 5.63.1 | 2026-12-29 | 5.0.0 on 2024-10-19, 4.0.0 on 2023-06-22 |
| `@sveltejs/kit` | 3.7.0 | 2026-12-22 | 3.0.0 on 2026-10-01; 2.70.4 (tag `version-2`) on 2026-11-05 |
| `@sveltejs/vite-plugin-svelte` | 7.4.0 | 2026-12-21 | — |
| `@sveltejs/adapter-node` | 6.0.8 | 2026-12-22 | — |
| `svelte-check` | 4.8.2 | 2026-12-21 | — |
| `@sveltejs/ts-content-mapper` | 0.2.2 | 2026-12-21 | — |
| `eslint-plugin-svelte` | 3.24.1 | 2026-11-07 | peers ESLint 8.57, 9 and 10 |

- `@sveltejs/kit@3.7.0`: Node >=22.17; peers `svelte ^5.57.1`, `@sveltejs/vite-plugin-svelte ^7`, `vite ^8.0.12`, `typescript ^6 || ^7.1`.
- `svelte-check@4.8.2` peers `svelte ^4 || ^5` and `typescript ^5 || ^6 || ^7.1`.

## Runes and what they replace

| Svelte 4 | Svelte 5 | Status in 5.63 |
| --- | --- | --- |
| `export let name` | `let { name } = $props()` | Compiler warning `legacy_mode_deprecated`; an error in a component that uses runes |
| `$: double = count * 2` | `const double = $derived(count * 2)` | the same |
| `$$props`, `$$restProps` | `$props()` with a rest element | the same |
| `createEventDispatcher` | a callback prop | `@deprecated` in the types |
| `beforeUpdate`, `afterUpdate` | `$effect.pre`, `$effect` | `@deprecated`; throws at runtime in a component that uses runes (`lifecycle_legacy_only`) |
| `svelte/legacy` | — | Helpers that the migration script writes |
| `use:action` | `{@attach ...}` | Compiler warning `action_deprecated`, also for `use:enhance` |

- The compiler decides per component: one that uses a rune or `await` is in runes mode, every other one in legacy mode, unless `runes` is set (`svelte@5.63.1/src/compiler/phases/2-analyze/index.js:505`).
- Both warnings leave the exit code of a build and of `svelte-check` at 0, unless `svelte-check` runs with `--fail-on-warnings`.
- `.svelte.ts` and `.svelte.js` files may use runes outside a component. They are ordinary TypeScript or JavaScript otherwise.

## SvelteKit 3: configuration and imports

| SvelteKit 2 | SvelteKit 3 | Cite |
| --- | --- | --- |
| `svelte.config.js` | options of `sveltekit({ ... })` in `vite.config` | migration guide |
| `$env/static/*`, `$env/dynamic/*` | `src/env.ts` exports `variables = defineEnvVars({ NAME: { public, static, schema } })`; import from `$app/env/private` or `$app/env/public`. The old modules still work and warn at runtime. | `messages/shared-warnings.js:55` |
| `$app/environment` | `$app/env`; the old one still works and warns | `messages/shared-warnings.js:7` |
| `$app/stores` | `$app/state`; the old one throws | migration guide |
| `$lib` | `#lib`, through `imports` in `package.json` | migration guide |
| `Handle` and other hook types in `@sveltejs/kit` | `@sveltejs/kit/hooks` | migration guide |
| generated `.svelte-kit/tsconfig.json` | `"extends": "$app/tsconfig"` with your own `include` | docs /kit/typescript |
| `csrf.checkOrigin`, deprecated in 2.70.4; `false` turns the check off | removed; setting it fails the build | `core/config/options.js:94` |

## Server-only code

- `$app/env/private`, `$app/server`, `*.server.*` files and `server/` folders are server-only. A Vite plugin fails `dev` and `build` when code for the browser reaches one, also through other files (`exports/vite/plugins/guard.js`). GHSA-m9j8-jcmv-hp69 is a gap in it (3.0.0 to 3.1.0).
- The plugin follows imports, not values. What a `load` in `+page.server.ts` or `+layout.server.ts` returns is serialized into the page.
- A variable with `public: true` in `defineEnvVars` reaches the browser.
- Docs (state management): "Avoid shared state on the server". A module-level variable that a `load` or an action writes is shared by every visitor; the example is marked "NEVER DO THIS!".

## Redirects and errors

- `redirect()`, `error()` and `invalid()` throw by themselves and are typed `never`. Docs: "Make sure you're not catching the thrown redirect, which would prevent SvelteKit from handling it." `isRedirect(e)` and `isHttpError(e)` tell them apart (`exports/index.js:30-150`).
- `fail()` returns a value, which the action must return (`exports/index.js:226`).
- `redirect(status, location, { external })`: an external URL throws unless `external` is set. `true` allows any host but refuses `javascript:` and `data:`; an array is a list of allowed ones (`exports/url.js:40-67`). `@sveltejs/kit@2.70.4` takes no third argument and refuses no address (`src/exports/index.js:112-122` there).

## Requests, forms and access

- A POST, PUT, PATCH or DELETE with a form content type from another origin gets 403 (`runtime/server/csrf.js:3,53`). `csrf.trustedOrigins` lists exceptions, and `"*"` in it turns the check off (`exports/vite/index.js:506`).
- Routes are matched on the decoded path, while `event.url.pathname` stays encoded. Docs (auth): a check such as `event.url.pathname.startsWith('/admin')` "can be bypassed with the encoded equivalent `/%61dmin`"; they match `event.route.id`.
- Docs (load): layout `load` functions don't run on every request and run at the same time as page `load` functions. "Always prefer checks in `+page.server.js` over `+layout.server.js`"; a guard in a layout needs every child page to `await parent()`.
- `request.json()` and `request.formData()` return whatever was sent. `RequestHandler` and `Actions` don't validate.
- Remote functions (`query`, `command`, `form`, `prerender` from `$app/server`, behind `experimental.remoteFunctions`) take a Standard Schema first. With none, they refuse an argument with 400. `'unchecked'` hands the argument on as it came.
- `cookies.set` defaults to `httpOnly: true`, `sameSite: "lax"` and `secure: true`, except in dev and on `http://localhost` (`runtime/server/cookie.js:75-78`).

## HTML

- Svelte escapes `{value}` and attributes. `{@html value}`, `innerHTML` bindings and the `render` function of `createRawSnippet` do not.

## Tooling and lint

| Tool | On `.svelte` files | How it was read |
| --- | --- | --- |
| `svelte-check` 4.8.2 | Checks script, template and compiler warnings. With TypeScript 7.1 it calls its support "experimental", and needs `@sveltejs/ts-content-mapper` plus a `contentMappers` entry in the tsconfig; without them it fails and says so. | run |
| TypeScript 7.1 and `tsrs` 7.1.0 | Both read `contentMappers`, only with `--runExternalCode` (TS18068 without it). A wrong type in a component is then reported by `tsrs --noEmit --runExternalCode`. The entry is inherited through `extends`, also from a package. | run |
| `oxlint --type-aware` 1.99.0 | Refuses a tsconfig with `contentMappers` ("Content mappers require the '--runExternalCode' command line flag to be enabled"), and then reports nothing that needs types in any file of that project. With the entry only in a second file (`"extends": ["./tsconfig.json", …]`) that `tsrs` or `svelte-check` is pointed at, both the lint and the check find their mistakes. | run |
| `$app/tsconfig` | Sets `types: ["$app/types"]`, `lib`, `paths` and `rootDirs`. A config listed after it in `extends` that sets `types` breaks `$app/env/private` (TS2307). | run |
| Route files | "SvelteKit route files are not typed implicitly" with TypeScript 7: `load`, `actions` and handlers need a type from `./$types`. | `svelte-check` README |
| Oxlint 1.99.0 | Lints each `<script>` block as a program of its own, with built-in rules and JS plugins. The markup is not read, so no rule sees `{@html}`. Nothing tells a JS plugin whether a block is `<script module>`. A `<script …>` written inside a template literal in the markup (JSON-LD through `{@html}`) is taken for a block too, and the file fails with a parse error. | run |
| Oxlint built-in rules for Svelte | None: there is no `svelte` plugin among the 889 rules. | run |
| `eslint-plugin-svelte` 3.24.1 as an Oxlint JS plugin | Loads. Rules about the script reported (`prefer-svelte-reactivity` on a mutated `Set`, `no-navigation-without-resolve` on `goto()`). Rules about the markup were silent on a file with a mistake (`no-at-html-tags`, and the same navigation rule on `<a href>`): Oxlint has no parser option, so the tree of `svelte-eslint-parser` never exists. | run |
| Oxfmt 0.84.0 | Formats markup, script and style with no option set. | run |
| Stylelint 18.3.0 | Fails on `.svelte` with `CssSyntaxError` without a custom syntax. `stylelint-config-html` 2.0.0 sets `postcss-html`. | run, npm |

## Security advisories

Listed on 2026-12-30: 26 for `@sveltejs/kit` (2 are duplicates), 14 for `svelte`, 16 for `devalue`, 3 for `@sveltejs/adapter-node`, 2 for `@sveltejs/adapter-vercel`, none for `svelte-check`.

| Subject | Advisories | Fixed in |
| --- | --- | --- |
| Server secrets in the browser bundle | GHSA-m9j8-jcmv-hp69 (high) | 3.1.1 |
| Remote functions: crash, memory, mixed-up results | GHSA-3r8g-jcqq-3p5j, GHSA-6cf5-gc4q-fm3x, GHSA-wqjv-9729-c5q2, GHSA-866w-xmhq-wj7x, GHSA-hgv7-v322-mmgr, GHSA-fpg4-jhqr-589c, GHSA-88qp-p4qg-rqm6, GHSA-vrhm-gvg7-fpcf, GHSA-j2f3-wq62-6q46 | 3.1.1 |
| Redirects and scripts from another site | GHSA-rqp5-r3wg-vg35, GHSA-pfhg-q3qv-9q6r | 3.1.1 and 2.70.4; 3.0.0 |
| CSRF | GHSA-5p75-vc5g-8rv2, GHSA-gv7g-x59x-wf8f | 1.15.1, 1.15.2 |
| Body size limit | GHSA-2crg-3p73-43xp | 2.57.1 |
| Cross-site scripting in server rendering | nine for `svelte` in 2026, among them GHSA-f3cj-j4f6-wq85, GHSA-rcqx-6q8c-2c42, GHSA-pr6f-5x2q-rwfp | 5.55.7 |
| Serialized data | 16 for `devalue`, most of them denial of service | 5.9.3 |

`@sveltejs/kit@3.7.0`, `svelte@5.63.1` and `@sveltejs/adapter-node@6.0.8` are outside every listed range.

## Not determined

- When `svelte-check` drops "experimental" from its TypeScript 7 support.
- When remote functions leave `experimental`.
