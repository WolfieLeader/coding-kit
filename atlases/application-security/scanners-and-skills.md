# Studies, scanner behavior and security skills

What studies measured about code that models write, how three scanners behaved here, and what eight public repositories of security skills hold. Read on 2026-12-23.

## Studies

| Finding | Source |
| --- | --- |
| "no reported SQL injection vulnerabilities for more than a decade across the hundreds of applications using these secure database interfaces", where the type of the query text admits only text from the program itself | Google, November 2025, [Safe Coding](https://storage.googleapis.com/gweb-research2023-media/pubtools/1028179.pdf) |
| "hundreds of complex web applications" on Google's safe HTML types "averaged less than one XSS vulnerability report per year in total" | The same |
| "in smaller repositories, a simple grep-based presubmit check can suffice" to keep the unsafe API out | The same |
| 3,500 programs from 7 models: 55.8% had a flaw. Asking for secure code lowered the mean by 4 points. Six tools together missed 97.8% of the flaws that were proven | [arXiv 2604.05292](https://arxiv.org/abs/2604.05292) |
| Findings of an analyzer given while the model writes cost 0.9 to 1.9 times the tokens of plain generation; repairing afterwards in rounds cost up to 24.1 times. With one model on one benchmark, programs that worked and were secure went from 52.5% to 64.4%, and to 66.2% with the best repair loop | [arXiv 2611.26312](https://arxiv.org/abs/2611.26312) |
| The same paper: the analyzers flagged at most 5.6% of the programs that worked and weren't secure, and on a second benchmark some of the fewer warnings came from programs that no longer worked | The same |
| 500 false reports of CodeQL for Java: 36.6% missed a condition or a sanitizer on the path, 29.4% were harmless where they were, 27.6% lacked a trust boundary. Changes to the queries removed 81.8% of the false reports that were reviewed and kept 7 of 8 true ones | [arXiv 2609.04535](https://arxiv.org/abs/2609.04535) |
| Server-side request forgery was the most common flaw, 32 of 175. One tool alone saw 78.3% of the flaws | [AppSecSanta, 2026](https://appsecsanta.com/research/ai-code-security-study-2026) |

## Scanner behavior seen here

| Scanner | Behavior | How it was checked |
| --- | --- | --- |
| gosec v2.30.0 | G201 and G202 look only at an assignment or a bare call, so `return db.Query(…)` isn't looked at | `rules/sql.go` |
| gosec v2.31.0 | The SQL taint rule G701 has only `database/sql` as the place where a query runs | Its source, and the Go SQL samples |
| gosec | G204 reports each program argument that isn't a constant | Run |
| gosec | G704 doesn't follow a body that was decoded into a struct | Run |
| gosec | G703 doesn't know `filepath.IsLocal`, and G710 doesn't see a check of the host, so both report checked input | Run |
| gosec | G407 reports `Seal(nil, nil, …)` of a `NewGCMWithRandomNonce` cipher, which wants no nonce | Run |
| CodeQL 2.27.7 | [Supported frameworks](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/): Express, Fastify, Koa and NestJS, and Chi, Echo, Gin, GORM and sqlx. Hono and pgx aren't listed | Its documentation |
| Betterleaks | Finds the sample secret in TypeScript and Go, and misses `pub const JWT_SECRET: str = "…"` in Blood | Run |

Releases, licenses and false-positive counts of these tools: [security-tools](../security-tools/static-analysis.md).

## Skills

Each repository was cloned, and its security skills were read and tried on this repository. Licenses, stars and the skills that aren't about security are in the [skills](../skills/repos.md) atlas.

| Repository | Security skills | What counts as a finding |
| --- | --- | --- |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills/tree/702dac3bb2282d8c88c003acb15070e21331cd08) (MIT) | [security-and-hardening](https://github.com/addyosmani/agent-skills/blob/702dac3bb2282d8c88c003acb15070e21331cd08/skills/security-and-hardening/SKILL.md) | No bar: a list of what to always do, what to ask about first and what never to do |
| [anthropics/claude-code-security-review](https://github.com/anthropics/claude-code-security-review/tree/a0362462011c6751cb518d56f8343738fa10e960) (MIT) | [security-review](https://github.com/anthropics/claude-code-security-review/blob/a0362462011c6751cb518d56f8343738fa10e960/.claude/commands/security-review.md) | More than 80% sure that it can be exploited. A second pass scores each one from 1 to 10 and drops those under 8 |
| [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official/tree/c9308d8f85c0dd11919e9c9620743e5246980241) (Apache-2.0) | [claude-security](https://github.com/anthropics/claude-plugins-official/blob/c9308d8f85c0dd11919e9c9620743e5246980241/plugins/claude-security/skills/claude-security/SKILL.md), [threat-model](https://github.com/anthropics/claude-plugins-official/blob/c9308d8f85c0dd11919e9c9620743e5246980241/plugins/claude-security/skills/threat-model/SKILL.md) | Its own findings, and those of other scanners, are checked against the code. A report can also be checked against the repository's threat model |
| [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill/tree/ff8913ca900023b4b50b7d0db54fb9c321d7d29f) (MIT) | [security-audit](https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/SKILL.md) | It names the attacker, the input, the control that fails and the result. In a full audit only a confirmed one gets a severity |
| [getsentry/skills](https://github.com/getsentry/skills/tree/6bc9c0e69772c3511c424a063e78f396566927dd) (Apache-2.0, some text CC BY-SA) | [security-review](https://github.com/getsentry/skills/blob/6bc9c0e69772c3511c424a063e78f396566927dd/skills/security-review/SKILL.md), [gha-security-review](https://github.com/getsentry/skills/blob/6bc9c0e69772c3511c424a063e78f396566927dd/skills/gha-security-review/SKILL.md) | The input is traced to an attacker. A pattern with an unclear source is a note, and a theoretical one isn't reported |
| [github/awesome-copilot](https://github.com/github/awesome-copilot/tree/72b50b3a8e3730d0d4f715cb8202740894414f74) (MIT) | [security-review](https://github.com/github/awesome-copilot/blob/72b50b3a8e3730d0d4f715cb8202740894414f74/skills/security-review/SKILL.md), [mcp-security-audit](https://github.com/github/awesome-copilot/blob/72b50b3a8e3730d0d4f715cb8202740894414f74/skills/mcp-security-audit/SKILL.md) and others | A last pass checks each finding again before the report |
| [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431) (no license at the root) | [security-best-practices](https://github.com/openai/skills/blob/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/security-best-practices/SKILL.md), [security-threat-model](https://github.com/openai/skills/blob/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/security-threat-model/SKILL.md) | Guides per language and framework (Python, JavaScript and TypeScript, Go). The threat model ranks by likelihood and impact |
| [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) (CC BY-SA 4.0) | [differential-review](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/differential-review/skills/differential-review/SKILL.md), [sharp-edges](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/sharp-edges/skills/sharp-edges/SKILL.md), [vulnerability-triage-brocards](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/vulnerability-triage-brocards/skills/vulnerability-triage-brocards/SKILL.md) and others | Rules of thumb for dismissing a report, such as no threat model, or behavior that the documentation describes |
