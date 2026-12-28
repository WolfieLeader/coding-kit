# Changelog

All notable changes to the crate `cargo-coding-kit` are documented in this file.

## 0.5.0

**The first release.** It runs on stable Rust 1.101. The version is the one of the rest of `coding-kit`.

### Added
- **The command `cargo coding-kit`:** it reads the Rust files that git doesn't ignore, prints `file:line:column: rule: message`, and exits with 0, 1 or 2.
- **Exceptions with a reason:** `// coding-kit: allow[rule] -- reason` in the code, or `--allow rule` and `--allow rule:path`. An exception that has nothing to excuse is a finding.

### The 30 rules

**Every file**

- **`invisible-characters`:** Refuses characters that you can't see in the source.

**Requests and answers**

- **`bounded-read`:** Read a request's body and unpacked data only up to a limit.
- **`code-from-input`:** Never run or load what a request sends.
- **`error-text`:** Log a server error, and don't send its text.
- **`known-origin`:** Compare the whole origin, and answer only the sites that you know.
- **`own-address`:** Take the address of your site from the settings, not from the request.
- **`redirect-target`:** Redirect only to a path you wrote, or to an address you checked.
- **`server-html`:** Escape each value before it goes into a page.
- **`session-cookie`:** Set `HttpOnly`, `Secure` and `SameSite` on a cookie that signs someone in.
- **`shared-cache`:** Don't let a shared cache keep an answer that was made for one visitor.
- **`websocket-origin`:** Check where a page came from before you accept its WebSocket.

**Secrets**

- **`guessable-token`:** Make a token with a secure generator, and not with a fast one.
- **`check-answer`:** Read the answer of every security check before going on.
- **`cipher-nonce`:** Use a fresh random nonce for every AEAD encryption.
- **`password-hash`:** Hash passwords with Argon2, scrypt, bcrypt or PBKDF2, not SHA-256.
- **`safe-logs`:** Keep secrets, raw headers, raw URLs and request bodies out of logs.
- **`secret-answer`:** Never send a password, its hash or a bare secret in an HTTP response.
- **`secret-compare`:** Compare secrets in constant time with `subtle::ConstantTimeEq`.
- **`token-check`:** Verify every JWT signature and expiration, and set `exp` when signing.
- **`fail-open`:** Refuse access when an auth, signature or rate-limit check fails.

**Services**

- **`plain-http`:** Call other machines over `https://` and `wss://`.
- **`stop-signal`:** Handle `SIGTERM` wherever you handle `SIGINT`.
- **`telemetry-keys`:** Keep personal data out of traces, and IDs out of metric labels and names.

**Tests**

- **`failable-tests`:** Write a test that can fail.
- **`test-clock`:** Don't let a test wait for real time.

**Queries and transactions**

- **`select-columns`:** Ask the database for the columns you use.
- **`write-needs-where`:** Give every `UPDATE` and `DELETE` a `WHERE` that is always there.
- **`transaction-handle`:** Inside a transaction, use its handle and not the pool.
- **`stale-write`:** Let the database count. Don't write a number that you read before.
- **`pooled-session`:** Leave no setting, lock or `LISTEN` behind on a connection of the pool.
