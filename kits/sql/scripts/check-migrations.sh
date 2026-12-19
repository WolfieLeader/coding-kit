#!/bin/sh
# Standalone PostgreSQL migration checker from the SQL kit.
#
# Copy into your repository (for example scripts/check-migrations.sh) and run:
#   sh scripts/check-migrations.sh [migration-dir ...]
#
# What it checks:
#   1. Refuses inline squawk-ignore comments and -- +goose Down sections.
#   2. Runs squawk with the SQL kit's decided ruleset (kits/sql/squawk.yaml),
#      passing --assume-in-transaction unless a file declares
#      "-- +goose NO TRANSACTION".
#   3. Checks migration immutability against BASE_REF (default: origin/main,
#      or origin/$GITHUB_BASE_REF in GitHub Actions): fails if an already-merged
#      migration was edited or deleted, or if a new migration sorts before the
#      latest merged migration in the same directory.
#
# Environment variables:
#   PG_VERSION          PostgreSQL version for squawk (default: 18.0)
#   BASE_REF            Git ref for immutability check (default: origin/main)
#   SKIP_HISTORY_CHECK  Set to 1 to skip the git immutability check
set -eu

PG_VERSION="${PG_VERSION:-18.0}"
if [ -z "${BASE_REF+x}" ]; then
	if [ -n "${GITHUB_BASE_REF:-}" ]; then
		BASE_REF="origin/$GITHUB_BASE_REF"
	else
		BASE_REF="origin/main"
	fi
fi

# Opt-in rules turned on in kits/sql/squawk.yaml.
SQUAWK_INCLUDE="ban-add-composite-attribute,ban-alter-database-options,ban-alter-extension,ban-alter-function-options,ban-alter-policy-condition,ban-alter-policy-roles,ban-alter-role-options,ban-alter-row-level-security,ban-alter-sequence-values,ban-alter-system-options,ban-alter-view-options,ban-detach-inheritance,ban-disable-trigger,ban-drop-index,ban-drop-policy,ban-drop-trigger,ban-replica-identity,ban-revoke"

# Default rules turned off in kits/sql/squawk.yaml.
# ban-concurrent-index-creation-in-transaction stays enabled here because
# squawk runs directly without a separate transaction checker.
SQUAWK_EXCLUDE="prefer-robust-stmts,prefer-text-field,require-enum-value-ordering"

if ! command -v squawk >/dev/null 2>&1; then
	echo "error: squawk is not installed (see tools/tools.tsv for the pinned release)" >&2
	exit 1
fi

if [ "$#" -eq 0 ]; then
	set -- migrations
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

all_files="$work/all_files.txt"
in_tx_files="$work/in_tx.txt"
no_tx_files="$work/no_tx.txt"
: >"$all_files"
: >"$in_tx_files"
: >"$no_tx_files"

for dir in "$@"; do
	clean_dir=$(printf '%s\n' "$dir" | sed 's|^\./||; s|/*$||')
	if [ ! -d "$clean_dir" ]; then
		echo "error: migration directory not found: $clean_dir" >&2
		exit 1
	fi
	find "$clean_dir" -type f -name '*.sql' | sed 's|^\./||' >>"$all_files"
done

sort -u "$all_files" -o "$all_files"

failed=0

if [ -s "$all_files" ]; then
	while IFS= read -r file; do
		if grep -n 'squawk-ignore' "$file" >/dev/null 2>&1; then
			echo "$file: squawk-ignore is not allowed; fix the migration or document an explicit review exception" >&2
			failed=1
		fi
		if grep -E '^--[[:space:]]*\+goose[[:space:]]+Down([[:space:]]|$)' "$file" >/dev/null 2>&1; then
			echo "$file: down migrations are disallowed (-- +goose Down); undo changes with a new forward migration" >&2
			failed=1
		fi
		if grep -E '^--[[:space:]]*\+goose[[:space:]]+NO[[:space:]]+TRANSACTION([[:space:]]|$)' "$file" >/dev/null 2>&1; then
			printf '%s\n' "$file" >>"$no_tx_files"
		else
			printf '%s\n' "$file" >>"$in_tx_files"
		fi
	done <"$all_files"
fi

run_squawk() {
	tx_flag="$1"
	list_file="$2"
	[ -s "$list_file" ] || return 0

	# Read paths one per line without word splitting.
	while IFS= read -r sql_file; do
		if ! squawk \
			--config /dev/null \
			--pg-version "$PG_VERSION" \
			"$tx_flag" \
			--include "$SQUAWK_INCLUDE" \
			--exclude "$SQUAWK_EXCLUDE" \
			"./$sql_file"; then
			failed=1
		fi
	done <"$list_file"
}

run_squawk --assume-in-transaction "$in_tx_files"
run_squawk --no-assume-in-transaction "$no_tx_files"

# Return "<group>\t<order_key>" for a migration path.
# Drizzle stores migrations as <dir>/<timestamp>_<name>/migration.sql, so the
# ordering key is the parent folder name; goose stores <dir>/<version>_<name>.sql.
migration_key() {
	p="$1"
	base=$(basename "$p")
	parent=$(dirname "$p")
	if [ "$base" = "migration.sql" ]; then
		printf '%s\t%s\n' "$(dirname "$parent")" "$(basename "$parent")"
	else
		printf '%s\t%s\n' "$parent" "$base"
	fi
}

check_history() {
	if [ "${SKIP_HISTORY_CHECK:-0}" = "1" ]; then
		return 0
	fi
	if ! command -v git >/dev/null 2>&1; then
		echo "error: git is required for migration history checks (set SKIP_HISTORY_CHECK=1 to skip)" >&2
		return 1
	fi
	if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
		echo "error: not inside a git repository (set SKIP_HISTORY_CHECK=1 to skip history checks)" >&2
		return 1
	fi
	if ! git rev-parse --verify --quiet "$BASE_REF" >/dev/null 2>&1; then
		echo "error: base ref '$BASE_REF' not found; fetch it (git fetch origin main) or set BASE_REF" >&2
		return 1
	fi

	merge_base=$(git merge-base HEAD "$BASE_REF")
	base_list="$work/base_migrations.tsv"
	: >"$base_list"

	for dir in "$@"; do
		clean_dir=$(printf '%s\n' "$dir" | sed 's|^\./||; s|/*$||')
		git -c core.quotePath=false ls-tree -r --full-tree "$merge_base" -- "$clean_dir" |
			awk -F '\t' '$1 ~ / blob / && $2 ~ /\.sql$/ {
				split($1, meta, " ")
				print meta[3] "\t" $2
			}' >>"$base_list"
	done

	sort -u -k2,2 "$base_list" -o "$base_list"
	[ -s "$base_list" ] || return 0

	# Track the latest merged migration key per directory group.
	latest_keys="$work/latest_keys.tsv"
	: >"$latest_keys"

	while IFS='	' read -r base_hash base_path; do
		if [ ! -f "$base_path" ]; then
			echo "$base_path: removed, but $BASE_REF already has it; add a new forward migration instead" >&2
			failed=1
		else
			cur_hash=$(git hash-object "$base_path")
			if [ "$cur_hash" != "$base_hash" ]; then
				echo "$base_path: modified, but $BASE_REF already has it; put the change in a new migration" >&2
				failed=1
			fi
		fi

		key_line=$(migration_key "$base_path")
		printf '%s\n' "$key_line" >>"$latest_keys"
	done <"$base_list"

	max_keys="$work/max_keys.tsv"
	awk -F '\t' '{
		if (!($1 in max) || $2 > max[$1]) {
			max[$1] = $2
		}
	} END {
		for (g in max) {
			print g "\t" max[g]
		}
	}' "$latest_keys" >"$max_keys"

	while IFS= read -r cur_path; do
		# Skip files that already existed in the base ref.
		if awk -F '\t' -v p="$cur_path" '$2 == p { found = 1; exit } END { exit !found }' "$base_list"; then
			continue
		fi

		key_line=$(migration_key "$cur_path")
		group=$(printf '%s\n' "$key_line" | cut -f1)
		key=$(printf '%s\n' "$key_line" | cut -f2)
		last=$(awk -F '\t' -v g="$group" '$1 == g { print $2; exit }' "$max_keys")
		if [ -n "$last" ] && [ "$(printf '%s\n%s\n' "$key" "$last" | LC_ALL=C sort | head -n 1)" = "$key" ]; then
			echo "$cur_path: sorts before or equal to '$last', the latest migration on $BASE_REF; rename with a newer timestamp" >&2
			failed=1
		fi
	done <"$all_files"
}

if ! check_history "$@"; then
	failed=1
fi

exit "$failed"
