# C#/.NET kit

Targets `.NET 11.0.1` / SDK `11.0.101` (C# 15, STS) with `.NET 10.0.16` / SDK `10.0.405` LTS compatibility via `netstandard2.0` analyzers. Enforces built-in `NetAnalyzers 11.0.101` (`CA*`), ASP.NET Core (`ASP0019`–`ASP0028`), EF Core (`EF1002`/`EF1003`), `Meziantou.Analyzer 3.0.367` (`MA*`), `Microsoft.CodeAnalysis.BannedApiAnalyzers 5.6.0` (`RS0030`), `dotnet format --verify-no-changes`, and the first-party NuGet package `coding-kit` (`CK0000`–`CK0034`).

No Opengrep, no `Roslynator.Analyzers`, and no `Microsoft.VisualStudio.Threading.Analyzers` are used: every check runs inside `dotnet build`. The `CK*` rules find the framework and package types they know by their full metadata name, so a class of your own that shares a name with one stays clean.

| Path | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml) | Pinned `.NET` SDK, analyzer packages, and companion CLI versions. |
| [`netanalyzers.yaml`](netanalyzers.yaml) | All 324 `CA*` rules of `Microsoft.CodeAnalysis.NetAnalyzers 11.0.101` decided explicitly with one-sentence rationales. |
| [`meziantou.yaml`](meziantou.yaml) | All 245 `MA*` rules of `Meziantou.Analyzer 3.0.367` decided explicitly with single-owner deduplication. |
| [`picks.yaml`](picks.yaml) | One pick per job and `BannedSymbols.txt` bans rendered into every profile and [`STACK.md`](STACK.md). |
| [`checks.yaml`](checks.yaml) | All 35 first-party Roslyn rules (`CK0000`–`CK0034`) with severities, shared rule names, and replaced legacy rules. |
| [`analyzers/`](analyzers/README.md) | The NuGet package `coding-kit` (assembly `CodingKit.Analyzers`, `netstandard2.0`, `CK0000`–`CK0034`) and its `xunit.v3` + Coverlet test suite. |
| `profiles/{service,library,cli}/` | Generated `.editorconfig`, `Directory.Build.props`, `BannedSymbols.txt`, and `global.json` per role. |
| [`LINTERS.md`](LINTERS.md) | Generated catalog of all 324 `CA*`, 245 `MA*`, ASP.NET Core / EF Core, and 35 `CK*` decisions. |
| [`STACK.md`](STACK.md) | Generated ecosystem picks and `BannedSymbols.txt` summary. |
| [`RULES.md`](RULES.md) | Severity, rationale, bad C# code, and good C# code for every `CK0000`–`CK0034` rule plus upstream analyzers. |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed in the kit. The package has [its own release notes](analyzers/CHANGELOG.md). |
| [`templates/Makefile`](templates/Makefile) | Copy-and-adapt verification `Makefile` (`make verify`, `make full`, `make fix`). |
| [`templates/Directory.Build.props`](templates/Directory.Build.props) | Copyable root MSBuild props wiring analyzer packages and `BannedSymbols.txt`. |
| [`templates/Directory.Packages.props`](templates/Directory.Packages.props) | Central Package Management pins with `CentralPackageTransitivePinningEnabled`. |
| [`templates/service/`](templates/service/src/Service/Program.cs) | Minimal ASP.NET Core 11.0.1 starter with `AddValidation()`, `JsonUnmappedMemberHandling.Disallow`, `[LoggerMessage]`, `TimeProvider`, `/healthz`, a `/readyz` that answers 503 for 5 seconds before the listener closes, and HTTP tests. |
| [`scripts/install-dotnet.sh`](scripts/install-dotnet.sh) | SHA-512-verified standalone `.NET 11.0.101` SDK installer for Linux and macOS (`amd64` and `arm64`). |

## Quick start

1. **Install the pinned `.NET` SDK and companion repo tools:**

   ```sh
   sh kits/csharp/scripts/install-dotnet.sh
   sh kits/repo/tools/macos.sh   # or: sh kits/repo/tools/ubuntu.sh
   ```

2. **Copy a profile** (`service`, `library`, or `cli`) and templates into your repository root:

   ```sh
   cp kits/csharp/profiles/service/.editorconfig .editorconfig
   cp kits/csharp/profiles/service/BannedSymbols.txt BannedSymbols.txt
   cp kits/csharp/profiles/service/global.json global.json
   cp kits/csharp/templates/Directory.Build.props Directory.Build.props
   cp kits/csharp/templates/Directory.Packages.props Directory.Packages.props
   cp kits/repo/betterleaks.toml .betterleaks.toml
   ```

   Both `props` files name the NuGet package `coding-kit`, so the restore in step 3 installs the analyzers.

   For libraries, copy from `kits/csharp/profiles/library/` and add `<GenerateDocumentationFile>true</GenerateDocumentationFile>` to `Directory.Build.props` (matching `profiles/library/Directory.Build.props`) so `CS1591` enforces XML docs on public APIs.

3. **Copy the `Makefile`, generate `packages.lock.json`, and run the verification loop:**

   ```sh
   cp kits/csharp/templates/Makefile Makefile
   dotnet restore Service.sln
   make verify
   ```

   Or run the exact commands directly:

   ```sh
   dotnet restore Service.sln --locked-mode
   dotnet format Service.sln --no-restore --verify-no-changes
   dotnet build Service.sln --no-restore -c Release
   dotnet test --solution Service.sln --no-build -c Release
   ```

   For release or full checks, run `make full`. It adds:

   - **`coverage`:** fails when a test project covers less than `COV_MIN` percent of the lines (80 by default), without generated code in `obj/`.
   - **`audit`:** fails when `dotnet package list --vulnerable` lists a package. The command itself exits 0, so run it through `make audit`.
   - **`osv`:** `osv-scanner` on every `packages.lock.json`.
   - **`docker`:** `hadolint` and the Docker kit's own checks, when there is a `Dockerfile` or a Compose file. Copy both halves first:

     ```sh
     mkdir -p scripts
     cp kits/docker/.hadolint.yaml .hadolint.yaml
     cp kits/docker/scripts/check-docker.ts scripts/check-docker.ts
     ```

## Profiles at a glance

| Setting | `service` | `library` | `cli` |
| --- | --- | --- | --- |
| `<Nullable>enable</Nullable>`, `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>`, `<AnalysisMode>All</AnalysisMode>` | On | On | On |
| `ASP0019`–`ASP0028`, `EF1002`/`EF1003` | On | Off | Off |
| `MA0166`/`MA0167`/`MA0188` (`TimeProvider`) | On | Off | Off |
| `CA2007` (`ConfigureAwait`) | `none` | `none` | `none` |
| `MA0004` (`ConfigureAwait(false)`) | `none` | `error` | `none` |
| `MA0056` (virtual call in ctor), `CS1591` (public XML docs), selected `CA1000`–`CA1069` | Off | On | Off |
| `BannedSymbols.txt`: `BinaryFormatter`, `WebClient`, `HttpWebRequest`, `Thread.Abort` | Banned | Banned | Banned |
| `BannedSymbols.txt`: `Console.Write*`, `Environment.Exit` | Banned | Banned | Allowed |
| `BannedSymbols.txt`: `DateTime.Now`, `DateTime.UtcNow`, `DateTimeOffset.Now`, `DateTimeOffset.UtcNow` | Banned | Allowed | Allowed |
| `CK0000`–`CK0034` (`coding-kit`) | All 35 on | All 35 on | All 35 on (`http://127.0.0.1` allowed) |

## Ownership and anti-duplication

- **Upstream-only (no `CK*` rule and no ban):** TLS verification (`CA5359` + `CA5400` + `MA0039`), weak algorithms MD5/SHA1/3DES/ECB/KDF (`CA5350`, `CA5351`, `CA5358`, `CA5373`, `CA5379`, `CA5387`, `CA5388`), insecure deserializers (`CA2300`–`CA2330`), Zip Slip (`CA5389`), token validation switches (`CA5404`/`CA5405`), EF Core raw SQL (`EF1002`/`EF1003`), ADO.NET command text (`CA2100`), regex timeouts (`MA0009`).
- **Explicitly disabled noisy/legacy rules:** `CA5394` globally (replaced by purpose-aware `CK0014`), `MA0243` (replaced by full-source `CK0000`), `CA3001`–`CA3012` (replaced by `CK0001`–`CK0008` and `MA0009`), `CA5382`/`CA5383`/`CA5396` (replaced by all-3-flags `CK0009`), and `CA2007`/`MA0004` in `service`/`cli`.

## Change the kit

1. Edit `decisions.yaml`, `netanalyzers.yaml`, `meziantou.yaml`, `picks.yaml`, or `checks.yaml`.
2. Run `go run ./kits/csharp/cmd/render` from the repository root to regenerate `profiles/{service,library,cli}/`, `LINTERS.md`, and `STACK.md`.
3. When bumping `NetAnalyzers` or `Meziantou.Analyzer`, run `sh kits/csharp/rules.sh` to refresh `testdata/rules/` and decide every added or removed rule.
4. Run `go test -count=1 ./kits/csharp/...` and `cd kits/csharp/analyzers && dotnet test --solution CodingKit.Analyzers.sln`.

## Known limits

- `coding-kit` uses intraprocedural Roslyn `IOperation` analysis within each method or endpoint block; cross-method taint wrappers in separate classes need explicit allowlists or custom project rules.
- `dotnet package list --vulnerable` and `osv-scanner` require network access (or a cached advisory DB) and run in `make full`; `make verify` runs completely offline once `packages.lock.json` is restored.
- The false-positive rate on public code is not measured yet: the tests hold the bad and good forms we know, against the real ASP.NET Core, Dapper, Npgsql, and EF Core assemblies.
- Versions and rule lists are as of `2026-12-30`.
