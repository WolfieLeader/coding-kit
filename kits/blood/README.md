# Blood kit

**Experimental, and thin on purpose.** [Blood](https://blood-lang.org/) already has most of what a kit adds: a compiler that refuses hidden file, network and clock access, a linter, a test runner, a package manager, and a skill that ships with each release. This kit adds what Blood `0.0.19` misses, and it is a Blood package itself.

**The one rule:** pin the compiler, and don't ship it to production yet. Blood calls itself "early pre-alpha", deletes old syntax without a deprecation, and says its own [TLS and cryptography are unaudited](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/.github/SECURITY.md#L36-L48). It tells you to put Caddy, nginx or Cloudflare in front of a server.

| What | What it does |
| --- | --- |
| [The package `coding_kit`](src/kit.blood) | 17 checks for mistakes that `blood check` and `blood lint` both accept, 9 of them in SQL. Also holds a rewrite to the program it replaces |
| [`blood-lint.json`](blood-lint.json) | Turns off the 20 lint rules that are about taste, or about Blood's own source |
| [`scripts/install-blood.sh`](scripts/install-blood.sh) | Installs the pinned release after checking its SHA-256: Linux x86-64 and arm64, macOS arm64 |
| [`decisions.yaml`](decisions.yaml) | All 60 lint rules on or off, and the 17 checks, each with a reason |

## Quick start

1. Copy `install-blood.sh` into `scripts/`, and `blood-lint.json` next to your `package.blood`. Install Blood, and write its version into your project. `blood new app` starts one:

   ```sh
   sh scripts/install-blood.sh
   export PATH="$HOME/.local/bin:$PATH"
   blood toolchain use 0.0.19
   ```

2. The kit reads your queries with Blood's own SQLite. Allow that in `package.blood`, unless a `Grant` there already ends in `"bsqlite"`:

   ```text
   grants: [Grant { via: ["coding_kit", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }]
   ```

   Blood takes one `Grant` for each package. If you add `sql.sqlite` later, change this one to `via: ["sql.sqlite", "bsqlite"]`, which then covers the kit too.

3. Add the kit. `--test` keeps it out of the program you ship, and `package.lock` holds the exact commit:

   ```sh
   blood pkg add https://github.com/WolfieLeader/coding-kit.git --branch main \
     --path kits/blood --name coding_kit --test --caps Clock,Env,Fs,Process,Stdio
   ```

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

   The project must be a Git repository: the kit reads the files that Git doesn't ignore, new ones too. A mistake fails the test, and prints as `users.blood:12: sql-all-rows: ...`. `blood test` needs Clang. Without your namespace, `blood lint` also reports the packages you fetched.

6. Give your agent Blood's own skill, which knows the exact version you run:

   ```sh
   mkdir -p .claude/skills
   cp -R "$HOME/.local/blood-0.0.19/share/skill" .claude/skills/blood
   ```

To turn a check off, pass `["--allow", "secret-type"]` in place of `[]`, with a comment that says why.

**As a command**, for a look at any repository: run `blood build coding_kit.main -o coding-kit` in this folder. The program has no other files. `coding-kit` checks the folder it runs in, and `coding-kit --allow secret-type` leaves a check out.

## The checks

[RULES.md](RULES.md) shows bad and good code for each.

| Check | [Severity](../README.md#severity) | Fails on | Write instead |
| --- | --- | --- | --- |
| [`sql-all-rows`](RULES.md#sql-all-rows) | 🔴 Critical | A `DELETE` or an `UPDATE` with no `WHERE`, or whose `WHERE` is only `sql.opt` pieces that can all be `.None` | A `WHERE`. Write `WHERE true` when you mean every row |
| [`sql-text`](RULES.md#sql-text) | 🔴 Critical | A value inside the text of a query | `sql"... WHERE name = $name"`, which binds it |
| [`sql-invalid`](RULES.md#sql-invalid) | 🟡 Medium | A query that Blood's own SQLite refuses with the tables that your code creates: a misspelled column, a missing table, a broken statement | The column that is there |
| [`sql-null`](RULES.md#sql-null) | 🟡 Medium | `= NULL`, or `=` with an `Option` | `IS NULL`, `IS $value`, or `sql.opt` |
| [`sql-not-in`](RULES.md#sql-not-in) | 🟡 Medium | `NOT IN (SELECT ...)` over a column that can be `NULL`: one `NULL` and it matches nothing | `NOT EXISTS` |
| [`sql-and-or`](RULES.md#sql-and-or) | 🟠 High | `AND` and `OR` side by side | Brackets |
| [`sql-no-order`](RULES.md#sql-no-order) | 🟡 Medium | `LIMIT` with no `ORDER BY`. `LIMIT 1` and `LIMIT 2` are fine | `ORDER BY` a unique column |
| [`sql-required-column`](RULES.md#sql-required-column) | 🟡 Medium | `ADD COLUMN ... NOT NULL` with no `DEFAULT`: it fails on a table that has rows | A `DEFAULT` |
| [`sql-tx`](RULES.md#sql-tx) | 🟠 High | A query in the block of `sql.tx` that isn't given to the transaction, also in a function that the block calls | `tx.exec(sql"...")`, or `provide { sql.InTx(tx.id()) }` around the call |
| [`shell-text`](RULES.md#shell-text) | 🔴 Critical | A value inside a script that `sh -c` or `shell_command` runs | `std.sys.command` with `args`, or `$$1` in the script |
| [`file-path`](RULES.md#file-path) | 🟠 High | What an `http.Request` holds in the path that `std.sys.Fs` opens | A check that the name has no `/` and no `..`, `std.path.file_name`, or a `match` over your own names |
| [`secret-type`](RULES.md#secret-type) | 🟠 High | A `password`, `api_key`, `access_token` and the like of type `str` | `std.Redacted<str>` |
| [`deadline-off`](RULES.md#deadline-off) | 🟠 High | `http.ClientTimeout` with `total_ms: 0` and no `idle_ms` beside it | A limit, `ClientTimeout.streaming()`, or an `idle_ms` for a stream |
| [`stop-signal`](RULES.md#stop-signal) | 🟡 Medium | `Signals.open` that has `.Int` and no `.Term` | `[.Int, .Term]` |
| [`metric-label`](RULES.md#metric-label) | 🟡 Medium | A metric label such as `user_id` or `request_id` | A log field or a trace |
| [`toolchain-pin`](RULES.md#toolchain-pin) | ⚪ Low | A project with no `toolchain` | `blood toolchain use 0.0.19` |
| [`store-in-git`](RULES.md#store-in-git) | 🟡 Medium | Tracked files under `.blood/` | `.blood/` in `.gitignore` |

**The tests keep the list honest.** They run `blood check` and `blood lint` on [104 planted mistakes](testdata/fixtures/flagged) and expect silence. When a new release starts to report one, the test fails, and that check goes away. [Correct code that looks like them](testdata/fixtures/clean) has to stay silent.

**Blood catches these itself:**

| Mistake | Caught by |
| --- | --- |
| A function that reads a file, the network or the clock without saying so | `blood check`: it isn't in `needs` |
| An error that nobody handles | `blood check`: it isn't in `fails` |
| `==` on a secret, or a secret in a log field | `blood check`, once the secret is a `std.Redacted<str>` |
| A test with no assert, an assert that may not run, a sleep in a test | `blood lint` |
| An error caught and dropped, an unused result | `blood lint` |
| A test filter that matches nothing | `blood test`: it exits 2 |

`blood lint` exits 1 on a warning only. It prints advice and exits 0, so read its output. For an invisible character in the source, use the Repo kit's [`check-unicode.ts`](../repo/verify/check-unicode.ts).

## Rewriting a program

`coding-kit compare port.json` runs the old program and the new one on the same cases, in any two languages, and compares what they print, their exit codes and the files they change:

```json
{
  "old": ["node", "$ROOT/old/cli.js"],
  "new": ["$ROOT/out/cli"],
  "cases": [
    { "name": "sorts by size", "args": ["--sort=size", "."], "files": "cases/photos" },
    { "name": "refuses a bad flag", "args": ["--nope"], "differs": { "stderr": "Names the flag" } },
    { "name": "reads a zip", "args": ["a.zip"], "files": "cases/zip", "refused": "zip is not supported yet" }
  ]
}
```

- **Different on purpose:** `differs` gives the reason for each part. When the part agrees again, the case fails until the reason goes.
- **Not done yet:** `refused` passes only when the new program says so and changes nothing. A wrong answer or a crash never passes.
- **Nothing compared:** an old program that answers differently each time, or the same to every case, is a finding.

Run it on every pull request until the old program is gone. In a Blood project a test does it: `assert coding_kit.run(".", ["compare", "port.json"]) == 0`. [`compare.blood`](src/compare.blood) has the details, and [blood-ports.md](../../atlases/craft-orgs/blood-ports.md) has the rewrites it learned from.

## Traps in 0.0.19

Each is an open issue in safe code that compiles. Drop the line when the issue closes.

| Don't | Because | Issue |
| --- | --- | --- |
| Let the last use of a `Vec` be the C call that keeps its pointer | It is freed after its last use, not at the end of the scope | [#717](https://github.com/anomalyco/blood/issues/717) |
| Pass `v` and `mut v` in one call, as in `f(v, g(mut v))` | `f` sees the changed `v`, with no error | [#917](https://github.com/anomalyco/blood/issues/917) |
| Use `Map` for keys that a user chooses | Its hash is predictable, so a few chosen keys make it slow. `std.SecureMap` is for that | [#1482](https://github.com/anomalyco/blood/issues/1482) |
| Keep data you can't lose in `pkg/bsqlite` | A `DELETE` can remove rows that SQLite keeps | [#1769](https://github.com/anomalyco/blood/issues/1769) |
| Read `requires` and `ensures` as proofs | They are checks at run time | [SECURITY.md](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/.github/SECURITY.md#L31) |

## Known limits

- The checks read text and know no types. They follow a value inside one function. `sql-text` and `file-path` also follow the text of a query and a path into your own functions and out of them, but not through a service or a field of a struct.
- `sql-text` doesn't see what your own function builds for `bsqlite`, where a piece without quotes is often right.
- `file-path` knows what comes from an `http.Request`. A typed route hands its values over as plain parameters, which look like any other. A path that starts with a folder kept in a variable counts as checked.
- `sql-tx` reads one block at a time. It knows the block of `sql.tx` and any block that gets a `sql.Tx`, and not one of your own that gets only the number of the transaction.
- `sql-tx` is silent in a function that your code calls only in `provide { sql.InTx(...) }`. With another function of the same name in the program it can't tell, and reports.
- They know the calls of Blood's `sql`, `bsqlite` and `std.sys`. Another driver called directly, such as `pg.Conn.query`, isn't checked.
- `sql-invalid` runs where the package depends on `bsqlite` or `sql.sqlite`. A query for PostgreSQL gets the other SQL checks only.
- `secret-type` goes by the name. A browser or a password manager has to hold a password as text, and allows that check.
- Files under `testdata/`, tests, and files that Git ignores aren't checked.
- Nothing here checks the origin of a WebSocket upgrade.

The facts behind this page are in [atlases/craft-orgs/blood.md](../../atlases/craft-orgs/blood.md).

## Move to a new Blood release

1. Change the version in [`decisions.yaml`](decisions.yaml), [`package.blood`](package.blood), both fixtures and this page, and the version and its three sums in [`install-blood.sh`](scripts/install-blood.sh). The release page lists the sums.
2. Run `blood pkg lock` in this folder and in both fixtures, and `sh refresh-rules.sh`.
3. Run `blood test`. Decide each rule it names as new or gone, and drop each check that Blood now has.
