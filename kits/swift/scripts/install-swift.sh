#!/bin/sh
# Installs Swift 6.4.4 (swift-6.4.4-RELEASE), verified against pinned SHA-256 checksums before
# extracting or installing. Copy into your repository, for example as scripts/install-swift.sh.
#
#   sh scripts/install-swift.sh                      into $HOME/.local (Linux)
#   PREFIX=/usr/local sh scripts/install-swift.sh
#   SWIFT_PLATFORM=ubuntu24.04 sh scripts/install-swift.sh
#
# On Linux, extracts the official tarball from download.swift.org into $PREFIX/swift-<version>
# and symlinks swift, swiftc, and swift-format into $PREFIX/bin.
# On macOS, verifies whether Swift 6.4.4 is already active (e.g., via Xcode 27.3), or downloads
# and verifies the official swift-6.4.4-RELEASE-osx.pkg toolchain.
# SHA-256 checksums were computed directly from download.swift.org on 2026-12-30.
set -eu

version=6.4.4
branch="swift-$version-release"
tag="swift-$version-RELEASE"
prefix="${PREFIX:-$HOME/.local}"

os="$(uname -s)"
arch="$(uname -m)"

if [ "$os" = "Darwin" ]; then
	if command -v swift >/dev/null 2>&1 && swift --version 2>/dev/null | grep -q "Swift version $version"; then
		swift --version
		exit 0
	fi

	sum=8ecb914aee986ea04776d845a1c9409293ff125e212945763bb6890756c005e1
	pkg="$tag-osx.pkg"
	url="https://download.swift.org/$branch/xcode/$tag/$pkg"

	mkdir -p "$prefix"
	work="$(mktemp -d "$prefix/.swift-install.XXXXXX")"
	trap 'rm -rf "$work"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM

	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 900 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$work/$pkg" \
		"$url"

	got="$(shasum -a 256 "$work/$pkg")"
	if [ "${got%% *}" != "$sum" ]; then
		echo "install-swift.sh: Swift $version macOS pkg does not match its pinned sha256" >&2
		exit 1
	fi

	installer -pkg "$work/$pkg" -target CurrentUserHomeDirectory
	echo "install-swift.sh: installed $tag into $HOME/Library/Developer/Toolchains"
	exit 0
fi

if [ "$os" != "Linux" ]; then
	echo "install-swift.sh: unsupported OS: $os" >&2
	exit 2
fi

platform="${SWIFT_PLATFORM:-}"
if [ -z "$platform" ] && [ -r /etc/os-release ]; then
	os_id="$(awk -F= '$1=="ID"{gsub(/"/,"",$2); print $2}' /etc/os-release)"
	os_ver="$(awk -F= '$1=="VERSION_ID"{gsub(/"/,"",$2); print $2}' /etc/os-release)"
	case "$os_id-$os_ver" in
	ubuntu-24.04) platform=ubuntu24.04 ;;
	ubuntu-22.04) platform=ubuntu22.04 ;;
	debian-12*) platform=debian12 ;;
	esac
fi

case "$platform-$arch" in
'ubuntu24.04-x86_64')
	dir=ubuntu2404
	archive="$tag-ubuntu24.04.tar.gz"
	sum=d43c5cd756284117b617ffc7a2bfa262073c2777eb13c26ef5f2fc68b6e28ef6
	;;
'ubuntu24.04-aarch64' | 'ubuntu24.04-arm64')
	dir=ubuntu2404-aarch64
	archive="$tag-ubuntu24.04-aarch64.tar.gz"
	sum=7c3c966b31d94e26f526cf47d930b2915f7c1019e1090a84051b02eae689c211
	;;
'ubuntu22.04-x86_64')
	dir=ubuntu2204
	archive="$tag-ubuntu22.04.tar.gz"
	sum=6e6ee0ba923153e37d7475e38e61332089a574db96777c7ef652af6ae1f6bd5c
	;;
'ubuntu22.04-aarch64' | 'ubuntu22.04-arm64')
	dir=ubuntu2204-aarch64
	archive="$tag-ubuntu22.04-aarch64.tar.gz"
	sum=ae36b1c3bcd95463b7ff0050a94b40ea87599a2463717c31d48b0e13a43b4770
	;;
'debian12-x86_64')
	dir=debian12
	archive="$tag-debian12.tar.gz"
	sum=15e73fd753ee52587b779ecde8bb0635ad96e6eb5fb21d5e6216a41f009b64aa
	;;
'debian12-aarch64' | 'debian12-arm64')
	dir=debian12-aarch64
	archive="$tag-debian12-aarch64.tar.gz"
	sum=c11123f707a655aed88a6adac2682ba9be498241272f074bb6366abd721997ab
	;;
*)
	echo "install-swift.sh: Swift $version has no pinned tarball for platform='${platform:-unknown}' arch='$arch'" >&2
	echo "install-swift.sh: supported Linux targets: ubuntu24.04, ubuntu22.04, debian12 (x86_64, aarch64)" >&2
	exit 2
	;;
esac

target="$prefix/swift-$version"
if [ ! -x "$target/usr/bin/swift" ]; then
	mkdir -p "$prefix"
	work="$(mktemp -d "$prefix/.swift-install.XXXXXX")"
	trap 'rm -rf "$work"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM

	url="https://download.swift.org/$branch/$dir/$tag/$archive"
	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 900 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$work/$archive" \
		"$url"

	got="$(sha256sum "$work/$archive" 2>/dev/null || shasum -a 256 "$work/$archive")"
	if [ "${got%% *}" != "$sum" ]; then
		echo "install-swift.sh: Swift $version: the download does not match its pinned sha256" >&2
		exit 1
	fi

	stage="$work/stage"
	mkdir -p "$stage"
	tar --no-same-owner -xzf "$work/$archive" -C "$stage" --strip-components=1

	rm -rf "$target"
	mv "$stage" "$target"
fi

mkdir -p "$prefix/bin"
for bin in swift swiftc swift-format swift-package swift-build swift-test; do
	if [ -x "$target/usr/bin/$bin" ]; then
		ln -sf "../swift-$version/usr/bin/$bin" "$prefix/bin/$bin"
	fi
done

"$prefix/bin/swift" --version
"$prefix/bin/swift" format --version
