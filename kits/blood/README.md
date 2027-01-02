# Blood kit

**Experimental, and thin on purpose.** [Blood](https://blood-lang.org/) already has most of what a kit adds: a compiler that refuses hidden file, network and clock access, a linter, a test runner, a package manager, and a skill that ships with each release. This kit adds what Blood `0.0.30` misses, and it is a Blood package itself.

**The one rule:** pin the compiler, and don't ship it to production yet. Blood calls itself "early pre-alpha", deletes old syntax without a deprecation, and says its own [TLS and cryptography are unaudited](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/.github/SECURITY.md#L36-L48). It tells you to put Caddy, nginx or Cloudflare in front of a server.

| What | What it does |
| --- | --- |
| [The package `coding_kit`](src/kit.blood) | 36 checks for mistakes that `blood check` and `blood lint` both accept: 11 in SQL, 19 more for attacks. Also holds a rewrite to the program it replaces |
| [`blood-lint.json`](blood-lint.json) | Turns off the 44 lint rules that are about taste, retired, or about Blood's own source |
| [`scripts/install-blood.sh`](scripts/install-blood.sh) | Installs the pinned release after checking its SHA-256: Linux x86-64 and arm64, macOS arm64 |
| [`decisions.yaml`](decisions.yaml) | All 85 lint rules on or off, and the 36 checks, each with a reason |

## Quick start

1. Copy `install-blood.sh` into `scripts/`, and `blood-lint.json` next to your `package.blood`. Install Blood, and write its version into your project. `blood new app` starts one:

   ```sh
   sh scripts/install-blood.sh
   export PATH="$HOME/.local/bin:$PATH"
   blood toolchain use 0.0.30
   ```

   Blood `0.0.30` stops with exit code 2 in a project that pins an older version. The last line moves the pin, and `blood pkg update` moves the packages.

2. The kit reads your queries with Blood's own SQLite. Allow that in `package.blood`, unless a `Grant` there already ends in `"bsqlite"`:

   ```text
   grants: [Grant { source: .Blood, via: ["coding_kit", "bsqlite"], caps: [.Clock, .Fs, .Random, .Stdio] }]
   ```

   Blood takes one `Grant` for each package. If you add `sql.sqlite` later, change this one to `via: ["sql.sqlite", "bsqlite"]`, which then covers the kit too.

3. Add the kit. `--test` keeps it out of the program you ship, and `package.lock` holds the exact commit:

   ```sh
   blood pkg add https://github.com/WolfieLeader/coding-kit.git --tag kits/blood/v0.6.1 \
     --path kits/blood --name coding_kit --test --caps Clock,Env,Fs,Process,Random,Stdio
   ```

   A tag `kits/blood/vX.Y.Z` is a release of this kit, with its notes in [CHANGELOG.md](CHANGELOG.md). Each release is for one version of Blood, which its notes name: `v0.6.0` is for `0.0.28`. Blood `0.0.27` and later refuse `v0.5.0`.

4. Add one test, with your own namespace in the first line:

   ```text
   namespace app

   test "the coding kit finds no mistakes" {
       provide { std.sys.SystemEnv, std.sys.SystemFs, std.sys.SystemProcess, std.sys.SystemStdio } {
           assert coding_kit.run(".", []) == 0
       }
   }
   ```

5. Run the same commands on your computer and in CI, one after the other, because two runs in one package stop each other:

   ```sh
   blood pkg fetch
   blood check
   blood lint app
   blood test
   ```

   The project must be a Git repository: the kit reads the files that Git doesn't ignore, new ones too. A mistake fails the test, and prints as `users.blood:12: sql-all-rows: ...`. `blood test` needs Clang 16 or later. On Linux arm64 it needs Clang 18, and on a Mac Apple Clang 17. Without your namespace, `blood lint` also reports the packages you fetched.

6. Give your agent Blood's own skill, which knows the exact version you run:

   ```sh
   mkdir -p .claude/skills
   cp -R "$HOME/.local/blood-0.0.30/share/skill" .claude/skills/blood
   ```

To turn a check off, pass `["--allow", "secret-type"]` in place of `[]`, with a comment that says why. In one file only, name it too: `["--allow", "sql-required-column:src/db.blood"]`. That is the way for a migration that has already run, which Blood refuses once it changes.

**As a command**, for a look at any repository: run `blood build coding_kit.main -o coding-kit` in this folder. The program has no other files. `coding-kit` checks the folder it runs in, and `coding-kit --allow secret-type` leaves a check out.

## The checks

[RULES.md](RULES.md) shows bad and good code for each.

| Check | [Severity](../README.md#severity) | Fails on | Write instead |
| --- | --- | --- | --- |
| [`sql-all-rows`](RULES.md#sql-all-rows) | 🔴 Critical | A `DELETE` or an `UPDATE` with no `WHERE`, or whose `WHERE` drops out when no filter is given | A `WHERE`. Write `WHERE true` when you mean every row |
| [`sql-select-star`](RULES.md#sql-select-star) | 🟡 Medium | `SELECT *`, `SELECT u.*` or `RETURNING *`. `COUNT(*)` and `EXISTS (SELECT * ...)` are fine | The column names you need |
| [`sql-text`](RULES.md#sql-text) | 🔴 Critical | A value inside the text of a query | `sql"... WHERE name = $name"`, which binds it |
| [`sql-invalid`](RULES.md#sql-invalid) | 🟡 Medium | A query that Blood's own SQLite refuses with the tables that your code creates: a misspelled column, a missing table, a broken statement | The column that is there |
| [`sql-null`](RULES.md#sql-null) | 🟡 Medium | `= NULL`, or `=` with an `Option` | `IS NULL`, `IS $value`, or `sql.opt` |
| [`sql-not-in`](RULES.md#sql-not-in) | 🟡 Medium | `NOT IN (SELECT ...)` over a column that can be `NULL`: one `NULL` and it matches nothing | `NOT EXISTS` |
| [`sql-and-or`](RULES.md#sql-and-or) | 🟠 High | `AND` and `OR` side by side | Brackets |
| [`sql-no-order`](RULES.md#sql-no-order) | 🟡 Medium | `LIMIT` with no `ORDER BY`. `LIMIT 1` and `LIMIT 2` are fine | `ORDER BY` a unique column |
| [`sql-required-column`](RULES.md#sql-required-column) | 🟡 Medium | `ADD COLUMN ... NOT NULL` with no `DEFAULT`: it fails on a table that has rows | A `DEFAULT` |
| [`sql-tx`](RULES.md#sql-tx) | 🟠 High | A query in the block of `sql.tx` that isn't given to the transaction, also in a function that the block calls | `tx.exec(sql"...")`, or `provide { sql.InTx(tx.id()) }` around the call |
| [`shell-text`](RULES.md#shell-text) | 🔴 Critical | A value inside a script that `sh -c`, `shell_command` or `raw_shell_command_for` runs | `std.sys.command` with `args`, or `$$1` in the script |
| [`file-path`](RULES.md#file-path) | 🟠 High | What an `http.Request` holds in the path that `std.sys.Fs` opens | A check that the name has no `/` and no `..`, `std.path.file_name`, or a `match` over your own names |
| [`program-option`](RULES.md#program-option) | 🔴 Critical | What an `http.Request` holds as an argument of a program, with no `--` before it: a value that starts with `-` is an option | `"--"` before it |
| [`request-url`](RULES.md#request-url) | 🟠 High | A caller who picks the site that `http.Client` calls, or that a `Location` header sends a visitor to | The site in the code, or `std.url.resolve` and a comparison of its `.origin()` |
| [`host-link`](RULES.md#host-link) | 🟠 High | `"https://$host/..."`, where `host` is the `Host` header | The site from your settings |
| [`origin-check`](RULES.md#origin-check) | 🟠 High | `origin.ends_with("example.com")`, and an `access-control-allow-origin` that repeats the request's own | `==`, the dot before the name, or `req.apply_cors` |
| [`websocket-origin`](RULES.md#websocket-origin) | 🟠 High | A WebSocket upgrade (`http.Outcome.Upgrade` or `http.websocket_accept_key`) that accepts any `Origin` | Compare `req.header("origin")` against your own allowed origins before upgrading |
| [`shared-cache`](RULES.md#shared-cache) | 🟠 High | `cache-control: public` on an answer that a cookie or a token was read for | `private, no-store` |
| [`raw-html`](RULES.md#raw-html) | 🟠 High | A value in `raw_trusted`, or in a text that is sent as `text/html` | `html.Buffer`, whose `.text` and `.element` escape |
| [`cookie-flags`](RULES.md#cookie-flags) | 🟠 High | `http_only: false` or `secure: false` | Nothing: both are `true` |
| [`plain-http`](RULES.md#plain-http) | 🟠 High | `allow_http: true` or `allow_insecure: true` | `https://`. For a service in your own network, compare the host first |
| [`body-struct`](RULES.md#body-struct) | 🟠 High | `req.json<T>()`, where `T` has `is_admin`, `is_staff`, `is_verified` and the like | A struct with the fields that a caller may set |
| [`error-text`](RULES.md#error-text) | 🟡 Medium | The text of a failure in an answer. One with a status of 400 to 499 is fine | A line in the log, and `http.Response.status(500)` |
| [`stale-write`](RULES.md#stale-write) | 🟠 High | `SET cents = $left`, where the code worked `left` out of the `cents` it read before | `SET cents = cents - $amount` |
| [`weak-crypto`](RULES.md#weak-crypto) | 🟠 High | A fast hash of a password, MD5 or SHA-1 of a login code or as a proof, a nonce written in the code, a token from `std.rand.seeded` | `argon2id`, `sha256`, `std.sys.Random.bytes` |
| [`secret-in-code`](RULES.md#secret-in-code) | 🔴 Critical | A secret written in the code, or as the default of a setting | `std.sys.Env.var`, and a stop when it is missing |
| [`token-expiry`](RULES.md#token-expiry) | 🟠 High | `require_exp = false`, and `jwt.sign` with claims that have no `exp` | An `exp` |
| [`fail-open`](RULES.md#fail-open) | 🟠 High | A function such as `is_admin` or `can_edit` that says yes because a call in it failed: `?? true`, or `?? 0` before `bans == 0` | `?? return false` |
| [`dropped-check`](RULES.md#dropped-check) | 🟠 High | `is_admin(id)` on a line of its own, and a response that no `return` sends | `if !is_admin(id) { return ... }` |
| [`pattern-binding`](RULES.md#pattern-binding) | 🟠 High | Uppercase `{ CONST }` shorthand in a `match`, `is`, `catch`, `let ... else`, or `let assert` pattern, which silently binds a new local since Blood `0.0.26` (`#7118`) | `{ CONST: CONST }` to match the constant, or `{ CONST: value }` to bind |
| [`secret-type`](RULES.md#secret-type) | 🟠 High | A `password`, `api_key`, `access_token` and the like of type `str`, and `expose()` or `into_inner()` in a log line, as a whole answer, or beside `==` | `std.Redacted<str>`, and `eq_str` to compare it |
| [`deadline-off`](RULES.md#deadline-off) | 🟠 High | `http.ClientTimeout` with `total_ms: 0` and no `idle_ms` beside it | A limit, `ClientTimeout.streaming()`, or an `idle_ms` for a stream |
| [`stop-signal`](RULES.md#stop-signal) | 🟡 Medium | `Signals.open` that has `.Int` and no `.Term` | `[.Int, .Term]` |
| [`metric-label`](RULES.md#metric-label) | 🟡 Medium | A metric label such as `user_id` or `request_id` | A log field or a trace |
| [`toolchain-pin`](RULES.md#toolchain-pin) | ⚪ Low | A project with no `toolchain` | `blood toolchain use 0.0.30` |
| [`store-in-git`](RULES.md#store-in-git) | 🟡 Medium | Tracked files under `.blood/`, where Blood before `0.0.23` kept its store | `.blood/` in `.gitignore` |

**The checks of attacks run your code, and don't guess from its words.** The kit gives each part of a request the texts that an attacker would send, and follows them through your conditions, loops and functions to the file, the address or the page. Only a text that gets through is a finding, and the report shows it. This one is a redirect that refuses `//` and `/\`, and forgot that a browser skips a tab:

```text
login.blood:12: request-url: the caller picks the site ... (it lets `/\t/evil.example/` through)
```

Nothing happens for real: the kit reads the function step by step, and opens no file and no address.

**The tests keep the list honest.** They run `blood check` and `blood lint` on more than 600 planted mistakes, [one after the other](testdata/fixtures/flagged) and [in many forms](testdata/fixtures/forms), and expect silence. When a new release starts to report one, the test fails, and that check goes away. [Correct code that looks like them](testdata/fixtures/clean) has to stay silent.

**Blood catches these itself:**

| Mistake | Caught by |
| --- | --- |
| A function that reads a file, the network or the clock without saying so | `blood check`: it isn't in `needs` |
| An error that nobody handles | `blood check`: it isn't in `fails` |
| `==` on a secret, or a secret in a log field | `blood check`, once the secret is a `std.Redacted<str>` |
| A test with no assert, an assert that may not run, a sleep in a test | `blood lint` |
| An error caught and dropped, an unused result | `blood lint` |
| A test filter that matches nothing | `blood test`: it exits 2 |

`blood lint` exits 1 on a warning only. It prints advice and exits 0, so read its output. The rules that Blood keeps for its own source ask for `"lexicon"`, `"blood_repo"` or `"cache_keys"` in `blood-lint.json`. `lexicon` works in any project: it reports names such as `NetCfg`, `RunCtx` and `make_port`, and since `0.0.29` also a function with 12 parameters or one that only calls another. To use it, set `"lexicon": true` and take the rules that you want out of `allow`, such as `banned_knob_name`, `too_many_params` and the `lex_` rules. For an invisible character in the source, use the Repo kit's [`check-unicode.ts`](../repo/verify/check-unicode.ts).

## Rewriting a program

`coding-kit compare port.json` runs the old program and the new one on the same cases, in any two languages, and compares what they print, their exit codes and the files they change:

```json
{
  "old": ["node", "$ROOT/old/cli.js"],
  "new": ["$ROOT/out/cli"],
  "cheat": ["$ROOT/out/cli-broken"],
  "passing": "passing.txt",
  "normalize": [
    { "part": "stdout", "pattern": "pid=[0-9]+", "replace": "pid=<PID>" }
  ],
  "cases": [
    { "name": "sorts by size", "args": ["--sort=size", "."], "files": "cases/photos" },
    { "name": "refuses a bad flag", "args": ["--nope"], "differs": { "stderr": "Names the flag" } },
    { "name": "reads a zip", "args": ["a.zip"], "files": "cases/zip", "refused": "zip is not supported yet" },
    { "name": "stateful cli", "steps": [{ "args": ["init"] }, { "args": ["list"] }] },
    { "name": "json-rpc", "args": ["mcp"], "turns": ["{\"id\":1,\"method\":\"ping\"}"] }
  ]
}
```

- **Different on purpose:** `differs` gives the reason for each part. When the part agrees again, the case fails until the reason goes.
- **Not done yet:** `refused` passes only when the new program says so and changes nothing. A wrong answer or a crash never passes.
- **Nothing compared:** an old program that answers differently each time, or the same to every case, is a finding.
- **Passing-list ratchet:** `passing` names a file of case names that already pass, failing the run if any listed case regresses or reverts to `refused`. Run `coding-kit compare port.json --record-passing` to create or grow it after a clean pass.
- **Planted-cheat self-check:** `cheat` (or `--self-check`, which falls back to a no-op cheat) runs a broken implementation against the suite and fails if the suite does not catch it.
- **Volatile output filters:** top-level or per-case `normalize` rules redact timestamps, PIDs or temp paths via `line_prefix` or bounded linear-time Thompson NFA `pattern` before comparing, refusing overly broad patterns and failing any filter that masks all of a part's output.
- **Stateful sessions:** `steps` runs a sequence of commands inside one shared workspace, and `turns` drives a persistent stdio server (such as MCP or JSON-RPC) turn by turn.

Run it on every pull request until the old program is gone. In a Blood project a test does it: `assert coding_kit.run(".", ["compare", "port.json"]) == 0`. [`compare.blood`](src/compare.blood) has the details, and [blood-ports.md](../../atlases/craft-orgs/blood-ports.md) has the rewrites it learned from.

## Traps in 0.0.30

Each compiles, in safe code. Drop a line when its issue closes.

| Don't | Because | Issue |
| --- | --- | --- |
| Let the last use of a `Vec` be the C call that keeps its pointer | It is freed after its last use, not at the end of the scope | [#717](https://github.com/anomalyco/blood/issues/717) |
| Pass `v` and `mut v` in one call, as in `f(v, g(mut v))` | `f` sees the changed `v`, with no error | [#917](https://github.com/anomalyco/blood/issues/917) |
| Use `Map` for keys that a user chooses | Its hash is predictable, so a few chosen keys make it slow. `std.SecureMap` is for that | [#1482](https://github.com/anomalyco/blood/issues/1482) |
| Let real secrets pass through `tls.Unaudited` or `crypto.Unaudited` | Blood calls both not for production. Behind a proxy that does TLS, `tls.Disabled` refuses every TLS connection. `tls.awslc` and `crypto.awslc` are AWS-LC, through a binding that nobody has audited either | [unaudited.blood](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/pkg/crypto/unaudited.blood#L50-L55) |
| Read `requires` and `ensures` as proofs | They are checks at run time | [SECURITY.md](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/.github/SECURITY.md#L31) |

## Known limits

- They follow a value into your own functions, lists and structs, and not into a service or a closure that is kept for later.
- They try 160 ways through a function, first those with an answer that is new, and go 10 functions deep. In a longer one, an attack that needs a rare mix of answers can stay unseen.
- A function that isn't in your program counts as what its name says: `is_safe_name(x)` refuses, and `escape(x)` escapes.
- `sql-text` reads what your own function builds for `bsqlite`, as in `db.exec(text_for(name))`, and reports a value between quotes only: there, a piece without quotes is often right.
- `raw-html` also reports your own function that only passes its text on to `raw_trusted`, whoever calls it.
- `raw-html` reads the first argument of `raw_trusted`. `html.Attr.raw_trusted(name, value)` and `html.Attrs.raw_trusted(name, value)` take the value second, so a value from the caller in an `onclick` passes.
- They know what comes from an `http.Request`. A typed route hands its values over as plain parameters, which look like any other.
- `sql-tx` reads one block at a time. It knows the block of `sql.tx` and any block that gets a `sql.Tx`, and not one of your own that gets only the number of the transaction.
- `sql-tx` is silent in a function that your code calls only in `provide { sql.InTx(...) }`. With another function of the same name in the program it can't tell, and reports.
- They know the calls of Blood's `sql`, `bsqlite` and `std.sys`. Another driver called directly, such as `pg.Conn.query`, isn't checked.
- `sql-invalid` runs where the package depends on `bsqlite` or `sql.sqlite`, and not on PostgreSQL. A query for PostgreSQL gets the other SQL checks only. Where a function adds columns to any table, as `ensure(table, column)` does, it says nothing about a column that isn't there.
- The SQL checks read a migration where it is written, or in a constant, and not one that a loop puts together from a list.
- `shell-text` reads the script after the `-c` of a shell, also behind `docker exec` or `env`. It doesn't read what `ssh`, `python3 -c` or `cmd /c` gets.
- `origin-check` goes by names such as `host` and `domain`. It also reports `host.ends_with("github.com")` where that only picks an icon: allow the check in that file.
- `shared-cache` knows a cookie, a `Bearer` token and `public`. It doesn't know a header of your own, such as `x-api-key`, or `max-age` alone.
- `request-url` knows Blood's `http.Client`, `http.ClientRequest`, `http.WsConn` and the `Location` header. An address from your own database counts as yours, also when a user wrote it.
- `stale-write` reads the database from your `package.blood`. With SQLite and PostgreSQL in one package, it takes it for PostgreSQL.
- `weak-crypto` also reports a hash that a protocol or a file format asks for: SHA-256 in SPAKE2, SHA-1 in PBKDF2 for a browser, MD5 in an encrypted PDF.
- `fail-open` and `dropped-check` go by the name of the function: `is_admin`, `can_edit`, `verify_token`. `body-struct` goes by the name of the field.
- `fail-open` knows `can_` with what someone does, right after it (`can_edit`, `can_refund`) or after who does it (`can_user_edit`), and says nothing of `can_retry`, `can_register` or `can_parse_list`. No entry in a list or a map is an answer for it, so `blocked.get(ip) ?? false` passes.
- `fail-open` reports a failure that is the last thing the function asks. What it asks afterwards can be the reason for the yes, so a lost ban check before a second question passes: `let banned = is_banned(id) ?? false`, then `!banned && is_member(id)`. `?? return false` is safe in both.
- `dropped-check` takes `let _ = verify_token(token)` for something that you meant.
- `secret-in-code` goes by the name beside the text: `api_key == "8f3k..."` is a finding, and `key == "8f3k..."` isn't. A key with a known start under any other name, such as `AKIA`, is for the [secret scan of the Repo kit](../repo/README.md).
- `secret-in-code` lets a constant with a plain word or a sentence pass, such as `ADMIN_PASSWORD = "password"`: most of those are the name of a field or a text for a page.
- `deadline-off` and `stop-signal` read the struct or the list where it is written, and not one that another function puts together.
- No check asks whether a route has a sign-in, whether a row belongs to the caller, or whether an amount can be negative. Code can't say what it forgot: write a test for each route.
- `secret-type` goes by the name. A browser or a password manager has to hold a password as text, and allows that check.
- `secret-type` follows `expose()` through a variable, and not into another function, nor through a longer text: `let header = "Bearer ${key.expose()}"` and then `header` in the log passes. In an answer, a token with a name passes, as in `{"access_token": ...}`: its owner has to get it once.
- `secret-type` knows a secret beside `==` by its `std.Redacted`. The bytes of `std.crypto.hmac_sha256` are no `std.Redacted`, so compare those with `std.crypto.ct_eq`: the check says nothing there.
- `toolchain-pin` reads `package.blood` and `workspace.blood`. Blood doesn't read a `.blood-version`, so that file pins nothing.
- No check reports `tls.Unaudited`. Its name says what it is, and none of the 30 public repositories that this release was run on uses it.
- Files in a folder `testdata/` or `tests/`, files such as `store_tests.blood`, and files that Git ignores aren't checked.

The facts behind this page are in [atlases/craft-orgs/blood.md](../../atlases/craft-orgs/blood.md).

## Move to a new Blood release

1. Change the version in [`decisions.yaml`](decisions.yaml), [`package.blood`](package.blood), the `clean` and `forms` fixtures and this page, and the version and its three sums in [`install-blood.sh`](scripts/install-blood.sh). The release page lists the sums.
2. Run `blood pkg lock` in this folder and in the three fixtures, and `sh refresh-rules.sh`.
3. Run `blood test`. Decide each rule it names as new or gone, and drop each check that Blood now has.
4. Look in the release's `api-diff.txt` for a new way to read a request, or to run SQL or a program. The checks know these by name, so each one needs a case in `testdata/fixtures/forms`.

## OWASP Top 10:2025 coverage

<!-- BEGIN GENERATED OWASP COVERAGE -->
Generated by `node invariants/attacks/coverage.ts --write` from [`invariants/attacks/manifest.json`](../../invariants/attacks/manifest.json) (35 of 44 attack samples statically caught). See [full attack proof coverage](../../invariants/attacks/COVERAGE.md).

| OWASP Top 10:2025 | Coverage | Rules & test templates | Uncovered |
| --- | ---: | --- | --- |
| A01 Broken Access Control | 8 of 11 | `body-struct`, `file-path`, `origin-check`, `request-url`, `shared-cache`, `unused_pure_result` | `no-auth` (nothing yet), `owner` (nothing yet), `csrf` (nothing yet) |
| A02 Security Misconfiguration | 2 of 3 | `cookie-flags`, `origin-check` | `clickjacking` (nothing yet) |
| A03 Software Supply Chain Failures | supply chain | `package.lock pins`, `toolchain-pin`, `install-blood.sh SHA-256` | — |
| A04 Cryptographic Failures | 5 of 6 | `secret-type`, `weak-crypto` | `plain-http` (nothing yet) |
| A05 Injection | 12 of 14 | `blood check`, `host-link`, `program-option`, `raw-html`, `shared-cache`, `shell-text`, `sql-text` | `model-output` (nothing yet), `prompt-injection` (nothing yet) |
| A06 Insecure Design | 1 of 2 | `stale-write` | `negative-amount` (nothing yet) |
| A07 Authentication Failures | 3 of 4 | `secret-in-code`, `token-expiry` | `user-enumeration` (nothing yet) |
| A08 Software or Data Integrity Failures | 1 of 1 | `unused_pure_result` | — |
| A09 Security Logging and Alerting Failures | 1 of 1 | `secret-type` | — |
| A10 Mishandling of Exceptional Conditions | 2 of 2 | `error-text`, `silent_catch` | — |
<!-- END GENERATED OWASP COVERAGE -->
