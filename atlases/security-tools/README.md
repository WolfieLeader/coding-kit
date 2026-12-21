# Security tools atlas

Open-source security tools for TypeScript, JavaScript and Go projects and their CI: dependency and supply-chain checks, static analysis and secret scanning, CI/CD hardening, release signing, and dynamic testing. For each tool: release and date, license, maintenance, what it detects, install form, network or account needs, and measured or published false-positive evidence.

## Snapshot

- Date: 2026-12-21, for release tags, repository state and fetched pages.
- Reference versions:
  - osv-scanner v2.8.0, pnpm 12.30.1, gh v2.108.0;
  - Opengrep v2.2.0, Semgrep CE v1.190.0, CodeQL CLI v2.27.7;
  - gitleaks v8.30.1, Betterleaks v2.0.3, TruffleHog v3.100.2, Kingfisher v2.23.0;
  - zizmor v1.33.1, harden-runner v2.24.1, cosign v3.1.7;
  - Schemathesis v4.36.4, Jazzer.js v4.0.0, ZAP v2.17.1.

## Numbers

| Count | What was counted |
| ---: | --- |
| 245 | Opengrep v2.2.0 findings from GitLab sast-rules (MIT-licensed rules, JavaScript, TypeScript and Go) on 5 codebases. 0 were real issues. |
| 5 | Opengrep v2.2.0 findings from semgrep-rules `typescript/` and `javascript/` at ERROR severity on the same 5 codebases. 0 were real issues. |
| about 10,000 | Findings from the same rules at WARNING and INFO severity, mostly `html-in-template-string`. |
| 408 / 408 | Packages in this repository's lockfile with a verified registry signature (`pnpm audit signatures`, pnpm 12.30.1, 2.9 s). |
| 226,302 | `MAL-*.json` malware entries in the OSV offline npm database. The ossf/malicious-packages repository holds 4 Go entries. |
| 18 | Binaries pinned in this repository's `tools.tsv` with a GitHub attestation for the exact pinned sha256. |

## Files

| File | Contents |
| --- | --- |
| [supply-chain.md](supply-chain.md) | `pnpm audit signatures`, `pnpm audit`, `npm audit signatures`, pnpm and npm install-time settings, osv-scanner, OpenSSF malicious-packages, dependency-review-action, GuardDog, Socket, OSV-SCALIBR, SBOM generators, license checks, `gh attestation verify`, Capslock. |
| [static-analysis.md](static-analysis.md) | Opengrep and rule-set measurements; Semgrep CE, Bearer, njsscan, SonarQube, Joern, CodeQL suites and Community Packs, third-party rule packs, an LLM-based SAST; gitleaks, Betterleaks, TruffleHog, Kingfisher, Titus, Nosey Parker, detect-secrets, ggshield; gosec; Rust, Python, Swift, Kotlin and C# tools. |
| [ci-release-dynamic.md](ci-release-dynamic.md) | zizmor online audits, GitHub platform features (workflow lockfiles, SHA-pinning policy, immutable releases, the `pull_request_target` block, the egress firewall), harden-runner, pipeline scanners and pinners; `actions/attest`, `gh attestation verify`, cosign, SBOM attestation; Go fuzzing, Schemathesis, Jazzer.js, fast-check, ZAP, nuclei, RESTler; a 2026 timeline. |

Covered elsewhere, and only linked from here:

- Dockerfile, image and Compose scanners (hadolint, trivy, grype, syft, cosign, dockle, KICS, Checkov): [docker](../docker/README.md).
- Kubernetes manifest and Helm scanners (kube-linter, Kubescape, Trivy, Checkov, conftest, Kyverno): [kubernetes](../kubernetes/README.md).
- Terraform and OpenTofu scanners (TFLint, Trivy, Checkov, KICS, conftest): [terraform](../terraform/README.md).
- GitHub Actions linters and auditors in depth: [github-actions](../github-actions/README.md).
- Go linters, including gosec through golangci-lint: [go-lint](../go-lint/README.md).

## Method

- **Releases.** `gh api repos/<owner>/<repo>` and `/releases/latest` on 2026-12-21, for version, date, license, archive state and release assets.
- **Behavior.** Read from each tool's README, docs or source at the linked page. Links to a default branch were read at its head on 2026-12-21.
- **Runs.** On 2026-12-21: `pnpm audit signatures`, `npm audit signatures`, osv-scanner (lockfile, malware and license runs), `gh attestation verify` on the pinned binaries, and Opengrep with two rule sets on 5 codebases: this repository and 4 other TypeScript codebases. Each finding was read and judged a real issue or not.

## Coverage limits

- Only the tools named under Runs were run. Every other false-positive figure is published by a vendor, a paper or a third party, and is labeled as such.
- The 5 codebases are TypeScript-heavy. Go was covered only by the GitLab sast-rules run.
- The semgrep-rules WARNING and INFO findings were counted, not triaged.
- Each file states its own limits where it has more.
