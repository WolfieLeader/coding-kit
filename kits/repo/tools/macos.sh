#!/bin/sh
# Installs the tools on macOS: Homebrew formulae from Brewfile, plus direct
# checksum-verified releases for tools not in Homebrew core (squawk, opengrep) and for the
# Terraform and Python kits' tools, which their checks run at the exact releases they pin.
#
#   sh kits/repo/tools/macos.sh                      installs direct binaries into $HOME/.local/bin
#   PREFIX=/usr/local sh kits/repo/tools/macos.sh
set -eu

here="$(dirname "$0")"
prefix="${PREFIX:-$HOME/.local}"

brew bundle --file "$here/Brewfile"

case "$(uname -m)" in
arm64) arch=arm64 ;;
x86_64) arch=amd64 ;;
*)
	echo "macos.sh: unsupported architecture $(uname -m)" >&2
	exit 2
	;;
esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -p "$prefix/bin"

# direct installs one release: name, version, URL, sha256, and the path of the
# binary in the archive (empty when the download is the binary).
direct() {
	name="$1" version="$2" url="$3" sum="$4" member="$5"
	file="$work/$name.download"

	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 120 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$file" "$url"
	if ! printf '%s  %s\n' "$sum" "$file" | shasum -a 256 --check --status; then
		echo "macos.sh: $name $version: the download does not match its pinned sha256" >&2
		exit 1
	fi

	bin="$(basename "${member:-$name}")"
	case "$url" in
	*.tar.gz) tar -xzf "$file" -C "$work" "$member" && mv "$work/$member" "$work/$bin.new" ;;
	*.zip) unzip -q -o "$file" "$member" -d "$work" && mv "$work/$member" "$work/$bin.new" ;;
	*) mv "$file" "$work/$bin.new" ;;
	esac

	install -m 0755 "$work/$bin.new" "$prefix/bin/$bin"
	echo "$name $version -> $prefix/bin/$bin"
}

squawk=https://github.com/sbdchd/squawk/releases/download/v2.77.0
opengrep=https://github.com/opengrep/opengrep/releases/download/v2.2.0
terraform=https://releases.hashicorp.com/terraform/1.17.3
tofu=https://github.com/opentofu/opentofu/releases/download/v1.13.14
linters=https://github.com/terraform-linters
astral=https://github.com/astral-sh
machete=https://github.com/bnjbvr/cargo-machete/releases/download/v0.10.1

if [ "$arch" = arm64 ]; then
	direct squawk v2.77.0 "$squawk/squawk-darwin-arm64" 056e34f00423f8865a8f6620a926b21c99d90428e4dd39842fdb059b3a7e5af4 ""
	direct opengrep v2.2.0 "$opengrep/opengrep_osx_arm64" d7883ca87e3f6370cf3c86719ac478c688bbc91a6a959b52ed513b4e55f26618 ""
	direct terraform 1.17.3 "$terraform/terraform_1.17.3_darwin_arm64.zip" 1ec818694f4905a016f34daf131ea6e8a058d1c8fb031eca3b63a19d1f22d184 terraform
	direct opentofu 1.13.14 "$tofu/tofu_1.13.14_darwin_arm64.tar.gz" 69c4cf501e9baf654238978d96f5fef4d08c9be5e012d22a7c259f3928114047 tofu
	direct tflint 0.66.0 "$linters/tflint/releases/download/v0.66.0/tflint_darwin_arm64.zip" 859b26af07ead7e65cee7eec9d050b2e2571dc28395b7a39191cae088cd67803 tflint
	direct tflint-ruleset-aws 0.50.0 "$linters/tflint-ruleset-aws/releases/download/v0.50.0/tflint-ruleset-aws_darwin_arm64.zip" 0117f75027cbc1bc452db1defd59d40b4a579ef3e7bb3a8b3079eaf6d372a9a6 tflint-ruleset-aws
	direct tflint-ruleset-google 0.41.0 "$linters/tflint-ruleset-google/releases/download/v0.41.0/tflint-ruleset-google_darwin_arm64.zip" bcfaa5613f70632c5a04540775c88552d5ab9ba5c2bbb5e46fc03b4be3ae630a tflint-ruleset-google
	direct tflint-ruleset-azurerm 0.33.0 "$linters/tflint-ruleset-azurerm/releases/download/v0.33.0/tflint-ruleset-azurerm_darwin_arm64.zip" af434684e202bdac741bff19425417b2848f807624be130877a0e3fe7a1ed531 tflint-ruleset-azurerm
	direct uv 0.14.0 "$astral/uv/releases/download/0.14.0/uv-aarch64-apple-darwin.tar.gz" 9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1 uv-aarch64-apple-darwin/uv
	direct ruff 0.17.8 "$astral/ruff/releases/download/0.17.8/ruff-aarch64-apple-darwin.tar.gz" 4a03725c823daa642e533db3a50b8d76b11149626ec39b0bcc1ad4b356704f5b ruff-aarch64-apple-darwin/ruff
	direct ty 1.5.0 "$astral/ty/releases/download/1.5.0/ty-aarch64-apple-darwin.tar.gz" 96d7d389ffea673a1e5e2c4123a47eb59ea5726af0ffa120f9f7e3925afc2d0b ty-aarch64-apple-darwin/ty
	direct cargo-machete 0.10.1 "$machete/cargo-machete-v0.10.1-aarch64-apple-darwin.tar.gz" 0659860970e26179d730d1a2e99fc6513e41fea122ad5451d7ae43234fc1ebab cargo-machete-v0.10.1-aarch64-apple-darwin/cargo-machete
else
	direct squawk v2.77.0 "$squawk/squawk-darwin-x64" cb4db3085c04657a28fbc6e3b3208dfce3d40385349b8731fd3afd1f7b662864 ""
	direct opengrep v2.2.0 "$opengrep/opengrep_osx_x86" 764387bef0eab6ce0ce211c4e7c515530a772c1bd08c28e6863963bbe77035fc ""
	direct terraform 1.17.3 "$terraform/terraform_1.17.3_darwin_amd64.zip" f5dc415ff9368b0856f3c97c90191bf4715f9f9cfcbd6e9c9926515cd1f9f2c4 terraform
	direct opentofu 1.13.14 "$tofu/tofu_1.13.14_darwin_amd64.tar.gz" 67c6dd9c31f2856225837f2d2bfebf282fb9d58c89a03afcc5fc3f834b11ac5b tofu
	direct tflint 0.66.0 "$linters/tflint/releases/download/v0.66.0/tflint_darwin_amd64.zip" e2d98b60adb2602a252ee9efb036e237edf13c8fda91f4d513d3357e1a01a889 tflint
	direct tflint-ruleset-aws 0.50.0 "$linters/tflint-ruleset-aws/releases/download/v0.50.0/tflint-ruleset-aws_darwin_amd64.zip" 526aef46216e023149b51029e86fcb0c0b801c1d0766329ff252671567216f9d tflint-ruleset-aws
	direct tflint-ruleset-google 0.41.0 "$linters/tflint-ruleset-google/releases/download/v0.41.0/tflint-ruleset-google_darwin_amd64.zip" aab946f6008b207e96dda651e72ceee36755ffaca6f16f1e4b43352bfee0c4af tflint-ruleset-google
	direct tflint-ruleset-azurerm 0.33.0 "$linters/tflint-ruleset-azurerm/releases/download/v0.33.0/tflint-ruleset-azurerm_darwin_amd64.zip" 86f32c79befda94cb0ff2e50b98f189c3f98ba75aad1ded5146f0e2eb9e9904c tflint-ruleset-azurerm
	direct uv 0.14.0 "$astral/uv/releases/download/0.14.0/uv-x86_64-apple-darwin.tar.gz" 07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45 uv-x86_64-apple-darwin/uv
	direct ruff 0.17.8 "$astral/ruff/releases/download/0.17.8/ruff-x86_64-apple-darwin.tar.gz" 5e195932481573e33ff329a081bf115d0f6aa551d81375810e6a23dcdedf6fb4 ruff-x86_64-apple-darwin/ruff
	direct ty 1.5.0 "$astral/ty/releases/download/1.5.0/ty-x86_64-apple-darwin.tar.gz" 64919a4531c11e0af258d966fd0f87cb8e9db60d708885be50be695f2dce80ca ty-x86_64-apple-darwin/ty
	direct cargo-machete 0.10.1 "$machete/cargo-machete-v0.10.1-x86_64-apple-darwin.tar.gz" 19c7384d636a27032ff0b4695b67e79b75a366e5c0573b220bd12bc71b59b435 cargo-machete-v0.10.1-x86_64-apple-darwin/cargo-machete
fi
