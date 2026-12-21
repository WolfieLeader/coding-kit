#!/bin/sh
# Standalone PostgreSQL migration checker from the SQL kit.
#
# Copy into your repository (for example scripts/check-migrations.sh) and run:
#   sh scripts/check-migrations.sh [migration-dir ...]
#
# What it checks:
#   1. Runs squawk with the SQL kit's decided ruleset (kits/sql/squawk.yaml),
#      passing --assume-in-transaction unless a goose file declares
#      "-- +goose NO TRANSACTION". A Drizzle migration
#      (<dir>/<timestamp>_<name>/migration.sql) always runs in one transaction,
#      where CONCURRENTLY fails, so squawk's require-concurrent-* rules are
#      off for it.
#   2. Runs the kit's own checks (kits/sql/checks.yaml) on squawk's parse of
#      each file: no squawk-ignore and no Down section, nothing a transaction
#      refuses in a file that runs in one, one such statement alone in a NO
#      TRANSACTION file, no two files with one goose version, security_invoker
#      views, no SET EXPRESSION, and no table rewrite before PostgreSQL 19.
#   3. Checks migration immutability against BASE_REF (default: origin/main,
#      or origin/$GITHUB_BASE_REF in GitHub Actions): fails if an already-merged
#      migration was edited or deleted, or if a new migration sorts before the
#      latest merged migration in the same directory.
#
# Environment variables:
#   PG_VERSION          oldest PostgreSQL the migrations run on (default: 18.0)
#   SQUAWK_REPORTER     squawk's report: tty (default), gcc, json or gitlab
#   BASE_REF            Git ref for immutability check (default: origin/main)
#   SKIP_HISTORY_CHECK  Set to 1 to skip the git immutability check
set -eu

PG_VERSION="${PG_VERSION:-18.0}"
SQUAWK_REPORTER="${SQUAWK_REPORTER:-tty}"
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
SQUAWK_EXCLUDE="ban-concurrent-index-creation-in-transaction,prefer-robust-stmts,prefer-text-field,require-enum-value-ordering"

# The messages of the kit's own checks (kits/sql/checks.yaml).
squawk_ignore="squawk-ignore is not allowed: fix the migration, or turn the rule off in your copy of this script and say why"
no_down="a migration has no Down section: remove it, and undo a change with a new migration that goes forward"
transaction="this statement cannot run in a transaction: move it to a file of its own that starts with -- +goose Up and -- +goose NO TRANSACTION"
drizzle_transaction="Drizzle's migrator runs every migration in one transaction, and PostgreSQL refuses this statement in one: write it without CONCURRENTLY, or run it outside the migrations"
no_transaction="a NO TRANSACTION file holds SET statements and one statement that cannot run in a transaction, and nothing else: move the rest to a file goose runs in a transaction"
migration_version="two migrations in this folder have the same version: give this one a version after the folder's newest"
table_rewrite="VACUUM FULL and CLUSTER block reads and writes for the whole rewrite: take it out of the migrations, or set PG_VERSION=19.0 and write REPACK (CONCURRENTLY) in a NO TRANSACTION file"
postgres_19="REPACK needs PostgreSQL 19: set PG_VERSION=19.0 once every database the migrations run on is 19"
set_expression="SET EXPRESSION changes what existing clients read: add a new generated column with the new expression and move the readers to it"
view_security_invoker="add WITH (security_invoker = true) before AS so the view enforces the caller's permissions and row-level security"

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
major=${PG_VERSION%%.*}

# annotations prints the lines of a file's NO TRANSACTION and Down
# annotations, 0 for none, read as goose v3.30.2 reads them: any line that
# starts with -- and holds +goose, in any case (parser.go, EqualFold).
annotations() {
	awk '{ text = $0; sub(/^[ \t\r]+/, "", text) }
		text ~ /^--/ && index($0, "+goose") {
			a = $0
			gsub(/--/, "", a)
			sub(/\+goose/, "", a)
			gsub(/^[ \t\r]+|[ \t\r]+$/, "", a)
			a = toupper(a)
			if (a == "NO TRANSACTION") notx = NR
			if (a == "DOWN" && !down) down = NR
		}
		END { print notx + 0, down + 0 }' "$1"
}

# statements runs the checks on squawk's parse of a file's Up section, one
# node or token a line, where a statement is a node of the first depth.
statements() {
	LC_ALL=C awk -v file="$1" -v notx="$2" -v down="$3" -v major="$major" \
		-v m_transaction="$transaction" -v m_no_transaction="$no_transaction" \
		-v drizzle="$4" -v m_drizzle_transaction="$drizzle_transaction" \
		-v m_table_rewrite="$table_rewrite" -v m_postgres_19="$postgres_19" \
		-v m_set_expression="$set_expression" -v m_view="$view_security_invoker" '
		BEGIN {
			while ((getline text <file) > 0) {
				lines++
				start[lines] = offset
				offset += length(text) + 1
			}
		}
		function report(at, rule, message) {
			printf "%s:%d: %s: %s\n", file, at, rule, message
		}
		function flush(outside) {
			if (kind == "" || (down && line > down)) {
				kind = ""
				return
			}
			outside = (concurrent && kind != "REFRESH") || (kind == "REINDEX" && whole) ||
				kind ~ /^(VACUUM|CREATE_DATABASE|DROP_DATABASE|CREATE_TABLESPACE|DROP_TABLESPACE|ALTER_SYSTEM)$/
			if (!notx && outside && drizzle) report(line, "drizzle-transaction", m_drizzle_transaction)
			if (!notx && outside && !drizzle) report(line, "transaction", m_transaction)
			if (notx && kind !~ /^(SET|RESET)(_|$)/) {
				work++
				workline = line
				workoutside = outside
			}
			if (setexpression) report(line, "set-expression", m_set_expression)
			if (kind == "CREATE_VIEW" && invoker != "on") report(line, "view-security-invoker", m_view)
			if (major < 19 && kind == "REPACK") report(line, "postgres-19", m_postgres_19)
			if (major < 19 && (kind == "CLUSTER" || (kind == "VACUUM" && full))) report(line, "table-rewrite", m_table_rewrite)
			kind = ""
		}
		/^  [A-Z_]+@/ {
			flush()
			split($1, node, "@")
			if (node[1] == "WHITESPACE" || node[1] == "COMMENT") next
			kind = node[1]
			split(node[2], span, ".")
			for (line = lines; line > 1 && start[line] > span[1] + 0; line--)
				continue
			concurrent = whole = full = setexpression = after = watch = 0
			invoker = previous = ""
			next
		}
		kind == "" || NF < 2 { next }
		{ split($1, token, "@") }
		token[1] == "WHITESPACE" || token[1] == "COMMENT" { next }
		token[1] == "CONCURRENTLY_KW" { concurrent = 1 }
		token[1] == "SYSTEM_KW" || token[1] == "DATABASE_KW" { whole = 1 }
		token[1] == "FULL_KW" { full = 1 }
		token[1] == "EXPRESSION_KW" && previous == "SET_KW" { setexpression = 1 }
		kind == "CREATE_VIEW" && !after {
			# The options before the view query decide: security_invoker
			# alone, or with any value but false, off or 0.
			value = tolower($2)
			gsub(/[^a-z0-9_]/, "", value)
			if (token[1] == "AS_KW") {
				after = 1
			} else if (token[1] == "IDENT" && value == "security_invoker") {
				invoker = "on"
				watch = 1
			} else if (watch && token[1] != "EQ") {
				watch = 0
				if (value == "false" || value == "off" || value == "0") invoker = "off"
			}
		}
		{ previous = token[1] }
		END {
			flush()
			if (notx && work != 1) {
				report(notx, "no-transaction", "the file holds " work + 0 " statements other than SET: " m_no_transaction)
			} else if (notx && !workoutside) {
				report(workline, "no-transaction", "this statement can run in a transaction: " m_no_transaction)
			}
		}' "$work/parse"
}

finding() {
	printf '%s:%s: %s: %s\n' "$1" "$2" "$3" "$4"
	failed=1
}

if [ -s "$all_files" ]; then
	while IFS= read -r file; do
		ignore=$(awk '/squawk-ignore/ { print NR; exit }' "$file")
		if [ -n "$ignore" ]; then
			finding "$file" "$ignore" squawk-ignore "$squawk_ignore"
		fi
		marks=$(annotations "$file")
		notx=${marks% *}
		down=${marks#* }
		drizzle=0
		case $file in */migration.sql)
			# Drizzle's migrator reads no goose annotation.
			drizzle=1
			notx=0
			;;
		esac
		if [ "$down" -gt 0 ]; then
			finding "$file" "$down" no-down "$no_down"
		fi

		squawk --pg-version "$PG_VERSION" --debug parse "./$file" >"$work/parse"
		own=$(statements "$file" "$notx" "$down" "$drizzle")
		if [ -n "$own" ]; then
			printf '%s\n' "$own"
			failed=1
		fi

		tx=--assume-in-transaction
		exclude=$SQUAWK_EXCLUDE
		if [ "$drizzle" -eq 1 ]; then
			exclude="$exclude,require-concurrent-index-creation,require-concurrent-index-deletion,require-concurrent-partition-detach,require-concurrent-reindex"
		fi
		if [ "$notx" -gt 0 ]; then
			tx=--no-assume-in-transaction
			# A concurrent build runs with no timeout, which the file sets to 0:
			# one that stops it part way leaves an INVALID index behind.
			if grep '^ *CONCURRENTLY_KW@' "$work/parse" >/dev/null; then
				exclude="$exclude,require-lock-timeout,require-statement-timeout"
			fi
		fi
		if ! squawk \
			--config /dev/null \
			--pg-version "$PG_VERSION" \
			--reporter "$SQUAWK_REPORTER" \
			"$tx" \
			--include "$SQUAWK_INCLUDE" \
			--exclude "$exclude" \
			"./$file"; then
			failed=1
		fi
	done <"$all_files"
fi

# goose reads a version from the number before the first underscore of a file
# name, so 001_a.sql and 1_b.sql share version 1, and it refuses such a folder.
LC_ALL=C awk '{
		base = $0
		sub(/.*\//, "", base)
		if (base !~ /^[0-9]+_/) next
		version = base
		sub(/_.*/, "", version)
		key = substr($0, 1, length($0) - length(base)) SUBSEP (version + 0)
		name[key, ++count[key]] = $0
	}
	END {
		for (key in count)
			for (i = 1; count[key] > 1 && i <= count[key]; i++)
				print name[key, i]
	}' "$all_files" | sort >"$work/versions"
while IFS= read -r file; do
	finding "$file" 1 migration-version "$migration_version"
done <"$work/versions"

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
