# Invariants

What it is: each rule that more than one kit enforces, written once in plain words, with the cases that every kit must agree on.
Why: two kits that check the same thing drift apart. Written in one place, a fix to one kit is a question to the other.
The one rule: write the case first, watch a kit fail it, then change the rule.

```sh
node invariants/check.ts             # every invariant, about 5 seconds
node invariants/check.ts safe-logs   # one of them
```

`pnpm verify` runs it on a change to an invariant or to a kit's rules. It proves that the kits agree on these cases, and nothing about the code between them: [the corpus](../corpus/README.md) shows what the rules do to real code.

## The file

One Markdown file for each invariant, such as [safe-logs.md](safe-logs.md): what holds and why, the rule that checks it in each kit, then the cases.

- **A case** is a heading that starts with `Bad: `, `Good: ` or `Look-alike: `, with a `ts` and a `go` block. A look-alike is right, and close enough to wrong that a careless rule reports it.
- **A line that must be reported** ends in `// bad`. No other line may be.
- **A file name** goes after the language: a block that starts with `ts cache.test.ts`. Without one, it is `main.ts` or `main.go`.
- **A character that nobody can see** is written `<U+200B>`.

Two lines record where the kits are not the same. Both need a reason, and `check.ts` fails when a difference is gone:

- `> **Go differs:** <reason>`: this kit is silent on a Bad case today, or reports the line that ends in `// reported`.
- `> **No Go case:** <reason>`: the language can't have this mistake.

## Add one

Add an invariant when two kits check the same thing. A rule that only one language needs stays in its kit's tests, and so do the finer cases of a rule: a case belongs here when the other kit could get it wrong too.

Start with one case of each kind. Take the look-alike from a false report in [corpus/reports](../corpus/reports).

## Add a language

1. In [cases.ts](cases.ts), add it to `Language` and `FENCES`.
2. In [check.ts](check.ts), run its linter on `casesDir` and return what it finds.
3. Give each invariant a case in the new language, or a line that says why it has none. `check.ts` lists the ones that are missing.
