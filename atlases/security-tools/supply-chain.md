# Supply chain and dependencies

Tools and package-manager settings that check dependencies for known advisories, malware, registry signatures and licenses, for npm, pnpm and Go. Snapshot basis and method: [README.md](README.md).

- Read on 2026-12-21. Releases, dates and licenses come from `gh api repos/<owner>/<repo>` and `/releases/latest`; each tool's name links to its repository or release.
- "Ran" means the command was run on 2026-12-21 against this repository's lockfile (408 packages) or a scratch folder. Every other fact is read from the linked source.
- Links to `main` or `latest` files were read at that branch's head on 2026-12-21.
- Image scanners (trivy, grype), SBOM generation with syft, and image signing with cosign are in the [docker atlas](../docker/tools.md). OpenSSF Scorecard is in the [github-actions atlas](../github-actions/tools.md#openssf-scorecard).

## Summary

| Tool | Release (date) | License | What it checks | Install form | Network or account |
| --- | --- | --- | --- | --- | --- |
| [`pnpm audit signatures`](#pnpm-audit-signatures) | pnpm [v12.30.1](https://github.com/pnpm/pnpm/releases/tag/v12.30.1) (2026-12-17) | MIT | registry ECDSA signature against lockfile `integrity` | part of pnpm | registry, no token |
| [`pnpm audit`](#pnpm-audit-and-audit-deprecations) | same | MIT | advisories; deprecated packages | part of pnpm | registry |
| [`npm audit signatures`](#npm-audit-signatures) | npm [12.2.3](https://registry.npmjs.org/npm/12.2.3) (2026-11-18) | Artistic-2.0 | registry signatures and provenance attestations | part of npm | registry |
| [osv-scanner](#osv-scanner) | [v2.8.0](https://github.com/google/osv-scanner/releases/tag/v2.8.0) (2026-12-17) | Apache-2.0 | OSV advisories, `MAL-` malware entries, licenses | release binary with `osv-scanner_SHA256SUMS` | OSV API; deps.dev for licenses; `--offline` mode |
| [OpenSSF malicious-packages](#openssf-malicious-packages) | daily commits | Apache-2.0 | known malicious packages (`MAL-` IDs) | data set | n/a |
| [dependency-review-action](#dependency-review-action) | [v5.0.1](https://github.com/actions/dependency-review-action/releases/tag/v5.0.1) (2026-11-17) | MIT | advisories and licenses of dependencies new in a pull request | GitHub Action | GitHub API; private repos need Advanced Security |
| [GuardDog](#guarddog) | [v3.2.0](https://github.com/DataDog/guarddog/releases/tag/v3.2.0) (2026-08-12) | Apache-2.0 | heuristic and YARA malware scan of package contents | `pip`, `uvx` or Docker | downloads each package |
| [Socket CLI](#socket-cli-and-socket-firewall) | [v1.15.0](https://github.com/SocketDev/socket-cli/releases/tag/v1.15.0) (2026-11-12) | MIT (CLI); PolyForm Shield (`sfw-free`) | malware verdicts from Socket's service | npm package or install script | Socket API |
| [OSV-SCALIBR](#osv-scalibr) | [v0.5.4](https://github.com/google/osv-scalibr/releases/tag/v0.5.4) (2026-11-26) | Apache-2.0 | extraction library | `go install` | none |
| [cdxgen](#cdxgen) | [v13.11.0](https://github.com/CycloneDX/cdxgen/releases/tag/v13.11.0) (2026-12-20) | Apache-2.0 | SBOM; `cdx-audit` risk report | standalone binaries with `.sha256` | partly |
| [go-licenses](#go-licenses) | [v2.0.1](https://github.com/google/go-licenses/releases) (2025-09-08) | Apache-2.0 | Go module licenses | `go install` | module cache |
| [`gh attestation verify`](#gh-attestation-verify) | gh [v2.108.0](https://github.com/cli/cli/releases/tag/v2.108.0) (2026-12-16) | MIT | signer identity of a release asset | part of gh | Sigstore, or offline with a bundle and trusted root |
| [Capslock](#capslock) | v0.3.4 tag (2026-10-14) | BSD-3-Clause | capabilities a Go dependency reaches | `go install` | none |

## pnpm audit signatures

- **What it checks.** The registry's ECDSA signature over `name@version:integrity`, compared with the `integrity` in the lockfile ([signatures.rs](https://github.com/pnpm/pnpm/blob/main/pnpm/crates/cli/src/cli_args/audit/signatures.rs)). It exits 1 on an invalid or missing signature ([audit.md](https://github.com/pnpm/pnpm.io/blob/main/docs/cli/audit.md)).
- **What it does not check.** Provenance attestations.
- **Network.** The registry's `/-/npm/v1/keys` endpoint and package documents. No token.
- **Ran.** pnpm 12.30.1 on this repository: `408 packages have verified registry signatures`, 0 invalid, 0 missing, 2.9 s wall time.

## pnpm audit and audit deprecations

- `pnpm audit` reads advisories from the registry's `/-/npm/v1/security/advisories/bulk` endpoint, which serves GitHub Advisory Database entries ([audit.md](https://github.com/pnpm/pnpm.io/blob/main/docs/cli/audit.md)).
- `pnpm audit deprecations` exits 1 when any installed package is deprecated (same page).
- osv-scanner has an `--x-flag-deprecated-packages` flag for the same signal.

## npm audit signatures

- Verifies registry signatures and also Sigstore provenance attestations ([npm-audit.md](https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npm-audit.md)).
- **Ran** on this repository's installed tree: 424 registry signatures and 143 attestations verified, 0 failures.

## pnpm and npm settings

Settings that change what pnpm and npm accept at install time.

| Setting | Since | Fact | Source |
| --- | --- | --- | --- |
| `trustPolicy: no-downgrade` | — | Compares whether provenance metadata is present against earlier versions. It does not verify the Sigstore bundle cryptographically. | [trust_checks.rs](https://github.com/pnpm/pnpm/blob/main/pnpm/crates/resolving-npm-resolver/src/trust_checks.rs) |
| `minimumReleaseAgeIgnoreMissingTime` | pnpm 12 | Defaults to `true`: when a registry omits the `time` field, both `minimumReleaseAge` and the trust checks are skipped. | [dependency-resolution.md](https://github.com/pnpm/pnpm.io/blob/main/docs/settings/dependency-resolution.md#minimumreleaseageignoremissingtime) |
| `trustLockfile` | pnpm 12 | `true` skips re-verifying the lockfile. The docs say "a poisoned lockfile" "can slip through". | [dependency-resolution.md](https://github.com/pnpm/pnpm.io/blob/main/docs/settings/dependency-resolution.md#trustlockfile) |
| `permissions.<pkg>.skills`, `skills.dirs` | pnpm 12.11.0 | pnpm links approved dependencies' agent skills into folders such as `.claude/skills`. `skills: true` covers every later version of the package. In pnpm 13.0.0-alpha.0, `permissions` replaces `allowBuilds`. | [build.md](https://github.com/pnpm/pnpm.io/blob/main/docs/settings/build.md#permissions), [agent-skills.md](https://github.com/pnpm/pnpm.io/blob/main/docs/agent-skills.md) |
| `allow-git`, `allow-remote`, `allow-scripts`, `min-release-age` | npm 12 | npm's install-time controls; `allow-git` and `allow-remote` default to `none`. | [definitions.js](https://github.com/npm/cli/blob/latest/workspaces/config/lib/definitions/definitions.js) |
| Staged publishing | npm CLI 11.15.0, GA 2026-05-22 | A publish waits for a maintainer's 2FA approval. pnpm's trust checks rank `_npmUser.approver` as the strongest trust evidence. | [npm docs](https://docs.npmjs.com/staged-publishing/), [trust_checks.rs](https://github.com/pnpm/pnpm/blob/main/pnpm/crates/resolving-npm-resolver/src/trust_checks.rs) |

## osv-scanner

- **Release.** [v2.8.0](https://github.com/google/osv-scanner/releases/tag/v2.8.0), 2026-12-17. Apache-2.0.
- **Lockfiles.** Ran: v2.8.0 reads all 408 packages from pnpm 12's two-document `pnpm-lock.yaml`, the same count `pnpm audit signatures` reports.
- **Malware.** Ran: an online scan of a lockfile that lists the npm package `0e` reports [MAL-2025-49456](https://osv.dev/vulnerability/MAL-2025-49456) ("Malicious code in 0e (npm)").
- **Embedded library.** `osv-scanner --version` prints `osv-scalibr version: 0.5.4`.
- **Licenses.** `--licenses=<allowlist>` reads license data from deps.dev. Ran with `--offline`: "cannot retrieve licenses locally". Ran online with a 10-license allowlist on this repository: 16 violations, among them MPL-2.0 (`lightningcss`), PSF-2.0 and MIT-0.
- Earlier facts (offline mode, output formats, suppression) at v2.7.1 are in the [typescript atlas](../typescript/tools.md).

## OpenSSF malicious-packages

- [ossf/malicious-packages](https://github.com/ossf/malicious-packages), Apache-2.0, with commits every day. It publishes `MAL-` records to OSV.
- Ran: the offline npm database (`all.zip`, 225 MB) holds 226,302 `MAL-*.json` entries. The repository holds 4 Go entries.

## dependency-review-action

- [v5.0.1](https://github.com/actions/dependency-review-action/releases/tag/v5.0.1), 2026-11-17, MIT.
- Gates only on dependencies a pull request adds. Inputs include `allow-licenses`, `deny-packages` and `deny-groups` (package URLs), and OpenSSF Scorecard warnings for new dependencies ([README](https://github.com/actions/dependency-review-action)).
- Vulnerability data is the GitHub Advisory Database. It reads pnpm lockfiles; Go is not statically parsed ([supported ecosystems](https://docs.github.com/en/code-security/reference/supply-chain-security/dependency-graph-supported-package-ecosystems)).
- Free on public repositories. Private repositories need GitHub Advanced Security ([README](https://github.com/actions/dependency-review-action)).

## GuardDog

- [DataDog/guarddog](https://github.com/DataDog/guarddog) [v3.2.0](https://github.com/DataDog/guarddog/releases/tag/v3.2.0), 2026-08-12, Apache-2.0. Last default-branch commit 2026-12-01.
- Scans package contents with heuristics and YARA rules, plus package metadata. `guarddog npm verify` reads a `package.json`.
- Installs through `pip`, `uvx` or Docker. Releases carry no binary or checksum file ([README](https://github.com/DataDog/guarddog)).
- **Published evidence.**
  - An empirical study of 11 npm detectors on 6,420 malicious and 7,288 benign packages reports GuardDog at 96.99% precision, 89.92% recall and 93.32% F1, the best F1 among the non-LLM tools ([arXiv 2603.27549, Table 4](https://arxiv.org/html/2603.27549v2)).
  - A third party measured the typosquat heuristic on the npm high-impact list: 263 of 12,111 checked packages flagged (2.2%) ([issue #898](https://github.com/DataDog/guarddog/issues/898)).
  - The DONAPI paper's Table 10 row reads "GUARDDOG [27] 49,070 ≈ 6 in 1,000" under the columns Detector, Term, Total, Det., Pos. Det. ([arXiv 2403.08334](https://arxiv.org/pdf/2403.08334)).

## Socket CLI and Socket Firewall

- [SocketDev/socket-cli](https://github.com/SocketDev/socket-cli) [v1.15.0](https://github.com/SocketDev/socket-cli/releases/tag/v1.15.0), 2026-11-12. The CLI is MIT. `sfw-free` is under the PolyForm Shield license, which is not OSI-approved ([sfw-free](https://github.com/SocketDev/sfw-free)).
- Verdicts come from Socket's API. The free edition runs without a token; the Enterprise edition needs one ([README](https://github.com/SocketDev/socket-cli)).
- Installs as an npm package or through a `curl | sh` script.
- No false-positive data is published.

## OSV-SCALIBR

- [google/osv-scalibr](https://github.com/google/osv-scalibr) [v0.5.4](https://github.com/google/osv-scalibr/releases/tag/v0.5.4), 2026-11-26, Apache-2.0. A library, installed with `go install` ([README](https://github.com/google/osv-scalibr)).
- osv-scanner 2.8.0 embeds version 0.5.4.

## SBOM generators

- **syft** [v1.58.0](https://github.com/anchore/syft/releases/tag/v1.58.0), 2026-12-16. Release, license and network facts at v1.57.2 are in the [docker atlas](../docker/tools.md#syft).
- **`pnpm sbom`** writes CycloneDX 1.7 or SPDX 2.3 from the lockfile ([sbom.md](https://github.com/pnpm/pnpm.io/blob/main/docs/cli/sbom.md)).

### cdxgen

- [CycloneDX/cdxgen](https://github.com/CycloneDX/cdxgen) [v13.11.0](https://github.com/CycloneDX/cdxgen/releases/tag/v13.11.0), 2026-12-20, Apache-2.0.
- Produces SBOMs. `cdx-audit` gives "explainable risk prioritization" ([README](https://github.com/CycloneDX/cdxgen)).
- Ships standalone binaries with `.sha256` files. Some analyses use the network.

## License checks

- **`pnpm licenses list`** lists licenses offline from the store. It has no allowlist and no failing exit code ([licenses.md](https://github.com/pnpm/pnpm.io/blob/main/docs/cli/licenses.md)).
- **osv-scanner `--licenses`**: see [osv-scanner](#osv-scanner).
- **deps.dev API** [v3](https://docs.deps.dev/api/v3/) returns licenses, advisories and SLSA links. Ran: an unauthenticated GET for `zod@4.1.0` answered.

### go-licenses

- [google/go-licenses](https://github.com/google/go-licenses) [v2.0.1](https://github.com/google/go-licenses/releases), 2025-09-08, Apache-2.0. Last default-branch commit 2025-09-08.
- The README says "Not an officially supported Google product" and that it warns on non-Go code.
- `go install` only; no release binaries.

## gh attestation verify

- gh [v2.108.0](https://github.com/cli/cli/releases/tag/v2.108.0), 2026-12-16, MIT ([manual](https://cli.github.com/manual/gh_attestation_verify)).
- Checks who built a file: `--repo`, `--signer-workflow`, `--source-ref`, `--deny-self-hosted-runners`. Offline with `--bundle` and `--custom-trusted-root`.
- A sha256 pin proves a file is unchanged; an attestation names the workflow that built it. An attestation does not detect a compromised release workflow.
- **Ran.** 18 of the binaries pinned in this repository's `tools.tsv` have a GitHub attestation for the exact pinned sha256. actionlint verifies; a tampered copy fails with exit 1.
- **cosign** [v3.1.7](https://github.com/sigstore/cosign/releases/tag/v3.1.7), 2026-12-17, verifies tools that ship `.sigstore.json` bundles. Earlier facts are in the [docker atlas](../docker/tools.md#cosign).

## Capslock

- [google/capslock](https://github.com/google/capslock), BSD-3-Clause, tag v0.3.4 on 2026-10-14, no release binaries; installed with `go install`.
- `cmd/capslock-git-diff` reports when a dependency change makes a package reach a new capability, such as NETWORK, EXEC or UNSAFE.
- It over-approximates by design ([caveats](https://github.com/google/capslock/blob/main/docs/caveats.md)).

## Coverage limits

- Scorecard, GuardDog, Socket, syft, cdxgen and Capslock were not run.
- `npm audit signatures` false positives were measured on this repository only.
- Whether `pnpm audit signatures` fails on packages published before npm signing was not checked.
