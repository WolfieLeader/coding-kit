# Changelog

All notable changes to the NuGet package `coding-kit` (the Roslyn analyzers `CodingKit.Analyzers` in `kits/csharp/analyzers`) are documented in this file. A tag `kits/csharp/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.6.0

**The first release.** Its number is the one of the other `coding-kit` packages. It runs in the SDK of .NET 10 and of .NET 11: it targets `netstandard2.0` with Roslyn `5.0.0`.

### Added
- **35 analyzers (`CK0000`–`CK0034`)** that run inside `dotnet build` and find framework and package types by their full metadata name:
  - **Source safety:** `CK0000` (`invisible-characters`)
  - **Injection and web output:** `CK0001` (`sql-text`), `CK0002` (`shell-text`), `CK0003` (`outbound-url`), `CK0004` (`file-path`), `CK0005` (`code-from-input`), `CK0006` (`error-text`), `CK0007` (`server-html`), `CK0008` (`redirect-target`)
  - **Auth, crypto, and logging:** `CK0009` (`session-cookie`), `CK0010` (`check-answer`), `CK0011` (`cipher-nonce`), `CK0012` (`password-hash`), `CK0013` (`safe-logs`), `CK0014` (`guessable-token`), `CK0015` (`secret-compare`), `CK0016` (`token-check`)
  - **Resilience and web security:** `CK0017` (`outbound-deadline`), `CK0018` (`bounded-read`), `CK0019` (`secret-answer`), `CK0020` (`fail-open`), `CK0021` (`known-origin`), `CK0022` (`own-address`), `CK0023` (`shared-cache`), `CK0024` (`websocket-origin`), `CK0025` (`plain-http`), `CK0026` (`stop-signal`)
  - **Telemetry and tests:** `CK0027` (`telemetry-keys`), `CK0028` (`failable-tests`), `CK0029` (`test-clock`)
  - **Databases:** `CK0030` (`select-columns`), `CK0031` (`write-needs-where`), `CK0032` (`transaction-handle`), `CK0033` (`stale-write`), `CK0034` (`pooled-session`)

### Known limits
- **`CK0001` (`sql-text`) reads one project at a time:** a helper that passes its own `sql` parameter on unchanged is clean, and its calls are checked instead. A call from another project is not seen: when `Shop.Data` has a public `Run(string sql)`, a value that `Shop.Web` pastes into its text is not reported. Keep such a helper `internal`, or let it take the values as parameters.
