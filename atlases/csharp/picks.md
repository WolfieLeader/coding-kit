# Libraries for each job

What does each common job in a .NET service, as of 2026-12-30. Snapshot basis and method: [README.md](README.md). Downloads are the total for all versions.

## HTTP servers

- ASP.NET Core ships with .NET, so its version is 11.0.1. [Minimal APIs](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis?view=aspnetcore-11.0) map a route to a function, and MVC maps one to a method of a controller class.
- [Microsoft.AspNetCore.OpenApi](https://www.nuget.org/packages/Microsoft.AspNetCore.OpenApi) 11.0.1 writes an OpenAPI document from the endpoints.

| Default of Kestrel and the host, printed by a program on 11.0.1 | Value |
| --- | --- |
| `RequestHeadersTimeout` | 30 s |
| `KeepAliveTimeout` | 130 s |
| `MaxRequestBodySize` | 30,000,000 bytes |
| `MaxRequestHeadersTotalSize` | 32,768 bytes |
| `MinRequestBodyDataRate` | 240 bytes per second |
| `MaxConcurrentConnections` | no limit |
| `HostOptions.ShutdownTimeout` | 30 s |

## HTTP clients

| Package | Version (published) | License | Downloads |
| --- | --- | --- | ---: |
| [Microsoft.Extensions.Http.Resilience](https://www.nuget.org/packages/Microsoft.Extensions.Http.Resilience) | 11.1.0 (2026-12-08) | MIT | 242,419,518 |
| [Polly.Core](https://www.nuget.org/packages/Polly.Core) | 8.9.1 (2026-11-07) | BSD-3-Clause | 890,046,060 |

| Default, printed by a program on 11.0.1 | Value |
| --- | --- |
| `HttpClient.Timeout` | 100 s |
| `HttpClient.MaxResponseContentBufferSize` | 2,147,483,647 bytes |
| `SocketsHttpHandler.ConnectTimeout` | no limit |
| `SocketsHttpHandler.PooledConnectionLifetime` | no limit |
| `SocketsHttpHandler.PooledConnectionIdleTimeout` | 1 minute |
| `SocketsHttpHandler.AllowAutoRedirect` | `true`, 50 redirects at most |

- `HttpClient` looks a name up only when it opens a connection, so a pooled connection keeps the old address. A `PooledConnectionLifetime`, or clients from `IHttpClientFactory`, limits that ([guidelines](https://learn.microsoft.com/en-us/dotnet/fundamentals/networking/http/httpclient-guidelines)).
- `AddStandardResilienceHandler` has these defaults, printed by a program: 30 s in total, 10 s for each attempt, 3 retries from 2 s with exponential backoff and jitter, 1,000 concurrent requests, and a circuit breaker that opens for 5 s at a failure ratio of 0.1 over 30 s.
- That handler retries every HTTP method, `POST` included. `options.Retry.DisableForUnsafeHttpMethods()` turns it off for the unsafe ones ([docs](https://learn.microsoft.com/en-us/dotnet/core/resilience/http-resilience)).

## Databases

| Package | Version (published) | License | Downloads |
| --- | --- | --- | ---: |
| [Microsoft.EntityFrameworkCore](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore) | 11.0.1 (2026-12-08) | MIT | 2,942,203,294 |
| [Dapper](https://www.nuget.org/packages/Dapper) | 2.1.100 (2026-11-20) | Apache-2.0 | 886,883,921 |
| [Dapper.AOT](https://www.nuget.org/packages/Dapper.AOT) | 1.1.0 (2026-09-11) | Apache-2.0 | 11,703,374 |
| [Npgsql](https://www.nuget.org/packages/Npgsql) | 11.0.0 (2026-11-20) | PostgreSQL | 1,236,949,049 |

- EF Core tracks entities, writes SQL from LINQ and has migrations. Dapper maps the rows of a query that the caller wrote to objects.
- In EF Core, `FromSql` and `FromSqlInterpolated` make a parameter of each interpolated value. `FromSqlRaw` takes a string, and "can be vulnerable to SQL injection attacks, if improperly used" ([docs](https://learn.microsoft.com/en-us/ef/core/querying/sql-queries)).
- The rules that report SQL from a concatenated string are in [analyzers.md](analyzers.md#what-each-package-reports).

## JSON

| Setting of `System.Text.Json`, printed by a program on 11.0.1 | `Default` | `Web` | `Strict` |
| --- | --- | --- | --- |
| Member that the type doesn't have | skipped | skipped | error |
| Duplicate property | allowed | allowed | error |
| Nullable annotations respected | no | no | yes |
| Required constructor parameters respected | no | no | yes |
| Property names | case-sensitive | case-insensitive | case-sensitive |

- `JsonSerializerOptions.UnmappedMemberHandling = Disallow` rejects unknown members on its own. `[JsonUnmappedMemberHandling]` sets it for one type ([docs](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/missing-members)).
- A `JsonSerializerContext` with `[JsonSerializable]` generates the code at build time. `JsonSerializerIsReflectionEnabledByDefault = false` turns the reflection path off, which Native AOT doesn't fully support ([docs](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/source-generation)).
- [Newtonsoft.Json](https://www.nuget.org/packages/Newtonsoft.Json) is at 13.0.4.

## Validation

| | DataAnnotations | [FluentValidation](https://www.nuget.org/packages/FluentValidation) |
| --- | --- | --- |
| Version | ships with .NET | 12.2.0 (2026-10-10), Apache-2.0, 1,218,001,328 downloads |
| Rules are | attributes on the type | a class for each validated type |
| In Minimal APIs | `builder.Services.AddValidation()` adds a source generator. Invalid input gets status 400 | the endpoint calls the validator |

- Without `AddValidation()`, a Minimal API checks no attribute: "Invalid input reaches the endpoint handler" ([docs](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/validation?view=aspnetcore-11.0)).
- `AddValidation()` doesn't reject unknown JSON members. `UnmappedMemberHandling` does (same page).
- The package `FluentValidation.AspNetCore`, which validates before an MVC action by itself, is no longer supported ([docs](https://docs.fluentvalidation.net/en/latest/aspnet.html)).

## Logs

| Package | Version (published) | License | Downloads |
| --- | --- | --- | ---: |
| [Microsoft.Extensions.Logging](https://www.nuget.org/packages/Microsoft.Extensions.Logging) | 11.0.1 (2026-12-08) | MIT | 9,073,089,653 |
| [Serilog](https://www.nuget.org/packages/Serilog) | 4.4.2 (2026-12-04) | Apache-2.0 | 3,895,520,113 |
| [Serilog.AspNetCore](https://www.nuget.org/packages/Serilog.AspNetCore) | 11.0.1 (2026-12-04) | Apache-2.0 | 931,030,849 |

- `[LoggerMessage]` on a `partial` method generates the logging code at build time, with no boxing of the values ([docs](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/source-generation)).
- `CA2254` reports a log template that isn't constant. It is Info by default.
- Serilog implements `ILogger` through its own provider, so the same call sites work with it. The repository `serilog-aspnetcore` is archived, and its code moved to the [main repository](https://github.com/serilog/serilog).

## Tests

| Package | Version (published) | License | Downloads |
| --- | --- | --- | ---: |
| [xunit.v3](https://www.nuget.org/packages/xunit.v3) | 4.0.4 (2026-12-04) | Apache-2.0 | 94,218,987 |
| [xunit](https://www.nuget.org/packages/xunit) (version 2) | 2.9.3 | Apache-2.0 | 1,233,911,218 |
| [TUnit](https://www.nuget.org/packages/TUnit) | 1.96.0 (2026-12-29) | MIT | 10,772,703 |
| [NUnit](https://www.nuget.org/packages/NUnit) | 5.0.0 (2026-09-27) | MIT | 778,111,342 |
| [MSTest](https://www.nuget.org/packages/MSTest) | 4.5.3 (2026-11-11) | MIT | 25,676,286 |
| [Verify.XunitV3](https://www.nuget.org/packages/Verify.XunitV3) | 33.9.4 (2026-12-17) | MIT | 7,915,696 |
| [Verify.TUnit](https://www.nuget.org/packages/Verify.TUnit) | 33.9.4 (2026-12-17) | MIT | 1,359,184 |

- TUnit finds its tests with a source generator, runs them in parallel by default, supports Native AOT, and is built on Microsoft.Testing.Platform ([README](https://github.com/thomhurst/TUnit#readme)).
- [Verify](https://github.com/VerifyTests/Verify) compares a result with a stored `.verified.` file, and writes a `.received.` file when they differ. Packages released after 2026-09-01 are under a [maintenance fee](https://github.com/VerifyTests/Verify#open-source-maintenance-fee) for organizations with revenue, $5 to $100 a month by size, and a build stops until the project declares a sponsorship or an exemption (read 2027-01-01).
- [coverlet.collector](https://www.nuget.org/packages/coverlet.collector) is at 10.1.1.

## Command lines

| Package | Version (published) | License |
| --- | --- | --- |
| [System.CommandLine](https://www.nuget.org/packages/System.CommandLine) | 3.0.1 (2026-12-08) | MIT |
| [Spectre.Console](https://www.nuget.org/packages/Spectre.Console) | 0.57.2 (2026-07-02) | MIT |

## Container images

Compressed size, `amd64`, from the registry manifests:

| Image under `mcr.microsoft.com/dotnet/` | MiB |
| --- | ---: |
| `sdk:11.0-resolute` | 331 |
| `aspnet:11.0-resolute` | 107.2 |
| `aspnet:11.0-resolute-chiseled-extra` | 72.6 |
| `aspnet:11.0-alpine` | 56.8 |
| `aspnet:11.0-resolute-chiseled` | 56.5 |
| `runtime-deps:11.0-resolute-chiseled` | 6.8 |

- Chiseled images have no shell and no package manager, and their default user isn't root ([docs](https://github.com/dotnet/dotnet-docker/blob/main/documentation/ubuntu-chiseled.md)).
- `resolute` is Ubuntu 26.04. The .NET 11 images also come on Alpine and on Azure Linux, with distroless variants of the second.
- The default distroless images leave out ICU and `tzdata`. The `extra` variants have both ([docs](https://github.com/dotnet/dotnet-docker/blob/main/documentation/distroless.md)).
- There is no chiseled or distroless SDK image. A build stage uses the full SDK image, and the last stage copies the output (same page).
