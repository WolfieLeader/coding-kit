# Terraform kit

Decided rules, a copyable TFLint config, and a standalone check script for Terraform and OpenTofu code: modules, providers, and root modules holding state. Targets OpenTofu `1.13.14` or Terraform `1.17.3`, `tflint` `0.66.0`, and its AWS, Azure, and Google rulesets, and nothing older.

**The one rule:** everything that runs at apply is pinned and reviewed in code. Providers live in a committed `.terraform.lock.hcl`, modules at an exact version or commit SHA, and state in a backend that locks.

| File | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml) | Engine pins, `tflint` pin, target lockfile platforms, the checks of `check-terraform.ts`, and why the quick start runs `validate`, each with a reason. |
| [`rules/`](rules) | Every rule of each `tflint` ruleset, decided on or off with a reason: `terraform` (20), `aws` (1,584), `google` (393), `azurerm` (188). |
| [`tflint/`](tflint) | Copyable TFLint config applying [`rules/`](rules): `terraform.hcl` for every project, plus `aws.hcl`, `google.hcl`, `azurerm.hcl` per cloud ruleset. |
| [`scripts/check-terraform.ts`](scripts/check-terraform.ts) | Dependency-free Node 26 TypeScript script running the kit's 11 structural checks below. Each finding prints as `file:line: check: message`. |
| [`testdata/rules/`](testdata/rules) | Rule names reported by each pinned binary. [`refresh-rules.sh`](refresh-rules.sh) regenerates them; tests fail on any undecided or removed rule. |
| [`testdata/fixtures/`](testdata/fixtures) | Flagged project (`want.txt` lists every expected finding) and clean project. `go test ./kits/terraform/...` runs `check-terraform.ts` and TFLint with [`tflint/`](tflint) over each, as the quick start does. |

## Quick start

Pick one engine (`tofu` recommended for new projects — MPL-2.0, multi-platform lockfile hashes, native state/plan encryption; or `terraform`). Write `.tflint.hcl` from [`tflint/terraform.hcl`](tflint/terraform.hcl) and the file of each cloud ruleset you use, and copy [`scripts/check-terraform.ts`](scripts/check-terraform.ts) into your repository:

```sh
cat terraform.hcl aws.hcl > .tflint.hcl
```

Then run, in CI and locally, from the repository's root:

```sh
# 1. Check formatting across tracked HCL files
tofu fmt -check -recursive -diff
# (or: terraform fmt -check -recursive -diff)

# 2. The script's checks: lock files, state locking, pins, secrets, state in git, suppressions (Node 26+)
node scripts/check-terraform.ts --engine=tofu

# 3. In each root module: init offline from the committed lock file (never modifies it)
tofu -chdir=live/prod init -backend=false -input=false -lockfile=readonly

# 4. Validate it; validate exits 0 on a warning, so the second line fails on one
tofu -chdir=live/prod validate
tofu -chdir=live/prod validate -json | grep -q '"warning_count": 0,'

# 5. Install the pinned rulesets, then run TFLint in every directory
tflint --init --config "$PWD/.tflint.hcl"
tflint --recursive --config "$PWD/.tflint.hcl"
```

`--recursive` reads a relative `--config` in each directory it enters, so pass an absolute path ([working-directory.md](https://github.com/terraform-linters/tflint/blob/v0.66.0/docs/user-guide/working-directory.md)). `tflint --init` downloads each ruleset at the `version` its `plugin` block pins; a ruleset binary installed by [`tools/`](../repo/tools) works too, at `~/.tflint.d/plugins/<source>/<version>/tflint-ruleset-<name>` or under `TFLINT_PLUGIN_DIR` ([plugin/discovery.go:94-100](https://github.com/terraform-linters/tflint/blob/v0.66.0/plugin/discovery.go#L94-L100)).

Every rule in [`tflint/`](tflint) is on with `ignorable = false`, and every other rule is off (`disabled_by_default = true`), so no inline `# tflint-ignore` comment silences a check. To turn a rule off, set `enabled = false` in your `.tflint.hcl` and say why beside it; to turn one of the script's checks off, remove it from `CHECKS` in your copy of `check-terraform.ts` and say why there. `--platforms=linux_amd64,darwin_arm64` replaces the platforms a lock file must cover.

When locking providers across developer and CI platforms (`linux_amd64`, `linux_arm64`, `darwin_arm64`):

```sh
tofu providers lock \
  -platform=linux_amd64 \
  -platform=linux_arm64 \
  -platform=darwin_arm64
```

## Decided checks

The facts behind them are in [atlases/terraform/](../../atlases/terraform/README.md).

In addition to the TFLint rulesets in [`rules/`](rules), [`check-terraform.ts`](scripts/check-terraform.ts) runs 11 structural checks decided in [`decisions.yaml`](decisions.yaml) over the files git tracks (a root module is a directory with a `backend` or `cloud` block). [RULES.md](RULES.md) shows bad and good code for each, and how bad one mistake is:

| Check | Fails on |
| --- | --- |
| [`lock-file`](RULES.md#lock-file) | A root module using providers or modules without a tracked `.terraform.lock.hcl`, a provider from the other engine's registry, or fewer `h1:` checksums than target platforms. |
| [`state-locking`](RULES.md#state-locking) | A folder with a `provider` block and no `backend` or `cloud` block, whose state is then a local file (not a module a call names, nor a folder under `examples` or `tests`); `local` and `inmem` backends; `s3` without `use_lockfile = true` (OpenTofu may set `dynamodb_table` instead, which Terraform deprecated); `http` without `lock_address`; `oss` without `tablestore_table`; `consul` with `lock = false`. Partial backend blocks pass when every sibling `*.tfbackend` file configures locking. |
| [`module-source-pin`](RULES.md#module-source-pin) | A Git module source without `?ref=`, or a Mercurial one (`hg::`) without `?rev=`, pinned to a full commit ID, an `oci://` one without `?digest=sha256:…`, or an `https://….git` one without `git::`, whose `?ref=` no engine reads. |
| [`literal-pins`](RULES.md#literal-pins) | Variables, locals, or functions in module `source`/`version`, provider requirements, or `required_version`. |
| [`secret-variables`](RULES.md#secret-variables) | A `sensitive` or `ephemeral` variable with a default other than `null` or an empty one, or a variable named like a secret (`password`, `token`, `api_key`, …) marked as neither. A `bool` holds no secret. |
| [`state-in-git`](RULES.md#state-in-git) | Tracked state files, state backups, or anything under `.terraform/`. |
| [`inline-suppression`](RULES.md#inline-suppression) | `tflint-ignore`, `trivy:ignore`, `tfsec:ignore`, `checkov:skip`, `bridgecrew:skip`, `cortex:skip`, and `kics-scan` comments. Checkov's pass with a reason of two words or more: `checkov:skip=CKV_AWS_18:Holds the logs`. |
| [`tofu-files`](RULES.md#tofu-files) | `.tofu`, `.tofu.json`, and `.tofutest.hcl` files, which `tflint` does not read. |
| [`oidc-wildcard-sub`](RULES.md#oidc-wildcard-sub) | A role that trusts GitHub Actions (`token.actions.githubusercontent.com`) on AWS, Google Cloud or Azure with no condition on the token's `sub`, or with one that another repository matches: `repo:acme/*`, `repo:acme/api*`. A condition on `repository`, `repository_id` or `job_workflow_ref` counts too. A subject of an owner alone (`repository_owner:acme:*`) doesn't, and on Google Cloud each side of an `\|\|` has to name one, with both `^` and `$` in a `matches()`. |
| [`public-database-port`](RULES.md#public-database-port) | A firewall rule of AWS, Google Cloud or Azure that opens the port of a database or a message broker to `0.0.0.0/0`, `::/0` or `*`, by itself or in a range. A `/1`, which is half of the internet, counts too. So does a Cloud SQL network or an Azure database firewall rule that lets in half of the internet or more, and Azure's `0.0.0.0` to `0.0.0.0`, which lets in the services of its other customers too. |
| [`public-bucket`](RULES.md#public-bucket) | A bucket that everyone can read: a public S3 ACL, grant or policy, an `aws_s3_bucket_public_access_block` with a setting that is off or left out, `allUsers` on Google Cloud, or public blobs on Azure. A bucket that is a website passes. |

The engine's own `validate` (quick start step 4) fails on errors and warnings. It needs `init`'s providers, so it runs beside the script, not in it.

## Security coverage

What holds today: `oidc-wildcard-sub`, `public-database-port`, `public-bucket`, `secret-variables`, `state-in-git`, `state-locking`, and `inline-suppression` above, plus `betterleaks` for secret scanning. The pinned TFLint rulesets validate provider inputs and catch a few high-signal security issues:

| Rule | What it stops |
| --- | --- |
| `aws_iam_policy_attachment_exclusive_attachment` | `aws_iam_policy_attachment` detaches the policy from every principal it does not list. |
| `aws_lambda_function_deprecated_runtime` | A runtime past its deprecation date gets no security patches. |
| `aws_iam_policy_too_long_policy`, `aws_iam_group_policy_too_long`, `aws_iam_policy_sid_invalid_characters` | An IAM policy AWS rejects at apply. |
| `aws_s3_bucket_invalid_acl`, `aws_security_group_invalid_protocol`, `aws_security_group_rule_invalid_protocol` | An ACL or protocol AWS rejects at apply. |
| `google_project_iam_{member,binding,policy,audit_config}_invalid_member` | An IAM member in a form Google rejects. |

### Not covered

No IaC posture scanner currently meets the bar of offline execution, complete rule listing, disabled inline suppressions, and hash-pinned installation:

| Candidate | What is missing |
| --- | --- |
| Checkov 3.4.15 (`uv tool install`) | Transitive Python dependencies install without hash pins; 1,208 checks require per-rule decisions. |
| KICS v2.2.3 (container image) | Requires a container runtime (no release binaries since v1.5.2); no complete query listing command or documented offline mode. |
| `trivy config` v0.77.0 | Checks come from an untagged `trivy-checks` pseudo-version updated at runtime; remote modules download unconditionally; project release pipeline was compromised in March 2026 (GHSA-69fq-xp46-6x23). |
| `tfsec`, Terrascan, Regula | Deprecated into Trivy or archived. |

The `inline-suppression` check already bans all candidate suppression comments (`checkov:skip`, `bridgecrew:skip` and `cortex:skip` with no reason, `trivy:ignore`, `tfsec:ignore`, `kics-scan`).

## Known limits

- The `h1:` count checks how many platforms a lock file covers, not which specific ones; `validate` proves the host platform.
- Modules unreferenced by any root module are formatted and linted, not validated.
- `check-terraform.ts` reads HCL with its own small reader: it does not check syntax (`fmt` and `validate` do) and evaluates nothing, so a pin is literal only when it is written as a value.
- AWS, Azure, and Google TFLint rulesets validate against their bundled provider SDK versions; newer resource attributes may flag until the ruleset is bumped.
- Archive module sources (HTTP, S3, GCS) are not checked for pins.
- `oidc-wildcard-sub` and `public-database-port` read what the resource says, and pass over a variable, a local and what a module gets. An `ssl_mode` of Cloud SQL from a variable is the exception: only one of its values asks for a client certificate. A Google Cloud condition on `repository_owner` alone passes, because the bindings of the service account can still name the repository: check those yourself. AWS itself refuses a role that trusts GitHub with no `sub`.
- `public-bucket` reads a policy that stands in the resource, or in a data source of the same folder. One that a module, a `local` or `source_policy_documents` puts together is not followed.
- `public-database-port` leaves `aws_network_acl` and `aws_network_acl_rule` alone. A network ACL keeps no state, so it has to let the answers in on ports 1024 to 65535, which holds every database port: the security group is what closes them. It also doesn't add up ranges smaller than a `/1`.
- Nothing here reads a plan, so nothing stops one that deletes a database. Set `deletion_protection = true` and keep the final snapshot on each database you can't lose, and read the `destroy` lines before you apply.
- A folder with no `backend`, `cloud` or `provider` block reads as a module: one that you apply with a provider set up from the environment alone is not reported.
- `terraform test` / `tofu test` is not run by static checks because real providers create infrastructure.

## Change a pin

1. Update the release in [`decisions.yaml`](decisions.yaml) or `rules/<ruleset>.yaml`, and in [`kits/repo/tools/tools.tsv`](../repo/tools/tools.tsv) and [`kits/repo/tools/macos.sh`](../repo/tools/macos.sh).
2. Install the new release and run `sh kits/terraform/refresh-rules.sh`.
3. Run `go test ./kits/terraform/...`: every added or removed rule fails until decided.
4. Run `go test ./kits/terraform -run TestTFLintConfig -update` to rewrite [`tflint/`](tflint) from [`rules/`](rules).
