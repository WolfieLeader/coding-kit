# Scores

Written by `node corpus/run.ts`. [README.md](README.md#score) says how to read it.

## TypeScript

11955 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `no-real-time-wait-in-tests` | 🔧 noisy | 10.9 | 391 | 27 | 66% | 2 |
| `env-only-in-config` | 🔧 noisy | 10.3 | 668 | 27 | 81% |  |
| `effect-error-channel` | 🔧 noisy | 8.5 | 286 | 14 | 64% | 3 |
| `require-catch-binding` | 🔧 noisy | 7.6 | 545 | 24 | 83% | 3 |
| `require-fetch-deadline` | 🔧 noisy | 5.3 | 169 | 24 | 62% | 3 |
| `no-pending-disabled` | 🔧 noisy | 3.1 | 206 | 36 | 91% | 1 |
| `require-select-columns` | 🔧 noisy | 2.9 | 165 | 85 | 78% | 3 |
| `disable-needs-reason` | 🔧 noisy | 2.3 | 306 | 56 | 91% | 5 |
| `no-junk-drawer-folders` | 🔧 noisy | 1.5 | 91 | 52 | 80% | 19 |
| `no-json-parse-cast` | 🔧 noisy | 1.3 | 30 | 30 | 50% |  |
| `design-system-footguns` | 🔧 noisy | 1.2 | 58 | 58 | 87% | 8 |
| `structured-logs` | ✅ trusted | 1.0 | 553 | 46 | 97% |  |
| `safe-redirect` | 🔧 noisy | 1.0 | 23 | 23 | 47% |  |
| `no-sensitive-output` | ✅ quiet | 0.9 | 22 | 22 | 50% |  |
| `no-unguarded-throwing-builtin` | ✅ quiet | 0.9 | 20 | 20 | 45% |  |
| `no-plain-secret-compare` | ✅ quiet | 0.9 | 16 | 16 | 31% |  |
| `react-effect-discipline` | ✅ quiet | 0.9 | 12 | 12 | 58% |  |
| `require-image-dimensions` | ✅ quiet | 0.7 | 8 | 8 | 50% |  |
| `require-server-input-validation` | ✅ quiet | 0.7 | 17 | 17 | 52% |  |
| `no-raw-html-sinks` | ✅ quiet | 0.6 | 7 | 7 | 0% |  |
| `bounded-decompress` | ✅ quiet | 0.6 | 7 | 7 | 0% |  |
| `no-dynamic-regexp` | ✅ quiet | 0.5 | 6 | 6 | 0% |  |
| `hono-security-and-rpc` | ✅ quiet | 0.4 | 9 | 9 | 44% |  |
| `no-weak-crypto` | ✅ quiet | 0.4 | 6 | 6 | 16% |  |
| `no-raw-sql-sinks` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-shell-exec` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-dynamic-member-write` | ✅ quiet | 0.3 | 4 | 4 | 25% | 3 |
| `no-blocking-kdf` | ✅ quiet | 0.3 | 3 | 3 | 0% |  |
| `react-no-leaked-render` | ✅ quiet | 0.2 | 5 | 5 | 80% |  |
| `fetch-body-consumed` | ✅ quiet | 0.2 | 19 | 19 | 89% | 3 |
| `effect-pipe` | ✅ quiet | 0.2 | 5 | 5 | 60% | 4 |
| `drizzle-sql-traps` | ✅ quiet | 0.2 | 4 | 4 | 50% |  |
| `no-leaked-interval` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `no-query-in-loop` | ✅ quiet | 0.1 | 14 | 14 | 92% |  |
| `shutdown-handles-sigterm` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-constant-lookup` | ✅ quiet | 0.1 | 3 | 3 | 66% |  |
| `drizzle-no-outer-db-in-tx` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `effect-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `websocket-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `require-origin-check` | ✅ quiet | 0.1 | 10 | 10 | 90% |  |
| `no-module-state` | ✅ quiet | 0.1 | 5 | 5 | 80% | 1 |
| `no-identical-branches` | ✅ trusted | 0.1 | 22 | 22 | 95% |  |
| `no-restricted-import-names` | ✅ trusted | 0.0 | 324 | 42 | 100% |  |
| `no-unfailable-test` | ✅ trusted | 0.0 | 103 | 24 | 100% | 1 |
| `no-invisible-characters` | ✅ trusted | 0.0 | 27 | 27 | 100% |  |
| `no-tls-verify-off` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `require-secure-cookie-flags` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `no-write-only-collection` | ✅ quiet | 0.0 | 5 | 5 | 100% |  |
| `try-holds-only-io` | ✅ quiet | 0.0 | 4 | 4 | 100% |  |
| `nextjs-security` | ✅ quiet | 0.0 | 3 | 3 | 100% |  |
| `no-static-element-id` | ✅ quiet | 0.0 | 3 | 3 | 100% | 2 |
| `require-token-checks` | ✅ quiet | 0.0 | 3 | 3 | 100% |  |
| `no-stale-write` | ✅ quiet | 0.0 | 2 | 2 | 100% |  |
| `no-zoom-lock` | ✅ quiet | 0.0 | 2 | 2 | 100% |  |
| `prefer-zod-validate` | ✅ quiet | 0.0 | 2 | 2 | 100% | 29 |
| `no-cwd-relative-read` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `no-public-cache-with-cookie` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `slow-test-reason` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `throw-route-answers` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `astro-security` | ⏸ not run |  | 0 | 0 |  |  |
| `create-route-property-order` | ⏸ not run |  | 0 | 0 |  |  |
| `database-clock` | ⏸ not run |  | 0 | 0 |  |  |
| `deep-module-boundaries` | ⏸ not run |  | 0 | 0 |  |  |
| `drizzle-column-types` | ➖ no report |  | 0 | 0 |  |  |
| `drizzle-no-legacy-v0-api` | ➖ no report |  | 0 | 0 |  |  |
| `drizzle-write-needs-where` | ➖ no report |  | 0 | 0 |  |  |
| `effect-no-legacy-v3` | ➖ no report |  | 0 | 0 |  |  |
| `effect-ui-security` | ⏸ not run |  | 0 | 0 |  |  |
| `import-boundaries` | ⏸ not run |  | 0 | 0 |  |  |
| `isolate-names` | ⏸ not run |  | 0 | 0 |  |  |
| `no-append-only-writes` | ⏸ not run |  | 0 | 0 |  |  |
| `no-arbitrary-values` | ⏸ not run |  | 0 | 0 |  |  |
| `no-boolean-sort-comparator` | ➖ no report |  | 0 | 0 |  |  |
| `no-case-mismatched-compare` | ➖ no report |  | 0 | 0 |  |  |
| `no-code-from-input` | ➖ no report |  | 0 | 0 |  |  |
| `no-confusable-identifiers` | ➖ no report |  | 0 | 0 |  |  |
| `no-dropped-check` | ➖ no report |  | 0 | 0 |  |  |
| `no-host-header-link` | ➖ no report |  | 0 | 0 |  |  |
| `no-inline-styles` | ⏸ not run |  | 0 | 0 |  |  |
| `no-leaky-test-globals` | ➖ no report |  | 0 | 0 |  |  |
| `no-local-date-string` | ➖ no report |  | 0 | 0 |  | 1 |
| `no-mocked-api-in-journeys` | ➖ no report |  | 0 | 0 |  |  |
| `no-plain-http` | ➖ no report |  | 0 | 0 |  |  |
| `no-pooled-session-state` | ⏸ not run |  | 0 | 0 |  |  |
| `no-proto-merge` | ➖ no report |  | 0 | 0 |  |  |
| `no-public-env-secret` | ➖ no report |  | 0 | 0 |  |  |
| `no-raw-colors` | ⏸ not run |  | 0 | 0 |  |  |
| `no-raw-html-answer` | ➖ no report |  | 0 | 0 |  |  |
| `no-redacted-value` | ⏸ not run |  | 0 | 0 |  |  |
| `no-style-assertions` | ⏸ not run |  | 0 | 0 |  |  |
| `no-tanstack-query-void-query-fn` | ➖ no report |  | 0 | 0 |  |  |
| `no-token-in-web-storage` | ➖ no report |  | 0 | 0 |  |  |
| `no-type-predicates` | ⏸ not run |  | 0 | 0 |  | 1 |
| `no-unconditional-self-recursion` | ➖ no report |  | 0 | 0 |  |  |
| `nuxt-security` | ➖ no report |  | 0 | 0 |  |  |
| `prefer-lookup-object` | ⏸ not run |  | 0 | 0 |  |  |
| `require-openapi-routes` | ⏸ not run |  | 0 | 0 |  |  |
| `require-readable-spacing` | ⏸ not run |  | 0 | 0 |  |  |
| `require-route-security-test` | ⏸ not run |  | 0 | 0 |  |  |
| `reuse-intl` | ⏸ not run |  | 0 | 0 |  |  |
| `safe-file-mode` | ➖ no report |  | 0 | 0 |  |  |
| `safe-telemetry-keys` | ➖ no report |  | 0 | 0 |  |  |
| `schema-table-exports` | ⏸ not run |  | 0 | 0 |  |  |
| `svelte-runes` | ➖ no report |  | 0 | 0 |  |  |
| `sveltekit-security` | ➖ no report |  | 0 | 0 |  |  |
| `use-tanstack-query-stable-client` | ➖ no report |  | 0 | 0 |  |  |
| `zod-schema-name` | ⏸ not run |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `no-real-time-wait-in-tests` | 2 in 3 make a test slow or flaky. The others wait on purpose: to show that nothing happens, or for a real server's clock. |
| `env-only-in-config` | A convention: one module reads the environment. 4 in 5 reports are right, in repositories that never adopted it. |
| `effect-error-channel` | It finds errors that disappear, such as a `tryPromise` with no `catch`, whose users read only "An unknown error occurred". The false ones drop a failure on purpose while cleaning up, or give it a message a few lines below. |
| `require-catch-binding` | 4 in 5 hide a failure without a word. In the others the failure means "no", and a comment inside the `catch` answers the rule. |
| `require-fetch-deadline` | 3 in 5 can hang for good. The others load the page's own files, or make no request at all. |
| `no-pending-disabled` | 9 in 10 are right. It is noisy only because it finds so many. |
| `require-select-columns` | 8 in 10 load columns that no caller reads, or send all of them to a client: one sends a connected app's access token, another every bank account's routing number and its encrypted account number. In the others the table is small, or its callers need most of the row, and the file with the query shows neither. |
| `disable-needs-reason` | 9 in 10 reports catch unexplained or blanket disables in hand-written code, including disables that silence security rules. The false ones are generated `.d.ts` files emitted by tools such as `wrangler types` and SST, which belong in `ignorePatterns`. |
| `no-junk-drawer-folders` | 8 in 10 are right. One app keeps 37 files on billing, teams and signing in a single `lib/utils/`, where nobody looks for them. The false ones hold one subject, which the folder above names. |
| `no-json-parse-cast` | It guards data from outside. The false ones read what the program itself wrote, or are checked field by field where they are used. |
| `design-system-footguns` | 51 of 58 reports catch issues such as content hidden behind phone toolbars or transitions on every property. Most false reports are on desktop-only pages. |
| `safe-redirect` | Half of them let a stranger pick the site, or run a script URL. In the others another file wrote the address or checked it, and a saved `returnTo` looks the same either way. |

## Go

14395 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `jsonv2omitempty` | 🔧 noisy | 5.7 | 457 | 39 | 82% |  |
| `httperrortext` | ✅ quiet | 1.0 | 9 | 9 | 55% |  |
| `httpclienttimeout` | ✅ quiet | 0.8 | 13 | 13 | 15% | 2 |
| `secretequal` | ✅ quiet | 0.6 | 12 | 12 | 33% |  |
| `pgxrowsaffected` | ✅ quiet | 0.4 | 10 | 10 | 40% | 1 |
| `boundedio` | ✅ quiet | 0.3 | 23 | 23 | 82% | 2 |
| `mainrootctx` | ✅ quiet | 0.3 | 5 | 5 | 20% |  |
| `unreadcase` | ✅ quiet | 0.2 | 22 | 22 | 86% |  |
| `shutdown` | ✅ quiet | 0.2 | 6 | 6 | 50% |  |
| `slogsafe` | ✅ quiet | 0.2 | 3 | 3 | 0% |  |
| `unfailabletest` | ✅ quiet | 0.1 | 7 | 7 | 71% |  |
| `scannererr` | ✅ quiet | 0.1 | 10 | 10 | 80% |  |
| `sqltext` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `sqlrowserr` | ✅ quiet | 0.0 | 17 | 17 | 100% |  |
| `connectvalidate` | ➖ no report |  | 0 | 0 |  |  |
| `connstream` | ➖ no report |  | 0 | 0 |  |  |
| `droppedcheck` | ➖ no report |  | 0 | 0 |  |  |
| `failopen` | ➖ no report |  | 0 | 0 |  |  |
| `franzgo` | ➖ no report |  | 0 | 0 |  |  |
| `ginabort` | ➖ no report |  | 0 | 0 |  |  |
| `gooselock` | ➖ no report |  | 0 | 0 |  |  |
| `hostlink` | ➖ no report |  | 0 | 0 |  |  |
| `invisiblechar` | ➖ no report |  | 0 | 0 |  |  |
| `jsonduration` | ➖ no report |  | 0 | 0 |  |  |
| `massassign` | ➖ no report |  | 0 | 0 |  |  |
| `origincheck` | ➖ no report |  | 0 | 0 |  |  |
| `passwordhash` | ➖ no report |  | 0 | 0 |  |  |
| `plainhttp` | ➖ no report |  | 0 | 0 |  |  |
| `pooledsession` | ➖ no report |  | 0 | 0 |  |  |
| `protojson` | ➖ no report |  | 0 | 0 |  |  |
| `regexloop` | ➖ no report |  | 0 | 0 |  |  |
| `requestcode` | ➖ no report |  | 0 | 0 |  |  |
| `secretanswer` | ➖ no report |  | 0 | 0 |  |  |
| `sharedcache` | ➖ no report |  | 0 | 0 |  |  |
| `stalewrite` | ➖ no report |  | 0 | 0 |  |  |
| `telemetrykeys` | ➖ no report |  | 0 | 0 |  |  |
| `testclock` | ➖ no report |  | 0 | 0 |  | 3 |
| `timeequal` | ➖ no report |  | 0 | 0 |  |  |
| `tokencheck` | ➖ no report |  | 0 | 0 |  |  |
| `txscope` | ➖ no report |  | 0 | 0 |  |  |
| `validatetag` | ➖ no report |  | 0 | 0 |  |  |
| `websocketorigin` | ➖ no report |  | 0 | 0 |  |  |
| `wirealloc` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `jsonv2omitempty` | 4 in 5 are right. The others are structs that are only read, never written as JSON, and another package can decide that. |

## Python

5318 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `test-clock` | 🔧 noisy | 1.1 | 27 | 27 | 77% |  |
| `secret-compare` | 🔧 noisy | 1.1 | 6 | 6 | 0% |  |
| `pooled-session` | ✅ quiet | 0.8 | 5 | 5 | 20% |  |
| `select-columns` | ✅ quiet | 0.6 | 4 | 4 | 25% |  |
| `safe-logs` | ✅ quiet | 0.4 | 4 | 4 | 50% |  |
| `known-origin` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `transaction-handle` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `write-needs-where` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `failable-tests` | ✅ quiet | 0.0 | 2 | 2 | 100% |  |
| `bounded-read` | ➖ no report |  | 0 | 0 |  |  |
| `check-answer` | ➖ no report |  | 0 | 0 |  |  |
| `cipher-nonce` | ➖ no report |  | 0 | 0 |  |  |
| `code-from-input` | ➖ no report |  | 0 | 0 |  |  |
| `error-text` | ➖ no report |  | 0 | 0 |  |  |
| `fail-open` | ➖ no report |  | 0 | 0 |  |  |
| `guessable-token` | ➖ no report |  | 0 | 0 |  |  |
| `invisible-characters` | ➖ no report |  | 0 | 0 |  |  |
| `own-address` | ➖ no report |  | 0 | 0 |  |  |
| `password-hash` | ➖ no report |  | 0 | 0 |  |  |
| `plain-http` | ➖ no report |  | 0 | 0 |  |  |
| `redirect-target` | ➖ no report |  | 0 | 0 |  |  |
| `secret-answer` | ➖ no report |  | 0 | 0 |  |  |
| `server-html` | ➖ no report |  | 0 | 0 |  |  |
| `session-cookie` | ➖ no report |  | 0 | 0 |  |  |
| `shared-cache` | ➖ no report |  | 0 | 0 |  |  |
| `stale-write` | ➖ no report |  | 0 | 0 |  |  |
| `stop-signal` | ➖ no report |  | 0 | 0 |  |  |
| `telemetry-keys` | ➖ no report |  | 0 | 0 |  |  |
| `token-check` | ➖ no report |  | 0 | 0 |  |  |
| `websocket-origin` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `test-clock` | In Python 3 in 4, and in Rust 3 in 5, make a test slow or flaky, and could poll, wait for a signal or move a clock. The others have nothing to wait for: they let a task queue behind a lock or block on a full pipe, pace a workload, or show that nothing more comes. |
| `secret-compare` | In Rust 5 in 8 are right: login codes, a client secret and the header that guards an origin server, each compared with `==` against what a stranger sent. All 6 in Python are false. There the caller sent both values, had to pass a signature check first, or talks to a test stand-in, and most of that is out of the rule's sight. |

## Rust

3122 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `write-needs-where` | 🔧 noisy | 6.1 | 19 | 19 | 0% |  |
| `test-clock` | 🔧 noisy | 3.2 | 27 | 27 | 62% |  |
| `error-text` | 🔧 noisy | 2.6 | 16 | 16 | 50% |  |
| `safe-logs` | 🔧 noisy | 1.6 | 7 | 7 | 28% |  |
| `bounded-read` | 🔧 noisy | 1.6 | 5 | 5 | 0% |  |
| `secret-compare` | ✅ quiet | 1.0 | 8 | 8 | 62% |  |
| `token-check` | ✅ quiet | 0.6 | 2 | 2 | 0% |  |
| `stop-signal` | ✅ quiet | 0.3 | 1 | 1 | 0% |  |
| `select-columns` | ✅ quiet | 0.3 | 6 | 6 | 83% |  |
| `server-html` | ✅ quiet | 0.0 | 2 | 2 | 100% |  |
| `plain-http` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `telemetry-keys` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `check-answer` | ➖ no report |  | 0 | 0 |  |  |
| `cipher-nonce` | ➖ no report |  | 0 | 0 |  |  |
| `code-from-input` | ➖ no report |  | 0 | 0 |  |  |
| `fail-open` | ➖ no report |  | 0 | 0 |  |  |
| `failable-tests` | ➖ no report |  | 0 | 0 |  |  |
| `guessable-token` | ➖ no report |  | 0 | 0 |  |  |
| `invisible-characters` | ➖ no report |  | 0 | 0 |  |  |
| `known-origin` | ➖ no report |  | 0 | 0 |  |  |
| `own-address` | ➖ no report |  | 0 | 0 |  |  |
| `password-hash` | ➖ no report |  | 0 | 0 |  |  |
| `pooled-session` | ➖ no report |  | 0 | 0 |  |  |
| `redirect-target` | ➖ no report |  | 0 | 0 |  |  |
| `secret-answer` | ➖ no report |  | 0 | 0 |  |  |
| `session-cookie` | ➖ no report |  | 0 | 0 |  |  |
| `shared-cache` | ➖ no report |  | 0 | 0 |  |  |
| `stale-write` | ➖ no report |  | 0 | 0 |  |  |
| `transaction-handle` | ➖ no report |  | 0 | 0 |  |  |
| `websocket-origin` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `write-needs-where` | In Rust all 19 reports are false: 9 write to a table that holds one row, such as the settings of a server, and 10 empty a whole table on purpose, to rebuild or reset it. None of them says so with `WHERE true` or an allow comment, and the file cannot show it. A forgotten `WHERE` looks exactly the same and costs every row of the table, so the rule asks for a word instead of staying silent. |
| `test-clock` | In Python 3 in 4, and in Rust 3 in 5, make a test slow or flaky, and could poll, wait for a signal or move a clock. The others have nothing to wait for: they let a task queue behind a lock or block on a full pipe, pace a workload, or show that nothing more comes. |
| `error-text` | In Rust 8 in 16 are right: they send the text of any database, disk or `anyhow` error to whoever asked. In the others the text says nothing of the server: a web library tells why a value of the program is no JSON, or the branch can never run. The types that show it are in another file or crate. |
| `safe-logs` | In Python 2 in 4 are right, and in Rust 2 in 7: they write the whole URL of every request to a log, with any key in its query. The false ones run only in development, or behind a setting whose whole point is to log tokens, and the file with the log line rarely shows that. |
| `bounded-read` | All 5 reports in Rust are false, and none in Python: 3 are in a vendored archive helper that nobody calls, 1 reads a column that the program packed itself, and 1 is a route of the development server. The file with the read shows none of that. The same code behind a public route lets one request take all the memory of the server. |
