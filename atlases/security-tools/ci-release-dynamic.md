# CI/CD, release integrity and dynamic testing

GitHub Actions hardening tools and platform features, release and artifact signing, and tools that test a running program: fuzzers and API and web scanners. Snapshot basis and method: [README.md](README.md).

- Read on 2026-12-21. Releases, dates, licenses and archive state come from `gh api repos/<owner>/<repo>` and `/releases/latest`. Other facts link to their source.
- The [github-actions atlas](../github-actions/tools.md) (2026-12-13) covers actionlint, zizmor, poutine, octoscan, CodeQL for Actions, OpenSSF Scorecard, harden-runner, workflow lockfiles, the pinning tools and the update bots in depth. Its [incidents](../github-actions/incidents.md) file covers the 2021 to 2026 attacks. This file adds what changed or was read by 2026-12-21.
- The [docker atlas](../docker/tools.md#cosign) covers cosign, syft and image provenance at 2026-12-13.

## Changes since 2026-12-13

| Tool or feature | 2026-12-13 | 2026-12-21 | Source |
| --- | --- | --- | --- |
| zizmor | v1.33.1 | v1.33.1 | [releases](https://github.com/zizmorcore/zizmor/releases) |
| poutine | v1.1.6 | v1.1.7, 2026-12-14 | [releases](https://github.com/boostsecurityio/poutine/releases) |
| harden-runner | v2.24.0 | v2.24.1, 2026-12-18 | [releases](https://github.com/step-security/harden-runner/releases) |
| cosign | v3.1.6 | v3.1.7, 2026-12-17 | [releases](https://github.com/sigstore/cosign/releases) |
| `pull_request_target` | — | blocked by default in public repositories since 2026-12-02 | [changelog](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/) |
| slsa-github-generator | — | archived 2026-12-02 | [repository](https://github.com/slsa-framework/slsa-github-generator) |

## CI/CD pipeline hardening

### zizmor online audits

- zizmor runs offline by default. Online mode turns on when `GH_TOKEN`, `GITHUB_TOKEN` or `ZIZMOR_GITHUB_TOKEN` is set ([usage](https://docs.zizmor.sh/usage/)).
- The docs say "Generally, no special permissions are required"; private cross-repository actions need `contents: read` (same page).
- `impostor-commit` reports a full-SHA pin that points at a commit in a fork. In May 2026 every tag of `actions-cool/issues-helper` was moved to an impostor commit ([StepSecurity](https://www.stepsecurity.io/blog/5-supply-chain-attacks-in-48-hours-why-securing-one-layer-is-not-enough)).
- v1.33.0 made `impostor-commit` and `ref-confusion` read workflow lockfiles, and added `dangerous-checkout` ([v1.33.0](https://github.com/zizmorcore/zizmor/releases/tag/v1.33.0)). All audits: [docs](https://docs.zizmor.sh/audits/).

### GitHub platform features

| Feature | Date | Fact | Limits | Source |
| --- | --- | --- | --- | --- |
| Workflow lockfiles (`actions.lock`, `gh actions-lock`) | GA 2026-10-28; extension v0.5.1, 2026-11-19 | Pins transitive actions, those that composite actions call. The runner enforces the recorded commit. A "Require lockfile" policy can make lockfiles mandatory. Dependabot support is optional. | `--verify` needs network; `--verify-local` is offline and checks coverage only. Reusable workflows from other repositories are not locked. Local `./` actions need `--migrate-local-actions`. | [changelog](https://github.blog/changelog/2026-10-28-github-actions-workflow-lockfiles-are-generally-available/), [gh-actions-lock](https://github.com/github/gh-actions-lock) |
| SHA-pinning policy and Actions allowlist | 2025-08-15 | A workflow fails if it uses an action not pinned to a full SHA. A `!` prefix blocks a named action or version. A third-party test found it also blocks tag references inside composite actions. | Reusable workflows can still be referenced by tag. | [changelog](https://github.blog/changelog/2025-08-15-github-actions-policy-now-supports-blocking-and-sha-pinning-actions/), [Classmethod](https://dev.classmethod.jp/en/articles/github-actions-require-sha-pinning/) |
| Immutable releases | GA 2025-10-28 | After publishing, release assets and the tag cannot be changed or deleted. GitHub attaches a signed release attestation, checked with `gh release verify`. | Flows that create a release before uploading assets must publish a draft first. | [changelog](https://github.blog/changelog/2025-10-28-immutable-releases-are-now-generally-available/) |
| `pull_request_target` default block | 2026-12-02 | Blocked by default in public repositories. | — | [changelog](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/) |
| `actions/checkout` v7 | v7.0.0, 2026-06-18 | Refuses fork checkouts by default. | — | [release](https://github.com/actions/checkout/releases/tag/v7.0.0) |
| Native egress firewall | technical preview | Layer 7, outside the VM, so root inside the runner cannot turn it off. Audit mode through `runs-on: ubuntu-24.04-firewall`, about 15 to 20% slower. | Linux only; preview. | [preview repository](https://github.com/github-early-access/actions-native-egress-firewall/), [roadmap](https://github.blog/news-insights/product-news/whats-coming-to-our-github-actions-2026-security-roadmap/) |
| Immutable actions (OCI-published) | — | No policy enforces them. The 2026 roadmap does not mention them. | — | [roadmap](https://github.blog/news-insights/product-news/whats-coming-to-our-github-actions-2026-security-roadmap/) |

### StepSecurity harden-runner

- [v2.24.1](https://github.com/step-security/harden-runner/releases), 2026-12-18. Apache-2.0 for the action and the community Linux agent.
- The free community tier covers public repositories on GitHub-hosted runners. Private repositories, self-hosted runners, and process and file events need the paid Enterprise tier ([README](https://github.com/step-security/harden-runner)).
- `egress-policy`, `allowed-endpoints` and `disable-sudo-and-containers` are inputs. Telemetry goes to the StepSecurity API unless `disable-telemetry` is set, which is allowed only in block mode ([action.yml](https://github.com/step-security/harden-runner/blob/main/action.yml)).
- **Detection record.**
  - It flagged the tj-actions compromise through an unexpected call to `gist.githubusercontent.com`, in audit mode. The secrets leaked into logs, not over the network ([StepSecurity](https://www.stepsecurity.io/blog/harden-runner-detection-tj-actions-changed-files-action-is-compromised)).
  - The vendor states block mode would have dropped the May 2026 exfiltration requests ([StepSecurity](https://www.stepsecurity.io/blog/5-supply-chain-attacks-in-48-hours-why-securing-one-layer-is-not-enough)).
- **Bypasses.** Three community-tier advisories in 2026: DNS over HTTPS, DNS over TCP, and `sendto` logging ([advisories](https://github.com/step-security/harden-runner/security/advisories)).

### Other pipeline scanners and pinners

All are covered in the [github-actions atlas](../github-actions/tools.md#summary); 2026-12-21 facts only:

| Tool | Release (date) | License | Fact | Source |
| --- | --- | --- | --- | --- |
| poutine | v1.1.7, 2026-12-14 | Apache-2.0 | Rules not in zizmor: `unverified_script_exec` (curl piped to a shell), `confused_deputy_auto_merge`, `debug_enabled`. Also reads GitLab, Azure and Tekton pipelines. `analyze_local` runs offline; a daily version check can be turned off with `--disable-version-check`. | [docs](https://boostsecurityio.github.io/poutine/), [repository](https://github.com/boostsecurityio/poutine) |
| octoscan | v0.1.7, 2026-03-30 | GPL-3.0 | Release assets are a bare binary with no checksum file. Its README suggests disabling `shellcheck,local-action` for noise. | [repository](https://github.com/synacktiv/octoscan) |
| OpenSSF Scorecard | v5.7.0; action v2.6.0, 2026-11-19 | Apache-2.0 | `publish_results` needs `id-token: write`, no `run:` steps, and allows 5 named actions. Runs on default-branch push or schedule. | [scorecard-action](https://github.com/ossf/scorecard-action), [checks](https://github.com/ossf/scorecard/blob/main/docs/checks.md) |
| pinact | v5.0.2, 2026-10-25 | MIT | `run --check`, `--no-api`, `--verify-comment`, minimum release age. | [repository](https://github.com/suzuki-shunsuke/pinact) |
| ratchet | v0.12.0, 2026-07-18 | Apache-2.0 | Also pins container image digests and other CI systems. | [repository](https://github.com/sethvargo/ratchet) |
| frizbee | v0.1.12, 2026-11-17 | Apache-2.0 | Pins actions and images to checksums. | [repository](https://github.com/stacklok/frizbee) |

## Release and artifact integrity

| Tool | Release (date) | License or status | What it does | Requirements | Source |
| --- | --- | --- | --- | --- | --- |
| `actions/attest` | v4.2.2, 2026-08-04 | MIT. `attest-build-provenance` is now a wrapper over it. | Signed provenance tying an image or binary to its repository, workflow, commit and trigger. Meets SLSA Build L2; L3 needs a reusable workflow. `push-to-registry` stores it in an OCI registry; `sbom-path` adds an SBOM. | `id-token: write`, `attestations: write`, and `packages: write` for images. Public repositories on all plans; private repositories need GitHub Enterprise Cloud. | [attest-build-provenance](https://github.com/actions/attest-build-provenance), [concepts](https://docs.github.com/en/actions/concepts/security/artifact-attestations), [how-to](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations) |
| `gh attestation verify` | ships with gh | MIT | Checks an image (`oci://`) or file against `--signer-workflow`, `--source-ref`, `--deny-self-hosted-runners`. Offline with `--bundle` and `--custom-trusted-root`. | Registry login for `oci://`. | [manual](https://cli.github.com/manual/gh_attestation_verify) |
| cosign (Sigstore keyless) | v3.1.7, 2026-12-17 | Apache-2.0 | Signatures verifiable outside GitHub, for example by Kubernetes admission policies. v3 requires `--bundle` and defaults to the protobuf bundle and OCI 1.1 referrers. | Fulcio and Rekor over the network. | [v3.0.1 notes](https://github.com/sigstore/cosign/releases/tag/v3.0.1) |
| slsa-github-generator | v2.1.0, 2025-02-24 | Apache-2.0; archived 2026-12-02 | Points to GitHub artifact attestations and `slsa-framework/actions`. | — | [repository](https://github.com/slsa-framework/slsa-github-generator) |
| SBOM attestation (`attest-sbom` v4.1.0, `sbom-path`, buildx `--sbom`) | 2026-03-18 | MIT | An inventory. buildx adds unsigned provenance `mode=min` by default; SBOM is opt-in. | — | [Docker docs](https://docs.docker.com/build/metadata/attestations/) |

## Dynamic testing

| Tool | Release (date) | License | What it finds | Install and network | False-positive evidence | Source |
| --- | --- | --- | --- | --- | --- | --- |
| Go native fuzzing | since Go 1.18 | BSD-3-Clause (Go) | Crashes, panics and timeouts. Each failing input is written to `testdata/fuzz/FuzzX/<hash>`, and plain `go test` replays it. | No install; `go test -fuzz=FuzzX -fuzztime=30s`. Coverage guidance needs amd64 or arm64. | A failure is a reproducible input. | [go.dev](https://go.dev/doc/security/fuzz/) |
| Schemathesis | v4.36.4, 2026-12-19; action v3.3.0, 2026-12-13 | MIT | Property-based tests from an OpenAPI schema. Default checks include `not_a_server_error`, `response_schema_conformance`, `negative_data_rejection`, `use_after_free`, `ignored_auth`, `object_level_authorization`, `missing_required_header`. OpenAPI 2.0 to 3.2. | `uv tool install schemathesis` or the action. Needs a running server, no account. The README warns it "sends real requests that create, change and delete data". | Baseline mode fails only on new issues. | [checks](https://schemathesis.readthedocs.io/en/stable/reference/checks/), [docs](https://schemathesis.readthedocs.io/en/stable/), [repository](https://github.com/schemathesis/schemathesis) |
| Jazzer.js | v4.0.0, 2026-04-15 | Apache-2.0 | Coverage-guided fuzzing with detectors for command injection, path traversal, prototype pollution, remote code execution, SSRF, and, since v4, `eval` and `Function`. | npm native addon; offline. Integrates with Jest only. | none found | [bug detectors](https://github.com/CodeIntelligenceTesting/jazzer.js/blob/main/docs/bug-detectors.md), [v4.0.0](https://github.com/CodeIntelligenceTesting/jazzer.js/releases/tag/v4.0.0), [repository](https://github.com/CodeIntelligenceTesting/jazzer.js) |
| fast-check | v5.0.1, 2026-12-17 | MIT | Property-based testing of functions. | npm | — | [repository](https://github.com/dubzzz/fast-check) |
| ZAP baseline | ZAP v2.17.1, 2026-11-29; `action-baseline` v0.15.0, 2025-10-24 | Apache-2.0 | Passive scan: missing security headers and cookie flags. | Docker image `ghcr.io/zaproxy/zaproxy:stable`. The action opens GitHub issues by default (`allow_issue_writing`). | Every rule is WARN by default; a `-c` rules file tunes them. | [baseline scan](https://www.zaproxy.org/docs/docker/baseline-scan/), [action](https://github.com/zaproxy/action-baseline) |
| nuclei | v3.11.1, 2026-08-08 | MIT | Template scans for known CVEs and misconfigurations on deployed hosts; `-dast` with `-im openapi`. | Downloads its template feed at run time (`-duc` turns off the update check). ProjectDiscovery cloud is optional. | The README claims "zero false positives"; no study found. | [repository](https://github.com/projectdiscovery/nuclei) |
| RESTler | tag v9.3.1; no GitHub releases | MIT; last push 2026-06 | Stateful REST API fuzzing; reports 500 responses and runs checkers. | Build from source (.NET 8 and Python 3.12) or Docker. | — | [repository](https://github.com/microsoft/restler-fuzzer) |

- Effect's `OpenApi.fromApi` emits OpenAPI 3.1.0 ([Effect docs](https://effect.website/docs/v3/api/platform/OpenApi)).

## 2026 timeline

| Date | Event | Source |
| --- | --- | --- |
| 2026-03-26 | GitHub's 2026 Actions security roadmap announces lockfiles, execution policies, scoped secrets and an egress firewall. | [roadmap](https://github.blog/news-insights/product-news/whats-coming-to-our-github-actions-2026-security-roadmap/) |
| 2026-03 | Trivy and KICS tags force-pushed. | [incidents](../github-actions/incidents.md#trivy-2026) |
| 2026-05 | TanStack: `pull_request_target` plus cache poisoning used to steal OIDC tokens (GHSA-g7cv-rxg3-hmpx). | [advisory](https://github.com/advisories/GHSA-g7cv-rxg3-hmpx) |
| 2026-05 | Worms read `Runner.Worker` memory to get past log masking. | [StepSecurity](https://www.stepsecurity.io/blog/5-supply-chain-attacks-in-48-hours-why-securing-one-layer-is-not-enough) |
| 2026-10-28 | Workflow lockfiles GA. | [changelog](https://github.blog/changelog/2026-10-28-github-actions-workflow-lockfiles-are-generally-available/) |
| 2026-12-02 | `pull_request_target` blocked by default in public repositories; slsa-github-generator archived. | [changelog](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/), [repository](https://github.com/slsa-framework/slsa-github-generator) |

## Coverage limits

- No tool in this file was run. Facts come from releases, docs and vendor posts.
- harden-runner's Enterprise-only features were read from docs, not tested.
- Workflow lockfiles are new; no false-positive reports were found.
