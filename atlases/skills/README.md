# Agent skills atlas

How the open Agent Skills ecosystem specifies, distributes, pins, scans, and evaluates skills for coding agents. Facts only; curated adoption guidance for `coding-kit` lives separately in [SKILLS.md](../../SKILLS.md).

## Snapshot

- Date: 2026-12-18, for the Agent Skills specification (`agentskills.io`) and live GitHub API repository metadata.
- Additional repository pins and audit observations carried over from 2026-12-13 readings are explicitly dated beside each row.

## Numbers

| Count | What was counted |
| ---: | --- |
| 6 | Frontmatter fields defined in the Agent Skills specification (`name`, `description`, `license`, `compatibility`, `metadata`, and experimental `allowed-tools`; [specification-and-tooling.md](specification-and-tooling.md)). |
| 13 | Major public skill, specification, installer, and scanner repositories inventoried with live GitHub API metadata on 2026-12-18 ([repos.md](repos.md)). |
| 1 | Standalone web skill catalog exposing `/.well-known/skills.json`, `/llms.txt`, and raw `SKILL.md` URLs (`skills.kitlangton.com`; [repos.md](repos.md)). |
| 2 | Dedicated open-source skill security scanners documented (`NVIDIA/SkillSpector` and `cisco-ai-defense/skill-scanner`; [security-and-evals.md](security-and-evals.md)). |

## Files

| File | Contents |
| --- | --- |
| [specification-and-tooling.md](specification-and-tooling.md) | The Agent Skills (`agentskills.io`) format, frontmatter constraints, progressive-disclosure layout, and distribution/pinning tools. |
| [repos.md](repos.md) | Live-verified catalog of public skill repositories, spec repositories, and curated lists (stars, licenses, default branches, scope). |
| [security-and-evals.md](security-and-evals.md) | Documented skill security risk vectors, static/LLM scanners, and empirical evaluation/ablation findings. |

## Method

- The Agent Skills specification at https://agentskills.io/specification was fetched and read on 2026-12-18.
- Repository star counts, SPDX license IDs, default branches, descriptions, and latest push dates were queried through the GitHub REST API on 2026-12-18.
- Empirical benchmark findings come from the primary reports cited in [security-and-evals.md](security-and-evals.md) and cross-linked with [agent-sdlc](../agent-sdlc/README.md).

## Coverage limits

- This atlas catalogs ecosystem facts, specifications, and major public repositories rather than scoring every individual skill file inside those repositories.
- Harness-specific frontmatter extensions (such as Claude Code's `paths:` or hook directives) evolve per release and are checked against each harness's current documentation rather than frozen here.
- Star counts reflect the 2026-12-18 snapshot and do not measure skill quality or safety.
