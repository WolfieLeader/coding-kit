#!/bin/sh
# Checks the two tool lists.
#
#   sh kits/repo/tools/check.sh             the lists agree with each other and with the kits' pins
#   sh kits/repo/tools/check.sh installed   every tool is on PATH and answers
#   sh kits/repo/tools/check.sh installed <folder>   and is the one in that folder
set -eu

here="$(dirname "$0")"
root="$here/../../.."
tab="$(printf '\t')"
bad=0
tmp=""

trap '[ -z "$tmp" ] || rm -f "$tmp"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
	echo "check.sh: $*" >&2
	bad=1
}

is_sha256() {
	printf '%s\n' "$1" | LC_ALL=C grep -Eq '^[0-9a-f]{64}$'
}

rows() { grep -v -e '^#' -e '^$' "$here/tools.tsv"; }

names="$(rows | cut -f1 | sort -u)"

if [ "${1:-}" = installed ]; then
	for name in $names; do
		bin="$name"
		[ "$name" = delve ] && bin=dlv
		[ "$name" = ripgrep ] && bin=rg
		[ "$name" = typos-cli ] && bin=typos
		[ "$name" = opentofu ] && bin=tofu

		# A TFLint ruleset is a plugin: it runs only under TFLint, and answers nothing.
		case "$name" in
		tflint-ruleset-*)
			command -v "$bin" >/dev/null 2>&1 || fail "$bin is not installed"
			[ -z "${2:-}" ] || [ "$(command -v "$bin")" = "$2/$bin" ] || fail "$bin runs from $(command -v "$bin"), not from $2"
			continue
			;;
		esac

		# Most tools answer --version; go answers version. kubeconform answers
		# -v alone (pkg/config/config.go:102 at v0.8.0) and reads any other word
		# as a file to validate. cargo-llvm-cov expects its cargo subcommand name first.
		ok=0
		if [ "$name" = kubeconform ]; then
			"$bin" -v >/dev/null 2>&1 && ok=1
		elif [ "$name" = cargo-llvm-cov ]; then
			"$bin" llvm-cov --version >/dev/null 2>&1 && ok=1
		elif "$bin" --version >/dev/null 2>&1 || "$bin" version >/dev/null 2>&1; then
			ok=1
		fi

		if [ "$ok" = 0 ]; then
			fail "$bin is not installed or does not run"
		elif [ -n "${2:-}" ] && [ "$(command -v "$bin")" != "$2/$bin" ]; then
			fail "$bin runs from $(command -v "$bin"), not from $2"
		fi
	done

	exit "$bad"
fi

brewed="$(sed -n -e 's/^brew "\(.*\)"$/\1/p' -e 's/^# direct: \(.*\)$/\1/p' "$here/Brewfile" | sort -u)"
if [ "$names" != "$brewed" ]; then
	fail "Brewfile and tools.tsv name different tools:"
	tmp="$(mktemp)"
	printf '%s\n' "$names" >"$tmp"
	printf '%s\n' "$brewed" | diff "$tmp" - >&2 || true
	rm -f "$tmp"
	tmp=""
fi

for name in $names; do
	for arch in amd64 arm64; do
		found="$(rows | awk -F "$tab" -v n="$name" -v a="$arch" '$1 == n && $3 == a' | wc -l | tr -d ' ')"
		[ "$found" = 1 ] || fail "$name has $found rows for $arch, want 1"
	done
done

rows | while IFS="$tab" read -r name version _arch url sum _member; do
	case "$url" in https://*) ;; *) echo "check.sh: $name $version: the URL is not https" >&2 && exit 1 ;; esac
	is_sha256 "$sum" || { echo "check.sh: $name $version: the sha256 is not 64 lowercase hex characters" >&2 && exit 1; }
done || bad=1

# The Go kit pins the same Go release and the same golangci-lint.
kit="$root/kits/go/decisions.yaml"
go_release="$(sed -n 's/^go: "\(.*\)"$/\1/p' "$kit")"
lint="$(sed -n 's/^golangci-lint: \(.*\)$/\1/p' "$kit")"

rows | awk -F "$tab" '$1 == "go" { print $2 }' | sort -u | grep -q "^go$go_release\.[0-9][0-9]*$" ||
	fail "tools.tsv does not pin a Go $go_release release, which kits/go/decisions.yaml targets"
[ "$(rows | awk -F "$tab" '$1 == "golangci-lint" { print $2 }' | sort -u)" = "$lint" ] ||
	fail "tools.tsv does not pin golangci-lint $lint, which kits/go/decisions.yaml pins"

# The Python kit pins the same uv, Ruff and ty.
for name in uv ruff ty; do
	want="$(sed -n "s/^$name: \"\(.*\)\"\$/\1/p" "$root/kits/python/decisions.yaml")"
	[ "$(rows | awk -F "$tab" -v n="$name" '$1 == n { print $2 }' | sort -u)" = "$want" ] ||
		fail "tools.tsv does not pin $name $want, which kits/python/decisions.yaml pins"
done

# The root workspace pins the same Node.js (.node-version) and pnpm (package.json packageManager).
want_node="v$(tr -d '[:space:]' <"$root/.node-version")"
[ "$(rows | awk -F "$tab" '$1 == "node" { print $2 }' | sort -u)" = "$want_node" ] ||
	fail "tools.tsv does not pin node $want_node, which .node-version pins"
want_pnpm="v$(sed -n 's/.*"packageManager": "pnpm@\([^"]*\)".*/\1/p' "$root/package.json")"
[ "$(rows | awk -F "$tab" '$1 == "pnpm" { print $2 }' | sort -u)" = "$want_pnpm" ] ||
	fail "tools.tsv does not pin pnpm $want_pnpm, which package.json pins"

# macos.sh installs each direct tool at the release tools.tsv pins, once per architecture,
# and every direct entry uses an https:// URL and a 64-character lowercase hex sha256.
direct="$(sed -n 's/^# direct: \(.*\)$/\1/p' "$here/Brewfile")"
while read -r name; do
	version="$(rows | awk -F "$tab" -v n="$name" '$1 == n { print $2 }' | sort -u)"
	found="$(grep -c "^	direct $name $version " "$here/macos.sh" || true)"
	[ "$found" = 2 ] || fail "macos.sh installs $name $version $found times, want 2: once per architecture"
done <<EOF
$direct
EOF
LC_ALL=C awk '
	/^[a-zA-Z_][a-zA-Z0-9_]*=[^[:space:]]+$/ {
		eq = index($0, "=")
		key = substr($0, 1, eq - 1)
		val = substr($0, eq + 1)
		gsub(/^["'\'']|["'\'']$/, "", val)
		vars[key] = val
		next
	}
	/^[[:space:]]+direct[[:space:]]+/ {
		count++
		name = $2
		ver = $3
		url = $4
		sum = $5
		gsub(/^["'\'']|["'\'']$/, "", url)
		gsub(/^["'\'']|["'\'']$/, "", sum)
		if (match(url, /^\$[a-zA-Z_][a-zA-Z0-9_]*/)) {
			v = substr(url, 2, RLENGTH - 1)
			if (v in vars) {
				url = vars[v] substr(url, RLENGTH + 1)
			}
		}
		if (url !~ /^https:\/\//) {
			printf "check.sh: macos.sh %s %s: the URL is not https: %s\n", name, ver, url > "/dev/stderr"
			err = 1
		}
		if (length(sum) != 64 || sum !~ /^[0-9a-f]+$/) {
			printf "check.sh: macos.sh %s %s: the sha256 is not 64 lowercase hex characters\n", name, ver > "/dev/stderr"
			err = 1
		}
	}
	END {
		if (count == 0) {
			print "check.sh: macos.sh has no direct entries" > "/dev/stderr"
			err = 1
		}
		exit err
	}
' "$here/macos.sh" || bad=1
[ "$(sed -n 's/^squawk: \(.*\)$/\1/p' "$root/kits/sql/squawk.yaml")" = "$(rows | awk -F "$tab" '$1 == "squawk" { print $2 }' | sort -u)" ] ||
	fail "kits/sql/squawk.yaml does not decide the rules of the squawk release tools.tsv pins"

# The Rust kit pins the same Cargo companion tools as tools.tsv.
rust_kit="$root/kits/rust/decisions.yaml"
for tool in cargo-deny cargo-nextest cargo-llvm-cov cargo-machete; do
	want_rust_tool="$(sed -n "s/^$tool: \"\(.*\)\"\$/\1/p" "$rust_kit")"
	[ "$(rows | awk -F "$tab" -v n="$tool" '$1 == n { print $2 }' | sort -u)" = "$want_rust_tool" ] ||
		fail "tools.tsv does not pin $tool $want_rust_tool, which kits/rust/decisions.yaml pins"
done

exit "$bad"
