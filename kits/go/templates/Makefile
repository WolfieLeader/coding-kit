# Parallel Go verification Makefile — copy to your module root and adapt.
#
# Targets:
#   make verify  — fast offline checks (default)
#   make full    — verify + shuffle tests, benchmarks (1x), integration, deadcode, go fix, govulncheck, docker
#   make fix     — safe mechanical fixes (golangci-lint --fix, go fix, go mod tidy)
#   make clean   — clear the Go test cache

JOBS                ?= $(shell nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)
ROLE                ?= service
INTEGRATION_TAGS    ?= integration
TEST_TIMEOUT        ?= 2m
INTEGRATION_TIMEOUT ?= 5m

MAKEFLAGS += -j$(JOBS) -k --no-print-directory

.DEFAULT_GOAL := verify

.PHONY: all verify full fix clean prepare
.PHONY: lint coding-kit tagged-tests test tidy betterleaks actionlint zizmor
.PHONY: test-shuffle bench integration deadcode go-fix govulncheck docker

all: verify

# Warm build and test caches once so parallel targets do not duplicate compilation.
prepare:
	@go test -exec=true ./...

verify: lint coding-kit tagged-tests test tidy betterleaks actionlint zizmor

full: verify test-shuffle bench integration deadcode go-fix govulncheck docker

fix:
	golangci-lint run --fix ./...
	go fix ./...
	go mod tidy

clean:
	go clean -testcache

lint: prepare
	golangci-lint run ./...

coding-kit: prepare
	CODING_KIT_ROLE=$(ROLE) go tool coding-kit ./...

# Compile build-tagged tests without running them so they never bit-rot.
tagged-tests: prepare
	go test -tags=$(INTEGRATION_TAGS) -run='^$$' ./...

test: prepare
	go test -race -count=1 -timeout=$(TEST_TIMEOUT) ./...

tidy:
	go mod tidy -diff

betterleaks:
	betterleaks git --no-banner --redact --no-allow-signatures --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then actionlint; fi

zizmor:
	@if [ -d .github ]; then zizmor --offline --strict-collection .github; fi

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
	govulncheck ./...

docker:
	@if [ -f Dockerfile ]; then hadolint Dockerfile; fi
