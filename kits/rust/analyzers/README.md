# cargo coding-kit

What it is: a command that finds mistakes in Rust which `rustc` and Clippy accept, such as a reset token made with `fastrand`.
Why: those tools ask what a line does. These rules also ask what its value is for.
The one rule: run it beside the [Rust kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/rust/README.md), and not instead of it.

It runs on stable Rust 1.101. It only reads your code, and never builds it.

## Quick start

It isn't on crates.io yet. Install it from a clone of this repository, then run it in your project:

```sh
cargo install --locked --path <clone>/kits/rust/analyzers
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
- **`testdata`:** left out, because it holds mistakes on purpose. Name the folder or the file to read it.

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

## Work on it

```sh
cargo llvm-cov nextest --locked --fail-under-lines 90
cargo fmt --check && cargo clippy --all-targets -- -D warnings
cargo deny check
```

A new rule goes into the list of its topic in `src/rules`: `sql.rs`, `web.rs`, `secrets.rs` or `runtime.rs`. It gets a page in `docs`, whose examples the tests run, and a row in [docs/README.md](docs/README.md). [`src/macros.rs`](src/macros.rs) reads the inside of `json!`, `format!`, `select!` and the macros of `tracing`, which `syn` leaves as tokens.
