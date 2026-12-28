# Rust verification Makefile — copy to your workspace root and adapt.
#
# Targets:
#   make verify  — fast offline checks (fmt, clippy, nextest, doctests, coding-kit, deny, machete, opengrep, betterleaks)
#   make full    — verify + llvm-cov coverage, cargo-deny advisories, osv-scanner, docker
#   make fix     — safe mechanical fixes (cargo fmt, cargo clippy --fix)
#   make clean   — remove target artifacts

COV_MIN         ?= 80
OPENGREP_CONFIG ?= opengrep/request-input.yaml

.DEFAULT_GOAL := verify

.PHONY: all verify full fix clean
.PHONY: fmt clippy test doctest coding-kit deny machete opengrep betterleaks actionlint zizmor
.PHONY: coverage advisories osv docker

all: verify

verify: fmt clippy test doctest coding-kit deny machete opengrep betterleaks actionlint zizmor

full: verify coverage advisories osv docker

fix:
	cargo fmt --all
	cargo clippy --workspace --all-targets --fix --allow-dirty --allow-staged

clean:
	cargo clean

fmt:
	cargo fmt --all -- --check

clippy:
	cargo clippy --workspace --all-targets --locked -- -D warnings

test:
	cargo nextest run --workspace --locked

# cargo test --doc fails in a workspace with no library to test.
doctest:
	@meta="$$(cargo metadata --no-deps --format-version 1)" || exit; \
	case "$$meta" in *'"doctest":true'*) cargo test --doc --workspace --locked ;; esac

# The analyzers of the kit, for what rustc and Clippy accept.
coding-kit:
	@if command -v cargo-coding-kit >/dev/null; then cargo coding-kit .; \
	else echo "coding-kit: not installed, so its rules did NOT run. Install it: cargo install --locked cargo-coding-kit" >&2; fi

deny:
	cargo deny check bans licenses sources

machete:
	cargo machete

opengrep:
	@if [ -f "$(OPENGREP_CONFIG)" ]; then opengrep scan --config "$(OPENGREP_CONFIG)" --no-rewrite-rule-ids --error --quiet .; fi

betterleaks:
	betterleaks git --no-banner --redact --no-allow-signatures --include=merges --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then actionlint; fi

zizmor:
	@if [ -d .github ]; then zizmor --offline --strict-collection .github; fi

coverage:
	cargo llvm-cov nextest --workspace --locked --fail-under-lines $(COV_MIN)

advisories:
	cargo deny check advisories

osv:
	osv-scanner scan --lockfile Cargo.lock

docker:
	@if [ -f Dockerfile ]; then hadolint Dockerfile; fi
