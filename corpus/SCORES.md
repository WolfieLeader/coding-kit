# Scores

Written by `node corpus/run.ts`. [README.md](README.md#score) says how to read it.

## TypeScript

11951 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `no-real-time-wait-in-tests` | 🔧 noisy | 10.9 | 391 | 27 | 66% | 2 |
| `env-only-in-config` | 🔧 noisy | 10.4 | 668 | 27 | 81% |  |
| `require-fetch-deadline` | 🔧 noisy | 5.3 | 169 | 24 | 62% | 3 |
| `require-catch-binding` | 🔧 noisy | 5.3 | 293 | 14 | 78% | 12 |
| `no-pending-disabled` | 🔧 noisy | 3.1 | 206 | 36 | 91% | 1 |
| `require-select-columns` | 🔧 noisy | 2.9 | 167 | 86 | 79% | 2 |
| `design-system-footguns` | 🔧 noisy | 1.6 | 76 | 58 | 87% | 8 |
| `no-junk-drawer-folders` | 🔧 noisy | 1.5 | 91 | 52 | 80% | 19 |
| `structured-logs` | ✅ trusted | 1.00 | 553 | 46 | 97% |  |
| `safe-redirect` | 🔧 noisy | 1.00 | 23 | 23 | 47% |  |
| `react-effect-discipline` | ✅ quiet | 0.98 | 13 | 12 | 58% |  |
| `no-sensitive-output` | ✅ quiet | 0.9 | 22 | 22 | 50% |  |
| `no-unguarded-throwing-builtin` | ✅ quiet | 0.7 | 17 | 17 | 52% |  |
| `bounded-decompress` | ⚠️ quiet (0 real) | 0.7 | 8 | 8 | 0% |  |
| `no-raw-html-sinks` | ⚠️ quiet (0 real) | 0.6 | 7 | 7 | 0% |  |
| `no-dynamic-regexp` | ⚠️ quiet (0 real) | 0.5 | 6 | 6 | 0% |  |
| `disable-needs-reason` | ✅ trusted | 0.5 | 302 | 52 | 98% | 5 |
| `no-weak-crypto` | ✅ quiet | 0.4 | 6 | 6 | 16% |  |
| `no-raw-sql-sinks` | ⚠️ quiet (0 real) | 0.4 | 5 | 5 | 0% |  |
| `no-shell-exec` | ⚠️ quiet (0 real) | 0.4 | 5 | 5 | 0% |  |
| `no-plain-secret-compare` | ✅ quiet | 0.4 | 10 | 9 | 55% |  |
| `no-query-in-loop` | ✅ quiet | 0.3 | 17 | 17 | 82% |  |
| `no-dynamic-member-write` | ✅ quiet | 0.3 | 4 | 4 | 25% | 3 |
| `no-blocking-kdf` | ⚠️ quiet (0 real) | 0.3 | 3 | 3 | 0% |  |
| `hono-security-and-rpc` | ✅ quiet | 0.3 | 7 | 7 | 57% |  |
| `require-server-input-validation` | ✅ quiet | 0.2 | 12 | 11 | 81% |  |
| `fetch-body-consumed` | ✅ quiet | 0.2 | 19 | 19 | 89% | 3 |
| `drizzle-sql-traps` | ✅ quiet | 0.2 | 4 | 4 | 50% |  |
| `effect-server-security` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `no-leaked-interval` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `shutdown-handles-sigterm` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-identical-branches` | ✅ trusted | 0.1 | 21 | 21 | 95% | 1 |
| `no-constant-lookup` | ✅ quiet | 0.1 | 3 | 3 | 66% |  |
| `drizzle-no-outer-db-in-tx` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `websocket-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `require-origin-check` | ✅ quiet | 0.1 | 10 | 10 | 90% |  |
| `no-module-state` | ✅ quiet | 0.1 | 5 | 5 | 80% | 1 |
| `no-restricted-import-names` | ✅ trusted | 0.0 | 324 | 42 | 100% |  |
| `effect-error-channel` | ✅ quiet | 0.0 | 252 | 7 | 100% | 5 |
| `no-unfailable-test` | ✅ trusted | 0.0 | 103 | 24 | 100% | 1 |
| `no-invisible-characters` | ✅ trusted | 0.0 | 35 | 27 | 100% |  |
| `no-tls-verify-off` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `require-secure-cookie-flags` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `no-write-only-collection` | ✅ quiet | 0.0 | 5 | 5 | 100% |  |
| `react-no-leaked-render` | ✅ quiet | 0.0 | 4 | 4 | 100% |  |
| `require-image-dimensions` | ✅ quiet | 0.0 | 4 | 4 | 100% |  |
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
| `drizzle-write-needs-where` | ➖ no report |  | 0 | 0 |  |  |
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
| `no-json-parse-cast` | ➖ no report |  | 0 | 0 |  | 15 |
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
| `no-tanstack-query-void-query-fn` | ➖ no report |  | 0 | 0 |  |  |
| `no-token-in-web-storage` | ➖ no report |  | 0 | 0 |  |  |
| `no-type-predicates` | ⏸ not run |  | 0 | 0 |  | 1 |
| `no-unconditional-self-recursion` | ➖ no report |  | 0 | 0 |  |  |
| `nuxt-security` | ➖ no report |  | 0 | 0 |  |  |
| `prefer-lookup-object` | ⏸ not run |  | 0 | 0 |  |  |
| `react-native-footguns` | ⏸ not run |  | 0 | 0 |  |  |
| `react-native-security` | ⏸ not run |  | 0 | 0 |  |  |
| `require-openapi-routes` | ⏸ not run |  | 0 | 0 |  |  |
| `require-route-security-test` | ⏸ not run |  | 0 | 0 |  |  |
| `reuse-intl` | ⏸ not run |  | 0 | 0 |  |  |
| `safe-file-mode` | ➖ no report |  | 0 | 0 |  |  |
| `safe-telemetry-keys` | ➖ no report |  | 0 | 0 |  |  |
| `schema-table-exports` | ⏸ not run |  | 0 | 0 |  |  |
| `svelte-runes` | ➖ no report |  | 0 | 0 |  |  |
| `sveltekit-security` | ➖ no report |  | 0 | 0 |  |  |
| `use-tanstack-query-stable-client` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `no-real-time-wait-in-tests` | 2 in 3 make a test slow or flaky. The others wait on purpose: to show that nothing happens, or for a real server's clock. |
| `env-only-in-config` | A convention: one module reads the environment. 4 in 5 reports are right, in repositories that never adopted it. |
| `require-fetch-deadline` | 3 in 5 can hang for good. The others load the page's own files, or make no request at all. |
| `require-catch-binding` | 4 in 5 hide a failure without a word. In the others the failure means "no", and a comment inside the `catch` answers the rule. |
| `no-pending-disabled` | 9 in 10 are right. It is noisy only because it finds so many. |
| `require-select-columns` | 8 in 10 load columns that no caller reads, or send all of them to a client: one sends a connected app's access token, another every bank account's routing number and its encrypted account number. In the others the table is small, or its callers need most of the row, and the file with the query shows neither. |
| `design-system-footguns` | 51 of 58 reports catch issues such as content hidden behind phone toolbars or transitions on every property. Most false reports are on desktop-only pages. |
| `no-junk-drawer-folders` | 8 in 10 are right. One app keeps 37 files on billing, teams and signing in a single `lib/utils/`, where nobody looks for them. The false ones hold one subject, which the folder above names. |
| `safe-redirect` | Half of them let a stranger pick the site, or run a script URL. In the others another file wrote the address or checked it, and a saved `returnTo` looks the same either way. |

## Go

14395 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `httperrortext` | 🔧 noisy | 20.7 | 296 | 32 | 71% |  |
| `jsonv2omitempty` | 🔧 noisy | 3.3 | 422 | 36 | 88% |  |
| `httpclienttimeout` | ✅ quiet | 0.8 | 13 | 12 | 16% | 2 |
| `secretequal` | ✅ quiet | 0.6 | 12 | 12 | 33% |  |
| `pgxrowsaffected` | ✅ quiet | 0.4 | 10 | 10 | 40% | 1 |
| `boundedio` | ✅ quiet | 0.3 | 23 | 23 | 82% | 2 |
| `mainrootctx` | ✅ quiet | 0.3 | 5 | 5 | 20% |  |
| `unreadcase` | ✅ quiet | 0.2 | 22 | 22 | 86% |  |
| `shutdown` | ✅ quiet | 0.2 | 6 | 6 | 50% |  |
| `slogsafe` | ⚠️ quiet (0 real) | 0.2 | 3 | 3 | 0% |  |
| `sqltext` | ⚠️ quiet (0 real) | 0.2 | 3 | 3 | 0% |  |
| `queryloop` | ✅ quiet | 0.2 | 59 | 59 | 94% |  |
| `unfailabletest` | ✅ quiet | 0.1 | 7 | 7 | 71% |  |
| `scannererr` | ✅ quiet | 0.1 | 10 | 10 | 80% |  |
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
| `osroot` | ➖ no report |  | 0 | 0 |  |  |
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
| `httperrortext` | 7 in 10 of the 32 labeled reports are right: they send the text of a failed database or service call to whoever asked. In the others only the program's own side reads the answer, or the text names nothing, and another file decides that. One API makes 237 of the 296 reports, since it writes nearly every server error this way. |
| `jsonv2omitempty` | 9 in 10 are right. The others are structs that are only read, never written as JSON, and another package can decide that. |

## Python

5318 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `test-clock` | ✅ quiet | 0.9 | 26 | 26 | 80% |  |
| `pooled-session` | ✅ quiet | 0.8 | 5 | 5 | 20% |  |
| `safe-logs` | ✅ quiet | 0.4 | 4 | 4 | 50% |  |
| `select-columns` | ✅ quiet | 0.4 | 3 | 3 | 33% |  |
| `bounded-read` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `known-origin` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `secret-compare` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `transaction-handle` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `write-needs-where` | ✅ quiet | 0.2 | 1 | 1 | 0% |  |
| `failable-tests` | ✅ quiet | 0.0 | 2 | 2 | 100% |  |
| `session-cookie` | ❔ label it |  | 1 | 0 |  |  |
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
| `shared-cache` | ➖ no report |  | 0 | 0 |  |  |
| `stale-write` | ➖ no report |  | 0 | 0 |  |  |
| `stop-signal` | ➖ no report |  | 0 | 0 |  |  |
| `telemetry-keys` | ➖ no report |  | 0 | 0 |  |  |
| `token-check` | ➖ no report |  | 0 | 0 |  |  |
| `websocket-origin` | ➖ no report |  | 0 | 0 |  |  |

## Rust

3103 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `detached-spawn` | 🔧 noisy | 19.6 | 68 | 19 | 10% |  |
| `unbounded-channel` | ⚠️ noisy (0 real) | 7.4 | 23 | 12 | 0% |  |
| `blocking-in-async` | 🔧 noisy | 5.8 | 19 | 19 | 5% |  |
| `write-needs-where` | ⚠️ noisy (0 real) | 5.5 | 17 | 17 | 0% |  |
| `test-clock` | 🔧 noisy | 1.9 | 23 | 23 | 73% |  |
| `safe-logs` | 🔧 noisy | 1.4 | 7 | 5 | 40% |  |
| `error-text` | ✅ quiet | 0.96 | 11 | 11 | 72% |  |
| `secret-compare` | ✅ quiet | 0.96 | 8 | 8 | 62% |  |
| `bounded-read` | ✅ quiet | 0.96 | 3 | 2 | 0% |  |
| `query-in-loop` | ✅ quiet | 0.6 | 3 | 3 | 33% |  |
| `token-check` | ✅ quiet | 0.6 | 2 | 2 | 0% |  |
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
| `stop-signal` | ➖ no report |  | 0 | 0 |  |  |
| `transaction-handle` | ➖ no report |  | 0 | 0 |  |  |
| `websocket-origin` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `detached-spawn` | 2 of 19 labeled reports are right: a listener or a whole server ends without a word. The others log their own errors, answer through a channel, or say in a comment why they run on. The rule asks for one `drop(…)` and a comment there, because a task that dies in silence looks just the same. |
| `unbounded-channel` | All 12 labeled reports are false: the channels carry what one person types, a few commands, or one small message from each worker, so they never fill up. What fills a channel is in another file. Requests that come in faster than the reader works would take all the memory, so the rule asks for a limit or a reason. |
| `blocking-in-async` | 1 in 19 is right: it reads a whole transcript, however large, on a thread that other work shares. The others make one small file call in a command or while a program starts, where nothing else waits. The same call in a server's request holds up everyone on that thread, and the file doesn't show which of the two it is. |
| `write-needs-where` | All 17 reports are false: 8 write to a table that holds one row, such as the settings of a server, and 9 empty or rewrite a whole table on purpose, to rebuild or reset it. None of them says so with `WHERE true` or an allow comment, and the file cannot show it. A forgotten `WHERE` looks exactly the same and costs every row of the table, so the rule asks for a word instead of staying silent. |
| `test-clock` | 3 in 4 make a test slow or flaky, and could poll, wait for a signal or move a clock. The others have nothing to wait for: they let a task queue behind a lock or block on a full pipe, pace a workload, or show that nothing more comes. |
| `safe-logs` | 2 of 5 labeled reports are right: they write the whole URL of every request to a log, with any key in its query. The false ones run only in development, or behind a setting whose whole point is to log tokens, and the file with the log line rarely shows that. |
