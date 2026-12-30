# Corpus

What it is: every report the TypeScript, Go, Python and Rust kits' own rules make on 31 public repositories, pinned by commit, with labels that say which reports are right.
Why: a rule's tests hold the cases someone thought of. Real code holds the rest, and a rule that is often wrong teaches people to ignore it.
The one rule: a change to a rule commits its change to `reports/`, so review sees what it does to real code.

## Files

| File | Holds |
| --- | --- |
| [SCORES.md](SCORES.md) | Each rule's reports, labels and score |
| [reports/](reports) | One file for each rule: label, place, reason |
| [noisy.tsv](noisy.tsv) | Why each noisy rule stays on, by kit: kit, rule, reason |
| [repos.json](repos.json) | The repositories, their commits, and the kit settings each one gets: its packages, tests, scripts and config module, as its own team would write them. `exclude` names generated files and copies of other projects |

[TROPHIES.md](../TROPHIES.md) lists fixes sent to other public projects.

## Change a rule

```sh
node corpus/run.ts typescript   # or go, python, rust; all with no argument
git diff corpus/
```

- **An added line** is a new report. Read it, and label it.
- **A removed line** is a report that is gone. A `false` one is progress.
- **A `missed` line** was a real report, and the rule no longer makes it. The run fails until the rule finds it again, or until the label turns out to be wrong and you correct it. When a narrower rule is worth the loss, change it to `dropped` and say why.

CI runs the same command with `--check`, which also fails when `reports/` or `SCORES.md` is out of date.

## Label

`node corpus/sample.ts <rule> 20` prints the next reports to label, with their code. Two kits can share a rule name: `rust/guessable-token` picks one. Set the first column in `reports/`, and give the reason in the third.

- **`real`:** what the message says is true of this code, and doing what it says makes the code safer, more correct, or easier to trust.
- **`false`:** the message is wrong about this code, or the code is right as it is, or doing what it says gains nothing here or breaks something.

Judge the report, not the repository: its authors never agreed to this kit. When a rule holds a convention, such as one logger or one place for `process.env`, a report is real when the convention would help in that spot, and false when the spot is a fair exception. Read as much of the file as it takes, and don't guess: a report you can't settle stays `-`.

Where careful readers split:

- **The message is true, and following it gains almost nothing:** `false`.
- **A test, script or local tool:** the same question. A test that can fail for no reason is `real`; a limit on a body the test itself just made is `false`.
- **The other side is trusted,** such as the program's own local daemon: a report about hostile input is `false`.

A second labeler who saw none of the labels judged 143 of them, 1 or 2 for each rule, and agreed on 134 (94%).

## How loud a rule may be

- **A rule that finds a hole or a crash** reports when the file can't show that a value is safe. Silence there reads as "checked".
- **A rule that holds an opinion** reports only what its file proves, with a fix that is always there and never makes the code worse. About 3 in 4 of its reports must be worth acting on. Below that, look for a sharper sign before you drop the opinion: `min-h-screen` is fine around a long page, and wrong around a centered card.

## Score

| Verdict | Means |
| --- | --- |
| ✅ trusted | At least 95% of at least 20 labeled reports are real |
| ✅ quiet | Less than one false report in 1,000 files |
| 🔧 noisy | Neither: narrow the rule, make it optional, delete it, or say in `noisy.tsv` why it stays on |
| ⚠️ quiet or noisy (0 real) | The same, and none of 3 or more labeled reports is real: nothing here shows that the rule finds anything |
| ❔ label it | It reports, and nobody has labeled one |
| ➖ no report | The rule ran and found nothing |
| ⏸ not run | No repository enabled the rule, or it is off by default |

The noise rate counts files only in repositories that enable the rule. A rule enabled in one package counts the whole repository once. The total above each table includes every repository.

Both bars exist because these repositories are mature: a rule for a rare mistake finds few real ones here, so its share of real reports says little, and what counts is that it stays out of the way.

The run fails when a rule becomes noisy in a kit and has no reason there, and when a rule has a reason and is no longer noisy. A rule of the same name in another kit needs its own. "It is a security rule" is not enough of a reason: say what the false reports are, and what the real ones prevent.

## Limits

- The score says how often a report is right. It can't say how many bugs a rule misses, except through `missed`.
- It doesn't say how bad the mistake is either. That is the rule's [severity](../kits/README.md#severity), on its page.
- Go files for one platform (`_linux.go`, `//go:build`) are left out, so that macOS and Linux agree. A run doesn't set `GOOS`: two of the repositories use cgo, and Go doesn't build that for another system without a C compiler for it.
- To move a repository to a newer commit, change its `sha`, run, and label again: its places have new line numbers.
