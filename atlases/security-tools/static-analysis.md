# Static analysis and secrets

Open-source SAST engines, rule packs and secret scanners, for TypeScript, JavaScript and Go first, with short rows for Rust, Python, Swift, Kotlin and C#. Snapshot basis and method: [README.md](README.md).

- Read on 2026-12-21. Releases, dates and licenses come from `gh api repos/<owner>/<repo>` and `/releases/latest`; each tool's name links to its repository.
- "Commits in 90 days" counts default-branch commits from 2026-09-22 to 2026-12-21 through the GitHub API, which stops at 500.
- Earlier Opengrep, Semgrep CE and osv-scanner facts (suppression comments, output formats, network use at v2.1.0 and 1.189.0) are in the [typescript atlas](../typescript/tools.md). gosec and the rest of golangci-lint are in the [go-lint atlas](../go-lint/README.md). CodeQL for workflows is in the [github-actions atlas](../github-actions/tools.md#codeql-for-github-actions).

## Measurements

Run on 2026-12-21 on 5 codebases: this repository and 4 other TypeScript codebases. A "real" finding is one a reader confirmed as a bug or a security issue in that code.

| Engine | Rules | Languages | Findings | Real |
| --- | --- | --- | ---: | ---: |
| Opengrep v2.2.0 | GitLab [sast-rules](https://gitlab.com/gitlab-org/security-products/sast-rules), the MIT-licensed rules only | JavaScript, TypeScript, Go | 245 | 0 |
| Opengrep v2.2.0 | [semgrep/semgrep-rules](https://github.com/semgrep/semgrep-rules/tree/42b26ef1bb1f6335270e25cc27133deb16edd416) at `42b26ef` (2026-12-13), `typescript/` and `javascript/`, ERROR severity | TypeScript, JavaScript | 5 | 0 |
| Opengrep v2.2.0 | same, WARNING and INFO severity | TypeScript, JavaScript | about 10,000 | not triaged |

- The 5 ERROR findings: one Markdown line that mentions `ws://`, and 4 in an end-to-end test harness that sets `innerHTML` on purpose.
- The WARNING and INFO findings are mostly `html-in-template-string`.
- Downloaded third-party research folders were left out of the semgrep-rules runs.
- **Licenses of the rule sets.**
  - GitLab sast-rules: the [LICENSE](https://gitlab.com/gitlab-org/security-products/sast-rules/-/blob/main/LICENSE) puts content outside `doc/`, `ee/` and `jh/` under "MIT Expat", and third-party components under their own licenses.
  - semgrep-rules: [LICENSE](https://github.com/semgrep/semgrep-rules/blob/develop/LICENSE) names the Semgrep Rules License v1.0, which says: "You may use the rules only for your own internal business purposes. This license does not allow you to distribute the rules, or to make them available to others as a service." ([semgrep.dev](https://semgrep.dev/legal/rules-license)).

## SAST engines and rule packs

| Tool | Release (date) | License | Maintenance | What it detects | Install | Network or account | False-positive evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [Opengrep](https://github.com/opengrep/opengrep) | [v2.2.0](https://github.com/opengrep/opengrep/releases/tag/v2.2.0), 2026-12-16 | LGPL-2.1 | 500 or more commits in 90 days | Pattern and taint rules. Interfile taint since [v2.0.0](https://github.com/opengrep/opengrep/releases/tag/v2.0.0), for all parsed languages since v2.2.0. | release binary | rules downloaded only for registry configs | see [Measurements](#measurements) |
| [Semgrep CE](https://github.com/semgrep/semgrep) | v1.190.0, 2026-12-17 | LGPL-2.1 (engine) | weekly releases; 266 commits in 90 days | Same rule language. Cross-file and cross-function analysis are in the paid tier ([CE vs Pro](https://semgrep.dev/docs/semgrep-pro-vs-oss)). | pip or Homebrew | registry rules fetched online | — |
| [Bearer CLI](https://github.com/Bearer/bearer) | v2.1.3, 2026-10-28 | Elastic-2.0 ([LICENSE](https://github.com/Bearer/bearer/blob/main/LICENSE.txt)), not OSI-approved | mostly dependency-bot commits; owned by Cycode | data-flow privacy report for personal data | release binary | version check on by default; `--disable-version-check` ([flags](https://github.com/Bearer/bearer/blob/main/pkg/flag/general_flags.go)) | none independent found |
| [njsscan](https://github.com/ajinabraham/njsscan) | 1.0.2, 2026-10-27 | LGPL-3.0 | low; [nodejsscan](https://github.com/ajinabraham/nodejsscan) (GPL-3.0) is archived | Node.js and Express patterns | pip only; pins `semgrep==1.172.0` | none | none |
| [SonarQube Community Build](https://github.com/SonarSource/sonarqube) and [sonarqube-cli](https://github.com/SonarSource/sonarqube-cli) | 26.12, 2026-12-03; CLI 1.15, 2026-12-21 | platform LGPL-3.0; the [SonarJS](https://github.com/SonarSource/SonarJS/blob/master/LICENSE.txt) analyzer is SONAR Source-Available v1.0 | active | quality and security rules | JVM server | the CLI requires SonarQube Server or Cloud ([README](https://github.com/SonarSource/sonarqube-cli#prerequisites)); `sonarlint-cli` was [archived in 2017](https://github.com/SonarSource/sonarlint-cli) | — |
| [Joern](https://github.com/joernio/joern) | v4.0.716, 2026-12-21 | Apache-2.0 | daily releases | code-property-graph queries written by the user; no curated rule pack. The [docs](https://docs.joern.io/) rate JavaScript support High and Go Medium. | JDK 21 and an install script | none | — |
| [CodeQL `security-and-quality`](https://docs.github.com/en/code-security/code-scanning/managing-your-code-scanning-configuration/codeql-query-suites) | CLI [v2.27.7](https://github.com/github/codeql-cli-binaries/releases), 2026-12-14 | CodeQL terms | GitHub | adds maintainability and reliability queries to `security-extended` | GitHub code scanning or CLI | — | — |
| [CodeQL Community Packs](https://github.com/GitHubSecurityLab/CodeQL-Community-Packs) | v0.9.2, 2026-11-23 | MIT | GitHub Security Lab, active | JavaScript: `XSSReact`, `InsecureIV`, `WeakHashingAlgorithm`, `UnpinnedActionsTag` ([tree](https://github.com/GitHubSecurityLab/CodeQL-Community-Packs/tree/main/javascript/src/security)). Go: a command-injection variant and CWE-117 log injection. | a `packs:` line in the CodeQL config | pack pulled from GHCR | none published |
| [opengrep-rules](https://github.com/opengrep/opengrep-rules) | fork of semgrep-rules from 2024-12-13; last push 2025-11-28 | LGPL with Commons Clause ([LICENSE](https://github.com/opengrep/opengrep-rules/blob/main/LICENSE)) | no pushes since 2025-11-28 | the 2024 registry rules | git | none | — |
| [trailofbits/semgrep-rules](https://github.com/trailofbits/semgrep-rules) | last push 2026-05-07 | AGPL-3.0 | slow | Go concurrency ([go/](https://github.com/trailofbits/semgrep-rules/tree/main/go)): `racy-append-to-slice`, racy map writes, `missing-unlock-before-return`, `waitgroup-add-called-inside-goroutine`, `sync-mutex-value-copied` | git | none | none published |
| [elttam/semgrep-rules](https://github.com/elttam/semgrep-rules) | pushed in 2026 | MIT | active | generic, Go, Java, PHP, YAML | git | none | none |
| [0xdea/semgrep-rules](https://github.com/0xdea/semgrep-rules) | pushed in 2026 | MIT | active | C and C++ | git | none | none |
| [DataDog/datadog-saist](https://github.com/DataDog/datadog-saist) | 2026 | Apache-2.0 | new | findings judged by a large language model | — | needs an LLM API key ([README](https://github.com/DataDog/datadog-saist)) | vendor OWASP Benchmark figures only ([blog](https://www.datadoghq.com/blog/open-source-ai-sast/)) |

- `sync-mutex-value-copied` reports the same bug class as govet's `copylocks` analyzer.
- `eslint-plugin-sonarjs` [4.2.3](https://registry.npmjs.org/eslint-plugin-sonarjs/4.2.3) is LGPL-3.0 and runs without a server.

## Secret scanners

| Tool | Release (date) | License | Maintenance | What it detects | Install | Network | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [gitleaks](https://github.com/gitleaks/gitleaks) | v8.30.1, 2026-03-21 | MIT | "feature complete", security patches only | regex and entropy rules over files and git history | release tarballs with checksums | offline | — |
| [Betterleaks](https://github.com/betterleaks/betterleaks) | [v2.0.3](https://github.com/betterleaks/betterleaks/releases/tag/v2.0.3), 2026-12-16; v2 GA on 2026-12-15 after 23 release candidates | MIT | created 2026-02-03 by the gitleaks author | more rules than gitleaks, BPE "token efficiency" generic detection, multi-level decoding, Expr-based validation and revocation | release tarballs with `checksums.txt` and `checksums.txt.sigstore.json` | validation off by default | see below |
| [TruffleHog](https://github.com/trufflesecurity/trufflehog) | v3.100.2, 2026-12-17 | AGPL-3.0 | very active | 800+ secret types, verified live ([README](https://github.com/trufflesecurity/trufflehog)) | binary with cosign signature | verifies by default (`--no-verification`); update check (`--no-update`) | see below |
| [Kingfisher](https://github.com/mongodb/kingfisher) | v2.23.0, 2026-12-17 | Apache-2.0 | MongoDB, very active | 609 rules (imports Betterleaks rules); Rust with Vectorscan; validation, access maps, revocation | binary tarballs with in-toto provenance; no checksum file | validates by default (`--no-validate`); update check (`--no-update-check`) ([USAGE](https://github.com/mongodb/kingfisher/blob/main/docs/USAGE.md)) | see below |
| [Titus](https://github.com/praetorian-inc/titus) | v1.3.1, 2026-12-03 | Apache-2.0 | Praetorian, active | 487 rules taken from Nosey Parker and Kingfisher | binary | `--validate` is opt-in | see below |
| [Nosey Parker](https://github.com/praetorian-inc/noseyparker) | v0.24.0, 2025-05-08 | Apache-2.0 | archived | — | — | — | — |
| [detect-secrets](https://github.com/Yelp/detect-secrets) | v1.5.0, 2024-05-06 | Apache-2.0 | no release since 2024-05-06 | baseline file workflow | pip | offline | see below |
| [ggshield](https://github.com/GitGuardian/ggshield) | v1.57.0, 2026-11-24 | MIT (client) | active | GitGuardian's 500+ detectors, run server-side | pip or Homebrew | needs a GitGuardian account and API key ([README](https://github.com/GitGuardian/ggshield#using-ggshield-auth-login)) | — |

### gitleaks and Betterleaks

- The gitleaks [README](https://github.com/gitleaks/gitleaks/blob/master/README.md?plain=1#L12) (line 12, read 2026-12-21): "Gitleaks is feature complete. I'm not merging new features into Gitleaks. Future releases will be security patches only. I'm shifting my focus to Betterleaks".
- Betterleaks is sponsored by Aikido ([BleepingComputer](https://www.bleepingcomputer.com/news/security/betterleaks-a-new-open-source-secrets-scanner-to-replace-gitleaks/)).
- **v2 changes** ([v2 migration](https://github.com/betterleaks/betterleaks/blob/main/docs/v2_migration.md)):
  - `-v` now enables validation, which sends found credentials to their providers. Validation is otherwise off by default ([scanning](https://github.com/betterleaks/betterleaks/blob/main/docs/scanning.md)).
  - Config files are no longer loaded automatically.
  - SARIF output is removed.
  - `--no-allow-signatures` replaces `--ignore-gitleaks-allow` and makes the scan ignore inline allow comments.

### Published detection evidence

- **Betterleaks, vendor.** 98.6% recall against 70.4% for entropy-based detection on the CredData set ([Aikido](https://www.aikido.dev/blog/betterleaks-gitleaks-successor)).
- **Seeded-secret test, third party.** Out of 12 seeded secrets: Betterleaks 12, Titus 11, gitleaks 10, detect-secrets 9 ([CybeDefend](https://www.cybedefend.com/en/blog/open-source-secret-scanning-tools)).
- **Kingfisher, vendor.** 247 s against 1,799 s for gitleaks, summed over 9 repositories. TruffleHog sent 17,847 verification requests across the same 9 ([COMPARISON](https://github.com/mongodb/kingfisher/blob/main/docs/COMPARISON.md)).
- No false-positive study of Betterleaks v2 was found.

### Inline suppression

| Tool | Comment | Flag that ignores the comment |
| --- | --- | --- |
| Betterleaks | allow comments | `--no-allow-signatures` |
| TruffleHog | `trufflehog:ignore` | `--no-ignore-tag` |
| Kingfisher | `kingfisher:ignore` | `--no-ignore` ([ADVANCED](https://github.com/mongodb/kingfisher/blob/main/docs/ADVANCED.md)) |

## Go

| Tool | Release (date) | License | What it detects | Install | Network | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| [gosec](https://github.com/securego/gosec) | v2.31.0, 2026-12-21 | Apache-2.0 | G7xx taint rules: SQL injection, command injection, path traversal, SSRF, XSS, SSTI, open redirect | through golangci-lint ([`main` pins v2.30.0](https://github.com/golangci/golangci-lint/blob/main/go.mod)) | optional `-ai-api-provider` ([README](https://github.com/securego/gosec)) | — |
| [Capslock](https://github.com/google/capslock) | v0.3.4 tag, 2026-10-14 | BSD-3-Clause | capability diff of dependencies; see [supply-chain.md](supply-chain.md#capslock) | `go install` | offline | over-approximates by design ([caveats](https://github.com/google/capslock/blob/main/docs/caveats.md)) |

## Other languages

| Tool | Release (date) | License | What it detects | Overlap | Network |
| --- | --- | --- | --- | --- | --- |
| [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) | 0.22.3, 2026-12-03 | MIT OR Apache-2.0 | license policy, banned crates, allowed sources, duplicates, advisories | advisories: osv-scanner reads `Cargo.lock` ([supported lockfiles](https://github.com/google/osv-scanner/blob/main/docs/supported_languages_and_lockfiles.md)) | fetches the advisory database |
| [cargo-audit](https://github.com/rustsec/rustsec) | 0.23.0, 2026-11-10 | Apache-2.0 OR MIT | RustSec advisories; yanked and unmaintained crates | RustSec is in OSV | fetches the database |
| [cargo-vet](https://github.com/mozilla/cargo-vet) | 0.10.5, 2026-12-11 | Apache-2.0 OR MIT | requires recorded human audits of dependencies | — | imports audits |
| [cargo-geiger](https://github.com/geiger-rs/cargo-geiger) | 0.14.0, 2026-10-12 | Apache-2.0 OR MIT | counts `unsafe` usage | — | none |
| [ruff `S` rules](https://docs.astral.sh/ruff/rules/#flake8-bandit-s) | [0.17.8](https://github.com/astral-sh/ruff/releases), 2026-12-17 | MIT | 73 rules ported from bandit; `S101` reports every `assert` | bandit | none |
| [bandit](https://github.com/PyCQA/bandit) | 1.9.4, 2026-02-25 | Apache-2.0 | Python security patterns | ruff `S` | none |
| [pip-audit](https://github.com/pypa/pip-audit) | v2.10.1, 2026-06-10 | Apache-2.0 | Python advisories | osv-scanner reads `uv.lock`, `poetry.lock` and `pylock.toml` | PyPI or OSV |

- **Swift.** CodeQL supports Swift ([supported languages](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/)). No other maintained open-source Swift SAST was found.
- **Kotlin.** CodeQL `java-kotlin`. [detekt](https://github.com/detekt/detekt) checks code quality; its last release is v1.23.8, 2025-02-21. [mobsfscan](https://github.com/MobSF/mobsfscan) 1.2.0 (2026-11-14, LGPL) scans Android code.
- **C#.** CodeQL `csharp`. [security-code-scan](https://github.com/security-code-scan/security-code-scan) last released in 2022. [roslyn-analyzers](https://github.com/dotnet/roslyn-analyzers) is archived; its analyzers moved into the .NET SDK.

## Coverage limits

- Only Opengrep was run, and only on the 5 codebases named in [Measurements](#measurements). Every other false-positive figure is published by the vendor or a third party.
- The CodeQL Community Packs, Trail of Bits rules, elttam rules and Capslock were not measured.
- The semgrep-rules WARNING and INFO findings were counted, not triaged.
