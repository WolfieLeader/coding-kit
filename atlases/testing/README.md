# Testing atlas

Verifiable facts on deterministic simulation, virtual clocks, property-based testing, coverage-guided fuzzing, and mutation testing across eight target ecosystems: TypeScript, Go 1.27, Python 3.15, Rust 1.101, Blood 0.0.26, Swift 6, Kotlin 2, and C#/.NET.

An atlas holds facts only. Decisions and opinions belong in [`kits/`](../../kits/README.md).

## Snapshot

- Date: 2026-12-30, for package registry versions, GitHub repository metadata (stars, licenses, release tags, push dates), installed toolchain inspection, and fetched documentation.
- Reference toolchains verified locally on 2026-12-30: `go1.27.5`, `Python 3.15.3`, `rustc 1.101.0 (4fe83d837 2026-12-22)`, and `blood 0.0.26 (#26b18274)`.
- Reference upstream ecosystem releases verified via GitHub releases on 2026-12-30: Swift `swift-6.4.4-RELEASE` (2026-12-16), Kotlin `v2.5.0` (2026-12-02), and .NET `v11.0.1` (2026-12-09).

## Numbers

| Count | What was counted |
| ---: | --- |
| 8 | Language ecosystems surveyed in [determinism-and-pbt.md](determinism-and-pbt.md): TypeScript, Go, Python, Rust, Blood, Swift, Kotlin, and C#/.NET. |
| 41 | Public GitHub repositories queried via `gh api` on 2026-12-30 for star counts, SPDX licenses, default branches, push dates, and release tags. |
| 31 | Testing runners, virtual-clock libraries, deterministic schedulers, and property-based testing tools cataloged in [determinism-and-pbt.md](determinism-and-pbt.md). |
| 8 | Coverage-guided fuzzing engines and language front-ends cataloged in [fuzzing-and-mutation.md](fuzzing-and-mutation.md) (`go test -fuzz`, `cargo-fuzz`/`libfuzzer-sys`, `bolero`, `Atheris`, `Jazzer`, `SharpFuzz`, `Jazzer.js`, and `blood test --fuzz`). |
| 6 | Mutation testing tools cataloged in [fuzzing-and-mutation.md](fuzzing-and-mutation.md) (`StrykerJS`, `Stryker.NET`, `cargo-mutants`, `mutmut`, `gremlins`, and `go-mutesting`). |
| 13,000+ / 50,000+ | Vulnerabilities and total bugs fixed across 1,000 projects reported by `google/oss-fuzz` as of May 2025. |
| 365 | Rust crate bugs listed in the `rust-fuzz/trophy-case` table on 2026-12-30. |
| 89 | .NET library bugs listed in the `Metalnem/sharpfuzz` trophies section on 2026-12-30 (plus 3 CVEs listed separately). |
| 4%–39% | Real-world equivalent-mutant rate range reported across mutation-testing literature reviews (Madeyski et al. / Jia & Harman 2011; Yao et al. ICSE 2014 measured 946 equivalent mutants out of 4,181 total generated, or ~23%). |
| 820 → 7 | Median mutants per changelist before vs after Google's diff-based filtering and arid-node suppression across ~17 million analyzed mutants and 24,000+ developers (Petrović et al., IEEE TSE 2022). |

## Files

| File | Contents |
| --- | --- |
| [determinism-and-pbt.md](determinism-and-pbt.md) | Virtual clocks, deterministic simulation, race schedulers, test isolation, and property-based testing across TypeScript, Go 1.27, Python 3.15, Rust 1.101, Blood 0.0.26, Swift 6, Kotlin 2, and C#/.NET. |
| [fuzzing-and-mutation.md](fuzzing-and-mutation.md) | Coverage-guided fuzzing (`go test -fuzz`, `cargo-fuzz`/`libfuzzer-sys`, `bolero`, `Atheris`, `Jazzer`, `SharpFuzz`, `Jazzer.js`, `blood test --fuzz`), mutation testing (`StrykerJS`, `Stryker.NET`, `cargo-mutants`, `mutmut`, `gremlins`, `go-mutesting`), runtime mechanics, equivalent-mutant rates, diff-based CI scoping, and published bug-finding evidence. |

## Method

- **GitHub metadata:** Queried `repos/<owner>/<repo>` and `repos/<owner>/<repo>/releases/latest` (falling back to `/tags`) via `gh api` on 2026-12-30. Where GitHub's license API returned `NOASSERTION`, the license was read directly from the repository's `LICENSE` or `LICENSE.txt` file and verified against the package registry.
- **Package registries:** Queried `registry.npmjs.org` (npm), `pypi.org/pypi/<pkg>/json` (PyPI, including wheel filenames and Python classifiers), `crates.io/api/v1/crates/<crate>` (crates.io), `api.nuget.org` / `azuresearch-usnc.nuget.org` (NuGet), `proxy.golang.org` (Go module proxy), and `repo1.maven.org/maven2/.../maven-metadata.xml` (Maven Central) on 2026-12-30.
- **Toolchain flags and stdlib APIs:** Verified directly against installed binaries (`go doc testing/synctest`, `go help testflag`, `go doc testing.F`, `blood test --help`, `blood guide testing`, `blood guide effects`) and primary source files in upstream repositories (CLI parsers, config schemas, and documentation).
- **Empirical studies:** Cross-checked published metrics, DOIs, and arXiv identifiers for Google (Petrović & Ivanković ICSE-SEIP 2018; Petrović et al. IEEE TSE 2022), Meta (Beller et al. ICSE-SEIP 2021; Foster et al. 2025 ACH), Yao et al. (ICSE 2014), Just et al. (FSE 2014), Offutt & Pan (1997), and Untch–Offutt–Harrold (ISSTA 1993).

## Coverage limits

- No custom end-to-end benchmarks were executed for this snapshot; all runtime figures and speedups are attributed to their published upstream benchmarks or peer-reviewed studies.
- Commercial deterministic simulation platforms (such as Antithesis), hardware-assisted fuzzers, kernel fuzzers (such as syzkaller), and formal model checkers outside `pkg/verify` (such as TLA+ or Alloy) are outside the scope of this snapshot.
- For `@anomaly/tear` and `anomalyco/blood`, repository history and cross-project architectural context appear in [../craft-orgs/anomaly.md](../craft-orgs/anomaly.md#tear) and [../craft-orgs/blood.md](../craft-orgs/blood.md); this atlas records updated 2026-12-30 versions, testing APIs, and CLI mechanics.
- Package downloads and GitHub stars reflect visibility and CI traffic rather than defect density or suitability.
