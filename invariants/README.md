# Invariants

What it is: each rule that more than one kit enforces, written once in plain words, with the cases that every kit must agree on. Today that is TypeScript, Go, Python, Blood and Rust, on bugs, attacks and speed.
Why: two kits that check the same thing drift apart. Written in one place, a fix to one kit is a question to the others.
The one rule: write the case first, watch a kit fail it, then change the rule.

```sh
node invariants/check.ts             # every invariant, about 20 seconds
node invariants/check.ts safe-logs   # one of them
```

`pnpm verify` runs it on a change to an invariant or to a kit's rules. It needs `golangci-lint` and `opengrep`, `ruff`, `ty` and `uv` for the Python cases, `blood` for the Blood cases, and `cargo` with Clippy for the Rust cases. Without the tools of Python, Blood or Rust it says that those cases did not run, and CI runs them. It proves that the kits agree on these cases, and nothing about the code between them: [the corpus](../corpus/README.md) shows what the rules do to real code.

## The file

One Markdown file for each invariant, such as [sql-text.md](sql-text.md): what holds and why, the rule that checks it in each kit, then the cases.

- **The rule** can come from any tool that the kit turns on: a compiler, a linter, a taint scanner or the kit's own rules. `` `G201` or `G202` (Go) `` says that either may report a case, and `nothing yet (Go)` that the kit has a gap.
- **A case** is a heading that starts with `Bad: `, `Good: ` or `Look-alike: `, with a `ts`, a `go`, a `py`, a `blood` and an `rs` block. A look-alike is right, and close enough to wrong that a careless rule reports it.
- **A line that must be reported** ends in `// bad`, or in `# bad` in Python. No other line may be.
- **A file name** goes after the language: a block that starts with `ts cache.test.ts`. Without one, it is `main.ts`, `main.go`, `main.py`, `main.blood` or `main.rs`.
- **A Blood file** starts with `namespace app`, which becomes a namespace for each case.
- **A character that nobody can see** is written `<U+200B>`.

Two lines record where the kits are not the same. Both need a reason, and `check.ts` fails when a difference is gone:

- `> **Go differs:** <reason>`: this kit is silent on a Bad case today, or reports the line that ends in `// reported`.
- `> **No Go case:** <reason>`: the language can't have this mistake, or its kit has no rule to compare yet. Above the cases, it leaves the language out of the file.

## Add one

Add an invariant when two kits check the same thing, or when one does and another should. A rule that only one language needs stays in its kit's tests, and so do the finer cases of a rule: a case belongs here when another kit could get it wrong too.

Start with one case of each kind. Take the look-alike from a false report in [corpus/reports](../corpus/reports).

## Add a language

1. In [cases.ts](cases.ts), add it to `Language`, `LANGUAGES` and `FENCES`.
2. In [kits.ts](kits.ts), run every tool of its kit on a folder and return what they find. Add it to `KITS` in [check.ts](check.ts).
3. Give each invariant a case in the new language, or a line that says why it has none. `check.ts` lists the ones that are missing.
