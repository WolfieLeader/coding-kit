# Rules

Every rule implemented by `coding-kit-swift` (`SwiftSyntax 604.0.0`, zero SourceKit dependency). Each name opens its page with rationale and bad/good examples.

## Every file

| Rule | Severity | Profiles | In one line |
| --- | --- | --- | --- |
| [`invisible-characters`](invisible-characters.md) | 🟠 High | `all` | Refuses characters that you can't see in the source. |

## Core

| Rule | Severity | Profiles | In one line |
| --- | --- | --- | --- |
| [`bounded-read`](bounded-read.md) | 🟠 High | `all` | Read request bodies and unpacked data only up to an explicit limit. |
| [`check-answer`](check-answer.md) | 🔴 Critical | `all` | Inspect the return value of every security check and C OSStatus API. |
| [`cipher-nonce`](cipher-nonce.md) | 🔴 Critical | `all` | Use a fresh random nonce for every AES-GCM or ChaChaPoly encryption. |
| [`fail-open`](fail-open.md) | 🔴 Critical | `all` | Refuse access when an auth, signature, or rate-limit check fails. |
| [`failable-tests`](failable-tests.md) | 🟡 Medium | `all` | Write tests that can actually fail. |
| [`guessable-token`](guessable-token.md) | 🟠 High | `all` | Generate tokens, secrets, and nonces with a cryptographic random source. |
| [`password-hash`](password-hash.md) | 🔴 Critical | `all` | Hash passwords with Argon2, scrypt, bcrypt, or PBKDF2, not SHA-256. |
| [`plain-http`](plain-http.md) | 🟠 High | `all` | Call remote machines over https:// and wss://. |
| [`safe-logs`](safe-logs.md) | 🟠 High | `all` | Keep secrets, personal data, request headers, and unredacted os.Logger secrets out of logs. |
| [`secret-compare`](secret-compare.md) | 🟠 High | `all` | Compare secrets in constant time instead of using == or !=. |
| [`telemetry-keys`](telemetry-keys.md) | 🟡 Medium | `all` | Keep personal data out of traces and high-cardinality IDs out of metrics. |
| [`test-clock`](test-clock.md) | ⚪ Low | `all` | Do not let tests sleep on the real wall clock. |
| [`token-check`](token-check.md) | 🔴 Critical | `all` | Verify every JWT signature and include an expiration claim. |
| [`weak-crypto`](weak-crypto.md) | 🔴 Critical | `all` | Do not use broken MD5 or SHA-1 hashes. |

## Requests and answers

| Rule | Severity | Profiles | In one line |
| --- | --- | --- | --- |
| [`code-from-input`](code-from-input.md) | 🔴 Critical | `service` | Never load plugins, libraries, classes, or scripts named by request input. |
| [`error-text`](error-text.md) | 🟡 Medium | `service` | Log internal server errors and return a fixed message to callers. |
| [`known-origin`](known-origin.md) | 🟠 High | `service` | Compare the full origin against an explicit allowlist. |
| [`own-address`](own-address.md) | 🟠 High | `service` | Take the service's own base URL from configuration, not request headers. |
| [`redirect-target`](redirect-target.md) | 🟠 High | `service` | Redirect only to validated relative paths or allowlisted hosts. |
| [`secret-answer`](secret-answer.md) | 🔴 Critical | `service` | Never return passwords, password hashes, or bare secrets in HTTP responses. |
| [`server-html`](server-html.md) | 🟠 High | `service` | Escape dynamic values before inserting them into HTML responses. |
| [`session-cookie`](session-cookie.md) | 🟠 High | `service` | Set HttpOnly, Secure, and SameSite on every session or auth cookie. |
| [`shared-cache`](shared-cache.md) | 🟠 High | `service` | Never cache authenticated responses in a shared CDN or proxy. |
| [`websocket-origin`](websocket-origin.md) | 🟠 High | `service` | Check the Origin header before accepting a WebSocket upgrade. |

## Services

| Rule | Severity | Profiles | In one line |
| --- | --- | --- | --- |
| [`stop-signal`](stop-signal.md) | 🟡 Medium | `service` | Handle SIGTERM wherever you handle SIGINT. |

## Queries and transactions

| Rule | Severity | Profiles | In one line |
| --- | --- | --- | --- |
| [`pooled-session`](pooled-session.md) | 🟠 High | `service` | Leave no session setting, advisory lock, or LISTEN behind on a pooled connection. |
| [`select-columns`](select-columns.md) | 🟡 Medium | `service, mobile` | Ask the database only for the columns you use. |
| [`stale-write`](stale-write.md) | 🟠 High | `service, mobile` | Let the database update balances and counters atomically. |
| [`transaction-handle`](transaction-handle.md) | 🟠 High | `service, mobile` | Inside a transaction block, run queries on the transaction handle, not the outer pool. |
| [`write-needs-where`](write-needs-where.md) | 🔴 Critical | `service, mobile` | Give every SQL UPDATE and DELETE an explicit WHERE clause. |

## Mobile and native modules

| Rule | Severity | Profiles | In one line |
| --- | --- | --- | --- |
| [`mobile-insecure-storage`](mobile-insecure-storage.md) | 🔴 Critical | `mobile, native-module` | Store secrets and tokens in Keychain, never in UserDefaults or @AppStorage. |
| [`mobile-keychain-accessibility`](mobile-keychain-accessibility.md) | 🟠 High | `mobile, native-module` | Never use deprecated kSecAttrAccessibleAlways* Keychain accessibility. |
| [`native-bridge-sync-blocking`](native-bridge-sync-blocking.md) | 🔴 Critical | `native-module` | Never perform blocking I/O, semaphore waits, or DispatchQueue.main.sync in synchronous native bridge methods. |
| [`native-bridge-ui-thread`](native-bridge-ui-thread.md) | 🟠 High | `native-module` | Guard UIKit/AppKit access inside native bridge methods with @MainActor or main-queue dispatch. |
