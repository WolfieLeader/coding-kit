# Parallel Python verification Makefile — copy to your project's root and adapt.
#
# Targets:
#   make verify  — fast offline checks (default)
#   make full    — verify + known vulnerabilities, docker
#   make fix     — safe mechanical fixes (ruff check --fix, ruff format)
#   make clean   — clear the caches of the tools
#
# uv, ruff, ty, opengrep, betterleaks, actionlint, zizmor, osv-scanner and hadolint come from
# kits/repo/tools at their pinned releases. pyproject.toml refuses another Ruff.

CPUS := $(shell nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)

# Ruff, ty and Opengrep each take every core they can get. On your computer two targets run at a
# time. CI has the machine for itself.
ifdef CI
JOBS ?= $(CPUS)
else
JOBS ?= 2
endif

OPENGREP_RULES ?= opengrep/request-input.yaml
CODING_KIT ?= .venv/bin/coding-kit

MAKEFLAGS += -j$(JOBS) -k --no-print-directory

.DEFAULT_GOAL := verify

.PHONY: all verify full fix clean prepare
.PHONY: lint format types test coding-kit opengrep betterleaks actionlint zizmor
.PHONY: vulnerabilities docker

all: verify

# The packages of uv.lock, and nothing else, in .venv. It fails when uv.lock is not what
# pyproject.toml asks for. ty and pytest read them.
prepare:
	@uv sync --locked --quiet

verify: lint format types test coding-kit opengrep betterleaks actionlint zizmor

full: verify vulnerabilities docker

fix:
	ruff check --fix .
	ruff format .

clean:
	ruff clean
	rm -rf .pytest_cache .hypothesis

lint:
	ruff check .

format:
	ruff format --check .

types: prepare
	ty check

# tests/test_architecture.py is one of them.
test: prepare
	uv run --no-sync pytest

# The analyzers of the kit, for what Ruff and ty accept: only the project's own binary, not another kit's on PATH.
coding-kit: prepare
	@if [ -x "$(CODING_KIT)" ]; then "$(CODING_KIT)" .; \
	else echo "coding-kit: not installed, so its rules did NOT run (required in CI). Install it: uv add --dev coding-kit" >&2; [ -z "$$CI" ]; fi

opengrep:
	opengrep scan --config $(OPENGREP_RULES) --enable-interfile --no-rewrite-rule-ids --error --quiet .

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

# `</dev/null` as the settings: an osv-scanner.toml in the project could hide a finding.
vulnerabilities:
	osv-scanner scan source --config=/dev/stdin --lockfile=uv.lock </dev/null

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
