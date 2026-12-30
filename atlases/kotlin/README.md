# Kotlin atlas

The Kotlin 2.5 toolchain, server libraries, Android and Compose platform APIs, and the Kotlin side of React Native modules, with what the open-source checkers see of each.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-30, for versions, release dates, stars and fetched pages.
- Reference versions: Kotlin 2.5.0 (2026-12-02), Gradle 9.9.4 (2026-12-10) and the Android Gradle plugin 9.5.3.
- Tools that were installed and run: detekt 1.23.8 and 2.0.0-alpha.8, Android Lint 9.5.3, Gradle 9.9.4, Opengrep 2.2.0 and OSV-Scanner 2.8.1.

## Numbers

| Count | What was counted |
| ---: | --- |
| 210 | Rules in the default configuration of detekt 1.23.8: 116 active, in 9 rule sets. |
| 238 | Rules in the default configuration of detekt 2.0.0-alpha.8: 129 active, in 10 rule sets. |
| 107 | Rule providers in the standard rule set of ktlint 2.0.0. |
| 517 | Issue IDs that Android Lint 9.5.3 prints with `--show`, with no project and no library checks. 63 are in the Security category. |
| 5 | Coroutine mistakes in the sample that detekt was run on ([toolchain.md](toolchain.md#what-detekt-reports)). |

## Files

| File | Contents |
| --- | --- |
| [toolchain.md](toolchain.md) | Kotlin 2.5, Gradle version catalogs, locks and dependency verification, detekt, ktlint, Android Lint, Opengrep, OSV-Scanner, the ways to write a custom rule, and the registries. |
| [server.md](server.md) | Ktor and Spring Boot, coroutines, serialization, database libraries, logs, tests and shutdown. |
| [mobile.md](mobile.md) | Storage of secrets, backups, network security, exported components, intents, web views, Room, Compose effects and logs, with the Android Lint issue for each. |
| [native-modules.md](native-modules.md) | The Kotlin side of Expo Modules, Nitro Modules and React Native Turbo Modules: threads, promise settlement, `Context` and `Activity`. |

## Method

- **Versions, dates, stars and licenses:** the GitHub API, and the `maven-metadata.xml` of each artifact on Maven Central or Google's Maven repository.
- **Rule counts:** `detekt --generate-config` for each version, `StandardRuleSetProvider.kt` at the ktlint 2.0.0 tag, and `lint --show` for Android Lint.
- **Defaults and behavior:** read in the source at the release tag, or in the vendor's page.
- **"Run"** means that a sample went through the installed tool on 2026-12-30. Everything else was read.

## Coverage limits

- No Android application was built or run on a device. Platform behavior comes from Google's pages.
- ktlint 2.0.0 was not measured: its native macOS arm64 executable printed its version, and stopped with a `NullPointerException` when it linted a file. Its rules were counted in source.
- No server benchmark was run.
- Kotlin Multiplatform, Kotlin/Native, Kotlin/Wasm and Gradle plugin development are outside this snapshot.
