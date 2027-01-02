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
#      outside a transaction, which Drizzle's migrator does not. So does a flat
#      file of Drizzle 0.x, beside meta/_journal.json and with no goose
#      annotation.
#   2. Runs the kit's own checks (kits/sql/checks.yaml) on squawk's parse of
#      each file: no squawk-ignore and no Down section, nothing a transaction
#      refuses in a file that runs in one, one such statement alone in a NO
#      TRANSACTION file, no two files with one goose version, security_invoker
#      views, no SET EXPRESSION, no DELETE or UPDATE without a WHERE, no table
#      rewrite before PostgreSQL 19, a search_path on every SECURITY DEFINER
#      function, no grant to PUBLIC, no TRUNCATE, no new role with SUPERUSER
#      or BYPASSRLS, no policy that opens every row to every role, no lock
#      that stops every write to a table, no VALIDATE CONSTRAINT after a lock
#      in the same transaction, and no SQL these checks cannot read. For
#      Drizzle that transaction is all that BASE_REF does not have yet.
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
locks_whole_table="every write to the table waits until the migration commits, and in ACCESS EXCLUSIVE mode, the default, every read too: let each statement take the lock it needs, add the CHECK of a new column by itself, as NOT VALID, and make an UNLOGGED table, or one with an EXCLUDE, as a new one"
validate_under_lock="VALIDATE CONSTRAINT scans its table, and until the scan ends every write to the locked table waits, and after most ALTER TABLEs every read too: put it in a migration before the lock, or after it in a later deploy with Drizzle, whose migrator runs all that a deploy brings in one transaction, or in a file of its own with goose"
unread_sql="these checks cannot see what this runs or shows: write a DO block's statements out in PL/pgSQL, with no EXECUTE and no E'' or U&'' string, a trigger instead of a rule, and a view with security_invoker = true or a table instead of a materialized view"
sqlite_drop_table="DROP TABLE deletes the table's rows for good: take it out, or list it as a reviewed exception once nothing reads the table. A rebuild passes, in one migration and this order: CREATE TABLE new, INSERT INTO new SELECT from old, DROP TABLE old, ALTER TABLE new RENAME TO old. It fails with PRAGMA defer_foreign_keys = ON, or with PRAGMA foreign_keys = OFF inside a transaction, which don't stop ON DELETE CASCADE or SET NULL: turn foreign_keys off before BEGIN, or on D1 rebuild every table that refers to it and those that refer to them, dropping the outermost first"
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
	--)
		shift
		break
		;;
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
: >"$work/events"

for dir in "$@"; do
	clean_dir=$dir
	while :; do
		case $clean_dir in
		/) break ;;
		*/) clean_dir=${clean_dir%/} ;;
		*) break ;;
		esac
	done
	while :; do
		case $clean_dir in
		./*) clean_dir=${clean_dir#./} ;;
		*) break ;;
		esac
	done
	if [ -z "$clean_dir" ]; then
		clean_dir=.
	fi
	if [ ! -d "$clean_dir" ]; then
		echo "error: migration directory not found: $clean_dir" >&2
		exit 1
	fi
	case $clean_dir in
	/* | .) find_dir=$clean_dir ;;
	*) find_dir=./$clean_dir ;;
	esac
	# -H follows a folder that is a symbolic link.
	found=$(find -H "$find_dir" -type f -name '*.sql' | sed 's|^\./||')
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
		END { exit bad }' <"$exceptions" || failed=1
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
# It writes where each DO block it cannot read (another language, a body in E''
# or U&'' escapes, an E'' string in a quoted body, or adjacent string literals),
# each nested DO, and each EXECUTE of a string starts and ends to dynamics, and
# each DO block's span to do_spans.
unwrap() {
	LC_ALL=C awk -v file="$1" -v do_spans="$work/do_spans" "$text"'
		function flush() {
			if (block) print began "\t" do_end >do_spans
			if (unread) print began "\t" ended "\traw"
			block = unread = parts = 0
		}
		# escapes tells whether a quoted body holds an E string. It steps over the
		# comments, names and other strings, where an e can come before a quote.
		function escapes(body, tok, before, end, deep) {
			body = substr(body, 2, length(body) - 2)
			gsub(/\047\047/, "\047", body)
			while (match(body, /--|\/\*|["\047]|\$([A-Za-z_\200-\377][A-Za-z0-9_\200-\377]*)?\$/)) {
				tok = substr(body, RSTART, RLENGTH)
				before = substr(body, RSTART > 2 ? RSTART - 2 : 1, RSTART > 2 ? 2 : RSTART - 1)
				body = substr(body, RSTART + RLENGTH)
				if (tok == "/*") {
					for (deep = 1; deep && match(body, /\/\*|\*\//); body = substr(body, RSTART + 2))
						deep += substr(body, RSTART, 1) == "/" ? 1 : -1
					continue
				}
				if (tok == "\047" && before ~ /^[^A-Za-z0-9_$\200-\377]?[Ee]$/) return 1
				if (tok ~ /^\$/ && before ~ /[A-Za-z0-9_$\200-\377]$/) {
					# A $ goes on with a name.
					body = "a" body
					continue
				}
				if (tok == "--") tok = "\n"
				while ((end = index(body, tok)) && tok ~ /["\047]/ && substr(body, end + 1, 1) == tok) body = substr(body, end + 2)
				body = end ? substr(body, end + length(tok)) : ""
			}
			return 0
		}
		BEGIN { src = slurp(file) }
		/^  [A-Z_]+@/ {
			flush()
			block = $1 ~ /^DO@/
			began = span($1)
			ended = do_end = at[2]
		}
		!block { next }
		/^    [A-Z_]+@/ { language = $1 ~ /^DO_LANGUAGE@/ }
		/^    SEMICOLON@/ { ended = span($1) }
		/^      (UNICODE_)?ESC_STRING@/ { unread = 1 }
		/^      (DOLLAR_QUOTED_|UNICODE_ESC_|ESC_)?STRING@/ { if (++parts > 1) unread = 1 }
		# An E string in a quoted body, where a backslash can escape half of a doubled quote.
		block && /^      STRING@/ {
			from = span($1)
			if (escapes(substr(src, from + 1, at[2] - from))) unread = 1
		}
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
		block && /^      (DOLLAR_QUOTED_)?STRING@/ {
			from = span($1)
			body = substr(src, from + 1, at[2] - from)
			erase(end, from)
			end = at[2]
			if (match(body, /^\$[^$]*\$/)) {
				erase(from, from + RLENGTH)
				erase(end - RLENGTH, end)
			} else {
				# Two quotes are one inside a quoted body; keep spaces outside inner strings.
				body = substr(body, 2, length(body) - 2)
				out = ""
				ins = pad = cmt = blk = 0
				n = length(body)
				for (i = 1; i <= n; i++) {
					ch = substr(body, i, 1)
					nxt = substr(body, i + 1, 1)
					if (cmt) {
						if (ch == "\n") cmt = 0
						if (ch == "\047" && nxt == "\047") { out = out " \047"; i++ }
						else out = out ch
					} else if (blk) {
						if (ch == "/" && nxt == "*") { blk++; out = out "/*"; i++ }
						else if (ch == "*" && nxt == "/") { blk--; out = out "*/"; i++ }
						else if (ch == "\047" && nxt == "\047") { out = out " \047"; i++ }
						else out = out ch
					} else if (ins) {
						if (substr(body, i, 4) == "\047\047\047\047") {
							out = out "\047\047"
							pad += 2
							i += 3
						} else if (ch == "\047" && nxt == "\047") {
							out = out "\047" sprintf("%" (pad + 1) "s", "")
							ins = pad = 0
							i++
						} else {
							out = out ch
						}
					} else {
						if (ch == "-" && nxt == "-") { cmt = 1; out = out "--"; i++ }
						else if (ch == "/" && nxt == "*") { blk = 1; out = out "/*"; i++ }
						else if (ch == "\047" && nxt == "\047") { ins = 1; pad = 0; out = out " \047"; i++ }
						else out = out ch
					}
				}
				if (pad) out = out sprintf("%" pad "s", "")
				put(from, " " out " ")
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
			print executed "\t" from "\tbody" >>dynamics
			dynamic = 0
		}
		inside {
			# PL/pgSQL keeps what a statement returns, or loops over it.
			if (word == "(") deep++
			if (word == ")") deep--
			if (word == "SELECT" && !deep) selects = 1
			kept = word == "RETURNING" || (selects && word == "INTO") || (loops && word == "LOOP")
			if (word != ";" && deep >= 0 && (deep || !kept)) next
			put(start, substr(body, start + 1, from - start) ";")
			inside = 0
			first = 1
			next
		}
		($1 ~ /^EXECUTE_KW@/ && (first || last ~ /^(FOR|QUERY)$/)) || (first && $1 ~ /^DO_KW@/) {
			executed = from
			dynamic = 1
			next
		}
		(first && !bracket && $1 ~ /^(ALTER|CLUSTER|COPY|CREATE|DELETE|DROP|EXPLAIN|GRANT|LOCK|MERGE|PREPARE|REINDEX|REPACK|REVOKE|TRUNCATE|UPDATE|WITH)_KW@/) || (cursor && !bracket && last ~ /^(FOR|IS)$/ && $1 ~ /^(DELETE|EXPLAIN|MERGE|UPDATE|WITH)_KW@/) || (bracket && $1 ~ /^WITH_KW@/) {
			start = from
			inside = 1
			deep = selects = bracket = cursor = 0
			loops = last == "IN"
			next
		}
		# A query may be in brackets: FOR r IN (WITH ...), OPEN c FOR (WITH ...).
		word == "(" && (last == "IN" || (cursor && last ~ /^(FOR|IS)$/)) {
			bracket = 1
			next
		}
		{
			# What a cursor runs comes after its first FOR or IS: OPEN c FOR, or c CURSOR IS in a DECLARE.
			if (word == "DECLARE") declaring = 1
			if (word == "BEGIN") declaring = 0
			if (last ~ /^(FOR|IS)$/ || word == ";") cursor = 0
			if ((word == "OPEN" && first) || (word == "CURSOR" && declaring)) cursor = 1
			bracket = 0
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
	LC_ALL=C awk -v file="$1" -v do_spans="$work/do_spans" "$text"'
		BEGIN {
			src = slurp(file)
			while ((getline line <do_spans) > 0) {
				split(line, s, "\t")
				do_from[++do_count] = s[1] + 0
				do_to[do_count] = s[2] + 0
			}
		}
		function in_do(pos, k) {
			for (k = 1; k <= do_count; k++)
				if (pos >= do_from[k] && pos < do_to[k]) return 1
			return 0
		}
		# fold_ident folds unquoted segments to lower case and keeps quoted
		# segments exact, matching PostgreSQL identifier resolution.
		function fold_ident(raw, out, i, n, ch, inq) {
			n = length(raw)
			out = ""
			inq = 0
			for (i = 1; i <= n; i++) {
				ch = substr(raw, i, 1)
				if (ch == "\"") {
					if (inq && substr(raw, i + 1, 1) == "\"") {
						out = out "\""
						i++
					} else {
						inq = !inq
					}
				} else if (inq) {
					out = out ch
				} else if (ch == ".") {
					out = out "\037"
				} else if (ch !~ /[ \t\r\n]/) {
					out = out tolower(ch)
				}
			}
			return out
		}
		# norm_type names an argument type as PostgreSQL resolves it: a function
		# keeps no modifier, varchar(10), and no number of dimensions, int[3][3].
		# Only a bare name has aliases: "char" is another type than char.
		function norm_type(raw, t, suffix, quoted) {
			t = raw
			gsub(/[ \t\r\n]+/, " ", t)
			gsub(/^ | $/, "", t)
			suffix = ""
			while (match(t, /\[[0-9 ]*\]$/)) {
				suffix = "[]"
				t = substr(t, 1, RSTART - 1)
				sub(/ +$/, "", t)
			}
			if (sub(/ [Aa][Rr][Rr][Aa][Yy]$/, "", t)) suffix = "[]"
			if (tolower(t) ~ /^float ?\( ?0*([1-9]|1[0-9]|2[0-4]) ?\)$/) t = "real"
			# A parenthesis in a quoted name is no modifier.
			quoted = ""
			if (match(t, /^.*"/)) {
				quoted = substr(t, 1, RLENGTH)
				t = substr(t, RLENGTH + 1)
			}
			gsub(/ ?\([^()]*\)/, "", t)
			t = fold_ident(quoted t)
			if (quoted != "" || sub(/^pg_catalog\037/, "", t)) {
				sub(/^pg_catalog\037/, "", t)
				return t suffix
			}
			if (t == "int" || t == "integer") t = "int4"
			else if (t == "bigint") t = "int8"
			else if (t == "smallint") t = "int2"
			else if (t == "boolean") t = "bool"
			else if (t == "real") t = "float4"
			else if (t == "float" || t == "doubleprecision") t = "float8"
			else if (t ~ /^(national)?char(acter)?varying$|^ncharvarying$/) t = "varchar"
			else if (t ~ /^(national)?char(acter)?$|^nchar$/) t = "bpchar"
			else if (t == "bitvarying") t = "varbit"
			else if (t == "decimal" || t == "dec") t = "numeric"
			else if (raw ~ /^[Ii][Nn][Tt][Ee][Rr][Vv][Aa][Ll][ \t\r\n]/) t = "interval"
			else if (t == "timestampwithtimezone") t = "timestamptz"
			else if (t == "timestampwithouttimezone") t = "timestamp"
			else if (t == "timewithtimezone") t = "timetz"
			else if (t == "timewithouttimezone") t = "time"
			return t suffix
		}
		# key names an object by its kind and its folded name, where a view or
		# a sequence is a kind of table, as in GRANT.
		function key(node, name, kind) {
			name = fold_ident(substr(src, span(node) + 1, at[2] - at[1]))
			kind = node ~ /SCHEMA/ ? "s" : node ~ /TYPE/ ? "t" : "r"
			return kind " " name
		}
		function finish_param() {
			if (!in_param) return
			if (!param_out && param_type != "") {
				sig_params = (sig_params == "" ? "" : sig_params ",") param_type
			}
			in_param = param_out = 0
			param_type = ""
		}
		function finish_sig() {
			finish_param()
			if (!in_sig) return
			if (statement ~ /^CREATE_(FUNCTION|PROCEDURE)@/) {
				if (!named && !in_do(begin) && sig_name != "") {
					sig_kind = statement ~ /^CREATE_FUNCTION@/ ? "fn" : "pr"
					# PostgreSQL takes the bare name too, where no other function has it.
					created[sig_kind " " sig_name] = created[sig_kind " " sig_name "(" sig_params ")"] = 1
				}
				named = 1
			} else if (statement ~ /^REVOKE@/) {
				if (sig_has_params) sig_name = sig_name "(" sig_params ")"
				if (sig_kind == "rt") sig_kind = ("pr " sig_name) in created ? "pr" : "fn"
				refer(sig_kind " " sig_name)
			}
			in_sig = sig_has_params = param_depth = 0
			sig_kind = sig_name = sig_params = ""
		}
		function flush() {
			finish_sig()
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
		NF == 1 {
			match($0, /^ */)
			if (in_param && RLENGTH <= param_depth) finish_param()
			if (param_list_depth && RLENGTH <= param_list_depth) {
				finish_param()
				param_list_depth = 0
				if (statement ~ /^CREATE_(FUNCTION|PROCEDURE)@/) finish_sig()
			}
			if (in_sig && sig_depth && RLENGTH <= sig_depth) finish_sig()
		}
		statement ~ /^CREATE_(TABLE|TABLE_AS|VIEW|MATERIALIZED_VIEW|SEQUENCE|SCHEMA|TYPE)@/ && !named {
			if ($1 ~ /^(OR_REPLACE|IF_NOT_EXISTS)@/) named = 1
			if ($1 ~ /^([A-Z]+_NAME|NAMED_SCHEMA|VIEW|SEQUENCE)@/) {
				named = 1
				if (!in_do(begin)) created[key($1)] = 1
			}
		}
		statement ~ /^CREATE_(FUNCTION|PROCEDURE)@/ && !named {
			if ($1 ~ /^OR_REPLACE@/) named = 1
			if ($1 ~ /^(FUNCTION|PROCEDURE)_NAME@/) {
				in_sig = 1
				sig_depth = 0
				sig_name = fold_ident(substr(src, span($1) + 1, at[2] - at[1]))
				sig_params = ""
			}
			if (/^    PARAM_LIST@/) {
				param_list_depth = 4
				sig_has_params = 1
			}
		}
		statement ~ /^CREATE_TRIGGER@/ {
			if ($1 ~ /^OR_REPLACE@/) named = 1
			if ($1 ~ /^TRIGGER@/) trigger = key($1)
			if ($1 ~ /^RELATION_NAME_REF@/ && !named) {
				named = 1
				if (!in_do(begin)) created[trigger " on " key($1)] = 1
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
			if (objects && $1 ~ /^(FUNCTION|PROCEDURE|ROUTINE)_SIG@/) {
				finish_sig()
				match($0, /^ */)
				in_sig = 1
				sig_depth = RLENGTH
				sig_kind = $1 ~ /^FUNCTION_SIG@/ ? "fn" : $1 ~ /^PROCEDURE_SIG@/ ? "pr" : "rt"
				sig_name = sig_params = ""
				sig_has_params = 0
			} else if (objects && in_sig && $1 ~ /^(FUNCTION|PROCEDURE|ROUTINE)_NAME_REF@/) {
				sig_name = fold_ident(substr(src, span($1) + 1, at[2] - at[1]))
			} else if (objects && in_sig && $1 ~ /^PARAM_LIST@/) {
				match($0, /^ */)
				param_list_depth = RLENGTH
				sig_has_params = 1
			} else if (objects && !in_sig && $1 ~ /^([A-Z]+_NAME|SCHEMA|SEQUENCE)_REF@/) {
				refer(key($1))
			}
		}
		param_list_depth && NF == 1 {
			match($0, /^ */)
			if ($1 ~ /^PARAM@/ && RLENGTH == param_list_depth + 2) {
				finish_param()
				in_param = 1
				param_depth = RLENGTH
				param_out = 0
				param_type = ""
			} else if (in_param && RLENGTH == param_depth + 2) {
				if ($1 ~ /^PARAM_OUT@/) param_out = 1
				else if ($1 !~ /^PARAM_(IN|IN_OUT|VARIADIC|NAME|DEFAULT)@/) {
					param_type = norm_type(substr(src, span($1) + 1, at[2] - at[1]))
				}
			}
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
	LC_ALL=C awk -v file="$1" -v srcpath="$5" -v notx="$2" -v down="$3" -v major="$major" \
		-v m_transaction="$transaction" -v m_no_transaction="$no_transaction" \
		-v drizzle="$4" -v m_drizzle_transaction="$drizzle_transaction" \
		-v m_table_rewrite="$table_rewrite" -v m_postgres_19="$postgres_19" \
		-v m_set_expression="$set_expression" -v m_view="$view_security_invoker" -v m_all_rows="$all_rows" \
		-v m_definer="$definer_search_path" -v m_public="$grant_to_public" \
		-v m_truncate="$truncate_message" -v m_bypass="$role_bypasses_rls" -v m_open="$open_rls_policy" \
		-v m_locks="$locks_whole_table" -v m_unread="$unread_sql" \
		-v dynamics="$work/dynamics" -v concurrent_file="$work/concurrent" -v events="$work/events" -v do_spans="$work/do_spans" '
		BEGIN {
			while ((getline text <srcpath) > 0) {
				lines++
				start[lines] = offset
				offset += length(text) + 1
			}
			while ((getline text <do_spans) > 0) {
				split(text, span, "\t")
				for (k = span[1] + 0; k < span[2] + 0; k++) in_do[k] = 1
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
		# raw_token extracts the literal string inside squawk debug output quotes.
		function raw_token(v) {
			v = $0
			sub(/^[^"]*"/, "", v)
			sub(/"$/, "", v)
			return v
		}
		function unquote_bool(tok, v) {
			v = raw_token()
			if (tok ~ /STRING$/) {
				if (tok == "DOLLAR_QUOTED_STRING") gsub(/^\$[^$]*\$|\$[^$]*\$$/, "", v)
				else {
					sub(/^([Ee]|[Uu]&)/, "", v)
					if (substr(v, 1, 1) != "\047" || substr(v, length(v), 1) != "\047") return ""
					v = substr(v, 2, length(v) - 2)
				}
				gsub(/^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$/, "", v)
				return tolower(v)
			}
			if (tok == "IDENT") return tolower(ident())
			return tolower(v)
		}
		function is_true_bool(tok, v) {
			if (tok !~ /^(TRUE_KW|ON_KW|YES_KW|INT_NUMBER|IDENT|((DOLLAR_QUOTED|UNICODE_ESC|ESC)_)?STRING)$/) return 0
			v = unquote_bool(tok)
			return v ~ /^(t(r(ue?)?)?|y(es?)?|on|1)$/
		}
		function is_false_bool(tok, v) {
			if (tok !~ /^(FALSE_KW|OFF_KW|NO_KW|INT_NUMBER|IDENT|((DOLLAR_QUOTED|UNICODE_ESC|ESC)_)?STRING)$/) return 0
			v = unquote_bool(tok)
			return v ~ /^(f(a(l(se?)?)?)?|no?|off?|0)$/
		}
		function node_offset(node, parts) {
			sub(/.*@/, "", node)
			split(node, parts, /\.\./)
			return parts[1] + 0
		}
		function line_at(from, at) {
			for (at = lines; at > 1 && start[at] > from; at--)
				continue
			return at
		}
		# event notes what a statement does in its transaction, for held.
		function event(what, table) {
			printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\n", file, drizzle, line, what, table, began, ended >>events
		}
		# undo forgets what was made after the first `from` things: a ROLLBACK takes it back.
		function undo(from, name) {
			for (name in scratch) if (scratch[name] > from) delete scratch[name]
			for (name in new) if (new[name] > from) {
				event("unmade", name)
				delete new[name]
			}
		}
		# leave ends each nested construct that a node this deep is not in.
		function leave(deep, k, safe) {
			if (name_depth && deep <= name_depth) {
				name_depth = 0
				if (!named) altered = name
				if (makes && maybe) perhaps[name] = 1
				if (makes && (temporary || name ~ /^pg_temp\./)) {
					temporary = 1
					sub(/^pg_temp\./, "", name)
					# An IF in a DO block can skip it, and then the name is the one of the real table.
					if (!(began in in_do)) scratch[name] = ++things
					temporary_name = name
				}
				# As PostgreSQL finds it: a temporary table hides the one in public.
				if (!index(name, ".")) name = (temporary || (!makes && name in scratch) ? "pg_temp." : "public.") name
				if (makes && !maybe) {
					event("made", name)
					new[name] = ++things
				}
				if (!makes || kind == "CREATE_VIEW") table[++named] = name
			}
			if (opt_depth && deep <= opt_depth) {
				if (opt_is_invoker) {
					if (opt_mode == "view") view_invoker = opt_val
					else if (opt_val != "on") alter_invoker = "off"
				}
				opt_depth = opt_is_invoker = opt_in_val = opt_val_tokens = 0
				opt_mode = opt_val = ""
			}
			if (sp_depth && deep <= sp_depth) {
				safe = 0
				if (!sp_bad) {
					if (sp_n == 1 && sp_items[1] == "") safe = 1
					else if (sp_n >= 2 && sp_items[sp_n] == "pg_temp") {
						safe = 1
						for (k = 1; k < sp_n; k++)
							if (sp_items[k] == "pg_temp") safe = 0
					}
				}
				pinned = safe
				sp_depth = sp_n = sp_bad = 0
				parameter = ""
			}
			if (vac_depth && deep <= vac_depth) {
				if (vac_is_full && vac_val) full = 1
				vac_depth = vac_is_full = vac_in_val = vac_val_tokens = 0
			}
			if (repack_opt_depth && deep <= repack_opt_depth) {
				if (repack_is_conc && repack_val) concurrent = 1
				repack_opt_depth = repack_is_conc = repack_in_val = repack_val_tokens = 0
			}
			if (reidx_opt_depth && deep <= reidx_opt_depth) {
				if (reidx_val) concurrent = 1
				reidx_opt_depth = reidx_val = reidx_val_tokens = 0
			}
			for (k in prefix_not) if (k + 0 >= deep) delete prefix_not[k]
			if (view_depth && deep <= view_depth) {
				if (view_invoker != "on" && !(down && view_line > down)) report(view_line, "view-security-invoker", m_view)
				view_depth = 0
				view_invoker = ""
			}
			for (; writes && deep <= depth[writes]; writes--)
				if (!some[writes] && !(down && place[writes] > down)) report(place[writes], "all-rows", m_all_rows)
		}
		function flush(outside, filled, k) {
			if (kind == "" || (down && line > down)) {
				kind = ""
				return
			}
			for (k = 1; k <= named; k++) {
				if (table[k] !~ /^pg_temp\./) filled = 1
				else if (kind ~ /^DROP_(TABLE|VIEW)$/) delete scratch[substr(table[k], 9)]
			}
			if (fleeting) brief[temporary_name] = 1
			if (renamed != "" && table[1] ~ /^pg_temp\./) {
				name = substr(table[1], 9)
				delete scratch[name]
				if (!maybe) scratch[renamed] = ++things
				if (name in brief) brief[renamed] = 1
			}
			# Of two savepoints with one name, the first: a RELEASE can take the second away.
			if (kind == "SAVEPOINT_CREATE" && !(savepoint in mark)) mark[savepoint] = things + 0
			if (kind == "RELEASE_SAVEPOINT") delete mark[savepoint]
			if (kind == "ROLLBACK_TO_SAVEPOINT") undo(mark[savepoint] + 0)
			if (kind == "ROLLBACK_TRANSACTION") undo(0)
			if (kind == "COMMIT_TRANSACTION") for (k in brief) delete scratch[k]
			if (kind == "DISCARD") split("", scratch)
			if (!notx) {
				if (kind ~ /^(COMMIT|ROLLBACK)_TRANSACTION$/) {
					split("", added)
					event("end")
				}
				if (kind == "BEGIN") event("begin")
				if ((alters && !concurrent) || (kind == "CREATE_VIEW" && replaces) || (kind == "LOCK" && !shares) ||
					kind ~ /^(CREATE_(TABLE|INDEX|POLICY|TRIGGER)|DROP_(POLICY|TRIGGER)|ALTER_(VIEW|SEQUENCE|POLICY|TRIGGER)|REINDEX|TRUNCATE)$/)
					for (k = 1; k <= named; k++) event("lock", table[k])
				# The table itself lets others write, and the new partition lets nobody in.
				else if (attaches) event("lock", table[2])
				if (kind == "DROP_INDEX") event("lock", "a table")
				if (validates) event("validate", table[1])
			}
			if (scans) event("scan", table[1])
			if (concurrent && kind != "REFRESH") print "1" >concurrent_file
			outside = (concurrent && kind != "REFRESH") || (kind == "REINDEX" && whole) ||
				(kind ~ /^(REPACK|CLUSTER)$/ && !has_target) ||
				(kind == "DISCARD" && discard_all) ||
				(kind == "ALTER_DATABASE" && tablespace) ||
				kind ~ /^(VACUUM|CREATE_DATABASE|DROP_DATABASE|CREATE_TABLESPACE|DROP_TABLESPACE|CREATE_SUBSCRIPTION|DROP_SUBSCRIPTION|ALTER_SYSTEM)$/
			if (!notx && outside) event("outside")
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
			if (kind == "ALTER_TABLE" && alter_invoker == "off") report(line, "view-security-invoker", m_view)
			if (major < 19 && kind == "REPACK") report(line, "postgres-19", m_postgres_19)
			if ((major < 19 && (kind == "CLUSTER" || (kind == "VACUUM" && full))) || (major >= 19 && kind == "REPACK" && !concurrent)) report(line, "table-rewrite", m_table_rewrite)
			if (kind ~ /^CREATE_(FUNCTION|PROCEDURE)$/ && definer && !pinned) report(line, "definer-search-path", m_definer)
			if (public) report(line, "grant-to-public", m_public)
			if (kind == "TRUNCATE" && !cascade && filled) report(line, "truncate", m_truncate)
			if (bypass && kind ~ /^CREATE_/) report(line, "role-bypasses-rls", m_bypass)
			if (kind == "CREATE_POLICY" && always && everyone && !reads && !restrictive) report(line, "open-rls-policy", m_open)
			if ((kind == "LOCK" && !shares) || (kind == "ALTER_TABLE" && (logged || enforced)) || (kind ~ /^ALTER_(TABLE|INDEX)$/ && tablespace)) report(line, "locks-whole-table", m_locks)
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
				place[writes] = line_at(node_offset($1))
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
			definer = pinned = public = bypass = logged = tablespace = enforced = shares = cascade = 0
			always = reads = restrictive = 0
			everyone = 1 # A policy with no TO is for PUBLIC.
			concurrent = whole = full = setexpression = has_target = discard_all = 0
			named = alters = scans = validates = attaches = temporary = replaces = fleeting = 0
			renamed = ""
			maybe = began in in_do
			alter_invoker = previous = parameter = ""
			if (kind == "CREATE_VIEW") {
				view_depth = 2
				view_line = line
				view_invoker = ""
			}
			next
		}
		kind == "" { next }
		NF == 1 {
			match($0, /^ */)
			if ($1 ~ /^CREATE_VIEW@/) {
				view_depth = RLENGTH
				view_line = line_at(node_offset($1))
				view_invoker = ""
			}
			if ($1 ~ /^ATTRIBUTE_OPTION@/) {
				if (view_depth && RLENGTH == view_depth + 6 && up[view_depth + 2] == "WITH_PARAMS" && up[view_depth + 4] == "ATTRIBUTE_LIST") {
					opt_depth = RLENGTH
					opt_mode = "view"
					opt_is_invoker = opt_in_val = opt_val_tokens = 0
				} else if (kind == "ALTER_TABLE" && RLENGTH == 8 && (up[4] == "SET_OPTIONS" || up[4] == "RESET_OPTIONS") && up[6] == "ATTRIBUTE_LIST") {
					opt_depth = RLENGTH
					opt_mode = up[4] == "RESET_OPTIONS" ? "alter_reset" : "alter_set"
					opt_is_invoker = opt_in_val = opt_val_tokens = 0
				}
			}
			if (opt_depth && opt_is_invoker && $1 ~ /^ATTRIBUTE_VALUE@/) {
				opt_in_val = 1
				opt_val = "off"
				opt_val_tokens = 0
			}
			if (kind ~ /^CREATE_(FUNCTION|PROCEDURE)$/ && parameter == "search_path") {
				if ($1 ~ /^FROM_CURRENT@/) {
					pinned = 1
					parameter = ""
				} else if ($1 ~ /^TO_CONFIG_VALUE@/) {
					sp_depth = RLENGTH
					sp_n = sp_bad = 0
				}
			}
			if (kind == "VACUUM" && $1 ~ /^VACUUM_OPTION@/) {
				vac_depth = RLENGTH
				vac_is_full = vac_in_val = vac_val_tokens = 0
				vac_val = 1
			}
			if (vac_depth && vac_is_full && $1 ~ /^VACUUM_OPTION_VALUE@/) {
				vac_in_val = 1
				vac_val = 1
				vac_val_tokens = 0
			}
			if (kind == "REPACK" && $1 ~ /^OPTION_ITEM@/) {
				repack_opt_depth = RLENGTH
				repack_is_conc = repack_in_val = repack_val_tokens = 0
				repack_val = 1
			}
			if (repack_opt_depth && repack_is_conc && $1 ~ /^OPTION_ITEM_VALUE@/) {
				repack_in_val = 1
				repack_val = 0
				repack_val_tokens = 0
			}
			if (kind == "REINDEX" && $1 ~ /^REINDEX_OPTION_CONCURRENTLY@/) {
				reidx_opt_depth = RLENGTH
				reidx_val = 1
				reidx_val_tokens = 0
			}
			if (kind == "ALTER_TABLE" && $1 ~ /^ENFORCED@/ && up[RLENGTH - 2] == "ALTER_CONSTRAINT") enforced = 1
			if ($1 ~ /^((TABLE|RELATION)_NAME_REF|TABLE_NAME|(VIEW|SEQUENCE|INDEX)(_REF)?)@/ && up[RLENGTH - 2] ~ /^((CREATE|ALTER)_(VIEW|SEQUENCE)|CREATE_TABLE(_AS)?|INTO_CLAUSE|DROP_(TABLE|VIEW)|(TABLE_)?RELATION_NAME|ON_(TABLE|RELATION)|REINDEX_TARGET_(TABLE|INDEX)|REFERENCES_CONSTRAINT|FOREIGN_KEY_CONSTRAINT|PARTITION_OF|ATTACH_PARTITION)$/) {
				name_depth = RLENGTH
				name = ""
				makes = $1 ~ /^(TABLE_NAME|VIEW|SEQUENCE)@/
			}
		}
		# What an ALTER TABLE does, but for the forms that let others write (PostgreSQL 18 docs, ALTER TABLE).
		kind == "ALTER_TABLE" && NF == 1 && (/^    [A-Z]/ || (/^      [A-Z]/ && up[4] == "ALTER_COLUMN")) && $1 !~ /^(TABLE_RELATION_NAME|IF_EXISTS|ALTER_COLUMN|COLUMN_NAME_REF|VALIDATE_CONSTRAINT|SET_STATISTICS|(RE)?SET_OPTIONS|CLUSTER_ON|SET_WITHOUT_CLUSTER|ATTACH_PARTITION)@/ { alters = 1 }
		# The CHECK of a new column scans the table, an EXCLUDE builds its index, and another access method writes it again.
		kind == "ALTER_TABLE" && (($1 ~ /^CHECK_CONSTRAINT@/ && up[4] == "ADD_COLUMN") || $1 ~ /^(EXCLUDE_CONSTRAINT|SET_ACCESS_METHOD)@/) { scans++ }
		$1 ~ /^NOT_ENFORCED@/ && up[4] == "ADD_COLUMN" && up[6] == "CHECK_CONSTRAINT" { scans-- }
		# squawk reports the VALIDATE of a constraint that the same file adds, but
		# for a table that CREATE TABLE IF NOT EXISTS may have found there.
		/^    ADD_CONSTRAINT@/ { constraint = "" }
		$1 ~ /^NOT_VALID@/ && !(altered in perhaps) { added[altered, constraint] = 1 }
		/^    ATTACH_PARTITION@/ { attaches = 1 }
		/^    TEMP@/ || (/^      TEMP@/ && up[4] == "INTO_CLAUSE") { temporary = 1 }
		/^      DROP@/ && up[4] == "ON_COMMIT" { fleeting = 1 }
		/^    (IF_NOT_EXISTS|OR_REPLACE)@/ { maybe = 1 }
		/^    OR_REPLACE@/ { replaces = 1 }
		$1 ~ /^SECURITY_DEFINER_FUNC_OPTION@/ { definer = 1 }
		kind ~ /^CREATE_(FUNCTION|PROCEDURE)$/ && $1 ~ /^SET_SCHEMA_VALUE@/ { pinned = 0 }
		kind == "ALTER_TABLE" && $1 ~ /^SET_(UN)?LOGGED@/ { logged = 1 }
		kind ~ /^ALTER_(TABLE|INDEX)$/ && $1 ~ /^SET_TABLESPACE@/ { tablespace = 1 }
		kind == "ALTER_TABLE" && $1 ~ /^SET_EXPRESSION@/ { setexpression = 1 }
		kind == "ALTER_TABLE" && $1 ~ /^DETACH_CONCURRENTLY@/ { concurrent = 1 }
		kind == "ALTER_DATABASE" && /^    SET_TABLESPACE@/ { tablespace = 1 }
		kind == "DISCARD" && /^    DISCARD_ALL@/ { discard_all = 1 }
		kind == "REPACK" && $1 ~ /^TABLE_AND_COLUMNS_LIST@/ { has_target = 1 }
		kind == "CLUSTER" && $1 ~ /^TABLE_NAME_REF@/ { has_target = 1 }
		kind == "REINDEX" && $1 ~ /^REINDEX_TARGET_(SYSTEM|DATABASE|SCHEMA)@/ { whole = 1 }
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
		{
			match($0, /^ */)
			leave(RLENGTH)
		}
		name_depth { name = name ident() }
		up[4] == "ADD_CONSTRAINT" && up[RLENGTH - 2] == "CONSTRAINT_NAME" { constraint = ident() }
		up[4] == "VALIDATE_CONSTRAINT" && up[RLENGTH - 6] == "CONSTRAINT_NAME_REF" && !((altered, ident()) in added) { validates = 1 }
		token[1] == "IDENT" && up[4] == "TABLE_RENAME_TO" { renamed = ident() }
		token[1] == "IDENT" && kind ~ /SAVEPOINT/ { savepoint = ident() }
		token[1] == "IDENT" {
			if (up[RLENGTH - 6] == "CONFIG_PARAMETER_REF") {
				# The end of a dotted name, app.search_path, is a setting of an application.
				parameter = previous == "DOT" ? "" : tolower(ident())
			}
			if (up[RLENGTH - 2] == "ROLE_OPTION_GENERIC" && ident() ~ /^(superuser|bypassrls)$/) bypass = 1
			if (up[RLENGTH - 2] == "AS_POLICY_TYPE" && ident() == "restrictive") restrictive = 1
			if (up[RLENGTH - 6] == "ROLE_REF_LIST" && up[RLENGTH - 8] ~ /^GRANT/ && ident() == "public") public = 1
			if (up[RLENGTH - 8] == "POLICY_ROLES" && ident() == "public") everyone = 1
		}
		sp_depth {
			if (token[1] == "DEFAULT_KW") {
				sp_bad = 1
			} else if (up[RLENGTH - 2] == "CONFIG_VALUE_NAME") {
				sp_items[++sp_n] = tolower(ident())
			} else if (up[RLENGTH - 2] == "LITERAL") {
				if (token[1] == "STRING") {
					sp_raw = raw_token()
					sp_raw = substr(sp_raw, 2, length(sp_raw) - 2)
					sp_items[++sp_n] = sp_raw == "" ? "" : tolower(sp_raw)
				} else {
					sp_bad = 1
				}
			}
		}
		token[1] == "NOT_KW" && up[RLENGTH - 2] == "PREFIX_EXPR" { prefix_not[RLENGTH - 2] = 1 }
		kind == "CREATE_POLICY" && up[RLENGTH - 2] == "LITERAL" && token[1] ~ /^(TRUE_KW|FALSE_KW|((DOLLAR_QUOTED|UNICODE_ESC|ESC)_)?STRING|INT_NUMBER)$/ {
			# USING (true), USING (t::boolean), USING (NOT false), in any brackets or casts.
			nots = 0
			for (deep = RLENGTH - 4; up[deep] ~ /^(PAREN_EXPR|CAST_EXPR|PREFIX_EXPR)$/; deep -= 2) {
				if (up[deep] == "PREFIX_EXPR") {
					if (!prefix_not[deep]) break
					nots++
				}
			}
			if (up[deep] ~ /^(USING|WITH_CHECK)_EXPR_CLAUSE$/) {
				# A constant in escapes, E\047\\x74rue\047, hides what it is.
				if (token[1] ~ /ESC_STRING$/ && index($0, "\\")) always = 1
				if (is_true_bool(token[1])) {
					if ((1 + nots) % 2 == 1) always = 1
				} else if (is_false_bool(token[1])) {
					if (nots % 2 == 1) always = 1
				}
			}
		}
		kind ~ /^(CREATE_INDEX|DROP_INDEX)$/ && /^    CONCURRENTLY_KW@/ { concurrent = 1 }
		kind == "REINDEX" && up[RLENGTH - 2] ~ /^REINDEX_TARGET_/ && token[1] == "CONCURRENTLY_KW" { concurrent = 1 }
		reidx_opt_depth && token[1] != "CONCURRENTLY_KW" {
			reidx_val_tokens++
			reidx_val = (reidx_val_tokens == 1 && is_true_bool(token[1])) ? 1 : 0
		}
		kind == "VACUUM" && /^    FULL_KW@/ { full = 1 }
		vac_depth && up[RLENGTH - 2] == "VACUUM_OPTION_NAME" && token[1] == "FULL_KW" { vac_is_full = 1 }
		vac_in_val {
			vac_val_tokens++
			vac_val = (vac_val_tokens == 1 && is_false_bool(token[1])) ? 0 : 1
		}
		repack_opt_depth && up[RLENGTH - 2] == "OPTION_ITEM_KEY" && token[1] == "CONCURRENTLY_KW" { repack_is_conc = 1 }
		repack_in_val {
			repack_val_tokens++
			repack_val = (repack_val_tokens == 1 && is_true_bool(token[1])) ? 1 : 0
		}
		opt_depth {
			if (up[RLENGTH - 2] == "ATTRIBUTE_NAME" && ident() == "security_invoker") {
				opt_is_invoker = 1
				opt_val = opt_mode == "alter_reset" ? "off" : "on"
				opt_val_tokens = 0
			} else if (opt_in_val) {
				opt_val_tokens++
				opt_val = (opt_val_tokens == 1 && is_true_bool(token[1])) ? "on" : "off"
			}
		}
		{ previous = token[1] }
		END {
			leave(0)
			flush()
			while ((getline text <dynamics) > 0) {
				split(text, span, "\t")
				tag = span[3] == "raw" ? "r" : span[3] == "body" ? "b" : ""
				began = tag span[1]
				ended = span[2]
				line = line_at(span[1] + 0)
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
				if (text ~ /^  (WHITESPACE|COMMENT)@/) continue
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
			if (word[1] != "warning:" || !count) {
				print "\t\t\t" $0
				next
			}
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
	LC_ALL=C awk -F '\t' -v file="$1" -v body_file="${2:-}" -v raw_file="${3:-}" -v allowed="$work/allowed" -v used="$work/used" "$text"'
		BEGIN {
			src = slurp(file)
			if (body_file != "") body_src = slurp(body_file)
			if (raw_file != "") raw_src = slurp(raw_file)
			while ((getline text <allowed) > 0) {
				split(text, entry, "\t")
				if (!((entry[3], entry[4]) in at_line)) at_line[entry[3], entry[4]] = entry[1]
			}
		}
		{
			if ($1 ~ /^r/) {
				statement = substr(raw_src, substr($1, 2) + 1, $2 - substr($1, 2))
			} else if ($1 ~ /^b/) {
				statement = substr(body_src, substr($1, 2) + 1, $2 - substr($1, 2))
			} else {
				statement = substr(src, $1 + 1, $2 - $1)
			}
			gsub(/[ \t\r\n]+/, " ", statement)
			gsub(/^ | $/, "", statement)
			sub(/ ?;$/, "", statement)
			if ($2 != "" && ($3, statement) in at_line) print at_line[$3, statement] >>used
			else print substr($0, length($1 $2 $3) + 4)
		}'
}

# sqlite_statements reads a SQLite migration up to its Down section, and prints
# each finding for excuse. squawk reads PostgreSQL alone, so this splits the file
# into SQLite's tokens (sqlite.org/lang_keywords.html, lang_comment.html): what a
# string, a comment or a quoted name holds never reads as a keyword.
sqlite_statements() {
	LC_ALL=C awk -v file="$1" -v m_table="$sqlite_drop_table" \
		-v m_column="$sqlite_drop_column" -v m_all_rows="$all_rows" '
		BEGIN { deep = 0 }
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
		function table(is_temp, resolve_temp, name) {
			explicit_schema = 0
			name = tolower(value[i++])
			if (value[i] == "." && !word[i]) {
				explicit_schema = 1
				name = (name == "main" ? "" : name ".") tolower(value[i + 1])
				i += 2
			} else if (is_temp) {
				name = "temp." name
			} else if (resolve_temp && (("temp." name) in made)) {
				name = "temp." name
			}
			return name
		}
		function flush_pending(d, tbl) {
			if (pending_tbl[d] == "") return
			tbl = pending_tbl[d]
			if (!pending_explicit[d] && (("temp." tbl) in made)) tbl = "temp." tbl
			reads[tbl] = 1
			pending_tbl[d] = ""
			pending_explicit[d] = 0
			saw_dot[d] = 0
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
			if (text == "(" && !keyword && !quoted) {
				# A function call or subquery ends any pending table name.
				pending_tbl[deep] = ""
				pending_explicit[deep] = 0
				saw_dot[deep] = 0
				expect_tbl[deep] = 0
				deep++
				in_from[deep] = expect_tbl[deep] = saw_dot[deep] = pending_explicit[deep] = 0
				pending_tbl[deep] = ""
			} else if (text == ")" && !keyword && !quoted) {
				flush_pending(deep)
				in_from[deep] = expect_tbl[deep] = saw_dot[deep] = pending_explicit[deep] = 0
				pending_tbl[deep] = ""
				if (deep > 0) deep--
			} else {
				if (word[1] == "PRAGMA" && deep == 1 && text !~ /^[(),]$/) pragma_arg = tolower(text)
				if (saw_dot[deep]) {
					pending_tbl[deep] = (pending_tbl[deep] == "main" ? "" : pending_tbl[deep] ".") tolower(text)
					pending_explicit[deep] = 1
					saw_dot[deep] = 0
					flush_pending(deep)
				} else if (pending_tbl[deep] != "" && text == "." && !keyword && !quoted) {
					saw_dot[deep] = 1
				} else {
					flush_pending(deep)
					if (keyword ~ /^(FROM|JOIN)$/) {
						in_from[deep] = 1
						expect_tbl[deep] = 1
					} else if (in_from[deep] && text == "," && !keyword && !quoted) {
						expect_tbl[deep] = 1
					} else if (in_from[deep] && keyword ~ /^(WHERE|GROUP|HAVING|WINDOW|ORDER|LIMIT|UNION|INTERSECT|EXCEPT|VALUES|SET|RETURNING|INTO|SELECT)$/) {
						in_from[deep] = 0
						expect_tbl[deep] = 0
					} else if (in_from[deep] && keyword ~ /^(ON|USING)$/) {
						expect_tbl[deep] = 0
					} else if (expect_tbl[deep] && (quoted || keyword != "")) {
						pending_tbl[deep] = tolower(text)
						pending_explicit[deep] = 0
						expect_tbl[deep] = 0
					}
				}
				if (!deep && text !~ /^[(),]$/) {
					value[++count] = text
					word[count] = keyword
					if (keyword == "TRIGGER" && word[1] == "CREATE" && (count == 2 || word[2] ~ /^TEMP(ORARY)?$/ && count == 3)) trigger = 1
				}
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
		function statement(verb, name, to, source, some, k, is_temp, schema_prefix, pval, off) {
			flush_pending(0)
			verb = 1
			if (word[1] == "WITH") while (verb < count && (word[verb] !~ /^(DELETE|UPDATE|INSERT|REPLACE|SELECT|VALUES)$/ || word[verb + 1] == "AS")) verb++
			i = 2
			if (trigger) {
				# It runs later, on the rows of a write.
			} else if (word[1] == "BEGIN") {
				in_tx = 1
			} else if (word[1] == "SAVEPOINT") {
				# Outside a transaction it begins one, which the RELEASE of the first savepoint commits.
				if (!in_tx) savepoint_tx = in_tx = 1
				savepoint[++savepoints] = tolower(value[2])
			} else if (word[1] == "RELEASE") {
				name = tolower(value[word[2] == "SAVEPOINT" && count > 2 ? 3 : 2])
				for (k = savepoints; k > 0 && savepoint[k] != name; k--) continue
				if (k) savepoints = k - 1
				if (!savepoints && savepoint_tx) in_tx = fk_off_in_tx = defer_fk = savepoint_tx = 0
			} else if (word[1] ~ /^(COMMIT|END)$/ || (word[1] == "ROLLBACK" && word[2] != "TO" && word[3] != "TO")) {
				in_tx = fk_off_in_tx = defer_fk = savepoint_tx = savepoints = 0
			} else if (word[1] == "PRAGMA") {
				if (value[3] == ".") i = 4
				name = tolower(value[i])
				pval = value[i + 1] == "=" ? tolower(value[i + 2]) : pragma_arg
				off = pval !~ /^(on|yes|true|0*[1-9][0-9]*)$/
				if (pval != "") {
					# Inside a transaction foreign_keys does nothing. defer_foreign_keys lasts until it ends.
					if (name == "defer_foreign_keys") defer_fk = !off
					else if (name == "foreign_keys" && !in_tx) fk_off_outside_tx = off
					else if (name == "foreign_keys" && off) fk_off_in_tx = 1
				}
			} else if (word[1] == "CREATE") {
				is_temp = 0
				while (word[i] ~ /^(TEMP|TEMPORARY|VIRTUAL)$/) {
					if (word[i] ~ /^TEMP(ORARY)?$/) is_temp = 1
					i++
				}
				if (word[i++] == "TABLE") {
					some = word[i] == "IF"
					if (some) i += 3
					name = table(is_temp, 0)
					made[name] = ++tables
					fresh[tables] = !some
					for (source in reads) copied[made[name], source] = 1
				}
			} else if (word[verb] ~ /^(INSERT|REPLACE)$/) {
				for (i = verb; i < count && word[i] != "INTO"; i++) continue
				i++
				name = table(0, 1)
				if (name in made) for (source in reads) copied[made[name], source] = 1
			} else if (word[1] == "DROP" && word[2] == "TABLE") {
				i = word[3] == "IF" ? 5 : 3
				name = table(0, 1)
				# One that this migration made held nothing before it.
				if (!(name in made) || !fresh[made[name]]) {
					report("sqlite-drop-table", m_table)
					dropped[findings] = name
					# A deferred check stops no ON DELETE CASCADE or SET NULL: the DROP still changes rows that refer to the table.
					if (fk_off_outside_tx || !(fk_off_in_tx || defer_fk)) {
						for (k = 1; k <= tables; k++) if ((k, name) in copied) copy[findings, k] = 1
					}
				}
				delete made[name]
			} else if (word[1] == "ALTER" && word[2] == "TABLE") {
				i = 3
				name = table(0, 1)
				if (word[i] == "DROP" && word[i + 1] != "CONSTRAINT") report("sqlite-drop-column", m_column)
				if (word[i] == "RENAME" && word[i + 1] == "TO") {
					i += 2
					to = table(0, 0)
					if (index(name, ".") && !index(to, ".")) {
						schema_prefix = substr(name, 1, index(name, "."))
						to = schema_prefix to
					}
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
			split("", in_from)
			split("", expect_tbl)
			split("", pending_tbl)
			split("", pending_explicit)
			split("", saw_dot)
			tokens = count = deep = trigger = closed = ends = 0
			before = last = pragma_arg = ""
		}
		!closing {
			line_text = $0
			if (NR == 1) sub(/^\357\273\277/, "", line_text)
			sub(/^[ \t\r]+/, "", line_text)
			if (line_text ~ /^--/ && index(line_text, "+goose")) {
				ann = line_text
				gsub(/--/, "", ann)
				sub(/\+goose/, "", ann)
				gsub(/^[ \t\r]+|[ \t\r]+$/, "", ann)
				if (toupper(ann) == "DOWN") exit
			}
		}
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
		}' "$2"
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
	# ./ keeps a name that starts with - from reading as an option, and one
	# with = from reading as an awk variable assignment.
	case $file in
	/*) path=$file ;;
	*) path=./$file ;;
	esac
	ignore=$(awk '/squawk-ignore/ { print NR; exit }' "$path")
	if [ -n "$ignore" ]; then
		finding "$file" "$ignore" squawk-ignore "$squawk_ignore"
	fi
	marks=$(annotations "$path")
	notx=${marks% *}
	down=${marks#* }
	drizzle=0
	case $file in
	*/migration.sql) drizzle=1 ;;
	# goose refuses a file with no annotation.
	*) if [ -f "${path%/*}/meta/_journal.json" ] && ! grep -- '^[[:space:]]*--.*+goose' "$path" >/dev/null; then drizzle=1; fi ;;
	esac
	if [ "$drizzle" -eq 1 ]; then
		# Drizzle's migrator reads no goose annotation, and this mark is the kit's.
		notx=$(awk 'NR == 1 { sub(/[ \t\r]+$/, ""); marked = /^-- (coding-kit|squawk): no-transaction$/ } END { print marked + 0 }' "$path")
	fi
	if [ "$down" -gt 0 ]; then
		finding "$file" "$down" no-down "$no_down"
	fi

	squawk --pg-version "$PG_VERSION" --debug parse "$path" >"$work/parse"
	cat "$path" >"$work/file.sql"
	: >"$work/bodies.sql"
	: >"$work/dynamics"
	: >"$work/do_spans"
	: >"$work/concurrent"
	awk -F '\t' -v file="$file" '$2 == file' "$work/entries" >"$work/allowed"
	if grep '^  DO@' "$work/parse" >/dev/null; then
		unwrap "$path" >"$work/file.sql"
		squawk --pg-version "$PG_VERSION" --debug parse "$work/file.sql" >"$work/parse"
	fi
	statements "$file" "$notx" "$down" "$drizzle" "$path" >"$work/findings"
	own=$(excuse "$work/file.sql" "$work/bodies.sql" "$path" <"$work/findings")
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
		if [ -s "$work/concurrent" ]; then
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
		report=$(excuse "$work/file.sql" <"$work/findings")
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
	(cd -- "$(dirname -- "$1")" && printf '%s%s\n' "$(git rev-parse --show-prefix)" "$(basename -- "$1")")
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
		printf '%s\t%s\n' "$file" "$(repo_path "$file")"
	done <"$all_files" >"$work/paths"
	cut -f2 "$work/paths" | sort -u >"$work/current"
	: >"$work/merged"
	: >"$work/latest"
	for dir in "$@"; do
		if ! prefix=$(cd -- "$dir" && git rev-parse --show-prefix 2>/dev/null); then
			echo "error: $dir is outside the repository" >&2
			return 1
		fi
		sql_blobs "$merge_base" "$prefix" >>"$work/merged" || return 1
		sql_blobs "$BASE_REF" "$prefix" >>"$work/latest" || return 1
	done
	sort -u "$work/merged" -o "$work/merged"
	sort -u "$work/latest" -o "$work/latest"
	cut -f1 "$work/merged" | sort -u >"$work/merged_paths"

	cut -f1 "$work/merged" "$work/latest" | sort -u >"$work/known"
	awk -F '\t' -v known="$work/known" '
		BEGIN { while ((getline name <known) > 0) merged[name] = 1 }
		!($2 in merged) { print $1 }' "$work/paths" >"$work/pending"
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
		elif [ "$(git hash-object -- "$top/$merged")" != "$hash" ]; then
			echo "$merged: modified, but $BASE_REF already has it; put the change in a new migration" >&2
			failed=1
		fi
	done <"$work/merged"

	while IFS='	' read -r latest hash; do
		if grep -Fxe "$latest" "$work/merged_paths" >/dev/null; then
			continue
		elif grep -Fxe "$latest" "$work/current" >/dev/null && [ "$(git hash-object -- "$top/$latest")" != "$hash" ]; then
			echo "$latest: modified, but $BASE_REF already has it; put the change in a new migration" >&2
			failed=1
		fi
	done <"$work/latest"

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

# held prints what depends on the other new migrations: each VALIDATE CONSTRAINT
# that runs while its transaction holds a lock that others wait for, and each
# ALTER TABLE that reads or writes all of a table that was there before. Its
# file comes first, then 1 when it is a finding, and then the line for excuse.
#
# goose runs each file in a transaction of its own (provider_run.go,
# runIndividually, at v3.30.2), and Drizzle all that the database does not have
# yet in one (up-migrations/pg-program.js at 1.0.0-rc.6, pg-core/dialect.js at
# 0.45.4): what BASE_REF does not have may come with one deploy. A table that
# this deploy makes has no reader yet, but production has those of a baseline.
# What BASE_REF has did run, and is no finding. Nor is it known what it ran
# beside, so an exception for it stays good. With no history each file is alone.
#
# A file with a statement that no transaction takes is for transaction and
# drizzle-transaction to report.
held() {
	known=0
	if [ -f "$work/pending" ]; then
		known=1
	else
		: >"$work/pending"
	fi
	folds=0
	if [ -s "$work/folded" ]; then
		folds=1
	fi
	LC_ALL=C awk -F '\t' -v pending_file="$work/pending" -v known="$known" -v folds="$folds" \
		-v m_validate="$validate_under_lock" -v m_scan="$locks_whole_table" '
		function found(is, rule, message) {
			if (is && (!known || $1 in pending)) is = 1
			else if (known && $1 in pending) return
			else is = 0
			printf "%s\t%s\t%s\t%s\t%s\t%s:%d: %s: %s\n", $1, is, $6, $7, rule, $1, $3, rule, message
		}
		BEGIN { while ((getline name <pending_file) > 0) pending[name] = 1 }
		NR == FNR {
			if ($4 == "outside") outside[$1] = 1
			next
		}
		{
			folder = $1
			sub(/\/migration\.sql$/, "", folder)
			sub(/[^\/]*$/, "", folder)
			run = $2 && $1 in pending ? folder : $1
			deploy = !folds && $1 in pending ? folder : $1
		}
		$4 == "made" { made[deploy, $5] = 1 }
		$4 == "unmade" { delete made[deploy, $5] }
		$4 == "scan" && $5 !~ /^pg_temp\./ { found(!((deploy, $5) in made), "locks-whole-table", m_scan) }
		$1 in outside { next }
		$4 == "begin" { delete ended[run] }
		$4 == "end" {
			ended[run] = 1
			delete lock[run]
		}
		(deploy, $5) in made || $5 ~ /^pg_temp\./ { next }
		$4 == "lock" && !(run in ended) && !(run in lock) {
			name = $5
			sub(/^public\./, "", name)
			lock[run] = $1 ":" $3 " locks " name ", and "
		}
		$4 == "validate" { found(run in lock, "validate-under-lock", (run in lock ? lock[run] : "") m_validate) }' "$work/events" "$work/events"
}

held >"$work/held"
cut -f1 "$work/held" | sort -u >"$work/held_files"
while IFS= read -r file; do
	case $file in
	/*) path=$file ;;
	*) path=./$file ;;
	esac
	awk -F '\t' -v file="$file" '$2 == file' "$work/entries" >"$work/allowed"
	awk -F '\t' -v file="$file" '$1 == file && !$2' "$work/held" | cut -f3- | excuse "$path" >/dev/null
	own=$(awk -F '\t' -v file="$file" '$1 == file && $2' "$work/held" | cut -f3- | excuse "$path")
	if [ -n "$own" ]; then
		printf '%s\n' "$own"
		failed=1
	fi
done <"$work/held_files"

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
		sqlite_statements "$file" "$path" >"$work/findings"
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
