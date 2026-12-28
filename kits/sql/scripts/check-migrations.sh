#!/bin/sh
# Standalone PostgreSQL migration checker from the SQL kit.
#
# Copy into your repository (for example scripts/check-migrations.sh) and run:
#   sh scripts/check-migrations.sh [option ...] [migration-dir ...]
#
# What it checks:
#   1. Runs squawk with the SQL kit's decided ruleset (kits/sql/squawk.yaml),
#      passing --assume-in-transaction unless a goose file declares
#      "-- +goose NO TRANSACTION". A Drizzle migration
#      (<dir>/<timestamp>_<name>/migration.sql) runs in one transaction, where
#      CONCURRENTLY fails, so squawk's require-concurrent-* rules are off for
#      it, unless its first line is "-- coding-kit: no-transaction" or
#      "-- squawk: no-transaction": your migrate job runs that file itself,
#      outside a transaction, which Drizzle's migrator does not.
#   2. Runs the kit's own checks (kits/sql/checks.yaml) on squawk's parse of
#      each file: no squawk-ignore and no Down section, nothing a transaction
#      refuses in a file that runs in one, one such statement alone in a NO
#      TRANSACTION file, no two files with one goose version, security_invoker
#      views, no SET EXPRESSION, no DELETE or UPDATE without a WHERE, no table
#      rewrite before PostgreSQL 19, a search_path on every SECURITY DEFINER
#      function, no grant to PUBLIC, no TRUNCATE, no new role with SUPERUSER
#      or BYPASSRLS, no policy that opens every row to every role, no lock
#      that stops every write to a table, and no SQL these checks cannot read.
#      TRUNCATE ... CASCADE and ALTER ROLE are squawk's to report.
#      Both read the statements in a DO block like any other. ENABLE ROW LEVEL
#      SECURITY, REVOKE and ENABLE ALWAYS TRIGGER pass on an object the same
#      file creates: no client uses it yet.
#   3. Checks migration immutability against BASE_REF (default: origin/main,
#      or origin/$GITHUB_BASE_REF in GitHub Actions): fails if an already-merged
#      migration was edited or deleted, or if a new migration sorts before the
#      latest merged migration in the same directory.
#
# Options, each with a variable that does the same:
#   --exceptions <file>  MIGRATION_EXCEPTIONS_FILE=<file>
#       Reviewed findings that pass, one a line, # for a comment:
#         migrations/00003_x.sql | truncate | TRUNCATE drafts
#       An entry excuses one rule on one exact statement, and fails when it
#       excuses nothing. A file with entries is reported as SQUAWK_REPORTER=gcc.
#   --baseline-fold      ALLOW_BASELINE_FOLD=1
#       Passes a folder where new migrations, which sort after the merged ones,
#       replace every one of them. For the one pull request that folds them.
#   --history-only       HISTORY_ONLY=1
#       Runs check 3 alone, without squawk: for migrations of another database.
#   --sqlite             SQLITE_MIGRATIONS=1
#       For SQLite and D1 migrations: runs check 3 and, on each migration that
#       BASE_REF does not have yet, looks for a DROP TABLE, a DROP COLUMN, and a
#       DELETE or UPDATE without a WHERE, all without squawk. A table rebuild
#       passes, and so do a trigger's body and a goose Down section.
#
# Environment variables:
#   PG_VERSION          oldest PostgreSQL the migrations run on (default: 18.0)
#   SQUAWK_REPORTER     squawk's report: tty (default) or gcc, one line a finding
#   BASE_REF            Git ref for immutability check (default: origin/main)
#   SKIP_HISTORY_CHECK  Set to 1 to skip the git immutability check
set -eu
# A cd through CDPATH prints the folder it enters, into whatever reads cd's output.
unset CDPATH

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
SQUAWK_EXCLUDE="ban-concurrent-index-creation-in-transaction,dropping-foreign-key-constraint,prefer-robust-stmts,prefer-text-field,require-enum-value-ordering"

# The messages of the kit's own checks (kits/sql/checks.yaml).
squawk_ignore="squawk-ignore is not allowed: fix the migration, or turn the rule off in your copy of this script and say why"
no_down="a migration has no Down section: remove it, and undo a change with a new migration that goes forward"
transaction="this statement cannot run in a transaction: move it to a file of its own that starts with -- +goose Up and -- +goose NO TRANSACTION"
drizzle_transaction="Drizzle's migrator runs every migration in one transaction, and PostgreSQL refuses this statement in one: write it without CONCURRENTLY, or give it a migration whose first line is -- coding-kit: no-transaction, which your migrate job runs outside a transaction"
no_transaction="a NO TRANSACTION file holds SET statements and one statement that cannot run in a transaction, and nothing else: move the rest to a file that runs in a transaction"
migration_version="two migrations in this folder have the same version: give this one a version after the folder's newest"
table_rewrite="VACUUM FULL and CLUSTER block reads and writes for the whole rewrite: take it out of the migrations, or set PG_VERSION=19.0 and write REPACK (CONCURRENTLY) in a NO TRANSACTION file"
postgres_19="REPACK needs PostgreSQL 19: set PG_VERSION=19.0 once every database the migrations run on is 19"
set_expression="SET EXPRESSION changes what existing clients read: add a new generated column with the new expression and move the readers to it"
view_security_invoker="set security_invoker = true on the view, WITH (security_invoker = true) before AS in CREATE VIEW, so it enforces the caller's permissions and row-level security"
all_rows="this changes every row of the table: add a WHERE, or write WHERE true when every row is meant"
definer_search_path="a SECURITY DEFINER function runs with its owner's rights and its caller's search_path: write SET search_path = '' on the function, and name the schema of all it uses"
grant_to_public="PUBLIC is every role, also the ones made later: grant to the roles that need it"
truncate_message="TRUNCATE empties the table past row-level security and its DELETE triggers: write DELETE with a WHERE, or WHERE true when every row is meant"
role_bypasses_rls="a role with SUPERUSER or BYPASSRLS reads and writes every row whatever the policies say: write a policy for the role instead"
open_rls_policy="this policy opens every row to every role, for more than reading: write the condition a row must meet, or name the one role that needs every row in TO, and write FOR SELECT when anyone may read the table"
locks_whole_table="every write to the table waits until the migration commits, and in ACCESS EXCLUSIVE mode, the default, every read too: let each statement take the lock it needs, and make an UNLOGGED table as a new one"
unread_sql="these checks cannot see what this runs or shows: write a DO block's statements out in PL/pgSQL, with no EXECUTE and no U&'' string, a trigger instead of a rule, and a view with security_invoker = true or a table instead of a materialized view"
sqlite_drop_table="DROP TABLE deletes the table's rows for good: take it out, or list it as a reviewed exception once nothing reads the table. A rebuild passes, in one migration and this order: CREATE TABLE new, INSERT INTO new SELECT from old, DROP TABLE old, ALTER TABLE new RENAME TO old"
sqlite_drop_column="DROP COLUMN deletes the column's values for good, and fails the code that still reads it: take it out, or list it as a reviewed exception once nothing does"

while [ "$#" -gt 0 ]; do
	case $1 in
	--exceptions)
		if [ "$#" -lt 2 ]; then
			echo "error: --exceptions needs a file" >&2
			exit 1
		fi
		MIGRATION_EXCEPTIONS_FILE=$2
		shift
		;;
	--baseline-fold) ALLOW_BASELINE_FOLD=1 ;;
	--history-only) HISTORY_ONLY=1 ;;
	--sqlite) SQLITE_MIGRATIONS=1 ;;
	-*)
		echo "error: unknown option: $1" >&2
		exit 1
		;;
	*) break ;;
	esac
	shift
done
exceptions=${MIGRATION_EXCEPTIONS_FILE:-}
fold=${ALLOW_BASELINE_FOLD:-0}
history_only=${HISTORY_ONLY:-0}
sqlite=${SQLITE_MIGRATIONS:-0}
postgres=1
if [ "$history_only" = 1 ] || [ "$sqlite" = 1 ]; then
	postgres=0
fi

if [ "$history_only" = 1 ] && [ "$sqlite" != 1 ] && [ "${SKIP_HISTORY_CHECK:-0}" = 1 ]; then
	echo "error: HISTORY_ONLY and SKIP_HISTORY_CHECK leave nothing to check" >&2
	exit 1
fi
if [ "$postgres" = 1 ] && ! command -v squawk >/dev/null 2>&1; then
	echo "error: squawk is not installed (see kits/repo/tools/tools.tsv for the pinned release)" >&2
	exit 1
fi

if [ "$#" -eq 0 ]; then
	set -- migrations
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

all_files="$work/all_files.txt"
: >"$all_files"
: >"$work/entries"
: >"$work/used"
: >"$work/known"

for dir in "$@"; do
	clean_dir=$(printf '%s\n' "$dir" | sed 's|^\./||; s|/*$||')
	if [ ! -d "$clean_dir" ]; then
		echo "error: migration directory not found: $clean_dir" >&2
		exit 1
	fi
	# -H follows a folder that is a symbolic link.
	found=$(find -H "$clean_dir" -type f -name '*.sql' | sed 's|^\./||')
	if [ -z "$found" ]; then
		echo "error: no .sql files under $clean_dir" >&2
		exit 1
	fi
	printf '%s\n' "$found" >>"$all_files"
done

sort -u "$all_files" -o "$all_files"

failed=0
major=${PG_VERSION%%.*}

# The reviewed exceptions, each as its line, migration, rule and statement.
if [ -n "$exceptions" ] && { [ "$postgres" = 1 ] || [ "$sqlite" = 1 ]; }; then
	if [ ! -f "$exceptions" ]; then
		echo "error: exceptions file not found: $exceptions" >&2
		exit 1
	fi
	awk -v entries="$work/entries" -v name="$exceptions" '
		/^[ \t\r]*(#|$)/ { next }
		{
			at = index($0, "|")
			rest = substr($0, at + 1)
			end = index(rest, "|")
			part[1] = at ? substr($0, 1, at - 1) : ""
			part[2] = end ? substr(rest, 1, end - 1) : ""
			part[3] = substr(rest, end + 1)
			for (i = 1; i <= 3; i++) {
				gsub(/[ \t\r]+/, " ", part[i])
				gsub(/^ | $/, "", part[i])
			}
			sub(/^\.\//, "", part[1])
			sub(/ ?;$/, "", part[3])
			if (part[1] == "" || part[2] == "" || part[3] == "") {
				printf "%s:%d: want <migration> | <rule> | <statement>\n", name, NR
				bad = 1
			} else print NR "\t" part[1] "\t" part[2] "\t" part[3] >entries
		}
		END { exit bad }' "$exceptions" || failed=1
fi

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

# text is awk that reads a file whole into src, where an offset of squawk's
# parse is a byte, and blanks a stretch of it, so the rest keeps its place.
text='
	function slurp(name, line, all) {
		while ((getline line <name) > 0) all = all line "\n"
		return all
	}
	function blank(text) {
		gsub(/[^\n]/, " ", text)
		return text
	}
	function put(from, new) {
		src = substr(src, 1, from) new substr(src, from + length(new) + 1)
	}
	function erase(from, to) {
		put(from, blank(substr(src, from + 1, to - from)))
	}
	function span(node) {
		sub(/.*@/, "", node)
		split(node, at, /\.\./)
		return at[1] + 0
	}
'

# unwrap prints a file with each DO block replaced by the statements in it
# that change the schema or its rows, each at its own place:
#   DO $$ BEGIN DROP TABLE a; END $$;   ->   DO'';       DROP TABLE a;
# It writes where each DO block it cannot read, one in another language or in
# Unicode escapes, and each EXECUTE of a string starts and ends to dynamics.
unwrap() {
	LC_ALL=C awk -v file="$1" "$text"'
		function flush() {
			if (unread) print began "\t" ended
			unread = 0
		}
		BEGIN { src = slurp(file) }
		/^  [A-Z_]+@/ {
			flush()
			block = $1 ~ /^DO@/
			began = span($1)
			ended = at[2]
		}
		!block { next }
		/^    [A-Z_]+@/ { language = $1 ~ /^DO_LANGUAGE@/ }
		/^    SEMICOLON@/ { ended = span($1) }
		/^      UNICODE_ESC_STRING@/ { unread = 1 }
		language && /^      (LANGUAGE_REF|LITERAL)@/ {
			from = span($1)
			if (tolower(substr(src, from + 1, at[2] - from)) !~ /^["\047]?(plpgsql|sql)["\047]?$/) unread = 1
		}
		END { flush() }' "$work/parse" >"$work/dynamics"
	# The bodies of the other blocks alone, for squawk to split into words.
	LC_ALL=C awk -v file="$1" -v dynamics="$work/dynamics" "$text"'
		BEGIN {
			src = slurp(file)
			while ((getline line <dynamics) > 0) {
				sub(/\t.*/, "", line)
				unread[line] = 1
			}
		}
		/^  [A-Z_]+@/ { block = $1 ~ /^DO@/ && !(span($1) in unread) }
		block && $1 ~ /^(DOLLAR_QUOTED_|ESC_)?STRING@/ {
			from = span($1)
			body = substr(src, from + 1, at[2] - from)
			erase(end, from)
			end = at[2]
			if (match(body, /^\$[^$]*\$/)) {
				erase(from, from + RLENGTH)
				erase(end - RLENGTH, end)
			} else {
				# Two quotes are one inside a quoted body, and after an E so is a backslash and a quote.
				lead = body ~ /^[Ee]/ ? "  " : " "
				body = substr(body, length(lead) + 1, length(body) - length(lead) - 1)
				if (lead == "  ") gsub(/\\\\/, "  ", body)
				if (lead == "  ") gsub(/\\\047/, " \001", body)
				if (lead == "  ") gsub(/\\./, "  ", body)
				gsub(/\047\047/, " \001", body)
				# Two of these side by side stay so: a quote in a text of the block.
				while (gsub(/\001 \001/, " \001\001", body)) continue
				gsub(/\001/, "\047", body)
				put(from, lead body " ")
			}
		}
		END {
			erase(end, length(src))
			printf "%s", src
		}' "$work/parse" >"$work/bodies.sql"
	squawk --pg-version "$PG_VERSION" --debug parse "$work/bodies.sql" >"$work/words"
	LC_ALL=C awk -v file="$1" -v bodies="$work/bodies.sql" -v dynamics="$work/dynamics" "$text"'
		BEGIN {
			src = slurp(file)
			body = slurp(bodies)
		}
		NR == FNR {
			if (/^  DO@/) {
				from = span($1)
				erase(from, at[2])
				put(from, "DO\047\047;")
			}
			next
		}
		$2 !~ /^"/ || $1 ~ /^(WHITESPACE|COMMENT)@/ { next }
		{
			from = span($1)
			word = toupper(substr($2, 2, length($2) - 2))
		}
		dynamic {
			if (word != ";" && word != "LOOP") next
			print executed "\t" from >>dynamics
			dynamic = 0
		}
		inside {
			# PL/pgSQL keeps what a statement returns, or loops over it.
			if (word == "(") deep++
			if (word == ")") deep--
			if (word == "SELECT" && !deep) selects = 1
			kept = word == "RETURNING" || (selects && word == "INTO") || (loops && word == "LOOP")
			if (word != ";" && (deep || !kept)) next
			put(start, substr(body, start + 1, from - start) ";")
			inside = 0
			first = 1
			next
		}
		$1 ~ /^EXECUTE_KW@/ && (first || last ~ /^(FOR|QUERY)$/) {
			executed = from
			dynamic = 1
			next
		}
		first && $1 ~ /^(ALTER|CLUSTER|CREATE|DELETE|DROP|GRANT|LOCK|MERGE|REINDEX|REVOKE|TRUNCATE|UPDATE|WITH)_KW@/ {
			start = from
			inside = 1
			deep = selects = 0
			loops = last == "IN"
			next
		}
		{
			first = word ~ /^(;|BEGIN|THEN|ELSE|LOOP|IN|>)$/
			last = word
		}
		END { printf "%s", src }' "$work/parse" "$work/words"
}

# settled prints a file without its ENABLE and FORCE ROW LEVEL SECURITY, its
# REVOKE and its ENABLE ALWAYS TRIGGER on an object it creates itself, for
# squawk, which reports them as a change for clients that object does not have
# yet.
settled() {
	LC_ALL=C awk -v file="$1" "$text"'
		BEGIN { src = slurp(file) }
		# key names an object by its kind and its name, where a view or a
		# sequence is a kind of table, as in GRANT.
		function key(node, name) {
			name = substr(src, span(node) + 1, at[2] - at[1])
			if (name !~ /"/) name = tolower(name)
			gsub(/"/, "", name)
			kind = node ~ /FUNCTION|PROCEDURE|ROUTINE/ ? "f" : node ~ /SCHEMA/ ? "s" : node ~ /TYPE/ ? "t" : "r"
			return kind " " name
		}
		function flush() {
			if (names && !other) erase(begin, end)
			names = other = 0
		}
		/^  [A-Z_]+@/ {
			flush()
			statement = $1
			begin = span($1)
			end = at[2]
			named = objects = 0
			trigger = ""
			next
		}
		statement ~ /^CREATE_(TABLE|TABLE_AS|VIEW|MATERIALIZED_VIEW|SEQUENCE|FUNCTION|PROCEDURE|SCHEMA|TYPE)@/ && !named {
			if ($1 ~ /^(OR_REPLACE|IF_NOT_EXISTS)@/) named = 1
			if ($1 ~ /^([A-Z]+_NAME|NAMED_SCHEMA|VIEW|SEQUENCE)@/) {
				named = 1
				created[key($1)] = 1
			}
		}
		statement ~ /^CREATE_TRIGGER@/ {
			if ($1 ~ /^OR_REPLACE@/) named = 1
			if ($1 ~ /^TRIGGER@/) trigger = key($1)
			if ($1 ~ /^RELATION_NAME_REF@/ && !named) {
				named = 1
				created[trigger " on " key($1)] = 1
			}
		}
		statement ~ /^ALTER_TABLE@/ {
			if ($1 ~ /^TABLE_NAME_REF@/) table = key($1)
			if ($1 ~ /^(ENABLE|FORCE)_RLS@/) refer(table)
			if ($1 ~ /^TRIGGER_REF@/) refer(key($1) " on " table)
			if (/^    [A-Z_]+@/ && $2 == "" && $1 !~ /^(TABLE_RELATION_NAME|IF_EXISTS|ENABLE_RLS|FORCE_RLS|ENABLE_ALWAYS_TRIGGER)@/) other = 1
		}
		statement ~ /^REVOKE@/ {
			if (/^    [A-Z_]+@/) objects = $1 ~ /^ON_PRIVILEGE_OBJECTS_CLAUSE@/
			if (objects && $1 ~ /^([A-Z]+_NAME|SCHEMA|SEQUENCE)_REF@/) refer(key($1))
		}
		function refer(object) {
			names = 1
			if (!(object in created)) other = 1
		}
		END {
			flush()
			printf "%s", src
		}' "$work/parse"
}

# statements runs the checks on squawk's parse of a file's Up section, one
# node or token a line, where a statement is a node of the first depth. It
# prints each finding for excuse.
statements() {
	LC_ALL=C awk -v file="$1" -v notx="$2" -v down="$3" -v major="$major" \
		-v m_transaction="$transaction" -v m_no_transaction="$no_transaction" \
		-v drizzle="$4" -v m_drizzle_transaction="$drizzle_transaction" \
		-v m_table_rewrite="$table_rewrite" -v m_postgres_19="$postgres_19" \
		-v m_set_expression="$set_expression" -v m_view="$view_security_invoker" -v m_all_rows="$all_rows" \
		-v m_definer="$definer_search_path" -v m_public="$grant_to_public" \
		-v m_truncate="$truncate_message" -v m_bypass="$role_bypasses_rls" -v m_open="$open_rls_policy" \
		-v m_locks="$locks_whole_table" -v m_unread="$unread_sql" -v dynamics="$work/dynamics" '
		BEGIN {
			while ((getline text <file) > 0) {
				lines++
				start[lines] = offset
				offset += length(text) + 1
			}
		}
		# report names the statement the check is reading, from began to ended.
		function report(at, rule, message) {
			printf "%s\t%s\t%s\t%s:%d: %s: %s\n", began, ended, rule, file, at, rule, message
		}
		# ident reads an identifier as PostgreSQL does: in lower case, unless it is quoted.
		function ident(name) {
			name = $0
			sub(/^[^"]*"/, "", name)
			sub(/"$/, "", name)
			if (!sub(/^\\"/, "", name)) return tolower(name)
			sub(/\\"$/, "", name)
			return name
		}
		function line_at(from, at) {
			for (at = lines; at > 1 && start[at] > from; at--)
				continue
			return at
		}
		# leave ends each DELETE and UPDATE that a node this deep is not in.
		function leave(deep) {
			for (; writes && deep <= depth[writes]; writes--)
				if (!some[writes] && !(down && place[writes] > down)) report(place[writes], "all-rows", m_all_rows)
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
				workbegan = began
				workended = ended
				workoutside = outside
			}
			if (setexpression) report(line, "set-expression", m_set_expression)
			if ((kind == "CREATE_VIEW" && invoker != "on") || (kind == "ALTER_TABLE" && invoker == "off")) report(line, "view-security-invoker", m_view)
			if (major < 19 && kind == "REPACK") report(line, "postgres-19", m_postgres_19)
			if (major < 19 && (kind == "CLUSTER" || (kind == "VACUUM" && full))) report(line, "table-rewrite", m_table_rewrite)
			if (kind ~ /^CREATE_(FUNCTION|PROCEDURE)$/ && definer && !pinned) report(line, "definer-search-path", m_definer)
			if (public) report(line, "grant-to-public", m_public)
			if (kind == "TRUNCATE" && !cascade) report(line, "truncate", m_truncate)
			if (bypass && kind ~ /^CREATE_/) report(line, "role-bypasses-rls", m_bypass)
			if (kind == "CREATE_POLICY" && always && everyone && !reads && !restrictive) report(line, "open-rls-policy", m_open)
			if ((kind == "LOCK" && !shares) || (kind == "ALTER_TABLE" && logged)) report(line, "locks-whole-table", m_locks)
			if (kind ~ /^CREATE_(RULE|MATERIALIZED_VIEW)$/) report(line, "unread-sql", m_unread)
			kind = ""
		}
		NF == 1 {
			match($0, /^ */)
			leave(RLENGTH)
			up[RLENGTH] = $1
			sub(/@.*/, "", up[RLENGTH])
			if ($1 ~ /^WHERE_/ && writes && RLENGTH == depth[writes] + 2) some[writes] = 1
			if ($1 ~ /^(DELETE|UPDATE)@/) {
				depth[++writes] = RLENGTH
				some[writes] = 0
				place[writes] = $1
				sub(/.*@/, "", place[writes])
				place[writes] = line_at(place[writes] + 0)
			}
		}
		/^  [A-Z_]+@/ {
			flush()
			split($1, node, "@")
			if (node[1] == "WHITESPACE" || node[1] == "COMMENT") next
			kind = node[1]
			split(node[2], span, /\.\./)
			began = span[1]
			ended = span[2]
			line = line_at(began + 0)
			definer = pinned = public = bypass = logged = shares = cascade = 0
			always = reads = restrictive = 0
			everyone = 1 # A policy with no TO is for PUBLIC.
			concurrent = whole = full = setexpression = watch = 0
			invoker = previous = options = ""
			next
		}
		kind == "" { next }
		$1 ~ /^SECURITY_DEFINER_FUNC_OPTION@/ { definer = 1 }
		$1 ~ /^SET_SCHEMA_VALUE@/ { pinned = 1 }
		$1 ~ /^SET_(UN)?LOGGED@/ { logged = 1 }
		# The modes that let others write: the rest conflict with the ROW EXCLUSIVE lock of every write.
		$1 ~ /^(ACCESS_SHARE|ROW_SHARE|ROW_EXCLUSIVE|SHARE_UPDATE_EXCLUSIVE)@/ { shares = 1 }
		$1 ~ /^CASCADE@/ { cascade = 1 }
		$1 ~ /^POLICY_ROLES@/ { everyone = 0 }
		$1 ~ /^POLICY_COMMAND_SELECT@/ { reads = 1 }
		NF < 2 { next }
		{ split($1, token, "@") }
		token[1] == "WHITESPACE" || token[1] == "COMMENT" { next }
		# The ; is no part of the statement an exception names.
		/^    SEMICOLON@/ { ended = token[2] + 0 }
		token[1] == "IDENT" {
			match($0, /^ */)
			if (up[RLENGTH - 6] == "CONFIG_PARAMETER_REF") {
				# The end of a dotted name, app.search_path, is a setting of an application.
				parameter = previous == "DOT" ? "" : tolower(ident())
				if (parameter == "search_path") pinned = 1
			}
			if (up[RLENGTH - 2] == "ROLE_OPTION_GENERIC" && ident() ~ /^(superuser|bypassrls)$/) bypass = 1
			if (up[RLENGTH - 2] == "AS_POLICY_TYPE" && ident() == "restrictive") restrictive = 1
			if (up[RLENGTH - 6] == "ROLE_REF_LIST" && up[RLENGTH - 8] ~ /^GRANT/ && ident() == "public") public = 1
			if (up[RLENGTH - 8] == "POLICY_ROLES" && ident() == "public") everyone = 1
		}
		token[1] == "TRUE_KW" {
			# USING (true) or WITH CHECK (true), in any number of brackets.
			match($0, /^ */)
			for (deep = RLENGTH - 4; up[deep] == "PAREN_EXPR"; deep -= 2) continue
			if (up[deep] ~ /^(USING|WITH_CHECK)_EXPR_CLAUSE$/) always = 1
		}
		token[1] == "DEFAULT_KW" && parameter == "search_path" {
			# SET search_path TO DEFAULT takes the setting off the function.
			match($0, /^ */)
			if (up[RLENGTH - 2] == "TO_CONFIG_VALUE") pinned = 0
		}
		token[1] == "CONCURRENTLY_KW" { concurrent = 1 }
		token[1] ~ /^(SYSTEM|DATABASE|SCHEMA)_KW$/ { whole = 1 }
		token[1] == "FULL_KW" { full = 1 }
		token[1] == "EXPRESSION_KW" && previous == "SET_KW" { setexpression = 1 }
		token[1] == "L_PAREN" && previous ~ /^(WITH|SET|RESET)_KW$/ { options = previous }
		token[1] == "R_PAREN" { options = "" }
		options != "" {
			# The options of a view, which ALTER TABLE sets too, decide:
			# security_invoker alone, or with any value PostgreSQL does not
			# read as false: a prefix of false or no, of or off, or 0 (bool.c).
			value = tolower($2)
			gsub(/[^a-z0-9_]/, "", value)
			if (token[1] == "IDENT" && value == "security_invoker") {
				invoker = options == "RESET_KW" ? "off" : "on"
				watch = 1
			} else if (watch && token[1] != "EQ") {
				watch = 0
				if (value ~ /^(f(a(l(se?)?)?)?|no?|off?|0)$/) invoker = "off"
			}
		}
		{ previous = token[1] }
		END {
			leave(0)
			flush()
			while ((getline text <dynamics) > 0) {
				split(text, span, "\t")
				began = span[1]
				ended = span[2]
				line = line_at(began + 0)
				if (!(down && line > down)) report(line, "unread-sql", m_unread)
			}
			began = workbegan
			ended = workended
			if (notx && work != 1) {
				began = ended = ""
				report(notx, "no-transaction", "the file holds " work + 0 " statements other than SET: " m_no_transaction)
			} else if (notx && !workoutside) {
				report(workline, "no-transaction", "this statement can run in a transaction: " m_no_transaction)
			}
		}' "$work/parse"
}

# located gives each line of squawk's gcc report the form of a finding of
# statements: the statement it is in, its rule and its text. squawk v2.77.0
# counts lines and columns from 0; editors and this script count from 1.
located() {
	LC_ALL=C awk -v parse="$work/parse" -v file="$1" "$text"'
		BEGIN {
			src = slurp(file)
			while ((getline text <parse) > 0) {
				if (text !~ /^  [A-Z_]+@/) {
					if (text ~ /^    SEMICOLON@/) to[count] = span(text)
					continue
				}
				from[++count] = span(text)
				to[count] = at[2]
			}
			lines = split(src, line, "\n")
			for (i = 1; i <= lines; i++) {
				start[i] = offset
				offset += length(line[i]) + 1
			}
		}
		match($0, /:[0-9]+:[0-9]+: /) {
			split(substr($0, RSTART + 1, RLENGTH - 3), place, ":")
			said = substr($0, RSTART + RLENGTH)
			$0 = substr($0, 1, RSTART) (place[1] + 1) ":" (place[2] + 1) ": " said
			split(said, word, " ")
			offset = start[place[1] + 1] + place[2]
			for (i = count; i > 1 && from[i] > offset; i--) continue
			print from[i] "\t" to[i] "\t" word[2] "\t" $0
			next
		}
		{ print "\t\t\t" $0 }'
}

# excuse prints the text of each finding that no reviewed exception names, and
# notes the lines of the exceptions that name one.
excuse() {
	LC_ALL=C awk -F '\t' -v file="$1" -v allowed="$work/allowed" -v used="$work/used" "$text"'
		BEGIN {
			src = slurp(file)
			while ((getline text <allowed) > 0) {
				split(text, entry, "\t")
				if (!((entry[3], entry[4]) in at_line)) at_line[entry[3], entry[4]] = entry[1]
			}
		}
		{
			statement = substr(src, $1 + 1, $2 - $1)
			gsub(/[ \t\r\n]+/, " ", statement)
			gsub(/^ | $/, "", statement)
			if ($2 != "" && ($3, statement) in at_line) print at_line[$3, statement] >>used
			else print substr($0, length($1 $2 $3) + 4)
		}'
}

# sqlite_statements reads a SQLite migration up to its Down section, and prints
# each finding for excuse. squawk reads PostgreSQL alone, so this splits the file
# into SQLite's tokens (sqlite.org/lang_keywords.html, lang_comment.html): what a
# string, a comment or a quoted name holds never reads as a keyword.
sqlite_statements() {
	LC_ALL=C awk -v file="$1" -v down="$2" -v m_table="$sqlite_drop_table" \
		-v m_column="$sqlite_drop_column" -v m_all_rows="$all_rows" '
		function report(rule, message) {
			found[++findings] = began "\t" ended "\t" rule "\t" file ":" line ": " rule ": " message
		}
		# rest holds the next characters of a line alone, 250 or more until its end:
		# each step copies and searches all of it, which takes minutes on a long line.
		function fill() {
			if (length(rest) < 250 && taken < size_of_line) {
				rest = rest substr($0, taken + 1, 500)
				taken += 500
			}
		}
		function step(size) {
			rest = substr(rest, size + 1)
			at += size
			fill()
		}
		# table reads the name of a table from the word at i on, and sets i to the
		# word after it. SQLite tells no names apart by case, quoted or not.
		function table(name) {
			name = tolower(value[i++])
			if (value[i] == "." && !word[i]) {
				name = (name == "main" ? "" : name ".") tolower(value[i + 1])
				i += 2
			}
			return name
		}
		# token adds one to the statement: word is its keyword, "" for a quoted name
		# or a sign. Only those outside brackets count, but what a SELECT reads
		# counts anywhere.
		function token(text, keyword, from) {
			if (!tokens++) {
				began = from
				line = NR
			}
			ended = at
			if (text == "(" && !keyword && !quoted) deep++
			if (text == ")" && !keyword && !quoted) deep--
			if (last ~ /^(FROM|JOIN)$/) reading = 1
			else if (text != "." && before != ".") reading = 0
			if (reading && text != ".") reads[tolower(text)] = 1
			if (!deep && text !~ /^[(),]$/) {
				value[++count] = text
				word[count] = keyword
				if (keyword == "TRIGGER" && word[1] == "CREATE" && (count == 2 || word[2] ~ /^TEMP(ORARY)?$/ && count == 3)) trigger = 1
			}
			ends = closed && keyword == "END"
			closed = 0
			before = text
			last = keyword
		}
		function semicolon() {
			# The body of a trigger has statements of its own, up to an END right after one.
			if (trigger && !ends) closed = 1
			else statement()
		}
		function statement(verb, name, to, source, some, k) {
			verb = 1
			if (word[1] == "WITH") while (verb < count && word[verb] !~ /^(DELETE|UPDATE|INSERT|REPLACE|SELECT|VALUES)$/) verb++
			i = 2
			if (trigger) {
				# It runs later, on the rows of a write.
			} else if (word[1] == "CREATE") {
				while (word[i] ~ /^(TEMP|TEMPORARY|VIRTUAL)$/) i++
				if (word[i++] == "TABLE") {
					some = word[i] == "IF"
					if (some) i += 3
					name = table()
					made[name] = ++tables
					fresh[tables] = !some
				}
			} else if (word[verb] ~ /^(INSERT|REPLACE)$/) {
				for (i = verb; i < count && word[i] != "INTO"; i++) continue
				i++
				name = table()
				if (name in made) for (source in reads) copied[made[name], source] = 1
			} else if (word[1] == "DROP" && word[2] == "TABLE") {
				i = word[3] == "IF" ? 5 : 3
				name = table()
				# One that this migration made held nothing before it.
				if (!(name in made) || !fresh[made[name]]) {
					report("sqlite-drop-table", m_table)
					dropped[findings] = name
					for (k = 1; k <= tables; k++) if ((k, name) in copied) copy[findings, k] = 1
				}
				delete made[name]
			} else if (word[1] == "ALTER" && word[2] == "TABLE") {
				i = 3
				name = table()
				if (word[i] == "DROP" && word[i + 1] != "CONSTRAINT") report("sqlite-drop-column", m_column)
				if (word[i] == "RENAME" && word[i + 1] == "TO") {
					i += 2
					to = table()
					# The last step of a rebuild: the copy takes the name of the table it was made from.
					if (name in made) for (k in dropped) if (dropped[k] == to && ((k, made[name]) in copy)) delete found[k]
					delete made[name]
				}
			} else if (word[verb] ~ /^(DELETE|UPDATE)$/) {
				for (i = verb; i <= count; i++) if (word[i] == "WHERE") some = 1
				if (!some) report("all-rows", m_all_rows)
			}
			split("", value)
			split("", word)
			split("", reads)
			tokens = count = deep = reading = trigger = closed = ends = 0
			before = last = ""
		}
		down && NR >= down { exit }
		{
			rest = ""
			taken = 0
			size_of_line = length($0)
			at = offset
			offset += size_of_line + 1
			fill()
			if (NR == 1 && substr(rest, 1, 3) == "\357\273\277") step(3)
		}
		{
			while (rest != "") {
				first = substr(rest, 1, 1)
				if (closing) {
					end = index(rest, closing)
					more = taken < size_of_line
					text = text (end ? substr(rest, 1, end - 1) : more ? rest : rest "\n")
					# The * of a */ can be the last character at hand.
					step(end ? end + length(closing) - 1 : length(rest) - (more && closing == "*/"))
					if (!end) continue
					# Two quotes are one inside a quoted name or a string.
					if (closing !~ /[]*]/ && substr(rest, 1, 1) == closing) {
						text = text closing
						step(1)
						continue
					}
					if (closing != "*/") {
						quoted = 1
						token(text, "", opened)
						quoted = 0
					}
					closing = ""
				} else if (match(rest, /^[ \t\r\f]+/)) step(RLENGTH)
				else if (rest ~ /^--/) {
					# Drizzle splits a file here, with a semicolon before it or not.
					if (rest ~ /^--> statement-breakpoint/) statement()
					rest = ""
					taken = size_of_line
				} else if (rest ~ /^\/\*/) {
					closing = "*/"
					step(2)
				} else if (first ~ /[\047"`[]/) {
					closing = first == "[" ? "]" : first
					text = ""
					opened = at
					step(1)
				} else if (match(rest, /^[^] \t\r\f!"#%&\047()*+,.\/:;<=>?@[\\^`{|}~-]+/)) {
					text = substr(rest, 1, RLENGTH)
					opened = at
					step(RLENGTH)
					token(text, toupper(text), opened)
				} else {
					step(1)
					if (first == ";") semicolon()
					else token(first, "", at - 1)
				}
			}
		}
		END {
			statement()
			for (k = 1; k <= findings; k++) if (k in found) print found[k]
		}' "$3"
}

finding() {
	printf '%s:%s: %s: %s\n' "$1" "$2" "$3" "$4"
	failed=1
}

lint_files=$all_files
if [ "$postgres" != 1 ]; then
	lint_files=/dev/null
fi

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
		# Drizzle's migrator reads no goose annotation, and this mark is the kit's.
		drizzle=1
		notx=$(awk 'NR == 1 { sub(/[ \t\r]+$/, ""); marked = /^-- (coding-kit|squawk): no-transaction$/ } END { print marked + 0 }' "$file")
		;;
	esac
	if [ "$down" -gt 0 ]; then
		finding "$file" "$down" no-down "$no_down"
	fi

	# ./ keeps a name that starts with - from reading as an option.
	case $file in
	/*) path=$file ;;
	*) path=./$file ;;
	esac
	squawk --pg-version "$PG_VERSION" --debug parse "$path" >"$work/parse"
	cat "$path" >"$work/file.sql"
	: >"$work/dynamics"
	awk -F '\t' -v file="$file" '$2 == file' "$work/entries" >"$work/allowed"
	if grep '^  DO@' "$work/parse" >/dev/null; then
		unwrap "$path" >"$work/file.sql"
		squawk --pg-version "$PG_VERSION" --debug parse "$work/file.sql" >"$work/parse"
	fi
	statements "$file" "$notx" "$down" "$drizzle" >"$work/findings"
	own=$(excuse "$path" <"$work/findings")
	if [ -n "$own" ]; then
		printf '%s\n' "$own"
		failed=1
	fi

	tx=--assume-in-transaction
	exclude=$SQUAWK_EXCLUDE
	if [ "$drizzle" -eq 1 ] && [ "$notx" -eq 0 ]; then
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
	settled "$work/file.sql" >"$work/lint.sql"
	reporter=$SQUAWK_REPORTER
	if [ -s "$work/allowed" ]; then
		reporter=gcc
	fi
	status=0
	report=$(squawk \
		--config /dev/null \
		--pg-version "$PG_VERSION" \
		--reporter "$reporter" \
		"$tx" \
		--include "$SQUAWK_INCLUDE" \
		--exclude "$exclude" \
		--stdin-filepath="$file" <"$work/lint.sql") || status=1
	if [ "$reporter" = gcc ] && [ -n "$report" ]; then
		printf '%s\n' "$report" >"$work/report"
		located "$work/file.sql" <"$work/report" >"$work/findings"
		report=$(excuse "$path" <"$work/findings")
		if [ -z "$report" ]; then
			status=0
		fi
	fi
	if [ "$status" -ne 0 ]; then
		failed=1
	fi
	if [ -n "$report" ]; then
		printf '%s\n' "$report"
	fi
done <"$lint_files"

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
	}' "$lint_files" | sort >"$work/versions"
while IFS= read -r file; do
	finding "$file" 1 migration-version "$migration_version"
done <"$work/versions"

# repo_path prints a file's path from the repository root, whatever path
# names it: relative, absolute or through a linked folder.
repo_path() {
	(cd "$(dirname "$1")" && printf '%s%s\n' "$(git rev-parse --show-prefix)" "$(basename "$1")")
}

# order prints a migration's folder and its version, the number before the
# first underscore of its name: goose's file (<version>_<name>.sql) or
# Drizzle's folder (<timestamp>_<name>/migration.sql).
order() {
	awk -F '\t' '{
		path = $1
		if (path ~ /\/migration\.sql$/) sub(/\/migration\.sql$/, "", path)
		name = path
		sub(/.*\//, "", name)
		folder = substr(path, 1, length(path) - length(name))
		version = name
		sub(/_.*/, "", version)
		print folder "\t" (version + 0) "\t" $1
	}'
}

# sql_blobs prints the .sql files a tree holds under a folder, given by its
# path from the root, with their blob hashes.
sql_blobs() {
	git -c core.quotePath=false ls-tree -r --full-tree "$1" -- "${2:-.}" >"$work/tree" || return 1
	awk -F '\t' '$1 ~ / blob / && $2 ~ /\.sql$/ { split($1, meta, " "); print $2 "\t" meta[3] }' "$work/tree"
}

# folded prints the merged migrations of each folder that new ones replace, and
# says of a folder that lost only some of them, or has nothing new, why it is
# no baseline fold.
folded() {
	order <"$work/current" >"$work/current_order"
	awk -F '\t' -v base="$BASE_REF" -v merged="$work/merged" -v current="$work/current" '
		BEGIN {
			while ((getline name <merged) > 0) {
				sub(/\t.*/, "", name)
				was[name] = 1
			}
			while ((getline name <current) > 0) is[name] = 1
		}
		NR == FNR {
			if (!($3 in seen)) {
				seen[$3] = 1
				if (!($3 in was)) ahead[$1] = $3
				else if ($3 in is) kept[$1] = $3
				else gone[$1] = gone[$1] $3 "\n"
			}
			next
		}
		!($3 in seen) { added[$1] = 1 }
		END {
			for (folder in gone) {
				why = ""
				if (folder in kept) why = kept[folder] " is still there, and a baseline replaces every merged migration"
				else if (!(folder in added)) why = "no new migration replaces the ones removed"
				else if (folder in ahead) why = base " also has " ahead[folder] ": merge it, and fold it too"
				if (why == "") printf "%s", gone[folder]
				else print folder ": not a baseline fold: " why | "cat >&2"
			}
		}' "$work/merged_order" "$work/current_order"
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
	if ! merge_base=$(git merge-base HEAD "$BASE_REF"); then
		echo "error: HEAD shares no history with $BASE_REF; fetch the full history (fetch-depth: 0) or set BASE_REF" >&2
		return 1
	fi
	top=$(git rev-parse --show-toplevel)

	# The current migrations, and the merged ones at the merge base and on
	# BASE_REF, by their path from the root.
	while IFS= read -r file; do
		repo_path "$file"
	done <"$all_files" | sort -u >"$work/current"
	: >"$work/merged"
	: >"$work/latest"
	for dir in "$@"; do
		if ! prefix=$(cd "$dir" && git rev-parse --show-prefix 2>/dev/null); then
			echo "error: $dir is outside the repository" >&2
			return 1
		fi
		sql_blobs "$merge_base" "$prefix" >>"$work/merged" || return 1
		sql_blobs "$BASE_REF" "$prefix" >>"$work/latest" || return 1
	done
	sort -u "$work/merged" -o "$work/merged"

	cut -f1 "$work/merged" "$work/latest" | sort -u >"$work/known"
	order <"$work/known" >"$work/merged_order"
	: >"$work/folded"
	if [ "$fold" = 1 ]; then
		folded >"$work/folded"
	fi

	while IFS='	' read -r merged hash; do
		if grep -Fxe "$merged" "$work/folded" >/dev/null; then
			continue
		elif [ ! -f "$top/$merged" ]; then
			echo "$merged: removed, but $BASE_REF already has it; add a new forward migration instead" >&2
			failed=1
		elif [ "$(git hash-object "$top/$merged")" != "$hash" ]; then
			echo "$merged: modified, but $BASE_REF already has it; put the change in a new migration" >&2
			failed=1
		fi
	done <"$work/merged"

	# A new migration must come after every merged one in its folder, on
	# BASE_REF too: goose refuses one older than the database's newest
	# (up.go), and Drizzle's migrator runs it after the newer ones, an order a
	# fresh database never sees (migrator.utils.js, getMigrationsToRun).
	comm -13 "$work/known" "$work/current" | order |
		awk -F '\t' -v base="$BASE_REF" 'NR == FNR { if (!($1 in last) || $2 > last[$1]) { last[$1] = $2; name[$1] = $3 } next }
			($1 in last) && $2 <= last[$1] {
				printf "%s: sorts before or equal to %s, the latest migration on %s; give it a newer version\n", $3, name[$1], base
				bad = 1
			}
			END { exit bad }' "$work/merged_order" - >&2 || failed=1
}

if ! check_history "$@"; then
	failed=1
fi

if [ "$sqlite" = 1 ]; then
	while IFS= read -r file; do
		awk -F '\t' -v file="$file" '$2 == file' "$work/entries" >"$work/allowed"
		# A merged migration has run, and cannot change. Its exceptions did their work.
		if [ -s "$work/known" ] && grep -Fxe "$(repo_path "$file")" "$work/known" >/dev/null; then
			cut -f1 "$work/allowed" >>"$work/used"
			continue
		fi
		case $file in
		/*) path=$file ;;
		*) path=./$file ;;
		esac
		marks=$(annotations "$path")
		sqlite_statements "$file" "${marks#* }" "$path" >"$work/findings"
		own=$(excuse "$path" <"$work/findings")
		if [ -n "$own" ]; then
			printf '%s\n' "$own"
			failed=1
		fi
	done <"$all_files"
fi

# An exception that names no finding is gone from the migrations, or was never right.
while IFS='	' read -r line _; do
	if ! grep -x "$line" "$work/used" >/dev/null; then
		echo "$exceptions:$line: this exception names no finding: remove it, or correct its migration, rule or statement"
		failed=1
	fi
done <"$work/entries"

exit "$failed"
