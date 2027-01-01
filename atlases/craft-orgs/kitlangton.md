# Kit Langton (`kitlangton`)

Facts gathered on 2026-12-18 from GitHub API metadata for `https://github.com/kitlangton` (`375` public repositories; profile company listed as `"Anomaly"`) and each inspected repository's default branch. The [newest updates](#2027-01-01-updates) were read on 2027-01-01.

## Inspected repositories

| Repository | Primary language | Stars | License | Last push | Stated purpose |
| --- | --- | ---: | --- | --- | --- |
| [`kitlangton/visual-effect`](https://github.com/kitlangton/visual-effect) | TypeScript | 1,184 | MIT | 2026-07-06 | "Interactive Effect Visualizations" |
| [`kitlangton/ghui`](https://github.com/kitlangton/ghui) | TypeScript | 1,173 | MIT | 2026-10-25 | "A GitHub TUI" |
| [`kitlangton/scrawl`](https://github.com/kitlangton/scrawl) | Rust | 1,044 | MIT | 2026-12-12 | "Show an agent a problem: mark up, record, send" |
| [`kitlangton/stack`](https://github.com/kitlangton/stack) | TypeScript | 541 | MIT | 2026-08-28 | Squash-safe stacked PR/MR repair CLI for coding agents (GitHub and GitLab) |
| [`kitlangton/effect-solutions`](https://github.com/kitlangton/effect-solutions) | TypeScript | 476 | MIT | 2026-04-29 | "A guide to writing idiomatic Effect code." |
| [`kitlangton/psychopomp`](https://github.com/kitlangton/psychopomp) | Rust | 461 | MIT | 2026-11-06 | Code-first 1080p60 motion graphics renderer and presenter in Rust (`wgpu` + FFmpeg) |
| [`kitlangton/skills`](https://github.com/kitlangton/skills) | Markdown | 366 | MIT | 2026-10-02 | Curated Effect v4 agent skill (`skills/effect/SKILL.md`) |
| [`kitlangton/2password`](https://github.com/kitlangton/2password) | TypeScript | 354 | MIT | 2026-10-04 | "1Password for coding agents: find, use, and save secrets without exposing them" |
| [`kitlangton/motel`](https://github.com/kitlangton/motel) | TypeScript | 312 | MIT | 2026-10-26 | Local OpenTelemetry ingest + SQLite store + TUI/HTTP viewer for agents |
| [`kitlangton/effect-institute`](https://github.com/kitlangton/effect-institute) | TypeScript | 181 | MIT | 2026-11-28 | "Strange, semi-interactive, voice-narrated lessons for learning Effect. Built with Effect v4." |

Other notable repositories active in 2026 include `tailcode` (302 stars), `neotype` (266 stars, Scala 3 newtype library), `rolling-number` (143 stars), `skulk` (31 stars, durable timers/events waking OpenCode sessions), `mail-control` (15 stars, Effect-based Gmail/iCloud CLI), `behold` (14 stars, local-first Markdown review workspace for agent work), `modafinil` (11 stars, Rust), `hot-reload-kit` (6 stars, Swift `@_dynamicReplacement` hot reload), and `docket` (3 stars, Vim-key browser PR batch reviewer).

## 2027-01-01 updates

Read on 2027-01-01 at the newest commit of each default branch. `kitlangton` had `376` public repositories.

- **`skills.kitlangton.com`:** [`/.well-known/skills.json`](https://skills.kitlangton.com/.well-known/skills.json) lists seven workflow skills (`swarm`, `api-design`, `simplify`, `first-principles`, `decisions`, `catch-up`, `pr-brief`) and `effect`, with a SHA-256 for each file. Every served file matched its hash.
  - **`api-design`:** six lenses: single source of truth, functional core with an imperative shell, illegal states that can't be represented, declarative replace over incremental mutation, orthogonality, and encapsulation.
  - **`first-principles`:** "A 'can't' is a hypothesis, not a fact." It asks for the `file:line`, paper section or spec clause where the limit lives.
  - **`simplify`:** "Reject complexity-shifting churn", and "A clean pass with zero edits is a great result."
- **`2password`:** `AGENTS.md` lists seven invariants as "security properties" ([`AGENTS.md`](https://github.com/kitlangton/2password/blob/e011177d3e35f97a580b8903df6fff7e02593d16/AGENTS.md#L47-L57)).
  - **Secrets:** never in argv, stderr or an error, and on stdout only from `read` and `env resolve`. A call that sends or reveals plaintext replaces every error of `op` with one fixed message.
  - **Writes:** run once, then read back and compared. A failure after a write says that it is unverified. "Never add automatic retries."
  - **Prompts:** no `op whoami` before the real call, one batched call where possible, and no fallback to desktop authentication when the service account fails.
- **`scrawl`:** `site/src/features.json` holds 83 features, each with a status such as `stable@<version>`, `experiment:<flag>` or `review:#<pr>` ([`AGENTS.md`](https://github.com/kitlangton/scrawl/blob/706ea6e45ac4486781f566e0473e04d8da30101a/AGENTS.md#L19)).
  - **Drift test:** `cargo test feature_map` fails on a config key or experiment that no feature lists, and on a listed one that the code no longer reads ([`src/feature_map.rs`](https://github.com/kitlangton/scrawl/blob/706ea6e45ac4486781f566e0473e04d8da30101a/src/feature_map.rs#L232-L273)).
  - **Experiments:** a change to what users get starts behind a flag that is off. A bad value for a config key drops only that key ([`AGENTS.md`](https://github.com/kitlangton/scrawl/blob/706ea6e45ac4486781f566e0473e04d8da30101a/AGENTS.md#L18)).
  - **The developer's machine:** no reset of real permission grants, no woken or flashing display, no sound out loud, and no post to a real session. Tests use recorded WAVs, a virtual display or a VM ([`AGENTS.md`](https://github.com/kitlangton/scrawl/blob/706ea6e45ac4486781f566e0473e04d8da30101a/AGENTS.md#L27-L31)).
- **`stack`:** each rebase first makes a local backup branch, each repair first saves an undo checkpoint, and trunk branches are never changed ([`AGENTS.md`](https://github.com/kitlangton/stack/blob/cc918c499481993692c9859a4b61a91e4912a19c/AGENTS.md#L10-L17)). Pull and merge requests sit behind one `CodeHost` service with a GitHub, a GitLab and an in-memory version ([`AGENTS.md`](https://github.com/kitlangton/stack/blob/cc918c499481993692c9859a4b61a91e4912a19c/AGENTS.md#L42-L43)).
- **`behold`** (`15` stars): a local Markdown viewer with an MCP server, where a person comments on an agent's work in the browser ([`README.md`](https://github.com/kitlangton/behold/blob/78e43e47f995b19c306a03b888905f2a7a825e63/README.md#L1-L5)). Publishing is a separate system: a frozen snapshot on the user's own Cloudflare account, without local paths. Deleting the local document doesn't delete the snapshot ([`AGENTS.md`](https://github.com/kitlangton/behold/blob/78e43e47f995b19c306a03b888905f2a7a825e63/AGENTS.md#L18-L29)).
- **`docket`** (`5` stars): a local browser review of a batch of pull requests or branches with Vim keys. It never writes to GitHub ([`README.md`](https://github.com/kitlangton/docket/blob/14dd18fb806b70f74c9c78b260d9c277a7398138/README.md#L3-L7)), and the agent reads the result from `verdicts.json` ([`README.md`](https://github.com/kitlangton/docket/blob/14dd18fb806b70f74c9c78b260d9c277a7398138/README.md#L49-L54)).
- **`skulk`** (`34` stars): one daemon with its watches in SQLite wakes an OpenCode session at a time or after an event ([`README.md`](https://github.com/kitlangton/skulk/blob/290a7a3c8d93d3c253594cfcd6507e264eadcd47/README.md#L5)). It stores the ID of the message before it posts, so a retry after a restart wakes the session once ([`README.md`](https://github.com/kitlangton/skulk/blob/290a7a3c8d93d3c253594cfcd6507e264eadcd47/README.md#L129-L131)).
- **`opencode-plugins`** (`19` stars): `pr-tracker` shows the pull requests of a session and its subagents with their CI state, and `session-recap` shows one sentence on where the session stopped ([`README.md`](https://github.com/kitlangton/opencode-plugins/blob/e33cc20f68ba0e8b3387326b4acd081c94b104a3/README.md#L5-L25)).

## Agent-first tooling patterns

### `scrawl` — multimodal visual bug bundles for agents

Source: `kitlangton/scrawl` `README.md` (2026-12-18).

- Captures screen, voice (on-device Parakeet ASR with word timings), clicks, and ink marks into a compact directory bundle: `contact-sheet.png` (annotated keyframes), `frames/frame-XX.png`, `summary.md` (time-aligned transcript + interaction timeline + Accessibility/UI Automation `agentContext`), and `scrawl.json`.
- Provides progressive zoom commands for agents (`scrawl inspect --json`, `scrawl zoom <bundle> --at 0:12`, `scrawl frames --from ... --to ...`, `scrawl send --session ...`) plus `scrawl skill` to print its embedded `SKILL.md` without installing anything.

### `2password` — blind secret mediation for agents

Source: `kitlangton/2password` `README.md` (2026-12-18).

- Wraps the 1Password CLI (`op`) so agents discover `op://` references via `2password find` without reading secret values, and inject secrets only into trusted child processes via `2password run --env ... -- <cmd>` or `2password env run .env.tpl -- <cmd>`.
- **Write safety rules:** New secrets enter only via clipboard or stdin pipe (never CLI arguments); every write is read back and verified; writes are never retried automatically.

### `stack` — dry-run-by-default mutation CLI with undo journal

Source: `kitlangton/stack` `README.md` (2026-12-18).

- `stack sync`, `stack merge`, and `stack undo` preview by default and mutate only when `--apply` is passed.
- Persists stack state in `.git/stack/state.json` and records a pre-mutation journal in `.git/stack/undo.json` before touching branches or PRs; `stack undo --apply` refuses to overwrite a remote tip that changed since sync.
- Retries transient read failures (up to twice with jittered backoff), and **never retries writes automatically** ("a timed-out create, merge, or update may already have succeeded").
- Prints its own agent skill via `stack skill` and provides `stack doctor` for health checks.

### `motel` — local OpenTelemetry runtime-evidence store for agents

Source: `kitlangton/motel` `README.md` (2026-12-18).

- Single local OTLP/HTTP server (`127.0.0.1:27686`, zero Docker or cloud accounts) writing traces and logs into one SQLite database (`~/.local/state/motel/telemetry.sqlite`) with bounded retention (7 days, 1 GB cap, batched eviction).
- Exposes an OpenAPI-documented local HTTP query surface (`/api/traces`, `/api/spans/<id>`, `/api/logs/search`, `/api/ai/calls`) paired with a companion `motel-debug` skill so agents debug with live runtime spans and correlated logs instead of guessing.

### `ghui` and `psychopomp`

- **`ghui`** (`README.md`, 2026-12-18): Ships standalone native binaries via Homebrew and platform-specific npm packages (no Bun runtime required for end users), built on `gh`, supporting stacked diffs (`d`), PR workflow-run drill-downs (`a`), and suspend-to-editor handoff (`e`).
- **`psychopomp`** (`README.md`, 2026-12-18): Deterministic, pure-function-of-time 2.5D motion graphics engine in Rust (`wgpu` + FFmpeg) with declared media reconciled against `media.lock.json`, contact-sheet frame inspection (`scripts/sheet.ts`), and two repo skills under `.agents/skills/`.

## Effect v4 and TypeScript engineering practices

### `kitlangton/skills` (`skills/effect/SKILL.md`)

Source: `kitlangton/skills/skills/effect/SKILL.md` (2026-12-18).

- **Source pinning:** Explicitly pins review against Effect `4.0.0` (upstream commit `6389d9ac6`) and states: "The installed version takes precedence: prerelease APIs and import paths can differ."
- **Progressive-disclosure Branch Chooser:** Routes agents to load only the matching `references/*.md` file (`SCHEMA.md`, `SERVICES_LAYERS.md`, `CONFIG.md`, `SCHEDULING.md`, `CACHING.md`, `STREAMS.md`, `HTTP_CLIENTS.md`, `TESTING.md`) rather than reading all docs upfront.
- **Core Effect v4 defaults documented:** `Effect.gen`, `Effect.fn("Domain.operation")`, `Context.Service`, `Layer.effect`, `Schema.Struct` + same-name `interface`, `Schema.TaggedError`, `Data.TaggedEnum`, `Config` instead of raw `process.env`, `Schema.decodeUnknownEffect` for unknown wire input, and deterministic Effect-aware tests without sleeps.

### `kitlangton/effect-institute` and `kitlangton/effect-solutions`

Sources: `README.md` of both repos (2026-12-18).

- **`effect-institute` stack:** Effect v4, `@effect/atom-react`, TanStack Start, Cloudflare Workers, PixiJS, Shiki, and Tone.js.
- **TypeScript 7 + Effect diagnostics:** Runs typechecks via `effect-tsgo` ("TypeScript 7 through `effect-tsgo`, which adds Effect diagnostics"), Vitest for tests, and Biome for lint/format.
- **Build-artifact isolation guard (`scripts/check-dist/`):** Fails `bun run build` if dev-only authoring code or tokens (`__authoring`, `api.elevenlabs.io`, `ELEVENLABS`) leak into `dist/`. Enforces ternary `import.meta.env.DEV ? lazy(...) : null` for dead-code elimination rather than `if (import.meta.env.PROD) return`.
- **Zero-key invariant:** "Nothing may need a key at startup, in tests, or in the build." Includes a `bun narrate doctor` command and `--dry-run` deploy checker (`bun scripts/deploy/cf-deploy.ts production --dry-run`).
- **`effect-solutions`:** Offline-accessible CLI (`bunx effect-solutions list|show`) paired with Effect-LSP-validated code examples.
