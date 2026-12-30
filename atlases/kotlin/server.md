# Kotlin on the server

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md).

## Frameworks

| | [Ktor](https://github.com/ktorio/ktor) | [Spring Boot](https://github.com/spring-projects/spring-boot) |
| --- | --- | --- |
| Version (date) | 3.6.3 (2026-12-17) | 4.2.1 (2026-12-18), on Spring Framework 7.1.1 |
| Older lines released the same week | 3.5.4, 3.4.5, 3.3.5, 3.2.5, 3.1.5 | 4.1.4, 4.0.11 |
| License | Apache-2.0 | Apache-2.0 |
| Stars | 14,632 | 82,154 |
| Handlers | `suspend` functions | Blocking or `suspend` functions ([Kotlin support](https://docs.spring.io/spring-boot/reference/features/kotlin.html)) |
| Graceful shutdown | [`shutdownGracePeriod`](https://github.com/ktorio/ktor/blob/3.6.3/ktor-server/ktor-server-core/common/src/io/ktor/server/engine/ApplicationEngine.kt#L61-L68) 1 s, `shutdownTimeout` 5 s | [On by default](https://docs.spring.io/spring-boot/reference/web/graceful-shutdown.html) for Jetty, Reactor Netty and Tomcat. `spring.lifecycle.timeout-per-shutdown-phase` sets the time |

- Ktor's server runs on Netty, Jetty, Tomcat or its own CIO engine ([engines](https://ktor.io/docs/server-engines.html)).
- Ktor's client has no request, connect or socket timeout of its own until the `HttpTimeout` plugin is installed and given values ([timeouts](https://ktor.io/docs/client-timeout.html)).
- Spring marks nullability with JSpecify annotations. The Kotlin compiler enforces them since Kotlin 2.1 (same Kotlin page).

## Libraries

| Library | Version (date) | License | Stars |
| --- | --- | --- | ---: |
| [kotlinx.coroutines](https://github.com/Kotlin/kotlinx.coroutines) | 1.11.0 (2026-05-08) | Apache-2.0 | 13,840 |
| [kotlinx.serialization](https://github.com/Kotlin/kotlinx.serialization) | 1.13.0 (2026-11-11) | Apache-2.0 | 5,963 |
| [Exposed](https://github.com/JetBrains/Exposed) | 1.6.2 (2026-12-14) | Apache-2.0 | 9,303 |
| [jOOQ](https://github.com/jOOQ/jOOQ) | 3.21.10 (2026-11-17) | Apache-2.0 or commercial | 6,857 |
| [SQLDelight](https://github.com/sqldelight/sqldelight) | 2.4.1 (2026-10-06) | Apache-2.0 | 6,906 |
| [kotlin-logging](https://github.com/oshai/kotlin-logging) | 8.0.7 (2026-11-10) | Apache-2.0 | 3,109 |
| [Logback](https://github.com/qos-ch/logback) | 1.6.10 (2026-12-17) | EPL-2.0 or LGPL-2.1 | 3,243 |
| [Clikt](https://github.com/ajalt/clikt) (command lines) | 5.2.1 (2026-11-18) | Apache-2.0 | 3,030 |
| [Kotest](https://github.com/kotest/kotest) | 6.3.0 (2026-12-18) | Apache-2.0 | 4,798 |

Newest stable version on Maven Central: JUnit Jupiter 6.1.3, MockK 1.14.13, Turbine 1.2.1, Kover 0.9.11, OkHttp 5.5.1, Retrofit 3.0.0, HikariCP 7.1.0, PostgreSQL JDBC 42.7.15 and `r2dbc-postgresql` 1.1.4.RELEASE.

## Databases

- **Exposed** has two drivers. `suspendTransaction()` of `exposed-r2dbc` doesn't block. The JDBC function with the same name "performs blocking JDBC calls on the caller's dispatcher" ([transactions](https://www.jetbrains.com/help/exposed/transactions.html)).
- **jOOQ**'s open-source edition supports the open-source databases in their latest versions. Commercial databases and older versions need a paid edition ([editions](https://www.jooq.org/download/)).
- **SQLDelight** generates typed Kotlin from `.sq` files, and checks their SQL at compile time ([README](https://github.com/sqldelight/sqldelight#readme)).

| Client | Default limits |
| --- | --- |
| HikariCP 7.1.0 ([README](https://github.com/brettwooldridge/HikariCP/blob/HikariCP-7.1.0/README.md)) | `connectionTimeout` 30 s, `maximumPoolSize` 10, `maxLifetime` 30 min, `leakDetectionThreshold` 0 (off) |
| OkHttp 5.5.1 ([source](https://github.com/square/okhttp/blob/parent-5.5.1/okhttp/src/commonJvmAndroid/kotlin/okhttp3/OkHttpClient.kt#L599-L619)) | Connect, read and write 10 s each. `callTimeout` 0, so a whole call has no limit. It follows redirects |

## Serialization

- The `Json` of kotlinx.serialization rejects an unknown key by default. `ignoreUnknownKeys = true` accepts it ([source](https://github.com/Kotlin/kotlinx.serialization/blob/v1.13.0/formats/json/commonMain/src/kotlinx/serialization/json/JsonConfiguration.kt#L21)).

## Coroutine mistakes

| Mistake | What the documentation says |
| --- | --- |
| [`GlobalScope`](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines/-global-scope/) | "it is impossible to cancel all coroutines launched in it". It carries `@DelicateCoroutinesApi`, so its use gives a compiler warning without an opt-in. |
| [`runBlocking`](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines/run-blocking.html) in a `suspend` function | "redundant", and it blocks the thread, which can lead to thread starvation |
| Catching [`CancellationException`](https://github.com/Kotlin/kotlinx.coroutines/blob/1.11.0/docs/topics/cancellation-and-timeouts.md) and not rethrowing it | It "can break the cancellation propagation". `catch (e: Exception)` and `runCatching` both catch it. |
| Blocking JDBC on [`Dispatchers.Default`](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines/-dispatchers/-default.html) | That pool has as many threads as CPU cores, and at least two |

- [`Dispatchers.IO`](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines/-dispatchers/-i-o.html) runs 64 threads, or as many as there are cores when that is more. `Dispatchers.IO.limitedParallelism(n)` isn't held to that limit.
- What detekt reports of these is in [toolchain.md](toolchain.md#what-detekt-reports).
