#!/bin/sh
# Refreshes testdata/rules/rustc.txt and testdata/rules/clippy.txt from the
# installed pinned Rust 1.101.0 toolchain.
#
#   sh kits/rust/rules.sh
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
out="$here/testdata/rules"
mkdir -p "$out"

rustc -W help | awk '
	/^Lint checks provided by rustc:/ { sec = 1; next }
	/^Lint groups provided by rustc:/ { sec = 0; next }
	sec && /^[[:space:]]+[a-z0-9_-]+[[:space:]]+(allow|warn|deny|forbid)[[:space:]]/ {
		name = $1
		if (name == "----") next
		gsub("-", "_", name)
		print name " " $2
	}
' | LC_ALL=C sort -u >"$out/rustc.txt"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/src"
cat >"$work/Cargo.toml" <<'EOF'
[package]
name = "probe"
version = "0.1.0"
edition = "2024"
EOF
printf 'fn main() {}\n' >"$work/src/main.rs"

(
	cd "$work"
	cargo clippy -- -W help 2>/dev/null
) | awk '
	/^Lint checks loaded by this crate:/ { sec = 1; next }
	/^Lint groups loaded by this crate:/ { sec = 2; next }
	sec == 1 && /^[[:space:]]+clippy::[a-z0-9_-]+[[:space:]]+(allow|warn|deny|forbid)[[:space:]]/ {
		name = $1
		sub(/^clippy::/, "", name)
		gsub("-", "_", name)
		def[name] = $2
	}
	sec == 2 && /^[[:space:]]+clippy::(correctness|suspicious|complexity|perf|style|pedantic|restriction|nursery|cargo)[[:space:]]/ {
		group = $1
		sub(/^clippy::/, "", group)
		$1 = ""
		n = split($0, items, ",")
		for (i = 1; i <= n; i++) {
			gsub(/^[[:space:]]+|[[:space:]]+$/, "", items[i])
			sub(/^clippy::/, "", items[i])
			gsub("-", "_", items[i])
			if (items[i] != "") cat[items[i]] = group
		}
	}
	END {
		for (name in def) {
			print name " " cat[name] " " def[name]
		}
	}
' | LC_ALL=C sort -u >"$out/clippy.txt"

echo "wrote $(wc -l <"$out/rustc.txt" | tr -d ' ') rustc lints and $(wc -l <"$out/clippy.txt" | tr -d ' ') clippy lints"
