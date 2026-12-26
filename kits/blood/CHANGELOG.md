# Changelog

All notable changes to the Blood kit (the Blood package `coding_kit` in `kits/blood`) are documented in this file. A tag `kits/blood/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

**Needs Blood `0.0.23`.** It also fixes loops that `0.0.21` and `0.0.22` compiled wrong.

### Changed
- **`raw-html` knows Blood's new `html` package:** a value in `html.Html.raw_trusted` or in the `raw_trusted` of an `html.Buffer`. Blood removed `http.SafeHtml` and `http.HtmlBuf`, so write `html.Html` and `html.Buffer`, `.raw_trusted` for `.raw`, `.element` for `.elem`, and add `html` to your `deps`.
- **`store-in-git` is for older checkouts:** Blood now keeps its store in your user's cache folder, and no longer in `.blood/`.

## 0.4.1

### Added
- **`secret-type` reports a secret that `expose()` puts in a log line or an answer:** `std.Log.info("connecting", [.Str("api_key", api_key.expose())])`, and `http.Response.ok("${api_key.expose()}")`. The caller's `req.bearer()` in a log line counts too. `{"access_token": ...}` passes: its owner has to get it once.
- **`weak-crypto` knows the codes that open an account:** MD5 or SHA-1 of an `otp`, a `passcode`, a `reset_code`, a `verification_code`, a `two_factor_code` or a `one_time_code`. A `status_code` and a `zip_code` still pass.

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
