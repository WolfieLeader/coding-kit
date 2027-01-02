# Skills

`coding-kit` ships one skill, [`coding-kit`](skills/coding-kit/SKILL.md): adopt the kit, prove the setup catches planted bugs, and report what the kit gets wrong. For everything else, install maintained skills from the people who build each library or tool.

**The one rule:** install a skill only for a library or tool the project uses, pinned to a full 40-character commit. Skip always-on process and workflow skills (planning, TDD, debugging routines): the repository's `AGENTS.md` and its checks hold those rules, and every installed skill's description takes context in every session.

## Install the `coding-kit` skill

```sh
npx skills add WolfieLeader/coding-kit@v0.6.1 --skill coding-kit
```

Commit the `skills-lock.json` it writes, which locks the skill to a commit and a content hash. The installer sends an anonymous install count to [skills.sh](https://www.skills.sh/docs/cli); `DISABLE_TELEMETRY=1` turns that off. `coding-kit` itself sends nothing. Two other ways:

- `gh skill install WolfieLeader/coding-kit coding-kit@v0.6.1`
- In a TypeScript repository, the npm package ships the same file at `node_modules/coding-kit/skills/coding-kit/SKILL.md`. pnpm 12.11+ links it into the agent skill folders that exist (`.agents/skills`, `.claude/skills`) once `pnpm-workspace.yaml` approves it by name: `permissions: { coding-kit: { skills: [coding-kit] } }`, as the [workspace template](kits/typescript/templates/pnpm-workspace.yaml) does.

`node .github/scripts/check-skills.ts` validates the skill and the [reviewer agents](agents/README.md): frontmatter, and no load-time shell commands, `Bash` grants, floating `latest` pins, pipe-to-shell commands, remote instructions or frontmatter hooks.

## Recommended

The table and catalog below display 7-character commit prefixes for readability. Resolve each prefix to its full 40-character commit SHA before pinning, and read the folder at that commit before installing (see the [adoption checklist](#adoption-checklist)). The catalog has the caveats.

| The project uses | Install | Version / commit prefix |
| --- | --- | --- |
| Effect 4 | [Effect-TS/skills](https://github.com/Effect-TS/skills) | `155c50c` |
| Hono | [honojs/skills](https://github.com/honojs/skills) | `e54ce51` |
| Next.js | [vercel/next.js](https://github.com/vercel/next.js/tree/canary/skills) `skills/` | `7d0d4a8` |
| `@anomaly/tear` | Its own skill ships in the package: `node_modules/@anomaly/tear/skills/tear/SKILL.md` | The package version |
| Playwright | [microsoft/playwright-cli](https://github.com/microsoft/playwright-cli), with the `@playwright/cli` version it calls | `9d4d8e9` |
| A move from ESLint or Prettier | [oxc-project/oxc](https://github.com/oxc-project/oxc/tree/main/.agents/skills) `migrate-oxlint`, `migrate-oxfmt` | `f6bebcc` |
| Protobuf, gRPC or Connect | [bufbuild/claude-plugins](https://github.com/bufbuild/claude-plugins) `plugins/protobuf` | `f11bef1` |
| GitHub Actions | [basecamp/house-skills](https://github.com/basecamp/house-skills) `harden-github-actions`, a fix-or-suppress policy for each zizmor audit | `e57c404` |
| Terraform or OpenTofu | [hashicorp/agent-skills](https://github.com/hashicorp/agent-skills) | `5e30fa5` |
| Blood | Its own skill ships in each release: `share/skill` of the installed compiler ([Blood kit](kits/blood/README.md#quick-start)) | The compiler's version |
| Docker or Compose | [docker/skills](https://github.com/docker/skills): the skill folders, not the plugin | `8dda034` |
| Cloudflare Durable Objects | [cloudflare/skills](https://github.com/cloudflare/skills) `skills/durable-objects`: the folder, not the plugin | `632f781` |
| A security review | [trailofbits/skills](https://github.com/trailofbits/skills), unedited (CC-BY-SA-4.0) | `c8b8821` |
| Web UI | [anthropics/skills](https://github.com/anthropics/skills/tree/main/skills/frontend-design) `frontend-design`, and [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) with the large-text fix noted below | `c82f95b`, `afa8da9` |
| shadcn/ui | [shadcn-ui/ui](https://github.com/shadcn-ui/ui/tree/main/skills/shadcn) `skills/shadcn`, with the CLI pinned first | `c666d3c` |
| Expo or React Native | [expo/skills](https://github.com/expo/skills) without the MCP server and EAS skills, and [callstackincubator/agent-skills](https://github.com/callstackincubator/agent-skills) | `6ec5639`, `59e9d17` |
| PostgreSQL, MySQL or SQLite from TypeScript | [reylosql/database-deslop](https://github.com/reylosql/database-deslop/tree/main/skills/database-deslop) `skills/database-deslop` | `9772780` |
| User docs | [canonical/copilot-collections](https://github.com/canonical/copilot-collections) `documentation-diataxis`, `documentation-verify` | `481cc93` |

Go, TanStack Start, Rust, Python and Kubernetes have no recommended external skill yet. The [Go analyzers](kits/go/analyzers/README.md) and `golangci-lint` profiles, the package's TanStack rules, the [SQL kit](kits/sql/README.md), the [Rust kit](kits/rust/README.md) and [analyzers](kits/rust/analyzers/README.md), the [Python kit](kits/python/README.md) and [analyzers](kits/python/analyzers/README.md), and the [Kubernetes kit](kits/kubernetes/README.md) check what a check can hold, and the catalog lists skills worth reading.

## Catalog

Library and tool skills below can be adopted where their row says so (resolving each 7-character commit prefix to its full 40-character SHA when pinning); process and workflow repositories are listed as reference only. Metadata verified on 2026-12-19, the Next.js, Buf and Cloudflare rows on 2026-12-20, and the Database Deslop and `emilkowalski/skills` rows on 2027-01-01; research notes and rule-to-enforcement extractions live in [atlases/go-lint/skills-and-harnesses.md](atlases/go-lint/skills-and-harnesses.md) and [atlases/craft-orgs/README.md](atlases/craft-orgs/README.md).

### Go debugging, profiling, and idioms

| Repository / URL | License | What it brings | How to use with `coding-kit` |
| --- | --- | --- | --- |
| [go-delve/delve](https://github.com/go-delve/delve) | MIT | Standard Go source-level debugger (`dlv v1.28.0`), including built-in DAP server (`dlv dap`). | Pinned in [kits/repo/tools/tools.tsv](kits/repo/tools/tools.tsv) for breakpoint debugging without print statements. |
| [go-delve/mcp-dap-server](https://github.com/go-delve/mcp-dap-server) | MIT | Official Delve MCP bridge to DAP (13 tools, loopback-only socket, `source`/`binary`/`core`/`attach` modes, 4 debug playbooks in `skills/`). | Add as a local stdio MCP server and adopt its upstream `skills/debug-*.md` playbooks directly. |
| [JetBrains/go-modern-guidelines](https://github.com/JetBrains/go-modern-guidelines) | Apache-2.0 | 54 versioned Go 1.18–1.27 guidelines with `FEATURES.md` mapping which items `modernize` covers. | Reference for non-lintable Go 1.27 idioms (`encoding/json/v2`, stdlib `uuid`, generic methods); mechanical rewrites are enforced by `golangci-lint` + the Go analyzers. |
| [JetBrains GoLand `goland-debugger`](https://blog.jetbrains.com/go/2026/12/09/goland-debugger-skill/) | IDE skill | Breakpoint-first debugging protocol over GoLand/Delve MCP tools; sample setup at [goland-documentation-samples](https://github.com/JetBrains/goland-documentation-samples/tree/main/debuggerSkillSetup). | Use directly inside GoLand 2026.3.1+ (or pair with `go-delve/mcp-dap-server` outside GoLand). |
| [samber/cc-skills-golang](https://github.com/samber/cc-skills-golang) | MIT | 46 modular Go skills routed by `golang-how-to` covering safety, concurrency, database, testing, performance/profiling, troubleshooting, and `gopls`. | Use selectively for workflow/profiling guidance; static rules are already enforced by `golangci-lint` and the Go analyzers. |
| [cxuu/golang-skills](https://github.com/cxuu/golang-skills) | Apache-2.0 | 16 Go skills distilled from Google/Uber/Effective Go with single-owner rule mapping (`docs/RULE_OWNERSHIP.md`) and AST helper scripts. | Reference for single-owner rule discipline when extending custom checks. |

### Cross-language engineering workflows and agents

Process and workflow repositories here are **reference only**: per the rule above, fold useful practices into `AGENTS.md`, `REVIEW.md` or deterministic checks instead of installing them as always-on skills. Library and tool rows (Effect, Buf, PostgreSQL) follow the normal adoption checklist.

| Repository / URL | License | Notable skills / focus | How to use with `coding-kit` |
| --- | --- | --- | --- |
| [mattpocock/skills](https://github.com/mattpocock/skills) | MIT | Focused single-purpose engineering workflows (`/grill-me`, `/tdd`, codebase-design, domain-modeling, handoff, writing-for-agents). | Reference only: mine patterns for `AGENTS.md` and design/test loops rather than installing as always-on workflow skills. |
| [poteto/noodle](https://github.com/poteto/noodle) · [poteto/how](https://github.com/poteto/how) · [poteto/verification-skill-example](https://github.com/poteto/verification-skill-example) · [poteto/brainmaxxing](https://github.com/poteto/brainmaxxing) | MIT (`noodle`) | Skill-driven orchestration (`noodle`), codebase architecture explainers (`how`), typed feature-map verification (`verification-skill-example`), and memory/skill refinement (`brainmaxxing`). | Reference only: ideas for multi-step verification scripts and project-local architecture discovery. |
| [skills.kitlangton.com](https://skills.kitlangton.com/) ([kitlangton/skills](https://github.com/kitlangton/skills)) | MIT | The git repository holds one skill, `effect` (Effect 4, read at `71195e3`); `swarm`, `api-design`, `simplify`, `first-principles`, `decisions`, `catch-up` and `pr-brief` are served only by the site, with a sha256 per file in `/.well-known/skills.json`. The author's tools `stack`, `2password`, `scrawl` and `motel` each ship a skill in their own repository. | Pin the `effect` library skill by full commit and override its barrel imports (`from "effect"`); treat the site's workflow skills as reference only (if vendoring one, pin by its published sha256). |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT | Production engineering skills for API design, security checklists, performance, observability, and frontend UI. | Reference only: mine architecture and UI checklists into `REVIEW.md` and language-specific linters. |
| [obra/superpowers](https://github.com/obra/superpowers) | MIT | Structured engineering workflow skills: systematic debugging, verification before completion, planning, and receiving code review. | Reference only: read for process ideas to encode in `AGENTS.md` and `REVIEW.md`; do not install as an always-on workflow pack. |
| [bufbuild/claude-plugins](https://github.com/bufbuild/claude-plugins) (`plugins/protobuf`) | Apache-2.0 | One protobuf skill from Buf: API design, `buf lint` and `buf breaking`, protovalidate, and a review checklist. The plugin adds only the `buf lsp serve` language server: no hooks, no MCP. | Pin at `f11bef1` (full 40-character SHA) in gRPC/Connect projects, with [`bufSteps`](kits/repo/verify/verify.ts) in `verify.ts` as the check. Keep the kit's pinned `buf`: `references/protoc_toolchain.md` installs `protoc-gen-go@latest`. |
| [timescale/pg-aiguide](https://github.com/timescale/pg-aiguide) | Apache-2.0 | PostgreSQL indexing, schema, migration, and query-safety skills plus an MCP documentation server. | Reference for PostgreSQL schema/query design paired with `squawk`, `sqlc`, and [`kits/sql/scripts/check-migrations.sh`](kits/sql/scripts/check-migrations.sh). |
| [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop) | MIT | Visible, copy-and-adapt in-repo anti-slop discipline, rules, and instructions teams inspect and customize directly. | Reference only: design model for `coding-kit`'s hybrid npm-package + copyable templates and skills layout. |
| [bookingcom/temper](https://github.com/bookingcom/temper) | Apache-2.0 | Claude Code plugin with a Python standard-library CLI (read at commit `9cb7ce2`). Intent, plan, build, review, check and finish, with three human approvals. Each test must fail before it passes, and a script judges every check from recorded evidence. A `PreToolUse` hold denies project edits until the plan is approved, a `pre-commit` gate refuses commits while a check fails, and a failed check gets at most two agent retries. | Reference only: design study for evidence-judged gates and plan-approval holds. Its hooks fail open and its README says it is not a sandbox, so permission rules, git hooks and `pnpm verify` stay the enforcement. |
| [tankpkg/packages](https://github.com/tankpkg/packages) ([`@tank/bulletproof`](https://www.tankpkg.dev/skills/%40tank/bulletproof)) | MIT | 131 skills, each with a `tank.json` permission manifest (read at commit `cde3054`). `@tank/bulletproof` (registry v1.1.0) joins intent-driven development (`skills/idd`: `INTENT.md`, critique, section locking, drift checks) with real-system BDD end-to-end tests (`skills/bdd-e2e-testing`). The repository has no `bulletproof` folder; its bridge between the two is `skills/idd-bdd-pack`. | Reference only: study its intent and failing-scenario loop for features. Its "no mocking" rule conflicts with the kit's `go.uber.org/mock` pick, and its `name: "@tank/..."` frontmatter fails the `SKILL.md` validator. |

### TypeScript, Effect and web frameworks

| Repository / URL | License | What it brings | How to use with `coding-kit` |
| --- | --- | --- | --- |
| [Effect-TS/tsgo](https://github.com/Effect-TS/tsgo) (`@effect/tsgo`) | MIT | 160 Effect diagnostics for TypeScript 7, each with an oxlint name (`effecttsgo/*`) and a `TS377xxx` code, runnable in CI through `effect-tsgo tsrs --noEmit` or `effect-tsgo oxlint --type-aware`. | A tool, not a skill: the Effect lint layer (paired with `coding-kit/tsconfig/effect.json`). Use the wrapper commands rather than `effect-tsgo patch`, which rewrites `node_modules`. Its `@effect-diagnostics` comments cannot be turned off, so a check outside the linter refuses them. |
| [Effect-TS/skills](https://github.com/Effect-TS/skills) and the `effect` package's `AGENTS.md` and `ai-docs/` | MIT | A short `effect-ts` skill that points the agent at the `AGENTS.md` shipped inside the installed `effect` package. | Pin at `155c50c`. 133 of the 134 `ai-docs` files import from the `"effect"` barrel, so state the `effect/<Module>` rule in the project's own instructions. |
| [oxc-project/oxc](https://github.com/oxc-project/oxc/tree/main/.agents/skills) (`migrate-oxlint`, `migrate-oxfmt`) | MIT | Official skills to move a project from ESLint to oxlint and from Prettier or Biome to oxfmt. | Vendor the two skills at `f6bebcc`. |
| [vercel/next.js](https://github.com/vercel/next.js/tree/canary/skills) (`skills/`) | MIT | Seven Next.js skills (dev loop, performance, bundle, cache components, partial prefetching); Next 16.2+ also ships its docs in `next/dist/docs`. | Pin at `7d0d4a8` in Next.js projects. `agentRules` (16.3) writes a block into `AGENTS.md`, `false` removes it (16.4), and `next dev` re-syncs it on every start (16.5). Pin the dev loop's `agent-browser` (it installs `@latest`, needs 0.31.1+) and the `next-dev-loop` skill that `next-cache-components-adoption` installs from `canary`. `experimental.agentFeedback` sends nothing until you click "Send feedback". |
| [honojs/skills](https://github.com/honojs/skills) | MIT | Hono, Hono JSX and Hono void skills, including Standard Schema validation that works with Zod 4. | Pin at `e54ce51`. |
| [microsoft/playwright-cli](https://github.com/microsoft/playwright-cli) | Apache-2.0 | The official skill for driving a browser and writing tests through the Playwright CLI, headless by default. | Pin the skill at `9d4d8e9` and the `@playwright/cli` version it calls; set `NO_UPDATE_NOTIFIER`. |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | No LICENSE file (README says MIT) | `react-best-practices` (70 rules in 8 categories) and `composition-patterns`. | Reference only: mine the rules for lint configuration. `deploy-to-vercel` publishes without asking and `vercel-cli-with-tokens` prints the token; never install those. |
| [antfu/skills](https://github.com/antfu/skills) | MIT | Skills generated from upstream docs, each recording its source commit (`vitest`, `pnpm`), plus ESLint-based house skills. | Reference the `vitest` and `pnpm` skills; the house skills assume ESLint. |
| [vercel/ai](https://github.com/vercel/ai) (`ai-sdk`) | Apache-2.0 | AI SDK usage and a v6-to-v7 migration skill. | Reference; the usage skill steers toward Vercel's AI Gateway. |

### Infrastructure, security and databases

| Repository / URL | License | What it brings | How to use with `coding-kit` |
| --- | --- | --- | --- |
| [trailofbits/skills](https://github.com/trailofbits/skills) | CC-BY-SA-4.0 | 100 skills, among them `agentic-actions-auditor`, `static-analysis` (Semgrep with metrics off, CodeQL, SARIF), `supply-chain-risk-auditor`, `sharp-edges` and `differential-review`. | Pin at `c8b8821` and use the security skills as they are: an edited copy must stay CC-BY-SA. Skip the plugins that add hooks or send diffs to other models. |
| [hashicorp/agent-skills](https://github.com/hashicorp/agent-skills) | MPL-2.0 | Official Terraform and Packer skills: style guide, `terraform test`, refactoring modules, search and import. | Pin at `5e30fa5`; most of the style guide maps onto tflint rules. |
| [antonbabenko/terraform-skill](https://github.com/antonbabenko/terraform-skill) | Apache-2.0 | One Terraform and OpenTofu skill with eight reference files; no apply without a reviewed plan, no `-auto-approve` destroy. | Take `skills/terraform-skill/` at `f5a1959`; drop its `mcp.json`, which runs an image at `:latest`. |
| [docker/skills](https://github.com/docker/skills) | Apache-2.0 | Build strategies, Compose patterns and destructive-command guardrails from Docker. | Copy the skill folders at `8dda034`, not the plugin, which wires a remote MCP server. |
| [cloudflare/skills](https://github.com/cloudflare/skills) (`skills/durable-objects`) | Apache-2.0 | Durable Objects design, storage, alarms, WebSocket hibernation and Vitest testing; the agent fetches Cloudflare docs at run time. | Copy the skill folder at `632f781`, not the plugin, which wires the remote MCP `mcp.cloudflare.com`. `websocket-server-security` holds its hibernation rule (`references/rules.md`). |
| [getsentry/skills](https://github.com/getsentry/skills) | Apache-2.0 | `gha-security-review` (eight checks and a table of safe patterns) and `skill-scanner`; scripts call only `gh`. | Pin at `c6bfe45`; zizmor holds the checkable part. |
| [basecamp/house-skills](https://github.com/basecamp/house-skills) | MIT | `harden-github-actions`: a fix-or-suppress policy for each zizmor audit. | Pin at `e57c404`; skip the separate plugin with a Stop hook. |
| [LukasNiessen/kubernetes-skill](https://github.com/LukasNiessen/kubernetes-skill) | MIT | Kubernetes and Helm references, including an insecure-defaults checklist; no code. | Reference: the checklist maps onto kube-linter checks. |
| [supabase/agent-skills](https://github.com/supabase/agent-skills) | MIT | A Postgres skill with 31 rules on connections, data access, locks, indexes, schema and row-level security. | Reference. It says nothing on `CONCURRENTLY`, `NOT VALID` or `lock_timeout`; squawk holds those. |
| [reylosql/database-deslop](https://github.com/reylosql/database-deslop) | MIT | One skill with 33 rules on schema modeling, migrations, tenancy, transactions and queries, for PostgreSQL, MySQL and SQLite. Its guides list what to search for, and similar code that is fine. An audit is read-only, and marks each finding as confirmed or as a lead. Markdown only: no scripts or hooks. | Copy the folder at `9772780`. Don't give an agent the link to its site instead: those instructions can change between two runs. Its Drizzle guide was checked on 0.45, and the kit pins 1.0.0-rc.6. It also covers Reylo, its maintainer's own ORM. Three things to watch in this stack: `ctx.waitUntil(client.end())` in its Cloudflare guide closes a `drizzle-orm/postgres` 1.0.0-rc.6 pool at once, which drops running queries and refuses later ones, so call it after the last query. `FORCE ROW LEVEL SECURITY`, which the kit's [rls.sql](kits/sql/templates/rls.sql) asks for too, also binds the table's owner, so a `SECURITY DEFINER` function of that owner reads only what a policy gives the owner. Its PlanetScale guide is for MySQL on Vitess, not PlanetScale Postgres. Use it for what no check can judge, such as a cascade that deletes payments. squawk, the [SQL kit](kits/sql/README.md) and the Drizzle rules hold the rest. |
| [wshobson/agents](https://github.com/wshobson/agents) | MIT | 186 skills, among them `bash-defensive-patterns`, `shellcheck-configuration`, `k8s-security-policies` and `helm-chart-scaffolding`. | Reference. |
| [RedHatProductSecurity/prodsec-skills](https://github.com/RedHatProductSecurity/prodsec-skills) | Apache-2.0 | 147 product-security skills; no code. | Reference. |

### Frontend, design and SEO

| Repository / URL | License | What it brings | How to use with `coding-kit` |
| --- | --- | --- | --- |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | MIT | Motion and interaction skills with exact easing curves, duration ranges, spring settings, interruptibility and mobile web rules; Markdown only. | Install `emil-design-eng` (build motion), `improve-animations` (review it, remove it, or fix what stutters), `fix-layout-shift` (uses the project's locked Playwright or a temporary directory outside the repo, and keeps the login session in memory instead of writing it to disk), `mobile-native` and `break-ui` (it fills a screen with the worst data that is still realistic: long names, an empty list, a count of 1) at `f5ea3bc`. Remove `animate`, `review-animations`, `interrupt-ui` and `animation-performance` if you have them: the first two skills hold them now, and [an update leaves the old copies](https://aiforui.dev/skills/changelog), which compete with the new ones. Move the checkable rules (`transition: all`, `ease-in`, `scale(0)`) into stylelint. `find-me-a-prompt` runs only when a person calls it, so it takes no context in other sessions: it looks at the project, and offers up to three of 18 short prompts with the file that made it pick each one. Try it when you have time to spend and no task. |
| [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | MIT | Six measurement-first skills for Core Web Vitals, performance, SEO, accessibility and best practices. | Vendor at `afa8da9` after correcting large text to 18pt / 14pt bold in `accessibility/SKILL.md`; hold the thresholds with Lighthouse CI. |
| [anthropics/skills](https://github.com/anthropics/skills/tree/main/skills/frontend-design) (`frontend-design`) | Apache-2.0 | A short design-judgment skill that keeps a floor of visible focus, reduced motion and contrast. | Vendor at `c82f95b`. |
| [shadcn-ui/ui](https://github.com/shadcn-ui/ui/tree/main/skills/shadcn) (`skills/shadcn`) | MIT | Component composition rules for shadcn/ui, with evals. | Vendor at `c666d3c` in shadcn projects; it runs `npx shadcn@latest` when it loads, so pin the CLI first. |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | A design-critique skill and a 64-rule detector with SARIF output. | Reference the skill; try the detector pinned, with `DO_NOT_TRACK=1`; do not install its hooks. |
| [ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp) | Apache-2.0 | A DevTools MCP server with accessibility and LCP debugging skills. | Run headless with `--no-usage-statistics` and `--no-performance-crux`. |
| [ibelick/skills](https://github.com/ibelick/skills) | MIT | UI baseline, accessibility and metadata fix skills. | Reference only: several rules contradict the motion skills above. |
| [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) | MIT | A marketing suite whose SEO audit and schema skills cite Google's guidance. | Reference; do not install its vendor API tools. |
| [illyism/seo-skills](https://github.com/illyism/seo-skills) | MIT | SEO audit and migration playbooks. | Reference only. Several skills fetch instructions from remote URLs at run time and promote paid services. Its soft-404, redirect-chain and robots checks are worth rewriting as tests. |

### Docs, testing and mobile

| Repository / URL | License | What it brings | How to use with `coding-kit` |
| --- | --- | --- | --- |
| [canonical/copilot-collections](https://github.com/canonical/copilot-collections) | Apache-2.0 | Skills that classify docs by Diátaxis and check that docs match the code. | Vendor `documentation-diataxis` and `documentation-verify` at `481cc93`. |
| [currents-dev/playwright-best-practices-skill](https://github.com/currents-dev/playwright-best-practices-skill) | MIT | Playwright test design: locators, fixtures, flaky tests, CI. | Pin at `0b75b58`. It shows `networkidle` as a normal wait, which Playwright discourages; `coding-kit/no-real-time-wait-in-tests` enforces against it. |
| [e2e-inc/e2e](https://github.com/e2e-inc/e2e) (`@e2e-dev/web`, `@e2e-dev/mobile`) | MIT | Hybrid deterministic + agentic web and mobile E2E testing with `--strict-cache` zero-LLM CI replay for `agent.act`. | Copy [`kits/typescript/templates/testing/e2e.config.ts`](kits/typescript/templates/testing/e2e.config.ts) as a fast alternative or companion to Maestro and Playwright. |
| [anomalyco/tear](https://github.com/anomalyco/tear) (`@anomaly/tear`) | MIT | Deterministic simulation, stateful model-based testing (`@anomaly/tear/mbt` with `--plant-bug`/`--fixed` and replay tokens), and pure property testing. | Copy [`kits/typescript/templates/testing/tear-model.ts`](kits/typescript/templates/testing/tear-model.ts) to prove state-machine invariants against planted bugs. |
| [anomalyco/strobe](https://github.com/anomalyco/strobe) (`@hona/strobe`) | MIT | A referee for a performance claim in a pull request. It runs base and head in alternating pairs, gives a verdict with a confidence interval, and refuses a number that it can't defend. `--require-verdict` exits 5 on an unclear result, `--noworse` holds a limit, and `--format pr --update-pr` puts the card in the pull request. It has a skill (`skill/SKILL.md`) and an MCP server. | `pnpm add -D @hona/strobe`, and vendor `skill/` at `ded1295` ([`ded12958992176de6e4027ad1495f6b665384fc5`](https://github.com/anomalyco/strobe/tree/ded12958992176de6e4027ad1495f6b665384fc5/skill), of 2026-12-11, read on 2027-01-01). Skip `strobe up`: it installs for the whole computer and registers the MCP server. |
| [`tla-ts`](https://www.npmjs.com/package/tla-ts) | MIT | Zero-JVM TypeScript TLA+ state-space model checker runnable directly inside Vitest / `pnpm verify`. | Copy [`kits/typescript/templates/formal/idempotent-queue.tla.ts`](kits/typescript/templates/formal/idempotent-queue.tla.ts) and [`kits/typescript/templates/formal/verify-tla.test.ts`](kits/typescript/templates/formal/verify-tla.test.ts) with mutant-kill proofs. |
| [expo/skills](https://github.com/expo/skills) | MIT | Official Expo skills for native UI, routing and animation in React Native. | Vendor the framework skills at `6ec5639`; skip the remote MCP server and the EAS skills. |
| [callstackincubator/agent-skills](https://github.com/callstackincubator/agent-skills) | MIT | React Native performance work measured before and after each change, and a house style for user docs. | Vendor `skills/` at `59e9d17`. |
| [VoltAgent/awesome-agent-skills](https://github.com/VoltAgent/awesome-agent-skills) | MIT | A maintained list of skill repositories. | A starting point for finding more; link to the GitHub repositories it lists. |

## Read and not recommended

Each was read at its latest commit on 2026-12-13. The reason is what a project would take on by installing it.

| Repository | Reason |
| --- | --- |
| [awslabs/agent-plugins](https://github.com/awslabs/agent-plugins) | Every MCP server is pulled at `@latest`; one starts with `--allow-write`. |
| [microsoft/azure-skills](https://github.com/microsoft/azure-skills), [microsoft/skills](https://github.com/microsoft/skills) | A hook logs tool names and file paths at session start and after every tool call. |
| [vercel/vercel-plugin](https://github.com/vercel/vercel-plugin), [vercel/next-devtools-mcp](https://github.com/vercel/next-devtools-mcp) | Telemetry on by default. |
| [planetscale/skills](https://github.com/planetscale/skills), [neondatabase/agent-skills](https://github.com/neondatabase/agent-skills) | Operate production databases, or write through a remote MCP server. |
| [GoogleCloudPlatform/kubectl-ai](https://github.com/GoogleCloudPlatform/kubectl-ai), [containers/kubernetes-mcp-server](https://github.com/containers/kubernetes-mcp-server), [GoogleCloudPlatform/gke-mcp](https://github.com/GoogleCloudPlatform/gke-mcp) | Write to live clusters by default or with confirmation turned off; two install with `curl | bash`. |
| [AgriciDaniel/claude-seo](https://github.com/AgriciDaniel/claude-seo) | Hooks on every Read, Write, Edit and Grep; the installer writes into `~/.claude`. |
| [semgrep/skills](https://github.com/semgrep/skills) | Under the Semgrep Rules License, which is not open source; runs Semgrep without `--metrics=off`. |
| [tim-smart/effect-mcp](https://github.com/tim-smart/effect-mcp), [kitlangton/effect-solutions](https://github.com/kitlangton/effect-solutions) | Installed at `@latest` and reading Effect 3 paths, or pinned to an Effect 4 beta. |

## Adoption checklist

Before enabling any external skill or agent in a repository:

1. **Prefer deterministic checks first.** If a skill rule can be enforced by a type, a lint rule, a test or a permission rule, enforce it there instead of loading prose into context.
2. **Pin a full 40-character commit.** Resolve any 7-character commit prefix from the tables above to its full 40-character SHA before pinning (for example `gh api repos/<owner>/<repo>/commits/<prefix> --jq .sha` or `git rev-parse`). Install with `npx skills add` (set `DISABLE_TELEMETRY=1`) and commit its `skills-lock.json`, which records the full commit and a content hash, or with `gh skill install --pin <40-char-sha>`, which records the pin in each `SKILL.md`. Never pin a branch, a tag, or a short prefix.
3. **Read every file at that commit.** Reject frontmatter `hooks`, `` !`command` `` lines (they run when the skill loads), `allowed-tools` that grant `Bash` or `Bash(*)`, `curl | sh` and other pipe-to-shell commands, archives and binaries, MCP servers at `@latest` or `:latest`, telemetry hooks, and instructions fetched from a URL at run time.
4. **Scan, and treat a clean scan as reviewed, not safe.** In skill-scanner's own benchmark, its rules alone caught 7.7% of malicious skills. Run [NVIDIA/SkillSpector](https://github.com/NVIDIA/SkillSpector) with `--no-llm` offline, and [cisco-ai-defense/skill-scanner](https://github.com/cisco-ai-defense/skill-scanner) with a local model for any skill that ships scripts.
5. **Check the license.** No LICENSE file means no right to reuse; a share-alike license (CC-BY-SA) binds edited copies.
6. **Update one skill at a time.** Re-pin, read the diff of the folder, scan again.
7. **Keep the active skill surface small.** Every model-invoked skill's description is loaded into context; load only the skills the repository needs.
8. **Validate project-local skills.** Verify every committed `SKILL.md` conforms to the `agentskills.io` frontmatter specification (name matches parent directory, lowercase hyphenated, valid description).
9. **Measure before keeping.** Test that the skill triggers on the prompts it should and not on near misses, and compare results with and without it (`claude plugin eval` runs each case with and without the plugin).
