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
	@if command -v cargo-coding-kit >/dev/null 2>&1; then cargo coding-kit .; \
	else echo "coding-kit: not installed, so its rules did NOT run (required in CI). Install it: cargo install --locked coding-kit" >&2; [ -z "$$CI" ]; fi

deny:
	cargo deny check bans licenses sources

machete:
	cargo machete

opengrep:
	@if [ ! -f "$(OPENGREP_CONFIG)" ]; then echo "opengrep: $(OPENGREP_CONFIG) not found, so its rules did NOT run (required in CI)" >&2; [ -z "$$CI" ]; \
	elif ! command -v opengrep >/dev/null 2>&1; then echo "opengrep: not installed, so its rules did NOT run (required in CI)" >&2; [ -z "$$CI" ]; \
	else opengrep scan --config "$(OPENGREP_CONFIG)" --enable-interfile --no-rewrite-rule-ids --error --quiet .; fi

betterleaks:
	betterleaks git --no-banner --redact --no-allow-signatures --include=merges --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then actionlint; fi

# The most cautious persona also reports what the GitHub Actions kit calls clean. The kit's script keeps of each audit
# what the kit decided, and without the script the severity has to do. The script fails when zizmor prints no JSON.
ZIZMOR_CONFIG := $(firstword $(wildcard .github/zizmor.yml zizmor.yml))
ZIZMOR        := zizmor --offline $(if $(ZIZMOR_CONFIG),--config $(ZIZMOR_CONFIG) )--persona=auditor --no-ignores --strict-collection

zizmor:
	@if [ ! -d .github ]; then :; \
	elif [ -f scripts/check-workflows.ts ]; then $(ZIZMOR) --no-exit-codes --format=json .github | node scripts/check-workflows.ts --zizmor; \
	else $(ZIZMOR) --min-severity=medium .github; fi

coverage:
	cargo llvm-cov nextest --workspace --locked --fail-under-lines $(COV_MIN)

advisories:
	cargo deny check advisories

osv:
	osv-scanner scan --lockfile Cargo.lock

# Both halves of the Docker kit: hadolint (with .hadolint.yaml when present) and scripts/check-docker.ts.
DOCKER_PRUNE    := \( -name .git -o -name node_modules -o -name .venv -o -name target -o -name vendor \) -prune
DOCKER_DF       := \( -name Dockerfile -o -name 'Dockerfile.*' -o -name Containerfile -o -name 'Containerfile.*' -o -name '*.Dockerfile' -o -name '*.dockerfile' -o -name '*.Containerfile' -o -name '*.containerfile' \) ! -name '*.dockerignore' ! -name '*.j2' ! -name '*.jinja' ! -name '*.tmpl' ! -name '*.tpl' ! -name '*.template' ! -name '*.example' ! -name '*.sample' ! -name '*.md' ! -name '*.txt'
DOCKER_COMP     := \( -name 'compose.y*ml' -o -name 'compose[.-]*.y*ml' -o -name 'docker-compose.y*ml' -o -name 'docker-compose[.-]*.y*ml' \)
HADOLINT_CONFIG := $(firstword $(wildcard .hadolint.yaml .hadolint.yml))

docker:
	@rc=0; cfg="$(HADOLINT_CONFIG)"; \
		if [ -n "$$cfg" ]; then find . $(DOCKER_PRUNE) -o -type f $(DOCKER_DF) -exec hadolint --disable-ignore-pragma --config "$$cfg" -- {} + || rc=1; \
		else find . $(DOCKER_PRUNE) -o -type f $(DOCKER_DF) -exec hadolint --disable-ignore-pragma -- {} + || rc=1; fi; \
		if [ -f scripts/check-docker.ts ]; then find . $(DOCKER_PRUNE) -o -type f \( $(DOCKER_DF) -o $(DOCKER_COMP) \) -exec node scripts/check-docker.ts {} + || rc=1; \
		elif [ -n "$$(find . $(DOCKER_PRUNE) -o -type f \( $(DOCKER_DF) -o $(DOCKER_COMP) \) -print -quit)" ]; then if [ -n "$$CI" ] || { [ -n "$$cfg" ] && awk '{sub(/#.*/,"")} /(^|[{,[:space:]])["\047]?ignored["\047]?[[:space:]]*:[[:space:]]*\[[^]]*DL300[267]([^A-Za-z0-9_][^]]*)?\]/{f=1} /^[{[:space:]]*["\047]?[A-Za-z0-9_-]+["\047]?[[:space:]]*:/{ign=($$0~/^[{[:space:]]*["\047]?ignored["\047]?[[:space:]]*:/ && $$0!~/\[[^]]*\]/)} ign && /(^|[^A-Za-z0-9_])DL300[267]([^A-Za-z0-9_]|$$)/{f=1} END{exit !f}' "$$cfg"; }; then echo "docker: scripts/check-docker.ts is missing (required when .hadolint.yaml disables DL3002/DL3006/DL3007 or in CI); copy it from the Docker kit" >&2; rc=1; else echo "docker: scripts/check-docker.ts is missing, so its rules did NOT run; copy it from the Docker kit" >&2; fi; fi; exit $$rc
