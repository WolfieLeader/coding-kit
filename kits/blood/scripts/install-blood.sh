#!/bin/sh
# Installs the Blood release this kit is tested with, checked against its pinned SHA-256 before
# anything is installed. Copy into your repository, for example as scripts/install-blood.sh.
#
#   sh scripts/install-blood.sh                      into $HOME/.local
#   PREFIX=/usr/local sh scripts/install-blood.sh
#
# A release is a folder of about 220 MB: the compiler and its standard library. It goes to
# $PREFIX/blood-<version>, with a link in $PREFIX/bin. `blood test` and `blood build` also need
# Clang; `blood check`, `blood lint` and `blood test --engine vm` don't.
set -eu

version=0.0.23
prefix="${PREFIX:-$HOME/.local}"

case "$(uname -sm)" in
'Linux x86_64')
	platform=linux-x86_64
	sum=22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a
	;;
'Linux aarch64' | 'Linux arm64')
	platform=linux-arm64
	sum=d91624e00ac7560d213b17b6e0e44bd147710971a15a4fbd6985bf6efb506d7e
	;;
'Darwin arm64')
	platform=macos-arm64
	sum=f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355
	;;
*)
	echo "install-blood.sh: Blood $version has no build for $(uname -sm)" >&2
	exit 2
	;;
esac

target="$prefix/blood-$version"
if [ ! -x "$target/blood" ]; then
	# Beside the target, so that the last step is a rename and never half a copy.
	mkdir -p "$prefix"
	work="$(mktemp -d "$prefix/.blood-install.XXXXXX")"
	trap 'rm -rf "$work"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM
	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 300 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$work/blood.tar.gz" \
		"https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-$platform.tar.gz"

	got="$(shasum -a 256 "$work/blood.tar.gz" 2>/dev/null || sha256sum "$work/blood.tar.gz")"
	if [ "${got%% *}" != "$sum" ]; then
		echo "install-blood.sh: Blood $version: the download does not match its pinned sha256" >&2
		exit 1
	fi

	mkdir "$work/blood"
	tar -xzf "$work/blood.tar.gz" -C "$work/blood"
	# A folder without the compiler is half a release, and `mv` would put the whole one inside it.
	rm -rf "$target"
	mv "$work/blood" "$target"
fi

mkdir -p "$prefix/bin"
ln -sf "../blood-$version/blood" "$prefix/bin/blood"
"$prefix/bin/blood" --version
