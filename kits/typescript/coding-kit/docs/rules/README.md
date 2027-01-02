<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Rules

The kit's own 103 rules, by stack. Each page says why, with a bad and a good example. The tests run every example, so a page can't be wrong about its rule.

- **Severity:** how bad one mistake is, [in four steps](https://github.com/WolfieLeader/coding-kit/blob/main/kits/README.md#severity).
- **Always:** in every file.
- **Prod:** not in tests. `paths.tests` names yours, when they aren't `*.test.*`, `*.spec.*` or in a `test`, `tests` or `__tests__` folder.
- **Opt-in:** off until you turn it on. **Auto:** the stack or a helper sets it.

## Core TypeScript

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`disable-needs-reason`](disable-needs-reason.md) | ⚪ Low | Say why when you turn a rule off. | Always |
| [`no-boolean-sort-comparator`](no-boolean-sort-comparator.md) | 🟡 Medium | Return a number from a sort function, not `true` or `false`. | Always |
| [`no-case-mismatched-compare`](no-case-mismatched-compare.md) | 🟡 Medium | Refuses a comparison that can never be true because of upper and lower case. | Always |
| [`no-constant-lookup`](no-constant-lookup.md) | 🟡 Medium | Refuses a lookup or a comparison that always gives the same answer. | Always |
| [`no-dynamic-regexp`](no-dynamic-regexp.md) | 🟠 High | Don't let any text become a regular expression. | Prod only |
| [`no-identical-branches`](no-identical-branches.md) | 🟡 Medium | Refuses an `if` or a `? :` that does the same thing both ways. | Always |
| [`no-json-parse-cast`](no-json-parse-cast.md) | 🟡 Medium | Check JSON from outside before you give it a type. | Prod only |
| [`no-leaked-interval`](no-leaked-interval.md) | 🟡 Medium | Keep the handle of `setInterval`, so you can stop it. | Prod only |
| [`no-local-date-string`](no-local-date-string.md) | 🟡 Medium | Give a date text its time zone. | Prod only |
| [`no-module-state`](no-module-state.md) | 🟠 High | Don't keep one request's data where the next request finds it. | Prod only |
| [`no-type-predicates`](no-type-predicates.md) | ⚪ Low | Let a schema prove a type, not a hand-written `x is T`. | Opt-in (prod) |
| [`no-unconditional-self-recursion`](no-unconditional-self-recursion.md) | 🟡 Medium | Refuses a function that always calls itself. | Always |
| [`no-unguarded-throwing-builtin`](no-unguarded-throwing-builtin.md) | 🟡 Medium | Catch the error of a built-in that throws on bad input. | Prod only |
| [`no-write-only-collection`](no-write-only-collection.md) | ⚪ Low | Refuses a local list, set or map that is filled and never read. | Always |
| [`prefer-lookup-object`](prefer-lookup-object.md) | ⚪ Low | Use a table for a long `switch` that only turns one value into another. | Opt-in (Style) |
| [`require-catch-binding`](require-catch-binding.md) | 🟡 Medium | Do something with an error that you catch. | Always |
| [`reuse-intl`](reuse-intl.md) | ⚪ Low | Make an `Intl` formatter once, and use it for every value. | Opt-in (prod) |

**From other tools:** [Oxlint: JavaScript](../tools/eslint.md) (68 on), [Oxlint: TypeScript](../tools/typescript.md) (61 on), [Oxlint: Oxc's own](../tools/oxc.md) (19 on), [Oxlint: Unicorn](../tools/unicorn.md) (28 on), [Oxlint: imports](../tools/import.md) (8 on), [Oxlint: promises](../tools/promise.md) (5 on), [Oxlint: JSDoc](../tools/jsdoc.md) (0 on), [eslint-plugin-regexp](../tools/regexp.md) (13 on)

## Security

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`bounded-decompress`](bounded-decompress.md) | 🟠 High | Give every decompression a size limit. | Prod only |
| [`no-code-from-input`](no-code-from-input.md) | 🔴 Critical | Never run or load what a request sends. | Prod only |
| [`no-confusable-identifiers`](no-confusable-identifiers.md) | 🟠 High | Refuses a name that mixes alphabets to look like another name. | Always |
| [`no-dropped-check`](no-dropped-check.md) | 🟠 High | Use the answer of every check, and return every answer that you make. | Prod only |
| [`no-host-header-link`](no-host-header-link.md) | 🟠 High | Take the address of your site from the config, not from the request. | Prod only |
| [`no-invisible-characters`](no-invisible-characters.md) | 🟠 High | Refuses characters that you can't see in the source. | Always |
| [`no-plain-http`](no-plain-http.md) | 🟠 High | Call other machines over `https://` and `wss://`. | Prod only |
| [`no-plain-secret-compare`](no-plain-secret-compare.md) | 🟠 High | Compare a secret with `crypto.timingSafeEqual`, not with `===`. | Prod only |
| [`no-pooled-session-state`](no-pooled-session-state.md) | 🟠 High | Keep nothing on a Postgres connection that a pooler shares. | Opt-in (Backend) |
| [`no-proto-merge`](no-proto-merge.md) | 🟠 High | Don't copy the key `__proto__` in a deep merge. | Prod only |
| [`no-public-cache-with-cookie`](no-public-cache-with-cookie.md) | 🟠 High | Don't let a shared cache keep an answer that was made for one visitor. | Prod only |
| [`no-public-env-secret`](no-public-env-secret.md) | 🔴 Critical | Don't give a secret a public prefix. | Browser, React, Effect UI, Astro, Vue, Nuxt, Svelte, SvelteKit, React Native (prod) |
| [`no-raw-html-answer`](no-raw-html-answer.md) | 🟠 High | Escape what a request says before you show it on a page. | Prod only |
| [`no-raw-html-sinks`](no-raw-html-sinks.md) | 🟠 High | Put text into the page as text, not as HTML. | Browser, React, Effect UI, Astro, Vue, Nuxt, Svelte, SvelteKit (prod) |
| [`no-raw-sql-sinks`](no-raw-sql-sinks.md) | 🔴 Critical | Bind values into SQL. Never write them into its text. | Backend (prod) |
| [`no-sensitive-output`](no-sensitive-output.md) | 🟠 High | Keep secrets, whole requests and error details out of logs and responses. | Backend (prod) |
| [`no-shell-exec`](no-shell-exec.md) | 🔴 Critical | Run a program directly, with its arguments in a list. Don't go through a shell. | Always |
| [`no-tls-verify-off`](no-tls-verify-off.md) | 🟠 High | Keep the check of a server's certificate on. | Always |
| [`no-token-in-web-storage`](no-token-in-web-storage.md) | 🟡 Medium | Keep a sign-in token in a cookie that scripts can't read. | Prod only |
| [`no-weak-crypto`](no-weak-crypto.md) | 🟠 High | Use SHA-256, AES-GCM and long keys where something is protected, and a slow hash for a password. | Always |
| [`require-origin-check`](require-origin-check.md) | 🟠 High | Compare the whole origin, and ask every message where it comes from. | Prod only |
| [`require-route-security-test`](require-route-security-test.md) | 🟡 Medium | Every route file needs a security test beside it. | Opt-in (Security) |
| [`require-secure-cookie-flags`](require-secure-cookie-flags.md) | 🟠 High | Set `HttpOnly`, `Secure` and `SameSite` on every cookie the server sends. | Backend (prod) |
| [`require-server-input-validation`](require-server-input-validation.md) | 🟠 High | Check what a client sends to a server function or a route before you use it. | Backend, TanStack Start, Next.js, Astro, Nuxt, SvelteKit (prod) |
| [`require-token-checks`](require-token-checks.md) | 🔴 Critical | Check a token before you believe it, and give it an end when you sign it. | Prod only |
| [`safe-file-mode`](safe-file-mode.md) | 🟠 High | Write file permissions in octal, and let nobody else write. | Prod only |
| [`safe-redirect`](safe-redirect.md) | 🟠 High | Redirect only to a path you wrote, or to a target you checked against a list. | Prod only |
| [`websocket-server-security`](websocket-server-security.md) | 🟠 High | Check who opens a WebSocket, how much they send and whether they are still there. | Backend (prod) |

**Also for Security:** [`react-native-security`](react-native-security.md)

## Services

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`env-only-in-config`](env-only-in-config.md) | ⚪ Low | Read environment variables in one file. | Backend (prod) |
| [`fetch-body-consumed`](fetch-body-consumed.md) | 🟡 Medium | Read the body of a response, or cancel it. | Backend (prod) |
| [`no-blocking-kdf`](no-blocking-kdf.md) | 🟡 Medium | Hash passwords with the async function. | Node or Bun + Service (prod) |
| [`no-cwd-relative-read`](no-cwd-relative-read.md) | 🟡 Medium | Find a file from the folder of the code, not from where the program was started. | Node or Bun + Service (prod) |
| [`require-fetch-deadline`](require-fetch-deadline.md) | 🟠 High | Give every request a time limit. | Prod only |
| [`safe-telemetry-keys`](safe-telemetry-keys.md) | 🟡 Medium | Keep personal data out of traces, and IDs out of metric labels. | Backend (prod) |
| [`shutdown-handles-sigterm`](shutdown-handles-sigterm.md) | 🟡 Medium | Stop cleanly on `SIGTERM`, not only on Ctrl-C. | Node or Bun + Service (prod) |
| [`structured-logs`](structured-logs.md) | ⚪ Low | Log a fixed message and put the values in fields. | Prod only |

**Also for Services:** [`no-code-from-input`](no-code-from-input.md), [`no-host-header-link`](no-host-header-link.md), [`no-public-cache-with-cookie`](no-public-cache-with-cookie.md), [`no-query-in-loop`](no-query-in-loop.md), [`no-raw-html-answer`](no-raw-html-answer.md), [`no-stale-write`](no-stale-write.md), [`require-token-checks`](require-token-checks.md)

**From other tools:** [Oxlint: Node.js](../tools/node.md) (1 on)

## Hono

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`hono-security-and-rpc`](hono-security-and-rpc.md) | 🟠 High | Catches six Hono mistakes: open CORS, an echoed `Origin`, a served project folder, swallowed HTTP errors, echoed passwords and removed imports. | Backend (prod) |
| [`require-openapi-routes`](require-openapi-routes.md) | ⚪ Low | Write Hono routes with `createRoute`, so each one is checked and documented. | Opt-in (Hono OpenAPI) |

**Also for Hono:** [`no-dropped-check`](no-dropped-check.md), [`no-raw-html-answer`](no-raw-html-answer.md), [`no-sensitive-output`](no-sensitive-output.md), [`require-secure-cookie-flags`](require-secure-cookie-flags.md), [`require-server-input-validation`](require-server-input-validation.md), [`safe-redirect`](safe-redirect.md), [`websocket-server-security`](websocket-server-security.md)

## Effect

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`effect-error-channel`](effect-error-channel.md) | 🟡 Medium | Give each failure a type, and never lose one. | Prod only (Effect files) |
| [`effect-server-security`](effect-server-security.md) | 🟠 High | Catches five Effect server mistakes: open CORS, an app rebuilt on every request, connections that never close, a body limit that does nothing, and requests without a deadline. | Backend (prod) |
| [`no-redacted-value`](no-redacted-value.md) | 🟡 Medium | Open a `Redacted` secret only in the file that sends it. | Opt-in (Effect) |
| [`try-holds-only-io`](try-holds-only-io.md) | ⚪ Low | Keep only the call that can fail inside `Effect.tryPromise`. | Always (Effect files) |

**Also for Effect:** [`no-restricted-import-names`](no-restricted-import-names.md), [`require-secure-cookie-flags`](require-secure-cookie-flags.md), [`shutdown-handles-sigterm`](shutdown-handles-sigterm.md), [`structured-logs`](structured-logs.md)

**From other tools:** [Effect (@effect/tsgo)](../tools/effect.md) (48 on)

## Effect UI

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`effect-ui-security`](effect-ui-security.md) | 🟠 High | Keep raw HTML, inline scripts, plain secrets and the DevTools out of an Effect UI page. | Effect UI (prod) |

**Also for Effect UI:** [`no-raw-html-sinks`](no-raw-html-sinks.md)

## React

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`isolate-names`](isolate-names.md) | ⚪ Low | Isolate a name that someone typed inside Hebrew or Arabic text. | Opt-in (prod) |
| [`no-dynamic-member-write`](no-dynamic-member-write.md) | 🟠 High | Don't write to a property that the caller names. | Browser / React (prod) |
| [`no-pending-disabled`](no-pending-disabled.md) | 🟡 Medium | Don't disable the button that was just pressed. | React (prod) |
| [`no-static-element-id`](no-static-element-id.md) | 🟡 Medium | Make an `id` with `useId()` where the page can hold the element twice. | React (prod) |
| [`no-zoom-lock`](no-zoom-lock.md) | 🟡 Medium | Let people zoom. | React, Browser, Web App, Astro, Effect UI |
| [`react-effect-discipline`](react-effect-discipline.md) | 🟡 Medium | Clean up what `useEffect` starts, list what it depends on, and don't load data in it. | React |
| [`react-no-leaked-render`](react-no-leaked-render.md) | 🟡 Medium | Compare a number before `&&` in JSX. | React (prod) |

**Also for React:** [`design-system-footguns`](design-system-footguns.md), [`no-arbitrary-values`](no-arbitrary-values.md), [`no-inline-styles`](no-inline-styles.md), [`no-raw-colors`](no-raw-colors.md), [`no-raw-html-sinks`](no-raw-html-sinks.md), [`no-restricted-import-names`](no-restricted-import-names.md), [`no-token-in-web-storage`](no-token-in-web-storage.md), [`require-image-dimensions`](require-image-dimensions.md), [`require-origin-check`](require-origin-check.md)

**From other tools:** [Oxlint: React](../tools/react.md) (33 on), [Oxlint: React performance](../tools/react-perf.md) (0 on), [Oxlint: accessibility](../tools/jsx-a11y.md) (30 on)

## TanStack

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`create-route-property-order`](create-route-property-order.md) | ⚪ Low | Write the options of a TanStack route in the order they run. | TanStack Start (prod) |
| [`no-tanstack-query-void-query-fn`](no-tanstack-query-void-query-fn.md) | 🟡 Medium | Return something from `queryFn`. | React (prod) |
| [`throw-route-answers`](throw-route-answers.md) | 🟠 High | Throw or return what `redirect()`, `notFound()`, `navigateTo()` and `createError()` give you. | TanStack Start, Next.js, Nuxt, SvelteKit (prod) |
| [`use-tanstack-query-stable-client`](use-tanstack-query-stable-client.md) | 🟡 Medium | Make the `QueryClient` once, not on every render. | React (prod) |

**Also for TanStack:** [`no-module-state`](no-module-state.md), [`no-public-env-secret`](no-public-env-secret.md), [`require-server-input-validation`](require-server-input-validation.md)

## Next.js

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`nextjs-security`](nextjs-security.md) | 🟠 High | Catches Next.js settings and calls that leak data or fail only in production. | Next.js (prod) |

**Also for Next.js:** [`no-dropped-check`](no-dropped-check.md), [`no-public-env-secret`](no-public-env-secret.md), [`no-zoom-lock`](no-zoom-lock.md), [`require-server-input-validation`](require-server-input-validation.md), [`throw-route-answers`](throw-route-answers.md)

**From other tools:** [Oxlint: Next.js](../tools/nextjs.md) (3 on)

## Astro

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`astro-security`](astro-security.md) | 🟠 High | Check the user in the route, not by its path in middleware, and keep Astro's CSRF check on. | Astro (prod) |

**Also for Astro:** [`no-public-env-secret`](no-public-env-secret.md), [`no-raw-html-sinks`](no-raw-html-sinks.md), [`require-secure-cookie-flags`](require-secure-cookie-flags.md), [`require-server-input-validation`](require-server-input-validation.md), [`safe-redirect`](safe-redirect.md)

## Vue & Nuxt

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`nuxt-security`](nuxt-security.md) | 🟠 High | Check the user in the route, cache nothing that belongs to one user, and keep state in `useState`. | Nuxt (prod) |

**Also for Vue & Nuxt:** [`no-module-state`](no-module-state.md), [`no-public-env-secret`](no-public-env-secret.md), [`no-raw-html-sinks`](no-raw-html-sinks.md), [`require-server-input-validation`](require-server-input-validation.md), [`safe-redirect`](safe-redirect.md), [`throw-route-answers`](throw-route-answers.md)

**From other tools:** [Oxlint: Vue](../tools/vue.md) (28 on)

## Svelte & SvelteKit

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`svelte-runes`](svelte-runes.md) | 🟡 Medium | Write Svelte 5: props from `$props()`, and a computed value as `$derived`. | Svelte |
| [`sveltekit-security`](sveltekit-security.md) | 🟠 High | Check the user where the data is loaded, and send no secret to the page. | SvelteKit (prod) |

**Also for Svelte & SvelteKit:** [`no-module-state`](no-module-state.md), [`no-public-env-secret`](no-public-env-secret.md), [`no-raw-html-sinks`](no-raw-html-sinks.md), [`require-server-input-validation`](require-server-input-validation.md), [`safe-redirect`](safe-redirect.md), [`throw-route-answers`](throw-route-answers.md)

## React Native

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`react-native-footguns`](react-native-footguns.md) | 🟡 Medium | Refuses text that no one sees, lists that draw every row, and the legacy bridge. | React Native (prod) |
| [`react-native-security`](react-native-security.md) | 🟠 High | Keeps tokens encrypted, checks what opens, and holds a WebView to your own pages. | React Native (prod) |

**Also for React Native:** [`no-public-env-secret`](no-public-env-secret.md)

## Drizzle

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`database-clock`](database-clock.md) | 🟡 Medium | Take the time from the database, not from the server. | Opt-in (Drizzle) |
| [`drizzle-column-types`](drizzle-column-types.md) | 🟡 Medium | Store a time with its zone, and a key in 64 bits. | Backend |
| [`drizzle-no-outer-db-in-tx`](drizzle-no-outer-db-in-tx.md) | 🟠 High | Inside a transaction, use `tx` and not `db`. | Backend (prod) |
| [`drizzle-sql-traps`](drizzle-sql-traps.md) | 🟠 High | Don't spread a list into `and(...)` or `or(...)`. | Backend |
| [`drizzle-write-needs-where`](drizzle-write-needs-where.md) | 🔴 Critical | Give every Drizzle `update` and `delete` a `.where(...)` that is always set. | Backend (prod) |
| [`no-append-only-writes`](no-append-only-writes.md) | 🟠 High | Only add rows to a table that is a history. | Opt-in (Drizzle) |
| [`no-query-in-loop`](no-query-in-loop.md) | 🟡 Medium | Read all the rows in one query, not one query for each row. | Opt-in (prod) |
| [`no-stale-write`](no-stale-write.md) | 🟠 High | Let the database count, and let it say who came first. Don't write what you read before. | Prod only |
| [`require-select-columns`](require-select-columns.md) | 🟡 Medium | Ask the database for the columns you use. | Backend (prod) |
| [`schema-table-exports`](schema-table-exports.md) | ⚪ Low | Keep queries and helpers out of the schema files. | Opt-in (Drizzle) |

**Also for Drizzle:** [`no-module-state`](no-module-state.md), [`no-pooled-session-state`](no-pooled-session-state.md), [`no-raw-sql-sinks`](no-raw-sql-sinks.md), [`no-tls-verify-off`](no-tls-verify-off.md)

## Zod

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`prefer-zod-validate`](prefer-zod-validate.md) | ⚪ Low | Use `.validate()` when you only need yes or no. | Prod only |

## Design system

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`design-system-footguns`](design-system-footguns.md) | 🟡 Medium | Refuses Tailwind classes that go wrong on a phone, stutter, never exist, or hide where the keyboard is. | Web App (prod) |
| [`no-arbitrary-values`](no-arbitrary-values.md) | ⚪ Low | Use the theme's sizes, not numbers in square brackets. | Opt-in (Design System) |
| [`no-inline-styles`](no-inline-styles.md) | ⚪ Low | Style with classes, not with a `style` prop. | Opt-in (Design System) |
| [`no-raw-colors`](no-raw-colors.md) | ⚪ Low | Use the theme's color names, not colors. | Opt-in (Design System) |
| [`require-image-dimensions`](require-image-dimensions.md) | ⚪ Low | Say how big an image is before it loads. | Web App (prod) |

**Also for Design system:** [`isolate-names`](isolate-names.md)

**From other tools:** [Stylelint (CSS)](../tools/stylelint.md) (51 on), [html-validate (HTML)](../tools/html-validate.md) (64 on)

## Tests

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`no-leaky-test-globals`](no-leaky-test-globals.md) | ⚪ Low | Change a global with `vi.stubEnv` or `vi.stubGlobal`. | Tests only |
| [`no-mocked-api-in-journeys`](no-mocked-api-in-journeys.md) | 🟡 Medium | Don't fake your own API in an end-to-end test. | Tests only (E2E) |
| [`no-real-time-wait-in-tests`](no-real-time-wait-in-tests.md) | ⚪ Low | Wait for something to happen, not for time to pass. | Tests only |
| [`no-unfailable-test`](no-unfailable-test.md) | 🟡 Medium | Write a test that can fail. | Tests only |
| [`slow-test-reason`](slow-test-reason.md) | ⚪ Low | Say why a test is slow. | Tests only |

**From other tools:** [Oxlint: Vitest](../tools/vitest.md) (25 on), [Oxlint: Jest](../tools/jest.md) (0 on)

## Architecture

| Rule | Severity | In one line | Runs |
| --- | --- | --- | --- |
| [`deep-module-boundaries`](deep-module-boundaries.md) | ⚪ Low | Use another module only through its `index.ts`. | Opt-in (Architecture) |
| [`import-boundaries`](import-boundaries.md) | 🟡 Medium | Keeps an import out of the folders where it doesn't belong. | Auto (via helpers) |
| [`no-junk-drawer-folders`](no-junk-drawer-folders.md) | ⚪ Low | Name a file after what it is about. | Prod only |
| [`no-restricted-import-names`](no-restricted-import-names.md) | ⚪ Low | Refuses some of a module's exports, and leaves the rest. | Auto (via the stack) |

## Rules of other tools

The kit decides every rule of these tools, and each list says why. The one exception is `eslint-plugin-regexp`, where it picks 13. Two more rules, for [Opengrep](../opengrep.md), follow what a user sends from file to file.

| Tool | On | Off |
| --- | --- | --- |
| [Oxlint: JavaScript](../tools/eslint.md) | 68 | 119 |
| [Oxlint: TypeScript](../tools/typescript.md) | 61 | 52 |
| [Oxlint: Oxc's own](../tools/oxc.md) | 19 | 8 |
| [Oxlint: Unicorn](../tools/unicorn.md) | 28 | 110 |
| [Oxlint: imports](../tools/import.md) | 8 | 25 |
| [Oxlint: promises](../tools/promise.md) | 5 | 11 |
| [Oxlint: JSDoc](../tools/jsdoc.md) | 0 | 27 |
| [eslint-plugin-regexp](../tools/regexp.md) | 13 | 0 |
| [Oxlint: Node.js](../tools/node.md) | 1 | 10 |
| [Effect (@effect/tsgo)](../tools/effect.md) | 48 | 114 |
| [Oxlint: React](../tools/react.md) | 33 | 52 |
| [Oxlint: React performance](../tools/react-perf.md) | 0 | 4 |
| [Oxlint: accessibility](../tools/jsx-a11y.md) | 30 | 6 |
| [Oxlint: Next.js](../tools/nextjs.md) | 3 | 18 |
| [Oxlint: Vue](../tools/vue.md) | 28 | 18 |
| [Oxlint: Vitest](../tools/vitest.md) | 25 | 54 |
| [Oxlint: Jest](../tools/jest.md) | 0 | 66 |
| [Stylelint (CSS)](../tools/stylelint.md) | 51 | 103 |
| [html-validate (HTML)](../tools/html-validate.md) | 64 | 37 |
