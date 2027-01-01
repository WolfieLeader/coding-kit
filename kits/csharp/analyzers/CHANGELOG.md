# Changelog

All notable changes to the NuGet package `coding-kit` (the Roslyn analyzers `CodingKit.Analyzers` in `kits/csharp/analyzers`) are documented in this file. A tag `kits/csharp/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

The first version that ran on public code: eight repositories with 15,156 files. The rules of 0.6.0 made more than 1,500 reports there, and most were wrong.

- **After the first corrections they made 726, and most were still wrong:** 166 are labeled real and 436 false. The other 124, all of `test-clock`, have no label yet. Each one is in [`corpus/reports/csharp`](https://github.com/WolfieLeader/coding-kit/tree/main/corpus/reports/csharp).
- **Those counts are older than this version.** A review then found mistakes that the corrections let through in `CK0004`, `CK0015`, `CK0017`, `CK0019`, `CK0028` and `CK0029`. These rules report more again, and they haven't run on the eight repositories since.

### Changed
- **`CK0004` (`file-path`) is narrower:** it reports a path that comes from the request in a public action of a controller, a method with a route, a mapped handler or a bound parameter. A private helper and a class that is only named `RestoreHandler` are clean. So is input that a function of your own solution checked, when it returns a `bool` and the action stops on a no. A log line, a counter or an ignored answer is no check.
- **`CK0017` (`outbound-deadline`)** passes `new HttpClient()`, which has a deadline of 100 seconds. It reports each client whose deadline is switched off, also in `AddHttpClient(...)`, in a field that other classes see, and in a method that returns the client. One stays clean when it is a local or a private field that the class never hands on, and each of its requests has a token with a limit in the same function. The limit must always be set before the request, and nothing may lift it again.
- **`CK0028` (`failable-tests`)** passes a test without an assertion when it ends in a call that has no answer to check, such as `cache.Dispose();` or `await queue.StopAsync();`. That call must be code of your solution, so the last line of a library or a helper of the tests doesn't count. A wait, a `catch`, a substitute such as `new Mock<IRepo>()`, or an answer that nobody reads means that a check is missing, and it is reported. It also passes a `[Property]` of FsCheck that returns its condition, and it knows the assertions of Playwright, of `NUnit.Framework.Legacy`, and `Received.InOrder` of NSubstitute. `Assert.Ignore`, `Assert.Inconclusive`, `Assert.Pass` and `Assert.Warn` are no checks.
- **`CK0029` (`test-clock`)** passes a loop that waits for other code, such as `while (!started)`, and a `Task.Delay` in a local that is only the limit of `Task.WhenAny`. A loop that compares a number or a time is reported, and so is one that only waits for the limit of a `CancellationTokenSource`.
- **`CK0001` (`sql-text`)** passes the name of a stored procedure whose parts are properties that only the constructor sets, from a literal, `typeof(T).Name` or a parameter.
- **`CK0025` (`plain-http`)** passes an address that only goes to an assertion, a credential store or the question whether a proxy is bypassed, and `.onion`, `.test`, `.example` and `.invalid`.

### Fixed
- **Mistakes that the rules missed:**
  - `CK0013` (`safe-logs`): one-time codes, password hashes, PEM keys, `Request.Cookies`, a value under a secret key of a dictionary, a secret under another name, and a list of accounts.
  - `CK0015` (`secret-compare`): spans, and hashes of a PIN or a code.
  - `CK0011` (`cipher-nonce`): `"..."u8`. `CK0019` (`secret-answer`): `response.WriteAsync(apiKey)`. `CK0027` (`telemetry-keys`): a `TagList`.
- **False reports:**
  - `CK0002` (`shell-text`): an array of fixed texts. `CK0005` (`code-from-input`): checked names joined with `+`.
  - `CK0003` (`outbound-url`): an `HttpMessageHandler`, which handles requests that the program sends.
  - `CK0006` (`error-text`): the branch of `IsDevelopment()`. `CK0007` (`server-html`): whole numbers and Base64.
  - `CK0010` (`check-answer`): `mock.Received().Verify(...)` of NSubstitute.
  - `CK0013` and `CK0019`: a `bool` such as `HasPassword`. `CK0015`: a constant that holds a word of HTTP, such as `Authorization = "Authorization"`. `CK0019`: `token` in a `foreach`, which is often a piece of text.
  - `CK0030` (`select-columns`): `FromSql` of one whole table, which needs each column, and `SELECT TOP 0 *`. `CK0032` (`transaction-handle`): a helper that gets the transaction.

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
