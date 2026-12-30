#!/bin/sh
# Installs the .NET SDK release this kit is tested with, verified against its pinned
# SHA-512 checksum from Microsoft's release metadata before extraction.
# Copy into your repository, for example as scripts/install-dotnet.sh.
#
#   sh scripts/install-dotnet.sh                      into $HOME/.local
#   PREFIX=/usr/local sh scripts/install-dotnet.sh
#
# Checksums are from https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/11.0/releases.json
# for .NET 11.0.1 / SDK 11.0.101 (released 2026-12-08).
set -eu

version=11.0.101
prefix="${PREFIX:-$HOME/.local}"

case "$(uname -sm)" in
'Linux x86_64')
	rid=linux-x64
	sum=295c0ef8402bc44557afca3ec502aae5cff0fd3b0311e3aa617b15b04d5346bec039012c109fc27f116ab4db2b96f3af0846d72b38dfc5fd7d1aa2c0fc2d6c06
	;;
'Linux aarch64' | 'Linux arm64')
	rid=linux-arm64
	sum=cb8d2352cd729ecfdbf77df0f4fcd35304913bf4a6ad446c07a83b88190a51ec95a643372deca51e5d5ae24a7e539f347daefb7f8b3a20daf7c84d7d6847de7e
	;;
'Darwin arm64')
	rid=osx-arm64
	sum=17157f56307df0688f6c9fc0d1ef7904288b7c61b61a05c7cd046056aa22ba6421ab4b2f8dd9ad5baba7a4292e80f4a92e0f028c6c57b62d6853d285b5fdfbd1
	;;
'Darwin x86_64')
	rid=osx-x64
	sum=0cc2ad04e1f67b17f280c9cb5b7bb37baf310f92246ee4f1937804973f2c2b880a4198a5777331c83cd565223023d9f82c440bfd94db599cec9d7506f61263e8
	;;
*)
	echo "install-dotnet.sh: .NET SDK $version has no pinned tarball for $(uname -sm)" >&2
	exit 2
	;;
esac

target="$prefix/dotnet-$version"
if [ ! -x "$target/dotnet" ]; then
	mkdir -p "$prefix"
	work="$(mktemp -d "$prefix/.dotnet-install.XXXXXX")"
	trap 'rm -rf "$work"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM

	archive="dotnet-sdk-$version-$rid.tar.gz"
	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 600 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$work/$archive" \
		"https://builds.dotnet.microsoft.com/dotnet/Sdk/$version/$archive"

	got="$(shasum -a 512 "$work/$archive" 2>/dev/null || sha512sum "$work/$archive")"
	if [ "${got%% *}" != "$sum" ]; then
		echo "install-dotnet.sh: .NET SDK $version: download does not match pinned sha512" >&2
		exit 1
	fi

	stage="$work/stage"
	mkdir -p "$stage"
	# As root, tar would keep the uid the archive was built with; the files must belong to the installer.
	tar --no-same-owner -xzf "$work/$archive" -C "$stage"

	rm -rf "$target"
	mv "$stage" "$target"
fi

mkdir -p "$prefix/bin"
ln -sf "../dotnet-$version/dotnet" "$prefix/bin/dotnet"
DOTNET_ROOT="$target" "$prefix/bin/dotnet" --version
