# Kotlin verification Makefile — copy to your repository root and adapt.
#
# Targets:
#   make verify  — fast offline checks (ktlint, detekt, compile/test, coding-kit, android-lint, codegen-check, opengrep, betterleaks, actionlint, zizmor)
#   make full    — verify + coverage, osv-scanner, docker
#   make fix     — safe mechanical formatting (ktlint --format)
#   make clean   — remove Gradle build artifacts

PROFILE             ?= service
PROFILE_LC          := $(shell printf '%s' '$(PROFILE)' | tr '[:upper:]' '[:lower:]')
COV_MIN             ?= 90
DETEKT_CONFIG       ?= config/detekt/detekt.yml
DETEKT_TASK         ?= detektMain
DETEKT_CLASSPATH    ?=
DETEKT_JDK_HOME     ?=
OPENGREP_CONFIG     ?= opengrep/request-input.yaml
CODING_KIT_JAR      ?= tools/coding-kit-kotlin-0.6.0.jar
CODEGEN_CMD         ?=
CODEGEN_DIR         ?= android/generated
GRADLE              ?= ./gradlew

.DEFAULT_GOAL := verify

.PHONY: all verify full fix clean
.PHONY: fmt detekt test coding-kit android-lint codegen-check opengrep betterleaks actionlint zizmor
.PHONY: coverage osv docker

all: verify

verify: fmt detekt test coding-kit android-lint codegen-check opengrep betterleaks actionlint zizmor

full: verify coverage osv docker

fix:
	ktlint --format "**/*.kt" "**/*.kts"

clean:
	$(GRADLE) clean

fmt:
	ktlint "**/*.kt" "**/*.kts"

# Runs detekt with full type resolution so ForbiddenMethodCall, UnsafeCallOnNullableType,
# ExitOutsideMain, and HasPlatformType actually fire. Prefers Gradle's detektMain task;
# falls back to detekt CLI with --analysis-mode=full and an explicit classpath.
detekt:
	@if [ -x "$(GRADLE)" ] || [ -f build.gradle.kts ] || [ -f build.gradle ]; then \
		$(GRADLE) $(DETEKT_TASK); \
	elif [ -f "$(DETEKT_CONFIG)" ]; then \
		cp="$(DETEKT_CLASSPATH)"; \
		if [ -z "$$cp" ] && command -v kotlinc >/dev/null 2>&1; then \
			kc_dir="$$(dirname "$$(command -v kotlinc)")"; \
			if [ -f "$$kc_dir/../lib/kotlin-stdlib.jar" ]; then \
				cp="$$kc_dir/../lib/kotlin-stdlib.jar"; \
			fi; \
		fi; \
		if [ -z "$$cp" ]; then \
			echo "detekt: full type resolution requires Gradle ($(DETEKT_TASK)) or DETEKT_CLASSPATH pointing to kotlin-stdlib and dependencies" >&2; \
			exit 1; \
		fi; \
		if [ -n "$(DETEKT_JDK_HOME)" ]; then \
			detekt --config "$(DETEKT_CONFIG)" --analysis-mode=full --classpath "$$cp" --jdk-home "$(DETEKT_JDK_HOME)"; \
		elif [ -n "$${JAVA_HOME:-}" ]; then \
			detekt --config "$(DETEKT_CONFIG)" --analysis-mode=full --classpath "$$cp" --jdk-home "$$JAVA_HOME"; \
		else \
			detekt --config "$(DETEKT_CONFIG)" --analysis-mode=full --classpath "$$cp"; \
		fi; \
	else \
		echo "detekt: neither Gradle build nor $(DETEKT_CONFIG) found" >&2; exit 1; \
	fi

test:
	$(GRADLE) test

# Standalone Kotlin 2.5 PSI analyzer (zero Gradle dependency at scan time).
coding-kit:
	@if [ -f "$(CODING_KIT_JAR)" ]; then \
		java -jar "$(CODING_KIT_JAR)" --profile "$(PROFILE_LC)" .; \
	else \
		echo "coding-kit-kotlin: $(CODING_KIT_JAR) not found; download it from the GitHub Release coding-kit-kotlin, or build it with '(cd kits/kotlin/analyzers && gradle shadowJar)'." >&2; exit 1; \
	fi

# Runs headless Android Lint (AGP 9.5.3) for mobile and native-module profiles.
android-lint:
	@if [ "$(PROFILE_LC)" = "mobile" ] || [ "$(PROFILE_LC)" = "native-module" ]; then \
		$(GRADLE) lint; \
	fi

# Runs the native bridge generator (when CODEGEN_CMD is set) and checks CODEGEN_DIR for modified or untracked drift.
codegen-check:
ifeq ($(PROFILE_LC),native-module)
ifneq ($(strip $(CODEGEN_CMD)),)
	$(CODEGEN_CMD)
else
	@if [ -n "$${CI:-}" ]; then \
		echo "codegen-check: set CODEGEN_CMD (for example 'npx nitrogen' or '$(GRADLE) generateCodegenArtifactsFromSchema') in CI" >&2; exit 1; \
	fi
endif
	@if [ -d "$(CODEGEN_DIR)" ]; then \
		drift="$$(git status --porcelain -- "$(CODEGEN_DIR)")"; \
		if [ -n "$$drift" ]; then \
			echo "codegen-check: uncommitted or untracked drift in $(CODEGEN_DIR):" >&2; \
			echo "$$drift" >&2; \
			exit 1; \
		fi; \
	elif [ -n "$(if $(strip $(CODEGEN_CMD)),1,)" ] || [ -n "$${CI:-}" ]; then \
		echo "codegen-check: expected generated directory $(CODEGEN_DIR) does not exist" >&2; exit 1; \
	fi
endif

opengrep:
	@if [ -f "$(OPENGREP_CONFIG)" ]; then \
		opengrep scan --config "$(OPENGREP_CONFIG)" --no-rewrite-rule-ids --error --quiet .; \
	elif [ -n "$${CI:-}" ]; then \
		echo "opengrep: $(OPENGREP_CONFIG) not found (required in CI)" >&2; exit 1; \
	else \
		echo "opengrep: $(OPENGREP_CONFIG) not found; copy kits/kotlin/opengrep/request-input.yaml" >&2; \
	fi

betterleaks:
	betterleaks git --no-banner --redact --no-allow-signatures --include=merges --config .betterleaks.toml

actionlint:
	@if [ -d .github/workflows ]; then actionlint; fi

zizmor:
	@if [ -d .github ]; then zizmor --offline --persona=auditor --no-ignores --strict-collection .github; fi

coverage:
	$(GRADLE) jacocoTestReport jacocoTestCoverageVerification

osv:
	@if [ -f gradle/verification-metadata.xml ]; then \
		osv-scanner scan --lockfile gradle/verification-metadata.xml; \
	elif [ -f gradle.lockfile ]; then \
		osv-scanner scan --lockfile gradle.lockfile; \
	else \
		echo "osv: missing gradle/verification-metadata.xml and gradle.lockfile (OSV-Scanner cannot read libs.versions.toml)" >&2; exit 1; \
	fi

docker:
	@if [ -f Dockerfile ]; then hadolint Dockerfile; fi
