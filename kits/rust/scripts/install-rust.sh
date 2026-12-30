#!/bin/sh
# Installs the Rust release this kit is tested with, checked against its pinned SHA-256 before
# anything is installed. Copy into your repository, for example as scripts/install-rust.sh.
#
#   sh scripts/install-rust.sh                      into $HOME/.local
#   PREFIX=/usr/local sh scripts/install-rust.sh
#
# Uses the official standalone Rust tarball from static.rust-lang.org (rustc, cargo, clippy,
# rustfmt, rust-std, and llvm-tools-preview), installed into $PREFIX/rust-<version> with symlinks
# in $PREFIX/bin. It installs again when one of the tools is missing. Hashes are from https://static.rust-lang.org/dist/channel-rust-1.101.0.toml.
set -eu

version=1.101.0
dist_date=2026-12-24
prefix="${PREFIX:-$HOME/.local}"

case "$(uname -sm)" in
'Linux x86_64')
	target_triple=x86_64-unknown-linux-gnu
	sum=1b475e3379079ae73240afe6dac0bef2c2319a8d999cd5a8f7eea708b59168fd
	;;
'Linux aarch64' | 'Linux arm64')
	target_triple=aarch64-unknown-linux-gnu
	sum=d0f91aacd377d8f16d4b8eb6bb22e82bba763ac55764bcce113c94c10704e4f7
	;;
'Darwin arm64')
	target_triple=aarch64-apple-darwin
	sum=14542a187258f8635fb61a0b37efed2df5b02026fe1fa09f35be7e2187c694b4
	;;
'Darwin x86_64')
	target_triple=x86_64-apple-darwin
	sum=3da994617efc98c3c440257e1791ef0cce94c7eac314d5e6bdadcaa8baa1be49
	;;
*)
	echo "install-rust.sh: Rust $version has no pinned tarball for $(uname -sm)" >&2
	exit 2
	;;
esac

mkdir -p "$prefix/bin"
# The links need the full path: $prefix/bin can be a link to a folder elsewhere.
prefix="$(CDPATH='' cd -- "$prefix" && pwd)"
target="$prefix/rust-$version"

is_complete() {
	for bin in rustc cargo clippy-driver cargo-clippy rustfmt cargo-fmt rustdoc; do
		[ -x "$target/bin/$bin" ] || return 1
	done
}

if ! is_complete; then
	work="$(mktemp -d "$prefix/.rust-install.XXXXXX")"
	trap 'rm -rf "$work"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM

	archive="rust-$version-$target_triple.tar.gz"
	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 600 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$work/$archive" \
		"https://static.rust-lang.org/dist/$dist_date/$archive"

	# Both put a backslash before the hash when the file's path has one.
	got="$(cd "$work" && { shasum -a 256 "$archive" 2>/dev/null || sha256sum "$archive"; })"
	if [ "${got%% *}" != "$sum" ]; then
		echo "install-rust.sh: Rust $version: the download does not match its pinned sha256" >&2
		exit 1
	fi

	tar --no-same-owner -xzf "$work/$archive" -C "$work"
	stage="$work/stage.$$"
	mkdir -p "$stage"
	sh "$work/rust-$version-$target_triple/install.sh" \
		--prefix="$stage" \
		--components=rustc,cargo,clippy-preview,rustfmt-preview,rust-std-"$target_triple",llvm-tools-preview \
		--disable-ldconfig

	# Another run may install the same release now. Then mv puts this copy inside that one, and it can go.
	is_complete || rm -rf "$target"
	mv "$stage" "$target"
	rm -rf "$target/stage.$$"
fi

for bin in rustc cargo clippy-driver cargo-clippy rustfmt cargo-fmt rustdoc; do
	if [ -x "$target/bin/$bin" ]; then
		ln -sf "$target/bin/$bin" "$prefix/bin/$bin"
	fi
done
"$prefix/bin/rustc" --version
# cargo looks for its clippy subcommand on PATH, which may not have $prefix/bin yet.
PATH="$prefix/bin:$PATH" "$prefix/bin/cargo" clippy --version
