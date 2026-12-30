# Kotlin toolchain

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md).

## Versions

| Tool | Version (date) | License | Stars |
| --- | --- | --- | ---: |
| [Kotlin](https://github.com/JetBrains/kotlin/releases) | 2.5.0 (2026-12-02) | Apache-2.0 | 53,708 |
| [Gradle](https://github.com/gradle/gradle/releases) | 9.9.4 (2026-12-10) | Apache-2.0 | 18,994 |
| [Android Gradle plugin](https://developer.android.com/build/releases/gradle-plugin) | 9.5.3 | Apache-2.0 | – |
| [detekt](https://github.com/detekt/detekt/releases) | 1.23.8 (2025-02-21), 2.0.0-alpha.8 (2026-12-11) | Apache-2.0 | 7,154 |
| [ktlint](https://github.com/ktlint/ktlint/releases) | 2.0.0 (2026-12-07) | MIT | 6,809 |
| [KSP](https://github.com/google/ksp/releases) | 2.3.16 (2026-12-16) | Apache-2.0 | – |

- Kotlin 2.5.20 has a beta (2026-12-22), and is planned for March 2027 ([releases](https://kotlinlang.org/docs/releases.html)).
- Kotlin 2.5.0 makes the unused return value checker stable, and name-based destructuring in its "only-syntax" mode. The checker is on by default, in check mode ([what's new](https://kotlinlang.org/docs/whatsnew25.html)).

## Gradle

- **Version catalog:** Gradle imports `gradle/libs.versions.toml` by itself. It has versions, libraries, bundles and plugins ([docs](https://docs.gradle.org/9.9.4/userguide/version_catalogs.html)). A catalog states what a build asks for: "Gradle may still select different versions due to dependency graph conflicts".
- **Lock file:** `dependencyLocking { lockAllConfigurations() }` and `--write-locks` write `gradle.lockfile`, which holds the versions and no hashes ([docs](https://docs.gradle.org/9.9.4/userguide/dependency_locking.html)).
- **Verification:** `gradle/verification-metadata.xml` holds checksums, trusted PGP keys, or both ([docs](https://docs.gradle.org/9.9.4/userguide/securing_dependencies.html)). `trusted-key` takes the full 40-character fingerprint.
- Run: `gradle --write-verification-metadata sha256 help` wrote the file with `verify-metadata` on and `verify-signatures` off. After a checksum was changed, `compileJava` failed with "Dependency verification failed" and exit code 1.
- **Wrapper:** `distributionSha256Sum` in `gradle-wrapper.properties` checks the downloaded Gradle ([docs](https://docs.gradle.org/9.9.4/userguide/best_practices_security.html)).

## detekt

| Rule set | 1.23.8: rules / active | 2.0.0-alpha.8: rules / active |
| --- | ---: | ---: |
| `comments` | 10 / 0 | 10 / 0 |
| `complexity` | 15 / 7 | 13 / 7 |
| `coroutines` | 7 / 4 | 10 / 4 |
| `empty-blocks` | 15 / 15 | 15 / 15 |
| `exceptions` | 14 / 11 | 15 / 13 |
| `naming` | 21 / 13 | 21 / 13 |
| `performance` | 6 / 4 | 6 / 2 |
| `potential-bugs` | 35 / 21 | 34 / 18 |
| `standard-library` | – | 33 / 19 |
| `style` | 87 / 41 | 81 / 38 |
| Total | 210 / 116 | 238 / 129 |

| | 1.23.8 | 2.0.0-alpha.8 |
| --- | --- | --- |
| Built with Kotlin | 2.0.21 | 2.5.0 |
| Built with Gradle, Android Gradle plugin | 8.12.1, 8.8.1 | 9.9.4, 9.5.3 |
| Group ID | `io.gitlab.arturbosch.detekt` | `dev.detekt` |

- Both rows come from the [compatibility table](https://detekt.dev/docs/introduction/compatibility/). Version 2 exists only as pre-releases.
- "If you're running detekt without type resolution, all the rules that require type resolution will not run" ([type resolution](https://detekt.dev/docs/gettingstarted/type-resolution/)).

### What detekt reports

Run on one file with five mistakes. "Off" in alpha.8's defaults: `GlobalCoroutineUsage` and `SuspendFunSwallowedCancellation`. Every rule below was turned on, and the classpath held the Kotlin and coroutines libraries.

| Mistake | 1.23.8, Kotlin 2.0.21 libraries | 1.23.8, Kotlin 2.5.0 libraries | 2.0.0-alpha.8, Kotlin 2.5.0 libraries |
| --- | --- | --- | --- |
| `GlobalScope.launch` | reported | reported | reported |
| `catch (e: Exception)` around a suspending call | no | no | reported |
| `runCatching` around a suspending call | reported | no | reported |
| `Thread.sleep` in a `suspend` function | no | no | reported |
| `runBlocking` in a `suspend` function | no | no | no |

- With no classpath, both versions report only `GlobalScope.launch`.
- With `--all-rules` and the Kotlin 2.5.0 libraries, 1.23.8 also reported `RedundantSuspendModifier` on functions that call `delay`, which is wrong.
- Both versions parsed context parameters, guard conditions, multi-dollar strings and explicit backing fields.

## ktlint

- Version 2.0.0 moved from `com.pinterest.ktlint` to `io.github.ktlint.core`. Its [changelog](https://github.com/ktlint/ktlint/blob/2.0.0/CHANGELOG.md) says that Pinterest no longer maintains it. The last version under the old name is 1.8.0.
- It parses with the Kotlin Analysis API in place of the embedded compiler, and publishes native executables next to the JAR (same page).
- Its rules cover layout and naming ([standard rules](https://ktlint.github.io/ktlint/latest/rules/standard/)).

## Android Lint

Run, version 9.5.3 (`lint` 32.5.3), `--show` with no project:

| Category | Issues |
| --- | ---: |
| Correctness | 313 |
| Security | 63 |
| Performance | 47 |
| Usability | 46 |
| Lint implementation | 13 |
| Internationalization | 11 |
| Accessibility | 8 |
| Compliance | 7 |
| Interoperability | 5 |
| Productivity | 3 |
| Testing | 1 |

- By severity: 44 Fatal, 159 Error, 309 Warning, 5 Hint.
- 45 of the 517 are off by default, 3 of them in Security.
- A library can carry its own checks in its AAR, through `lintPublish` ([API guide](https://googlesamples.github.io/android-custom-lint-rules/api-guide.html)). This count has none of those.
- The issue for each Android mistake is in [mobile.md](mobile.md).

## Opengrep and OSV-Scanner

- Opengrep 2.2.0 lists Kotlin among its languages. Run: a taint rule followed a string into interpolated SQL inside one function, and through a helper function in the same file with `--taint-intrafile`. The pattern `GlobalScope.launch { ... }` matched.
- Run: Opengrep parsed the same modern syntax as detekt with no error.

| File | OSV-Scanner 2.8.1, run |
| --- | --- |
| `gradle.lockfile` | read: 8 advisories for `log4j-core` 2.14.1 |
| `gradle/verification-metadata.xml` | read: the same 8 |
| `gradle/libs.versions.toml` | not read: "No package sources found" |

## Ways to write a custom rule

| Way | Sees | Runs in | Distribution |
| --- | --- | --- | --- |
| [detekt rule set](https://detekt.dev/docs/introduction/extensions/) | Syntax tree (PSI), and types when type resolution is on | detekt, through `detektPlugins` in Gradle or `--plugins` in the CLI | A JAR on Maven Central |
| [Android Lint check](https://googlesamples.github.io/android-custom-lint-rules/api-guide.html) | Kotlin and Java through UAST, with types, plus XML and the manifest | Android Lint | A JAR or an AAR, `lintChecks` or `lintPublish` |
| [Compiler plugin](https://kotlinlang.org/docs/custom-compiler-plugins.html) | The compiler's own tree, with types | `kotlinc` | A JAR for one compiler version: the API "is unstable and introduces breaking changes in every release" |
| [tree-sitter-kotlin](https://github.com/tree-sitter-grammars/tree-sitter-kotlin) 1.2.0 (2026-12-29) | Syntax only | Any program | Any |

- detekt finds a rule set through a service file: `META-INF/services/dev.detekt.api.RuleSetProvider` in version 2.

## Registries

- **Maven Central** takes uploads through the Central Portal with a user token that can expire ([token](https://central.sonatype.org/publish/generate-portal-token/)). The older OSSRH service [ended](https://central.sonatype.org/news/20250326_ossrh_sunset/) on 2025-06-30.
- It requires a POM, checksums, a GPG signature for each file, and JARs with sources and Javadoc ([requirements](https://central.sonatype.org/publish/requirements/)).
- **The Gradle Plugin Portal** takes an API key and secret, and puts a new plugin through an approval process ([docs](https://docs.gradle.org/9.9.4/userguide/publishing_gradle_plugins.html)).
- The linked pages of both describe tokens and keys, and no OpenID Connect publishing.
