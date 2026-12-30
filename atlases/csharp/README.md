# C# atlas

The .NET 11 SDK and C# 15, the Roslyn analyzers and what each one reports, and the libraries for the common jobs of a service.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-30, for versions, publish dates, downloads, image sizes and fetched pages.
- Reference toolchain: .NET 11.0.1 (2026-12-08) with SDK 11.0.101 and C# 15, on macOS arm64 and in the `mcr.microsoft.com/dotnet/sdk:11.0` image on Linux aarch64.
- Analyzer packages that were loaded and run: Microsoft.CodeAnalysis.NetAnalyzers 11.0.101, Meziantou.Analyzer 3.0.367, Roslynator.Analyzers 5.1.1, Microsoft.VisualStudio.Threading.Analyzers 18.13.4, SecurityCodeScan.VS2019 5.6.7 and SonarAnalyzer.CSharp 10.38.0.16364.
- Opengrep 2.2.0 and OSV-Scanner 2.8.1 were also run.

## Numbers

| Count | What was counted |
| ---: | --- |
| 324 | `CA` rules for C# in the .NET analyzers 11.0.101: 178 enabled by default, 31 of those as a warning or an error. |
| 94 | `CA` rules in the Security category. |
| 245 | `MA` rules in Meziantou.Analyzer 3.0.367: 184 enabled by default. |
| 220 | `RCS` rules in Roslynator.Analyzers 5.1.1: 182 enabled by default. |
| 28 | `VSTHRD` rules in the threading analyzers 18.13.4: all enabled by default. |
| 13 | Mistakes in the sample that all six packages ran on ([analyzers.md](analyzers.md#what-each-package-reports)). |

## Files

| File | Contents |
| --- | --- |
| [toolchain.md](toolchain.md) | .NET 11 and its support window, `global.json`, `Directory.Build.props`, central package versions, lock files, NuGet audit, Trusted Publishing and `dotnet format`. |
| [analyzers.md](analyzers.md) | Rule counts, defaults, what each package reports on one sample, and how an analyzer package of one's own is built and run. |
| [picks.md](picks.md) | HTTP servers and clients, resilience, databases, JSON, validation, logs, tests, command lines and container images, side by side. |

## Method

- **Versions, dates, licenses and downloads:** the NuGet registration and search APIs. Downloads are the total for all versions.
- **.NET releases:** `releases-index.json` and `11.0/releases.json` of Microsoft's release metadata.
- **Rule counts:** a small program loaded each analyzer assembly for C#, and counted the distinct IDs in `SupportedDiagnostics`, with their default severity.
- **Default values:** printed by a program on .NET 11.0.1, or read in the vendor's page.
- **Image sizes:** the registry manifests, compressed size of the `amd64` image.
- **"Run"** means that a sample went through the installed tool on 2026-12-30. Everything else was read.

## Coverage limits

- Total downloads count continuous integration and transitive use. They show use, not preference.
- The sample in [analyzers.md](analyzers.md) has one small case per mistake. It doesn't measure false reports.
- No benchmark was run.
- Windows, Blazor, MAUI, WPF, Unity, F# and Visual Basic are outside this snapshot.
