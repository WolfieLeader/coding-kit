# Scores

Written by `node corpus/run.ts`. [README.md](README.md#score) says how to read it.

## TypeScript

11644 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `effect-error-channel` | 🔧 noisy | 283.7 | 3841 | 50 | 14% |  |
| `no-module-state` | 🔧 noisy | 182.5 | 2168 | 50 | 2% |  |
| `structured-logs` | 🔧 noisy | 145.6 | 2568 | 50 | 34% |  |
| `no-junk-drawer-folders` | 🔧 noisy | 132.8 | 2495 | 50 | 38% |  |
| `require-catch-binding` | 🔧 noisy | 99.4 | 1653 | 50 | 30% |  |
| `env-only-in-config` | 🔧 noisy | 69.3 | 1344 | 50 | 40% |  |
| `no-type-predicates` | 🔧 noisy | 64.2 | 763 | 50 | 2% |  |
| `no-unguarded-throwing-builtin` | 🔧 noisy | 48.7 | 603 | 50 | 6% |  |
| `no-real-time-wait-in-tests` | 🔧 noisy | 38.6 | 724 | 50 | 38% |  |
| `no-pending-disabled` | 🔧 noisy | 27.7 | 538 | 50 | 40% |  |
| `require-select-columns` | 🔧 noisy | 25.5 | 412 | 50 | 28% |  |
| `require-fetch-deadline` | 🔧 noisy | 23.8 | 364 | 50 | 24% |  |
| `design-system-footguns` | 🔧 noisy | 19.2 | 294 | 50 | 24% |  |
| `no-json-parse-cast` | 🔧 noisy | 18.9 | 250 | 50 | 12% |  |
| `no-raw-sql-sinks` | 🔧 noisy | 18.3 | 213 | 50 | 0% |  |
| `safe-redirect` | 🔧 noisy | 16.8 | 218 | 50 | 10% |  |
| `prefer-zod-validate` | 🔧 noisy | 14.3 | 397 | 50 | 57% |  |
| `no-dynamic-regexp` | 🔧 noisy | 14.3 | 166 | 50 | 0% |  |
| `no-dynamic-member-write` | 🔧 noisy | 12.4 | 154 | 50 | 6% |  |
| `no-unfailable-test` | 🔧 noisy | 11.7 | 234 | 50 | 42% |  |
| `no-static-element-id` | 🔧 noisy | 8.3 | 107 | 50 | 10% |  |
| `no-plain-secret-compare` | 🔧 noisy | 7.7 | 93 | 50 | 4% |  |
| `drizzle-column-types` | 🔧 noisy | 7.6 | 88 | 50 | 0% |  |
| `effect-pipe` | 🔧 noisy | 6.6 | 89 | 46 | 13% |  |
| `no-sensitive-output` | 🔧 noisy | 4.8 | 67 | 50 | 16% |  |
| `disable-needs-reason` | 🔧 noisy | 3.6 | 352 | 50 | 88% |  |
| `hono-security-and-rpc` | 🔧 noisy | 3.3 | 43 | 43 | 9% |  |
| `no-restricted-import-names` | 🔧 noisy | 2.7 | 358 | 46 | 91% |  |
| `no-weak-crypto` | 🔧 noisy | 2.4 | 28 | 28 | 0% |  |
| `require-image-dimensions` | 🔧 noisy | 2.1 | 29 | 29 | 13% |  |
| `fetch-body-consumed` | 🔧 noisy | 2.0 | 43 | 43 | 46% |  |
| `no-invisible-characters` | 🔧 noisy | 1.7 | 30 | 30 | 33% |  |
| `react-effect-discipline` | 🔧 noisy | 1.7 | 27 | 27 | 25% |  |
| `bounded-decompress` | 🔧 noisy | 1.5 | 18 | 18 | 0% |  |
| `require-secure-cookie-flags` | ✅ quiet | 0.8 | 15 | 15 | 40% |  |
| `no-shell-exec` | ✅ quiet | 0.8 | 9 | 9 | 0% |  |
| `require-server-input-validation` | ✅ quiet | 0.7 | 10 | 10 | 20% |  |
| `drizzle-sql-traps` | ✅ quiet | 0.5 | 8 | 8 | 25% |  |
| `no-cwd-relative-read` | ✅ quiet | 0.5 | 7 | 7 | 14% |  |
| `websocket-server-security` | ✅ quiet | 0.5 | 6 | 6 | 0% |  |
| `no-confusable-identifiers` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `no-raw-html-sinks` | ✅ quiet | 0.4 | 5 | 5 | 0% |  |
| `drizzle-write-needs-where` | ✅ quiet | 0.3 | 4 | 4 | 0% |  |
| `react-no-leaked-render` | ✅ quiet | 0.3 | 7 | 7 | 57% |  |
| `try-holds-only-io` | ✅ quiet | 0.3 | 7 | 7 | 57% |  |
| `no-local-date-string` | ✅ quiet | 0.3 | 4 | 4 | 25% |  |
| `no-leaked-interval` | ✅ quiet | 0.3 | 3 | 3 | 0% |  |
| `drizzle-no-outer-db-in-tx` | ✅ quiet | 0.2 | 2 | 2 | 0% |  |
| `no-constant-lookup` | ✅ quiet | 0.1 | 3 | 3 | 66% |  |
| `drizzle-no-legacy-v0-api` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `effect-server-security` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-blocking-kdf` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `safe-file-mode` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `shutdown-handles-sigterm` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `no-identical-branches` | ✅ trusted | 0.1 | 22 | 22 | 95% |  |
| `no-tls-verify-off` | ✅ quiet | 0.0 | 6 | 6 | 100% |  |
| `no-write-only-collection` | ✅ quiet | 0.0 | 5 | 5 | 100% |  |
| `nextjs-security` | ✅ quiet | 0.0 | 3 | 3 | 100% |  |
| `slow-test-reason` | ✅ quiet | 0.0 | 1 | 1 | 100% |  |
| `astro-security` | ➖ no report |  | 0 | 0 |  |  |
| `create-route-property-order` | ➖ no report |  | 0 | 0 |  |  |
| `database-clock` | ➖ no report |  | 0 | 0 |  |  |
| `deep-module-boundaries` | ➖ no report |  | 0 | 0 |  |  |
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

## Go

14395 files.

| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `jsonv2omitempty` | 🔧 noisy | 13.3 | 533 | 50 | 64% |  |
| `pgxrowsaffected` | 🔧 noisy | 10.9 | 164 | 50 | 4% |  |
| `boundedio` | 🔧 noisy | 4.9 | 90 | 50 | 22% |  |
| `secretequal` | 🔧 noisy | 4.0 | 62 | 50 | 6% |  |
| `testclock` | 🔧 noisy | 2.1 | 33 | 33 | 9% |  |
| `httpclienttimeout` | 🔧 noisy | 1.9 | 30 | 30 | 10% |  |
| `invisiblechar` | ✅ quiet | 0.8 | 12 | 12 | 0% |  |
| `scannererr` | ✅ quiet | 0.7 | 18 | 18 | 44% |  |
| `httperrortext` | ✅ quiet | 0.7 | 10 | 10 | 0% |  |
| `mainrootctx` | ✅ quiet | 0.5 | 8 | 8 | 12% |  |
| `timeequal` | ✅ quiet | 0.3 | 4 | 4 | 0% |  |
| `shutdown` | ✅ quiet | 0.2 | 6 | 6 | 50% |  |
| `slogsafe` | ✅ quiet | 0.2 | 3 | 3 | 0% |  |
| `unfailabletest` | ✅ quiet | 0.1 | 7 | 7 | 71% |  |
| `jsonduration` | ✅ quiet | 0.1 | 1 | 1 | 0% |  |
| `sqlrowserr` | ✅ quiet | 0.0 | 17 | 17 | 100% |  |
| `connectvalidate` | ➖ no report |  | 0 | 0 |  |  |
| `connstream` | ➖ no report |  | 0 | 0 |  |  |
| `franzgo` | ➖ no report |  | 0 | 0 |  |  |
| `gooselock` | ➖ no report |  | 0 | 0 |  |  |
| `protojson` | ➖ no report |  | 0 | 0 |  |  |
| `telemetrykeys` | ➖ no report |  | 0 | 0 |  |  |
| `txscope` | ➖ no report |  | 0 | 0 |  |  |
| `validatetag` | ➖ no report |  | 0 | 0 |  |  |
| `websocketorigin` | ➖ no report |  | 0 | 0 |  |  |
| `wirealloc` | ➖ no report |  | 0 | 0 |  |  |
