# GitHub Actions kit

Targets `actionlint` v1.7.12, `zizmor` v1.34.0, and GitHub.com as of December 2026, and nothing older. It covers workflows (`.github/workflows/*.y*ml`), composite actions (`.github/actions/**/action.y*ml`), and `.github/dependabot.y*ml`. The facts behind it are in the [atlas](../../atlases/github-actions/README.md).

The one rule: every `zizmor` audit, every `actionlint` check, and every kit check is decided on or off in [`decisions.yaml`](decisions.yaml) with a one-sentence reason.

| File | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml) | The 43 `zizmor` audits, 18 `actionlint` checks, and 10 kit checks, on or off with reasons; `zizmor` settings; and `actionlint-gaps` where the pinned release predates GitHub syntax. |
| [`actionlint.yaml`](actionlint.yaml) | Copyable `actionlint` config matching [`decisions.yaml`](decisions.yaml): it ignores the messages of the checks that are off and of the `actionlint-gaps`. |
| [`zizmor.yml`](zizmor.yml) | Copyable `zizmor` config matching [`decisions.yaml`](decisions.yaml) (both offline and online audits). |
| [`scripts/check-workflows.ts`](scripts/check-workflows.ts) | Dependency-free Node 26 TypeScript script running the kit checks: `pin-parity` (action SHA, toolchain version, and container image across workflows), `timeout-minutes`, `cancelled-deploy`, `update-bot`, `cache-key-arch`, `caller-permissions`, `secret-variable`, `job-secret`, `agent-event-text`, and `unchecked-download`. Each finding prints as `file:line: rule: message`, and [RULES.md](RULES.md) shows bad and good workflows for each. |
| [`rules.sh`](rules.sh) | Writes `testdata/zizmor-audits.txt` (from `zizmor`'s source at the pinned tag) and `testdata/actionlint-checks.txt` (from the installed `actionlint`). Tests fail on any undecided or removed rule. |
| [`testdata/fixtures/`](testdata/fixtures) | Flagged and clean fixtures per active rule. `go test ./kits/github-actions/...` runs the pinned `actionlint` with [`actionlint.yaml`](actionlint.yaml), `zizmor` with [`zizmor.yml`](zizmor.yml), and [`check-workflows.ts`](scripts/check-workflows.ts) over each, as the quick start does. |

## Quick start

Copy [`actionlint.yaml`](actionlint.yaml) to `.github/actionlint.yaml`, and [`zizmor.yml`](zizmor.yml) and [`scripts/check-workflows.ts`](scripts/check-workflows.ts) into your repository, then run the three checks directly in CI and locally:

```sh
# 1. Static workflow syntax, expressions, and embedded shell scripts (requires shellcheck on PATH;
#    reads .github/actionlint.yaml)
actionlint -pyflakes=

# 2. Offline security audits (no inline ignores allowed), each at its decided persona
zizmor --offline --config zizmor.yml --persona=auditor --no-ignores --strict-collection \
  --no-exit-codes --format=json .github | node scripts/check-workflows.ts --zizmor

# 3. Kit checks (Node 26+, zero dependencies)
node scripts/check-workflows.ts .github
```

The script fails if it finds no workflows or actions. For a cache of source files shared across architectures, pass its exact single path as `--source-cache=<path>` after `.github`. It applies to workflows and composite actions. Keep binaries in a separate cache.

Copy [`workflows.unit.test.ts`](../typescript/templates/testing/workflows.unit.test.ts) too. Point its import at your copy of `check-workflows.ts` and the template tests at your workflows. Pass the tracked file list, CI install selector and local check selector to `installFilterDrift` to catch a change that runs a check without its tools.

`zizmor` takes one persona for all audits, so it runs at `auditor`, the most cautious, and `check-workflows.ts --zizmor` keeps each audit's findings up to the persona [`decisions.yaml`](decisions.yaml) gives it. Above that it keeps `template-injection` for a secret, `secrets[matrix.name]` and `toJSON(secrets)` included, and for a matrix whose `include` is an expression.

For scheduled or PR-gated online audits (`impostor-commit`, `known-vulnerable-actions`, `ref-confusion`, `ref-version-mismatch`), pass a GitHub token (`GH_TOKEN` or `GITHUB_TOKEN`) and omit `--offline`:

```sh
zizmor --config zizmor.yml --persona=auditor --no-ignores --strict-collection \
  --no-exit-codes --format=json .github | node scripts/check-workflows.ts --zizmor
```

If your repository uses self-hosted runners or wants `vars.*` names checked, add those keys to your `.github/actionlint.yaml` beside the kit's `paths`, as its commented example shows:

```yaml
self-hosted-runner:
  labels:
    - builder-arm64
config-variables:
  - DEPLOY_REGION
```

## Workflow templates

Copy-and-adapt workflows that pass this kit's checks. They install the pinned tools with `tools/ubuntu.sh` from [`kits/repo/tools/`](../repo/tools/README.md). `publish-npm.yml` needs [some settings](#before-the-first-npm-release) first.

| Template | Verification | Purpose | Copy To |
| --- | --- | --- | --- |
| [`templates/verify.yml`](templates/verify.yml) | `actionlint` + `zizmor` + `workflows.unit.test.ts` | Hardened ARM64 PR/push CI workflow (SHA-pinned, diff-aware `pnpm verify` on PRs and `pnpm verify --full` on `main`/merge groups, checks drafts too, clean-worktree gate) | `.github/workflows/verify.yml` |
| [`templates/ratchet-diff.yml`](templates/ratchet-diff.yml) | `actionlint` + `zizmor` | Blocking diff-ratchet PR check paired with a non-blocking `shadow` trial job for evaluating new or stricter lint rules | `.github/workflows/ratchet-diff.yml` |
| [`templates/publish-npm.yml`](templates/publish-npm.yml) | `actionlint` + `zizmor` + `release-workflows.test.ts` | Secretless ARM64 npm release workflow that you run by hand on `main` (OIDC `--provenance`, Node 26). It unpacks the tarball and scans it with `betterleaks` before anyone else can get it, and refuses an env file or a `node_modules`, which `betterleaks` doesn't read. It publishes the version in `package.json`, then creates the tag and the GitHub Release from `CHANGELOG.md` | `.github/workflows/publish-npm.yml` |
| [`templates/image.yml`](templates/image.yml) | `actionlint` + `zizmor` + `workflows.unit.test.ts` | ARM64 PR/push workflow that builds the Dockerfile, fails on vulnerabilities its distribution has fixed, starts the image read-only, non-root and with no capabilities until its health route answers, and fuzzes its OpenAPI operations with Schemathesis; on `main` it pushes the tested image to GHCR and signs its build provenance with `actions/attest` (private repositories need GitHub Enterprise Cloud) | `.github/workflows/image.yml` |
| [`templates/security.yml`](templates/security.yml) | `actionlint` + `zizmor` | Weekly + PR `betterleaks`, `osv-scanner`, npm registry signatures, online `zizmor`, Opengrep taint rules, and `knip` dead-code workflow | `.github/workflows/security.yml` |
| [`templates/codeql.yml`](templates/codeql.yml) | `actionlint` + `zizmor` | ARM64 PR, `main` and weekly CodeQL code scanning with the `security-extended` queries (free on public repositories; private ones need GitHub Code Security) | `.github/workflows/codeql.yml` |
| [`templates/promote-prod.yml`](templates/promote-prod.yml) | `actionlint` + `zizmor` | Fast-forward green-SHA production readiness gate with `PROD_DEPLOY_ENABLED` freeze switch; `gh attestation verify` checks that `image.yml` built and signed the commit's image on `main`, and hands the deploy step its digest (append your deploy step) | `.github/workflows/promote-prod.yml` |
| [`templates/renovate.json`](templates/renovate.json) | `TestRenovateTemplate` | Renovate settings: `config:best-practices`, a release waits 7 days (npm's too, where the preset has 3), and a security fix or a pin to a digest doesn't wait. pnpm's 1 day in `pnpm-workspace.yaml` stays the floor for each install | `renovate.json` |

### Before the first npm release

With `publish-npm.yml` a run on `main` is a release, and whoever can write to the repository can start one. So first decide who has to approve it:

1. **Tags:** add a tag ruleset for `v*` that restricts updates and deletions and blocks force pushes, so a released tag stays where it is. Don't restrict creations: the workflow's own token creates the tag. [This repository's](../../.github/rulesets/release-tags.json) is an example to import.
2. **Environment:** make the environment `npm`, and let only the branch `main` deploy to it. A run from another branch uses that branch's copy of the workflow, where the checks can be gone, and this setting is what stops it. Add a [required reviewer](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#required-reviewers): the workflow then waits until a person approves, so nobody and no agent can publish by starting it alone. Who works alone names themselves, and leaves **Prevent self-review** off. A private repository needs GitHub Enterprise for it.
3. **npm:** tell npm to trust the workflow. The package has to be on npm already, and your account needs two-factor authentication. The repository has to be public, and `repository.url` in `package.json` has to name it exactly: npm [checks both](https://docs.npmjs.com/trusted-publishers#troubleshooting) when it publishes.

   ```sh
   npm trust github <package> --repo <owner>/<repo> \
     --file publish-npm.yml --env npm --allow-publish
   ```

4. **Release within two days,** or [npm forgets that setting](https://docs.npmjs.com/trusted-publishers#trusted-publisher-configuration-expiry): merge the version and its `## X.Y.Z` notes in `CHANGELOG.md`, then run `gh workflow run publish-npm.yml --ref main`.
5. **After it worked,** choose **Require two-factor authentication and disallow tokens** in the package's settings on npm.

The workflow refuses to publish when `main` has moved on since the run started: run it again. If `release` still fails after npm took the version, [the comment at the top of the workflow](templates/publish-npm.yml) says how to finish it.

npm refuses a version that is older than another release, so nobody goes back to it by accident. Don't set `publishConfig.tag` in `package.json`: it turns that check off.

## What it enforces

| Job | The pick | Who checks it |
| --- | --- | --- |
| Pin actions | Full commit hash with the release in a comment: `uses: actions/checkout@3d3c42e… # v7.0.1`. | `zizmor` `unpinned-uses` (`hash-pin`), `ref-version-mismatch` (online), and [`check-workflows.ts`](scripts/check-workflows.ts) [`pin-parity`](RULES.md#pin-parity) across workflows. |
| Token permissions | `permissions: {}` or read-only at the top; each job asks only for what it needs. | `zizmor` `excessive-permissions` (`auditor`). |
| Checkout credentials | `persist-credentials: false` on every `actions/checkout`. | `zizmor` `artipacked` (`auditor`: explicit `true` fails too). |
| Pull request code | No `pull_request_target` or `workflow_run` unless strictly required, and never `allow-unsafe-pr-checkout`. | `zizmor` `dangerous-triggers`, `dangerous-checkout`. |
| Concurrency | A `concurrency` group on every workflow. `cancel-in-progress: true` for the checks of a pull request, and `false` for a deploy or a release. | `zizmor` `concurrency-limits` (`pedantic`) for the group, and [`cancelled-deploy`](RULES.md#cancelled-deploy) for a deploy that the next run kills. |
| Timeouts | `timeout-minutes` on every job that runs steps (a reusable workflow call inherits the callee's). | [`check-workflows.ts`](scripts/check-workflows.ts) [`timeout-minutes`](RULES.md#timeout-minutes). |
| Cache keys | Include the runner architecture on restore and save. | [`cache-key-arch`](RULES.md#cache-key-arch) |
| Local workflow calls | Grant the permissions the called jobs need. | [`caller-permissions`](RULES.md#caller-permissions) |
| Secrets | Use distinct names for secrets and variables in a workflow. Give a secret to the step that needs it, not to the job. | [`secret-variable`](RULES.md#secret-variable), [`job-secret`](RULES.md#job-secret) |
| Agents | An agent that reads an issue, a comment or a pull request of a stranger only answers. Another job writes. | [`agent-event-text`](RULES.md#agent-event-text) |
| Downloads | One release with a checksum. No `curl … \| bash`, and no `curl -k`. | [`unchecked-download`](RULES.md#unchecked-download) |
| Update bot | Renovate, self-hosted and run by CI. Avoid `.github/dependabot.yml`; Dependabot security alerts need no file. | [`check-workflows.ts`](scripts/check-workflows.ts) [`update-bot`](RULES.md#update-bot). |
| Own actions | `uses: $/path` loads an action from the repository at the running commit instead of `./path` from the workspace. A job's `./.github/workflows/<file>` passes: GitHub takes it from the caller's commit. | `zizmor` `self-repository`. |

Everything else active across `zizmor` and `actionlint`: template injection via `${{ }}` in `run:` scripts, cache poisoning, secrets outside an `environment`, unpinned container images, expression and type errors, unknown keys, runner labels and inputs, and `shellcheck` over every `run:` script. Turned off in [`zizmor.yml`](zizmor.yml), [`actionlint.yaml`](actionlint.yaml) and [`decisions.yaml`](decisions.yaml), each with its reason: `zizmor`'s `anonymous-definition`, `forbidden-uses`, `insecure-url-scheme`, `self-hosted-runner`, `stale-action-refs`, `undocumented-permissions`, `weak-keygen`, and `actionlint`'s `credentials` (owned by `zizmor`'s `hardcoded-container-credentials`) and `pyflakes`.

## `actionlint` lags GitHub

`actionlint` v1.7.12 (March 2026) does not yet recognize six newer GitHub Actions features: `uses: $/…`, `cache-mode`, `concurrency.queue`, `command` and `entrypoint` of a service, the `ubuntu-26.04` / `ubuntu-26.04-arm` labels, and `job.workflow_ref` with its three siblings. Each is listed under `actionlint-gaps` in [`decisions.yaml`](decisions.yaml), and [`actionlint.yaml`](actionlint.yaml) ignores its message. `TestGapsStillApply` runs clean fixtures for each gap and fails as soon as a newer `actionlint` release supports the syntax, ensuring stale gaps are retired on upgrade.

## Upgrade a tool

1. Pin the new release in `kits/repo/tools/tools.tsv` and [`decisions.yaml`](decisions.yaml).
2. Run `sh kits/github-actions/rules.sh`, then `go test ./kits/github-actions/...`: every new audit or check fails until decided, and every gap closed by the release fails until removed.
3. Update [`zizmor.yml`](zizmor.yml) and [`actionlint.yaml`](actionlint.yaml) if a decision, a setting or a gap changed; the tests fail until they match.
4. Add a flagged and a clean fixture for each newly enabled rule. `KIT_ONLINE=1 go test ./kits/github-actions/...` also runs the online audit fixtures.
