# `coding-kit-kotlin` analyzers

Standalone Kotlin 2.5.0 PSI analyzer (`coding-kit-kotlin`) enforcing **34 rules** that `kotlinc`, `detekt`, `ktlint`, Android Lint, and Opengrep leave open:

- **14 core invariant rules** (all 5 profiles): `invisible-characters`, `bounded-read`, `cipher-nonce`, `fail-open`, `failable-tests`, `guessable-token`, `password-hash`, `plain-http`, `safe-logs`, `secret-compare`, `telemetry-keys`, `test-clock`, `token-check`, `weak-crypto`. (No custom `check-answer`: `kotlinc 2.5.0 -Xreturn-value-checker=full` owns it natively.)
- **16 server invariant rules:** 15 run in the `service` profile, and `select-columns` also in `mobile` for Room/SQLDelight. [`write-needs-where`](docs/write-needs-where.md) is off by default, and `--rule` runs it. They are `code-from-input`, `error-text`, `known-origin`, `own-address`, `pooled-session`, `redirect-target`, `secret-answer`, `select-columns`, `server-html`, `session-cookie`, `shared-cache`, `stale-write`, `stop-signal`, `transaction-handle`, `websocket-origin`, `write-needs-where`.
- **4 mobile and React Native bridge rules** (`mobile` / `native-module` profiles): `mobile-insecure-storage`, `android-runblocking-on-main`, `native-bridge-sync-blocking`, `native-bridge-activity-leak`.

See [docs/README.md](docs/README.md) for the rule catalog.

## Install and run

One JAR holds everything the scan needs, so your project's Gradle build has no part in it. It runs on Java 21 or later. Download it from the [GitHub Release](https://github.com/WolfieLeader/coding-kit/releases?q=coding-kit-kotlin), and check it:

```sh
gh release download kits/kotlin/analyzers/v0.6.0 --repo WolfieLeader/coding-kit --dir tools
(cd tools && shasum -a 256 --check SHA256SUMS)
java -jar tools/coding-kit-kotlin-0.6.0.jar --profile service .
```

Or build it from a commit, which needs Gradle:

```sh
(cd kits/kotlin/analyzers && gradle shadowJar)
java -jar kits/kotlin/analyzers/build/libs/coding-kit-kotlin-*-all.jar --profile service .
```

Options:

- `--profile <service|mobile|native-module|library|cli>` — choose the rule set (default: `service`).
- `--rule <name>` — run only the specified rule, on or off by default (repeatable). It replaces the rules of the profile, so a rule that is off by default needs a run of its own. Give that run the same `--profile`, which also says what `@Suppress` may hide.
- `--allow <rule[:path]>` — suppress a rule globally or for one file (repeatable).
- `--json` — print machine-readable JSON output.
- `--list-rules` — print all 34 rules, and the profiles that run each.
- `--version` / `--help` — show version or usage.

Inline exceptions use `// coding-kit: allow[RULE] -- the reason` on the same line or the line above. Unknown rules, missing reasons, and stale exceptions fail the scan.

`coding-kit-kotlin` also does the following on every scan:
- **Locked `@Suppress` protection:** rejects `@Suppress("all")`, `@Suppress("detekt:all")`, detekt rule-set suppressions (`"potential-bugs"`, `"coroutines"`, `"exceptions"`, etc.), and locked detekt rules in every form that detekt accepts: `"<Rule>"`, `"<set>:<Rule>"`, and `"<set>.<Rule>"`, with or without a `detekt:` or `detekt.` prefix in any case. `"CAST_NEVER_SUCCEEDS"` and `"warnings"` count too: detekt's `UnsafeCast` reports that compiler warning, so hiding it hides the finding. Only source sets that never compile for the JVM, such as `src/iosMain/kotlin`, `src/jsMain/kotlin` or `darwin/src`, may suppress `"CAST_NEVER_SUCCEEDS"`, because `as NSString` and `as dynamic` need it. Other compiler warnings such as `"UNCHECKED_CAST"` stay suppressible, because `-Werror` leaves no other way out.
- **Fail-closed syntax checking:** a file that doesn't parse is reported as a `parse-error` finding, in the text output and in `--json`. No other rule reads it, stderr names it, and the scan exits with code `2`. A missing or unreadable path also exits with code `2`, but only stderr names it.
- **Files read:** a folder scan reads `.kt` files, except in build output and in resource folders (`src/<source set>/resources`, or `resources` beside a build file), where they are templates. A package or module named `resources` is read. A `.kts` script is read only when you name it as a `PATH`.

## Distribution

A maintainer releases it with [`release-kotlin.yml`](../../../.github/workflows/release-kotlin.yml), at the `version` of `build.gradle.kts` and with the notes of [CHANGELOG.md](CHANGELOG.md). `RuleRegistry.VERSION` has to say the same. The JAR goes to a GitHub Release with the tag `kits/kotlin/analyzers/vX.Y.Z`. Maven Central waits until Sonatype Central Portal supports OpenID Connect Trusted Publishing without long-lived user tokens or GPG keys.

## Tests and coverage

```sh
cd kits/kotlin/analyzers
gradle test jacocoTestReport jacocoTestCoverageVerification
```

Line coverage must stay at or above 90% (`jacocoTestCoverageVerification`).
