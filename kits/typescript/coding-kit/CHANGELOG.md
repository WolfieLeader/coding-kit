# Changelog

All notable changes to `coding-kit` are documented in this file.

## 0.7.0

### Added
- **`no-stale-write` reports a one-time thing that two requests can spend.** A function looks up a code, a token or an invitation as unused (`usedAt: null`, `used: false`, `isNull(codes.usedAt)`), and then marks it by its ID alone. Two requests at once both find it. Put the condition in the `where` of the write, and go on only when a row changed. It reads Prisma and Drizzle, and takes `return true`, `res.json(…)` and `res.cookie(…)` for an answer.
- **`coding-kit ratchet-diff`** compares the files that a branch touches with where the branch started, and fails when it adds suppressions (`oxlint-disable`, `@ts-expect-error`, `noqa`, `nolint`, `#[allow(…)]`) or `TODO` and `FIXME` markers. Old ones stop nobody: 3 to 3 passes, 3 to 4 fails. With `--command` it counts each rule that a linter reports, and `--shadow` reports without failing, to try a stricter rule on real pull requests first.
- **The same check as a script and as a workflow to copy:** `repo/verify/ratchet-diff.ts`, and `github-actions/templates/ratchet-diff.yml` with one job that stops a pull request and one that only reports.
- **`coding-kit pr-stats`** writes the size part of a pull request's description from `git diff --numstat`: lines of code, tests and docs, a ten-block bar, a table by folder, and the files to read first. It warns above 500 lines of code (`--max-app-lines`), and `--json` prints the same for a script.
- **A pull request template, `repo/pull_request_template.md`,** that a reviewer reads in ten seconds: what changes for people, the size, before and after, confidence, risk, and the checks with their commit. Copy it to `.github/`.
- **`repo/verify/check-pr.ts`** refuses a title that is no Conventional Commit or names two scopes, and warns about the size, or fails with `--strict-size`. `--release-brief` drafts the description of a release, with each `Breaking:` line of its commits.
- **`repo/verify/signoff.ts`** runs local `verify` (`CI=true`, failing closed on missing tools) on an open pull request's clean, pushed commit and posts the commit status `signoff` with core `gh api` (no `gh` extension). It refuses shared/default branches, uncommitted/untracked/`--skip-worktree`/`--assume-unchanged` files, stacked bases without `signoff` or `Verify`, override env vars (`SKIP_*`, `VERIFY_BASE`, `TURBO_SCM_BASE`, `GH_REPO`), and branches that edit guarded verifier/hook/workflow/exec files unless run by a person with `--allow-verifier-change`.
- **SQLite `PRAGMA defer_foreign_keys = ON` rebuild guard (`sql/scripts/check-migrations.sh`):** `sqlite-drop-table` now rejects table rebuilds relying on `PRAGMA defer_foreign_keys = ON` (which does not stop `ON DELETE CASCADE` or `ON DELETE SET NULL`), alongside SQLite/D1 `batch()`, Postgres `READ COMMITTED`, `IS DISTINCT FROM` backfill, and PlanetScale `pg_strict` runner (`sql/templates/pg-migration-runner.ts`) templates and docs.
- **Dated temporary exceptions on `override()`, `ignorePatterns`, and inline disables:** `override()` and `ignorePatterns` accept optional `expires` (`YYYY-MM-DD`, at most 30 days ahead), `issue` (`#N` or URL), and `deleteWhen` (deletion trigger). `defineCodingKitConfig()` fails once `expires` passes (UTC), while `defineVitePlusCodingKit()` omits expired entries so builds and rollbacks keep working and `checkEffectiveConfig()` reports them. `coding-kit/disable-needs-reason` validates inline `expires: YYYY-MM-DD (#N) <deletion trigger>` markers (`maxExpiryDays` cap 30; `today` refused in committed configs) while keeping permanent documented exceptions unchanged.

### Changed
- **Diff-aware pull-request CI (`github-actions/templates/verify.yml` and `repo/verify/verify.ts`):** `verify.yml` now runs diff-aware `pnpm verify` on pull requests and `pnpm verify --full` on `main` pushes and merge groups, while `verify.ts` automatically promotes to the full suite whenever verify scripts, `verify.yml`, or `tools.tsv` change.
- **The agent settings and their hook (`repo/claude/`) allow bare `pnpm signoff` on routine pull requests** while blocking every bypass path: flags/args/env overrides on `pnpm signoff`, self-signing branches that edit check scripts, `.github/`, hooks/settings, `Makefile`/`GNUmakefile`, `package.json` `verify`/`signoff` scripts, or `pnpm-workspace.yaml` `nodeOptions`/`scriptShell`, direct `signoff` scripts/runners, `gh signoff`, `gh api` writes to `statuses`/`check-runs`, and `gh extension` mutations. `Edit(...)` prompts protect signoff and verify scripts.
- **`repo/verify/check-diff-integrity.ts` lists changes to `scripts/ratchet-diff.ts` and `scripts/signoff.ts`,** as it does for the other scripts that decide what passes.
- **`OverrideInput` and `ReasonedIgnore` are union types** so TypeScript refuses `expires` without `issue` and `deleteWhen` at compile time (`interface X extends OverrideInput` no longer compiles; use type intersection or `satisfies`).

### Fixed
- **`no-stale-write`** no longer takes Prisma's `isolationLevel: "ReadCommitted"` for a stricter transaction. It passes a read and a write that stand together in a lock helper (`withLock(key, …)`, `redlock.using(…)`), an `await lock.acquire(key)` before the read, and a stricter level that stands in a const.
- **The loudest rules make fewer false reports**, measured on the public code in `corpus/`. One report that was labeled as real there is gone: a wait that shows that no socket opens.
- **`no-real-time-wait-in-tests`** passes a function that calls itself again until something changes, `setTimeout(resolve)` without a time, the same check right before and after the wait, and a timer that is cleared or `unref()`'d when something else ends the promise.
- **`require-fetch-deadline`** passes an address that starts at `location.origin` or `location.pathname`, and a service worker that hands on `event.request`. An address with two forms passes only when each is the site's own.
- **`no-unfailable-test`** takes `screen.getByText("Paid");` of Testing Library and `cy.get("li");` of Cypress for a check, when it is the whole statement.
- **`env-only-in-config`** passes what the system and npm say about themselves (`APPDATA`, `npm_execpath`), and Next.js's `NEXT_RUNTIME`.
- **`no-plain-secret-compare`** passes a count (`const token = ++latest`) and the `skipToken` of TanStack Query.
- **`no-sensitive-output`** passes an error of your own class that the code makes there of fixed texts, and that no later line changes. It now reports an error of your own class that gets another text later (`error.message = e.message`).
- **`no-shell-exec`** passes the `pid` of Node's own `process` and of a program that the file started.
- **`no-raw-sql-sinks`** passes the `randomUUID()` of `node:crypto`, **`safe-redirect`** a cache whose key the request made, and **`structured-logs`** the `log` of `@clack/prompts`.

## 0.6.1

### Changed
- **The Opengrep rules are two to four times as fast.** Opengrep ran each of them twice on TypeScript, and went over every file, also one without a word of a request. On a public repository with 1,224 files, a scan with `--enable-interfile` and two cores goes from 43 to 19 seconds.
- **They follow input under a name of its own:** `({ input: link })` in tRPC, `({ data: form })` in TanStack Start, and `{ params: route }` in Next.js.

### Fixed
- **The Opengrep rules no longer miss input that has the name of a field in an inline type,** such as `query` in `const { query } = req`, with `rows as { query: string }` further down. Opengrep 2.2.0 takes the two for one.
- **Opengrep 2.2.0 crashed on a file with an `if`, a loop or a `try` that starts with `(a as B).c = …`,** and left all of it out. With these rules it does so only when a check of a host or a folder comes before that line.

## 0.6.0

### Highlights
- **On Oxlint 1.100, update this package too.** There, 0.5.0 no longer reports a blanket `/* oxlint-disable */`, or a file-wide disable of `disable-needs-reason`, so one comment turns every kit rule off without a word.

### Added
- **React Native and Expo:** `runtime: "react-native"`, `framework: "expo"`, and `coding-kit/tsconfig/react-native.json`. A package without them gets the same config as before.
- **`nativeModules: "expo" | "nitro" | "turbo"`** says how a package writes its own native modules, and bans the other two and the legacy bridge.
- **`react-native-security`** reports a sign-in token in `AsyncStorage` or in MMKV with no key or one that ships with the app, a link from outside that `Linking.openURL` opens unchecked, a `WebView` that lets any page or file in, a value written into injected JavaScript, and plain HTTP that is switched on for the whole app.
- **`react-native-footguns`** reports text outside `<Text>`, a long list inside a `ScrollView` of the same direction, and, with `nativeModules`, the legacy bridge.
- **A template to copy, `templates/native-modules/check-native-modules.ts`,** reports a method or an event that TypeScript names and Swift or Kotlin doesn't have.
- **Vue and Nuxt:** `frontend: "vue"` and `framework: "nuxt"`. All 46 of Oxlint's Vue rules are decided, 28 of them on. The new `nuxt-security` reports middleware that protects pages by their path, a cached route that answers with one user's data, and a `ref` through which all visitors share one user's data.
- **Svelte 5 and SvelteKit:** `frontend: "svelte"` and `framework: "sveltekit"`. The new `sveltekit-security` reports a path check in `handle`, a login check that sits only in a layout, a secret that `load` returns, and a CSRF check that is off. The new `svelte-runes` reports Svelte 4 syntax, and an effect that should be `$derived`.
- **`tsconfig/vue.json` and `tsconfig/svelte.json`.** Keep the second one out of `tsconfig.json`, where it stops `oxlint --type-aware`.
- **5 zero-dependency `coding-kit/*` `html-validate` rules** enabled by default in `htmlValidateConfig()`: `coding-kit/no-zoom-lock`, `coding-kit/no-positive-tabindex`, `coding-kit/no-target-blank-opener`, `coding-kit/no-javascript-url`, and `coding-kit/no-unsafe-iframe-sandbox` (all decode HTML5 character references before checking attributes).
- **`htmlValidateConfig()` options:** `mode: "document" | "fragment"` (disables `missing-doctype`, `heading-level`, and `no-missing-references` for partials), `htmx: true` (registers `hx-*` global attribute metadata), and optional file-scoped `exceptions` via `files`.
- **`stylelintConfig()` `baselineIgnore` option** (exported type `StylelintBaselineIgnore`) forwarding `ignoreAtRules`, `ignoreProperties`, `ignoreFunctions`, `ignoreSelectors`, and `ignoreUnits` to `plugin/use-baseline`, plus exported `HtmlValidateMode` type from the package root.

### Changed
- **Built and tested on Oxlint 1.100.0,** Oxfmt 0.85.0, Knip 6.59.0, `@effect/tsgo` 0.81.1, `oxc-parser` 0.165.1, `oxc-resolver` 11.25.1 and `stylelint-plugin-use-baseline` 1.6.0. The peer ranges stay as they are. Only `@effect/tsgo` adds rules, `reexportBarrelImport` and `reexportNamespaceImport`. Both are off, because they need a list of packages.
- **The GitHub Actions kit pins zizmor 1.34.0.** Its new `weak-keygen` is off, because it reports `ssh-keygen -t ed25519`. `unsafe-checkout` is now called `dangerous-checkout`. Copy `zizmor.yml` again.
- **The Docker kit pins hadolint 2.19.0,** which reports every ShellCheck finding of a `RUN` and not only one, so a Dockerfile that passed can fail.
- **`repo/tools` pins lychee 0.25.0 and rumdl 0.4.5.** lychee's Linux builds now need glibc 2.39, which Ubuntu 24.04 has and 22.04 doesn't.
- **`repo/AGENTS.md` has a proof budget:** how much to check for each kind of change, and when to stop. It also says what the implementer runs and what the reviewer runs.
- **`templates/testing/vitest.config.ts` leaves out `.worktrees/`.**
- **`no-public-env-secret`** reports a secret in the `extra` of an Expo `app.config.ts`, which ships inside the app.
- **`no-token-in-web-storage`** also finds a token in an object that has a name first: `const session = { accessToken }`, then `JSON.stringify(session)`.
- **`no-plain-http`** reads `fetch` from `expo/fetch`, and Oxfmt leaves the generated `expo-env.d.ts` alone.
- **`frontend: "react"` and `frontend: "effect-ui"`** ban `vue` and `svelte`, as `"vue"` and `"svelte"` ban React and Effect UI.
- **`throw-route-answers`** reads Nuxt's `navigateTo()` and `createError()`, and SvelteKit's `fail()`, `redirect()` and `error()`.
- **`require-server-input-validation`** reads `readBody<T>(event)` in Nuxt, and `"unchecked"` remote functions in SvelteKit.
- **`no-raw-html-sinks`** reads Vue's `h()` and JSX, and Svelte's `createRawSnippet()`.
- **`safe-redirect`** reads Nuxt's `navigateTo()`, h3's `sendRedirect()`, and SvelteKit's `redirect()` with `external: true`.
- **`no-public-env-secret`** reads `NUXT_PUBLIC_*`, Nuxt's `runtimeConfig.public`, and SvelteKit's `defineEnvVars` and public env modules.
- **`disable-needs-reason` locks 11 more rules** against inline comments: `no-code-from-input`, `no-raw-html-answer`, `no-proto-merge`, `no-dropped-check`, `no-host-header-link`, `no-plain-http`, `no-public-cache-with-cookie`, `no-public-env-secret`, `no-token-in-web-storage`, `require-origin-check` and `require-token-checks`. `LOCKED_KIT_RULES` has them too. Lift one with `override({ files, rules, reason })`.
- **`checkEffectiveConfig()` refuses a `lockedRules` or `sensitiveWords` list that leaves out a built-in item,** and not only an empty one.
- **`checkEffectiveConfig()` holds the boundaries too:**
  - Turning off `no-restricted-imports`, `no-restricted-globals`, `no-restricted-properties`, `no-restricted-import-names` or `import-boundaries` needs a reason, and never holds for a whole source tree. An override that drops one of the root's `policies` or `paths` needs a reason too.
  - Each ignore pattern needs a reason: `ignorePatterns: [{ files, reason }]`. Patterns that skip most of the code together are refused, and so is a whole package such as `apps/backend/**`, `libs/core/**` or `**/backend/**`, with a reason too. Name the folder in it that a tool writes: `packages/api-client/src/generated/**`.
  - `backend/**` at the root, and `app/**` or `pages/**` in a package, count as a whole package.
  - `paths.scripts` frees a whole package only when a folder in its path says what it is, such as `packages/scripts/**`. `docs`, `demo`, `dev`, `sandbox` and `playground` say no such thing: `apps/docs` is a site.
  - An override that lifts or shortens the bans of `domainPurity()` for some of its files needs its own `override({ files, rules, reason })`. No reason holds for a glob of the whole source tree, such as `src/**`: put that override before `domainPurity()`.
- **`domainPurity()`** also bans `bun:*`, `cloudflare:*`, `Bun`, `new Date()`, `performance.now()`, `Temporal.Now`, `crypto.randomUUID()`, `crypto.getRandomValues()`, and each of them through `globalThis`. `allowDate` and `allowMathRandom` allow the clock and the random values.
- **`checkArchitecture()`** reports a file that it can't read, a `require()`, a path in backticks, in parts (`"../" + "b/index.ts"`), in a `const` or with a cast, a subpath that a package's `exports` doesn't offer, and a loose file in `src/routes` when `src/routes/*` is a root. It asks no `tsconfig.json` path for SvelteKit's `$app/*`, `$env/*` and `$service-worker`.
- **Three rules leave to Oxlint and the compiler what those report already:**
  - `require-catch-binding` reports a `catch { … }` that does something with no binding, and `void error`. An empty block is `no-empty`'s, and an unread binding is `no-unused-vars`'s. That one skips `.vue`, `.svelte` and `.astro` files, so the kit's rule still reports it there.
  - `no-json-parse-cast` reports only `as unknown as T` in a TypeScript file. A plain `as T` is `typescript/no-unsafe-type-assertion`'s, which a comment with a reason can turn off. In a component it reports every cast, as before.
  - `no-boolean-sort-comparator` reads only JavaScript and components. In a TypeScript file it is TS2345.
- **`unicorn/no-abusive-eslint-disable` is off.** `disable-needs-reason` reports the same comments, and no comment can turn that one off.
- **Rules skip more files.** 32 more of them look at the text of a file first, and leave it out when it has nothing for them: `no-plain-http` leaves out 84% of the files in two public repositories, and `require-token-checks` 99%.
- **`no-dynamic-regexp`** reports the same `new RegExp(…)` on each round of a loop, a part of the request in `text.match(…)`, and `RegExp` under another name.
- **`require-token-checks`** asks `verify` of `jsonwebtoken` for `algorithms`, and `verify` of `hono/jwt` for `iss` or `aud`. Reading `payload.iss` is no longer a check: compare it.
- **`safe-redirect`** reads TanStack Router's `to`, an imported `NextResponse` under another name, Astro's destructured `redirect`, `location.host`, `hostname` and `protocol`, and `new Headers()` with any name. A helper in the same file whose name says "safe" no longer passes when nobody can tell what it does.
- **`bounded-decompress`** reads Bun's own functions and the stream classes of `node:zlib` and `fflate`.
- **`no-raw-html-answer`** reads SVG and XHTML answers, `NextResponse`, Hono's `c.body`, Fastify's `reply.type(…).send(…)`, and an Express `res.send(req.query.q)` with no tag in it.
- **TanStack Start and Next.js keep the server rules** also where `runtime` names a browser only: `env-only-in-config`, `no-raw-sql-sinks`, `no-sensitive-output`, `require-secure-cookie-flags`, `require-select-columns` and the Drizzle rules.
- **`no-public-env-secret` runs wherever code reaches a browser,** in an Astro project without a UI framework and in a browser library too. It also reads names such as `*_AUTH_TOKEN`, `*_SIGNING_KEY` and `*_DATABASE_URL`, the `env` of `next.config`, and a client `envField` of Astro.
- **`tsconfig/nextjs.json` has `"types": ["node"]`,** so `process` and `Buffer` have a type.
- **`nextjs-security`** reports `images.dangerouslyAllowLocalIP: true`, and a request API in a helper that a cached function calls.
- **`react-effect-discipline`** asks for a cleanup also when the dependency array is missing. An effect that only sets state is left to React's own rules.
- **`use-tanstack-query-stable-client`** reads your own hooks, and reports `useRef(new QueryClient())`, `useMemo` and `useState(new QueryClient())`. One in an event handler passes.
- **`no-tanstack-query-void-query-fn`** reports a path that gives nothing, such as `if (!id) return;`, in every call that takes a `queryFn`.
- **`react-no-leaked-render`** looks into `?:`, `??` and `rows.map(…)`.
- **Stylelint `motion` layer:** moved `declaration-property-value-disallowed-list` onto `on: ["motion"]` in `stylelintDecisions` (keeping `docs/tools/stylelint.md` in sync) and extended it to catch implicit `all` in `transition` / `-webkit-transition` shorthands (including `calc(...)` and nested easing functions) while allowing `none`, CSS-wide keywords, explicit properties, and `var(...)`.
- **`htmlValidateConfig()` exception validation:** unknown or empty rule names in `exceptions` now throw immediately.

- **`defineVitePlusCodingKit()` turns `typeCheck` on,** because `vp check` checks types only with it. Set `typeCheck: false` when you run `tsrs` by itself.
- **The Effect rules run only with `style: "effect"`.** `style: "plain"` bans `effect`, so they found nothing there and read every file with a `useEffect`.
- **`ioredis`, `kafkajs`, `nats` and `winston` are banned on Bun too,** in a program that is no service.
- **`coding-kit zod-prebuild` imports `zod/mini`** for a module with only `zod/mini` schemas, and `validate()` no longer parses twice where the answer is certainly no. Run it again: `--check` fails on the old file. `--assert-only` also writes a function for `validate()` that builds no output.
- **`no-raw-sql-sinks`** reports a `string` parameter or an imported value in `sql.raw(…)` and `sql.identifier(…)`, where nothing in the file shows that it is safe. The name of a table's own column passes, as in Drizzle's upsert: ``sql.raw(`excluded.${users.lastLogin.name}`)``.
- **`require-select-columns`** reports a list with no `where` and no `limit` that goes to a client.
- **`effect-error-channel`** leaves four matters of taste alone, and reads callbacks in `Effect.fn`, more of Effect 4's combinators, and `findFirst` and `findMany` in a loop.
- **`effect-server-security`** reports `MaxBodySize` through `Layer.provide`, which sets no limit, and an HTTP client without a deadline.
- **`no-query-in-loop`** reads a function of the same file that the loop calls, and `Effect.fn` in `Effect.forEach`.
- **`no-pooled-session-state`** reports `RESET`, temporary tables, `PREPARE` and `DEALLOCATE`.
- **`no-module-state`** knows `pg`, `cloudflare:sockets` and `@valkey/valkey-glide` on Workers, reads `export default`, and reports a `ManagedRuntime` that keeps a Postgres client, Drizzle's or that of `@effect/sql-pg`.
- **`jsx-a11y/no-redundant-roles` is on,** since Oxlint 1.100 takes exceptions for an element. `<button role="button">` is reported, and `<ul role="list">` passes: without it, VoiceOver in Safari drops a list with no bullets.
- **`no-identical-branches`** lets two branches pass that differ only for the compiler: another `satisfies` type, or another overload after `typeof x === "string"`.
- **`no-unfailable-test`** counts `execFileSync`, `execSync` and a `throw` of the test itself as a check.
- **`prefer-zod-validate`** no longer reports `z.record(value)`, which TypeScript refuses.
- **`design-system-footguns` reports two more things,** and has an option for each kind.
  - `banFocusRingRemoval`: `outline-none` on a button or a link with no other focus style, which hides where the keyboard is (WCAG 2.4.7).
  - `banDynamicClasses`: `` `w-[${width}px]` ``, a class that Tailwind never writes. `no-arbitrary-values` reported it before.
  - `banViewportHeight` and `banWideTransition` split what `banFootgunClasses` turned off together.
  - It also reads `h-[100vh]`, classes in a `const`, a list of several strings in `cn()`, and `outline-*` colors. `enforceLogical` reads `float-*`, `clear-*` and `scroll-m*`/`scroll-p*`.
- **`no-zoom-lock` runs on every page,** in Vue, Svelte, Effect UI, Astro and plain browser code too. It also reports a `maximum-scale` below 2, `user-scalable=false`, and a `const` that `viewport` or `generateViewport` uses.
- **`require-image-dimensions`** no longer takes `relative`, `dark:invert` and other Tailwind classes for names from a stylesheet, reads each branch of a condition on its own, and counts `h-full` and `max-h-full` only in a box with a height.
- **`no-arbitrary-values` lets a list of names pass by default,** such as `transition-[width,height]`. Set `allowKeywordProperties: false` for the old way. `100%`, `minmax(0,1fr)` and `--alpha(…)` pass too.
- **`no-raw-colors`** reads Tailwind 4's `inset-ring-*`, `inset-shadow-*`, `text-shadow-*`, `drop-shadow-*` and `scrollbar-*`, its four new grays, `[red]`, `hwb()`, `color-mix()` and `light-dark()`, and classes in a `const`. `allow` lets one file keep one class.
- **`no-static-element-id`** reads loops, `Array.from()`, and functions inside a `.map()`.
- **`hono-security-and-rpc`** says that `hono/cloudflare-pages` is gone. It named a package that doesn't replace it. An `origin` function of `cors()` that asks only `o.endsWith("example.com")`, `o.startsWith("https://")` or `o.includes(…)` is reported, also of `new URL(o).hostname`, and so is a predicate like that in Effect's `allowedOrigins`, and `c.req.header("Origin") ?? ""` with a list after it is not.

### Removed
- **Six rules, 109 → 103.** Take their names out of your own config and out of your disable comments.
  - `effect-no-legacy-v3`: with Effect 4, each old name is a compile error.
  - `drizzle-no-legacy-v0-api`: with Drizzle 1.0, `relations` is a compile error, and `typescript/no-deprecated` reports `.enableRLS()`.
  - `effect-pipe`, `zod-schema-name`, `require-readable-spacing` and `no-style-assertions`: taste, with no bug behind a report.

### Fixed
- **`vp check` keeps its snapshot of the config,** so it reads `vite.config.ts` once. The overrides held a Symbol, which it can't write down.
- **`disable-needs-reason` reports on the comment itself,** no longer at the end of the file, where Oxlint 1.100 lets a disable hide it. Two comments on one line that hide each other's report stop the run with an error.
- **`disable-needs-reason` and `repo/verify/verify.ts` read spaces as Oxlint does.** A U+FEFF beside a dash hid the rest of the rule list from both, so a comment could turn off a locked rule. Copy `verify.ts` again.
- **Attacks that got past a rule:**
  - **`no-invisible-characters`:** a joiner beside a straight quote, a space or a dot, Mongolian's selectors with no Mongolian letter before them, and a raw U+2028 or U+2029.
  - **`import-boundaries` and `deep-module-boundaries`:** `require()`, `import x = require()`, the type `import("pg").Pool`, and a module name in a `const`. The first reads `./src/**` as `src/**`, and the second follows `@/`, `~/` and `#/`.
  - **`disable-needs-reason`:** a locked rule under its plugin's long name, `eslint-plugin-coding-kit/no-shell-exec`.
  - **`no-code-from-input`:** `createRequire`, `new Worker(path)`, `node:vm` under another name or through `.call`, `import()` of a `data:` address, `v8.Deserializer`, and `Function` through `Reflect.construct` or `.constructor`.
  - **`no-shell-exec`:** `sh -c -- cmd`, `bash -c -e cmd`, PowerShell's short flags and `cmd /k`.
  - **`no-plain-secret-compare`:** PINs and codes for sign-in, constants in capitals, secrets behind a `const`, and `startsWith`.
  - **`require-origin-check`:** `addEventListener("message", …)` with no `window` before it, and a secret that is sent through a variable.
  - **`no-dropped-check`:** `void timingSafeEqual(a, b)`, and `safeParse` imported by name.
  - **`no-weak-crypto`:** `new Uint8Array(12).fill(0)` as an IV, SHA-1 in the keys of Web Crypto, `des3` and `desx`.
  - **`websocket-server-security`:** an `Origin` that the code only logs, and `new WebSocketServer()` with no options.
  - **`no-plain-http`:** public IPv6 addresses and `node:http`. **`no-host-header-link`:** `new URL(path, req.url)` in a message, and `url.host = req.headers.host`.
  - **`no-tls-verify-off`:** a longer `checkServerIdentity` that checks nothing, and `DrizzlePostgresClient` for Effect.
  - **`no-raw-html-sinks`:** `srcdoc` and `allow-scripts` in capitals.
  - **`nextjs-security`:** an inline SVG policy with `sandbox allow-scripts`, or with "sandbox" in an address, and a cached page that is exported by its name.
  - **`astro-security`:** middleware by its name, in `sequence(…)`, and with the path in a variable; `security` in a const; an `allowedDomains` entry with no `hostname`.
  - **`require-server-input-validation`:** `createServerFn` in a const, a factory or under another name, a `ctx` handed to a helper, `(d: Save) => ({ ...d })` as a validator, `export const save = doSave`, and `URL.parse(raw)` as a check.
  - **`throw-route-answers`:** `redirect({ throw: false })`, and a `throw error` in a function inside the `catch`. Its fix no longer throws into the `catch` around it.
  - **`no-token-in-web-storage`:** `token.trim()`, `btoa(token)` and `const { setItem } = localStorage`.
  - **`no-raw-sql-sinks`:** `sql.raw.call(…)`, `Reflect.apply(sql.raw, …)` and `const { raw } = d.sql`.
  - **`drizzle-write-needs-where`:** a check of the opposite, `if (!where)`, and a `.where(…)` that only one branch adds.
  - **`drizzle-no-outer-db-in-tx`:** `getDb()`, a destructured `db` or `tx`, `tx` as the second parameter, a `withTx` that ignores its `tx`, and a helper of the same file.
  - **`drizzle-sql-traps`:** `and(maybe, ...filters)`, and `decode: "jit"`.
  - **`no-stale-write`:** destructured columns, `onConflictDoUpdate`, and "FOR UPDATE" in a query of another table.
  - **`database-clock`:** `Date.now()`, `.toISOString()`, `Temporal.Now`, and columns without a name of their own.
  - **`schema-table-exports`:** `export * from "./queries.ts"`.
  - **`hono-security-and-rpc`:** `cors` under another name, an `origin` function with a name, a block or a `?:`, loose looks at the origin such as `startsWith("https://")`, and route handlers by their name.
  - **`require-openapi-routes`:** handlers by their name, `app.on(…)`, and a path or options in a const.
  - **`require-server-input-validation`:** `parseBody()`, a cast body, and one that is spread into a row.
  - **`effect-server-security`:** imports from a subpath or under another name, and a named `fetch`, an exported `GET` and a route that build the app each time.
  - **`effect-ui-security`:** a development flag the wrong way round, secrets in `TaggedStruct`, `Class` and `TaggedClass`, `srcdoc` in capitals, and `data:text/html`.
  - **`prefer-zod-validate`:** `compile` and `compileFn` by name, from every entry point of zod.
  - **`coding-kit/no-javascript-url` of html-validate:** a link inside an `<svg>`, also with `xlink:href`.
  - **Stylelint `motion` layer:** a `transition` of `all` whose time is in `min()`, `max()`, `clamp()` or a deeper `calc()`.
- **False reports that are gone:** `require-image-dimensions` on a size in `style`, a `data:` address, a CSS Module, a box that a stylesheet sizes, and an image that stands alone with a fixed height; `design-system-footguns` on `transition-all hover:text-nowrap`; `no-inline-styles` on `Object.keys(vars)`; `coding-kit/no-zoom-lock` of html-validate on `width=device-width;user-scalable=true`; `hono-security-and-rpc` on a validator whose own schema holds no secret, and on an `onError` that redirects; `effect-error-channel` on `Effect.catch(() => Effect.void)`, `timeoutOrElse` and clean-up; `require-openapi-routes` on a client's `post("/users", …)`; `require-server-input-validation` on SolidStart's `query()` that looks something up by a text or a number; `react-no-leaked-render` on `first + last` and `limit`; `create-route-property-order` on `createRoute` of `@hono/zod-openapi`; `react-effect-discipline` on a `fetch` in a listener that has a name; `no-plain-secret-compare` on DKIM records, resume and page tokens, lock files, and a caller's own cookie and token; `no-unguarded-throwing-builtin` on `sessionStorage`, and on a body that `validateEvent` or `constructEvent` verified.
- **`no-raw-sql-sinks` lets the name of an imported table pass,** in ``sql.raw(`excluded.${users.name.name}`)``, also when the file only imports the table or the function that made it.
- **`checkEffectiveConfig()` reads more overrides:** one for a part of the files that `domainPurity()` covers, and braces in an ignore pattern, such as `{apps,packages}/**`.
- **The checks of a CORS origin follow it further.** `hono-security-and-rpc` and `effect-server-security` read a `const`, a destructured `hostname` and a check that returns early.
- **`oxfmtConfig()` passes the path of your Tailwind stylesheet on as you wrote it.** Oxfmt reads it with and without `./`.
- **`templates/testing/vitest.config.ts` finds `.test.tsx` files.**
- **The files you copy from `kits/repo`.** Copy each again:
  - **`verify.ts`** locks the 11 rules above, and reads a disable after a line that ends in a carriage return or U+2028, and after a function that is a value.
  - **`check-mcp.ts`** reads a package behind `timeout`, `nice` and other wrappers, one that `docker run` starts, and quotes.
  - **`check-unicode.ts`** reports only the letters that look like Latin ones, so `TGFβ.md` passes, and lets a word of Persian end in a joiner.
  - **`check-deps.ts`** reads a `#` in quotes.
  - **`betterleaks.toml`** knows Blood's test files.
  - **The `verify.yml` workflow** compares a push to `main` with the commit before the push, and no longer with the one before its last commit.
- **Stylelint `{ baseline: "widely", logical: true }` Catch-22:** ignores `overflow`, `overflow-x`, and `overflow-y` on `property-layout-mappings` when `baseline` is `"widely"` or `< 2025`, and ignores `resize` on `value-keyword-layout-mappings`.
- **Stylelint Tailwind CSS 4 syntax (`tailwind: true`):** accepts `@import` modifiers (`source(...)`, `prefix(...)`, `theme(...)`, `important`), `--value(...)` / `--modifier(...)`, `@theme` / `@utility` / `@variant` / `@plugin` nested declarations, and `@plugin` option blocks.

## 0.5.0

### Highlights
- **Many rules read more code,** so a project that passed 0.4.3 can get new reports. They are under "Changed". Every new rule and option is off until you turn it on.
- **The same rules now run on Python and Rust:** [`coding-kit` on PyPI](https://github.com/WolfieLeader/coding-kit/blob/main/kits/python/analyzers/README.md) and [`coding-kit` on crates.io](https://github.com/WolfieLeader/coding-kit/blob/main/kits/rust/analyzers/README.md), with 30 rules each.
- **`templates/testing/load.k6.js` hid a slow server.** It waited for each answer before it sent the next request, and it read `/healthz`. Copy it again.

### Added
- **`no-query-in-loop`** (opt-in) reports a query for each row. Read all the rows in one query.
- **`no-pooled-session-state`** (opt-in) reports a setting, a lock or a `LISTEN` that stays behind on a pooled Postgres connection, such as `set_config(…, false)` for a tenant.
- **`reuse-intl`** (opt-in) reports an `Intl` formatter that is made again for every value.
- **`isolate-names`** (opt-in) asks for bidi isolation around a name that someone typed, inside Hebrew or Arabic text.
- **`coding-kit.sql-injection`,** a new Opengrep rule, follows a request's value into the text of a query, also through a function in another file.
- **New options, all off by default:**
  - **`no-raw-sql-sinks`:** `requireStaticDriverText` and `trustedTypes`.
  - **`drizzle-no-outer-db-in-tx`:** `disallowOuterHandleArg` and `effectTransactions`.
  - **`effect-error-channel`:** `checkNPlusOneHelpers` and `checkUnboundedConcurrency`.
  - **`env-only-in-config`:** `secretsOnly` and `envForwardingModules`.
  - **`no-plain-secret-compare`:** `extraSecretNames` and `checkSetHas`.
  - **`no-sensitive-output`:** `extraSensitiveWords`, `extraLogCallees` and `checkErrors`.
  - **`no-module-state`:** `allowedClasses` and `allowedGlobalWrites`.
  - **`no-unfailable-test`:** `conditionalOnly`. **`require-route-security-test`:** `requireMethod`.
  - **`no-arbitrary-values`:** `checkCustomProperties`. **`no-inline-styles`:** `allowForwarded: "own"`.
  - **`no-type-predicates`:** `disallowInstanceofGuards`. **`isolate-names`:** `importFrom`.
- **Templates to copy:** `safeUrl` and `safeRedirectPath` for addresses that a user sends, `resolveInside` for paths, checks for `script-src`, images, fonts and release hashes, and a rate-limit key for IPv6.
- **Agent safety (`kits/repo/claude`):** deny broad process kills (`pkill`, `killall`, `kill -1`, `kill 0`, including chained and wrapped forms) while keeping single-PID `kill "$pid"` and `kill -0 "$pid"` open.

### Changed
- **`require-token-checks`** reports `jwtVerify` that names no `issuer`, `audience` or `algorithms`.
- **`no-dropped-check`** reports AES-GCM that never calls `final()`, so a changed message is read as a real one.
- **`no-weak-crypto`** reports `sha256(secret + body)` as a signature, a token that is too short, and a salt written in the code.
- **`no-plain-secret-compare`** reads `[KEY].includes(x)`, `switch (key)`, sign-in codes such as `otp`, password hashes, `token2`, and lists that come from the environment.
- **`no-tls-verify-off`** reads `rejectUnauthorized: isDev ? false : true`.
- **`safe-redirect`** reads a `Location` header in `c.body()` and `c.newResponse()`.
- **`require-secure-cookie-flags`** reads `{ ...base }` and `c.header("Set-Cookie", serialize(…))`.
- **`hono-security-and-rpc`** reports the request's own `Origin` sent back by hand with credentials, and `serveStatic` of the project's folder.
- **`no-public-env-secret`** reads Vite's `define`.
- **`no-public-cache-with-cookie`** reads the cache headers of a CDN.
- **`no-sensitive-output`** reads request bodies, sign-in headers, codes and PEM keys.
- **`no-unfailable-test`** reports an assertion that compares a value with itself.
- **`disable-needs-reason`** also reports a comment at the end of a file that turns every rule off.
- **`coding-kit.ssrf`** follows `Object.assign(url, { host })`. Refusing one host no longer counts as a check.

### Fixed
- **A long SQL comment could make a rule very slow.** The pattern that strips comments now takes time in step with the text.
- **Several rules reported code that is right,** and no longer do.
- **The address check in the templates let an IPv4 address through** when it was written as IPv6 in hexadecimal. Copy it again.

## 0.4.3

### Highlights
- **More rules follow code further,** so a project that passed 0.4.2 can get new reports. Many reports that were wrong are gone. Both lists are below.
- **`templates/pnpm-workspace.yaml` turned its own trust check off.** `trustPolicyIgnoreAfter: 1440` beside `minimumReleaseAge: 1440` left no version to check. If you copied it, delete the `trustPolicyIgnoreAfter` line.
- **`templates/testing/no-network.setup.ts` never turned itself on:** `setupFiles` only imports it, so tests could reach the network. Copy it again.
- **`github-actions/templates/verify.yml` cancelled runs on `main`.** The next push stopped the run whose green result `promote-prod.yml` asks for. Copy its `concurrency` block.
- **`repo/claude/settings.json` left the `.env` of another worktree open to reads.** Copy it again.

### Added
- **`no-sensitive-output` reads more ways out:** `NextResponse.json()`, `new NextResponse()`, `res.write()`, `res.end()`, `catch ({ message, stack })` and a private `this.#logger`. It also follows `const env = process.env.DATABASE_URL` to the line that logs it.
- **`require-secure-cookie-flags` reads Next.js cookies:** `(await cookies()).set(…)`, `jar.set(…)` after `const jar = await cookies()`, and `response.cookies.set(…)` when the name signs someone in, such as `session` or `auth-token`.
- **`no-raw-sql-sinks` reads Prisma's `$queryRawUnsafe` and `$executeRawUnsafe`,** and SQLite's `.all()`, `.get()` and `.run()` when the text is a whole SQL statement.
- **`require-select-columns` reports a whole relation beside named columns:** `with: { author: true }`, when the rows are returned or sent to a client. A join table that only leads on to another one passes.
- **`no-module-state` reports an empty object that gains entries:** `seen[userId] = true`. A ring buffer (`ring[slot % 8]`) and an object whose entries are deleted again (`delete seen[id]`) pass.
- **`no-json-parse-cast` reads a type that no `as` writes:** `const order: Order = JSON.parse(await req.text())`, and `return JSON.parse(…)` in a function with a declared result. Both count only for text that a request sent.
- **`no-unfailable-test` reads `test.each`, `test.for`, `skipIf` and `runIf`,** and reports two tests of one block with the same body (`duplicateBody: false` turns that off). `resultShapeOnly: true`, off by default, reports a test whose every check is `toBeDefined()`, `toBeTruthy()`, `not.toThrow()` or a bare `toHaveBeenCalled()`. A helper whose name ends in a check, such as `renderAndExpect` or `saveAndVerify`, counts as one.
- **`no-public-env-secret` knows `EXPO_PUBLIC_*`, `REACT_APP_*` and `GATSBY_*`.**
- **`no-blocking-kdf` reports `hashSync`, `compareSync` and `verifySync`** of `bcrypt`, `bcryptjs` and `@node-rs/bcrypt`.
- **`no-append-only-writes` reads SQL text:** `` sql`DELETE FROM ${auditEvents}` ``, `.query(…)`, `.query({ text })`, `.execute(…)` and Prisma's unsafe calls.
- **`bounded-decompress` no longer takes a destination for a limit:** `createWriteStream`, `res` and `reply` after a gunzip hold back nothing. `fflate` calls need an `out` buffer, or a `filter` for `unzip`.
- **`drizzle-column-types` reads every way to declare a table:** `pgTable("orders", (t) => ({ id: t.serial() }))`, `({ serial }) => …`, `pgSchema("auth").table(…)` and `pgTableCreator`.
- **`hono-security-and-rpc` reports `cors({ origin: true, credentials: true })`,** and follows `onError` to a handler that the file declares by name.
- **`no-stale-write` follows the new values** through a `const`, to `.set(patch)` and to Prisma's arguments.
- **`no-weak-crypto` checks that an IV is random as a whole.** One that `iv.set(randomBytes(4))` fills in part, or that is filled after the cipher read it, is reported. `iv.set(randomBytes(12))` and `getRandomValues(iv)` before the cipher pass. The rule also reads `const { subtle } = crypto`, and a TLS version put together from parts.
- **`no-tls-verify-off` follows `const env = process.env`** to `env.NODE_TLS_REJECT_UNAUTHORIZED = "0"`.
- **`no-raw-colors` reads one side of a border, and ring offsets:** `border-t-red-500`, `border-x-white` and `ring-offset-slate-900`.
- **`no-zoom-lock` reads Next.js's `viewport` export and `generateViewport`,** with `maximumScale: 1` or `userScalable: false`.
- **`no-real-time-wait-in-tests` reports `waitForLoadState("networkidle")`.**
- **`safe-telemetry-keys` reads `startSpan({ attributes })`, `startActiveSpan` and `span.addEvent`.**
- **`database-clock` follows `const now = new Date()`,** and reads `.values([row])` and `onConflictDoUpdate`.
- **`no-unguarded-throwing-builtin` reads `localStorage["cart"]` and `localStorage?.getItem()`.**
- **`checkEffectiveConfig()` refuses more ways to turn a locked rule off:** for a whole package (`apps/backend/**`, `services/*/src/**`), or through a negated glob (`!apps/web/**`). A package that holds only scripts belongs in `paths.scripts`, and the message says so.
- **`paths.tests` takes a whole package of tests,** such as `apps/web-e2e/**` or `packages/test-helpers/**`.
- **The `coding-kit` command has `--help`,** and says what stopped it: `coding-kit zod-prebuild needs the package "zod", which is not installed.`, or the file and line where your schemas file breaks. It exits with 2 when it could not check, and with 1 only when files are out of date.
- **`repo/githooks/pre-push` runs `make verify`** in a repository with a `Makefile` and no `package.json`. With neither, it fails. Beside a file or a folder named `verify`, the `Makefile` needs `.PHONY: verify`.
- **`repo/claude/settings.json` asks before every spelling of a forced branch delete:** `-D`, `-df`, `-d -f` and `--delete --force`, also with `git -C <folder>`.
- **`repo/verify/check-diff-integrity.ts` lists changes to `scripts/verify-tla.*`, `scripts/file-size-exceptions.txt` and `pnpm-workspace.yaml`.** It stops a change that turns `noImplicitThis` or `strictBuiltinIteratorReturn` off with no reason.
- **`repo/verify/verify.ts` scans `.astro` files** for comments that disable a locked rule, in the frontmatter and in `<script>`.
- **`templates/testing/workflows.unit.test.ts` checks that each push to `main` keeps its own `verify` and `image` run.**
- **`go/templates/routes/walk_test.go` tries a route with no method** with POST, PUT, PATCH and DELETE. It tried only POST. A 405 counts as a refusal.

### Changed
- **`knip` has to be 6.45.0 or later, and `html-validate` 11.29.0 or later.** The kit's configs use settings that older versions don't have: `subpaths` in Knip, `dialog-name` and `valid-table-headers` in html-validate.
- **An exception in `stylelintConfig()` or `htmlValidateConfig()` needs a real reason,** as in `override()`: at least 10 characters and two different words. `"aaaaaaaaaa"` passed.
- **`templates/testing/db-posture.test.ts` fails until `connect()` returns your database.** It passed on answers that it made up itself. Copy it again.
- **`go/templates/Makefile` runs `go tool govulncheck ./...`,** so `go.mod` pins the version. Add it with `go get -tool golang.org/x/vuln/cmd/govulncheck@v1.11.0`.
- **`agents/code-reviewer.md` asks what still fails for each deleted test.**

### Fixed
- **A reason may be in any language.** `disable-needs-reason`, `override()` and the others counted Chinese, Japanese and Korean as too short. Digits alone, such as `123456`, are refused.
- **Rules missed names that are escaped or put together:** `"node:crypt\x6f"`, `fs["ch\x6dodSync"]` and `"TLS" + "v1.1"`. Each rule first looks for its words in the file, and left these files out.
- **`no-plain-secret-compare` was slow on files with many comparisons.** 4,000 of them took 42 seconds, and now take less than one.
- **`effect-pipe` broke code that isn't Effect's.** Its fix also rewrote fp-ts's `Option` and the `.pipe()` of rxjs. It now reads only what the file imports from `effect`.
- **`require-catch-binding` took any `resolve` for a module lookup.** Only `require.resolve`, `import.meta.resolve` and `createRequire(…).resolve` may have an empty `catch`. `path.resolve` and a promise's `resolve(save(order))` no longer count.
- **These rules no longer report code that is right:**
  - **`no-sensitive-output`:** one harmless variable, `const env = process.env.NODE_ENV ?? "development"`, a public one, and counts of an LLM's tokens, such as `tokenUsage` and `timeToFirstToken`.
  - **`require-secure-cookie-flags`:** a cookie that is deleted, with `maxAge: 0`, `new Date(0)` or an empty value.
  - **`no-public-env-secret`:** `VITE_PASSWORD_MIN_LENGTH` and `NEXT_PUBLIC_RESET_PASSWORD_URL`.
  - **`use-tanstack-query-stable-client`:** a client made in an async server component.
  - **`safe-redirect`:** `mailto:`, `tel:`, `?tab=`, `#x` and a fixed host with a port, `https://host:8443/`.
  - **`database-clock`:** `Object.values(row)`, `cache.set()` and a default for `createdAt`.
  - **`drizzle-no-outer-db-in-tx`:** a `Database` of `bun:sqlite` or `better-sqlite3`.
  - **`zod-schema-name`:** `z.prettifyError()`, `safeDecode` and `implement`.
  - **`schema-table-exports`:** `t.pgTable` of a namespace import, and `export { teams }`.
  - **`no-junk-drawer-folders`:** types in an export list.
  - **`no-confusable-identifiers`:** the letters of a formula, `Δt`, `θmax` and `λ1`. `usεr` and `τoken` are still refused.
  - **`nextjs-security`:** `NextResponse.next({ headers })` with every header written out.
  - **`effect-error-channel`:** `pipe(effect, Effect.mapError(…))`, and a pipe that ends in `Effect.runPromise`.
  - **`no-unguarded-throwing-builtin`:** a call in a loop inside `try`.
- **`checkEffectiveConfig()` accepts an ignore of files that Oxlint never lints,** such as `**/*.md`.
- **`stylelintConfig({ tailwind: true })` accepts `@config`,** and `&` inside `@utility` and `@custom-variant`.
- **`htmlValidateConfig({ elements })` replaced html-validate's own list of elements,** so no rule knew HTML any more. Yours are now added to it.
- **`oxfmtConfig()` leaves generated files alone:** `routeTree.gen.ts`, `worker-configuration.d.ts` and `next-env.d.ts`.
- **`repo/claude/hooks/git-restore.mts` lets an agent settle a conflict:** `git checkout --ours a.ts` and `git restore --theirs a.ts` pass while the named file is still as Git wrote it. That needs Git 2.40 or later. Once the file is edited, they are stopped. The hook also stops `git checkout -2`, `git checkout -3` and `git checkout main "$file"`.
- **`repo/claude/settings.json` denies reads of `.env*`, `.dev.vars*`, `*.p8` and `*.tfstate*` in every folder.** The old rules covered only the folder that Claude Code started in.
- **`repo/githooks` work in a new repository:** `commit-msg` lets the first commit land on `main`, and `pre-push` lets the first push reach an empty remote. A push that only deletes branches runs no checks. Repositories with SHA-256 work too.
- **`templates/pnpm-workspace.yaml` shows how to accept one version** that `trustPolicy` refuses: `trustPolicyExclude` with `chokidar@4.0.3`, which was published without the provenance that 4.0.1 has.
- **`sql/templates/utc.sql` accepts goose's own `tstamp` column,** whatever you call its table.
- **`terraform/scripts/check-terraform.ts` said that a backend with `dynamodb_table` doesn't lock.** It does. OpenTofu passes, and under Terraform the message says that the setting is deprecated: set `use_lockfile = true`.
- **`templates/testing/playwright.config.ts` starts no local server when `E2E_BASE_URL` is set,** and `e2e.config.ts` waits for `/healthz`, the path that the kit's service answers. It was `/health`.
- **`templates/setups/drizzle.config.ts` no longer sets `strict`,** which drizzle-kit 1.0 removed.
- **`go/templates/service/main.go.tmpl` ends at once on a second signal.** The first one starts to drain, and the ones after it were ignored.

## 0.4.2

### Highlights
- **Draft pull requests are checked.** The `verify.yml` and `image.yml` templates skipped them, and GitHub counts a skipped check as passed. If you copied one, delete the `if:` line that names `pull_request.draft`.
- **Eight rules follow code further:** `require-select-columns`, `no-arbitrary-values`, `no-style-assertions`, `no-inline-styles`, `no-mocked-api-in-journeys`, `no-plain-secret-compare`, `no-raw-sql-sinks` and `effect-error-channel`. A project that passed 0.4.1 can get new reports.
- **Twelve rules missed code that they are for.** They report it now, and some reports that were wrong are gone. The list is under Fixed.
- **An agent loses less of your work:** a hook stops `git restore src/a.ts` and `git checkout src/a.ts`, and the settings close more ways around the deny rules.

### Added
- **`require-select-columns` reads a query inside a helper that only runs it:** `runQuery(() => tx.select().from(users))` passed as if the helper picked the columns. A helper in the same file is read by what it returns. One from another file is read when it is named `dbQuery`, `measureQuery`, `runQuery`, `timedQuery`, `withRetry`, `withSpan`, `withTimeout` or `withTrace`, and gets nothing that could map the rows: `runQuery(() => …, toView)` passes. So does a mapper after it, `(await …).map(toView)` or `.then(toViews)`.
- **`require-select-columns` reads a spread among the columns:** `select({ ...getTableColumns(users) })`, `select({ found: { ...users } })` and `.returning({ users })` load every column. A spread of columns from another file passes, and so does `getColumns(recent)` of a subquery.
- **`try-holds-only-io` takes `wrappers`,** the names of your own helpers that do the I/O. With `{ wrappers: ["parsedRows"] }`, `parsedRows.parse(query)` may stand in `try`. A schema's `.parse()` there is still reported.
- **`structured-logs` takes `requiredOnError`,** the fields that `.error()` and `.fatal()` must have, such as `["err"]`. An error as the first argument is the `err`, as in Pino. One after the message isn't: Pino drops it.
- **`no-arbitrary-values` follows classes to a `const` of the file:** `const box = "p-[13px]"; <div className={box} />`. It also reports a size in a custom property, `[--gap:13px]`.
- **`no-style-assertions` reads more ways to ask for a class:** a pattern (`expect(html).toMatch(/min-h-14/)`), `assert.match(html, …)`, and `.includes()` or `.match()` inside `assert(…)` or behind a name that a test asserts.
- **`no-mocked-api-in-journeys` follows a route's pattern to a `const` of the file,** also in parts: `` `${api}/orders` ``.
- **`defineCodingKitConfig()` takes `typeCheck: true`** (default `false`) to run Oxlint type-checking in the same pass.
- **`repo/claude/hooks/git-restore.mts` stops `git restore src/a.ts`,** which throws away changes that no commit has, also behind `xargs`, `time` or `do`. A deny rule can't tell it from `git restore --staged`, which still passes. Copy it to `.claude/hooks/` with the new `settings.json`: from Claude Code v2.1.295 on, a missing hook stops the command. Add `.claude/hooks/*.mts` to `include` in your `tsconfig.json`, so that Oxlint knows its types.
- **`repo/claude` stops `git checkout <file>`, `git checkout <ref> <file>` and a forced `git checkout`,** and denies pushed release tags, forced pushes, `clean -f`, `stash drop`, `checkout .` and `switch -f` with `git -C <folder>` too. Copy `settings.json` and `hooks/git-restore.mts` together.
- **`repo/verify/suite-lock.ts` reads `SUITE_LOCK_DIR`,** or takes `lockDir`, so a test never touches the lock that your worktrees share.
- **`github-actions/templates/publish-npm.yml` writes the GitHub Release** from the `## <version>` section of `CHANGELOG.md`, and refuses a tag without one before it publishes. The kit's README lists the settings [to make before the first release](https://github.com/WolfieLeader/coding-kit/blob/main/kits/github-actions/README.md#before-the-first-npm-release).
- **`repo/verify/check-diff-integrity.ts` lists a mock's switch that nothing sets,** such as `process.env.MOCK_FAIL_LOGIN` after its last test is gone. The code behind it looks tested, and isn't. It only lists them.
- **`templates/testing/workflows.unit.test.ts` checks download retry and checksums, falsy ternaries in bare `if:`, and pull-request concurrency groups.**
- **`no-arbitrary-values` reads more ways to write a class:** `"p-2 " + extra`, `["p-2", extra].join(" ")`, `sizes[size]` of an object in the file, the settings of `cva()` in a `const`, `` `min-h-[${height}px]` `` and props such as `contentClassName`. A custom property is reported for a size in any unit of length, such as `[--cap:86dvh]` and `[--measure:30ch]`. `no-raw-colors` and `design-system-footguns` read the same forms, except those behind a `const`.
- **`no-plain-secret-compare` reports `Object.is(token, stored)`,** and `signatures.includes(expected)` or `.indexOf()` when both sides hold a secret. On public code that found a webhook check that leaks its signature by timing.
- **`no-raw-sql-sinks` reads `.stream()`, `.cursor()`, `.query({ text })`,** `new Cursor()` of `pg-cursor` and `new QueryStream()` of `pg-query-stream`. A template behind `as string` is reported once, not twice.
- **`effect-error-channel` knows `E.Effect`** after `import * as E from "effect"`.
- **`no-unfailable-test` reports checks that always hold:** `expect(list.length).toBeGreaterThanOrEqual(0)`, `.toBeGreaterThan(-1)` and `expect(total).toBe(total)`.
- **`drizzle-no-outer-db-in-tx` takes `openers`,** the names of your own functions that open a transaction: `{ openers: ["withTenant"] }`.
- **`no-inline-styles` takes `allowForwarded: false`,** which also refuses `style={props.style}`, whatever type the prop has. The default stays: a component's own `style` passes.
- **`require-select-columns` takes `strict: true`,** which reports each query that loads whole rows, also where the file doesn't show what becomes of them.
- **`require-route-security-test` finds the test in a `tests` folder beside the route,** too.

### Changed
- **`knipConfig()` no longer calls the hooks in `.claude/hooks/` unused files.** `settings.json` runs them, and Knip can't see that.
- **`repo/claude/settings.json` denies more ways around its rules:** a tag or a release that GitHub makes (`gh release create`, `gh release new`, `gh api …/git/refs`), git settings that skip the hooks (`-c include.path`, `includeIf`, `--config-env`, `GIT_CONFIG_*=`, `git -C <folder> -c core.hooksPath`), and `git clean . -f`. Copy the file again to get them.
- **The skill loads about half as much.** The steps for TypeScript, Go and GitHub are in `references/`, and an agent reads them when it needs them. A new page says how to replay, pin and export what a `tear` run finds.
- **The Docker templates install pnpm 12.31.0,** which closes a hole in `minimumReleaseAge`: one version with no date turned it off for the whole package.
- **`repo/claude/settings.json` closes more ways to lose work:** `git checkout main -- src/a.ts`, and `git -C <path>` before `checkout --`, `push --tags` or `push --follow-tags`. It also stops a pushed Go module tag, such as `api/v0.4.0`. It asks before every form of `git worktree remove -f`.
- **`repo/verify/check-diff-integrity.ts` lists changes to more files that decide what passes,** such as `scripts/verify-cli.ts`, `Makefile`, `zizmor.yml` and `tools/tools.tsv`.
- **`repo/verify/suite-lock.ts` lets a run inside another run wait half as long.** It waits for a lock that the outer run holds, and now says so while that one still listens.
- **`repo/REVIEW.md` names the worst failure, and stops at five nits.** `repo/AGENTS.md` lets an agent try another explanation after a failed fix, and asks for no extra checks except on risky work.

### Fixed
- **`repo/verify/verify.ts` runs typecheck, lint and test when only a `.mts`, a `.cts` or `pnpm-lock.yaml` changed.** It ran none of them.
- **`repo/verify/verify.ts` no longer warns about a tool that has the pinned version.** `tools.tsv` says `v1.33.1`, and the tool prints `1.33.1`.
- **`repo/verify/check-unicode.ts` fails on an option it doesn't know and on a name that is no file.** With a typo in `--ignore` it read nothing, and passed.
- **`repo/verify/check-dist.ts` fails on an empty folder.** A build that wrote nothing passed.
- **Four rules skipped files that they are for,** because of a quick look at the text before they read the code: `create-route-property-order` with `createRoute()` or `createLazyFileRoute()` alone, `no-tanstack-query-void-query-fn` with `infiniteQueryOptions()`, `no-zoom-lock` with `User-Scalable=no`, and `throw-route-answers` with names of your own in `functions`. A test now gives each rule's quick look every case that the rule must report.
- **`no-plain-secret-compare` reports `inputToken`, `outputToken` and `maxToken`,** and no longer reports a page that compares its own state or address. In a file that a page and a server share, it still reports a value from a request.
- **`env-only-in-config` makes one report for one read,** reads `{ ...process.env! }`, and names `Bun.env` as such.
- **`hono-security-and-rpc` follows CORS settings to a `const`,** and `bounded-decompress` no longer takes `out: null` for a limit.
- **`no-pending-disabled` no longer takes `backupNow()` for a way back,** nor `no-unfailable-test` `checkoutCart()` for a check.
- **`require-catch-binding` sees an `error` that another variable hides,** and one that only gets a value: `catch ({ message = "unknown" })`, `error = 1`.
- **`no-unguarded-throwing-builtin` leaves `scripts/` alone,** except under `src/` and `app/`.
- **`require-image-dimensions` no longer hangs on a page with many `<style>` tags:** 20,000 of them took 2.6 seconds, and now take a few milliseconds.
- **`templates/testing/vitest.config.ts` reruns tests on `**/pnpm-lock.yaml` and `**/pnpm-workspace.yaml` changes.** Dependency bumps under `--changed` previously ran zero tests.
- **`github-actions/templates/verify.yml` and `image.yml` check draft pull requests too.** They skipped them, GitHub counts a skipped required check as passed, and nothing ran again when the draft was ready: it could merge unchecked. If you copied one, delete the `if:` line that names `pull_request.draft`.
- **The secret scan reads merge commits** (`betterleaks --include=merges`), in `verify.ts`, the Go `Makefile` and `security.yml`: a secret typed while solving a conflict passed before.
- **`repo/verify/suite-lock.ts` takes over the lock of a crashed run whose process number the system gave to a new process.** The next run waited until its time was up.
- **`require-select-columns` no longer takes `.pipe(…)` for a column** after a query for one row: `findFirst().pipe(Effect.map(toView))`.
- **`structured-logs` no longer takes `{ ...ctx }` for a required field.** With `requiredFields`, a spread counts only for the fields that the file shows, so a project that uses the option can get new reports.
- **`no-inline-styles` no longer accepts every `x.style`.** `item.style` hid any property. The component's own `style` still passes: `props.style`, `rest.style`, `({ style })`, and Solid's `splitProps`.
- **`no-inline-styles` accepts custom properties in more forms:** `` [`--${name}`] ``, `vars["--gap"] = gap`, a choice between two objects, and a function or a `useMemo` that returns nothing else.
- **`no-type-predicates` accepts a guard that checks what it says:** `(e: unknown): e is DOMException => e instanceof DOMException`. For `e is A | B` it has to check both.
- **`no-mocked-api-in-journeys` accepts files and pages about the API:** `/api/logo.png`, `/assets/api/` and `/docs/api/orders`. The API of another site passes when its address is in a `const`, too.
- **`repo/githooks/pre-push` runs your checks without git's own variables.** On a push from a linked worktree, a test that ran `git init` or `git config` in a temp folder changed your repository instead, and could leave it with `core.bare = true`. `repo/verify/verify.ts` was safe, another `verify` script wasn't. Copy the hook again.
- **`github-actions/templates/publish-npm.yml` no longer makes an older version `latest`.** It named the tag itself, which turns npm's own check off. If you copied it, take the new publish step.

## 0.4.1

### Highlights
- **Five rules are stricter about data that gets out:** whole rows, bare tokens, lists that keep every caller, weak hashes of login codes, and messages that crash a handler. They are on, so a project that passed 0.4.0 can get new reports.
- **An Effect CLI and a project with no generated files pass.** 0.4.0 refused both.

### Added
- **`require-select-columns` reports whole rows that a function returns to other files:** `export const find = () => db.select().from(users)`, also from `.returning()`, `findFirst()`, a transaction, a method or a factory such as `createUsers(db)`. `.then((rows) => …)` is read like `await`. For a function that only its own file calls, it reads what the callers do with the rows. A mapper such as `toViews(rows)` or `.then(toViews)` still passes. On public code about 3 in 4 of the new reports load columns that no caller reads, or send all of them to a client. Name the columns that the callers need.
- **`require-select-columns` sees a whole table deeper in the columns:** `{ by: { user: users } }`, `{ user: schema.users }`, `{ user: getTableColumns(users) }` and `{ row: mine ? users : visits }`, also with the columns in a const.
- **`no-unguarded-throwing-builtin` reports text from `sessionStorage`** and from messages: `socket.onmessage`, `addEventListener("message", …)`, `socket.once("message", …)` and a parameter typed `MessageEvent`, also with a handler that has a name.
- **`no-weak-crypto` reports MD5 and SHA-1 of a code that opens an account:** `resetCode`, `twoFactorCode`, `oneTimeCode`, and a bare `code` beside a name such as `email` or `login`. `statusCode`, `zipCode` and `verifyBundle(code)` pass.

### Fixed
- **`coding-kit/tsconfig/effect.json` accepts a CLI written with Effect.** The kit sends you to `effect/cli` and `@effect/platform-node`, then refused the first and every service of the second with `unstableApiUsage`. It now approves `effect/cli`, `effect/process`, `FileSystem`, `Path`, `PlatformError`, `Stdio`, `Terminal` and `@effect/vitest`.
- **`knipConfig()` passes in a project whose generated files are all imported, or that has none.** Knip gave a hint for each of the kit's own patterns that hid nothing, and the kit makes hints fail. A pattern that you add to `ignoreFiles` still has to hide something.
- **`no-module-state` sees two more collections that only grow:** one that a function returns (`() => seen`), and one whose value names the caller and not its key (`members.set(id, member)`).
- **`no-module-state` accepts a registry with a field that sounds like a caller:** `routes.push({ handler, auth: true })` was reported for the word `auth`. The name of a field or a type no longer counts.
- **`no-sensitive-output` reports a token that is the whole answer:** `new Response(accessToken)` and `c.text(apiKey)` passed. An answer that names it, `Response.json({ token })`, still passes, and so do `c.json(apiKey)`, which can be a row, and `cache.put(key, new Response(token))`.
- **`no-sensitive-output` accepts another class named `Response`,** one that the file has or imports.
- **`require-select-columns` no longer takes `.then(…)` for a column** when the promise of one row is in a const.

## 0.4.0

### Highlights
- **Upgrade if you build SQL text.** 0.3.1 took `escapeRegExp(name)` for an escape, and it leaves `'` as it is, so that query passed.
- **Eleven new rules for attacks that nothing reported.** They are on, so a project that passed 0.3.1 can get new reports.
- **Fewer false reports:** 16% fewer on 6 public repositories that the rules had never seen.
- **A page for every rule**, with bad code, good code and how bad the mistake is.
- **Tests to copy for what no linter can see**, such as a route that forgot to ask who is calling.
- **One version for everything:** this package, the Go analyzers, `validate` and the new Blood kit are all 0.4.0.

### Breaking
- **`ts/lifecycle.ts` requires `onComplete`.** Only if you copy the template again: pass a function that ends the process.
- **`checkEffectiveConfig()` has no `testFiles` option.** It changed nothing: delete it from your call.

### Added
- **A [Blood kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/blood/README.md)** *(experimental)*, written in Blood 0.0.22: 33 checks for what its compiler and linter accept, 10 of them in SQL. `blood pkg add` installs it from this release's tag.
- **`go/templates/Makefile` holds every query to text that was written in the code**, with `-sqltext.strict` of the Go analyzers 0.4.0. Leave the flag out while an older project still builds its queries as text.
- **A page for every rule**, in [`docs/rules`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/typescript/coding-kit/docs/rules/README.md) and in the package: why the rule is there, how bad the mistake is ([Critical, High, Medium or Low](https://github.com/WolfieLeader/coding-kit/blob/main/kits/README.md#severity)), a bad example and a good one. The tests run each example. The two Opengrep rules have [a page too](https://github.com/WolfieLeader/coding-kit/blob/main/kits/typescript/coding-kit/docs/opengrep.md). One list per tool says which rules of Oxlint, Effect, Stylelint and `html-validate` are on, and why.
- **A test that knocks on every route**, for Hono (`testing/route-walk.ts`) and Go (`go/templates/routes/walk_test.go`). It asks the app for its routes, and a new one fails until it refuses a caller with no session, or a person puts it on the public list with a reason. It also reports a write that another site can send, a body with no limit, a signed-in answer that a shared cache may keep, a page that any site can frame, and a debug page. You give it your app, a way to sign in and the public list.
- **Test helpers for what no linter can see**, for any app that answers a `Request` (`testing/abuse.ts`) and for Go (`go/templates/routes/abuse_test.go`). Each sends what an attacker would and returns a line for each problem: another customer's record by its ID, one password after another, an answer that says who has an account, a negative amount, and twenty requests at once for one coupon.
- **`coding-kit/vite-plus` for a project on Vite+.** `defineVitePlusCodingKit({ lint, fmt })` takes the options of `defineCodingKitConfig()` and `oxfmtConfig()`, and gives you the `lint` and `fmt` of your `vite.config.ts`. This package still doesn't depend on Vite+.
- **Two checks to copy for a React app on Vite.** `testing/react-compiler-coverage.ts` fails on each component and hook that the React Compiler leaves as it is, also one with `"use no memo"`: the compiler skips that one without an error, and only `reportCompilationOutcomes` tells. It needs `oxc-transform-react` 0.162.0 or later, and fails when it gets no files. `testing/bundle-budget.ts` fails a build whose first load is over your gzip limit, or whose own files import each other in a circle, which keeps Rolldown from joining chunks. It also fails when there is no entry chunk to measure, and when Rolldown only counts some of the circles: it names five and ends with `... and 1 more`.
- **`require-server-input-validation` reports a request body with a type and no check:** `c.req.json<Reset>()`, `const body: Reset = await c.req.json()`, and `.set(await c.req.json())`. A client can send an object where the type says text, or add `isAdmin`. Parse the body with a schema first.
- **`drizzle-write-needs-where` reports a list of conditions that can be empty:** `where(and(...filters))` with a `push` in an `if`, and `where(or(...ids.map((id) => eq(users.id, id))))`. With nothing in the list, the write reaches every row. Start the list with a condition that is always there, or return or add one when it is empty: `if (filters.length === 0) filters.push(…)`.
- **Eleven rules for attacks that nothing reported.** On the 68 TypeScript samples of the [attack atlas](https://github.com/WolfieLeader/coding-kit/blob/main/atlases/application-security/bench.md) the kit now names 58; it was 34. The other 10 depend on what your app allows (whose invoice this is, how often one may try a password), so a test or a person has to hold them. All eleven are off in tests:
  - **`no-code-from-input`:** a request's value in `node:vm`, an `eval` worker, `import()`, `require()` or `v8.deserialize`; XML entities that name files; Node's lenient HTTP parser.
  - **`require-token-checks`:** `decodeJwt` where the signature is never checked, a token that is signed with no end, and a sign-in callback with no `state` or PKCE.
  - **`no-dropped-check`:** `timingSafeEqual(a, b);` with nobody reading the answer, and `c.json({ error }, 403);` with no `return`.
  - **`require-origin-check`:** `origin.endsWith("example.com")`, a `message` listener that never looks at `event.origin`, and a secret posted to `*`.
  - **`no-raw-html-answer`:** a page that shows a part of the request as it came.
  - **`no-host-header-link`:** a link in a message whose site comes from the request's own `Host` header.
  - **`no-proto-merge`:** a deep merge that copies `__proto__` from a body.
  - **`no-public-cache-with-cookie`:** `Cache-Control: public` on an answer made from a cookie or a forwarded host.
  - **`no-stale-write`:** `set({ balance: row.balance - amount })`, where one of two requests at once is lost.
  - **`no-plain-http`:** a request to another machine over `http://` or `ws://`.
  - **`no-token-in-web-storage`:** a sign-in token in `localStorage` or `sessionStorage`.
- **Three rules see more of the same mistake.** `no-weak-crypto` reports a password with a fast hash. `no-shell-exec` reports input that can start with `-` and become an option of the program (`--upload-pack=…` makes `git fetch` run another one); put `"--"` before it. `no-raw-sql-sinks` follows `text += …`.
- **`safe-redirect` runs your own check.** `safePath(next)` and `isSafePath(next)` counted by their name. When the function is in the same file, the rule now runs it on addresses of another site, and reports the redirect when one gets through: `startsWith("/") && !startsWith("//")` lets `/\evil.example` and `/<tab>/evil.example` pass, and a browser opens evil.example for both. Compare `new URL(next, SITE).origin` instead. In a page it tries `javascript:` addresses too. The rule also reads the `redirect` of React Router and Remix.

### Fixed
- **Fourteen rules make fewer false reports**, measured on [7 public repositories](https://github.com/WolfieLeader/coding-kit/blob/main/corpus/SCORES.md). None of them lost a right one there:
  - **`safe-redirect`:** follows the functions of the same file, and accepts a target after `new URL(target, SITE).origin !== SITE` sent the others away.
  - **`hono-security-and-rpc`:** accepts a body of only plain `z.string()` fields, and an `onError` that takes its status from the error. In a chain of routes it blamed one for the password of another.
  - **`no-unguarded-throwing-builtin`:** accepts text with a checked signature, `BigInt` on digits, and a private function that is only called inside a `try`.
  - **`no-json-parse-cast`:** accepts text with a checked signature, and a cast whose fields the next statement checks.
  - **`no-shell-exec`:** accepts a script that is wholly written in the code, with numbers in it.
  - **`bounded-decompress`:** accepts data that is written in the code.
  - **`no-plain-secret-compare`:** accepts a kept value that the next line replaces.
  - **`react-effect-discipline`:** accepts one late scroll that does nothing on a missing element, and a timer that another effect's cleanup stops.
  - **`no-sensitive-output`:** accepts a `const error` that holds only fixed codes.
  - **`require-secure-cookie-flags`:** accepts a cookie whose whole value is written in the code, unless its name signs someone in.
  - **`design-system-footguns`:** accepts `h-screen` on an element with `hidden md:flex`. It now reports one that `data-open:flex` shows on a phone.
  - **`require-fetch-deadline`:** accepts a page's own file by a relative address, and an extension's own file. It now reports `new URL("/users", API_URL)`, which passed as the page's own site.
  - **`effect-error-channel`:** accepts a loop over batches, a caught value that the pipe around the generator reads, and `Promise.all` of `import()` calls.
  - **`no-real-time-wait-in-tests`:** accepts a wait for a mark on the real clock.
- **Thirty-two rules make fewer false reports, checked on 6 more public repositories.** Those get 16% fewer reports. The two that we opened last got 15% fewer before we changed anything for them. The 7 with labels lose a third of the false ones. Three right ones went with them, each with its reason in [`corpus/reports`](https://github.com/WolfieLeader/coding-kit/tree/main/corpus/reports):
  - **Tests:** `no-leaky-test-globals` accepts a global that `afterEach`, `beforeEach` or `finally` puts back, and reports each global once. `no-unfailable-test` accepts a test whose title claims that nothing throws. `no-real-time-wait-in-tests` accepts a stand-in that takes a while. `no-tls-verify-off` accepts what an `expect` compares with.
  - **Failures:** `require-catch-binding` accepts a `catch` that gives another answer than the `try`, or tells the visitor the cause ("Invalid JSON"). `no-unguarded-throwing-builtin` accepts `JSON.parse(JSON.stringify(row))`. `effect-error-channel` accepts a failure dropped in `Effect.addFinalizer`.
  - **Secrets:** `no-plain-secret-compare` is off in tests and in page code, and accepts a file format's own mark. `no-sensitive-output` no longer counts an email address or a user name as a secret. `no-weak-crypto` accepts the SHA-1 that the list of leaked passwords asks for. `require-secure-cookie-flags` accepts a cookie that holds a visitor's choice, such as `theme`.
  - **Input:** `safe-redirect` accepts a check or a helper named for it (`isSafePath(next)`, `sameSitePath(next)`), unless this file shows that the helper checks nothing, or returns `url.pathname`: the path of `https://example.com//evil.example` is another site. `no-raw-sql-sinks` accepts `Prisma.sql`. `no-dynamic-member-write` accepts the object's own keys. `require-server-input-validation` accepts a parameter that only a schema reads. `no-json-parse-cast` accepts a text in quotes. `no-raw-html-sinks` accepts a frame that runs no scripts. `hono-security-and-rpc` follows an answer in a variable.
  - **Pages:** `fetch-body-consumed` leaves page files out, because a browser reads to the end by itself. `require-image-dimensions` accepts an image in a box with a fixed size, and one that a server draws. `design-system-footguns` accepts `h-screen` in an embedded page. `no-static-element-id` reports an SVG definition only in what a page draws many times, such as an icon or a logo. `react-effect-discipline` and `react-no-leaked-render` accept a `setInterval` that the component got as a prop, and text named `formattedAmount`.
  - **The rest:** `disable-needs-reason` accepts a disabled range with a reason and an `oxlint-enable`. `drizzle-sql-traps` accepts a list that its type keeps from being empty. `effect-pipe` reports one long chain once. `env-only-in-config` accepts what a shell or a terminal says about itself (`TERM`). `no-confusable-identifiers` accepts a table of letters. `try-holds-only-io` accepts a function that someone else calls later. `prefer-zod-validate` and `drizzle-no-legacy-v0-api` read the installed version, and are quiet on one that lacks what they ask for.
- **A check counts only for the value that it saw.** `if (!COLUMNS.has(sort)) return; sort = c.req.query("by");` passed as checked, and is reported now. A check whose answer waits in a const counts: `const isKnown = COLUMNS.has(sort); if (!isKnown) return;`. This holds for every rule that follows a value.
- **A check counts only for the variable that it saw.** Another function's `sort` passed for this one, and so did a value that a loop writes again after the check, and one that `Object.assign(data, input)` fills later. A check outside a callback counts inside it now, when nothing writes the value again.
- **More ways to check count as one:** `if (!ALLOWED.has(next)) next = "/"`, `if (!ALLOWED.has(next)) break`, `assertAllowed(next);` and `ALLOWED.includes(next as Path)`.
- **`safe-redirect` sees a host that is written later.** `url.host = c.req.query("host")` passed, also in `c.redirect(url)`, and so did `new URL(next).origin`. It accepts the request's own `Host` header now, which a link can't change, so sending `http` on to `https` is no longer reported.
- **`no-sensitive-output` sees `err.toString()` and `` `Failed: ${err}` ``,** also through a const. `if (!(err instanceof AppError)) return c.json(err.message)` passed as the project's own error.
- **`no-sensitive-output` reports a password's hash.** `c.json({ passwordHash: user.passwordHash })` passed, because `hash` in a name counted as harmless. The hash of a PIN, a token, a secret, a one-time code, a recovery code, an API key, a JWT or a passphrase is reported too (`otpHash`, `api_key_hash`), and so are `bcryptHash`, `argon2Hash` and `scryptHash`. `commitHash` and `etagHash` still pass. A log may name a random token by a hash that the same file makes: `const tokenHash = hashToken(token); logger.info({ tokenHash })`. The hash of a password, a PIN or a code stays out, also `{ pinHash: sha256(pin) }`.
- **`require-catch-binding` reports `return next()` in a `catch`:** it lets everyone in when the check breaks.
- **An `unescape` is no escape.** Every rule that follows a value took it for one, by its name.
- **A name that is used in its own value no longer stops the linter.** `const url = new URL(url)`, half-written in an editor, ended in "Maximum call stack size exceeded" in every rule that follows a value, and long chains of `a = b + b` took minutes. A test now throws 41 such shapes at all rules.
- **`safe-redirect` accepts `url.origin === location.origin`** as a check in a page, the one that its page asks for.
- **`safe-redirect` accepts `www.${url.hostname}`** written back into the request's own URL, and `req.headers.host.split(":")[0]`.
- **A pattern that allows only plain words counts as a check.** `if (!/^[a-z_]+$/.test(sort)) return;` was reported in every rule that follows a value. One that also allows a `-` counts too, but not for SQL (`--` begins a comment) or for an argument of a program. The same now holds for a pattern in a schema (`z.string().regex(…)`), which passed for SQL before.
- **`no-raw-html-sinks` accepts HTML that is wholly written in the code,** also when a condition picks one of its parts.
- **Test and script folders cover more names.** `__mocks__`, `playwright` and `e2e-tests` count as tests; `apps/scripts`, `fake-server.ts`, `mail.mock.ts` and `__fixtures__` as scripts. `safe-file-mode`, `drizzle-write-needs-where`, `drizzle-no-outer-db-in-tx` and `no-local-date-string` are off in tests.
- **`safe-redirect` reports a script address that has your host.** `if (url.host !== HOST) return; location.href = url.href` passed, and `javascript://your-host/%0aalert(1)` gets through that check. Compare the `origin`, or the `protocol` too.
- **A list that the caller sends allows nothing.** `if (!fields.includes(sort)) return` counted as a check in five rules, also with `fields` from the same request.
- **`no-raw-sql-sinks` counts only an escape written for SQL.** `escapeRegExp(name)`, `escapeHtml(name)` and `CSS.escape(name)` counted as one, and leave `'` as it is.
- **`effect-pipe` keeps the order of the parts.** Its fix made `x + y * 2` of `pipe(x + y) * 2`.
- **The rules that follow a value no longer hang on one file.** Comparisons of variables that depend on each other made the work multiply: one file of 1,680 lines took 50 seconds, and takes a quarter of one now.
- **`no-append-only-writes` reads SQL with a comment that has no end once.** It took 16 times as long for a text 4 times as long.
- **`defineCodingKitConfig()` leaves out `node_modules`.** Oxlint skips it only where a `.gitignore` does, so in a new project with none, `oxlint` read every package and didn't finish in 3 minutes.
- **`effect-error-channel` sees Drizzle's relational reads in a loop.** `yield* db.query.users.findFirst()` once per item passed, and `yield* db.select()` didn't.
- **`no-unconditional-self-recursion` sees a call inside a sum.** `return depth(node.parent) + 1` with no way out passed.
- **`coding-kit.ssrf` accepts a query parameter on a fixed host.** It reported `url.searchParams.set("q", input)`, and an input in `url.pathname` or `url.search`, which can't change the host.
- **`no-invisible-characters` sees data hidden in joiners.** Four zero-width joiners in a row, one between two English letters, or one between two variation selectors passed. So did the characters that Unicode says to show as nothing and that few programs know: old format characters, and those of music and shorthand.
- **Eight rules see a longer way to the same mistake.** The six lint rules make no new report on [7 public repositories](https://github.com/WolfieLeader/coding-kit/blob/main/corpus/SCORES.md):
  - **`no-sensitive-output`:** an error's text that gets a name first, an error from `.catch((e) => ...)` or `onError`, all headers through `c.req.header()` or `Object.fromEntries(req.headers)`, and the fields of `logger.child()`.
  - **`no-raw-sql-sinks`:** a query joined from a list, and quotes doubled with a `replace` that stops at the first one.
  - **`drizzle-write-needs-where`:** a condition that is an optional parameter, or that only one branch sets. One that every branch sets passes.
  - **`drizzle-no-outer-db-in-tx`:** the callback of a helper that opens the transaction, whatever its name.
  - **`require-secure-cookie-flags`:** a session cookie with `httpOnly: false`. Only a cookie that page scripts must read, such as a CSRF token, may have it.
  - **`no-weak-crypto`:** one random nonce made or filled when the module loads and used for every message.
  - **`coding-kit.ssrf` and `coding-kit.path-traversal`:** handlers with more than one statement, a nested `data: { url }`, `node:https`, `undici`, `import { promises as fs }`, and `startsWith(ROOT)` with no separator, which also passes the folder `ROOT-private`.
- **`websocket-server-security` knows `upgradeWebSocket` from `@hono/node-server`, `@hono/deno` and `hono/deno`.** They accept every origin too.
- **Five rules accept the fix that they ask for:**
  - **`safe-redirect` and `no-raw-sql-sinks`:** a value compared with the allowed ones (`url.origin !== SITE`, `order === "asc" || order === "desc"`), not only one looked up in a list.
  - **`no-sensitive-output`:** a secret's name over a value that shows none (`password: "[redacted]"`, `token: hashToken(token)`), and names such as `passwordAgeDays` and `cookieConsent`.
  - **`coding-kit.ssrf` and `coding-kit.path-traversal`:** input that is a number, the key of a fixed table, in an allowed list, or checked by a schema or a whole-text regex with no room for a `/`.
- **More ways to write the same code.** Almost every line of the rules has a test now, and writing them showed what these rules read wrong:
  - **Reported now:** `!bg-red-500`, `bg-red-500!` and `bg-[#ff0000]/50` (`no-raw-colors`), and `!h-screen` (`design-system-footguns`); `"false"`, which Bun reads as off (`no-tls-verify-off`); `timestamp("at").notNull().defaultNow()` (`database-clock`); a handler kept in a const, `const { data } = ctx` and `ctx["data"]` (`require-server-input-validation`); `Effect.annotateSpans(program, "email", email)` (`safe-telemetry-keys`); a client made inside `memo` or `forwardRef` (`use-tanstack-query-stable-client`); a route given as a pattern (`no-mocked-api-in-journeys`); `Effect.tryPromise(async () => …)` (`try-holds-only-io`); and `expect(-1).toBe(-1)` or `expect(!0).toBe(true)` (`no-unfailable-test`).
  - **Accepted now:** an empty `NODE_TLS_REJECT_UNAUTHORIZED`, which leaves the check on (`no-tls-verify-off`); `.pipe(Effect.ignore)` as an answer to a failure (`effect-error-channel`); an `export type` (`no-redacted-value`); `pgTable.withRLS(…)`, and `pgSchema` under another name (`schema-table-exports`); `id: string;` in a text (`no-style-assertions`); an async function that waits for something before it calls itself (`no-unconditional-self-recursion`); and `ctx.database` (`require-server-input-validation`).
- **`import-boundaries` and `deep-module-boundaries` hold wherever you start Oxlint.** Started in a package, with folders written from the root of the repository, they reported nothing.
- **`import-boundaries` reads `[.-\w]` as JavaScript does,** and refuses a range that runs backwards (`[z-a]`).
- **`checkEffectiveConfig()` refuses an `allowPaths` that covers nearly every source file,** as `src/**`, `src` or `{src,lib}` does, on each rule of the kit. It looked at two of them.
- **`check-workflows.ts` skips the text of a `run: |` block.** An `image:` or `uses:` in a file that a step writes was read as the workflow's own.
- **`safe-redirect` reads a header in any case.** `LOCATION` passed when nothing else in the file spoke of a redirect.
- **`schema-table-exports` accepts more of what Drizzle builds:** a table of a `pgSchema` from another file (`appSchema.table("audit", { … })`), a view with its query in the code (`pgView("active").as(…)`), a policy with its table (`pgPolicy("own").link(orders)`), `pgTable(…).enableRLS()`, `mysqlSchema()`, `pgTableCreator()`, `mysqlTableCreator()`, `sqliteTableCreator()` and `defineRelationsPart()`.
- **`no-unfailable-test` accepts a check that an earlier call can change,** such as `cache.set("a", 1); expect(cache.size).toBe(1)`, and an expected value from another file, such as `[...KINDS]`. A call that changes nothing, such as `console.log("start")` or `expect.assertions(1)`, is no reason to accept one, and `vi.stubEnv("MAX", "100")` is.
- **`no-inline-styles` accepts a `const` of the same file that holds only `--*` properties:** `const vars = { "--c": color }; <i style={vars} />`. It reports one that something writes to later, also behind a cast or through a second name, such as `const ref = isOn ? vars : other`.
- **`no-style-assertions` leaves out words that only look like classes,** such as `content-type` and `self-service`.
- **`no-arbitrary-values` names the option for a list of names.** `transition-[width,height]` has no value on a scale, and its report now points at `allowKeywordProperties`.
- **`regexp/no-super-linear-move` is off in tests and scripts.** It asks how a pattern grows with a long text, and there the author writes the text.
- **`no-mocked-api-in-journeys` accepts a pattern for another site,** such as `/^https:\/\/stripe\.com\/api\//`. It now reports one for `127.0.0.1`.
- **`zod-prebuild` writes an object as it is:** one with no prototype, one with a key named `__proto__`, and one that leads back to itself, which ended in "Maximum call stack size exceeded". A line break in a reason no longer breaks the generated file.
- **`coding-kit` answers a wrong call with its usage** and exit code 2, and makes the folder of `--out`. An unknown option, or a command named `toString`, printed a stack trace.

Copy these templates again if you use them:
- **`setups/tanstack-start.ts` turns on the React Compiler.** `@vitejs/plugin-react` 6 ignores the Babel option that it had, so nothing was compiled. Install `oxc-transform-react` and `@vitejs/plugin-react` 6.4 or later, and write `react({ compiler: true })`.
- **`setups/tanstack-start.ts` doesn't try a query again on the server.** One that failed was tried three times while the page was rendered, and held it for 3 seconds.
- **`setups/tanstack-start.ts` sets no `gcTime`.** TanStack Query's own default is the same 5 minutes in a browser, and starts no timer on the server, where each query kept one running for 5 minutes.
- **`go/profiles/*.golangci.yml` report less that is right.** The rest of each check stays on:
  - **`G101` is off.** Betterleaks finds secrets in the code, and this one also reported an address, such as `tokenURL = "https://auth.example.com/oauth/token"`.
  - **`G204` accepts a program that the code names,** such as `exec.CommandContext(ctx, "git", "rev-parse", ref)`. It still reports a shell, also behind `env`, `sudo` or `docker exec`, and code for `python3 -c`, `bash -lc`, `sh -ce` or `node --eval`.
  - **`G404` accepts a spread between retries** (`rand.N(time.Second)`) and an order that a test repeats (`rand.New(rand.NewPCG(seed, seed))`). It still reports a letter or a number of a code, and a source that the clock seeds.
  - **`exhaustive` accepts a `default`** for `connect.Code`, `slog.Level`, `syscall.Errno` and `syscall.Signal`, which have more values than a switch can name.
- **`go/templates/Makefile` waits for a lint in another worktree,** with `golangci-lint run --allow-serial-runners`. The second one ended with exit code 3.
- **`go/templates/Makefile` leaves room for your other work.** On your computer it runs two targets at a time, each on half the cores. `make full` started ten, and each took them all. `JOBS` and `GOMAXPROCS` change that, and CI still uses the whole machine.
- **`go/templates/service/main.go.tmpl` finishes its requests on SIGTERM.** The signal's context was every request's context too, so the drain cancelled what it waited for.
- **`go/templates/routes/routes_test.go` lists only the public routes.** A route that refuses a caller with no session needs no line, so `Unreviewed` is gone.
- **`go/templates/routes/routes.go` keeps its `ServeMux` private.** A route registered on the one inside was served, and missing from the reviewed list.
- **`setups/queues.ts` never acknowledges a job that isn't done.** When another worker held the lease, or this one lost it, the handler returned, and the broker deleted the job. It now throws, so the broker delivers it again. Let your broker retry for longer than the lease.
- **`ts/env.ts` keeps the value out of its errors.** A malformed URL was printed whole when startup failed, with its password.
- **`setups/hono-service.ts` answers `/readyz` at its time limit.** A database check that ignored the abort signal held the answer forever.
- **`ts/respond.ts` answers `undefined` with a 204.** It threw, so a handler that returned nothing answered 500 after its work was done. A status that takes no body, such as 204, threw too.
- **`ts/subprocess.ts` stops every grandchild.** One that ignored SIGTERM, or outlived its parent, kept running. Beside `ts/lifecycle.ts`, it also ended the process before the shutdown was done. A command that can't start is an error now, unless you listen for it: it failed without a word.
- **`dev/local.ts` finds free ports on Linux.** `reserveWorktreePorts()` failed there each time, because its own probes of one port got in each other's way.
- **`dev/local.ts` keeps a merged worktree that still holds work.** Give `planWorktreeGc()` what Git says: with uncommitted changes (`dirty`) or commits that no remote has (`unpushedCommits`), it plans no removal. For folders that are gone, it adds one `git worktree prune`.
- **`testing/vitest.config.ts` takes half the cores,** so that your computer stays usable. It finds the tests in `tests/` too, and has `forceRerunTriggers`, where you add the files that your tests read while they run.
- **`repo/verify/verify.ts` leaves room for your other work.** On your computer the tools take half the cores, and Turborepo a quarter, because each of its tasks starts workers of its own. The tests, lint, type check and Opengrep scan of all your worktrees and repositories run one at a time. CI still uses the whole machine. Copy `repo/verify/suite-lock.ts` with it.
- **`repo/verify/verify.ts` keeps only the end of what a check prints.** One that printed in a loop filled the memory.
- **`repo/verify/verify.ts` stops what it started when you cancel it.** On `SIGINT`, `SIGTERM` or a closed terminal, it ends each running check with the processes of its group, and then releases the lock. A linter could run on for hours after its run was gone.
- **`repo/verify/suite-lock.ts` says whom it waits for,** once: `waiting for verify-suite lock (held by PID 4242, since …)`. A push that waited looked as if it hung. When the time is up, `verify.ts` prints one line in place of a stack trace.
- **`repo/verify/suite-lock.ts` lets one process take over an old lock.** Two that found it at once could both get in.
- **`repo/verify/suite-lock.ts` never takes a lock from a process that still runs.** After 30 minutes it did, and two suites ran at once. The option `staleAfterMs` is gone: a lock is old when its process is.
- **`repo/githooks/commit-msg` reads more messages right.** It accepts `Reapply "…"`, a merge of several branches, and a co-author who shares a name with a tool. It refuses a tool in `Assisted-by:` and `Generated-by:` too.
- **`setups/docker-compose.dev.yml` starts.** PostgreSQL 18 and later refuse a volume at `/var/lib/postgresql/data`.
- **`setups/valkey.ts` has a time limit.** A cache that hung held the request forever.
- **`ts/logger.ts` never throws, and loses less.** An invalid date or a very deep value threw from the log call, an object in two fields was written once and then as `[Circular]`, and an error's `cause` was left out. It also redacts a secret in a list of pairs, such as `[...headers]`, and a key that holds `jwt`.
- **`ts/http-client.ts` backs off whatever `Retry-After` says.** `0`, `-1` or `1.5` made it retry at once. `redactHeaders` also hides session, JWT and `x-auth` headers.
- **`ts/lifecycle.ts` requires `onComplete`.** The time limit ended the wait and not the process, and nothing said so. End the process there.
- **`github-actions/templates/publish-npm.yml` refuses a package with a `.gyp` file.** npm builds one on install, so it runs code with no install script to show for it.
- **`sql/scripts/check-migrations.sh` reads the statements in a `DO` block.** A dropped table, or row security turned off, passed there, and so did a view that `ALTER TABLE` stops from using the caller's rights.
- **`sql/scripts/check-migrations.sh` reports an `UPDATE` or a `DELETE` with no `WHERE`** (`all-rows`), also in a `WITH` or a `DO` block. This can be new in your report: write `WHERE true` where you mean every row.
- **`sql/scripts/check-migrations.sh` accepts row security and `REVOKE` on what the same file creates.** It reported the first migration that sets up a table safely.
- **The SQL kit lets `sqlc` read PostgreSQL 18 syntax,** such as `RETURNING OLD/NEW` and `VIRTUAL`. `sqlc` 1.32.0 has 18's parser, and still refuses what is new in 19. The kit now pins it, and `squawk` 2.77.0.
- **`sql/templates/roles.sql` sees what a role can become.** Membership of a role with `SUPERUSER` or `BYPASSRLS`, `CREATE` on the database, and a timeout of `0ms` passed.
- **`sql/templates/roles.sql` lets PostgreSQL read a role's timeouts.** `0.0s` and `400us` are no timeout, and passed. So did a `0` from `ALTER ROLE … IN DATABASE`, which wins over the role's own setting. A good timeout that is set that way counts now.
- **`kubernetes/templates/kubernetes_test.go.tmpl` fails on a file it doesn't read.** A manifest in a subfolder, or a values file named `values.prod.yaml` or `envs/prod.yaml`, was left out without a word. It reads `.json` manifests now.
- **`docker/scripts/check-docker.ts` sees every way to the engine's socket:** the folder that holds it, a writable `/`, a volume's device, a path in a variable, and `use_api_socket`. It also reports `user: root` on a Compose service that builds its image.
- **`docker/scripts/check-docker.ts` reads heredocs and `#!` lines as BuildKit does.** A `<<` in a string or a sum hid the rest of the Dockerfile, and a `# syntax=` line after `#!` wasn't checked.
- **`docker/scripts/check-docker.ts` ends a comment at its own line.** One that ended in a `\` hid the line after it, so a `FROM` or a `USER` there wasn't checked.
- **`terraform/scripts/check-terraform.ts` checks three more things it skipped:** an `oci://` module at a tag, blocks in JSON arrays, and a root module with a provider and no backend. This last one can be new in your report: add a backend.
- **`terraform/scripts/check-terraform.ts` asks for the commit where the engine reads it.** `https://….git` with no `git::` passed, and is downloaded over HTTP, where `?ref=` pins nothing. A Mercurial source (`hg::`) is read at `?rev=`, and a Git one at `?ref=`. With the commit in the other one, each passed and took the default branch.
- **`terraform/scripts/check-terraform.ts` accepts a switch and an empty default.** It reported `enable_api_token` of type `bool`, and a sensitive variable whose default is `{}` or `[]`.

### Security
Copy these files again if you use them:
- **`dev/local.ts`:** the locks of worktree ports were in the shared `/tmp`, where another user could take them or leave a link. They are in a folder of your own now. Calling `release()` twice no longer frees a slot that someone else took since.
- **`ts/errors.ts`:** an error with no `publicMessage` sent its internal message to the caller, unless its code was `INTERNAL`. The caller now gets a sentence that fits the code. Set `publicMessage` where you want your own.
- **`setups/auth.ts`:** `constantTimeEqual("", "")` was true, so a secret that was never set let an empty token in. `verifyPassword` takes `undefined` for an unknown user and does the same work, and the `jose` example requires `exp`.
- **`setups/hono-service.ts`:** a 401, 403 or 413 from Hono's own middleware became a 500. Answers also get `Strict-Transport-Security`, and `frame-ancestors 'none'` when they have no policy of their own.
- **`ts/logger.ts`:** a field named `level`, `message` or `timestamp` replaced the real one, so a caller could make an error look like `info`.
- **`verification/verify-cli.ts`:** a password or token in a JSON answer, and the token after `Bearer`, were saved as they are.
- **`setups/docker-compose.dev.yml`:** its images have a digest, as the Docker kit asks.
- **`repo/claude/settings.json`:** an agent can no longer push a release tag, publish a package, force a push, or run the usual git commands that lose work: `reset --hard`, `clean -f`, `checkout --`, `switch -f`, `restore --worktree` and `stash drop`. Some of them only asked, and the others just ran. `--force-with-lease` and `git restore --staged` still work. The rules read a command as it is typed, so protect your branches and tags on the server too.
- **`docker/templates/*.dockerignore`:** an `.npmrc`, with its token, was sent to the build, where `COPY . .` puts it in the image.
- **`repo/verify/check-deps.ts`:** `owner/repo`, `git@…`, `ssh://…`, `next` and `>=0` passed. Only a registry version, or a range that ends, passes now. It also reads `pnpm-lock.yaml`, where a git source from a catalog, an override or another package shows.
- **`repo/verify/check-diff-integrity.ts`:** a `.gitattributes` line that hides `tsconfig.json` from a diff also hid `"strict": false`, and so did a line break after the option's name.
- **`repo/verify/check-unicode.ts`:** a NUL byte made a source file count as binary, so nothing in it was read.
- **`repo/verify/verify.ts`:** a changed file with a name like `é.ts` was left out of the checks. Node's compile cache moved from the shared `/tmp` to your home folder.
- **`repo/githooks/pre-push`:** a commit that any other remote already had wasn't read, and a private-terms file with a broken pattern counted as no match.

## 0.3.1

### Highlights
- **Fewer false reports.** Every rule now runs on public repositories, and each report that we read has a label. The TypeScript rules that were often wrong went from 33 to 14, and [each of those has a written reason](https://github.com/WolfieLeader/coding-kit/blob/main/corpus/noisy.tsv) to stay on.
- **What a request sends is followed further:** through a schema, a server function and the functions of its file, into SQL, redirects and regexes.
- **Module boundaries by file:** `checkArchitecture()` holds which modules may import each other, as one test.
- **`verify.ts` says when it couldn't check.** A missing scanner fails in CI instead of passing without a word.
- **One setting to remove:** `allowedClasses` and `flagClassInstances` of `no-module-state`, if your config has them.

### Breaking
- **`no-module-state` no longer takes `allowedClasses` and `flagClassInstances`.** Remove them from your config: Oxlint refuses an option that a rule doesn't know.

### Added
- **The agent files are half as long.** [`AGENTS.md`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/AGENTS.md) keeps only what the code can't show, each with its reason, and [`REVIEW.md`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/repo/REVIEW.md) tells a reviewer what to look at, to name the mistake that each new test would catch, and which risks are accepted.
- **`verify.ts` never passes what it couldn't check.** A missing scanner prints `skip` on your computer, and fails in CI and with `--full`. Until now it was left out without a word. A mistyped option is refused.
- **`checkArchitecture()` from `coding-kit/architecture`** holds which modules may import each other, as one Vitest test. It follows each import to the file it reaches, where `boundaries()` and `deep-module-boundaries` read its text and miss an alias or a longer path. It needs `oxc-parser` and `oxc-resolver`, both optional peers. See [Module boundaries](https://github.com/WolfieLeader/coding-kit/blob/main/kits/typescript/coding-kit/README.md#module-boundaries).
- **What you copy passes the rules you copy it with.** The templates and the scripts of every kit are linted in `verify`. That changed three calls: `processQueueBatch` takes an `onRetry` that logs the error, `handleReadiness` takes a `logger`, and `assertSafeDbPosture` counts an answer it can't read as a privilege.

### Changed
- **`no-plain-secret-compare` can be disabled on one line with `-- <reason>`.** It still flags some values that are no secret, and a rule that refuses to be corrected must be right. A config still can't turn it off without a reasoned `override()`.
- **Seven rules now hold the same line as the Go analyzers**, on [cases written once for both](https://github.com/WolfieLeader/coding-kit/tree/main/invariants):
  - **`no-real-time-wait-in-tests`:** a pause between two looks at a condition passes, and so does a limit in `Promise.race`. A loop that looks only at the clock, its own counter or a table's row is still a fixed wait. A timer callback that holds the check is now flagged, and so is `setInterval` used to wait.
  - **`structured-logs`:** a secret is found by the last words of the field's name, so `authToken`, `userPassword` and `x-api-key` are flagged, and `next_page_token` and `hasPassword` pass. A redacting or hashing call hides a value (`redact`, `mask`, `hash`, `digest`); `unmask` and `Redacted.value` don't. Logging a whole request URL is flagged.
  - **`safe-telemetry-keys`:** keys are read the same way, so `token_value`, `authorization`, `jwt` and `url.query` are flagged, and `email.domain`, `hashed_email` and `time_to_first_token` pass. `user.id` passes on a span, and not on a metric.
  - **`no-invisible-characters`:** the flags of England, Scotland and Wales pass, and so does a zero-width space between Thai, Lao, Khmer or Burmese letters, where it marks a line break.
  - **`no-unfailable-test`:** `page.waitForTimeout` and `ctx.waitUntil` no longer count as a check.
  - **`websocket-server-security`:** a `verifyClient` that accepts everyone is flagged.
  - **`drizzle-no-outer-db-in-tx`:** a helper that gets both `db` and the innermost `tx` passes.
- **29 rules ask for proof before they report.** On [7 public repositories](https://github.com/WolfieLeader/coding-kit/blob/main/corpus/SCORES.md), the rules that were often wrong went from 33 to 14. A rule now stays silent when another file decides, and names what it looks for:
  - **SQL, redirects, regexes and property writes:** `no-raw-sql-sinks`, `safe-redirect`, `no-dynamic-regexp` and `no-dynamic-member-write` report text that a caller can pick, and pass a name that another file sets. The fix they name passes too: a check against a list of the allowed ones, before the use or around it.
  - **Input:** `no-json-parse-cast` and `no-unguarded-throwing-builtin` report text from outside the program, and pass what the program wrote itself. `Partial<T>` no longer passes on what a request sent.
  - **What a request sent** is followed from every common read of it (`const { body } = req`, `cookies()`, `getCookie(c, …)`, `c.req.valid(…)`, a WebSocket message) through the functions, lists and texts of its file. So is what a client sends to a TanStack Start server function, a tRPC procedure, an MCP tool, an Astro action, a route's `validateSearch` or an AWS Lambda function. A schema of Zod, Valibot, Effect, TypeBox or ArkType is read field by field, and `Query.parse(req.query)` counts as what `Query` lets through. A field is safe only where the file shows that the schema lists its texts or takes none: an enum, a number, a UUID. A schema from another file shows nothing.
  - **Secrets:** `no-plain-secret-compare` passes two values that the program holds, `no-weak-crypto` passes a hash that guards nothing, and `no-sensitive-output` passes the message of an error class that the project wrote. It now reports a stack, a reset token and an `env` name that ends in `_SECRET_KEY`.
  - **`no-module-state`** reports what one request leaves for the next, and passes a constant table, a lazy singleton and a setup function, unless it keeps one caller's user or credentials.
  - **`require-select-columns`** reports a query whose rows are used for a few columns, for none, or as the whole answer to a client: in a response, or as the result of a server function, a tRPC procedure, a loader or an action. It passes one whose rows go to another file.
  - **`no-junk-drawer-folders`** reports a file named after no subject once it exports three values, and a file in `src/utils/`, `src/helpers/` or `src/misc/` that imports the app's own code, which belongs with that code. It passes imports from one.
  - **`effect-error-channel`** passes `Effect.ignore` and a named `catchTag`, and reports a loop only when each item reads a database or sends a request. A failure that is a plain `new Error()` is left to the compiler, which already reported it (`globalErrorInEffectFailure` in `coding-kit/tsconfig/effect.json`).
  - **Screens:** `no-pending-disabled` reports only the element that holds the focus, `no-static-element-id` only an `id` that is sure to repeat, `require-image-dimensions` only an image whose size nothing sets, and `design-system-footguns` only `h-screen` on a phone, `min-h-screen` where the layout centers by it, and a `transition-all` with one exact replacement. `overflow-x-hidden` passes.
  - **Tests:** a wait before a check that nothing came passes `no-real-time-wait-in-tests`, and a value read from an Effect Schema's `ast` is no restated constant for `no-unfailable-test`.
  - **`structured-logs`** lets a command use `console`, and a page `console.error` and `console.warn`.
  - **`prefer-zod-validate`** leaves `z.string().email()` and `z.nativeEnum()` to `typescript/no-deprecated`.
- **`no-type-predicates` is on only where `paths.schemaBoundary` names the files that may declare them.** On public code, 1 of the 47 reports that we read was right: a small `x is T` that checks what it says needs no schema.
- **Scripts and examples get fewer rules.** Logs, deadlines, state between requests and the config module say nothing about code that a person runs by hand. The rules on secrets, SQL, shells and TLS stay on. `paths.scripts` names more folders.
- **Six more rules are off in tests:** `no-junk-drawer-folders`, `bounded-decompress`, `no-json-parse-cast`, `safe-redirect`, `effect-pipe` and `effect-error-channel`. `no-leaky-test-globals` passes setup files.
- **A browser package under a Node root** no longer gets the server's `no-module-state`.

### Fixed
- **`check-workflows.ts` reads the version under a `with:` that a comment follows.** It skipped the block, so two different versions passed.
- **Fewer false reports in nine rules**, measured on seven public repositories:
  - **`no-plain-secret-compare`:** a plain hash or digest is a checksum, so comparing one passes. So do test files, enum members, `Symbol` and object tokens, two fields of one object, one field of two values both named as stored (`row.token`, `current.token`), a password confirmation, and a token or signature compared with a short literal that is not read from a request. The result of `createHmac(...)`, `subtle.sign("HMAC", ...)` or a helper with `hmac` in its name is now tracked through variables and reported whatever its name.
  - **`no-invisible-characters`:** a pair of direction isolates (U+2066 to U+2069) on one line passes in a string, template or JSX text with right-to-left letters or a placeholder, where translations need it. Nested pairs, pairs that would reorder a template's `${code}`, and pairs in a tagged template or beside a comment mark (`/*`, `--`) are still flagged.
  - **`no-dynamic-member-write`:** number keys pass, since a number names neither `innerHTML` nor `__proto__`.
  - **`drizzle-no-outer-db-in-tx`:** transactions of Drizzle's Effect drivers pass. They keep the connection in the fiber, so the outer `db` joins the transaction.
  - **`drizzle-sql-traps`:** a list that must hold a predicate passes: one that starts with `eq(...)` or another operator, or one behind a length check. A list whose items may be `undefined`, or that is emptied after the check, is still flagged.
  - **`no-leaky-test-globals`:** files that import `bun:test`, `node:test`, `@playwright/test` or `@jest/globals` pass, because the fix it names is Vitest's.
  - **`no-unfailable-test`:** hooks and helpers such as `test.extend` and `test.step` are no longer read as tests.
  - **`no-constant-lookup`:** `x.length < 0` passes in a file that also checks `x.length` with `Number.isInteger` or its siblings, where `x` is untrusted.
  - **`no-identical-branches`:** branches that differ only in text inside a string or template are different.
- **`effect-pipe`:** only a `pipe` imported from `effect` counts as a no-op with one argument. Its autofix used to delete a call to your own function named `pipe`, such as `pipe(stream)` that builds a stdio entry.

## 0.3.0

### Highlights
- **Name your stack once.** `defineCodingKitConfig()` now takes `runtime`, `style`, `server` and a few more keys instead of `layers`. This breaks every 0.2 config; the first table below maps each old setting to its new one.
- **New stacks:** Next.js, Astro, Bun, Effect HTTP servers, Effect UI, Valibot, ArkType and TypeBox.
- **Fewer false reports.** Rules that flagged correct code were run against real applications and fixed. Several also catch bugs they used to miss, such as CORS that lets any site in and a `DELETE` whose `WHERE` vanishes.
- **Oxlint 1.99** is supported, and 1.98 still works.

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
- **`no-decimal-file-mode` is now `safe-file-mode`**, because it also flags world-writable modes (see Added). Rename it in `// oxlint-disable` comments and `override()` rule keys.
- **`ignorePatterns` takes a reason:** each entry is `{ files, reason }`, as an override's is, and lands in `settings["coding-kit"].exceptions` with `rules: ["*"]`. An ignore turns off every rule in those files, locked ones included, so it needed the reason an override already needed. Files your `.gitignore` lists need no entry: Oxlint skips them.
- **One bundled skill:** `skills/coding-kit/SKILL.md` replaces `skills/adopt-coding-kit/SKILL.md` and `skills/kit-feedback/SKILL.md`. It adopts the kit, proves the setup on planted bugs (end-to-end, `@anomaly/tear` and `tla-ts` included), and reports what the kit gets wrong. Point anything that read the two old paths at the new one.

### Added
- **Oxlint 1.99:** the package is built and tested on Oxlint 1.99.0, and its rule decisions cite that version. The release adds no rules, changes no rule the decisions link to, and lints faster, JS plugins included. The peer range stays `>=1.98.0 <2`, because `effect-tsgo oxlint` in `@effect/tsgo` 0.79 supports only 1.97 and 1.98; run plain `oxlint` to use 1.99.
- **Opengrep taint rules** (`opengrep/request-input.yaml`): `coding-kit.ssrf` follows request input into `fetch`, `WebSocket`, `EventSource` and Effect `HttpClient` URLs, and `coding-kit.path-traversal` into `node:fs` and `Bun.file`/`Bun.write` paths, across functions and files. Sources cover Hono, web `Request` handlers (Next.js, Astro, Workers, Bun), TanStack Start server functions and Effect `HttpApi` handlers. A fixed origin, `encodeURIComponent`, `path.basename`, a host or `startsWith` guard, or a helper named like `safeUrl` or `resolveInside` clears the flow. On 5 real codebases they reported 0 findings, where GitLab's JavaScript rules reported 245, none real. Run them with `opengrep scan --config node_modules/coding-kit/opengrep --enable-interfile --no-rewrite-rule-ids --error .`; the `verify.ts` and `security.yml` templates do.
- **Migration runners:** the `migrations` pick bans `dbmate` and `graphile-migrate`, which keep a migration history of their own. A TypeScript service applies migrations with Drizzle's migrator, once per deploy.
- **Drizzle column types:** `drizzle-column-types` (backend) flags `timestamp()` without `withTimezone: true` and the 32-bit and 16-bit `integer()`, `smallint()`, `serial()` and `smallserial()` from `drizzle-orm/pg-core`. squawk flags the same columns, but only in the SQL that `drizzle-kit generate` writes; the rule catches them in the schema file. It replaces the SQL kit's text scan of Drizzle schemas.
- **World-writable `chmod`:** `safe-file-mode` flags `chmod`, `fchmod` and `lchmod` (and their `Sync` and `fs.promises` forms) to a mode with the others-write bit (`0o777`, `0o666`, `"777"`). chmod ignores the umask, so such a file can be rewritten by every user on the host. Sticky shared folders (`0o1777`) pass, and so do `mkdir`, `open` and `writeFile`, whose modes go through the umask. The Go kit's `gosec` G302 holds Go files to the same line.
- **Short keys and old TLS in `no-weak-crypto`:** `generateKeyPair`, `generateKeyPairSync` and WebCrypto `subtle.generateKey` with `modulusLength` under 2048 (Node 26 makes a 1024-bit RSA key without a warning), and `minVersion: "TLSv1"` or `"TLSv1.1"` in any TLS options, or assigned to `tls.DEFAULT_MIN_VERSION`. RFC 8996 deprecates TLS 1.0 and 1.1. These match the Go kit's `gosec` G403 and G402.
- **`no-raw-html-sinks`** (browser, React, Effect UI and Astro, prod): flags a dynamic string given to a DOM API that parses it as HTML: assigning `innerHTML`, `outerHTML` or `srcdoc` (or `setAttribute("srcdoc", …)`), `insertAdjacentHTML`, `document.write` and `writeln`, `Range.createContextualFragment`, `setHTMLUnsafe` and `Document.parseHTMLUnsafe`. `react/no-danger` already banned `dangerouslySetInnerHTML` and `effect-ui-security` Effect UI's `.prop("innerHTML", …)`, but plain DOM code (an Astro `<script>`, a web component, vanilla TS) could write `el.innerHTML = value` unreported. Static strings, `textContent` and the Sanitizer API's `setHTML` pass. `DOMPurify.sanitize(…)` does not: as with `react/no-danger`, the one module that sanitizes lifts the rule with `override({ files, rules, reason })`. Oxlint 1.98.0 has no rule for these sinks (`oxlint --rules`).
- **`astro-security`** (Astro, prod): flags middleware (`defineMiddleware`, `onRequest`) whose `url.pathname` match picks the routes it turns users away from: the branch redirects or answers when the user is missing, or checks the user and sends to sign-in or answers 401 or 403. Exempting a path (`!==`, `!PUBLIC.has(...)`) fails closed and passes, as do checks on the sign-in pages themselves. Astro's docs say not to authorize by path, and four Astro advisories bypassed such checks with encoded or rewritten paths. In `astro.config` it flags `security.checkOrigin: false`, which turns off the CSRF check, and `security.allowedDomains: [{}]`, which trusts any `X-Forwarded-Host`.
- **One-shot Playwright checks in tests:** `no-real-time-wait-in-tests` flags `isVisible({ timeout })` and `isHidden({ timeout })`, whose `timeout` Playwright ignores (the call returns at once), and `expect(await locator.isVisible())` and the same for `isHidden`, `isEnabled`, `isDisabled`, `isChecked` and `isEditable`, which check once. `await expect(locator).toBeVisible()` and the other web-first assertions retry. A file that imports `vitest`, `@jest/globals`, `bun:test` or `node:test`, or calls `vi.` or `jest.`, drives no browser and is left alone, so a feature flag's `isEnabled()` there is not taken for Playwright's.
- **`framework: "nextjs"`:** Next.js 16 with the App Router. It sets `frontend: "react"` and refuses `frontend: "effect-ui"`. It turns on Oxlint's `nextjs` plugin (3 of its 21 rules; the rest are Pages Router checks or speed hints, each decided with its reason), bans the Pages Router's modules (`next/router`, `next/head`, `next/document`, `next/app`), `next/legacy/image`, `webpack`, `react-router` and `react-helmet`, ignores `next-env.d.ts`, and adds `coding-kit/tsconfig/nextjs.json`. Run it as `runtime: ["node", "browser"]`; Bun and Cloudflare Workers (through `@opennextjs/cloudflare`) work the same way.
- **`"use server"` functions in `require-server-input-validation`** (Next.js, prod): a Server Action is a public POST endpoint, so its parameters must be typed `unknown` or `FormData`, whether the function is exported where it is declared or by name (`export { save }`, `export default save`). Next's own `createUser(data: { name: string; email: string })` example passes `data` to `db.user.create`, which stores any field the caller adds.
- **`throw-route-answers` catches swallowed route answers:** `redirect`, `permanentRedirect`, `notFound`, `forbidden` and `unauthorized` from `next/navigation` throw, so one inside a `try` whose `catch` neither calls `unstable_rethrow(error)` nor rethrows never redirects. A thrown TanStack `redirect()` or `notFound()` in such a `try` is reported too.
- **`safe-redirect` reads `next/navigation`:** `redirect(next)` and `permanentRedirect(next)` with a target from the request are reported; Next accepts absolute URLs there.
- **`nextjs-security`** (Next.js, prod): flags `cookies()`, `headers()` or `connection()` inside a `"use cache"` function and `searchParams` read by a cached page (both pass `next build` and throw under `next start`), `NextResponse.next({ headers })`, which sends the headers to the client, `export const runtime = "edge"` (deprecated), and in `next.config.*`: `"null"` in `serverActions.allowedOrigins`, inline SVG pass-through with a policy that lets scripts run, and `exposeTestingApiInProductionBuild: true`.
- **`no-public-env-secret`** (web apps, prod): flags `NEXT_PUBLIC_*`, `VITE_*` and `PUBLIC_*` variables named like a secret (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`). Bundlers inline those prefixes into the browser code every visitor downloads.
- **`framework: "astro"`:** Astro 7 on `node` or `cloudflare-workers`, with `browser` for islands and `frontend` optional. Schemas come from `astro/zod`, which re-exports the zod 4 that Actions and content collections parse with, so `zod`, its subpaths, the deprecated `astro:schema` and `z` from `astro:content` are banned there; other packages keep their own `schema`. `effect-ui`, `effect-server`, `bun` and `bun-compile` are refused: Astro has no Effect UI integration or official Bun adapter, and serves through its own pipeline. Generated `.astro/` files are ignored. Under Astro:
  - `require-server-input-validation` flags a `defineAction` handler that reads its input with no `input` schema: Actions are public endpoints, and Astro passes the raw JSON or `FormData` through.
  - `env-only-in-config` points to `astro:env`: in a build, Astro replaces `import.meta.env.SECRET` with its value, so the secret lands in the server bundle; `astro:env/server` secrets do not. `SITE` and `ASSETS_PREFIX` count as built-in.
- **Astro APIs in existing rules:** `safe-redirect` reads `Astro.redirect`, `require-secure-cookie-flags` reads `Astro.cookies.set` and `context.cookies.set` (Astro sets no cookie flags by default), and `prefer-zod-validate` and `zod-schema-name` read `astro/zod` imports.
- **Connect transports need a deadline:** `require-fetch-deadline` flags `createConnectTransport`, `createGrpcTransport` and `createGrpcWebTransport` from `@connectrpc/connect-node` or `-web` without `defaultTimeoutMs` (or with `0` or less). Without it every call waits forever; a call that must stay open passes `timeoutMs: 0`.
- **Connect servers need a message limit:** `bounded-decompress` flags `connectNodeAdapter`, `expressConnectMiddleware`, `nextJsApiRouter`, `createConnectRouter` and `register(fastifyConnectPlugin, …)` without `readMaxBytes`. Its default is ~4 GiB per message, and `connectNodeAdapter` inflates gzip and brotli requests up to it.
- **Connect servers validate requests:** `require-server-input-validation` now also runs on backends and flags a Connect server whose file sets no `interceptors` and never imports `@connectrpc/validate` or `@bufbuild/protovalidate`. Without `createValidateInterceptor()`, the `buf.validate` rules in `.proto` files never run.
- **gRPC through Connect:** a new `rpc` pick bans `@grpc/grpc-js`, `@grpc/proto-loader` and the deprecated `grpc` package in favor of `@connectrpc/connect`. A grpc-js call without its own `deadline` waits forever.
- **`websocket-server-security`:** On in backends (`node`, `bun`, `bun-compile`, `cloudflare-workers`), outside test files. It flags:
  - A WebSocket upgrade in a file that never checks `Origin`: a `ws` server attached to a port or server without `verifyClient`, `wss.handleUpgrade`, Bun's `server.upgrade(req)`, Hono's `upgradeWebSocket` from `@hono/bun`, `@hono/cloudflare-workers` and `@hono/node-ws`, and `new WebSocketPair()` outside a Durable Object. Browsers send cookies with a cross-site WebSocket handshake and CORS does not apply, so any page can open the socket as the visitor; Hono's `csrf()` skips GET and does not cover it. A read of the `Origin` header (`req.headers.origin`, `headers.get("origin")`, `c.req.header("Origin")`), or a call, middleware or module named for an origin check, counts; `location.origin`, `new URL(…).origin` and a `Vary: Origin` header do not.
  - A `ws` `WebSocketServer` without `maxPayload`. ws 8.23.4 defaults it to 100 MiB and buffers the whole message before the `message` event.
  - A `ws` server, or `@hono/node-ws`'s `createNodeWebSocket`, in a file with no ping or heartbeat. ws sends no pings and has no idle timeout, so peers that vanish without a close frame stay in `wss.clients`.
  - A Durable Object that accepts hibernatable sockets (`ctx.acceptWebSocket`) and keeps them in a `this.*` Map or Set, written with the accepted socket or read with a `webSocketMessage`/`Close`/`Error` socket, without ever calling `getWebSockets()`. Hibernation empties memory while clients stay connected.
- **Effect UI DevTools only in development:** `effect-ui-security` flags `DevTools.layer`, `DevToolsServer.layer` and `DevToolsHeadless` Layers from `@effect/ui-devtools` unless a development flag (`import.meta.env.DEV`, `NODE_ENV`, `isDev`) chooses them or the file is a `*.dev.*` entry. Shipped, they mount the inspector for every visitor and register page tools that read the app's state.
- **Hono validators that echo the request:** `hono-security-and-rpc` requires a hook on `sValidator`, `vValidator`, `arktypeValidator` and `hono-openapi`'s `validator`. Without one, a failed check answers with a 400 that carries the input back: a login body with its password, or the request headers with `authorization` (only `cookie` is stripped). `zValidator` and `tbValidator` return only their errors.
- **A deadline on every Upstash client:** `require-fetch-deadline` flags `new Redis(...)` and `Redis.fromEnv(...)` from `@upstash/redis` (and its `/node`, `/cloudflare` and `/fastly` entries) with no `signal`: the client sets no deadline of its own, so a stalled command holds its request. At module scope it also flags a `signal` that is one AbortSignal: after it fires, every later command fails or returns `null`. `signal: () => AbortSignal.timeout(ms)` gives each command a fresh one. On Workers, `Redis.fromEnv(env, opts)` takes the options second.
- **Drizzle TLS that skips the certificate check:** `no-tls-verify-off` flags `ssl: true` and `ssl: "require"` in files that import `drizzle-orm/postgres`, its `/client`, `/client/node` or Effect `/client/effect` entries. On Node and Bun, drizzle-orm 1.0.0-rc.6 maps both to `rejectUnauthorized: false`. Use `ssl: "verify-full"`, or `ssl: { ca }` for a provider with its own CA. The Workers entries are left alone: `startTls` checks the certificate. On `node` and `bun` it also flags a `drizzle(url)`, `createPool(url)` or `connect(...)` with no `ssl`: the connection string then decides, so no `sslmode` means plaintext and `sslmode=require` skips the check. Set `ssl` explicitly (`false` for a local database).
- **Socket clients at module scope on Workers:** with `runtime: "cloudflare-workers"`, `no-module-state` flags Drizzle (`drizzle-orm/postgres`, its Neon WebSocket client `postgres/client/neon-ws`, `node-postgres`, `postgres-js`, `mysql2`), `postgres`, `mysql2` and `redis` clients made at module scope. Workers tie a socket to the request that opened it, so the second request fails with "Cannot perform I/O on behalf of a different request". Run on workerd, a module-scope Drizzle `neon-ws` pool failed the second request at once, and Neon's own `new Pool()` hung on it. Neon's `Pool` and `Client` are classes, so the module-scope instance check already reports them.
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
- **README rules by stack:** the 89 custom rules are listed under Security, Hono, Effect, React, TanStack, Drizzle and the rest, instead of in one table.
- **Templates live in their kit:** the repository setup (`AGENTS.md`, `CLAUDE.md`, Claude Code settings, git hooks, `verify.ts`, tool installers) is in `kits/repo/`, the TypeScript templates in `kits/typescript/templates/`, and the workflow templates in `kits/github-actions/templates/`. The old `templates/` and `tools/` links on `main` no longer resolve.
- **`http-client` pick under `style: "effect"`:** bound Effect `HttpClient` once with `HttpClient.timeout` in the Layer that provides it. `FetchHttpClient` adds no timeout, and `NodeHttpClient`'s undici client waits up to an hour for response headers. No lint rule: a client is often bounded in one file and used in another, so no single file shows whether it is bounded.
- **`@effect/tsgo` 0.79.0:** 160 diagnostics, all decided. The two new ones, `optionMatchBooleanToPredicate` and `optionMatchToCombinator`, stay off as taste. 0.79.0 also stops `missingPipeableSignature` from flagging Effect UI components.
- **Effect diagnostics:** The default `allowedUnstableApis` adds `effect/http-api`, `@effect/platform-node`, `@effect/platform-bun` and `@effect/platform-browser`. `effect/http` does not cover `effect/http-api`.
- **Rule messages name no schema library:** `no-type-predicates` and `tanstack-start-server-fn-validator` point to the package's schema library.
- **`passwords` pick:** `@node-rs/argon2` comes first, on Node and Bun. At OWASP's settings it ran 2.1x as fast as `Bun.password` and 1.6x as fast as Node's `crypto.argon2`, which returns raw bytes with no `verify`. The built-ins remain the choice where native add-ons are not allowed.

### Fixed
- **`require-fetch-deadline` in services refused `redirect: "error"`:** it took only `"manual"`, though `"error"` follows no redirect either. Both now pass. Its message said a followed redirect forwards credentials; Node 26's `fetch` drops `Authorization` and `Cookie` on a redirect to another origin, but keeps headers such as `x-api-key`, and a redirect can lead to an internal address. The message now says that.
- **`prefer-zod-validate` message:** It said `z.compile()` throws `EvalError` on Cloudflare Workers and under a strict CSP. zod 4.6.7 hands back the schema on its runtime parser there, so the call buys nothing; only `{ strict: true }` throws, with `ZodCompileUnsupportedError`. A test now runs `z.compile()` under `--disallow-code-generation-from-strings` and checks the message against what it does.
- **The `sql` pick's advice:** It said to set the pool's TLS "on". In drizzle-orm 1.0.0-rc.6, `ssl: true` and `"require"` encrypt without checking the certificate (`rejectUnauthorized: false`), so the advice now names `ssl: "verify-full"`.
- **`require-secure-cookie-flags`:** No longer flags Effect's `Cookies.setCookie(cookies, cookie)` and `setAllCookie`. They store a finished `Cookie`, whose flags were checked where `makeCookie` built it.
- **Slow regexes in the kit's own rules:** 18 regexes in 13 files could take quadratic time on crafted text in the code being linted. On `"SET a ="` followed by 4,000 spaces, a `no-raw-sql-sinks` regex took 12 s, growing with the cube of the length; it now takes 0.2 ms on 40,000. Three others took 640 to 760 ms on 40,000 characters and now take 0.2 ms. The kit now lints itself with `eslint-plugin-regexp`.
- **Locked rules behind an unspaced `--`:** `disable-needs-reason` split the rule list only at ` -- `, but Oxlint ends it at the first `--`. So `// oxlint-disable-next-line coding-kit/no-shell-exec-- -- reason` silenced a locked rule with no error. The rule now reads the names the way Oxlint does.
- **Import bans in overrides keep the stack's:** an override's `no-restricted-imports` under its unprefixed name replaced the stack's bans in Oxlint instead of joining them, and ESLint's list form (`["error", "lodash", { name: "pg" }]`) lost every ban it named. Both now merge with the stack's bans, and the one-override-per-rule check sees every spelling.
- **Kit rules changed through an alias:** `rules` could change a kit rule under a name Oxlint reads as another (`react-hooks/`, `import-x/`, `jsx-a11y/`, `jsx-a11y-x/`, `@next/next/`, or no prefix, as in `rules-of-hooks`) without `override()`. Those spellings now count as the kit rule.
- **A package's overrides on test files:** they came before the test-file override, which set the test-only rules again, so a package override that turned `no-real-time-wait-in-tests` off for `test/**` did nothing. A package's overrides now follow it, as the root's do.
- **`coreOnlyImports({ allowEffectHttpClient: false })` banned nothing:** it banned `effect/unstable/http`, which effect 4.2.1 no longer exports. It now bans `effect/http`, where `HttpClient` lives.
- **Strings compiled as regexes:** `no-dynamic-regexp` checked only the `RegExp` constructor, but `s.match(q)`, `s.matchAll(q)` and `s.search(q)` compile a string `q` the same way. It now flags them when the receiver is provably a string (a string or template literal, a `: string` binding, `String(x)`, or a string method's result) and `q` is a `: string` binding or a template or `+` concatenation with a non-constant part. A `RegExp` value passes, and so do `caches.match(url)`, `router.match(path)` and `fuse.search(query)`, whose receivers are not strings.
- **Secrets compared as bytes:** `no-plain-secret-compare` missed `Buffer.from(token).equals(Buffer.from(expected))`, `const a = Buffer.from(token); a.equals(b)` and the same through a `TextEncoder`'s `encode()`. It now looks through `Buffer.from()` and `encode()` in `.equals()`, `.localeCompare()`, `Buffer.compare()` and `buf.compare(other)`, and through `.toString()` of such bytes in `===` (`Buffer.from(token).toString("base64") === expected`).
- **`paths.tests` takes folder-scoped globs:** it refused `src/**/*.spec.ts`, `apps/web/**/*.test.tsx`, `**/test/**` and `services/api/e2e/**`. Test-file patterns may now follow any folders, `test/` counts as a test folder, and `e2e/**` and `test-utils/**` may follow named folders. Catch-all globs are still refused. The default test files leave out `test/` folders, since a route folder named `test` is production code; add `**/test/**` to `paths.tests` to opt in.
- **`no-type-predicates` file-system reads:** with `allowPaths` (`paths.schemaBoundary`) it resolved every file's real path and searched for the workspace root before reading the file. It now does that only in a file with a type predicate, once.
- **Boundary patterns that never matched:** `import-boundaries` runs patterns from `boundaries({ disallow })`, `domainPurity({ extraBannedImports })` and `coreOnlyImports({ extraRestrictedImports })` on a linear-time matcher, which read lookarounds, `\b`, `{n,m}`, named groups and `\S`, `\D`, `\W` as literal text, so those bans silently never fired. The helpers now throw on such a pattern and name what to write instead.
- **Namespace imports of a module with some names banned:** Oxlint's `no-restricted-imports` rejects every namespace import of a module when `importNames` bans some of its exports, so `import * as React from "react"` (the shadcn/ui pattern) failed twice, for `forwardRef` and `createElement`, and `import * as E from "effect"` failed under `schema: "zod"`. Those bans now run in a new rule, `no-restricted-import-names`, which flags a banned name where it is read (`import { forwardRef }`, `React.forwardRef`, `const { forwardRef } = React`, `export { forwardRef } from "react"`, `export * from "react"`, and the same reads through `await import("react")`, `import("react").then(...)` or `require("react")`) and allows the namespace import. A parameter or local that shadows the namespace name is left alone. A disable comment for one of those bans now names `coding-kit/no-restricted-import-names`.
- **More spellings of kit rules:** `rules` could also change a kit rule as `eslint-plugin-<name>/`, `oxlint-plugin-<name>/`, `typescript-eslint/`, `@typescript-eslint/eslint-plugin/`, `@next/eslint-plugin-next/` or `react-perf/`, and `@typescript-eslint/no-restricted-imports: "off"` turned off every import ban, because Oxlint runs typescript-eslint's extension rules as ESLint's. Rule names now follow Oxlint's own plugin-name normalization and alias list, which a test checks against `oxlint --print-config`.
- **`checkEffectiveConfig()` on real `oxlint --print-config` output:** Oxlint prints ESLint's rules without the `eslint/` prefix and resolves aliases, so the check that an override keeps the root's import bans, and every check of a named rule, never matched printed config. It now reads rule names the way Oxlint resolves them.
- **Packages whose stack allows a root ban:** `checkEffectiveConfig()` reported that a package override drops root import bans its own stack allows, such as `effect` in a `style: "effect"` package under a `style: "plain"` root. The config now records those lifts in `settings["coding-kit"].packageLifts`, and the check accepts exactly them.
- **A directive that disables `disable-needs-reason` itself:** the rule reported it on the comment, or on the whole file, and Oxlint drops both when that directive covers them. So `/* oxlint-disable coding-kit/disable-needs-reason-- x */` on line 1, or any file-wide one, passed with no error. The rule now reports at the end of the file, which no directive reaches, and names the directive's line. The repo's `verify.ts` backstop also ends rule names at the first `--` now.
- **Prechecks that never ran:** `import-boundaries` and `no-restricted-import-names` build no visitor without options, so the fast path never saw their handlers and walked every file. Both now skip files their text rules out, and any rule whose options leave nothing to check in a file skips that file's AST.
- **`paths.schemaBoundary` globs matched nothing:** the README's own `src/core/schemas/**` was read as a folder named `**`, so `no-type-predicates` still flagged every file in the boundary. `schemaBoundary` and every rule's `allowPaths` now take a file, a folder or a glob of either. Brackets are part of a route folder's name (`src/app/[slug]/schemas`).
- **`no-mocked-api-in-journeys` refused fault injection:** a real server cannot be told to drop a connection or answer 503, so `route.abort()`, `route.fulfill({ status: 503 })` and `route.fulfill({ response })` over the result of `route.fetch()` now pass, also in a handler held in a `const`. An invented success is still flagged: an unknown status, a spread, a `json` or `body` that does not come from the real response, or a handler that hands `route` to other code.
- **`no-leaky-test-globals` flagged browser code:** a callback given to Playwright's `evaluate`, `addInitScript` or `waitForFunction` runs in the page, so its `window.x = ...` leaks nothing into the test process. `process.env` is still flagged there.
- **`effect-error-channel` flagged `Promise.all` in tests:** a test starts Effects with `runPromise` and can only join them as Promises. A file that imports a test runner may now do so outside an Effect; inside `Effect.gen` and Effect callbacks, `Effect.tryPromise({ try })` included, it is still flagged.
- **`no-sensitive-output` flagged a secret's name and ID:** `secret.secret_name` and `token.expiresAt` describe the value and do not hold it. The rule already let `secret.name` through; it now reads the last word of the field. A code, URL, header or hash under a secret (`credentials.authCode`, `token.magicUrl`) may be the secret and is still flagged.
- **`create-route-property-order` enforced the wrong order:** it put `beforeLoad` before `loaderDeps` and `context`, but TanStack infers `context` from `loaderDeps` and `beforeLoad` from `context`, so following the rule lost the type of `context`. The order is now `sortRules` from `@tanstack/eslint-plugin-router` 1.163.0, with `ssr`, `head`, `scripts`, `headers` and the lifecycle options. Reorder routes that followed the old one.
- **`hono-security-and-rpc` missed the exploitable CORS setup:** browsers refuse `origin: "*"` with credentials, but `origin: (o) => o` with credentials lets any site read a signed-in user's responses. The rule now flags an echoed origin, also as `o || "*"` or a `const` function. It also flags the setups browsers refuse: no `origin`, `["*"]`, and a function that returns `"*"` or `true`. `effect-server-security` shares the check.
- **`drizzle-write-needs-where` missed conditions that vanish:** Drizzle drops `undefined`, so `.where(and(a ? eq(...) : undefined))` can send `DELETE` or `UPDATE` with no `WHERE`. The rule now flags a `where` whose every condition is written so that it can be `undefined`, unless an `if` on that variable guards the write. It does not follow a `let` that only one branch sets.
- **`effect-error-channel` flagged loops that must wait:** `while`, `do` and `for (;;)` loops (queue workers, polling, paging), `for...of` loops that stop at the first match, and logging in a loop now pass. One `yield*` per list item is still flagged, also when the loop fails on a bad item.
- **`no-module-state` flagged correct instances:** `new AsyncLocalStorage()`, `new Date("2026-01-01")` and `new Uint8Array([1, 2])` now pass, and a browser-only app with no server framework may keep a client at module scope, as `use-tanstack-query-stable-client` asks.
- **`react-no-leaked-render`:** `hasTotal && ...` and `showBalance && ...` are booleans and now pass. `user && items.length && ...` and `Number(x) && ...` render `0` and are now flagged. A prop such as `disabled={items.length && busy}` renders nothing and passes.
- **`no-static-element-id` broke skip links:** `useId()` cannot serve `<main id="main-content">` or `/#pricing`, so sectioning elements and headings keep a fixed `id`, unless an `htmlFor` or ARIA attribute in the same file names it. A component's `id` prop, such as `<FormattedMessage id>`, is not a DOM ID and passes.
- **`react-effect-discipline` repeated another rule and flagged sends:** `react/set-state-in-effect` already reports a synchronous `setState`, so this rule no longer does. A `POST` from an effect (a page view), a `fetch` inside an event listener, and listeners added with `{ once: true }` or a `signal` now pass.
- **`no-pending-disabled` matched text, not names:** `order.status === "pending"`, `!checking.accountId` and `!isPending` now pass. `isFetchingNextPage` and `uploadPending` are now flagged.
- **`require-select-columns`:** `db.select().from(sq)` passes when `sq` is a subquery or CTE, whose own `.select()` names the columns. `select({ u: users })` over that table and `columns: { password: false }` return every column and are now flagged.
- **`require-server-input-validation`:** a `createServerFn` whose middleware validates the input passes. A validator that checks nothing, `(d: { id: string }) => d` or `(d) => d as Order`, is now flagged.
- **`hono-security-and-rpc` flagged Hono's own `onError`:** a handler that reads `"getResponse" in err`, or returns `toResponse(err, c)`, now passes. One that makes a `Response` without taking `c` is now flagged.
- **`effect-error-channel`:** `Effect.ignore({ log: "Warn" })` logs the error and passes; `Effect.ignoreCause` without `log`, which drops defects too, is now flagged. `concurrency: "unbounded"` passes over a list written out in the call.
- **`drizzle-write-needs-where`** passes a query held in a variable that gets its `.where(...)` later, and a key-value store's `kvDb.delete(id)`.
- **`require-fetch-deadline`** passes `fetch(request)` in a Worker's own `fetch(request)` handler, which hands the visitor's request to the origin.
- **`no-plain-secret-compare`** passes a command-line argument, read from `process.argv` or tested with `.startsWith("-")`.
- **`no-module-state` and `no-plain-secret-compare`** skip `*.tla.ts` models: their state is top-level `let`s and their fencing tokens are counters.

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
