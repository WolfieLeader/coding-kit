# Changelog

All notable changes to the Blood kit (the Blood package `coding_kit` in `kits/blood`) are documented in this file. A tag `kits/blood/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.6.1

**For Blood `0.0.30`.** Move the compiler first, and then the kit:

- **The pin and the packages:** `blood toolchain use 0.0.30` and `blood pkg update`. Blood `0.0.30` stops with exit code 2 in a project that pins an older version.
- **The kit:** add it again with `--tag kits/blood/v0.6.1`. The `Grant` and the `--caps` stay as they were in 0.6.0.
- **Two files to copy again:** `scripts/install-blood.sh` and `blood-lint.json`. Blood `0.0.28` refuses the new `blood-lint.json`, since it doesn't know the new rules.
- **Clang:** 18 or later on Linux arm64, and Apple Clang 17 or later on a Mac. Linux x86-64 stays at 16.

A project that passed 0.6.0 can get new reports.

### Changed
- **15 new lint rules are decided.** `omitted_default_field` is on: it reports a struct pattern that leaves out a field with a default, which `..` says on purpose. The other 14 are about Blood's own source, and off.
- **All 36 checks stay.** Each was tried again, and `blood check` and `blood lint` of `0.0.30` still accept every mistake that they report.

### Fixed
- **The checks follow a value through `std.url.QueryParams`,** which is new since Blood `0.0.29`. A file name from `params.get("name")`, `get_all` or `entries` passed `file-path`. They also follow a value behind `if param.key == "file"`, and the code that runs when a name isn't there. What `to_str()` gives back is encoded and passes in a path or an address, and `program-option` still reports it as an argument: `--evil=1` has nothing to encode.

## 0.6.0

**Needs Blood `0.0.28`.** Blood `0.0.27` changed the manifest, so two lines of yours change too:

- **Each `Grant` names its source,** and `bsqlite` now asks for `.Random`: `Grant { source: .Blood, via: ["coding_kit", "bsqlite"], caps: [.Clock, .Fs, .Random, .Stdio] }`.
- **The kit asks for `Random` as well:** `--caps Clock,Env,Fs,Process,Random,Stdio`.

### Added
- **`sql-select-star`, `websocket-origin` and `pattern-binding`,** which make 36 checks. [RULES.md](RULES.md) shows each.
- **`coding-kit compare` holds a longer rewrite:** a list of cases that already pass, a planted broken program that the cases have to catch, filters for a time or a process number, commands that share a folder, and a server that is asked turn by turn.
- **`shared-cache` knows `x-forwarded-proto` and `x-forwarded-scheme`:** an answer that is made from one of them needs `vary` with its name, as with `x-forwarded-host`.
- **`secret-type` and `secret-in-code` know `gh_token` and `github_token`.**
- **`secret-type` and `secret-in-code` know five more names:** `encryption_key`, `credit_card`, `card_number`, `cvv` and `ssn`, as the other kits do. For the two names of a card, `secret-in-code` reports only a number of 12 to 19 digits or a random text, so `CARD_NUMBER = "Kartennummer"` passes.

### Fixed
The checks ran on 30 public repositories with 23,770 files of Blood, without a crash. These 9 reports were wrong, and are gone:
- **`secret-type` reported a `secret_key` that a file only looks a secret up with,** `secrets.get(row.secret_key)`. There it is the name of one. In `valid_keys.contains(row.secret_key)` it is the key itself, which is still reported.
- **`secret-in-code` reported a public key,** the path of a Windows program (`C:\…`, `\\server\…` or `AppsFolder\…`), and the key that the documentation of AWS shows, which ends in `EXAMPLE` or `EXAMPLEKEY`.
- **`host-link` reported `check_csrf(origin, "https://$host")`,** which only compares the two. A function counts as such a check when its name starts with `check_`, `verify_`, `validate_` or `is_`, and has `csrf` or `origin` in it. So does `http.same_origin`.
- **`weak-crypto` reported a SHA-1 for a secret in another arm of the `match`.** Only one arm runs. A secret in a block that has ended still counts, since the hash can get it through another variable.
- **`sql-text` reported a text from a list that a function writes out,** as in `for row in rules()` and then `'${row.0}'`.
- **Files in a folder `tests/` were read as the program.** They are tests.

## 0.5.0

**Still for Blood `0.0.23`.** Three checks read more code, so a project that passed 0.4.2 can get new reports.

### Changed
- **`sql-text` reads SQL that your own function builds for `bsqlite`,** when a value stands between quotes in it.
- **A `DELETE` or an `UPDATE` with no `WHERE` is also reported in `sql.unsafe_raw(…)`,** such as `tx.exec(sql.unsafe_raw("DELETE FROM tasks"))`.
- **Recovery, TOTP, two-factor and one-time codes count as secrets.**

## 0.4.2

**Still for Blood `0.0.23`.** Four checks and the host headers read more code, so a project that passed 0.4.1 can get new reports.

### Added
- **`secret-type` reports `==` and `!=` on an exposed secret:** `api_key.expose() == given`, also through a variable, in `.Some(…)` and in `"Bearer ${key.expose()}"`. The time that they take tells how much of a guess is right. Use `eq_str` or `eq_bytes`. A check for an empty text or a length passes, and so do a text in the code, two stored values, a password typed twice and a hash of the secret. It doesn't see the bytes of `std.crypto.hmac_sha256`: compare those with `std.crypto.ct_eq`.
- **`secret-type` reads `into_inner()` like `expose()`,** in log lines and answers too.
- **`shell-text` and `program-option` read more ways to start a program:** `std.sys.ShBuilder"git clone $repo"`, `std.sys.raw_shell_command_for`, `std.sys.RawCommand.new`, `std.sys.run_argvs` and `std.sys.exec_replace`.
- **`shared-cache` reads the headers of a CDN:** a `max-age` above zero in `CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control` or `Surrogate-Control`. It also reports a time that the code works out, `"s-maxage=$ttl"`.
- **The checks for a host that the caller picks know `x-forwarded-server` and `x-original-host`.**

### Fixed
- **`shared-cache` reads whole directives.** `private, s-maxage=120`, `public, no-store`, `s-maxage=0` and `x-public` store nothing for other users, and pass.
- **`sql-text` missed a value when two variables get each other,** `b = a` and `a = b`.
- **`request-url` mixed up two constants of the same name.** A `SITE` in one file was read as the `SITE` of another. Each is now read in its own namespace.
- **A few lines could hang or crash the kit:** some that double a value, `let b = [a, a]`, or an expression that nests tens of thousands deep. The run now ends.
- **The `sql` check no longer asks forever** when SQLite gives a statement back. It stops the program.

## 0.4.1

**Needs Blood `0.0.23`.** It also fixes loops that `0.0.21` and `0.0.22` compiled wrong.

### Added
- **`secret-type` reports a secret that `expose()` puts in a log line or an answer:** `std.Log.info("connecting", [.Str("api_key", api_key.expose())])`, and `http.Response.ok("${api_key.expose()}")`. The caller's `req.bearer()` in a log line counts too. `{"access_token": ...}` passes: its owner has to get it once.
- **`weak-crypto` knows the codes that open an account:** MD5 or SHA-1 of an `otp`, a `passcode`, a `reset_code`, a `verification_code`, a `two_factor_code` or a `one_time_code`. A `status_code` and a `zip_code` still pass.

### Changed
- **`raw-html` knows Blood's new `html` package:** a value in `html.Html.raw_trusted` or in the `raw_trusted` of an `html.Buffer`. Blood removed `http.SafeHtml` and `http.HtmlBuf`, so write `html.Html` and `html.Buffer`, `.raw_trusted` for `.raw`, `.element` for `.elem`, and add `html` to your `deps`.
- **`store-in-git` is for older checkouts:** Blood now keeps its store in your user's cache folder, and no longer in `.blood/`.

## 0.4.0

The first release of the kit, for Blood `0.0.22`. **Experimental:** Blood calls itself "early pre-alpha", so pin the compiler, and don't ship it to production yet.

```sh
blood pkg add https://github.com/WolfieLeader/coding-kit.git --tag kits/blood/v0.4.0 \
  --path kits/blood --name coding_kit --test --caps Clock,Env,Fs,Process,Stdio
```

It needs one `Grant` in your `package.blood` and one test, which the [quick start](https://github.com/WolfieLeader/coding-kit/blob/main/kits/blood/README.md#quick-start) shows. The repository's `v0.4.0` tag holds the same kit.

### Added
- **33 checks for mistakes that `blood check` and `blood lint` both accept**, each with [a severity, bad code and good code](https://github.com/WolfieLeader/coding-kit/blob/main/kits/blood/RULES.md). A test runs every example, so the page can't be wrong. They run in your own `blood test`.
  - **10 for SQL:** a value inside the text of a query, a `DELETE` whose `WHERE` drops out when no filter is given, a query beside its transaction, a balance that is written back from an old read, and a misspelled column, which Blood's own SQLite refuses with the tables that your code creates.
  - **18 for attacks:** a request that picks a file, a program's option or the site of a redirect, a secret in the code, a token with no end, an answer of `is_admin` that nobody reads, and more. Of the [44 attack samples in Blood](https://github.com/WolfieLeader/coding-kit/blob/main/atlases/application-security/bench.md), the kit, `blood lint` and the compiler together name 35.
  - **5 for running it:** a request with no deadline, a service that doesn't stop on `SIGTERM`, a metric label for each user, a project with no pinned `toolchain`, and `.blood/` in Git.
- **The checks of attacks run your code, and don't guess from its words.** They follow what an attacker would send through your conditions, loops and functions, step by step, and report only what gets through. They open no file and no address.
- **`fail-open` asks each question of rights twice:** once where the call in it fails, and once where it works. It reports `is_admin` or `can_edit` only when the failure is what turns the no into a yes.
- **`blood-lint.json`:** 40 of the 60 rules of `blood lint` stay on. The other 20 are about taste, or about Blood's own source. [`decisions.yaml`](https://github.com/WolfieLeader/coding-kit/blob/main/kits/blood/decisions.yaml) has the reason for each, and a test fails when a release of Blood adds or drops a rule.
- **`scripts/install-blood.sh`:** installs the pinned Blood release only when its SHA-256 matches, on Linux (x86-64 and arm64) and macOS (arm64).
- **`coding-kit compare`:** runs an old program and its rewrite on the same cases, and compares what they print, their exit codes and the files they change.
