# coding-kit for C#

First-party Roslyn analyzers (`CK0000`–`CK0034`) for the [coding-kit C#/.NET kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/csharp/README.md). The NuGet package is `coding-kit`, and its assembly is `CodingKit.Analyzers`.

## Features

- Targets `netstandard2.0` against Roslyn `5.0.0`, so the same package loads cleanly on both `.NET 11` (SDK `11.0.101`, C# 15) and `.NET 10` LTS (SDK `10.0.405`).
- Runs inside `dotnet build`, with no extra binary. Rules find framework and package types by their full metadata name, not by a simple name such as `Process`.
- Leaves a mistake to the upstream rule that already reports it: weak algorithms to `CA5350` and `CA5351`, ADO.NET command text to `CA2100`, and EF Core raw SQL to `EF1002` and `EF1003`.
- Ships 35 rules (`CK0000`–`CK0034`), named like the same rules of the other kits. See [RULES.md](https://github.com/WolfieLeader/coding-kit/blob/main/kits/csharp/RULES.md) for bad and good examples of every rule.

## Installation

Add `coding-kit` as a development dependency:

```sh
dotnet add package coding-kit
```

With Central Package Management, name the version in `Directory.Packages.props` and the package beside `Meziantou.Analyzer` and `Microsoft.CodeAnalysis.BannedApiAnalyzers`:

```xml
<PackageVersion Include="coding-kit" Version="0.6.0" />

<PackageReference Include="coding-kit" PrivateAssets="all" />
<PackageReference Include="Meziantou.Analyzer" PrivateAssets="all" />
<PackageReference Include="Microsoft.CodeAnalysis.BannedApiAnalyzers" PrivateAssets="all" />
```

The [GitHub Release](https://github.com/WolfieLeader/coding-kit/releases?q=coding-kit-csharp) has the same package, with its checksum. nuget.org adds its own signature, so the file there has another one.

## Development

```sh
dotnet build CodingKit.Analyzers.sln
dotnet test --solution CodingKit.Analyzers.sln -- --coverlet --coverlet-output-format cobertura --coverlet-exclude-assemblies-without-sources MissingAll --coverlet-threshold 90 --coverlet-threshold-stat Total
dotnet pack src/CodingKit.Analyzers/CodingKit.Analyzers.csproj -c Release
```

A maintainer releases it with [`release-csharp.yml`](https://github.com/WolfieLeader/coding-kit/blob/main/.github/workflows/release-csharp.yml), at the `<Version>` of `CodingKit.Analyzers.csproj` and with the notes of `CHANGELOG.md`. In that change, move the rules of `AnalyzerReleases.Unshipped.md` to `AnalyzerReleases.Shipped.md`, under `## Release X.Y.Z`.

The tests compile each example against the real ASP.NET Core, Dapper, Npgsql, EF Core, NSubstitute, and Shouldly assemblies, so an API that doesn't exist fails the test.
