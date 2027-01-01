# Kotlin kit

Targets Kotlin `2.5.0`, JDK `25` (`25.0.5.1+2`, default bytecode target `JVM_21`), Gradle `9.9.4`, Android Gradle Plugin `9.5.3` (`lint-checks 32.5.3`), detekt `2.0.0-alpha.8` (K2 / Analysis API), ktlint `2.0.0` (`io.github.ktlint.core`), Opengrep `v2.3.0`, and OSV-Scanner `v2.8.1`.

| Path | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml) | Pinned Kotlin, JDK, Gradle, AGP, detekt (with explicit `2.0.0` GA upgrade trigger), ktlint, Opengrep, and OSV-Scanner versions. |
| [`detekt.yaml`](detekt.yaml) | All 238 built-in rules of detekt `2.0.0-alpha.8` across all 10 rule sets decided explicitly with one-sentence reasons. |
| [`android-lint.yaml`](android-lint.yaml) | 31 Android Lint (`AGP 9.5.3` / `lint-checks 32.5.3`) security, correctness, and lifecycle issue IDs rendered into `lint.xml` for `mobile` and `native-module` only. |
| [`picks.yaml`](picks.yaml) | One pick per job, rendering detekt `ForbiddenImport` and `ForbiddenMethodCall` bans per profile. |
| [`checks.yaml`](checks.yaml) | The kit's 6 Opengrep security and reliability checks with severities and rationales. |
| [`LINTERS.md`](LINTERS.md) | Generated decision table for every detekt rule, Android Lint issue, compiler flag, and Opengrep check. |
| [`STACK.md`](STACK.md) | Generated toolchain pin table and one-pick-per-job bans. |
| [`opengrep/request-input.yaml`](opengrep/request-input.yaml) | Opengrep `2.3.0` taint and pattern rules for SQL injection, OS command injection, SSRF, path traversal, TLS verification off, and unbounded HTTP clients. |
| [`analyzers/`](analyzers/README.md) | Standalone Kotlin `2.5.0` PSI analyzer (`coding-kit-kotlin`): 34 rules (14 core + 16 server + 4 mobile/native-module), `write-needs-where` off by default, [a page for each](analyzers/docs/README.md). |
| `profiles/{service,mobile,native-module,library,cli}/` | Generated `detekt.yml`, `.editorconfig`, `compiler.gradle.kts`, and (`mobile`/`native-module` only) `lint.xml`. |
| [`RULES.md`](RULES.md) | Severity, rationale, bad code, and good code for each Opengrep check, verified by `docs_test.go`. |
| [`templates/`](templates/Makefile) | Copy-and-adapt `Makefile`, `.editorconfig`, and Gradle version catalog / build starter snippets. |
| [`scripts/install-jdk-kotlin.sh`](scripts/install-jdk-kotlin.sh) | SHA-256-verified installer for Adoptium Temurin JDK 25, Kotlin `2.5.0`, Gradle `9.9.4`, detekt `2.0.0-alpha.8`, and ktlint `2.0.0`. |

## One owner per finding

Each layer has a clear primary owner (with two intentional defense-in-depth overlaps on Android documented below):

1. **Compiler (`kotlinc 2.5.0`):** `allWarningsAsErrors = true` (`-Werror`), **`-Xreturn-value-checker=full`** (stable in Kotlin `2.5.0` — owns `check-answer` natively, so neither detekt `IgnoredReturnValue` nor a custom analyzer rule duplicates it), `-Xconsistent-data-class-copy-visibility`, `-Xjsr305=strict`, and `explicitApi()` in `library`.
2. **`ktlint 2.0.0` (`io.github.ktlint.core`):** Formatting and identifier naming style only (`.editorconfig`). `detekt-rules-ktlint-wrapper` is never enabled.
3. **`detekt 2.0.0-alpha.8`:** Coroutines (`GlobalCoroutineUsage`, `SuspendFunSwallowedCancellation`, `SleepInsteadOfDelay`, `InjectDispatcher`), exceptions, potential bugs (`UnsafeCallOnNullableType`, `UnsafeCast`, `HasPlatformType`, `ExitOutsideMain`), performance, stdlib misuse (`MissingUseCall`), and one-pick-per-job bans (`ForbiddenImport`, `ForbiddenMethodCall`, `ForbiddenSuppress`). Always run with full type resolution (`./gradlew detektMain`, or CLI `--analysis-mode=full --classpath ...`) so type-resolved rules fire. Noisy style rules (`MagicNumber`, `MaxLineLength`, `ReturnCount`, `WildcardImport`, `TooManyFunctions`, `ComplexCondition`, `ForbiddenComment`) stay off.
4. **Android Lint (`AGP 9.5.3`, headless on Linux):** `mobile` and `native-module` only (`lint.xml`). Owns Android manifest, `network_security_config.xml`, backup rules (`DataExtractionRules`, `FullBackupContent`), TLS trust managers/hostname verifiers across Java/Kotlin/XML, `WebView`, exported components, `PendingIntent`, `StaticFieldLeak`, `NewApi`, `MissingPermission`, and `Recycle`.
5. **Opengrep `v2.3.0` (`opengrep/request-input.yaml`):** 6 intrafile taint/pattern rules for request-derived SQL, shell, URL, path, TLS disablement, and unbounded HTTP clients.
6. **Custom Kotlin PSI analyzer (`coding-kit-kotlin`):** 30 cross-kit invariant rules (`write-needs-where` is off by default) + 4 Android/React Native bridge rules + locked `@Suppress` enforcement (blocking `@Suppress("all")`, rule-set names, and every `"detekt:<set>:<Rule>"` form) + fail-closed syntax error reporting, parsed directly via `kotlin-compiler-embeddable:2.5.0` with zero Gradle dependency at scan time.

**Documented Android boundaries:**
- **`tls-verify` (Opengrep) vs `TrustAllX509TrustManager`/`BadHostnameVerifier` (Android Lint):** Opengrep's `tls-verify` runs in all profiles (including JVM `service`, `library`, `cli`, and standalone scans without Gradle/Android SDK). In `mobile` and `native-module`, Android Lint additionally inspects bytecode, Java dependencies, and `network_security_config.xml` (`InsecureBaseConfiguration`).
- **`native-bridge-activity-leak` (`coding-kit-kotlin`) vs `StaticFieldLeak` (Android Lint):** Android Lint checks Android `Context`/`View` static fields during `./gradlew lint`; `coding-kit-kotlin` runs without Gradle/Android SDK and specifically catches React Native/Expo/Nitro bridge references (`ReactApplicationContext`, `ReactContext`, `ReactContextBaseJavaModule`, `AppContext`, `Activity`/`View` subclasses, and mutable collections) stored in `companion object` or `object` singletons.

## Profiles

| Profile | Key enforcement differences |
| --- | --- |
| [`service`](profiles/service/detekt.yml) | Ktor/Spring/Exposed/SQLDelight server rules, `ExitOutsideMain`, bans `println`/`System.out` and raw JDBC `Statement`, 29 of the 30 invariant analyzer rules (`write-needs-where` is off by default) + 6 Opengrep rules. |
| [`mobile`](profiles/mobile/detekt.yml) | Android Jetpack Compose + Coroutines + Room + Android Lint [`lint.xml`](profiles/mobile/lint.xml), `InjectDispatcher`, bans `java.util.Date`/`SimpleDateFormat`/`println`/`androidx.security.crypto.*`, `mobile-insecure-storage`, `android-runblocking-on-main`, and a Room/SQLDelight SQL check (`select-columns`). |
| [`native-module`](profiles/native-module/detekt.yml) | Expo Modules / Nitro Modules / React Native TurboModules: Android library [`lint.xml`](profiles/native-module/lint.xml), strict `HasPlatformType`/`UnsafeCast` at JNI/JSI/`ReadableMap` boundaries, bans deprecated `TurboReactPackage`/`getCurrentActivity()`, `native-bridge-sync-blocking`, `native-bridge-activity-leak`, `mobile-insecure-storage`, `android-runblocking-on-main`, and CI codegen drift verification (`CODEGEN_CMD` + `git status --porcelain -- android/generated`). |
| [`library`](profiles/library/detekt.yml) | `explicitApi()` strict mode, `UndocumentedPublic*` KDoc checks, `ExitOutsideMain`, bans `println`/`GlobalScope`, 14 core analyzer rules. |
| [`cli`](profiles/cli/detekt.yml) | Allows `println`, `exitProcess`, and `http://127.0.0.1` loopback calls; 14 core analyzer rules. |

## Quick start

1. **Install the pinned toolchain and companion CLIs:**

   ```sh
   sh kits/kotlin/scripts/install-jdk-kotlin.sh
   sh kits/repo/tools/macos.sh   # or: sh kits/repo/tools/ubuntu.sh
   ```

2. **Copy a profile** (`service`, `mobile`, `native-module`, `library`, or `cli`) into your repository root:

   ```sh
   mkdir -p config/detekt gradle opengrep
   cp kits/kotlin/profiles/service/detekt.yml config/detekt/detekt.yml
   cp kits/kotlin/profiles/service/.editorconfig .editorconfig
   cp kits/kotlin/profiles/service/compiler.gradle.kts gradle/compiler.gradle.kts
   cp kits/kotlin/opengrep/request-input.yaml opengrep/request-input.yaml
   cp kits/repo/betterleaks.toml .betterleaks.toml
   ```

   For `mobile` or `native-module`, also copy `lint.xml`:

   ```sh
   cp kits/kotlin/profiles/mobile/lint.xml lint.xml
   ```

3. **Download the analyzers,** one JAR, into the folder where the `Makefile` looks for it, and check it. To build it from a commit, see [`analyzers/`](analyzers/README.md#install-and-run).

   ```sh
   gh release download kits/kotlin/analyzers/v0.6.0 --repo WolfieLeader/coding-kit --dir tools
   (cd tools && shasum -a 256 --check SHA256SUMS)
   java -jar tools/coding-kit-kotlin-0.6.0.jar --profile service .
   ```

4. **Copy the verification `Makefile`** and run `make verify` (offline) or `make full` (with coverage and OSV-Scanner on `gradle.lockfile` / `gradle/verification-metadata.xml`):

   ```sh
   cp kits/kotlin/templates/Makefile Makefile
   make verify
   ```

## What each Opengrep check catches

[RULES.md](RULES.md) shows bad and good code for each.

| Check | [Severity](../README.md#severity) | Fails on | Write instead |
| --- | --- | --- | --- |
| [`sql-text`](RULES.md#sql-text) | 🔴 Critical | String interpolation, `+`, or `StringBuilder` flowing into JDBC, Spring `JdbcTemplate`, Exposed `exec`, or Room `RoomRawQuery` | Static SQL literal with `?`/`:name` parameters, Exposed DSL, SQLDelight, or Room `@Query` |
| [`shell-text`](RULES.md#shell-text) | 🔴 Critical | Dynamic string passed to `ProcessBuilder("sh", "-c", ...)` or `Runtime.getRuntime().exec(cmd)` | `ProcessBuilder("program", "--", value)` with no shell |
| [`outbound-url`](RULES.md#outbound-url) | 🟠 High | Ktor/Spring request parameters or headers flowing into Ktor `HttpClient`, OkHttp `Request.Builder().url`, JDK `HttpRequest`, or `URL` | Fixed origin (`"https://api.example.com/orders/$id"`) or `URI(url).host` allowlist check |
| [`file-path`](RULES.md#file-path) | 🟠 High | Ktor/Spring request parameters reaching `File`, `FileInputStream`, `FileOutputStream`, or `Files.*` | `File(name).name` / `Path.of(name).fileName` or `canonicalFile.startsWith(root)` |
| [`tls-verify`](RULES.md#tls-verify) | 🔴 Critical | Always-true `HostnameVerifier`, empty `X509TrustManager.checkServerTrusted`, `InsecureTrustManagerFactory.INSTANCE`, or `NoopHostnameVerifier` | Standard `TrustManagerFactory` / custom CA `KeyStore` and default hostname verification |
| [`outbound-deadline`](RULES.md#outbound-deadline) | 🟠 High | `OkHttpClient()`, `OkHttpClient.Builder().build()` without `callTimeout` (or `connectTimeout` + `readTimeout`), Ktor `HttpClient` without `install(HttpTimeout)`, or `java.net.http.HttpClient.newHttpClient()` | Explicit `callTimeout(...)`, `install(HttpTimeout)`, or `connectTimeout(...)` |

## Change the kit

1. Edit `decisions.yaml`, `detekt.yaml`, `android-lint.yaml`, `picks.yaml`, or `checks.yaml`.
2. Run `go run ./kits/kotlin/cmd/render` to regenerate all 5 profiles, `LINTERS.md`, and `STACK.md`.
3. Run `go test -count=1 ./kits/kotlin/...` and `(cd kits/kotlin/analyzers && gradle test jacocoTestReport jacocoTestCoverageVerification)`.

## Known limits

- **detekt `2.0.0-alpha.8`:** First release built against Kotlin `2.5.0` and Gradle `9.9.4` (K2 / Analysis API). Upgrade to `dev.detekt` `2.0.0` GA as soon as stable is published on Maven Central and passes type-resolution verification.
- **ktlint `2.0.0` native binary on macOS arm64:** As recorded in the Kotlin atlas, ktlint `2.0.0`'s native macOS arm64 binary failed with a `NullPointerException`; `install-jdk-kotlin.sh` installs the cross-platform JVM `ktlint` executable JAR, which runs reliably on JDK 21 and JDK 25.
- **Android Lint `9.5.3` IDs:** AGP `9.5.3` (`lint-checks 32.5.3`) replaced legacy `AllowBackup` with `DataExtractionRules` and `FullBackupContent`, validates cleartext traffic config via `InsecureBaseConfiguration`, and enforces WebView file-access defaults on API 30+ (deprecated `WebSettings.setAllowFileAccess*` setters are banned via detekt `ForbiddenMethodCall` in `mobile` and `native-module`).
- **Release distribution:** `coding-kit-kotlin` ships as one JAR in a GitHub Release (`kits/kotlin/analyzers/vX.Y.Z`), and not on Maven Central until Sonatype Central Portal supports OpenID Connect Trusted Publishing.
- **Supply-chain lockfiles:** `gradle/libs.versions.toml` is not read by OSV-Scanner; enable Gradle `dependencyLocking` (`gradle.lockfile`) and `gradle/verification-metadata.xml` (`sha256`) so OSV-Scanner audits resolved coordinates offline.
