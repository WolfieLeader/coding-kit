#!/bin/sh
# Writes the rules that Ruff and ty have at the releases this kit pins into testdata/rules/: one rule
# a line, sorted. ruff.txt holds the code (the name, for a rule without one), the name and the state
# in Ruff, and ty.txt the name and ty's own level. The tests compare both lists with the installed
# tools and with ruff.yaml and ty.yaml, so a new release cannot bring a rule that nobody decided.
#
#   sh kits/python/rules.sh   (needs ruff, ty and jq)
set -eu

kit=$(cd "$(dirname "$0")" && pwd)
out="$kit/testdata/rules"
mkdir -p "$out"

for tool in ruff ty; do
	want=$(sed -n "s/^$tool: \"\(.*\)\"\$/\1/p" "$kit/decisions.yaml")
	have=$("$tool" --version | cut -d ' ' -f 2)
	if [ "$have" != "$want" ]; then
		echo "rules.sh: $tool is $have, and decisions.yaml pins $want" >&2
		exit 1
	fi
done

ruff rule --all --output-format json |
	jq -r '.[] | [.code // .name, .name, (.status | keys[0] | ascii_downcase)] | join(" ")' | LC_ALL=C sort >"$out/ruff.txt"
ty explain rule --output-format json |
	jq -r '.[] | [.name, .default_level] | join(" ")' | LC_ALL=C sort >"$out/ty.txt"

wc -l "$out"/*.txt
