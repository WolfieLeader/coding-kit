#!/bin/sh
# Installs pinned Adoptium Temurin JDK 25, Kotlin 2.5.0 compiler, Gradle 9.9.4, detekt 2.0.0-alpha.8 CLI JAR,
# and ktlint 2.0.0 executable JAR, verified against pinned SHA-256 digests before installation.
#
#   sh scripts/install-jdk-kotlin.sh                 into $HOME/.local
#   PREFIX=/usr/local sh scripts/install-jdk-kotlin.sh
#
# Checksums were fetched on 2026-12-30 from the Adoptium v3 API, services.gradle.org and GitHub release digests:
#   - Temurin JDK 25.0.5.1+2 (Linux amd64/arm64, macOS amd64/arm64)
#   - JetBrains/kotlin v2.5.0 (kotlin-compiler-2.5.0.zip)
#   - Gradle 9.9.4 (gradle-9.9.4-bin.zip)
#   - detekt/detekt v2.0.0-alpha.8 (detekt-cli-2.0.0-alpha.8-all.jar)
#   - ktlint/ktlint 2.0.0 (cross-platform JVM ktlint executable JAR)
set -eu

jdk_version=25.0.5.1_2
jdk_tag=jdk-25.0.5.1%2B2
kotlin_version=2.5.0
gradle_version=9.9.4
detekt_version=2.0.0-alpha.8
ktlint_version=2.0.0
prefix="${PREFIX:-$HOME/.local}"

kotlin_sum=eed3e0c994d7588d27f74e80c5623a97118006d78ed2c5bb756af97903815a27
gradle_sum=b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b
detekt_sum=ccd64e300167dea08270c51b67d5aee0cf1d5f89b1be9f03da8a9dfd4f7dcc4c
ktlint_sum=863fb449dff3d682a28eef9d00efec86e7da80228a413a11d235eda7472478e5

case "$(uname -sm)" in
'Linux x86_64')
	jdk_archive="OpenJDK25U-jdk_x64_linux_hotspot_${jdk_version}.tar.gz"
	jdk_sum=760f91b22c3efc9bd1b64ff950598231be82928cc807e30691a0e7a2995a62c0
	jdk_home_suffix=""
	;;
'Linux aarch64' | 'Linux arm64')
	jdk_archive="OpenJDK25U-jdk_aarch64_linux_hotspot_${jdk_version}.tar.gz"
	jdk_sum=c37879e0d08eeb1baa69fcbb7758cd455b7b1c0ceab1e2a136ccb1713c530984
	jdk_home_suffix=""
	;;
'Darwin arm64')
	jdk_archive="OpenJDK25U-jdk_aarch64_mac_hotspot_${jdk_version}.tar.gz"
	jdk_sum=248353ea41be39d5d2c1c67c7ce0ae4d1668966aacd0c5308464bc1be42f677b
	jdk_home_suffix="/Contents/Home"
	;;
'Darwin x86_64')
	jdk_archive="OpenJDK25U-jdk_x64_mac_hotspot_${jdk_version}.tar.gz"
	jdk_sum=b4b96fb7b9babd1b4faab1238e1835d0d7dd77b0690d220643c749a9ac00db36
	jdk_home_suffix="/Contents/Home"
	;;
*)
	echo "install-jdk-kotlin.sh: unsupported platform $(uname -sm)" >&2
	exit 2
	;;
esac

fetch_verified() {
	url="$1"
	dest="$2"
	expected="$3"
	label="$4"

	curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
		--connect-timeout 15 --max-time 600 \
		--retry 4 --retry-delay 2 --retry-all-errors \
		--output "$dest" "$url"

	got="$(shasum -a 256 "$dest" 2>/dev/null || sha256sum "$dest")"
	if [ "${got%% *}" != "$expected" ]; then
		echo "install-jdk-kotlin.sh: $label: download SHA-256 does not match pinned digest" >&2
		exit 1
	fi
}

mkdir -p "$prefix/bin" "$prefix/lib"
work="$(mktemp -d "$prefix/.kotlin-install.XXXXXX")"
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

jdk_target="$prefix/jdk-$jdk_version"
if [ ! -x "$jdk_target${jdk_home_suffix}/bin/java" ]; then
	fetch_verified \
		"https://github.com/adoptium/temurin25-binaries/releases/download/${jdk_tag}/${jdk_archive}" \
		"$work/$jdk_archive" \
		"$jdk_sum" \
		"Temurin JDK $jdk_version"
	mkdir -p "$work/jdk"
	tar --no-same-owner -xzf "$work/$jdk_archive" -C "$work/jdk"
	extracted="$(find "$work/jdk" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
	rm -rf "$jdk_target"
	mv "$extracted" "$jdk_target"
fi

jdk_home="$jdk_target${jdk_home_suffix}"
for bin in java javac jar javap; do
	if [ -x "$jdk_home/bin/$bin" ]; then
		ln -sf "$jdk_home/bin/$bin" "$prefix/bin/$bin"
	fi
done

kotlin_target="$prefix/kotlin-$kotlin_version"
if [ ! -x "$kotlin_target/bin/kotlinc" ]; then
	fetch_verified \
		"https://github.com/JetBrains/kotlin/releases/download/v${kotlin_version}/kotlin-compiler-${kotlin_version}.zip" \
		"$work/kotlin.zip" \
		"$kotlin_sum" \
		"Kotlin $kotlin_version"
	mkdir -p "$work/kotlin"
	unzip -q "$work/kotlin.zip" -d "$work/kotlin"
	rm -rf "$kotlin_target"
	mv "$work/kotlin/kotlinc" "$kotlin_target"
fi
for bin in kotlin kotlinc; do
	ln -sf "$kotlin_target/bin/$bin" "$prefix/bin/$bin"
done

gradle_target="$prefix/gradle-$gradle_version"
if [ ! -x "$gradle_target/bin/gradle" ]; then
	fetch_verified \
		"https://services.gradle.org/distributions/gradle-${gradle_version}-bin.zip" \
		"$work/gradle.zip" \
		"$gradle_sum" \
		"Gradle $gradle_version"
	unzip -q "$work/gradle.zip" -d "$work"
	rm -rf "$gradle_target"
	mv "$work/gradle-$gradle_version" "$gradle_target"
fi
# Gradle takes the JDK of JAVA_HOME before the one on PATH, and a CI runner sets it to an older one.
cat >"$prefix/bin/gradle" <<EOF
#!/bin/sh
JAVA_HOME="$jdk_home" exec "$gradle_target/bin/gradle" "\$@"
EOF
chmod +x "$prefix/bin/gradle"

detekt_jar="$prefix/lib/detekt-cli-${detekt_version}-all.jar"
if [ ! -f "$detekt_jar" ]; then
	fetch_verified \
		"https://github.com/detekt/detekt/releases/download/v${detekt_version}/detekt-cli-${detekt_version}-all.jar" \
		"$work/detekt.jar" \
		"$detekt_sum" \
		"detekt $detekt_version"
	mv "$work/detekt.jar" "$detekt_jar"
fi
cat >"$prefix/bin/detekt" <<EOF
#!/bin/sh
exec "$jdk_home/bin/java" -jar "$detekt_jar" "\$@"
EOF
chmod +x "$prefix/bin/detekt"

ktlint_jar="$prefix/lib/ktlint-${ktlint_version}.jar"
if [ ! -f "$ktlint_jar" ]; then
	fetch_verified \
		"https://github.com/ktlint/ktlint/releases/download/${ktlint_version}/ktlint" \
		"$work/ktlint.jar" \
		"$ktlint_sum" \
		"ktlint $ktlint_version"
	mv "$work/ktlint.jar" "$ktlint_jar"
fi
cat >"$prefix/bin/ktlint" <<EOF
#!/bin/sh
exec "$jdk_home/bin/java" -jar "$ktlint_jar" "\$@"
EOF
chmod +x "$prefix/bin/ktlint"

"$prefix/bin/java" -version
JAVA_HOME="$jdk_home" "$prefix/bin/kotlinc" -version
"$prefix/bin/gradle" --version
"$prefix/bin/detekt" --version
"$prefix/bin/ktlint" --version
