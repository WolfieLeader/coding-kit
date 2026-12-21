# Repository layouts

The folders at the top of 17 public repositories that ship rules, linter configs, templates or agent skills, and what sits one level down in the folders that hold them. Each repository was read at the commit named beside it. Dot folders and dotfiles at the root are left out; root files are counted, not listed. Snapshot basis and method: [README.md](README.md).

## Rule and check collections

### [github/codeql](https://github.com/github/codeql/tree/ccd3eda728b17545911a130c6803d9b93aaed12a)

- Read at: commit `ccd3eda728b1` (2026-12-18), default branch `main`; 10,542 stars and license `MIT` on 2026-12-21.
- Root folders (18): `actions/` `change-notes/` `config/` `cpp/` `crates/` `csharp/` `docs/` `go/` `java/` `javascript/` `misc/` `python/` `ql/` `ruby/` `rust/` `shared/` `swift/` `unified/`. Root files: 15.
- `go/` (23 entries, 13 folders; the first 14 by name): `BUILD.bazel` `CODE_OF_CONDUCT.md` `CONTRIBUTING.md` `Makefile` `README.md` `SECURITY.md` `actions/` `alert_weighting.properties` `build/` `codeql-extractor.yml` `codeql-tools/` `docs/` `documentation/` `downgrades/`.
- `go/ql/` (8 entries, 8 folders): `config/` `consistency-queries/` `docs/` `examples/` `integration-tests/` `lib/` `src/` `test/`.

### [semgrep/semgrep-rules](https://github.com/semgrep/semgrep-rules/tree/bcee624f7732fd29d7fea9a3256a4aa9d3a9bbe3)

- Read at: commit `bcee624f7732` (2026-12-14), default branch `develop`; 1,336 stars and license `NOASSERTION` (GitHub could not match it to a known license) on 2026-12-21.
- Root folders (32): `ai/` `apex/` `bash/` `c/` `clojure/` `csharp/` `dockerfile/` `elixir/` `generic/` `go/` `html/` `java/` `javascript/` `json/` `kotlin/` `libsonnet/` `ocaml/` `package_managers/` `php/` `problem-based-packs/` `python/` `ruby/` `rust/` `scala/` `scripts/` `solidity/` `stats/` `swift/` `terraform/` `trusted_python/` `typescript/` `yaml/`. Root files: 10.
- `yaml/` (7 entries, 7 folders): `argo/` `docker-compose/` `github-actions/` `gitlab/` `kubernetes/` `openapi/` `semgrep/`.
- `dockerfile/` (4 entries, 4 folders): `audit/` `best-practice/` `correctness/` `security/`.

### [aquasecurity/trivy-checks](https://github.com/aquasecurity/trivy-checks/tree/9d5b43e6916d64d95ef46d61910160248dfe71bb)

- Read at: commit `9d5b43e6916d` (2026-12-15), default branch `main`; 89 stars and license `MIT` on 2026-12-21.
- Root folders (10): `avd_docs/` `checks/` `cmd/` `commands/` `examples/` `integration/` `internal/` `lib/` `pkg/` `test/`. Root files: 9.
- `checks/` (3 entries, 3 folders): `cloud/` `docker/` `kubernetes/`.
- `checks/docker/` (86 entries, 1 folder; the first 14 by name): `README.md` `add_instead_of_copy.rego` `add_instead_of_copy.yaml` `add_instead_of_copy_test.rego` `apt_get_missing_no_install_recommends.rego` `apt_get_missing_no_install_recommends.yaml` `apt_get_missing_no_install_recommends_test.rego` `apt_get_missing_yes_flag_to_avoid_manual_input.rego` `apt_get_missing_yes_flag_to_avoid_manual_input.yaml` `apt_get_missing_yes_flag_to_avoid_manual_input_test.rego` `copy_from_references_current_from_alias.rego` `copy_from_references_current_from_alias.yaml` `copy_from_references_current_from_alias_test.rego` `copy_with_more_than_two_arguments_not_ending_with_slash.rego`.

### [trunk-io/plugins](https://github.com/trunk-io/plugins/tree/313d5a10f57023e57943429b79da241b5301aa7d)

- Read at: commit `313d5a10f570` (2026-12-17), default branch `main`; 177 stars and license `MIT` on 2026-12-21.
- Root folders (6): `actions/` `linters/` `repo-tools/` `runtimes/` `tests/` `tools/`. Root files: 12.
- `linters/` (118 entries, 117 folders; the first 14 by name): `actionlint/` `ansible-lint/` `autopep8/` `bandit/` `biome/` `black/` `brakeman/` `buf/` `buildifier/` `cfnlint/` `checkov/` `circleci/` `clang-format/` `clang-tidy/`.
- `linters/golangci-lint/` (3 entries, 1 folder): `golangci_lint.test.ts` `plugin.yaml` `test_data/`.
- `tools/` (72 entries, 72 folders; the first 14 by name): `1password-cli/` `act/` `action-validator/` `adr/` `age/` `agebox/` `air/` `alp/` `amazon-ecr-credential-helper/` `asciinema/` `assh/` `aws-amplify/` `awscli/` `bazel-differ/`.

## Multi-linter runners with config templates

### [super-linter/super-linter](https://github.com/super-linter/super-linter/tree/2ceff9bf7a7d19b102e71af6206fb0fd879f942e)

- Read at: commit `2ceff9bf7a7d` (2026-11-26), default branch `main`; 10,706 stars and license `MIT` on 2026-12-21.
- Root folders (8): `TEMPLATES/` `dependencies/` `dev-dependencies/` `docs/` `lib/` `scripts/` `slim/` `test/`. Root files: 12.
- `TEMPLATES/`: 48 entries, 38 of them dotfiles, named as each file lands in a repository, among them `.golangci.yml`, `.hadolint.yaml`, `.gitleaks.toml`, `.tflint.hcl`, `actionlint.yml` and `zizmor.yaml`.

### [oxsecurity/megalinter](https://github.com/oxsecurity/megalinter/tree/43f9b1114a5c5ac7f92cf32651ee4dffd7087b71)

- Read at: commit `43f9b1114a5c` (2026-12-20), default branch `main`; 2,680 stars and license `AGPL-3.0` on 2026-12-21.
- Root folders (10): `TEMPLATES/` `com.github.copilot/` `docs/` `flavors/` `linters/` `mega-linter-runner/` `megalinter/` `server/` `sh/` `skills/`. Root files: 27.
- `TEMPLATES/`: 52 entries, 39 of them dotfiles, named as each file lands in a repository, among them `.golangci.yml`, `.hadolint.yaml`, `.tflint.hcl`, `.yamllint.yml` and `.markdownlint.json`.
- `megalinter/descriptors/` (61 entries, 4 folders; the first 14 by name): `action.megalinter-descriptor.yml` `additional/` `all_flavors.json` `ansible.megalinter-descriptor.yml` `api.megalinter-descriptor.yml` `arm.megalinter-descriptor.yml` `bash.megalinter-descriptor.yml` `bicep.megalinter-descriptor.yml` `c.megalinter-descriptor.yml` `clojure.megalinter-descriptor.yml` `cloudformation.megalinter-descriptor.yml` `copypaste.megalinter-descriptor.yml` `cpp.megalinter-descriptor.yml` `csharp.megalinter-descriptor.yml`.

## Template collections

### [devcontainers/templates](https://github.com/devcontainers/templates/tree/39b7d06eca025291ec630e8378b6ea916ab56811)

- Read at: commit `39b7d06eca02` (2026-12-08), default branch `main`; 1,456 stars and license `MIT` on 2026-12-21.
- Root folders (3): `build/` `src/` `test/`. Root files: 7.
- `src/` (40 entries, 40 folders; the first 14 by name): `alpine/` `anaconda-postgres/` `anaconda/` `cpp-mariadb/` `cpp/` `debian/` `docker-existing-docker-compose/` `docker-existing-dockerfile/` `docker-in-docker/` `docker-outside-of-docker-compose/` `docker-outside-of-docker/` `dotnet-fsharp/` `dotnet-mssql/` `dotnet-postgres/`.
- `test/` (40 entries, 40 folders; the first 14 by name): `alpine/` `anaconda-postgres/` `anaconda/` `cpp-mariadb/` `cpp/` `debian/` `docker-in-docker/` `docker-outside-of-docker-compose/` `docker-outside-of-docker/` `dotnet-fsharp/` `dotnet-mssql/` `dotnet-postgres/` `dotnet/` `go-postgres/`.

### [actions/starter-workflows](https://github.com/actions/starter-workflows/tree/e3c451d60f119b71caebf13c98ac45da6e15b4b7)

- Read at: commit `e3c451d60f11` (2026-08-03), default branch `main`; 12,371 stars and license `NOASSERTION` (GitHub could not match it to a known license) on 2026-12-21.
- Root folders (7): `automation/` `ci/` `code-scanning/` `deployments/` `icons/` `pages/` `script/`. Root files: 4.
- `ci/` (54 entries, 1 folder; the first 14 by name): `ada.yml` `android.yml` `ant.yml` `blank.yml` `c-cpp.yml` `clojure.yml` `cmake-multi-platform.yml` `cmake-single-platform.yml` `crystal.yml` `d.yml` `dart.yml` `datadog-synthetics.yml` `deno.yml` `django.yml`.

### [github/gitignore](https://github.com/github/gitignore/tree/2dd7806f98e9d52e8568c52afe126c0721f38dcf)

- Read at: commit `2dd7806f98e9` (2026-12-11), default branch `main`; 176,622 stars and license `CC0-1.0` on 2026-12-21.
- Root: 2 folders (`Global/` `community/`) and 167 files, nearly all `<Name>.gitignore` templates.

## Agent skill and agent collections

### [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0)

- Read at: commit `c82f95bc9d46` (2026-12-04), default branch `main`; 210,498 stars and no license GitHub could detect on 2026-12-21.
- Root folders (3): `skills/` `spec/` `template/`. Root files: 2.
- `skills/` (19 entries, 19 folders; the first 14 by name): `academy-guide/` `algorithmic-art/` `brand-guidelines/` `canvas-design/` `claude-api/` `discernment-nudge/` `doc-coauthoring/` `docx/` `frontend-design/` `internal-comms/` `mcp-builder/` `pdf/` `pptx/` `skill-creator/`.
- `template/` (1 entry, no folders): `SKILL.md`.

### [obra/superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195)

- Read at: commit `522986dabe61` (2026-12-12), default branch `main`; 341,713 stars and license `MIT` on 2026-12-21.
- Root folders (6): `assets/` `docs/` `hooks/` `scripts/` `skills/` `tests/`. Root files: 9.
- `skills/` (15 entries, 15 folders; the first 14 by name): `brainstorming/` `diagnosing-superpowers/` `dispatching-parallel-agents/` `executing-plans/` `finishing-a-development-branch/` `receiving-code-review/` `requesting-code-review/` `subagent-driven-development/` `systematic-debugging/` `test-driven-development/` `using-git-worktrees/` `using-superpowers/` `verification-before-completion/` `writing-plans/`.
- `hooks/` (4 entries, no folders): `hooks-cursor.json` `hooks.json` `run-hook.cmd` `session-start`.

### [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills/tree/6d9652ef3c1d10676d2bd61284e66c86cd3c6b41)

- Read at: commit `6d9652ef3c1d` (2026-12-19), default branch `main`; 126,051 stars and license `MIT` on 2026-12-21.
- Root folders (8): `agents/` `commands/` `docs/` `evals/` `hooks/` `references/` `scripts/` `skills/`. Root files: 6.
- `skills/` (26 entries, 26 folders; the first 14 by name): `accessibility-engineering/` `api-and-interface-design/` `browser-testing-with-devtools/` `ci-cd-and-automation/` `code-review-and-quality/` `code-simplification/` `constraint-driven-development/` `context-engineering/` `debugging-and-error-recovery/` `deprecation-and-migration/` `documentation-and-adrs/` `doubt-driven-development/` `frontend-ui-engineering/` `git-workflow-and-versioning/`.
- `agents/` (5 entries, no folders): `accessibility-auditor.md` `code-reviewer.md` `security-auditor.md` `test-engineer.md` `web-performance-auditor.md`.
- `references/` (8 entries, no folders): `accessibility-checklist.md` `agent-first-clis.md` `definition-of-done.md` `observability-checklist.md` `orchestration-patterns.md` `performance-checklist.md` `security-checklist.md` `testing-patterns.md`.
- `hooks/` (9 entries, no folders): `SDD-CACHE.md` `SIMPLIFY-IGNORE.md` `sdd-cache-post.sh` `sdd-cache-pre.sh` `sdd-cache-test.sh` `session-start-test.sh` `session-start.sh` `simplify-ignore-test.sh` `simplify-ignore.sh`.

### [github/awesome-copilot](https://github.com/github/awesome-copilot/tree/ff621dadd3b03a0494ee6cc1ed6a51972288839f)

- Read at: commit `ff621dadd3b0` (2026-12-20), default branch `main`; 42,318 stars and license `MIT` on 2026-12-21.
- Root folders (10): `agents/` `cookbook/` `docs/` `extensions/` `hooks/` `instructions/` `plugins/` `skills/` `website/` `workflows/`. Root files: 12.
- `skills/` (478 entries, 478 folders; the first 14 by name): `3d-printing/` `acquire-codebase-knowledge/` `acreadiness-assess/` `acreadiness-generate-instructions/` `acreadiness-policy/` `activity-log/` `ad-campaign-analyzer/` `add-educational-comments/` `adobe-after-effects-integrations/` `adobe-after-effects-scripting/` `adobe-illustrator-integrations/` `adobe-illustrator-scripting/` `agent-architecture/` `agent-governance/`.
- `agents/` (225 entries, no folders; the first 14 by name): `CSharpExpert.agent.md` `Thinking-Beast-Mode.agent.md` `Ultimate-Transparent-Thinking-Beast-Mode.agent.md` `WinFormsExpert.agent.md` `accessibility-runtime-tester.agent.md` `accessibility.agent.md` `address-comments.agent.md` `adobe-creative-cloud.agent.md` `adr-generator.agent.md` `aem-frontend-specialist.agent.md` `agent-governance-reviewer.agent.md` `ai-readiness-reporter.agent.md` `amplitude-experiment-implementation.agent.md` `api-architect.agent.md`.

### [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5)

- Read at: commit `c8b882174a4a` (2026-12-10), default branch `main`; 9,077 stars and license `CC-BY-SA-4.0` on 2026-12-21.
- Root folders (1): `plugins/`. Root files: 7.
- `plugins/` (48 entries, 48 folders; the first 14 by name): `agentic-actions-auditor/` `audit-context-building/` `building-secure-contracts/` `burpsuite-project-parser/` `c-review/` `chrome-mcp-troubleshooting/` `code-improver/` `constant-time-analysis/` `culture-index/` `cvss-scoring/` `devcontainer-setup/` `differential-review/` `dimensional-analysis/` `dwarf-expert/`.
- `plugins/differential-review/` (4 entries, 3 folders): `README.md` `agents/` `commands/` `skills/`.

## Lint config packages

### [google/gts](https://github.com/google/gts/tree/bd623c03dc9f319b64564cac7478162734739599)

- Read at: commit `bd623c03dc9f` (2026-01-16), default branch `main`; 5,303 stars and license `Apache-2.0` on 2026-12-21.
- Root folders (3): `src/` `template/` `test/`. Root files: 13.
- `template/` (1 entry, no folders): `index.ts`.

### [antfu/eslint-config](https://github.com/antfu/eslint-config/tree/bb2013690a517ea9b369d36d79a5708356326a64)

- Read at: commit `bb2013690a51` (2026-10-23), default branch `main`; 6,279 stars and license `MIT` on 2026-12-21.
- Root folders (5): `bin/` `fixtures/` `scripts/` `src/` `test/`. Root files: 10.
- `fixtures/` (5 entries, 4 folders): `eslint.config.ts` `input/` `jsx-a11y-errors/` `jsx-a11y-valid/` `output/`.

### [haydenbleasel/ultracite](https://github.com/haydenbleasel/ultracite/tree/5403bb9514e0acd001c8c760f7c96bc3a2d87ad4)

- Read at: commit `5403bb9514e0` (2026-12-19), default branch `main`; 3,410 stars and license `MIT` on 2026-12-21.
- Root folders (7): `apps/` `benchmark/` `packages/` `patches/` `research/` `scripts/` `skills/`. Root files: 12.
- `packages/` (2 entries, 2 folders): `cli/` `typescript-config/`.
