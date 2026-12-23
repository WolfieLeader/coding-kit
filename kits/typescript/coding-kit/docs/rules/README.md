<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Rules

The kit's own 89 rules, by stack. Each page says why, with a bad and a good example. The tests run every example, so a page can't be wrong about its rule.

- **Always:** in every file.
- **Prod:** not in tests. `paths.tests` names yours, when they aren't `*.test.*`, `*.spec.*` or in a `test`, `tests` or `__tests__` folder.
- **Opt-in:** off until you turn it on. **Auto:** the stack or a helper sets it.

## Core TypeScript

| Rule | In one line | Runs |
| --- | --- | --- |
| [`disable-needs-reason`](disable-needs-reason.md) | Say why when you turn a rule off. | Always |
| [`no-boolean-sort-comparator`](no-boolean-sort-comparator.md) | Return a number from a sort function, not `true` or `false`. | Always |
| [`no-case-mismatched-compare`](no-case-mismatched-compare.md) | Refuses a comparison that can never be true because of upper and lower case. | Always |
| [`no-constant-lookup`](no-constant-lookup.md) | Refuses a lookup or a comparison that always gives the same answer. | Always |
| [`no-dynamic-regexp`](no-dynamic-regexp.md) | Don't let any text become a regular expression. | Prod only |
| [`no-identical-branches`](no-identical-branches.md) | Refuses an `if` or a `? :` that does the same thing both ways. | Always |
| [`no-json-parse-cast`](no-json-parse-cast.md) | Check JSON from outside before you give it a type. | Prod only |
| [`no-leaked-interval`](no-leaked-interval.md) | Keep the handle of `setInterval`, so you can stop it. | Prod only |
| [`no-local-date-string`](no-local-date-string.md) | Give a date text its time zone. | Always |
| [`no-module-state`](no-module-state.md) | Don't keep one request's data where the next request finds it. | Prod only |
| [`no-type-predicates`](no-type-predicates.md) | Let a schema prove a type, not a hand-written `x is T`. | Opt-in (prod) |
| [`no-unconditional-self-recursion`](no-unconditional-self-recursion.md) | Refuses a function that always calls itself. | Always |
| [`no-unguarded-throwing-builtin`](no-unguarded-throwing-builtin.md) | Catch the error of a built-in that throws on bad input. | Prod only |
| [`no-write-only-collection`](no-write-only-collection.md) | Refuses a local list, set or map that is filled and never read. | Always |
| [`prefer-lookup-object`](prefer-lookup-object.md) | Use a table for a long `switch` that only turns one value into another. | Opt-in (Style) |
| [`require-catch-binding`](require-catch-binding.md) | Do something with an error that you catch. | Always |
| [`require-readable-spacing`](require-readable-spacing.md) | Leave a blank line after the imports and around large declarations. | Opt-in (autofix) |

**From other tools:** [Oxlint: JavaScript](../tools/eslint.md) (68 on), [Oxlint: TypeScript](../tools/typescript.md) (61 on), [Oxlint: Oxc's own](../tools/oxc.md) (19 on), [Oxlint: Unicorn](../tools/unicorn.md) (29 on), [Oxlint: imports](../tools/import.md) (8 on), [Oxlint: promises](../tools/promise.md) (5 on), [Oxlint: JSDoc](../tools/jsdoc.md) (0 on), [eslint-plugin-regexp](../tools/regexp.md) (13 on)

## Security

| Rule | In one line | Runs |
| --- | --- | --- |
| [`bounded-decompress`](bounded-decompress.md) | Give every decompression a size limit. | Prod only |
| [`no-confusable-identifiers`](no-confusable-identifiers.md) | Refuses a name that mixes alphabets to look like another name. | Always |
| [`no-invisible-characters`](no-invisible-characters.md) | Refuses characters that you can't see in the source. | Always |
| [`no-plain-secret-compare`](no-plain-secret-compare.md) | Compare a secret with `crypto.timingSafeEqual`, not with `===`. | Always |
| [`no-public-env-secret`](no-public-env-secret.md) | Don't give a secret a public prefix. | Web App (prod) |
| [`no-raw-html-sinks`](no-raw-html-sinks.md) | Put text into the page as text, not as HTML. | Browser / React / Effect UI / Astro (prod) |
| [`no-raw-sql-sinks`](no-raw-sql-sinks.md) | Bind values into SQL. Never write them into its text. | Backend (prod) |
| [`no-sensitive-output`](no-sensitive-output.md) | Keep secrets, whole requests and error details out of logs and responses. | Backend (prod) |
| [`no-shell-exec`](no-shell-exec.md) | Run a program directly, with its arguments in a list. Don't go through a shell. | Always |
| [`no-tls-verify-off`](no-tls-verify-off.md) | Keep the check of a server's certificate on. | Always |
| [`no-weak-crypto`](no-weak-crypto.md) | Use SHA-256, AES-GCM and long keys where something is protected. | Always |
| [`require-route-security-test`](require-route-security-test.md) | Every route file needs a security test beside it. | Opt-in (Security) |
| [`require-secure-cookie-flags`](require-secure-cookie-flags.md) | Set `HttpOnly`, `Secure` and `SameSite` on every cookie the server sends. | Backend (prod) |
| [`require-server-input-validation`](require-server-input-validation.md) | Check what a client sends to a server function or a route before you use it. | Backend, TanStack Start, Next.js, Astro (prod) |
| [`safe-file-mode`](safe-file-mode.md) | Write file permissions in octal, and let nobody else write. | Always |
| [`safe-redirect`](safe-redirect.md) | Redirect only to a path you wrote, or to a target you checked against a list. | Prod only |
| [`websocket-server-security`](websocket-server-security.md) | Check who opens a WebSocket, how much they send and whether they are still there. | Backend (prod) |

## Services

| Rule | In one line | Runs |
| --- | --- | --- |
| [`env-only-in-config`](env-only-in-config.md) | Read environment variables in one file. | Backend (prod) |
| [`fetch-body-consumed`](fetch-body-consumed.md) | Read the body of a response, or cancel it. | Backend (prod) |
| [`no-blocking-kdf`](no-blocking-kdf.md) | Hash passwords with the async function. | Node or Bun + Service (prod) |
| [`no-cwd-relative-read`](no-cwd-relative-read.md) | Find a file from the folder of the code, not from where the program was started. | Node or Bun + Service (prod) |
| [`require-fetch-deadline`](require-fetch-deadline.md) | Give every request a time limit. | Prod only |
| [`safe-telemetry-keys`](safe-telemetry-keys.md) | Keep personal data out of traces, and IDs out of metric labels. | Backend (prod) |
| [`shutdown-handles-sigterm`](shutdown-handles-sigterm.md) | Stop cleanly on `SIGTERM`, not only on Ctrl-C. | Node or Bun + Service (prod) |
| [`structured-logs`](structured-logs.md) | Log a fixed message and put the values in fields. | Prod only |

**From other tools:** [Oxlint: Node.js](../tools/node.md) (1 on)

## Hono

| Rule | In one line | Runs |
| --- | --- | --- |
| [`hono-security-and-rpc`](hono-security-and-rpc.md) | Catches four Hono mistakes: open CORS, swallowed HTTP errors, echoed passwords and removed imports. | Backend (prod) |
| [`require-openapi-routes`](require-openapi-routes.md) | Write Hono routes with `createRoute`, so each one is checked and documented. | Opt-in (Hono OpenAPI) |

**Also for Hono:** [`no-sensitive-output`](no-sensitive-output.md), [`require-secure-cookie-flags`](require-secure-cookie-flags.md), [`require-server-input-validation`](require-server-input-validation.md), [`safe-redirect`](safe-redirect.md), [`websocket-server-security`](websocket-server-security.md)

## Effect

| Rule | In one line | Runs |
| --- | --- | --- |
| [`effect-error-channel`](effect-error-channel.md) | Give each failure a type, and never lose one. | Prod only (Effect files) |
| [`effect-no-legacy-v3`](effect-no-legacy-v3.md) | Use the Effect 4 names. | Always (Effect files) |
| [`effect-pipe`](effect-pipe.md) | Write Effect steps in the order they run. | Prod only (Effect files) |
| [`effect-server-security`](effect-server-security.md) | Catches three Effect server mistakes: open CORS, an app rebuilt on every request, and connections that never close. | Backend (prod) |
| [`no-redacted-value`](no-redacted-value.md) | Open a `Redacted` secret only in the file that sends it. | Opt-in (Effect) |
| [`try-holds-only-io`](try-holds-only-io.md) | Keep only the call that can fail inside `Effect.tryPromise`. | Always (Effect files) |

**Also for Effect:** [`no-restricted-import-names`](no-restricted-import-names.md), [`require-secure-cookie-flags`](require-secure-cookie-flags.md), [`shutdown-handles-sigterm`](shutdown-handles-sigterm.md), [`structured-logs`](structured-logs.md)

**From other tools:** [Effect (@effect/tsgo)](../tools/effect.md) (48 on)

## Effect UI

| Rule | In one line | Runs |
| --- | --- | --- |
| [`effect-ui-security`](effect-ui-security.md) | Keep raw HTML, inline scripts, plain secrets and the DevTools out of an Effect UI page. | Effect UI (prod) |

**Also for Effect UI:** [`no-raw-html-sinks`](no-raw-html-sinks.md)

## React

| Rule | In one line | Runs |
| --- | --- | --- |
| [`no-dynamic-member-write`](no-dynamic-member-write.md) | Don't write to a property that the caller names. | Browser / React (prod) |
| [`no-pending-disabled`](no-pending-disabled.md) | Don't disable the button that was just pressed. | React (prod) |
| [`no-static-element-id`](no-static-element-id.md) | Make an `id` with `useId()` where the page can hold the element twice. | React (prod) |
| [`no-zoom-lock`](no-zoom-lock.md) | Let people zoom. | React |
| [`react-effect-discipline`](react-effect-discipline.md) | Clean up what `useEffect` starts, list what it depends on, and don't load data in it. | React |
| [`react-no-leaked-render`](react-no-leaked-render.md) | Compare a number before `&&` in JSX. | React (prod) |

**Also for React:** [`design-system-footguns`](design-system-footguns.md), [`no-arbitrary-values`](no-arbitrary-values.md), [`no-inline-styles`](no-inline-styles.md), [`no-raw-colors`](no-raw-colors.md), [`no-raw-html-sinks`](no-raw-html-sinks.md), [`no-restricted-import-names`](no-restricted-import-names.md), [`require-image-dimensions`](require-image-dimensions.md)

**From other tools:** [Oxlint: React](../tools/react.md) (33 on), [Oxlint: React performance](../tools/react-perf.md) (0 on), [Oxlint: accessibility](../tools/jsx-a11y.md) (29 on)

## TanStack

| Rule | In one line | Runs |
| --- | --- | --- |
| [`create-route-property-order`](create-route-property-order.md) | Write the options of a TanStack route in the order they run. | TanStack Start (prod) |
| [`no-tanstack-query-void-query-fn`](no-tanstack-query-void-query-fn.md) | Return something from `queryFn`. | React (prod) |
| [`throw-route-answers`](throw-route-answers.md) | Throw or return what `redirect()` and `notFound()` give you. | TanStack Start, Next.js (prod) |
| [`use-tanstack-query-stable-client`](use-tanstack-query-stable-client.md) | Make the `QueryClient` once, not on every render. | React (prod) |

**Also for TanStack:** [`no-module-state`](no-module-state.md), [`no-public-env-secret`](no-public-env-secret.md), [`require-server-input-validation`](require-server-input-validation.md)

## Next.js

| Rule | In one line | Runs |
| --- | --- | --- |
| [`nextjs-security`](nextjs-security.md) | Catches Next.js settings and calls that leak data or fail only in production. | Next.js (prod) |

**Also for Next.js:** [`no-public-env-secret`](no-public-env-secret.md), [`no-zoom-lock`](no-zoom-lock.md), [`require-server-input-validation`](require-server-input-validation.md), [`throw-route-answers`](throw-route-answers.md)

**From other tools:** [Oxlint: Next.js](../tools/nextjs.md) (3 on)

## Astro

| Rule | In one line | Runs |
| --- | --- | --- |
| [`astro-security`](astro-security.md) | Check the user in the route, not by its path in middleware, and keep Astro's CSRF check on. | Astro (prod) |

**Also for Astro:** [`no-public-env-secret`](no-public-env-secret.md), [`no-raw-html-sinks`](no-raw-html-sinks.md), [`require-secure-cookie-flags`](require-secure-cookie-flags.md), [`require-server-input-validation`](require-server-input-validation.md), [`safe-redirect`](safe-redirect.md)

## Drizzle

| Rule | In one line | Runs |
| --- | --- | --- |
| [`database-clock`](database-clock.md) | Take the time from the database, not from the server. | Opt-in (Drizzle) |
| [`drizzle-column-types`](drizzle-column-types.md) | Store a time with its zone, and a key in 64 bits. | Backend |
| [`drizzle-no-legacy-v0-api`](drizzle-no-legacy-v0-api.md) | Use the Drizzle 1.0 names. | Backend |
| [`drizzle-no-outer-db-in-tx`](drizzle-no-outer-db-in-tx.md) | Inside a transaction, use `tx` and not `db`. | Backend |
| [`drizzle-sql-traps`](drizzle-sql-traps.md) | Don't spread a list into `and(...)` or `or(...)`. | Backend |
| [`drizzle-write-needs-where`](drizzle-write-needs-where.md) | Give every Drizzle `update` and `delete` a `.where(...)` that is always set. | Backend |
| [`no-append-only-writes`](no-append-only-writes.md) | Only add rows to a table that is a history. | Opt-in (Drizzle) |
| [`require-select-columns`](require-select-columns.md) | Ask the database for the columns you use. | Backend (prod) |
| [`schema-table-exports`](schema-table-exports.md) | Keep queries and helpers out of the schema files. | Opt-in (Drizzle) |

**Also for Drizzle:** [`no-module-state`](no-module-state.md), [`no-raw-sql-sinks`](no-raw-sql-sinks.md), [`no-tls-verify-off`](no-tls-verify-off.md)

## Zod

| Rule | In one line | Runs |
| --- | --- | --- |
| [`prefer-zod-validate`](prefer-zod-validate.md) | Use `.validate()` when you only need yes or no. | Prod only |
| [`zod-schema-name`](zod-schema-name.md) | Start the name of a Zod schema with `z`. | Opt-in (Zod) |

## Design system

| Rule | In one line | Runs |
| --- | --- | --- |
| [`design-system-footguns`](design-system-footguns.md) | Refuses two Tailwind classes that go wrong on a phone or stutter. | Web App (prod) |
| [`no-arbitrary-values`](no-arbitrary-values.md) | Use the theme's sizes, not numbers in square brackets. | Opt-in (Design System) |
| [`no-inline-styles`](no-inline-styles.md) | Style with classes, not with a `style` prop. | Opt-in (Design System) |
| [`no-raw-colors`](no-raw-colors.md) | Use the theme's color names, not colors. | Opt-in (Design System) |
| [`require-image-dimensions`](require-image-dimensions.md) | Say how big an image is before it loads. | Web App (prod) |

**From other tools:** [Stylelint (CSS)](../tools/stylelint.md) (50 on), [html-validate (HTML)](../tools/html-validate.md) (64 on)

## Tests

| Rule | In one line | Runs |
| --- | --- | --- |
| [`no-leaky-test-globals`](no-leaky-test-globals.md) | Change a global with `vi.stubEnv` or `vi.stubGlobal`. | Tests only |
| [`no-mocked-api-in-journeys`](no-mocked-api-in-journeys.md) | Don't fake your own API in an end-to-end test. | Tests only (E2E) |
| [`no-real-time-wait-in-tests`](no-real-time-wait-in-tests.md) | Wait for something to happen, not for time to pass. | Tests only |
| [`no-style-assertions`](no-style-assertions.md) | Test what people see, not which classes it has. | Opt-in (UI Tests) |
| [`no-unfailable-test`](no-unfailable-test.md) | Write a test that can fail. | Tests only |
| [`slow-test-reason`](slow-test-reason.md) | Say why a test is slow. | Tests only |

**From other tools:** [Oxlint: Vitest](../tools/vitest.md) (25 on), [Oxlint: Jest](../tools/jest.md) (0 on)

## Architecture

| Rule | In one line | Runs |
| --- | --- | --- |
| [`deep-module-boundaries`](deep-module-boundaries.md) | Use another module only through its `index.ts`. | Opt-in (Architecture) |
| [`import-boundaries`](import-boundaries.md) | Keeps an import out of the folders where it doesn't belong. | Auto (via helpers) |
| [`no-junk-drawer-folders`](no-junk-drawer-folders.md) | Name a file after what it is about. | Prod only |
| [`no-restricted-import-names`](no-restricted-import-names.md) | Refuses some of a module's exports, and leaves the rest. | Auto (via the stack) |

## Rules of other tools

The kit decides every rule of these tools, and each list says why. The one exception is `eslint-plugin-regexp`, where it picks 13. Two more rules, for [Opengrep](../opengrep.md), follow what a user sends from file to file.

| Tool | On | Off |
| --- | --- | --- |
| [Oxlint: JavaScript](../tools/eslint.md) | 68 | 119 |
| [Oxlint: TypeScript](../tools/typescript.md) | 61 | 52 |
| [Oxlint: Oxc's own](../tools/oxc.md) | 19 | 8 |
| [Oxlint: Unicorn](../tools/unicorn.md) | 29 | 109 |
| [Oxlint: imports](../tools/import.md) | 8 | 25 |
| [Oxlint: promises](../tools/promise.md) | 5 | 11 |
| [Oxlint: JSDoc](../tools/jsdoc.md) | 0 | 27 |
| [eslint-plugin-regexp](../tools/regexp.md) | 13 | 0 |
| [Oxlint: Node.js](../tools/node.md) | 1 | 10 |
| [Effect (@effect/tsgo)](../tools/effect.md) | 48 | 112 |
| [Oxlint: React](../tools/react.md) | 33 | 52 |
| [Oxlint: React performance](../tools/react-perf.md) | 0 | 4 |
| [Oxlint: accessibility](../tools/jsx-a11y.md) | 29 | 7 |
| [Oxlint: Next.js](../tools/nextjs.md) | 3 | 18 |
| [Oxlint: Vitest](../tools/vitest.md) | 25 | 54 |
| [Oxlint: Jest](../tools/jest.md) | 0 | 66 |
| [Stylelint (CSS)](../tools/stylelint.md) | 50 | 104 |
| [html-validate (HTML)](../tools/html-validate.md) | 64 | 37 |
