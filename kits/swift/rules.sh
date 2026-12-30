#!/bin/sh
# Refresh kits/swift/testdata/rules/swiftlint.txt from the installed SwiftLint binary.
# Run after updating the swiftlint pin in kits/swift/decisions.yaml.
set -eu

script_dir="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
swiftlint_bin="${SWIFTLINT:-swiftlint}"

if ! command -v "$swiftlint_bin" >/dev/null 2>&1; then
	echo "rules.sh: swiftlint not found (set SWIFTLINT=/path/to/swiftlint)" >&2
	exit 2
fi

out="$script_dir/testdata/rules/swiftlint.txt"
mkdir -p "$(dirname -- "$out")"

"$swiftlint_bin" rules | awk -F'|' '
	/^\|/ {
		id = $2; gsub(/^[ \t]+|[ \t]+$/, "", id)
		if (id == "" || id == "identifier") next
		opt = $3; gsub(/^[ \t]+|[ \t]+$/, "", opt)
		cor = $4; gsub(/^[ \t]+|[ \t]+$/, "", cor)
		ena = $5; gsub(/^[ \t]+|[ \t]+$/, "", ena)
		knd = $6; gsub(/^[ \t]+|[ \t]+$/, "", knd)
		ana = $7; gsub(/^[ \t]+|[ \t]+$/, "", ana)
		sk  = $8; gsub(/^[ \t]+|[ \t]+$/, "", sk)
		printf "%s %s %s %s %s %s %s\n", id, opt, cor, ena, knd, ana, sk
	}
' | LC_ALL=C sort >"$out"

echo "Wrote $(wc -l <"$out" | tr -d ' ') SwiftLint rules to $out"
