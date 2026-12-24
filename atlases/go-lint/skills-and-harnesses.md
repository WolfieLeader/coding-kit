# Go skills, external skill catalogs, and harness findings

Facts collected on 2026-12-10 from public GitHub repositories (`gh api` / raw files), JetBrains blog posts, and published 2026 research on coding-agent harnesses. This file catalogs public Go and cross-language skill ecosystems and maps each recurring Go rule class to the verification mechanism that can check it.

## Go-specific skill repositories and IDE skills

| Source | Repo / URL | Stars / License (2026-12-10) | Scope and structure |
| --- | --- | --- | --- |
| JetBrains `go-modern-guidelines` | https://github.com/JetBrains/go-modern-guidelines | 4,042★ / Apache-2.0 | 54 versioned guidelines through Go 1.27 (`generic_methods`, `json_v2`, `promoted_field_literals`, `strings_bytes_cut_last`, `stdlib_uuid`, `url_clone`, and earlier Go 1.18–1.26 idioms). `FEATURES.md` marks which guidelines have a `modernize` analyzer and which do not. Progressive CLI disclosure (`list --file-path`, `explain <id>`). |
| JetBrains GoLand `goland-debugger` | https://blog.jetbrains.com/go/2026/12/09/goland-debugger-skill/ | Blog post 2026-12-08/09 (GoLand 2026.3.1+) | Runtime debugging protocol over GoLand/Delve tools (`xdebug_start_debugger_session`, `set/list/remove_breakpoints`, `get_stack`, `get_frame_values`, `get_value_by_path`, `evaluate_expression`, `get_threads` including goroutines). Sets breakpoints before launch, requires a breakpoint hit before claiming a line ran, requires isolating the first incorrect state change before editing, restores/removes breakpoints afterward, and forbids falling back to print statements. Sample repo: https://github.com/JetBrains/goland-documentation-samples/tree/main/debuggerSkillSetup. |
| Delve & `go-delve/mcp-dap-server` | https://github.com/go-delve/delve · https://github.com/go-delve/mcp-dap-server | 24,990★ / 110★ / MIT | Standard Go debugger (`v1.27.2`) with built-in DAP server (`dlv dap`), plus the official Delve MCP-to-DAP bridge (`mcp-dap-server`: 13 streamlined tools over stdio + loopback-only DAP socket, `source`/`binary`/`core`/`attach` modes, 4 debug playbooks under `skills/`). |
| JetBrains GoLand profiler skill | https://blog.jetbrains.com/go/ (GoLand 2026.3) | IDE skill (2026) | Connects coding agents to GoLand CPU/memory profiling sessions instead of guessing performance bottlenecks statically. |
| `samber/cc-skills-golang` | https://github.com/samber/cc-skills-golang | 4,118★ / MIT | 46 modular skills routed by `golang-how-to`, including `golang-safety`, `golang-concurrency`, `golang-error-handling`, `golang-database`, `golang-testing`, `golang-troubleshooting`, `golang-security`, `golang-performance`, and `golang-gopls`. |
| `cxuu/golang-skills` | https://github.com/cxuu/golang-skills | 203★ / Apache-2.0 | 16 Go skills distilled from Google, Uber, and Effective Go, governed by a single-owner map (`docs/RULE_OWNERSHIP.md`) and accompanied by AST verification scripts (`check-docs-ast.go`, `check-errors-ast.go`, `check-interface-compliance.go`, `bench-compare.sh`, `pre-review.sh`). |

## Cross-language engineering skills and agent ecosystems

| Source | Repo / URL | Stars / License (2026-12-10) | Notable skills / focus |
| --- | --- | --- | --- |
| Matt Pocock | https://github.com/mattpocock/skills | 343,981★ / MIT | Small, single-purpose engineering workflow skills (`/grill-me`, `/tdd`, codebase-design, domain-modeling, handoff, writing-for-agents). |
| Lauren Tan (`poteto`) | https://github.com/poteto/noodle · https://github.com/poteto/how · https://github.com/poteto/verification-skill-example · https://github.com/poteto/brainmaxxing | 905★ / 1,091★ / 276★ / 477★ (MIT on `noodle`) | Skill-driven agent orchestration (`noodle`), architecture explanation (`how`), project-local verification with typed feature maps (`verification-skill-example`), persistent memory and skill improvement (`brainmaxxing`). |
| Kit Langton | https://skills.kitlangton.com/ · https://github.com/kitlangton/skills | 361★ / MIT | `swarm`, `api-design`, `simplify`, `first-principles`, `decisions`, `catch-up`, `pr-brief`, and `effect` (production TypeScript Effect v4). |
| Addy Osmani | https://github.com/addyosmani/agent-skills | 123,875★ / MIT | Production engineering skills: API design, security checklists, performance optimization, observability, frontend UI. |
| Jesse Vincent (`obra`) | https://github.com/obra/superpowers | 335,727★ / MIT | Structured agent workflow skills: verification before completion, systematic debugging, receiving code review, planning. |
| Timescale (`pg-aiguide`) | https://github.com/timescale/pg-aiguide | 1,893★ / Apache-2.0 | PostgreSQL migration, indexing, and query-safety skills plus an MCP documentation server. |

## Extraction: skill rules and recurring bugs by enforcement mechanism

Every rule class appearing across the Go skill repositories above, [analyzers.md](analyzers.md), [recurring-checks.md](recurring-checks.md), and Go 1.27's standard library, grouped by the strongest deterministic layer that can check it.

| Rule / bug class | Seen in | Covered by `golangci-lint v2.16.0` | Stronger or missing check |
| --- | --- | --- | --- |
| Go 1.18–1.27 syntax modernizations (`any`, `rangeint`, `errorsastype`, `newexpr`, `waitgroupgo`, `testingcontext`, `embedlit`, `slicesbackward`, `atomictypes`, etc.) | `JetBrains/go-modern-guidelines` | Yes (`modernize`, `staticcheck` S1) | None needed |
| Dropped errors, nil-error returns, unchecked type assertions, `defer` in loops, `SELECT *`, unclosed `sql.Rows` | `samber/cc-skills-golang`, `cxuu/golang-skills`, [recurring-checks.md](recurring-checks.md) | Yes (`errcheck`, `nilerr`, `nilnesserr`, `forcetypeassert`, `gocritic`, `unqueryvet`, `sqlclosecheck`, `rowserrcheck`) | None needed |
| Missing `bufio.Scanner.Err()` and `database/sql.Rows.Err()` (`x/tools` passes) | [toolchain.md](toolchain.md) | No (`govet` in v2.16.0 omits both) | Custom `go/analysis` runner importing `x/tools/go/analysis/passes/{scannererr,sqlrowserr}` |
| Outer `db`/`pool`/`repo` handle used inside a `tx` callback | [recurring-checks.md](recurring-checks.md) (Countingup, lnd, coder, Léon H.), `samber/golang-database` | No | Custom `go/analysis` analyzer (`txscope`) |
| `time.Time` compared with `!=` (`QF1009` checks `==` only) | Tailscale `cmd/tsvet`, [analyzers.md](analyzers.md) | Partial (`QF1009` covers `==` only) | Custom `go/analysis` analyzer (`timeequal`) |
| `time.Duration` in a struct that `encoding/json/v2` encodes, with or without `,format:` (runtime error: no default representation, and Go 1.27.5 refuses the [`format:` tag option](https://go.dev/issue/79071)) | Go 1.27 `encoding/json/v2`, Tailscale `jsonduration` | No | Custom `go/analysis` analyzer (`jsonduration`) |
| `omitempty` on `bool`, numeric, or `time.Time` fields under `encoding/json/v2` (does not omit zero values) | Go 1.27 `encoding/json/v2`, `JetBrains/go-modern-guidelines` | No | Custom `go/analysis` analyzer (`jsonv2omitempty`) |
| Unbounded HTTP request/response bodies and gzip decompression (`r.Body`, `resp.Body`, `*gzip.Reader`) | `samber/golang-safety`, Cilium `ioreadall` | No | Custom `go/analysis` analyzer (`boundedio`: request bodies and gzip) |
| `http.Client{}` / `new(http.Client)` / `var c http.Client` with zero `Timeout` | `samber/golang-safety` | Partial (`forbidigo` bans `http.DefaultClient` only) | Custom `go/analysis` analyzer (`httpclienttimeout`) |
| Missing `SIGTERM` in `signal.Notify`/`NotifyContext`, unbounded `http.Server.Shutdown(context.Background())`, `http.Server.Close()` in prod code | `samber/golang-concurrency` | No | Custom `go/analysis` analyzer (`shutdown`) |
| Wall-clock waits in unit tests (`<-time.After`, `time.NewTimer`, `time.NewTicker`) | `samber/golang-testing`, [recurring-checks.md](recurring-checks.md) | Partial (`forbidigo` bans `time.Sleep` only) | Custom `go/analysis` analyzer (`testclock`) |
| `context.Background()`/`TODO()` inside non-`main` helpers in `main.go` | `samber/golang-context`, `cxuu/golang-skills` | Partial (`forbidigo` allows all of `main.go`) | Custom `go/analysis` analyzer (`mainrootctx`) |
| Dropped `pgconn.CommandTag` row count on `UPDATE`/`DELETE` or `:execresult` calls | `samber/golang-database` | No | Custom `go/analysis` analyzer (`pgxrowsaffected`) |
| Logging whole structs, `http.Header`, or raw query strings (`r.URL.String()`, `r.URL.RawQuery`) via `slog` | `samber/golang-security`, Datadog `telemetrysafety`, CockroachDB `fmtsafe` | No | Custom `go/analysis` analyzer (`slogsafe`) |
| Postgres migration lock/DDL hazards and expand/contract breaks | `timescale/pg-aiguide`, Mattermost `concurrentIndex` | No | `squawk` CLI (`v2.75.0`) on each migration's Up section |
| SQL queries checked against schema and custom query rules | `sqlc` ecosystem | No | `sqlc vet` (`v1.31.1`) |
| Protobuf style, formatting, and breaking wire changes | Buf ecosystem, [oss-findings.md](oss-findings.md) | No | `buf lint` / `buf format` (`v1.76.0`) |
| Markdown broken local links and formatting/structure | Repo documentation checks | No | `lychee --offline` + `rumdl` (`v0.4.1`) |
| Transitive Go dependency capability escalation (`NETWORK`, `FILES`, `OPERATING_SYSTEM`, `ARBITRARY_EXECUTION`) | Google `capslock` (`v0.3.4`) | No | `capslock` CLI |
| Built binary hygiene (`go version -m`: Go version, `CGO_ENABLED=0`, `-trimpath`, no `-race`/dirty tree) | Release verification | No | Binary metadata guard (`go version -m`) |
| Destructive shell commands, secret-file access, `--no-verify`, direct commits/pushes to `main`, hook tampering | Harness safety | No | Cross-kit `PreToolUse` shell guard + git hooks (`commit-msg`, `pre-push`) |
| Interactive root-cause debugging (breakpoints, stack/frame inspection, goroutines), CPU/memory/`goroutineleak` profiling, Go 1.27 API design judgment, cross-file authz/invariant review | JetBrains `goland-debugger`/`profiler`, Robinhood Prowler, Uber `uReview`, Block `CodeCrucible` | Not statically checkable | On-demand AAIF `SKILL.md` skills + `dlv` (`v1.27.2`) + `pprof` |

## Harness-engineering research and standards (2026)

- **ETH Zurich `AGENTS.md` empirical study (Gloaguen et al., 2026):** Evaluated Claude Code, OpenAI Codex, and Qwen Code across repository tasks. LLM-generated repository context files lowered task success by ~3% and raised inference costs by >20%; human-written files yielded ~4% gain while still adding >20% cost through over-obedience and anchoring.
- **Linux Foundation Agentic AI Foundation (AAIF):** Houses `AGENTS.md` (repository instructions), `agentskills.io` (`SKILL.md` on-demand modular capabilities), MCP, and Block's Goose under neutral governance.
- **Harness patterns across industry write-ups (2026):**
  - **OpenAI Codex harness & Anthropic agent harness:** Separate planning/generation from evaluation; keep context windows small; feed structured mechanical error messages back into the loop.
  - **Martin Fowler / Thoughtworks ("Guides vs. Sensors") & Grafana Flint (2026-06):** Quiet on clean runs ("a clean run prints nothing"), verbose with exact fix hints on failure, plus fast auto-fix loops.
  - **Stripe Minions (2026-02):** Deterministic local lint node inside the agent loop, capped at 2 CI rounds before human escalation.
  - **Cloudflare Linter Miners & GitHub `gh-aw` (`pr-to-go-linter`):** Promote recurring PR/agent bug classes into deterministic analyzers with fixtures.
  - **Robinhood Prowler (2026-10), Block CodeCrucible (2026-07), Uber `uReview` (2025-08):** Use static analysis for syntactic/local rules and targeted LLM review passes for cross-file context bugs (such as BOLA) that static rules cannot see.
