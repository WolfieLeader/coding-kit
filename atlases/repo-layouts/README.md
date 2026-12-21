# Repository layouts atlas

How 17 public repositories that ship rules, linter configs, templates or agent skills arrange their top-level folders, and what sits one level down in the folders that hold that content. Facts only; it records no decision about this repository's own layout.

## Snapshot

- Date: 2026-12-21. Each repository was read at the commit named beside it in [repos.md](repos.md); star counts and licenses are as GitHub reported them that day.

## Numbers

Counts over the root folders of the 17 repositories (dot folders left out).

| Count | What was counted |
| ---: | --- |
| 17 | Repositories read: 4 rule and check collections, 2 multi-linter runners, 3 template collections, 5 agent skill and agent collections, 3 lint config packages ([repos.md](repos.md)). |
| 2 | Repositories with one root folder per language: `github/codeql` (`cpp/`, `csharp/`, `go/`, `java/`, `javascript/`, `python/`, `ruby/`, `rust/`, `swift/`, beside `shared/` and `misc/`) and `semgrep/semgrep-rules` (32 root folders, among them `dockerfile/`, `terraform/` and `yaml/`, which holds `kubernetes/` and `github-actions/`). |
| 1 | Repository with one root folder that groups its targets: `aquasecurity/trivy-checks` (`checks/cloud/`, `checks/docker/`, `checks/kubernetes/`), each check beside its test (`add_instead_of_copy.rego`, `add_instead_of_copy_test.rego`). |
| 1 | Repository with one folder per tool holding the tool's config, test and test data: `trunk-io/plugins` (`linters/golangci-lint/` holds `plugin.yaml`, `golangci_lint.test.ts` and `test_data/`; 117 linter folders). |
| 2 | Repositories with a root `TEMPLATES/` folder of configs named as each file lands in a repository (`.golangci.yml`, `.hadolint.yaml`): `super-linter/super-linter` (48 entries) and `oxsecurity/megalinter` (52 entries). |
| 2 | Repositories with a root `template/` folder holding one starter file: `anthropics/skills` (`SKILL.md`) and `google/gts` (`index.ts`). |
| 1 | Repository with templates and their tests in two parallel root folders: `devcontainers/templates` (`src/<name>/` and `test/<name>/`, 40 each). |
| 6 | Repositories with a root `skills/` folder: `anthropics/skills`, `obra/superpowers`, `addyosmani/agent-skills`, `github/awesome-copilot`, `oxsecurity/megalinter`, `haydenbleasel/ultracite`. `trailofbits/skills` keeps skills inside `plugins/<name>/skills/`. |
| 2 | Repositories with a root `agents/` folder of agent files: `addyosmani/agent-skills` (5) and `github/awesome-copilot` (225). |
| 3 | Repositories with a root `hooks/` folder: `obra/superpowers`, `addyosmani/agent-skills`, `github/awesome-copilot`. |
| 6 | Repositories with a root `scripts/` folder: `semgrep/semgrep-rules`, `super-linter/super-linter`, `obra/superpowers`, `addyosmani/agent-skills`, `haydenbleasel/ultracite`, `antfu/eslint-config`. |
| 6 | Repositories with a root `docs/` folder: `github/codeql`, `super-linter/super-linter`, `oxsecurity/megalinter`, `obra/superpowers`, `addyosmani/agent-skills`, `github/awesome-copilot`. |
| 1 | Repository with a root `packages/` folder: `haydenbleasel/ultracite` (`cli/`, `typescript-config/`). |
| 1 to 32 | Root folders per repository: fewest `trailofbits/skills` (`plugins/`), most `semgrep/semgrep-rules`. |

## Files

| File | Contents |
| --- | --- |
| [repos.md](repos.md) | Per repository: the commit read, stars, license, default branch, root folders, root file count, and the listing of the folders that hold its rules, templates, skills or agents. |

## Method

- Repositories were found with `gh search repos` on 2026-12-21 (queries such as `agent skills`, `semgrep rules`, `linter configs`) and chosen because they ship rules, linter configs, templates or agent skills. Well-known repositories in those groups were added by name.
- For each, the GitHub REST API gave the repository metadata and the default branch's head commit (`repos/{repo}/commits/HEAD`); the root tree was read at that commit (`repos/{repo}/git/trees/{sha}`), and each listed folder through `repos/{repo}/contents/{path}?ref={sha}`.
- Counts come from those listings by script, not by hand.

## Coverage limits

- Only folder names and counts were read; how each repository builds, tests or releases what sits in them was not read.
- Folder listings show at most the first 14 entries by name; the entry count is the full count.
- The 17 repositories are not a sample of all repositories of their kind, and star counts measure attention, not layout quality.
