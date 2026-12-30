# CodingKit.Analyzers

First-party Roslyn analyzers (`CK0000`–`CK0034`) for the [coding-kit C#/.NET kit](../README.md).

## Features

- Targets `netstandard2.0` against Roslyn `5.0.0`, so the same package loads cleanly on both `.NET 11` (SDK `11.0.101`, C# 15) and `.NET 10` LTS (SDK `10.0.405`).
- Runs inside `dotnet build`, with no extra binary. Rules find framework and package types by their full metadata name, not by a simple name such as `Process`.
- Leaves a mistake to the upstream rule that already reports it: weak algorithms to `CA5350` and `CA5351`, ADO.NET command text to `CA2100`, and EF Core raw SQL to `EF1002` and `EF1003`.
- Ships 35 rules (`CK0000`–`CK0034`), named like the same rules of the other kits. See [`../RULES.md`](../RULES.md) for bad and good examples of every rule.

## Installation

Add `CodingKit.Analyzers` as a development dependency alongside `Meziantou.Analyzer` and `Microsoft.CodeAnalysis.BannedApiAnalyzers`:

```xml
<ItemGroup>
  <PackageReference Include="CodingKit.Analyzers" PrivateAssets="all" />
  <PackageReference Include="Meziantou.Analyzer" PrivateAssets="all" />
  <PackageReference Include="Microsoft.CodeAnalysis.BannedApiAnalyzers" PrivateAssets="all" />
</ItemGroup>
```

## Development

```sh
dotnet build CodingKit.Analyzers.sln
dotnet test --solution CodingKit.Analyzers.sln -- --coverlet --coverlet-output-format cobertura --coverlet-exclude-assemblies-without-sources MissingAll --coverlet-threshold 90 --coverlet-threshold-stat Total
dotnet pack src/CodingKit.Analyzers/CodingKit.Analyzers.csproj -c Release
```

The tests compile each example against the real ASP.NET Core, Dapper, Npgsql, EF Core, NSubstitute, and Shouldly assemblies, so an API that doesn't exist fails the test.
