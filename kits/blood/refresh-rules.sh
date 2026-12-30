#!/bin/sh
# Writes testdata/lint-rules.txt: every rule of `blood lint`, with its severity, from the source of
# the version that decisions.yaml names. Run it after the version moves, then decide each rule that
# `blood test` names as new or gone. blood prints no list of its rules itself.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
version="$(sed -n 's/^blood: //p' "$here/decisions.yaml")"
url="https://raw.githubusercontent.com/anomalyco/blood/v$version/compiler/lint/types.blood"

# RuleMeta { rule: RuleId.UnusedLocal, ..., severity: Severity.Warning } (or leading-dot `.BareInterpAccess` / `.Warning`) -> unused_local warning
rules="$(curl --fail --silent --show-error --location --max-time 60 "$url" |
	sed -En 's/^ *RuleMeta \{ rule: (RuleId)?\.([A-Za-z0-9]+),.*severity: (Severity)?\.([A-Za-z]+).*/\2 \4/p' |
	sed 's/\([A-Z]\)/_\1/g; s/^_//; s/ _/ /' | tr '[:upper:]' '[:lower:]' | sort)"
[ -n "$rules" ] || {
	echo "refresh-rules.sh: found no rule in $url" >&2
	exit 1
}
printf '# blood %s\n%s\n' "$version" "$rules" >"$here/testdata/lint-rules.txt"
echo "refresh-rules.sh: wrote $here/testdata/lint-rules.txt"
