# Scores

Written by `node corpus/run.ts`. [README.md](README.md#score) says how to read it.

## TypeScript

11644 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `require-catch-binding` | 🔧 noisy | 21.0 | 611 | 20 | 60% | 3 |
| `env-only-in-config` | 🔧 noisy | 15.8 | 710 | 27 | 74% |  |
| `effect-error-channel` | 🔧 noisy | 15.2 | 305 | 19 | 42% | 3 |
| `no-real-time-wait-in-tests` | 🔧 noisy | 13.0 | 399 | 29 | 62% | 2 |
| `require-fetch-deadline` | 🔧 noisy | 6.8 | 172 | 24 | 54% | 3 |
| `structured-logs` | ✅ trusted | 2.0 | 532 | 23 | 95% |  |
| `no-unguarded-throwing-builtin` | 🔧 noisy | 2.0 | 32 | 32 | 28% |  |
| `no-plain-secret-compare` | 🔧 noisy | 2.0 | 25 | 25 | 8% |  |
| `no-json-parse-cast` | 🔧 noisy | 1.9 | 36 | 36 | 38% |  |
| `safe-redirect` | 🔧 noisy | 1.7 | 30 | 30 | 33% |  |
| `no-junk-drawer-folders` | 🔧 noisy | 1.5 | 91 | 52 | 80% | 19 |
| `no-pending-disabled` | 🔧 noisy | 1.5 | 206 | 36 | 91% | 1 |
| `design-system-footguns` | 🔧 noisy | 1.5 | 70 | 70 | 75% | 6 |
| `hono-security-and-rpc` | 🔧 noisy | 1.2 | 18 | 18 | 22% |  |
| `no-sensitive-output` | ✅ quiet | 0.9 | 22 | 22 | 50% |  |
| `react-effect-discipline` | ✅ quiet | 0.9 | 18 | 18 | 38% |  |
| `bounded-decompress` | ✅ quiet | 0.9 | 10 | 10 | 0% |  |
| `require-server-input-validation` | ✅ quiet | 0.8 | 18 | 18 | 50% |  |
| `require-secure-cookie-flags` | ✅ quiet | 0.8 | 15 | 15 | 40% |  |
| `no-shell-exec` | ✅ quiet | 0.8 | 9 | 9 | 0% |  |
| `require-image-dimensions` | ✅ quiet | 0.7 | 12 | 12 | 33% |  |
| `no-raw-html-sinks` | ✅ quiet | 0.7 | 8 | 8 | 0% |  |
| `disable-needs-reason` | ✅ trusted | 0.6 | 290 | 40 | 97% | 5 |
| `require-select-columns` | ✅ quiet | 0.6 | 36 | 36 | 80% | 9 |
| `no-static-element-id` | ✅ quiet | 0.6 | 10 | 10 | 30% | 2 |
| `no-dynamic-member-write` | ✅ quiet | 0.6 | 8 | 8 | 12% | 3 |
| `drizzle-sql-traps` | ✅ quiet | 0.5 | 8 | 8 | 25% |  |
| `prefer-zod-validate` | ✅ quiet | 0.5 | 8 | 8 | 25% | 29 |
| `no-dynamic-regexp` | ✅ quiet | 0.5 | 6 | 6 | 0% |  |
| `no-confusable-identifiers` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-raw-sql-sinks` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-weak-crypto` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `drizzle-write-needs-where` | ✅ quiet | 0.3 | 4 | 4 | 0% |  |
| `websocket-server-security` | ✅ quiet | 0.3 | 4 | 4 | 0% |  |
| `fetch-body-consumed` | ✅ quiet | 0.3 | 20 | 20 | 85% | 3 |
| `try-holds-only-io` | ✅ quiet | 0.3 | 7 | 7 | 57% |  |
| `effect-pipe` | ✅ quiet | 0.3 | 6 | 6 | 50% | 4 |
| `no-local-date-string` | ✅ quiet | 0.3 | 4 | 4 | 25% |  |
| `react-no-leaked-render` | ✅ quiet | 0.2 | 6 | 6 | 66% |  |
| `drizzle-no-outer-db-in-tx` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `no-leaked-interval` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `no-constant-lookup` | ✅ quiet | 0.1 | 3 | 3 | 66% |  |
| `drizzle-no-legacy-v0-api` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `effect-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-blocking-kdf` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `safe-file-mode` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `shutdown-handles-sigterm` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-module-state` | ✅ quiet | 0.1 | 5 | 5 | 80% | 1 |
| `no-identical-branches` | ✅ trusted | 0.1 | 22 | 22 | 95% |  |
| `no-restricted-import-names` | ✅ trusted | 0.0 | 324 | 42 | 100% |  |
| `no-unfailable-test` | ✅ trusted | 0.0 | 100 | 20 | 100% | 1 |
| `no-invisible-characters` | ✅ trusted | 0.0 | 27 | 27 | 100% |  |
| `no-tls-verify-off` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `no-write-only-collection` | ✅ quiet | 0.0 | 5 | 5 | 100% |  |
| `nextjs-security` | ✅ quiet | 0.0 | 3 | 3 | 100% |  |
| `no-cwd-relative-read` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `slow-test-reason` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `astro-security` | ➖ no report |  | 0 | 0 |  |  |
| `create-route-property-order` | ➖ no report |  | 0 | 0 |  |  |
| `database-clock` | ➖ no report |  | 0 | 0 |  |  |
| `deep-module-boundaries` | ➖ no report |  | 0 | 0 |  |  |
| `drizzle-column-types` | ➖ no report |  | 0 | 0 |  |  |
| `effect-no-legacy-v3` | ➖ no report |  | 0 | 0 |  |  |
| `effect-ui-security` | ➖ no report |  | 0 | 0 |  |  |
| `import-boundaries` | ➖ no report |  | 0 | 0 |  |  |
| `no-append-only-writes` | ➖ no report |  | 0 | 0 |  |  |
| `no-arbitrary-values` | ➖ no report |  | 0 | 0 |  |  |
| `no-boolean-sort-comparator` | ➖ no report |  | 0 | 0 |  |  |
| `no-case-mismatched-compare` | ➖ no report |  | 0 | 0 |  |  |
| `no-inline-styles` | ➖ no report |  | 0 | 0 |  |  |
| `no-leaky-test-globals` | ➖ no report |  | 0 | 0 |  |  |
| `no-mocked-api-in-journeys` | ➖ no report |  | 0 | 0 |  |  |
| `no-public-env-secret` | ➖ no report |  | 0 | 0 |  |  |
| `no-raw-colors` | ➖ no report |  | 0 | 0 |  |  |
| `no-redacted-value` | ➖ no report |  | 0 | 0 |  |  |
| `no-style-assertions` | ➖ no report |  | 0 | 0 |  |  |
| `no-tanstack-query-void-query-fn` | ➖ no report |  | 0 | 0 |  |  |
| `no-type-predicates` | ➖ no report |  | 0 | 0 |  | 1 |
| `no-unconditional-self-recursion` | ➖ no report |  | 0 | 0 |  |  |
| `no-zoom-lock` | ➖ no report |  | 0 | 0 |  |  |
| `prefer-lookup-object` | ➖ no report |  | 0 | 0 |  |  |
| `require-openapi-routes` | ➖ no report |  | 0 | 0 |  |  |
| `require-readable-spacing` | ➖ no report |  | 0 | 0 |  |  |
| `require-route-security-test` | ➖ no report |  | 0 | 0 |  |  |
| `safe-telemetry-keys` | ➖ no report |  | 0 | 0 |  |  |
| `schema-table-exports` | ➖ no report |  | 0 | 0 |  |  |
| `throw-route-answers` | ➖ no report |  | 0 | 0 |  |  |
| `use-tanstack-query-stable-client` | ➖ no report |  | 0 | 0 |  |  |
| `zod-schema-name` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `require-catch-binding` | 3 in 5 hide a failure without a word. In the others the failure means "no", and a comment inside the `catch` answers the rule. |
| `env-only-in-config` | A convention: one module reads the environment. 3 in 4 reports are right, in repositories that never adopted it. |
| `effect-error-channel` | It finds errors that disappear, such as a `tryPromise` with no `catch`, whose users read only "An unknown error occurred". The false ones drop a failure on purpose while cleaning up, or give it a message a few lines below. |
| `no-real-time-wait-in-tests` | 3 in 5 make a test slow or flaky. The others wait on purpose: to show that nothing happens, or for a real server's clock. |
| `require-fetch-deadline` | Half can hang for good. The others load the page's own files, or make no request at all. |
| `no-unguarded-throwing-builtin` | It finds input that crashes a request. The false ones read what the program itself wrote, or were checked by signature first. |
| `no-plain-secret-compare` | Both real ones let an attacker guess a secret by timing. The false ones compare the caller's own two values, a value that is no secret, or a test server's key. |
| `no-json-parse-cast` | It guards data from outside. The false ones are checked right after, or read what the program itself wrote. |
| `safe-redirect` | It guards sign-in redirects. The false ones were checked before, or built from the program's own address. |
| `no-junk-drawer-folders` | 8 in 10 are right. One app keeps 37 files on billing, teams and signing in a single `lib/utils/`, where nobody looks for them. The false ones hold one subject, which the folder above names. |
| `no-pending-disabled` | 9 in 10 are right. It is noisy only because it finds so many. |
| `design-system-footguns` | 3 in 4 are right. On a phone, a centered card 100vh tall sits low and scrolls for nothing. The false ones show inside a frame, or hold more than a screen. |
| `hono-security-and-rpc` | It guards passwords in error responses. The false ones are bodies that only a broken client gets wrong, or whose schema is in another file. |

## Go

14395 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `jsonv2omitempty` | 🔧 noisy | 8.0 | 485 | 42 | 76% |  |
| `httperrortext` | 🔧 noisy | 3.6 | 57 | 57 | 8% |  |
| `secretequal` | ✅ quiet | 1.0 | 18 | 18 | 22% |  |
| `pgxrowsaffected` | ✅ quiet | 0.8 | 16 | 16 | 25% | 1 |
| `httpclienttimeout` | ✅ quiet | 0.8 | 13 | 13 | 15% | 1 |
| `scannererr` | ✅ quiet | 0.7 | 18 | 18 | 44% |  |
| `mainrootctx` | ✅ quiet | 0.5 | 8 | 8 | 12% |  |
| `testclock` | ✅ quiet | 0.3 | 5 | 5 | 0% | 3 |
| `boundedio` | ✅ quiet | 0.3 | 23 | 23 | 82% | 2 |
| `timeequal` | ✅ quiet | 0.3 | 4 | 4 | 0% |  |
| `shutdown` | ✅ quiet | 0.2 | 6 | 6 | 50% |  |
| `slogsafe` | ✅ quiet | 0.2 | 3 | 3 | 0% |  |
| `unfailabletest` | ✅ quiet | 0.1 | 7 | 7 | 71% |  |
| `jsonduration` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `sqltext` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `sqlrowserr` | ✅ quiet | 0.0 | 17 | 17 | 100% |  |
| `connectvalidate` | ➖ no report |  | 0 | 0 |  |  |
| `connstream` | ➖ no report |  | 0 | 0 |  |  |
| `franzgo` | ➖ no report |  | 0 | 0 |  |  |
| `gooselock` | ➖ no report |  | 0 | 0 |  |  |
| `invisiblechar` | ➖ no report |  | 0 | 0 |  |  |
| `protojson` | ➖ no report |  | 0 | 0 |  |  |
| `telemetrykeys` | ➖ no report |  | 0 | 0 |  |  |
| `txscope` | ➖ no report |  | 0 | 0 |  |  |
| `validatetag` | ➖ no report |  | 0 | 0 |  |  |
| `websocketorigin` | ➖ no report |  | 0 | 0 |  |  |
| `wirealloc` | ➖ no report |  | 0 | 0 |  |  |

| Noisy rule | Why it stays on |
| --- | --- |
| `jsonv2omitempty` | 3 in 4 are right. The others are structs that are only read, never written as JSON, and another package can decide that. |
| `httperrortext` | It guards server details in public answers, and both public servers that send them do it through a helper of their own. The false ones are almost all in two single-user programs, where the client is the owner and wants to read what failed. |
