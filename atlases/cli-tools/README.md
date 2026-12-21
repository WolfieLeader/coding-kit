# CLI tools atlas

Command-line tools used by coding agents and human developers across search, structured data, git/GitHub, browser/mobile automation, secret handling, security/docs checking, and benchmarking—plus documented engineering trade-offs between plain CLIs and Model Context Protocol (MCP) servers.

## Snapshot

- Date: 2026-12-18, for live GitHub API metadata (stars, SPDX license, primary language, last push date, description) and pinned release versions in [kits/repo/tools/tools.tsv](../../kits/repo/tools/tools.tsv).

## Numbers

| Count | What was counted |
| ---: | --- |
| 33 | Public CLI tools inventoried with live GitHub API metadata on 2026-12-18 ([developer-clis.md](developer-clis.md) and [agent-clis.md](agent-clis.md)). |
| 28 | Binaries currently pinned with SHA-256 checksums for Linux in [kits/repo/tools/tools.tsv](../../kits/repo/tools/tools.tsv). |
| 4 | Primary engineering sources comparing CLI invocation, Code Mode, and MCP servers ([cli-vs-mcp.md](cli-vs-mcp.md)). |

## Files

| File | Contents |
| --- | --- |
| [developer-clis.md](developer-clis.md) | Core fast CLIs for search/AST, structured data, git/diffing, docs/security checking, runtimes/task runners, and interactive TUIs. |
| [agent-clis.md](agent-clis.md) | Agent-specific CLIs for headless web browsing, browser/mobile automation, secret isolation, visual bug capture, and durable agent timers. |
| [cli-vs-mcp.md](cli-vs-mcp.md) | Primary practitioner and platform observations on when coding agents use shell CLIs vs. MCP servers vs. Code Mode. |

## Method

- Repository stars, SPDX license IDs, primary languages, descriptions, and latest push dates were queried through the GitHub REST API on 2026-12-18.
- Pinned versions in [kits/repo/tools/tools.tsv](../../kits/repo/tools/tools.tsv) are cross-referenced where a tool is already installed by `agentic-kit`.
- Quotes in [cli-vs-mcp.md](cli-vs-mcp.md) are verbatim from the primary posts read on 2026-12-18 or 2026-12-13 (dated beside each quote).

## Coverage limits

- Interactive full-screen TUIs (`lazygit`, `k9s`, `fzf`, `ghui`) require a TTY and hang if invoked directly inside a non-interactive agent shell; they are separated explicitly in [developer-clis.md](developer-clis.md#interactive-tuis-human-terminal-only).
- Language-specific linters and formatters (Go, TypeScript, SQL, Docker, Kubernetes, Terraform, GitHub Actions) are covered in their own atlases rather than repeated here.
