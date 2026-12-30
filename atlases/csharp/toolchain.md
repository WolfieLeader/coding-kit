# .NET and C# toolchain

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md).

## Versions

| .NET | Newest (SDK) | Support | End of support |
| --- | --- | --- | --- |
| 11 | 11.0.1 (11.0.101), 2026-12-08 | STS | 2028-11-14 |
| 10 | 10.0.16 (10.0.405) | LTS | 2028-11-14 |
| 9 | – | STS | 2026-11-10 |
| 8 | – | LTS | 2026-11-10 |

- .NET 11 was released on 2026-11-10. Sources: [releases index](https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json), [support policy](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core).
- [C# 15](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-15) is the default language version for `net11.0`. It adds union types, closed hierarchies, collection expression arguments, extension indexers, and labeled `break` and `continue`.
- Its updated memory safety rules are a preview, and need `<LangVersion>preview</LangVersion>` (same page).

## `global.json`

From the [`global.json` page](https://learn.microsoft.com/en-us/dotnet/core/tools/global-json):

- `sdk.version` names the SDK, and `sdk.rollForward` says which other one may take its place.
- `sdk.allowPrerelease` is `true` by default outside Visual Studio.
- `sdk.paths` lists folders to search for an SDK, and `sdk.errorMessage` is what the user reads when none fits.
- The page ties lock files to `rollForward: disable`, because the SDK adds packages of its own version to the graph.

## `Directory.Build.props`

MSBuild imports this file into every project below its folder. Properties from the [SDK reference](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/msbuild-props):

| Property | Effect | Default |
| --- | --- | --- |
| `Nullable` | `enable` turns on nullable reference types | off. The templates write `enable` |
| `TreatWarningsAsErrors` | Every warning is an error, restore warnings included | `false` |
| `AnalysisLevel` | The version of the rule set, and its mode as a suffix: `latest-recommended` | `latest` |
| `AnalysisMode` | `None`, `Default`, `Minimum`, `Recommended` or `All`. `AnalysisMode<Category>` sets one category | `Default` |
| `EnforceCodeStyleInBuild` | `IDE` rules run in `dotnet build` | `false` |
| `CodeAnalysisTreatWarningsAsErrors` | `false` keeps `CA` warnings as warnings under `TreatWarningsAsErrors` | follows `TreatWarningsAsErrors` |

Warnings that each mode turns on for level 11, counted in the `.globalconfig` files of the NetAnalyzers package:

| Mode | `CA` rules set to warning |
| --- | ---: |
| `Minimum` | 98 |
| `Recommended` | 151 |
| `All` | 286 |

## Packages

- **Central versions:** `Directory.Packages.props` with `ManagePackageVersionsCentrally` holds one version for each package. `CentralPackageTransitivePinningEnabled` applies it to transitive packages too ([docs](https://learn.microsoft.com/en-us/nuget/consume-packages/central-package-management)).
- **Lock file:** `RestorePackagesWithLockFile` writes `packages.lock.json`, with a hash for each package. `RestoreLockedMode`, or `dotnet restore --locked-mode`, stops restore from changing it ([docs](https://learn.microsoft.com/en-us/nuget/consume-packages/package-references-in-project-files)).
- Run: after a package was added to the project, `dotnet restore --locked-mode` failed with `NU1004`.

### Known vulnerabilities

- NuGet audits packages on restore. `NuGetAuditMode` is `all` for projects that target `net10.0` or later, so it covers transitive packages. Before that it was `direct` ([docs](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages)).

Run, with Newtonsoft.Json 12.0.1:

| Command | Result |
| --- | --- |
| `dotnet restore` | Warning `NU1903`, exit code 0 |
| `dotnet restore` with `TreatWarningsAsErrors` | Error `NU1903`, exit code 1 |
| `dotnet package list --vulnerable` | Prints the advisory, exit code 0 |
| `osv-scanner` 2.8.1 on `packages.lock.json` | Reports the advisory |
| `osv-scanner` 2.8.1 on `Directory.Packages.props` | Reads the file, and finds 0 packages |

- `dotnet package list` is the name since .NET 10. `dotnet list package` is the older form ([docs](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-package-list)).

### Trusted Publishing on NuGet.org

From the [Trusted Publishing page](https://learn.microsoft.com/en-us/nuget/nuget-org/trusted-publishing):

- GitHub Actions and GitLab are supported.
- The workflow exchanges its OIDC token for an API key that is valid for 1 hour. One token gives one key.
- A policy names the repository owner, the repository, the workflow file and, optionally, the environment.
- On GitHub the job needs `id-token: write`, and the `NuGet/login` action does the exchange.

## `dotnet format`

- It has three subcommands: `whitespace`, `style` and `analyzers`. `--verify-no-changes` gives an exit code other than 0 when a file would change ([docs](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-format)).
- It can build the project and run its analyzers. The page says to run it only on trusted code.
- SDK 11.0.101 has 121 `IDE` rules. By default 116 are hidden, 4 are suggestions and 1 is a warning.

## Opengrep

- Opengrep 2.2.0 lists C# among its languages. Run: a taint rule followed a string into interpolated SQL inside one function, and through a helper method in the same file with `--taint-intrafile`.
- Run: it parsed extension blocks, the `field` keyword, null-conditional assignment, collection expressions and raw strings with no error. The union and closed types of C# 15 were not tried.
