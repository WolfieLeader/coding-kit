#!/bin/sh
# Installs the tools of tools.tsv on Ubuntu (amd64 or arm64), each at its pinned release and
# checked against its pinned sha256 before anything is installed.
#
#   sh kits/repo/tools/ubuntu.sh            installs into /usr/local (run as root)
#   PREFIX="$HOME/.local" sh kits/repo/tools/ubuntu.sh
#
# It needs curl, tar, unzip and sha256sum, and installs nothing else.
set -eu

prefix="${PREFIX:-/usr/local}"
list="$(dirname "$0")/tools.tsv"

for need in curl tar unzip sha256sum; do
	if ! command -v "$need" >/dev/null 2>&1; then
		echo "ubuntu.sh: $need is missing: install it first (apt-get install -y curl tar unzip coreutils)" >&2
		exit 2
	fi
done

case "$(uname -m)" in
x86_64) arch=amd64 ;;
aarch64 | arm64) arch=arm64 ;;
*)
	echo "ubuntu.sh: unsupported architecture $(uname -m)" >&2
	exit 2
	;;
esac

work="$(mktemp -d)"
stage=""
trap 'rm -rf "$work"; [ -z "$stage" ] || rm -rf "$stage"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -p "$prefix/bin"
# The links in bin name absolute paths, which also work when bin is itself a link to another folder.
prefix="$(cd "$prefix" >/dev/null && pwd)"

stamp_file="$prefix/.tools-sha256"
want_stamp="$(printf '%s\n' "$arch" | cat - "$list" | sha256sum | cut -d' ' -f1)"
if [ -f "$stamp_file" ] && [ "$(cat "$stamp_file")" = "$want_stamp" ] && [ -x "$prefix/bin/go" ]; then
	echo "ubuntu.sh: tools cache hit ($arch)"
	exit 0
fi

tab="$(printf '\t')"
installed=0

while IFS="$tab" read -r name version for_arch url sum member; do
	case "$name" in '' | '#'*) continue ;; esac
	[ "$for_arch" = "$arch" ] || continue

	file="$work/$name.download"
	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 120 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$file" "$url"

	if ! printf '%s  %s\n' "$sum" "$file" | sha256sum --check --status; then
		echo "ubuntu.sh: $name $version: the download does not match its pinned sha256" >&2
		exit 1
	fi

	if [ "$name" = go ]; then
		# The Go release is a tree, not one binary: stage under $prefix and move atomically.
		stage="$(mktemp -d "$prefix/.go-install.XXXXXX")"
		tar --no-same-owner -xzf "$file" -C "$stage"
		rm -rf "$prefix/go"
		mv "$stage/go" "$prefix/go"
		rmdir "$stage"
		stage=""
		ln -sf "$prefix/go/bin/go" "$prefix/bin/go"
		ln -sf "$prefix/go/bin/gofmt" "$prefix/bin/gofmt"
	elif [ "$name" = pnpm ]; then
		# pnpm's binary loads the dist folder beside it: stage under $prefix and move atomically.
		stage="$(mktemp -d "$prefix/.pnpm-install.XXXXXX")"
		tar --no-same-owner -xzf "$file" -C "$stage"
		chmod 0755 "$stage"
		rm -rf "$prefix/pnpm"
		mv "$stage" "$prefix/pnpm"
		stage=""
		ln -sf "$prefix/pnpm/pnpm" "$prefix/bin/pnpm"
	else
		bin="$(basename "${member:-$name}")"
		case "$url" in
		*.tar.gz) tar --no-same-owner -xzf "$file" -C "$work" "$member" && mv "$work/$member" "$work/$bin.new" ;;
		*.zip) unzip -q -o "$file" "$member" -d "$work" && mv "$work/$member" "$work/$bin.new" ;;
		*) mv "$file" "$work/$bin.new" ;;
		esac
		install -m 0755 "$work/$bin.new" "$prefix/bin/$bin"
	fi

	echo "$name $version"
	installed=$((installed + 1))
done <"$list"

if [ "$installed" -eq 0 ]; then
	echo "ubuntu.sh: nothing in $list is for $arch" >&2
	exit 1
fi
printf '%s\n' "$want_stamp" >"$stamp_file"
