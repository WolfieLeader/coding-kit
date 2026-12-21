#!/bin/sh
# Writes the rule lists of the tools the Docker kit runs, at their pinned releases, into testdata/rules/.
# The tests fail when a rule there has no decision, or a decision names a rule that is not there, so a
# new release cannot bring a rule nobody decided.
#
#   sh kits/docker/rules.sh   (needs curl, tar, awk and go)
#
# hadolint has no command that lists its rules: the list is the DL modules src/Hadolint/Process.hs
# imports, and DL1000, the code its formatters give a file it cannot parse. ShellCheck has none
# either: the list is every code its checks and its parser report. The hadolint release binaries
# link ShellCheck 0.12.0 (`strings hadolint-linux-arm64` prints ShellCheck-0.12.0). BuildKit's
# checks are the rules of frontend/dockerfile/linter/ruleset.go in the module go.mod pins.
set -eu

hadolint=v2.17.0
shellcheck=v0.12.0

kit=$(cd "$(dirname "$0")" && pwd)
out="$kit/testdata/rules"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out"

curl -fsSL "https://raw.githubusercontent.com/hadolint/hadolint/$hadolint/src/Hadolint/Process.hs" >"$work/Process.hs"
curl -fsSL "https://raw.githubusercontent.com/hadolint/hadolint/$hadolint/src/Hadolint/Formatter/Json.hs" >"$work/Json.hs"
{
	grep -o '"DL1000"' "$work/Json.hs" | tr -d '"'
	sed -n 's/^import qualified Hadolint\.Rule\.\(DL[0-9]*\)$/\1/p' "$work/Process.hs"
} | sort -u >"$out/hadolint.txt"

curl -fsSL "https://codeload.github.com/koalaman/shellcheck/tar.gz/refs/tags/$shellcheck" | tar -xz -C "$work"
src=$(find "$work" -maxdepth 1 -type d -name 'shellcheck-*')
# Every number from 1000 to 3999 in the code, outside comments, string literals and the property
# tests: the codes are the numbers the checks pass. 1000 is a loop bound in ASTLib.hs.
for file in "$src"/src/ShellCheck/*.hs "$src"/src/ShellCheck/Checks/*.hs; do
	awk '/^prop_/ { next } /^ *--/ { next } { gsub(/"([^"\\]|\\.)*"/, "\"\""); sub(/--.*/, ""); print }' "$file"
done | grep -v 'Copyright' | grep -oE '\b[1-3][0-9]{3}\b' | grep -vx 1000 | sort -u >"$out/shellcheck.txt"
# The optional checks: they run only when a run names them, and hadolint names none.
sed -n 's/.*cdId = \[\([0-9, ]*\)\].*/\1/p' "$src/src/ShellCheck/Analytics.hs" | tr -c '0-9' '\n' | grep -v '^$' | sort -u >"$out/shellcheck-optional.txt"

buildkit=$(cd "$kit" && go list -m -f '{{.Dir}}' github.com/moby/buildkit)
awk '/^\tRule[A-Za-z]* = LinterRule/ { rule = "" } /Name: *"/ { match($0, /"[^"]*"/); rule = substr($0, RSTART + 1, RLENGTH - 2) } /Experimental: *true/ { print rule " experimental"; rule = "" } /^\t}$/ { if (rule != "") print rule; rule = "" }' \
	"$buildkit/frontend/dockerfile/linter/ruleset.go" | sort -u >"$out/buildkit.txt"

wc -l "$out"/*.txt
