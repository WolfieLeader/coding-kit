# cargo coding-kit

What it is: a command that finds mistakes in Rust which `rustc` and Clippy accept, such as a reset token made with `fastrand`.
Why: those tools ask what a line does. These rules also ask what its value is for.
The one rule: run it beside the [Rust kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/rust/README.md), and not instead of it.

It runs on stable Rust 1.101. It only reads your code, and never builds it.

## Quick start

Install it once, then run it in your project:

```sh
cargo install --locked coding-kit
cargo coding-kit .
```

`cargo-coding-kit .` does the same. Each finding is one line, `file:line:column: rule: message`, and the rule's page in [docs](docs/README.md) says why it matters and how to fix it.

| Exit code | Means |
| --- | --- |
| `0` | No finding |
| `1` | At least one finding, on stdout |
| `2` | A file that doesn't parse, a folder with no Rust file, or a wrong argument, on stderr. The other files are still checked |

## What it reads

- **A folder:** every `.rs` file that git tracks or would add. Outside a repository, every one but those in hidden folders, `target` and `node_modules`.
- **A file:** that file, whatever its name is.
- **`testdata` and root `vendor`:** left out in folder walks (`testdata` holds mistakes on purpose; root `vendor/` and any `[source.*] directory` in `.cargo/config.toml` hold vendored third-party crates). Nested first-party modules such as `src/vendor/` are still checked, and naming a file or folder directly always reads it.

`syn` parses the code, and two kinds of file are beyond it: one with a trait object that has no `dyn`, which only the editions before 2021 accept, and a script with a `---cargo` header. Each gives exit code 2, and never a clean answer.

## Exceptions

On the line of the finding, or on a line of its own above it:

```rust
let token = fastrand::u64(..); // coding-kit: allow[guessable-token] -- a label in a demo, and nothing checks it
```

An exception with no reason excuses nothing. One that has nothing to excuse is a finding too, so none stays behind.

For a file that you can't edit, such as a generated one, or to turn a rule off:

```sh
cargo coding-kit --allow invisible-characters:src/generated.rs .
cargo coding-kit --allow guessable-token .
```

## Optional rules

Four of the 34 rules are off by default, because one file rarely shows whether their reports are right: [`blocking-in-async`](docs/blocking-in-async.md), [`detached-spawn`](docs/detached-spawn.md), [`unbounded-channel`](docs/unbounded-channel.md) and [`write-needs-where`](docs/write-needs-where.md). Turn each one on by name:

```sh
cargo coding-kit --enable blocking-in-async --enable detached-spawn .
```

## Comparing a rewrite (`compare`)

`cargo coding-kit compare` holds a Rust rewrite to the program it replaces (compatible with `kits/blood`'s `port.json` format), running both across CLI cases and comparing exit codes, stdout, stderr, and filesystem changes:

```sh
cargo coding-kit compare port.json
cargo coding-kit compare --passing passing.txt --update-passing port.json
cargo coding-kit compare --cheat ./broken-bin port.json
```

- **`differs`:** accepts documented intentional differences per part (`exit`, `stdout`, `stderr`, `files`) and fails once the part agrees again so stale reasons are removed.
- **`refused`:** verifies unported cases fail cleanly (non-zero exit, empty stdout, expected stderr text, zero file changes) and fails once implemented.
- **Oracle checks:** fails if `old` is nondeterministic across two runs or returns identical output for every case.
- **Ratchet (`--passing`):** fails if any previously passing case regresses, turns `refused`, or disappears; `--update-passing` ratchets the list upward when the run passes.
- **Planted cheat (`--cheat` / `"cheat"`):** proves the suite rejects a known-broken binary.
- **Normalizers (`"normalize"`):** scrubs volatile output (`"iso-timestamp"`, `"uuid"`, `"temp-path"`, literal `replace`, or `prefix`/`suffix` spans).

## Work on it

```sh
cargo llvm-cov nextest --locked --fail-under-lines 90
cargo fmt --check && cargo clippy --all-targets -- -D warnings
cargo deny check
```

A new rule goes into the list of its topic in `src/rules`: `sql.rs`, `web.rs`, `secrets.rs` or `runtime.rs`. It gets a page in `docs`, whose examples the tests run, and a row in [docs/README.md](docs/README.md). [`src/macros.rs`](src/macros.rs) reads the inside of `json!`, `format!`, `select!` and the macros of `tracing`, which `syn` leaves as tokens.
