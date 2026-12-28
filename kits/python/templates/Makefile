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
	else echo "coding-kit: not installed, so its rules did NOT run. Install it: uv add --dev coding-kit" >&2; fi

opengrep:
	opengrep scan --config $(OPENGREP_RULES) --enable-interfile --no-rewrite-rule-ids --error --quiet .

betterleaks:
	betterleaks git --no-banner --redact --no-allow-signatures --include=merges --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then actionlint; fi

zizmor:
	@if [ -d .github ]; then zizmor --offline --strict-collection .github; fi

# `</dev/null` as the settings: an osv-scanner.toml in the project could hide a finding.
vulnerabilities:
	osv-scanner scan source --config=/dev/stdin --lockfile=uv.lock </dev/null

docker:
	@if [ -f Dockerfile ]; then hadolint --config .hadolint.yaml Dockerfile; fi
