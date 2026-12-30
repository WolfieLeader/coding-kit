# Swift atlas

The Swift 6.4 toolchain, server libraries, iOS and macOS platform APIs, and the Swift side of React Native modules, with what the open-source checkers see of each.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-30, for versions, release dates, stars, image sizes and fetched pages.
- Reference toolchain: Swift 6.4.4 (released 2026-12-16), from Xcode 27.3 on macOS arm64 and from the `swift:6.4.4` image on Linux aarch64.
- Tools that were installed and run: `swift format` 6.4.4, SwiftLint 0.65.1, SwiftSyntax 604.0.0, Opengrep 2.2.0 and OSV-Scanner 2.8.1.

## Numbers

| Count | What was counted |
| ---: | --- |
| 256 | Rules printed by `swiftlint rules` at 0.65.1: 102 on by default, 154 opt-in. The list is the same on macOS and Linux. |
| 94 | SwiftLint rules marked correctable. |
| 5 | SwiftLint analyzer rules, which need a compiler log: `capture_variable`, `explicit_self`, `typesafe_array_init`, `unused_declaration`, `unused_import`. |
| 43 | `swift format` rules at 6.4.4: 31 on by default, 12 off. |
| 8 of 10 | Modules in an import test that the Linux toolchain lacks ([mobile.md](mobile.md#what-linux-can-check)). |

## Files

| File | Contents |
| --- | --- |
| [toolchain.md](toolchain.md) | Swift 6.4, the language modes and data-race checks, SwiftPM, `swift format`, SwiftLint, SwiftSyntax, Opengrep and OSV-Scanner. |
| [server.md](server.md) | Hummingbird, Vapor 4 and the Vapor 5 beta, SwiftNIO, service lifecycle, PostgreSQL clients, logs, metrics and Linux images. |
| [mobile.md](mobile.md) | Keychain, App Transport Security, `URLSession`, web views, sign-in sessions, deep links, log privacy, privacy manifests, isolation and retain cycles, and what a Linux runner can check. |
| [native-modules.md](native-modules.md) | The Swift side of Expo Modules, Nitro Modules and React Native Turbo Modules: threads, promise settlement, memory and arguments. |

## Method

- **Versions, dates, stars and licenses:** the GitHub API (`releases` and repository fields), and `https://registry.npmjs.org/<package>` for the npm packages.
- **Defaults and behavior:** read in the source at the release tag, which each link names, or in the vendor's page.
- **Apple's documentation:** the JSON that `developer.apple.com` serves for each linked page.
- **Rule counts:** `swiftlint rules` and `swift format dump-configuration`, from the installed versions.
- **Image sizes:** the Docker Hub API, compressed size of the `amd64` image.
- **"Run"** means that a sample went through the installed tool on 2026-12-30. Everything else was read.

## Coverage limits

- No iOS application was built or run on a device. Platform behavior comes from Apple's pages.
- No server benchmark was run.
- No native module was built. The failure modes in [native-modules.md](native-modules.md) were traced in source, not triggered.
- watchOS, tvOS, visionOS, Embedded Swift, WebAssembly, Windows and Android targets are outside this snapshot.
