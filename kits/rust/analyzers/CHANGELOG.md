# Changelog

All notable changes to the crate `coding-kit` are documented in this file.

## Unreleased

**Breaking: `write-needs-where` is now off by default.** A run without it no longer fails on an `UPDATE` or a `DELETE` that has no `WHERE`. To keep the check, add `--enable write-needs-where` to your command:

```sh
cargo coding-kit --enable write-needs-where .
```

None of its 17 labeled reports on public code was right: they write to a table that holds one row, or empty a whole table on purpose. A comment that allows one of its reports is right in both runs.

### Changed
- **`secret-compare`** and **`safe-logs`** read a name the same way: it ends in the secret, its form or where it is from: `token_bytes`, `secret_val`, `secret_previous`, `token_from_env`. A `token_in_use` and a `token_to_usd` hold none. They now also know `user_pin`, `hashed_pin`, `password_digest`, `hmac_key`, and codes such as `mfa_code` and `backup_code`.

### Fixed
- **`secret-compare`** reported the place of a secret, `args.token_file`. The path of a request is none: `path == format!("/{}", bot_token)` is still reported.

## 0.6.0

### Added
- **Four new Rust-native rules (34 total):** `blocking-in-async`, `unbounded-channel`, `query-in-loop`, and `detached-spawn`.
- **`--enable RULE`** turns on a rule that is off by default. `blocking-in-async`, `detached-spawn` and `unbounded-channel` are, because few of their reports on public code were right.
- **`cargo coding-kit compare <port.json>`:** cross-language rewrite verification harness compatible with Blood's `port.json`, with `--passing` / `--update-passing` ratchet, `--cheat` / `"cheat"` self-check, output normalizers (`iso-timestamp`, `uuid`, `temp-path`, `replace`, `prefix`/`suffix`), and process-group timeout cleanup.

### Changed
- Tightened false-positive handling in `write-needs-where`, `bounded-read`, `safe-logs`, `error-text`, and `test-clock`.
- **`safe-logs`** also reports what `#[tracing::instrument]` writes, a request or URL known by its type, `tracing::field::debug(...)`, and a slice such as `&key[..]` that is the whole secret. Headers that lost `Authorization` and `Cookie` on every way to the log line pass.
- **`bounded-read`** also reports `body.collect()`, `DefaultBodyLimit::disable()`, actix-web's `limit(usize::MAX)`, `flate2::write` decoders and `ZipArchive`. A limit counts for the function that has it, and no longer for the whole file.
- **`error-text`** also reports `self.to_string()` of an error that passes on the text of another crate's error, a status in a variable, and `eyre` and `miette` reports.
- **`write-needs-where`** also reports Diesel's `delete(users)` and `SET tags = ARRAY[$1]`. A table that one transaction empties and then fills again passes, unless the new rows are those of one parameter, such as `user.id`. `sqlx::query_as!(Row<i64>, "...")` is read by each SQL rule.
- **`token-check`** also reports an `alg` that goes through a variable, or that is compared with one of yours and used all the same, and claims from `Claims::new(...)`, and says what a `validate_aud = false` lets in.
- **`stop-signal`** also reads `ctrlc`, and leaves out command-line tools that print or ask. A worker that reads flags with `clap` is still reported. **`test-clock`** also reads `sleep_until`, and only a `start_paused = true` or a call of `pause()` stops its clock. Both follow `use tokio::time::*`.
- **`known-origin`**, **`shared-cache`**, **`cipher-nonce`**, **`plain-http`** and **`password-hash`** also read a `CorsLayer` that is built in two steps, a header in a branch, `Aead::encrypt(...)`, `hyper-util`, and a hash beside a comment about Pwned Passwords.
- **`shared-cache`** also reports a `public` answer that is made from `X-Forwarded-Host`, `X-Forwarded-Proto` or `X-Forwarded-Scheme`, unless `Vary` names the header, and **`own-address`** knows `X-Forwarded-Server`.
- Folder walks skip root `vendor/` and any Cargo-configured `[source.*] directory` while still scanning first-party nested `src/vendor/` modules.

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
