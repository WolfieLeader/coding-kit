# Rules

Each name opens its page: why the rule is there, a bad example, a good one, and exactly what it reports. The tests run each example.

## Every file

| Rule | [Severity](https://github.com/WolfieLeader/coding-kit/blob/main/kits/README.md#severity) | In one line |
| --- | --- | --- |
| [`invisible-characters`](invisible-characters.md) | 🟠 High | Refuses characters that you can't see in the source. |

## Requests and answers

| Rule | Severity | In one line |
| --- | --- | --- |
| [`bounded-read`](bounded-read.md) | 🟠 High | Read a request's body and unpacked data only up to a limit. |
| [`code-from-input`](code-from-input.md) | 🔴 Critical | Never run or load what a request sends. |
| [`error-text`](error-text.md) | 🟡 Medium | Log a server error, and don't send its text. |
| [`known-origin`](known-origin.md) | 🟠 High | Compare the whole origin, and answer only the sites that you know. |
| [`own-address`](own-address.md) | 🟠 High | Take the address of your site from the settings, not from the request. |
| [`redirect-target`](redirect-target.md) | 🟠 High | Redirect only to a path you wrote, or to an address you checked. |
| [`server-html`](server-html.md) | 🟠 High | Escape each value before it goes into a page. |
| [`session-cookie`](session-cookie.md) | 🟠 High | Set `HttpOnly`, `Secure` and `SameSite` on a cookie that signs someone in. |
| [`shared-cache`](shared-cache.md) | 🟠 High | Don't let a shared cache keep an answer that was made for one visitor. |
| [`websocket-origin`](websocket-origin.md) | 🟠 High | Check where a page came from before you accept its WebSocket. |

## Secrets

| Rule | Severity | In one line |
| --- | --- | --- |
| [`guessable-token`](guessable-token.md) | 🟠 High | Make a token with a secure generator, and not with a fast one. |
| [`check-answer`](check-answer.md) | 🔴 Critical | Read the answer of every security check before going on. |
| [`cipher-nonce`](cipher-nonce.md) | 🔴 Critical | Use a fresh random nonce for every AEAD encryption. |
| [`password-hash`](password-hash.md) | 🔴 Critical | Hash passwords with Argon2, scrypt, bcrypt or PBKDF2, not SHA-256. |
| [`safe-logs`](safe-logs.md) | 🟠 High | Keep secrets, raw headers, raw URLs and request bodies out of logs. |
| [`secret-answer`](secret-answer.md) | 🔴 Critical | Never send a password, its hash or a bare secret in an HTTP response. |
| [`secret-compare`](secret-compare.md) | 🟠 High | Compare secrets in constant time with `subtle::ConstantTimeEq`. |
| [`token-check`](token-check.md) | 🔴 Critical | Verify every JWT signature and expiration, and set `exp` when signing. |
| [`fail-open`](fail-open.md) | 🔴 Critical | Refuse access when an auth, signature or rate-limit check fails. |

## Services

Three of them are off until you name them, as in `cargo coding-kit --enable detached-spawn .`: `blocking-in-async`, `detached-spawn` and `unbounded-channel`. The page of each says why.

| Rule | Severity | In one line |
| --- | --- | --- |
| [`blocking-in-async`](blocking-in-async.md) | 🟠 High | Don't call blocking I/O, sleep, or sync subprocesses directly inside async code. |
| [`detached-spawn`](detached-spawn.md) | 🟡 Medium | Track spawned Tokio tasks in a JoinSet or TaskTracker instead of dropping the JoinHandle. |
| [`plain-http`](plain-http.md) | 🟠 High | Call other machines over `https://` and `wss://`. |
| [`stop-signal`](stop-signal.md) | 🟡 Medium | Handle `SIGTERM` wherever you handle `SIGINT`. |
| [`telemetry-keys`](telemetry-keys.md) | 🟡 Medium | Keep personal data out of traces, and IDs out of metric labels and names. |
| [`unbounded-channel`](unbounded-channel.md) | 🟡 Medium | Use a bounded channel with an explicit capacity instead of an unbounded queue. |

## Tests

| Rule | Severity | In one line |
| --- | --- | --- |
| [`failable-tests`](failable-tests.md) | 🟡 Medium | Write a test that can fail. |
| [`test-clock`](test-clock.md) | ⚪ Low | Don't let a test wait for real time. |

## Queries and transactions

`write-needs-where` is off until you name it, as in `cargo coding-kit --enable write-needs-where .`. Its page says why.

| Rule | Severity | In one line |
| --- | --- | --- |
| [`select-columns`](select-columns.md) | 🟡 Medium | Ask the database for the columns you use. |
| [`write-needs-where`](write-needs-where.md) | 🔴 Critical | Give every `UPDATE` and `DELETE` a `WHERE` that is always there. |
| [`transaction-handle`](transaction-handle.md) | 🟠 High | Inside a transaction, use its handle and not the pool. |
| [`stale-write`](stale-write.md) | 🟠 High | Let the database count. Don't write a number that you read before. |
| [`pooled-session`](pooled-session.md) | 🟠 High | Leave no setting, lock or `LISTEN` behind on a connection of the pool. |
| [`query-in-loop`](query-in-loop.md) | 🟠 High | Batch queries instead of running a database query on every iteration of a loop. |
