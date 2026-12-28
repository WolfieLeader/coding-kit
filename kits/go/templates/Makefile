# Parallel Go verification Makefile — copy to your module root and adapt.
#
# Targets:
#   make verify  — fast offline checks (default)
#   make full    — verify + shuffle tests, benchmarks (1x), integration, deadcode, go fix, govulncheck, docker
#   make fix     — safe mechanical fixes (golangci-lint --fix, go fix, go mod tidy)
#   make fuzz    — run each fuzz target for FUZZ_TIME to find new failing inputs
#   make clean   — clear the Go test cache

CPUS                := $(shell nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)

# A Go target takes every core it can get, so ten of them at once ask for ten times the machine.
# On your computer two targets run at a time, each on half the cores. CI has the machine for itself.
ifdef CI
JOBS                ?= $(CPUS)
else
JOBS                ?= 2
GOMAXPROCS          ?= $(shell [ $(CPUS) -lt 4 ] && echo 2 || expr $(CPUS) / 2)
export GOMAXPROCS
endif

ROLE                ?= service
INTEGRATION_TAGS    ?= integration
TEST_TIMEOUT        ?= 2m
INTEGRATION_TIMEOUT ?= 5m
FUZZ_TIME           ?= 60s
MIGRATIONS          ?= migrations

MAKEFLAGS += -j$(JOBS) -k --no-print-directory

.DEFAULT_GOAL := verify

.PHONY: all verify full fix fuzz clean prepare
.PHONY: lint coding-kit tagged-tests test tidy betterleaks actionlint zizmor migrations sqlc
.PHONY: test-shuffle bench integration deadcode go-fix govulncheck docker

all: verify

# Warm build and test caches once so parallel targets do not duplicate compilation.
prepare:
	@go test -exec=true ./...

verify: lint coding-kit tagged-tests test tidy betterleaks actionlint zizmor migrations sqlc

full: verify test-shuffle bench integration deadcode go-fix govulncheck docker

fix:
	golangci-lint run --fix ./...
	go fix ./...
	go mod tidy

clean:
	go clean -testcache

# go test already replays each target's seeds and testdata/fuzz; this searches
# for new failing inputs, one target at a time, as go test -fuzz requires.
fuzz: prepare
	@for pkg in $$(go list ./...); do \
		for target in $$(go test -list='^Fuzz' $$pkg | grep '^Fuzz'); do \
			go test -run='^$$' -fuzz="^$${target}\$$" -fuzztime=$(FUZZ_TIME) $$pkg || exit 1; \
		done; \
	done

# --allow-serial-runners: a run in another worktree is waited for. Without it the second one exits 3.
lint: prepare
	golangci-lint run --allow-serial-runners ./...

# -sqltext.strict: the text of every query was written in the code, or is a query.SQL (templates/query).
# Leave it out while an older project still builds its queries as text.
coding-kit: prepare
	CODING_KIT_ROLE=$(ROLE) go tool coding-kit -sqltext.strict ./...

# Compile build-tagged tests without running them so they never bit-rot.
tagged-tests: prepare
	go test -tags=$(INTEGRATION_TAGS) -run='^$$' ./...

test: prepare
	go test -race -count=1 -timeout=$(TEST_TIMEOUT) ./...

tidy:
	go mod tidy -diff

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

# The SQL kit's migration checks, once the project has the script. MIGRATIONS names the folders.
migrations:
	@if [ -f scripts/check-migrations.sh ]; then sh scripts/check-migrations.sh $(MIGRATIONS); fi

sqlc:
	@if [ -f sqlc.yaml ]; then sqlc vet; fi

test-shuffle: prepare
	go test -race -shuffle=on -count=1 -timeout=$(TEST_TIMEOUT) ./...

bench: prepare
	go test -run='^$$' -bench=. -benchtime=1x ./...

integration: prepare
	go test -race -tags=$(INTEGRATION_TAGS) -count=1 -timeout=$(INTEGRATION_TIMEOUT) ./...

deadcode: prepare
	@out=$$(go tool deadcode -test ./...); test -z "$$out" || { printf '%s\n' "$$out"; exit 1; }

go-fix: prepare
	go fix -diff ./...

govulncheck: prepare
	go tool govulncheck ./...

docker:
	@if [ -f Dockerfile ]; then hadolint Dockerfile; fi
