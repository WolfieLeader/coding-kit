#!/bin/sh
# Writes the lists of zizmor's audits and actionlint's checks at their pinned releases into
# testdata/. The tests fail when a name there has no decision in decisions.yaml, or a decision names
# one that is not there, so a new release cannot bring a check nobody decided.
#
#   sh kits/github-actions/rules.sh   (needs curl, tar and the pinned actionlint on PATH)
#
# zizmor has no command that lists its audits: the list is the name each audit reports its findings
# under, the second argument of audit_meta! in crates/zizmor/src/audit/*.rs (mod.rs holds the macro
# and an example). actionlint lists its checks itself through allKinds in a -format template; it
# registers pyflakes only when given a pyflakes command, so it is given true.
set -eu

zizmor=v1.34.0
actionlint=1.7.12

kit=$(cd "$(dirname "$0")" && pwd)
out="$kit/testdata"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

curl -fsSL "https://codeload.github.com/zizmorcore/zizmor/tar.gz/refs/tags/$zizmor" | tar -xz -C "$work"
for file in "$work"/zizmor-*/crates/zizmor/src/audit/*.rs; do
	[ "$(basename "$file")" = mod.rs ] && continue
	printf '%s\n' "$(tr -d '\n' <"$file" | sed -n 's/.*audit_meta!( *[A-Za-z]*, *"\([a-z-]*\)".*/\1/p')"
done | grep -v '^$' | sort >"$out/zizmor-audits.txt"

if [ "$(actionlint -version | head -n 1)" != "$actionlint" ]; then
	echo "actionlint is not $actionlint" >&2
	exit 1
fi
mkdir -p "$work/.github/workflows"
printf 'on: push\njobs:\n  a:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: "true"\n' >"$work/.github/workflows/a.yml"
(cd "$work" && actionlint -pyflakes=true -format '{{range allKinds}}{{println .Name}}{{end}}' .github/workflows/a.yml >kinds.txt)
sort "$work/kinds.txt" >"$out/actionlint-checks.txt"

wc -l "$out/zizmor-audits.txt" "$out/actionlint-checks.txt"
