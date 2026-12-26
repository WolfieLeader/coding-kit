# Scores

Written by `node corpus/run.ts`. [README.md](README.md#score) says how to read it.

## TypeScript

11644 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `require-catch-binding` | 🔧 noisy | 11.5 | 537 | 16 | 75% | 3 |
| `env-only-in-config` | 🔧 noisy | 11.4 | 666 | 25 | 80% |  |
| `no-real-time-wait-in-tests` | 🔧 noisy | 11.2 | 391 | 27 | 66% | 2 |
| `effect-error-channel` | 🔧 noisy | 9.4 | 286 | 13 | 61% | 3 |
| `require-fetch-deadline` | 🔧 noisy | 5.4 | 169 | 24 | 62% | 3 |
| `require-select-columns` | 🔧 noisy | 2.9 | 163 | 83 | 79% | 3 |
| `structured-logs` | ✅ trusted | 2.0 | 530 | 23 | 95% |  |
| `no-junk-drawer-folders` | 🔧 noisy | 1.5 | 91 | 52 | 80% | 19 |
| `no-pending-disabled` | 🔧 noisy | 1.5 | 206 | 36 | 91% | 1 |
| `no-json-parse-cast` | 🔧 noisy | 1.3 | 29 | 29 | 48% |  |
| `no-plain-secret-compare` | 🔧 noisy | 1.2 | 16 | 16 | 12% |  |
| `no-unguarded-throwing-builtin` | 🔧 noisy | 1.1 | 22 | 22 | 40% |  |
| `safe-redirect` | 🔧 noisy | 1.0 | 23 | 23 | 47% |  |
| `no-sensitive-output` | ✅ quiet | 0.9 | 21 | 21 | 52% |  |
| `require-server-input-validation` | ✅ quiet | 0.7 | 17 | 17 | 52% |  |
| `disable-needs-reason` | ✅ trusted | 0.6 | 290 | 40 | 97% | 5 |
| `design-system-footguns` | ✅ quiet | 0.6 | 58 | 58 | 87% | 8 |
| `bounded-decompress` | ✅ quiet | 0.6 | 7 | 7 | 0% |  |
| `no-raw-html-sinks` | ✅ quiet | 0.6 | 7 | 7 | 0% |  |
| `no-dynamic-regexp` | ✅ quiet | 0.5 | 6 | 6 | 0% |  |
| `react-effect-discipline` | ✅ quiet | 0.4 | 12 | 12 | 58% |  |
| `hono-security-and-rpc` | ✅ quiet | 0.4 | 9 | 9 | 44% |  |
| `no-raw-sql-sinks` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-shell-exec` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-weak-crypto` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `require-image-dimensions` | ✅ quiet | 0.3 | 8 | 8 | 50% |  |
| `fetch-body-consumed` | ✅ quiet | 0.2 | 19 | 19 | 89% | 3 |
| `effect-pipe` | ✅ quiet | 0.2 | 5 | 5 | 60% | 4 |
| `drizzle-sql-traps` | ✅ quiet | 0.2 | 4 | 4 | 50% |  |
| `no-dynamic-member-write` | ✅ quiet | 0.2 | 3 | 3 | 33% | 3 |
| `no-leaked-interval` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `no-constant-lookup` | ✅ quiet | 0.1 | 3 | 3 | 66% |  |
| `drizzle-no-outer-db-in-tx` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `effect-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-blocking-kdf` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `shutdown-handles-sigterm` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `websocket-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `require-origin-check` | ✅ quiet | 0.1 | 10 | 10 | 90% |  |
| `no-module-state` | ✅ quiet | 0.1 | 5 | 5 | 80% | 1 |
| `react-no-leaked-render` | ✅ quiet | 0.1 | 5 | 5 | 80% |  |
| `no-identical-branches` | ✅ trusted | 0.1 | 22 | 22 | 95% |  |
| `no-restricted-import-names` | ✅ trusted | 0.0 | 324 | 42 | 100% |  |
| `no-unfailable-test` | ✅ trusted | 0.0 | 99 | 20 | 100% | 1 |
| `no-invisible-characters` | ✅ trusted | 0.0 | 27 | 27 | 100% |  |
| `no-tls-verify-off` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `require-secure-cookie-flags` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `no-write-only-collection` | ✅ quiet | 0.0 | 5 | 5 | 100% |  |
| `try-holds-only-io` | ✅ quiet | 0.0 | 4 | 4 | 100% |  |
| `nextjs-security` | ✅ quiet | 0.0 | 3 | 3 | 100% |  |
| `no-static-element-id` | ✅ quiet | 0.0 | 3 | 3 | 100% | 2 |
| `no-stale-write` | ✅ quiet | 0.0 | 2 | 2 | 100% |  |
| `prefer-zod-validate` | ✅ quiet | 0.0 | 2 | 2 | 100% | 29 |
| `no-cwd-relative-read` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `no-public-cache-with-cookie` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `require-token-checks` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `slow-test-reason` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `astro-security` | ➖ no report |  | 0 | 0 |  |  |
| `create-route-property-order` | ➖ no report |  | 0 | 0 |  |  |
| `database-clock` | ➖ no report |  | 0 | 0 |  |  |
| `deep-module-boundaries` | ➖ no report |  | 0 | 0 |  |  |
| `drizzle-column-types` | ➖ no report |  | 0 | 0 |  |  |
| `drizzle-no-legacy-v0-api` | ➖ no report |  | 0 | 0 |  |  |
| `drizzle-write-needs-where` | ➖ no report |  | 0 | 0 |  |  |
| `effect-no-legacy-v3` | ➖ no report |  | 0 | 0 |  |  |
| `effect-ui-security` | ➖ no report |  | 0 | 0 |  |  |
| `import-boundaries` | ➖ no report |  | 0 | 0 |  |  |
| `no-append-only-writes` | ➖ no report |  | 0 | 0 |  |  |
| `no-arbitrary-values` | ➖ no report |  | 0 | 0 |  |  |
| `no-boolean-sort-comparator` | ➖ no report |  | 0 | 0 |  |  |
| `no-case-mismatched-compare` | ➖ no report |  | 0 | 0 |  |  |
| `no-code-from-input` | ➖ no report |  | 0 | 0 |  |  |
| `no-confusable-identifiers` | ➖ no report |  | 0 | 0 |  |  |
| `no-dropped-check` | ➖ no report |  | 0 | 0 |  |  |
| `no-host-header-link` | ➖ no report |  | 0 | 0 |  |  |
| `no-inline-styles` | ➖ no report |  | 0 | 0 |  |  |
| `no-leaky-test-globals` | ➖ no report |  | 0 | 0 |  |  |
| `no-local-date-string` | ➖ no report |  | 0 | 0 |  | 1 |
| `no-mocked-api-in-journeys` | ➖ no report |  | 0 | 0 |  |  |
| `no-plain-http` | ➖ no report |  | 0 | 0 |  |  |
| `no-proto-merge` | ➖ no report |  | 0 | 0 |  |  |
| `no-public-env-secret` | ➖ no report |  | 0 | 0 |  |  |
| `no-raw-colors` | ➖ no report |  | 0 | 0 |  |  |
| `no-raw-html-answer` | ➖ no report |  | 0 | 0 |  |  |
| `no-redacted-value` | ➖ no report |  | 0 | 0 |  |  |
| `no-style-assertions` | ➖ no report |  | 0 | 0 |  |  |
| `no-tanstack-query-void-query-fn` | ➖ no report |  | 0 | 0 |  |  |
| `no-token-in-web-storage` | ➖ no report |  | 0 | 0 |  |  |
| `no-type-predicates` | ➖ no report |  | 0 | 0 |  | 1 |
| `no-unconditional-self-recursion` | ➖ no report |  | 0 | 0 |  |  |
| `no-zoom-lock` | ➖ no report |  | 0 | 0 |  |  |
| `prefer-lookup-object` | ➖ no report |  | 0 | 0 |  |  |
| `require-openapi-routes` | ➖ no report |  | 0 | 0 |  |  |
| `require-readable-spacing` | ➖ no report |  | 0 | 0 |  |  |
| `require-route-security-test` | ➖ no report |  | 0 | 0 |  |  |
| `safe-file-mode` | ➖ no report |  | 0 | 0 |  |  |
| `safe-telemetry-keys` | ➖ no report |  | 0 | 0 |  |  |
| `schema-table-exports` | ➖ no report |  | 0 | 0 |  |  |
| `throw-route-answers` | ➖ no report |  | 0 | 0 |  |  |
| `use-tanstack-query-stable-client` | ➖ no report |  | 0 | 0 |  |  |
| `zod-schema-name` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `require-catch-binding` | 4 in 5 hide a failure without a word. In the others the failure means "no", and a comment inside the `catch` answers the rule. |
| `env-only-in-config` | A convention: one module reads the environment. 4 in 5 reports are right, in repositories that never adopted it. |
| `no-real-time-wait-in-tests` | 2 in 3 make a test slow or flaky. The others wait on purpose: to show that nothing happens, or for a real server's clock. |
| `effect-error-channel` | It finds errors that disappear, such as a `tryPromise` with no `catch`, whose users read only "An unknown error occurred". The false ones drop a failure on purpose while cleaning up, or give it a message a few lines below. |
| `require-fetch-deadline` | 3 in 5 can hang for good. The others load the page's own files, or make no request at all. |
| `require-select-columns` | 8 in 10 load columns that no caller reads, or send all of them to a client: one sends a connected app's access token, another every bank account's routing number and its encrypted account number. In the others the table is small, or its callers need most of the row, and the file with the query shows neither. |
| `no-junk-drawer-folders` | 8 in 10 are right. One app keeps 37 files on billing, teams and signing in a single `lib/utils/`, where nobody looks for them. The false ones hold one subject, which the folder above names. |
| `no-pending-disabled` | 9 in 10 are right. It is noisy only because it finds so many. |
| `no-json-parse-cast` | It guards data from outside. The false ones read what the program itself wrote, or are checked field by field where they are used. |
| `no-plain-secret-compare` | Both real ones let an attacker guess a secret by timing. The false ones compare the caller's own two values, a value that is no secret, or a test server's key. |
| `no-unguarded-throwing-builtin` | 4 in 10 let a broken address or a stored value crash a page, or answer junk with a 500. The false ones read text that a signature, a schema of another file or the program itself already made sure of, and the file shows none of that. |
| `safe-redirect` | Half of them let a stranger pick the site, or run a script URL. In the others another file wrote the address or checked it, and a saved `returnTo` looks the same either way. |

## Go

14395 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `jsonv2omitempty` | 🔧 noisy | 5.7 | 457 | 39 | 82% |  |
| `httpclienttimeout` | ✅ quiet | 0.8 | 13 | 13 | 15% | 1 |
| `secretequal` | ✅ quiet | 0.6 | 12 | 12 | 33% |  |
| `pgxrowsaffected` | ✅ quiet | 0.4 | 10 | 10 | 40% | 1 |
| `boundedio` | ✅ quiet | 0.3 | 23 | 23 | 82% | 2 |
| `httperrortext` | ✅ quiet | 0.3 | 9 | 9 | 55% |  |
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
| `gooselock` | ➖ no report |  | 0 | 0 |  |  |
| `hostlink` | ➖ no report |  | 0 | 0 |  |  |
| `invisiblechar` | ➖ no report |  | 0 | 0 |  |  |
| `jsonduration` | ➖ no report |  | 0 | 0 |  |  |
| `massassign` | ➖ no report |  | 0 | 0 |  |  |
| `origincheck` | ➖ no report |  | 0 | 0 |  |  |
| `passwordhash` | ➖ no report |  | 0 | 0 |  |  |
| `plainhttp` | ➖ no report |  | 0 | 0 |  |  |
| `protojson` | ➖ no report |  | 0 | 0 |  |  |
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
