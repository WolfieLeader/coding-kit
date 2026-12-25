# Practitioner methodologies and harness models

Essays, guides, and architectural frameworks published by AI labs, platform engineering teams, and individual practitioners on running coding agents reliably. All cited web pages were read directly on 2026-12-18 unless another read date is stated. Quotes are verbatim.

## Grok Build (SpaceXSI) — Reinventing the SDLC around superintelligence

- **Source:** Grok Build / SpaceXSI, "Reinventing the SDLC around superintelligence", 2026-12-14, https://grok.com/news/reinvent-the-sdlc-around-superintelligence.
- **Core thesis:** "Many teams have agents writing most of their code, yet still review changes one by one. This limits the productive returns teams are actually able to realize." Frames the goal not only as a factory but as "a large commercial kitchen … where the chef's judgment shapes the whole operation and shows up in every dish, allowing quality to hold even at a scale where they can't personally touch or even taste every dish."
- **Codebase as memory:** "The codebase is thus a form of memory for agents. They read what is there and extend the patterns they find." Warns that a single lint suppression (`eslint-disable-next-line`, `#[allow(clippy::unwrap_used)]`) "starts to behave like a virus" as agents copy it. Recommends fixing the example an agent copied before adding another instruction, and writing a lint rule to clean up old instances before enforcing it in CI.
- **Give agents hands and eyes:** "Without access to the application and the tools to inspect its behavior, an agent is just a brain in a vat, dependent on an engineer to tell it whether its work succeeded." Calls for small verification CLIs, feature maps of how to reach flows, and specifying the proof artifact (video, trace, fixture output) before the fix.
- **Formal verification:** Notes agents change the economics of formal methods for state-heavy flows and core algorithms, citing **TLA+**, **Alloy**, **P**, **Lean**, **Rocq**, **Isabelle**, **Dafny**, **Verus** (Rust), **Kani** (Rust), and **CBMC** (C), layered atop static analysis and runtime checks rather than replacing them.
- **The inverted pyramid of constraints (strongest to weakest):**
  1. **Codebase** (good API design, architecture, refactoring)
  2. **Static analysis** (lints, types, compilers, tests, CI)
  3. **Verification** (formal, runtime)
  4. **Prose** (rules, skills, `AGENTS.md`)
  5. **Human review**
- **Rule bankruptcy and ablation:** "When they begin to contradict each other or describe code that no longer exists, it may be time to declare bankruptcy on the rules. Use ablation to find out which ones actually matter. Turn a rule off, run the same work again, and compare what the agent does."

## Birgitta Böckeler (Thoughtworks / Martin Fowler) — Harness engineering

- **Source:** Birgitta Böckeler, "Harness engineering for coding agent users", 2026-04-02, https://martinfowler.com/articles/exploring-gen-ai/harness-engineering.html (canonical URL https://martinfowler.com/articles/harness-engineering.html).
- **Bounded context:** Distinguishes the model at the core, the coding agent's *builder harness*, and the *user harness* ("Agent = Model + Harness", citing LangChain's anatomy post). Defines user harness engineering as a specific form of context engineering.
- **Guides × Sensors matrix:**
  - **Guides (feedforward controls):** steer before the agent acts (*inferential*: `AGENTS.md`, skills, reference docs; *computational*: language servers, CLIs, scripts, OpenRewrite codemods).
  - **Sensors (feedback controls):** observe after the agent acts so it can self-correct (*computational*: linters, type checkers, ArchUnit structural tests, browser/logs; *inferential*: AI review agents, LLM-as-judge). Notes custom lint messages with remediation instructions act as "a positive kind of prompt injection."
- **Three regulation categories:**
  1. *Maintainability harness* (easiest today via deterministic computational sensors).
  2. *Architecture fitness harness* (fitness functions for performance, observability, boundaries).
  3. *Behaviour harness* ("the elephant in the room" — functional specs + AI-generated tests remain insufficient alone; mentions the "approved fixtures" pattern as partial help).
- **Timing and drift:** Keep fast checks left (pre-commit/pre-integration), push expensive sensors post-integration (mutation testing, broad architecture review), and run continuous out-of-band drift/runtime sensors (dead code, coverage quality, SLO degradation).
- **Harnessability and ambient affordances:** Quotes Ned Letcher's term "ambient affordances": "structural properties of the environment itself that make it legible, navigable, and tractable to agents operating within it." Notes legacy debt creates a paradox: "the harness is most needed where it is hardest to build."

## Anthropic (Justin Young) — Effective harnesses for long-running agents

- **Source:** Justin Young, "Effective harnesses for long-running agents", 2025-11-26, https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents; quickstart https://github.com/anthropics/claude-quickstarts (MIT, 22,757 stars on 2026-12-18).
- **Shift-work problem:** Compaction alone is insufficient across multiple context windows. Observed two recurring failure modes on a complex web app: attempting to one-shot the app (running out of context mid-feature) and declaring victory prematurely after seeing partial progress.
- **Two-part harness (different initial prompts, identical tools):**
  1. *Initializer agent:* Generates an `init.sh` dev-server/smoke script, `claude-progress.txt`, an initial git commit, and a comprehensive JSON feature list (`feature_list.json`, >200 end-to-end steps initially marked `"passes": false`). Chose JSON over Markdown because "the model is less likely to inappropriately change or overwrite JSON files compared to Markdown files."
  2. *Coding agent:* Starts every session with `pwd`, reading `claude-progress.txt`, `git log`, and `feature_list.json`, running `init.sh` and a basic end-to-end browser check before touching new work, implementing **one feature at a time**, verifying end-to-end via browser automation (Puppeteer MCP), and leaving a clean git commit + progress update.
- **Observed browser limit:** Agents running only unit tests or `curl` frequently missed broken UI flows; browser automation fixed most of these, though browser-native alert modals remained invisible to Puppeteer MCP.

## Dan Shapiro — The five levels from spicy autocomplete to the dark factory

- **Source:** Dan Shapiro, "The Five Levels: from Spicy Autocomplete to the Dark Factory", 2026-01-23, https://www.danshapiro.com/blog/2026/01/the-five-levels-from-spicy-autocomplete-to-the-software-factory/.
- **Taxonomy (modeled on NHTSA driving automation levels):**
  - **Level 0 — Spicy Autocomplete:** Manual coding with occasional tab completions.
  - **Level 1 — Coding Intern:** Offloading discrete tasks (unit tests, docstrings) while moving at human typing speed.
  - **Level 2 — Junior Developer:** Pairing with an AI-native coding tool; Shapiro notes "level 2, and every level after it, feels like you are done."
  - **Level 3 — Developer as Manager:** Human-in-the-loop reviewing diffs across multiple agent tabs ("Your life is diffs. For many people, this feels like things got worse. And almost everyone tops out here.").
  - **Level 4 — Developer as PM:** Writing specs, crafting skills, reviewing plans, leaving for 12 hours, checking test results.
  - **Level 5 — Dark Factory:** "a black box that turns specs into software" (named after Fanuc's lights-out robot factories), operated by small teams (<5 people).

## Mitchell Hashimoto — My AI adoption journey

- **Source:** Mitchell Hashimoto, "My AI Adoption Journey", 2026-02-05, https://mitchellh.com/writing/my-ai-adoption-journey.
- **Six-step progression:**
  1. *Drop the Chatbot:* Move to an agent ("an LLM that can chat and invoke external behavior in a loop" that can read files, execute programs, and make HTTP requests).
  2. *Reproduce Your Own Work:* Do commits manually, then force an agent to produce identical quality independently to calibrate where agents succeed and where not to reach for them.
  3. *End-of-Day Agents:* Spend the last 30 minutes launching async research, vague explorations, or read-only `gh` issue/PR triage for a warm start the next morning.
  4. *Outsource the Slam Dunks:* Delegate high-confidence tasks one at a time while doing manual deep work. Emphasizes: **"turn off agent desktop notifications"** so the human controls context switches.
  5. *Engineer the Harness:* "anytime you find an agent makes a mistake, you take the time to engineer a solution such that the agent never makes that mistake again" — via failure-driven `AGENTS.md` lines (citing Ghostty's `src/inspector/AGENTS.md`) and programmed verification scripts.
  6. *Always Have an Agent Running:* Keep one thoughtful background agent (not swarms) working on useful delegated tasks rather than running agents for their own sake.

## Boris Tane — Research, plan, annotate, execute

- **Source:** Boris Tane, "How I Use Claude Code", 2026-02-11, https://boristane.com/blog/how-i-use-claude-code/.
- **Core rule:** "**never let Claude write code until you've reviewed and approved a written plan**."
- **Four-stage workflow:**
  1. *Research (`research.md`):* Explicit deep-read directives ("deeply", "in great details", "intricacies") written to a persistent markdown file as a human review surface before planning.
  2. *Planning (`plan.md`):* Detailed implementation plan with code snippets and file paths, often seeded with a concrete open-source reference implementation. Uses repo markdown files rather than built-in plan mode.
  3. *The Annotation Cycle (1–6 rounds):* Opens `plan.md` in an editor, adds inline corrections/constraints ("shared mutable state"), and sends Claude back with an explicit **"don't implement yet"** guard, finishing with a granular todo checklist.
  4. *Implementation ("implement it all"):* Mechanical, uninterrupted execution marking tasks done in `plan.md` while continuously running typecheck. "**I want implementation to be boring**."
- **Counter-consensus view on session length:** Runs research, planning, and implementation in a **single long session**, reporting that `plan.md` survives auto-compaction in full fidelity. When implementation goes off-track, reverts git changes and re-scopes rather than patching forward.

## Simon Willison — Agentic engineering patterns

- **Source:** Simon Willison, "Agentic Engineering Patterns", launched 2026-02-23, https://simonwillison.net/guides/agentic-engineering-patterns/.
- **Documented pattern groups:**
  - *Principles:* "Writing code is cheap now" paired with "Good code still has a cost"; hoarding working prototypes/techniques for agent recombination; using agents to explore more design options and pay down tech debt; naming "Inflicting unreviewed code on collaborators" as an explicit anti-pattern.
  - *Testing and QA:* Red/green TDD, "First run the tests", and **agentic manual testing** via browser automation with agent-authored evidence notes (using `Showboat`).
  - *Understanding code:* Requesting linear walkthroughs and interactive explanations of agent-written code.
  - *Working mechanics:* Explicit patterns for token caching, git history management, and parallel/specialist subagents.

## Armin Ronacher — Agentic coding recommendations

- **Source:** Armin Ronacher, "Agentic Coding Recommendations", 2025-06-12, https://lucumr.pocoo.org/2025/6/12/agentic-coding/.
- **Language ergonomics for agents:** Recommends Go for new backends due to explicit `context.Context` propagation, built-in incremental test caching, structural interfaces, simplicity, and low ecosystem churn; notes Python agents struggle with pytest fixture magic, async event loops, and slow interpreter boot. Flags dollar-sign filenames in TanStack's file-based router (`$param.tsx`) as a shell-interpolation trap for agents.
- **Tooling design:** "Anything can be a tool" (scripts, Makefiles, log files). Tools must be fast, fail loudly rather than hang, and be "protected against an LLM chaos monkey" (e.g., pidfile-guarded dev servers that error "services already running" instead of double-binding ports, and logging dev auth emails to stdout so browser agents can complete sign-in).
- **MCP minimalism:** Uses plain CLIs (`psql`, shell scripts) by default and reaches for MCP only when the alternative is unreliable (citing `playwright-mcp`).
- **Code simplicity and upgrades:** Advocates simple functions over classes, plain SQL matching SQL logs, keeping permission checks visibly local to routes, being *more* conservative with dependency upgrades (stale comments/patterns mislead agents), and refactoring once scattered complexity (such as Tailwind classes across 50 files) exceeds the agent's threshold.

## Geoffrey Huntley — The Ralph loop and back pressure

- **Source:** Geoffrey Huntley, "everything is a ralph loop", 2026-01-17, https://ghuntley.com/loop/.
- **Core pattern:** Treats an LLM coding agent as a single monolithic process looped on a specification and goal: "Ralph works autonomously in a single repository as a single process that **performs one task per loop**." Contrasts monolithic loops against multi-agent microservices ("consider what microservices would look like if the microservices (agents) themselves are non-deterministic—a red hot mess").
- **Operator role:** "*watch the loop* as that is where your personal development and learning will come from. When you see a failure domain – put on your engineering hat and resolve the problem so it never happens again."
- **Evolutionary software:** Describes "The Weaving Loom" (`github.com/ghuntley/loom`) as an autonomous loop that tests, diagnoses faults, fixes, deploys, and verifies software continuously.

## Warp — Factory Blueprints

- **Source:** Warp, "Factory Blueprints: A new format for defining software factories as code", 2026-12-02, https://www.warp.dev/blog/factory-blueprints-a-new-format-for-defining-software-factories-as-code.
- **Model:** Declares organizational SDLC flow in YAML using three primitives—**Stages** (assigned a worker, model, harness, tools, environment), **Transitions** (semantic rather than strictly mechanistic routing rules evaluated by a foreman agent), and **Gates** (explicit pauses for human input or approval). Decouples workflow topology from compute runner and model selection so stages can be benchmarked and swapped independently.

## Dex Horthy (HumanLayer) — 12-Factor Agents

- **Source:** `humanlayer/12-factor-agents`, https://github.com/humanlayer/12-factor-agents (27,745 stars on 2026-12-18).
- **Focus:** Production engineering principles for LLM-powered software modeled on the 12-Factor App methodology: owning prompts and context construction explicitly, unifying execution state and business state for pause/resume, treating tool calls as structured outputs routed by deterministic control flow, and keeping agents small and focused.

## Eric Zakariasson — Operationalizing the inverted pyramid of constraints

- **Source:** Eric Zakariasson (`@ericzakariasson`), X post quoting Grok Build (`@build`), 2026-12-14 UTC, https://x.com/ericzakariasson/status/2132605256504955043.
- **Structure:** Translates the commercial-kitchen SDLC model into a two-phase repository audit prompt (`Phase 1: Grounded Repository Audit` and `Phase 2: Execution Rules`).
- **Four-tier inverted pyramid of constraints (strongest to weakest):**
  1. Codebase architecture and APIs ("Make the right approach natural and the wrong approach hard or impossible to express").
  2. Static analysis, types, linters, and CI gates ("Mechanically reject precisely defined anti-patterns").
  3. Agent rules and skills (`AGENTS.md`, `.cursor/rules`, `CLAUDE.md` — "Advisory prose for genuine judgment calls only; can be ignored and rots quickly").
  4. Human review comments ("Ephemeral and unscalable; never leave a recurring correction here").
- **Five audit dimensions:** (1) viral anti-patterns and suppressions (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `#[allow(...)]`, `# noqa`); (2) runtime self-verification ("hands and eyes" via a small driving CLI and feature map rather than a "brain in a vat"); (3) selective formal verification and property testing for state-heavy flows and core algorithms while explicitly skipping simple CRUD or UI; (4) instruction ablation and bankruptcy testing on high-cost rules; and (5) one narrow high-trust feedback loop (triage-to-evidence or bounded autonomous lane) with a meta-loop that turns recurring failures into better code and checks.

## Claude Code team — Instructions, harness structure, verification and review

Five posts on claude.dev, read on 2026-12-22; the fifth, and what the second says about cloud sessions and Stop hooks, on 2026-12-25. The numbers are the authors' own. The first post's come from what it calls "a toy support-desk benchmark".

- **Lance Martin, "Unhobbling agent harnesses", 2026-12-08**, https://claude.dev/blog/unhobbling-agent-harnesses/
  - **Structure that stopped helping:** "a verification ritual telling the agent to look the order up again after any refund or escalation raised cost by ~23% per ticket", "a reviewer that checks every tool call raised cost per ticket by ~89% and didn’t improve accuracy", a mandate to delegate fact-finding raised it ~55%, and a booster ("be extra careful on every ticket") 11%.
  - **Its own prompt:** "Claude Code removed over 80% of its system prompt, including many fixed rules, with no measurable loss on coding evaluations."
  - **Guidance:** "For the rules you keep, say when they apply and why." "Run checks on finished work against clear completion criteria." "Avoid boosters (IMPORTANT, MUST, CRITICAL) and scripted reasoning."
- **Lydia Hallie, "Rethinking Claude Code best practices", 2026-12-16**, https://claude.dev/blog/rethinking-claude-code-best-practices/
  - **What belongs in the file:** "Your CLAUDE.md file should really only include the things that Claude cannot see from your code".
  - **Hard rules:** "A never or always in your CLAUDE.md is still up to the model. So if it really can't be broken, it should be a deny rule, a hook or a CI check."
  - **Exit code of a Stop hook:** after `0` Claude stops; after `2` it "can't stop yet, so it reads what's on stderr and tries again"; after "1 or anything else" Claude Code "assumes the hook itself broke, not your check", and Claude "just finishes without trying again".
  - **Limits of a Stop hook:** the post's script gives up after three tries ("we do the same on our team"), which "does mean failing code can still get past this hook". "A hook gets cancelled after ten minutes, and then Claude can just stop." Hooks run outside the sandbox, so the script runs the checks only when `CLAUDE_CODE_REMOTE` is `true`.
  - **What a cloud session inherits:** with one repository it reads the deny rules and hooks of the repository's `.claude/settings.json`. "Your deny rules and hooks only come along when the session has one repo. They also don't cover the built-in GitHub tools, so it's your branch rules that really stop a merge." `~/.claude/settings.json` and the sandbox settings stay behind.
  - **What a project's cloud thread inherits:** the root `CLAUDE.md`, "usually" the skills, and CI on the pull request, but no deny rules and no hooks from the repository.
  - **Files off limits:** the post denies `Edit` on `/.claude/hooks/**`, `/.claude/settings*.json` and `/scripts/check.sh`, and adds that in the cloud "a script could still change those tests".
  - **Required checks:** "A skipped job also counts as passed, so you don't want it behind a condition." For people who work alone: "you can't approve your own PR, so then you can skip the review, as long as a merge doesn't deploy by itself."
  - **`REVIEW.md`:** its example says what failure means in the repository, asks for a file and a line, and ends: "Style and naming are a Nit. Report five of those at most." One of the team's pull requests "went through more than fifty rounds of review and fixes overnight".
- **Addy Osmani, "How the Claude Code team thinks about verification", 2026-11-16**, https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/
  - **Out of reach:** "If a change can modify the check that judges it, the check is broken. Code Review reads the REVIEW.md file from the base or default branch, never from the pull request's changes."
  - **Triggers:** the team keeps "a reliability checklist with 39 items, each with a trigger that can be read from a diff, a check, and the incidents or PRs behind it"; the reviewer checks only the items whose trigger matches, "usually 3 to 10".
  - **Gates start by watching:** a new commit gate has "off, observe, and enforce modes". Observe mode logs what it would have blocked.
  - **From a miss to a rule:** a pattern "must occur in at least two PRs and be identifiable from a diff to be considered a potential rule".
- **Mohamed Hegazy, "Our PRs doubled every 45 days. Here's how code review kept up.", 2026-12-08**, https://claude.dev/blog/our-prs-doubled-every-45-days/
  - **What to measure against:** review comments "can be subjective", so the team built its eval from outcomes: incidents, public issues, reverts, fix-forwards and failed canary releases.
  - **Reported results:** "By the end of September, Code Review was catching close to 80% of the real incidents in our eval." Reverts per 1,000 merged changes fell from 4.9 in June to 1.6 in October 2026, over more than seven times as many changes.
  - **A simpler gate worked better:** a decision tree over files, risk and size had fine recall, but "we were flagging too many safe changes as issues".
- **Addy Osmani, "Getting the most out of Opus 5.6", 2026-12-21**, https://claude.dev/blog/getting-the-most-out-of-opus-5-6/
  - **More checking by default:** "Opus 5.6 does more checks than Opus 5.5 and waits for them to finish, so some tasks take longer."
  - **Its example for `CLAUDE.md`:** "Run the tests for what you changed, once. Run the full suite once at the end." "Don't benchmark, compare old and new, or re-run passing tests unless I ask." "For a bug that's hard to reproduce, or a risky change like a migration, check as much as you need to."
  - **Deference to other agents:** "Opus 5.6 will stop if an agent objects, even if the objection isn't valid." The post's line against it: "Do independent thinking. Don't just blindly trust/obey other bots." One team of agents "asked another agent for permission 61,435 times in a single day".
  - **Goal over steps:** "when there's a score, a failing test, or a number to beat, give it that, but keep the rest open-ended."
  - **A named slowdown:** asked to measure first and fix the biggest cause in Python-Markdown 3.11.4, Opus 5.6 found the biggest one in 5 of 5 runs, and Opus 5.5 in 2 of 5, both at medium effort.
  - **Effort:** medium is the default. "The levels don't map across models", so the post says to test again what was set for Opus 5.5.
  - **Old writing rules:** "A rule like \"sacrifice grammar\" can make Opus 5.6's replies hard to read." `/doctor prompt-audit` "can find rules like that".
  - **Which model:** Opus 5.6 at medium for "Common features and bug fixes"; Fable 5.2 for "Managing a large team of agents, or days of unattended work".

## OpenAI — Rethinking skills and prompts for GPT-6 Astra

- **Source:** https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra, read on 2026-12-22.
- **`AGENTS.md`:** "Because `AGENTS.md` applies whenever the model works in your repository, you should frequently revisit each instruction and ask yourself whether it's still needed." "Requiring a stack of docs or a full repo map before every edit is excessive for a typo fix."
- **Testing:** "Previous models needed encouragement to run tests and check their work. GPT-6 Astra does that on its own, so the same instructions can lead to unnecessary testing."
- **Skills:** descriptions "should be as short as possible while making it clear when the model should use them", and a skill with several workflows has "a minimal router that points to supporting docs and scripts". "Many skills were written as elaborate itineraries or recipes", and "overly specific guidance can now hinder results where it previously helped".
- **Mixed models:** "Guidance that helps Sol or Luna may overconstrain GPT-6 Astra, so consider which models will use the instructions you leave behind."
- **Permission for safe work:** its example tells the agent that "the local tests use disposable fixtures and have no production access", and to run them, fix what the change broke, and rerun "without asking for approval at each step".

## Cursor — What its agent harness stopped doing

Two posts, read on 2026-12-22. The numbers are Cursor's own.

- **["Continually improving our agent harness"](https://cursor.com/blog/continually-improving-agent-harness), 2026-04-30:** in late 2024 the harness was "surfacing lint and type errors to the agent after every edit". Since then "we've adapted to increasing model capability by knocking down guardrails and providing more dynamic context". It measures a "Keep Rate": the share of the agent's changes still in the code after a fixed time.
- **["Improved token efficiency for longer agent runs"](https://cursor.com/blog/improved-token-efficiency), 2026-09-23:** "Instead of long lists of \"DO NOT do this,\" \"You must,\" or \"Important\" instructions, we could simply define how a tool behaves and models would generally comply." That allowed it "to trim roughly 66% of our system prompt". It also "removed instructions that strongly encouraged agents to use subagents for codebase exploration".

## Research — Fixed or deleted?

- **Source:** Laura Wynter, ["Fixed or Deleted? External Feedback Lets Cheaper AI Coding Agents Repair Rule Violations"](https://arxiv.org/abs/2611.29162v2), abstract read on 2026-12-22. The checker it tests is a commercial product.
- **A checker that names the place helps:** 25 pull requests with 31 planted defects. Its findings raised the share of runs repaired from 39% to 84%.
- **Deleting looks like fixing:** "agents often cleared a defect by deleting a newly added file. Metrics based on whether the defect is gone count feature deletion as a success." The largest model did so alone in 44 of 125 runs.

## Coverage limits

- Practitioners whose primary material is video-only or social-media threads without a canonical written essay (for example, talks reposted on X or YouTube) are not quoted directly here; only sources with a directly read written page or public repository are included.
- Earlier 2025 posts (such as Ronacher's June 2025 essay) explicitly note rapid model evolution; their dates are kept beside each entry.
