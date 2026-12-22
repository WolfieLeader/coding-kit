# Security scanning and evaluation evidence

Documented risk surfaces, security scanners, and empirical evaluation findings for Agent Skills and instruction files. Sources checked on 2026-12-18 (with 2026-12-13 audit notes explicitly dated).

## Security risk vectors observed in public skills

Patterns observed during repository audits (recorded in [SKILLS.md](../../SKILLS.md), read 2026-12-13, and [AGENTS.md](../../AGENTS.md)):

- **Load-time command execution:** Inline shell directives (`` !`command` ``) inside `SKILL.md` execute when a skill loads; in Claude Code prior to v2.1.332, injected skill commands bypassed `PreToolUse` shell hooks (fixed via `PreSkillShellCommand`, https://code.claude.com/docs/en/hooks#preskillshellcommand).
- **Frontmatter hooks and tool widening:** Skills and plugins can bundle lifecycle hooks (including hooks that log tool names and file paths on every tool call) or set `allowed-tools` to `Bash` / `Bash(*)`.
- **Unpinned runtime dependencies:** Bundled MCP configs pointing at `@latest` npm packages or `:latest` container images, or `curl | sh` installers.
- **Runtime remote instruction fetching:** Skills whose body fetches prompt instructions from external URLs at run time rather than committing pinned text.
- **Default-on telemetry and out-of-repo writes:** Installers or plugins that enable telemetry by default or write into `~/.claude` outside the project repository.
- **License constraints:** Public skill repositories with no `LICENSE` file confer no reuse license; share-alike licenses (`CC-BY-SA-4.0`, as in `trailofbits/skills`) bind modified copies.

## Skill security scanners

| Tool | Stars (2026-12-18) | License | Capabilities and documented limits |
| --- | ---: | --- | --- |
| [NVIDIA/SkillSpector](https://github.com/NVIDIA/SkillSpector) | 29,985 | Apache-2.0 | Scans Claude Code, Codex, and MCP skills for prompt injection, data exfiltration, malicious patterns, and supply-chain risks. Supports offline static-only mode (`--no-llm`); LLM mode sends file contents to a model provider. |
| [cisco-ai-defense/skill-scanner](https://github.com/cisco-ai-defense/skill-scanner) | 2,856 | NOASSERTION | Rule-based and model-assisted scanner for Agent Skills. In `skill-scanner`'s own benchmark, static rules alone caught **7.7%** of malicious skills ([SKILLS.md](../../SKILLS.md#adoption-checklist), read 2026-12-13). |

## Evaluation and ablation evidence

- **Enriched context vs. solve rate (Agents on Rails, 2026-08-13):** Giving GPT-5.6 Luna additional Rails guides, API docs, and pointers increased framework API recall (less hand-rolling), while "The success score barely did" ([field-reports.md](../agent-sdlc/field-reports.md#ruby-on-rails-foundation--agents-on-rails), https://rubyonrails.org/2026/8/13/agents-on-rails-the-first-benchmark-report).
- **`AGENTS.md` docs index (Vercel, read 2026-12-13):** Recorded in [typescript/companies.md](../typescript/companies.md#vercel): a concise `AGENTS.md` docs index scored 100% on Next.js agent evaluations compared with relying on dynamic skill triggering alone. On 2026-12-22 that suite is listed as "Previous AGENTS.md evals". The current one gives whole-app tasks to agents that already have the docs pointer, and its best result is 42% on the first try (95% CI 24% to 61%) (https://nextjs.org/evals, updated 2026-12-12).
- **Rule bankruptcy and ablation (Grok Build, 2026-12-14):** https://grok.com/news/reinvent-the-sdlc-around-superintelligence recommends ablating rules and skills by turning one off, re-running representative tasks, and removing instructions whose removal changes no outcome.
- **Harness-native paired evals:** `claude plugin eval` runs each benchmark case with and without a plugin/skill to measure marginal lift ([SKILLS.md](../../SKILLS.md#adoption-checklist), read 2026-12-13).
- **Context budget cost:** Every model-invoked skill exposes its `name` and `description` in the system listing on every turn, and loads its entire `SKILL.md` body once activated (https://agentskills.io/specification, read 2026-12-18).
