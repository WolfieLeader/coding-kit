# Tools

The command-line tools the kits call and agents work with, the same set on macOS and on Ubuntu.

| Tool | For |
| --- | --- |
| `go`, `golangci-lint`, `delve` (`dlv`) | The [Go kit](../../go/README.md): compiler, linter, and debugger, at the versions it pins. |
| `node`, `pnpm` | The [`coding-kit` package](../../typescript/coding-kit/README.md) (TypeScript, HTML, CSS): the runtime its tools and tests run on, and the package manager that installs them. |
| `uv`, `ruff`, `ty` | The [Python kit](../../python/README.md): packages and Python itself, linter and formatter, and type checker, at the versions it pins. |
| `cargo-deny`, `cargo-nextest`, `cargo-llvm-cov`, `cargo-machete` | The [Rust kit](../../rust/README.md): dependency policy, test runner, coverage, and unused dependencies, at the versions it pins. Its [`install-rust.sh`](../../rust/scripts/install-rust.sh) installs Rust itself. |
| `rg`, `fd`, `ast-grep` | Search: text, files, syntax. |
| `jq`, `yq` | Read and change JSON and YAML. |
| `gh` | GitHub. |
| `shellcheck`, `shfmt` | Lint and format shell scripts. |
| `actionlint`, `zizmor` | Lint and audit GitHub Actions workflows and composite actions. |
| `hadolint`, `checkmake` | Lint Dockerfiles and Makefiles. |
| `helm`, `kubeconform`, `kube-linter` | The [Kubernetes kit](../../kubernetes/README.md): render charts, validate objects against the pinned release's schemas, and lint them. |
| `buf` | Lint Protocol Buffers (`.proto`) and fail breaking schema changes ([`kits/go/templates/proto/buf.yaml`](../../go/templates/proto/buf.yaml)). |
| `sqlc`, `squawk` | Vet SQL queries (`sqlc vet`) and lint PostgreSQL migrations (`squawk`). |
| `betterleaks`, `osv-scanner` | Find secrets (with [`betterleaks.toml`](../betterleaks.toml)) and scan multi-ecosystem dependency vulnerabilities. |
| `opengrep` | Follow request input to SSRF, path traversal and SQL injection with the [TypeScript kit's](../../typescript/coding-kit/README.md#opengrep-taint-rules-) the [Python kit's](../../python/README.md) and the [Rust kit's](../../rust/README.md) rules. |
| `typos`, `lychee`, `rumdl` | Spelling, offline Markdown links, and Markdown linting. |
| `scc` | Count code. |

Two Go tools come from the project's `go.mod` instead, at the version it requires: `coding-kit` (the Go analyzers) and `deadcode` (`go get -tool golang.org/x/tools/cmd/deadcode@v0.54.0`). Run them via `go tool <name>` (or through the Go `Makefile` template).

## Install

macOS (Homebrew + direct checksum-verified releases for tools not in Homebrew core, such as `squawk` and `opengrep`):

```sh
sh kits/repo/tools/macos.sh
```

Ubuntu, amd64 or arm64:

```sh
sudo sh kits/repo/tools/ubuntu.sh                 # into /usr/local
PREFIX="$HOME/.local" sh kits/repo/tools/ubuntu.sh
```

lychee needs glibc 2.39, so Ubuntu 24.04 or newer. `ubuntu.sh` needs `curl`, `tar`, `unzip` and `sha256sum`, and installs nothing else. It downloads each tool's release from its publisher, at the version in `tools.tsv`, and installs a file only after its sha256 matches the pinned one.

Homebrew installs its current version of each formula, so macOS can be ahead of `tools.tsv`. The tests of the Go, Python, Docker, GitHub Actions, Kubernetes and Terraform kits fail when a tool they run is not the pinned release, and `kits/repo/tools/check.sh` fails when `.node-version` or the `packageManager` in `package.json` is not the node or pnpm that `tools.tsv` pins.

## Change the list

1. Add or change the tool in `Brewfile` (or `# direct: <name>` + `macos.sh` when not in Homebrew core) and in `tools.tsv`: one row per architecture, with the release URL, its sha256, and the path of the binary inside the archive.
2. Run `sh kits/repo/tools/check.sh`. It fails when the two lists name different tools, a tool lacks an architecture, or the pins differ from the Go, Python or Rust kit's.

CI installs the list on Ubuntu amd64 and arm64, runs every tool, and lints these scripts with the tools it just installed.
