# Changelog

All notable changes to the Python package `coding-kit` are documented in this file.

## Unreleased

### Added
- **`dead-session`:** After a failed statement, roll back before you use the session again. It reports an `except IntegrityError:` that goes on with the session or the transaction that the error ended, in SQLAlchemy, SQLModel, asyncpg, psycopg, and in Django inside `atomic()`.

### Changed
- **`plain-http`** follows an address through a constant of the class, `self.ROOT`, and into a function or a method of the file that hands it to a client, `self._load(url)`.
- **`safe-logs`** reads the fields that a format text takes from the call, `"{0.access_token}"`.
- **`secret-compare`** passes one value of a checked JWT also through a name.
- **`error-text`** passes the message of `json.JSONDecodeError`, which only gives a line and a column. It reports the `doc` of one, which is the whole text, and its `__cause__` and `__context__`.
- **`bounded-read`** passes data that goes straight into `pickle.loads`.
- **`select-columns`** passes `SELECT {table}.* FROM ({found}) {table}`.
- **`test-clock`** passes a wait right between `before = stream.reads` and `assert stream.reads == before`.
- **`pooled-session`** also reads `ISOLATION_LEVEL_AUTOCOMMIT` of psycopg2.

## 0.6.0

### Changed
- Tightened `secret-compare` precision to skip caller-supplied request-vs-request comparisons and tokens unconditionally verified in-scope by real cryptographic signers (`jwt.decode`, `itsdangerous`, `django.core.signing`, `cryptography.fernet`), while continuing to report swallowed/conditional checks and production modules.
- **`cipher-nonce`** reads a cipher from its type, `box: AESGCM`, and passes a `CTR(...)` that is no cipher mode.
- **`password-hash`** reads `hashlib.sha256(string=...)`, and passes a digest that goes into `PasswordHasher().hash(...)`, `pwdlib` or `passlib`.
- **`safe-logs`** reads `bind_contextvars` of structlog and t-strings.
- **`secret-answer`** reads the object that a route returns, `UserOut(password_hash=...)`, unless its `response_model` or return type leaves the field out.
- **`token-check`** follows the algorithm of a token through any number of variables, and reads options and algorithms that stand in the module. An algorithm that the code first compares with the ones it takes passes, and one that it only compares with `"none"` doesn't.
- **`fail-open`** reads `except*`, `await logger.aerror(...)`, and a middleware that hands the request to `self.app(scope, receive, send)`.
- **`secret-compare`** passes the content of a token whose signature was checked, a cookie such as `theme`, and the `client_secret` of a payment that both sides hold.
- **`redirect-target`** refuses patterns that let `evil.com` in, and no longer stalls on a slow pattern of the code, `(?:[a-z:/.]?){26}!`. A slug such as `/(?:[a-z]+(?:-[a-z]+)*/)*` passes.
- **`stop-signal`** reports a file that only logs or sends `SIGTERM`, also with more arguments after it.
- **`shared-cache`** reports a `public` answer that is made from `X-Forwarded-Host`, `X-Forwarded-Proto` or `X-Forwarded-Scheme`, unless `Vary` names the header. **`own-address`** knows `X-Forwarded-Server`.
- **`pooled-session`** reports a `SET` in autocommit, and **`write-needs-where`** a write on `session.connection()`.

## 0.5.0

**The first release.** It needs Python 3.15 and no other package. The version is the one of the rest of `coding-kit`.

### Added
- **The command `coding-kit`:** it reads the Python files that git doesn't ignore, prints `file:line:column: rule: message`, and exits with 0, 1 or 2.
- **Exceptions with a reason:** `# coding-kit: allow[rule] -- reason` in the code, or `--allow rule` and `--allow rule:path`. An exception that has nothing to excuse is a finding.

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
- **`session-cookie`:** Set `httponly`, `secure` and `samesite` on a cookie that signs someone in.
- **`shared-cache`:** Don't let a shared cache keep an answer that was made for one visitor.
- **`websocket-origin`:** Check where a page came from before you accept its WebSocket.

**Secrets**

- **`guessable-token`:** Make a token with `secrets`, and not with `random`.
- **`check-answer`:** Read the answer of every security check before going on.
- **`cipher-nonce`:** Use a fresh random nonce for every AEAD encryption.
- **`password-hash`:** Hash passwords with Argon2, scrypt, bcrypt or PBKDF2, not SHA-256.
- **`safe-logs`:** Keep secrets, raw headers, raw URLs and request bodies out of logs.
- **`secret-answer`:** Never send a password, its hash or a bare secret in an HTTP response.
- **`secret-compare`:** Compare secrets in constant time with `hmac.compare_digest`.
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
