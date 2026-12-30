# Swift verification Makefile — copy to your repository root and adapt.
#
# Targets:
#   make verify  — fast offline checks (fmt, swiftlint, test, coding-kit, opengrep, apple-config, codegen, betterleaks, actionlint, zizmor)
#   make full    — verify + llvm-cov coverage threshold + osv-scanner + docker
#   make fix     — safe mechanical fixes (swift format --in-place, swiftlint --fix)
#   make clean   — remove .build artifacts
#
# Every required check fails if its tool is missing (no silent skips in CI).

PROFILE          ?= service
COV_MIN          ?= 90
SWIFT_PATHS      ?= Sources Tests
SWIFT_FORMAT_CFG ?= swift-format.json
SWIFTLINT_CFG    ?= .swiftlint.yml
OPENGREP_CONFIG  ?= opengrep/request-input.yaml
CODEGEN_CMD      ?=

PROFILES := service mobile native-module library cli
# A typo such as PROFILE=Mobile would skip the checks of that profile.
ifneq ($(words $(PROFILE)) $(filter $(PROFILES),$(PROFILE)),1 $(PROFILE))
$(error PROFILE is "$(PROFILE)"; use one of: $(PROFILES))
endif

.DEFAULT_GOAL := verify

.PHONY: all verify full fix clean
.PHONY: fmt lint test coding-kit opengrep apple-config codegen-check betterleaks actionlint zizmor
.PHONY: coverage osv docker

all: verify

verify: fmt lint test coding-kit opengrep apple-config codegen-check betterleaks actionlint zizmor

full: verify coverage osv docker

fix:
	swift format format --in-place --recursive --parallel --configuration "$(SWIFT_FORMAT_CFG)" $(SWIFT_PATHS)
	swiftlint lint --fix --config "$(SWIFTLINT_CFG)"

clean:
	swift package clean

fmt:
	swift format lint --strict --recursive --parallel --configuration "$(SWIFT_FORMAT_CFG)" $(SWIFT_PATHS)

lint:
	swiftlint lint --strict --config "$(SWIFTLINT_CFG)"

test:
	swift test --force-resolved-versions

coding-kit:
	@command -v coding-kit-swift >/dev/null 2>&1 || { echo "coding-kit-swift is required; download it from the GitHub Release coding-kit-swift, or build kits/swift/analyzers" >&2; exit 2; }
	coding-kit-swift --profile "$(PROFILE)" .

opengrep:
	@test -f "$(OPENGREP_CONFIG)" || { echo "missing $(OPENGREP_CONFIG)" >&2; exit 2; }
	@command -v opengrep >/dev/null 2>&1 || { echo "opengrep is required" >&2; exit 2; }
	opengrep scan --config "$(OPENGREP_CONFIG)" --no-rewrite-rule-ids --error --quiet .

apple-config:
ifneq ($(filter mobile native-module,$(PROFILE)),)
	@test -f scripts/check-apple-config.ts || { echo "missing scripts/check-apple-config.ts" >&2; exit 2; }
	node scripts/check-apple-config.ts --require-privacy-manifest .
endif

codegen-check:
ifeq ($(PROFILE),native-module)
	$(CODEGEN_CMD)
	git diff --exit-code
endif

betterleaks:
	@command -v betterleaks >/dev/null 2>&1 || { echo "betterleaks is required" >&2; exit 2; }
	betterleaks git --no-banner --redact --no-allow-signatures --include=merges --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then \
		command -v actionlint >/dev/null 2>&1 || { echo "actionlint is required when .github/workflows exists" >&2; exit 2; }; \
		actionlint; \
	fi

zizmor:
	@if [ -d .github ]; then \
		command -v zizmor >/dev/null 2>&1 || { echo "zizmor is required when .github exists" >&2; exit 2; }; \
		zizmor --offline --persona=auditor --no-ignores --strict-collection .github; \
	fi

coverage:
	swift test --enable-code-coverage --force-resolved-versions
	@set -e; bin="$$(swift build --show-bin-path)"; prof="$$bin/codecov/default.profdata"; test_bin="$$(find "$$bin" -maxdepth 4 \( -path '*.xctest/Contents/MacOS/*' -o -name '*PackageTests.xctest' \) -type f -perm -111 | head -n 1)"; \
	test -n "$$test_bin" || { echo "unable to locate test binary under $$bin" >&2; exit 2; }; \
	cov="llvm-cov"; command -v xcrun >/dev/null 2>&1 && cov="xcrun llvm-cov"; tmp="$$(mktemp)"; trap 'rm -f "$$tmp"' EXIT; \
	$$cov report "$$test_bin" --instr-profile="$$prof" --ignore-filename-regex='\.build|Tests/' > "$$tmp" && awk -v floor="$(COV_MIN)" '/^TOTAL/{ seen++; pct=$$(NF-3)+0 } END{ if (seen != 1) { print "llvm-cov printed no TOTAL line" > "/dev/stderr"; exit 1 }; print "line coverage: " pct "% (floor: " floor "%)"; exit (pct < floor) }' "$$tmp"

osv:
	@command -v osv-scanner >/dev/null 2>&1 || { echo "osv-scanner is required" >&2; exit 2; }
	osv-scanner scan --lockfile Package.resolved

docker:
	@if [ -f Dockerfile ]; then \
		command -v hadolint >/dev/null 2>&1 || { echo "hadolint is required when Dockerfile exists" >&2; exit 2; }; \
		hadolint --disable-ignore-pragma Dockerfile || exit; \
		if [ -f scripts/check-docker.ts ]; then node scripts/check-docker.ts .; elif [ -n "$${CI:-}" ]; then echo "missing scripts/check-docker.ts in CI" >&2; exit 2; fi; \
	fi
