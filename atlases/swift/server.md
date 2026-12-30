# Swift on the server

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md).

## Frameworks

| | [Hummingbird](https://github.com/hummingbird-project/hummingbird) | [Vapor 4](https://github.com/vapor/vapor) | Vapor 5 beta |
| --- | --- | --- | --- |
| Version (date) | 2.30.0 (2026-12-24) | 4.122.4 (2026-11-17) | 5.0.0-beta.7 (2026-12-17) |
| License | Apache-2.0 | MIT | MIT |
| Stars | 1,933 | 26,227 (one repository) | 26,227 (one repository) |
| `swift-tools-version` | [6.2](https://github.com/hummingbird-project/hummingbird/blob/2.30.0/Package.swift) | [6.0](https://github.com/vapor/vapor/blob/4.122.4/Package.swift) | [6.4](https://github.com/vapor/vapor/blob/5.0.0-beta.7/Package.swift) |
| Uses `swift-http-types` | yes | no | yes |
| Uses Swift Service Lifecycle | yes | no | yes |
| Default body limit | [2 MiB](https://github.com/hummingbird-project/hummingbird/blob/2.30.0/Sources/Hummingbird/Server/RequestContext.swift#L96) for `maxUploadSize` | [16 KB](https://github.com/vapor/vapor/blob/4.122.4/Sources/Vapor/Routing/Routes.swift#L51) | [16 KB](https://github.com/vapor/vapor/blob/5.0.0-beta.7/Sources/Vapor/Routing/Routes.swift#L7) |

- GitHub marks Vapor's beta as the repository's latest release.
- Hummingbird's HTTP/1 channel has [`idleTimeout: TimeAmount? = nil`](https://github.com/hummingbird-project/hummingbird/blob/2.30.0/Sources/HummingbirdCore/Server/HTTP/HTTP1Channel.swift#L46): an idle connection has no limit unless the application sets one.
- Hummingbird compiles with `.strictMemorySafety()`, and has two package traits: `ConfigurationSupport` and `FullFoundation`.
- Hummingbird's `runService` stops gracefully on [`SIGTERM` and `SIGINT`](https://github.com/hummingbird-project/hummingbird/blob/2.30.0/Sources/Hummingbird/Application.swift#L161). Vapor 4 handles the same two signals in its [`serve` command](https://github.com/vapor/vapor/blob/4.122.4/Sources/Vapor/Commands/ServeCommand.swift).

## Shared packages

| Package | Version (date) | Stars |
| --- | --- | ---: |
| [swift-nio](https://github.com/apple/swift-nio) | 2.106.1 (2026-12-16) | 8,576 |
| [swift-service-lifecycle](https://github.com/swift-server/swift-service-lifecycle) | 2.13.0 (2026-10-14) | 549 |
| [swift-http-types](https://github.com/apple/swift-http-types) | 1.9.0 (2026-12-16) | 1,044 |
| [async-http-client](https://github.com/swift-server/async-http-client) | 1.37.1 (2026-11-23) | 1,091 |
| [swift-log](https://github.com/apple/swift-log) | 1.18.0 (2026-12-09) | 4,064 |
| [swift-metrics](https://github.com/apple/swift-metrics) | 2.13.1 (2026-11-17) | 800 |

All six are Apache-2.0.

## Event loops

- SwiftNIO runs all code of a `ChannelPipeline` on the thread of its `EventLoop`. Its README says that channel handlers "**must not** call blocking code without dispatching it to a background thread" ([README](https://github.com/apple/swift-nio/blob/2.106.1/README.md)).
- When a handler blocks, every channel on that event loop waits until the call ends (same page).

## Shutdown

- `ServiceGroup` runs services together, and takes `gracefulShutdownSignals` and `cancellationSignals`. Both are empty by default ([source](https://github.com/swift-server/swift-service-lifecycle/blob/2.13.0/Sources/ServiceLifecycle/ServiceGroupConfiguration.swift)).
- `maximumGracefulShutdownDuration` is `nil` by default, which means no limit. After that time the group cancels its tasks (same file).

## PostgreSQL

| Package | Version (date) | License |
| --- | --- | --- |
| [postgres-nio](https://github.com/vapor/postgres-nio) | 1.33.3 (2026-11-07) | MIT |
| [fluent](https://github.com/vapor/fluent) | 4.13.0 (2025-09-25) | MIT |
| [fluent-kit](https://github.com/vapor/fluent-kit) | 1.57.0 (2026-07-02) | MIT |
| [fluent-postgres-driver](https://github.com/vapor/fluent-postgres-driver) | 2.14.1 (2026-11-10) | MIT |

- `PostgresQuery` takes a string literal, and its interpolations become bind parameters. `init(unsafeSQL:binds:)` takes a plain `String` ([source](https://github.com/vapor/postgres-nio/blob/1.33.3/Sources/PostgresNIO/New/PostgresQuery.swift)).
- `PostgresClient` defaults ([source](https://github.com/vapor/postgres-nio/blob/1.33.3/Sources/PostgresNIO/Pool/PostgresClient.swift)): 10 s to connect, 20 connections at most, 60 s until an idle connection closes, and `tls = .prefer(...)`. `.prefer` continues without TLS when the server doesn't offer it, and `.require` doesn't.

## Images

| Image | Compressed size, `amd64` |
| --- | ---: |
| [`swift:6.4.4`](https://hub.docker.com/_/swift) | 1,251 MiB |
| `swift:6.4.4-slim` | 98 MiB |

- Run: `swift:6.4.4-slim` is Ubuntu 26.04.1, starts as root, and has `bash` and `apt-get`.
- The tags cover Ubuntu (`jammy`, `noble`, `resolute`), Debian (`bookworm`, `trixie`), Amazon Linux 2023 and Red Hat UBI 9 and 10. None of the listed tags is distroless.
- An executable from the [Static Linux SDK](https://www.swift.org/documentation/articles/static-linux-getting-started.html) has "no external dependencies at all (not even the C library)".
