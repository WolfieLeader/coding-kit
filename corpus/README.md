# Corpus

What it is: every report the TypeScript and Go kits' own rules make on 15 public repositories, pinned by commit, with labels that say which reports are right.
Why: a rule's tests hold the cases someone thought of. Real code holds the rest, and a rule that is often wrong teaches people to ignore it.
The one rule: a change to a rule commits its change to `reports/`, so review sees what it does to real code.

## Files

| File | Holds |
| --- | --- |
| [SCORES.md](SCORES.md) | Each rule's reports, labels and score |
| [reports/](reports) | One file for each rule: label, place, reason |
| [repos.json](repos.json) | The repositories, their commits, and the kit settings each one gets |

## Change a rule

```sh
node corpus/run.ts typescript   # or go; both with no argument, about a minute each
git diff corpus/
```

- **An added line** is a new report. Read it, and label it.
- **A removed line** is a report that is gone. A `false` one is progress.
- **A `missed` line** was a real report, and the rule no longer makes it. The run fails until the rule finds it again, or until the label turns out to be wrong and you correct it.

CI runs the same command with `--check`, which fails when `reports/` or `SCORES.md` is out of date.

## Label

`node corpus/sample.ts <rule> 20` prints the next reports to label, with their code. Set the first column in `reports/`, and give the reason in the third.

- **`real`:** what the message says is true of this code, and doing what it says makes the code safer, more correct, or easier to trust.
- **`false`:** the message is wrong about this code, or the code is right as it is, or doing what it says gains nothing here or breaks something.

Judge the report, not the repository: its authors never agreed to this kit. When a rule holds a convention, such as one logger or one place for `process.env`, a report is real when the convention would help in that spot, and false when the spot is a fair exception. Read as much of the file as it takes, and don't guess: a report you can't settle stays `-`.

The score is the share of labeled reports that are real. A rule is trusted from 95%.

## Limits

- The score says how often a report is right. It can't say how many bugs a rule misses, except through `missed`.
- Go files for one platform (`_linux.go`, `//go:build`) are left out, so that macOS and Linux agree.
- To move a repository to a newer commit, change its `sha`, run, and label again: its places have new line numbers.
