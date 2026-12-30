# C#/.NET verification Makefile — copy to your repository root and adapt.
#
# Targets:
#   make verify  — fast offline checks (restore --locked-mode, format, build with all analyzers, test, betterleaks, actionlint, zizmor)
#   make full    — verify + Coverlet coverage floor, NuGet vulnerability audit, osv-scanner, hadolint and check-docker.ts
#   make fix     — safe mechanical formatting fixes (dotnet format)
#   make clean   — remove build and test artifacts

SOLUTION ?= Service.sln
COV_MIN  ?= 80

.DEFAULT_GOAL := verify

.PHONY: all verify full fix clean
.PHONY: restore fmt build test betterleaks actionlint zizmor
.PHONY: coverage audit osv docker

all: verify

verify: restore fmt build test betterleaks actionlint zizmor

full: verify coverage audit osv docker

fix:
	dotnet format "$(SOLUTION)"

clean:
	dotnet clean "$(SOLUTION)"
	rm -rf TestResults

restore:
	dotnet restore "$(SOLUTION)" --locked-mode

fmt:
	dotnet format "$(SOLUTION)" --no-restore --verify-no-changes

build:
	dotnet build "$(SOLUTION)" --no-restore -c Release

test:
	dotnet test --solution "$(SOLUTION)" --no-build -c Release

betterleaks:
	betterleaks git --no-banner --redact --no-allow-signatures --include=merges --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then actionlint; fi

zizmor:
	@if [ -d .github ]; then zizmor --offline --persona=auditor --no-ignores --strict-collection .github; fi

# Only your own code counts: source generators write into obj/, and some packages ship debug symbols.
coverage:
	dotnet test --solution "$(SOLUTION)" -c Release -- --coverlet --coverlet-output-format cobertura \
		--coverlet-exclude-by-file "**/obj/**" --coverlet-exclude-assemblies-without-sources MissingAll \
		--coverlet-threshold "$(COV_MIN)" --coverlet-threshold-type line --coverlet-threshold-stat Total

# `dotnet package list --vulnerable` exits 0 on a finding, so the report is read instead.
audit:
	@report="$$(dotnet package list --project "$(SOLUTION)" --vulnerable --include-transitive --format json)" || { echo "$$report" >&2; exit 1; }; \
	if echo "$$report" | grep -q '"vulnerabilities"'; then echo "$$report" >&2; echo "audit: a package above has a known vulnerability" >&2; exit 1; fi

osv:
	@if find . -name packages.lock.json -print -quit | grep -q .; then \
		find . -name packages.lock.json -exec osv-scanner scan --lockfile {} +; \
	fi

# Both halves of the Docker kit: hadolint (with .hadolint.yaml when present) and scripts/check-docker.ts.
HADOLINT_CONFIG := $(firstword $(wildcard .hadolint.yaml .hadolint.yml))
DOCKER_FILES    := $(wildcard Dockerfile compose.y*ml compose[.-]*.y*ml docker-compose.y*ml docker-compose[.-]*.y*ml)

docker:
	@if [ -n "$(DOCKER_FILES)" ]; then rc=0; \
		if [ -f Dockerfile ]; then hadolint --disable-ignore-pragma $(if $(HADOLINT_CONFIG),--config $(HADOLINT_CONFIG) )Dockerfile || rc=1; fi; \
		if [ -f scripts/check-docker.ts ]; then node scripts/check-docker.ts $(DOCKER_FILES) || rc=1; \
		elif [ -n "$(HADOLINT_CONFIG)$$CI" ]; then echo "docker: scripts/check-docker.ts is missing (required with .hadolint.yaml or in CI); copy it from the Docker kit" >&2; rc=1; \
		else echo "docker: scripts/check-docker.ts is missing, so its rules did NOT run; copy it from the Docker kit" >&2; fi; exit $$rc; fi
