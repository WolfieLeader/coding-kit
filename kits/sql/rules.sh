#!/bin/sh
# Writes the rules squawk has at its pinned release into testdata/rules/squawk.txt: one rule a line,
# the name squawk reports, then "opt-in" for a rule that runs only when a configuration names it.
# The tests fail when a rule there has no decision in squawk.yaml, or a decision names a rule that is
# not there, so a new release cannot bring a rule nobody decided.
#
#   sh kits/sql/rules.sh   (needs curl and awk)
#
# squawk prints no rule list. The names are the arms of `impl fmt::Display for Rule`, and the opt-in
# rules the arms of `Rule::is_opt_in`, in crates/squawk_linter/src/lib.rs at the tag.
set -eu

squawk=v2.76.0

kit=$(cd "$(dirname "$0")" && pwd)
out="$kit/testdata/rules"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out"

curl -fsSL "https://raw.githubusercontent.com/sbdchd/squawk/$squawk/crates/squawk_linter/src/lib.rs" >"$work/lib.rs"

awk '
	/pub fn is_opt_in/ { optin = 1 }
	optin && /^    }/ { optin = 0 }
	optin { while (match($0, /Rule::[A-Za-z]+/)) { opt[substr($0, RSTART + 6, RLENGTH - 6)] = 1; $0 = substr($0, RSTART + RLENGTH) } }
	/impl fmt::Display for Rule/ { display = 1 }
	display && /^}/ { display = 0 }
	display && /Rule::[A-Za-z]+ => \{$/ { match($0, /Rule::[A-Za-z]+/); pending = substr($0, RSTART + 6, RLENGTH - 6); next }
	display && pending != "" && /"/ { match($0, /"[^"]*"/); name[pending] = substr($0, RSTART + 1, RLENGTH - 2); pending = ""; next }
	display && /Rule::[A-Za-z]+ => "/ {
		match($0, /Rule::[A-Za-z]+/); variant = substr($0, RSTART + 6, RLENGTH - 6)
		match($0, /"[^"]*"/); name[variant] = substr($0, RSTART + 1, RLENGTH - 2)
	}
	END { for (v in name) print name[v] (v in opt ? " opt-in" : "") }
' "$work/lib.rs" | sort >"$out/squawk.txt"

wc -l "$out/squawk.txt"
