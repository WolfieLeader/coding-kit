# Changelog

All notable changes to the Kotlin kit (`kits/kotlin/`) are documented in this file. The analyzers, `coding-kit-kotlin`, have [their own changelog](analyzers/CHANGELOG.md).

## 0.6.0

Initial release of the Kotlin kit targeting Kotlin `2.5.0`, JDK `25` (`JVM_21` default bytecode target), Gradle `9.9.4`, AGP `9.5.3`, detekt `2.0.0-alpha.8`, ktlint `2.0.0`, Opengrep `v2.2.0`, and OSV-Scanner `v2.8.1`.

- Decided all 238 built-in `detekt 2.0.0-alpha.8` rules across 10 rule sets (`detekt.yaml`), 31 verified Android Lint `9.5.3` (`lint-checks 32.5.3`) issues (`android-lint.yaml`), and one-pick-per-job bans (`picks.yaml`).
- Added deterministic Go renderer (`kits/kotlin/cmd/render`) producing 5 role profiles (`service`, `mobile`, `native-module`, `library`, `cli`), `LINTERS.md`, and `STACK.md`.
- Added 6 Opengrep `2.2.0` taint/pattern rules (`sql-text`, `shell-text`, `outbound-url`, `file-path`, `tls-verify`, `outbound-deadline`) with tested fixtures and `RULES.md` verification.
- Built the standalone Kotlin `2.5.0` PSI CLI analyzer (`coding-kit-kotlin`) with 34 rules (14 core + 16 server + 4 mobile/native-module), `--profile`/`--rule`/`--allow`/`--json` flags, inline allow validation, and >= 90% JaCoCo line coverage.
- Added SHA-256-verified toolchain installer (`scripts/install-jdk-kotlin.sh`), `templates/Makefile`, `.editorconfig`, and Gradle starter snippets.
