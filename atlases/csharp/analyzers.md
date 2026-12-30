# C# analyzers

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md).

## Packages

| Package | Version (published) | License | Downloads |
| --- | --- | --- | ---: |
| [Microsoft.CodeAnalysis.NetAnalyzers](https://www.nuget.org/packages/Microsoft.CodeAnalysis.NetAnalyzers) | 11.0.101 (2026-12-08) | MIT | 103,942,823 |
| [Meziantou.Analyzer](https://www.nuget.org/packages/Meziantou.Analyzer) | 3.0.367 (2026-12-29) | MIT | 36,356,222 |
| [Roslynator.Analyzers](https://www.nuget.org/packages/Roslynator.Analyzers) | 5.1.1 (2026-12-26) | Apache-2.0 | 74,592,970 |
| [Microsoft.VisualStudio.Threading.Analyzers](https://www.nuget.org/packages/Microsoft.VisualStudio.Threading.Analyzers) | 18.13.4 (2026-12-09) | MIT | 161,429,081 |
| [SonarAnalyzer.CSharp](https://www.nuget.org/packages/SonarAnalyzer.CSharp) | 10.38.0.16364 (2026-12-03) | Sonar Source-Available License 1.0 | 131,721,455 |
| [SecurityCodeScan.VS2019](https://www.nuget.org/packages/SecurityCodeScan.VS2019) | 5.6.7 (2022-09-05) | LGPL-3.0-or-later | 21,145,145 |
| [Microsoft.CodeAnalysis.BannedApiAnalyzers](https://www.nuget.org/packages/Microsoft.CodeAnalysis.BannedApiAnalyzers) | 5.6.0 (2026-07-02) | MIT | 77,439,797 |

- The .NET SDK contains the NetAnalyzers, and runs them for `net5.0` and later. The copy in SDK 11.0.101 has the same rules as the package 11.0.101.
- SecurityCodeScan has had no release since 2022-09-05. The last push to its [repository](https://github.com/security-code-scan/security-code-scan) was on 2024-07-08.
- BannedApiAnalyzers reports each use of an API that a `BannedSymbols.txt` file names, as `RS0030` ([docs](https://github.com/dotnet/roslyn/blob/main/src/RoslynAnalyzers/Microsoft.CodeAnalysis.BannedApiAnalyzers/BannedApiAnalyzers.Help.md)).

## Rules

| Package | Rules | On by default | Error | Warning | Info | Hidden |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| NetAnalyzers (`CA`) | 324 | 178 | 2 | 29 | 94 | 53 |
| Meziantou (`MA`) | 245 | 184 | 3 | 107 | 69 | 5 |
| Roslynator (`RCS`) | 220 | 182 | 0 | 15 | 105 | 62 |
| Threading (`VSTHRD`) | 28 | 28 | 4 | 18 | 5 | 1 |
| Sonar (`S`) | 469 | 325 | 0 | 324 | 1 | 0 |
| SecurityCodeScan (`SCS`) | 32 | 31 | 0 | 31 | 0 | 0 |

The last four columns split the rules that are on by default. `dotnet build` prints warnings and errors, and not Info or Hidden.

| `CA` category | Rules |
| --- | ---: |
| Security | 94 |
| Performance | 67 |
| Design | 47 |
| Usage | 46 |
| Reliability | 23 |
| Maintainability | 15 |
| Naming | 14 |
| Globalization | 9 |
| Interoperability | 8 |
| Documentation | 1 |

`MA` rules by category: Design 116, Usage 73, Performance 37, Style 14, Naming 3, Security 2.

- These security rules are off by default: `CA2100` (SQL from a string), `CA3001` to `CA3009` (injection by data flow), `CA5394` (weak random numbers), `CA5398` to `CA5400`, and `CA5404`.
- These are on, and hidden: `CA5350` and `CA5351` (weak ciphers and hashes), `CA5359`, `CA5364` and `CA5397`.
- In Meziantou, `MA0032`, `MA0045`, `MA0080` and `MA0155` (`async void` methods) are off by default.

## What each package reports

Run on one file with 13 mistakes, SDK 11.0.101. Each package ran alone with its default severities, Info included. "SDK, all" is `AnalysisLevel=latest-all`.

| Mistake | SDK | SDK, all | Meziantou | Threading | Sonar | SecurityCodeScan |
| --- | --- | --- | --- | --- | --- | --- |
| Certificate callback `(_, _, _, _) => true` | – | – | `MA0039` | – | `S4830` | `SCS0004` |
| `DangerousAcceptAnyServerCertificateValidator` | – | `CA5400` | `MA0039` | – | `S4830` | – |
| `Process.Start("/bin/sh", "-c " + s)` | – | – | – | – | – | – |
| `CommandText` from concatenated strings | – | `CA2100` | – | – | `S2077` | – |
| `async void` method | – | – | – | `VSTHRD100` | `S3168` | – |
| `.Result` in a synchronous method | – | – | – | `VSTHRD002` | – | – |
| `.Result` in an `async` method | – | `CA1849` | `MA0042` | `VSTHRD103` | – | – |
| `CancellationToken` not passed on | `CA2016` | `CA2016` | `MA0040` | – | `S8949` | – |
| Task not awaited | `CS4014` | `CS4014` | – | – | – | – |
| `new Random()` for a token | – | `CA5394` | – | – | `S2245` | `SCS0005` |
| MD5 | – | `CA5351` | – | – | `S4790` | – |
| Regular expression with no timeout | – | – | `MA0009` | – | `S6444` | – |
| `catch (Exception) { }` | – | `CA1031` | – | – | `S108`, `S2486` | – |

- `CS4014` comes from the compiler, so it appears in every column's build.
- `CA5400` is about the check of revoked certificates. `CA5359`, "Do Not Disable Certificate Validation", reported neither of the two cases.
- Roslynator reported the empty `catch` (`RCS1075`), and none of the other 12.
- `CA2016`, `MA0040` and `MA0042` are Info, so `dotnet build` doesn't print them by default.

## An analyzer package of one's own

Run: a package with one `DiagnosticAnalyzer`, restored from a local folder feed.

| Part | What the sample used |
| --- | --- |
| Target | `netstandard2.0`, with `Microsoft.CodeAnalysis.CSharp` 5.0.0 |
| Place in the package | `analyzers/dotnet/cs/` |
| Entry | `RegisterCompilationStartAction`, which looks up the type once and registers nothing when it is absent |
| Analysis | `RegisterOperationBlockAction`, `IObjectCreationOperation`, and `GetControlFlowGraph` for the control flow graph |

What it did:

- `dotnet build` reported `DEMO001` with no other command, on macOS arm64 and in the Linux aarch64 SDK image.
- It reported `new C()` where `C` is an alias of `HttpClient`, because an [`IOperation`](https://learn.microsoft.com/en-us/dotnet/api/microsoft.codeanalysis.ioperation) holds the resolved type.
- It stayed silent on `new HttpClient { Timeout = … }`.
- `-warnaserror` made the report an error, and the build failed.

Other facts:

| Package | Version | Use |
| --- | --- | --- |
| [Microsoft.CodeAnalysis.CSharp](https://www.nuget.org/packages/Microsoft.CodeAnalysis.CSharp) | 5.13.0 (2026-12-14) | The compiler's API |
| [Microsoft.CodeAnalysis.Analyzers](https://www.nuget.org/packages/Microsoft.CodeAnalysis.Analyzers) | 5.13.0 | Rules for the authors of analyzers (`RS1xxx`, `RS2xxx`) |
| [Microsoft.CodeAnalysis.CSharp.Analyzer.Testing](https://www.nuget.org/packages/Microsoft.CodeAnalysis.CSharp.Analyzer.Testing) | 1.1.4 | Tests with the expected reports marked in the source |

- An analyzer that is built against a newer Roslyn than the compiler has doesn't load, and the compiler warns with `CS9057` ([error codes](https://github.com/dotnet/roslyn/blob/main/src/Compilers/CSharp/Portable/Errors/ErrorCode.cs)). Packages carry one folder for each Roslyn version for that reason. Roslynator has `roslyn3.8`, `roslyn4.7` and `roslyn5.0`, and Meziantou has `roslyn5.0`, `roslyn5.6` and `roslyn5.9`.
- The compiler's API has a [control flow graph](https://learn.microsoft.com/en-us/dotnet/api/microsoft.codeanalysis.flowanalysis.controlflowgraph), and no data-flow framework on top of it.
- [Microsoft.CodeAnalysis.AnalyzerUtilities](https://www.nuget.org/packages/Microsoft.CodeAnalysis.AnalyzerUtilities) 5.6.0 (2026-07-02, MIT) has that framework: "Dataflow analysis based on ControlFlowGraph API". Its [public API](https://github.com/dotnet/roslyn/blob/main/src/RoslynAnalyzers/Microsoft.CodeAnalysis.AnalyzerUtilities/PublicAPI.Shipped.txt) includes points-to and tainted-data analysis. The sample didn't use it.
