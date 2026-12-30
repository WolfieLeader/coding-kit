# Expo and React Native

Dated facts on Expo, React Native and the three ways to write a native module: versions, what each one declares and generates, and the documented security, crash and performance footguns.

Data as of 2026-12-30. Package facts come from the npm registry and the npm downloads API (week 2026-12-22 to 2026-12-28). Code facts were read in the published npm tarballs or at the linked commit, and nothing was run on a device. Documentation pages were read on 2026-12-30.

`expo/fetch` against Nitro Fetch is in [open-picks.md](open-picks.md#b-react-native-expo-fetch-and-nitro-fetch), and the React Compiler itself in [layers.md](layers.md).

## Versions

| Package | `latest` | Published | Downloads/week |
| --- | --- | --- | ---: |
| `expo` | 58.1.5 (`next`: 59.0.7) | 2026-12-22 | 21,092,047 |
| `react-native` | 0.89.1 | 2026-12-15 | 24,852,814 |
| `expo-router` | 58.1.2 | 2026-12-22 | 15,783,429 |
| `expo-modules-core` | 58.2.4 | 2026-12-22 | 21,094,049 |
| `expo-secure-store` | 58.0.4 | 2026-12-08 | 15,464,296 |
| `expo-crypto` | 58.0.9 | 2026-11-26 | 12,371,827 |
| `expo-build-properties` | 58.0.12 | 2026-10-31 | 7,934,749 |
| `react-native-nitro-modules` | 0.37.2 | 2026-11-03 | 4,035,468 |
| `nitrogen` (Nitro's generator) | 0.37.2 | 2026-11-03 | 383,568 |
| `react-native-nitro-fetch` | 1.11.0 | 2026-11-20 | 183,330 |
| `react-native-reanimated` | 4.9.0 | 2026-12-23 | 17,691,317 |
| `react-native-worklets` | 0.15.0 | 2026-12-21 | 17,328,413 |
| `@shopify/flash-list` | 2.3.3 | 2026-10-01 | 3,380,967 |
| `@legendapp/list` | 3.10.0 (`next`: 4.0.0-next.11) | 2026-12-18 | 2,471,222 |
| `react-native-mmkv` | 4.3.2 | 2026-06-22 | 2,391,780 |
| `@react-native-async-storage/async-storage` | 3.2.1 | 2026-12-15 | 11,300,582 |
| `react-native-webview` | 17.2.0 | 2026-12-23 | 9,597,868 |
| `react-native-safe-area-context` | 5.11.1 | 2026-11-03 | 20,229,635 |
| `react-native-keychain` | 11.0.0 | 2026-11-06 | 586,304 |
| `react-native-encrypted-storage` | 4.0.3 | 2022-11-03 | 51,988 |
| `babel-plugin-react-compiler` | 1.0.0 | 2025-10-07 | 34,675,953 |

All of them are MIT.

### Which versions go together

| Expo SDK | React Native | React |
| --- | --- | --- |
| 58 | 0.88 (it bundles 0.88.2) | 19.3.0 |
| 57 | 0.86 | |
| 56 | 0.85 | |

- React Native 0.89 is newer than what the stable Expo SDK bundles.
- SDK 58 needs Android 7, iOS 16.4 and Xcode 26.4, and compiles against Android SDK 37 ([versions](https://docs.expo.dev/versions/latest/)).
- SDK 58 pins older versions than `latest` for some packages: Reanimated 4.7.1, Worklets 0.13.3, AsyncStorage 2.2.0 and WebView 14.0.1 (`bundledNativeModules.json` in `expo` 58.1.5). `npx expo install` picks those.
- Reanimated 4.9.0 declares React Native 0.87 to 0.89 and Worklets 0.15 as peers.

### React Native releases

| Release | Date | What changed |
| --- | --- | --- |
| [0.82](https://reactnative.dev/blog/2025/10/08/react-native-0.82) | 2025-10-08 | Runs only on the New Architecture. `newArchEnabled=false` is ignored. The interop layers for old modules stay |
| 0.83 to 0.86 | 2025-12-10 to 2026-06-11 | |
| [0.87](https://reactnative.dev/blog/2026/08/11/react-native-0.87) | 2026-08-11 | The Strict TypeScript API is the default, so `react-native/Libraries/*` has no types |
| 0.88 | 2026-10-16 | `AbortSignal.timeout` ships in 0.88.2 (`src/private/webapis/dom/abort-api/AbortSignal.js`), and 0.86 has none |
| 0.89 | 2026-12-09 | New projects use Swift Package Manager. `structuredClone` is global |

The last versions that can run the Legacy Architecture are React Native 0.81 and Expo SDK 54.

## What the default Expo template turns on

Read in `expo-template-default` 58.0.41.

- `experiments: { typedRoutes: true, reactCompiler: true }` in `app.json`, and `web.output: "server"`.
- A `tsconfig.json` that extends `expo/tsconfig.base`: `module: preserve`, `moduleResolution: bundler`, `customConditions: ["react-native"]`, `lib: ["DOM", "ESNext"]`, `jsx: react-jsx` and `noEmit`. `@react-native/typescript-config` 0.89.1 has the same condition, and no `DOM` in `lib`.
- `expo-env.d.ts` and `.expo/types/**/*.ts` are generated, and the template's `.gitignore` leaves them out.
- The React Compiler compiles app code only, for client bundles only. `"use no memo"` opts a function out ([guide](https://docs.expo.dev/guides/react-compiler/)).

## Runtime globals

| Global | In Hermes, React Native 0.89 or Expo SDK 58 |
| --- | --- |
| `fetch` | Expo installs `expo/fetch` as the global one on Android and iOS (`src/winter/runtime.native.ts` in `expo`) |
| `crypto` | None. `expo-crypto` exports `getRandomValues` and `randomUUID` |
| `structuredClone` | React Native has it from 0.89 on. Expo SDK 58 installs `@ungap/structured-clone` on 0.88 (`src/winter/runtime.native.ts` in `expo` 58.1.5) |
| `Temporal` | None. Hermes lists it as absent ([Features.md](https://github.com/facebook/hermes/blob/static_h/doc/Features.md)) |
| `localStorage`, `document` | None outside the web build |

## Three ways to write a native module

| | Expo Modules API | Nitro Modules | Turbo Modules |
| --- | --- | --- | --- |
| Package | `expo-modules-core` 58.2.4 | `react-native-nitro-modules` 0.37.2 | `react-native` 0.89.1 |
| Where the contract is written | Swift and Kotlin. TypeScript declares a matching type by hand, or `expo-modules typegen` writes it | `*.nitro.ts` | `Native*.ts` (`*NativeComponent.ts` for a view) |
| Generator | None needed | `nitrogen` | `@react-native/codegen`, in the app's native build |
| What checks that both sides match | Nothing at build time. A missing module throws in `requireNativeModule`, and a missing function is `undefined` | The Swift, Kotlin or C++ compiler: a class extends the generated `Hybrid<Name>Spec` | The compiler: a class extends or adopts the generated `Native<Name>Spec` |
| Languages | Swift, Kotlin | Swift, Kotlin, C++ | Objective-C++, Kotlin or Java, C++. No Swift directly |
| Found in JavaScript by | `requireNativeModule("Name")` | `NitroModules.createHybridObject<Name>("Name")` | `TurboModuleRegistry.getEnforcing<Spec>("Name")` |
| Registered in | `expo-module.config.json` | `nitro.json` (`autolinking`) | `codegenConfig` in `package.json` |
| Functions | `Function` runs on the JavaScript thread and blocks it. `AsyncFunction` returns a promise and runs off it | A method is synchronous unless it returns `Promise<T>` | A method is synchronous unless it returns `Promise<T>` or `void` |
| Events | `Events("onChange")` and `sendEvent` | A callback parameter | `readonly onChange: CodegenTypes.EventEmitter<T>` and `emitOnChange` |
| Objects with state | Shared objects | Every hybrid object | None: each module is a singleton |

Sources: [Expo Module API](https://docs.expo.dev/modules/module-api/), [module config](https://docs.expo.dev/modules/module-config/), [Nitro comparison](https://nitro.margelo.com/docs/resources/comparison), [Turbo Native Modules](https://reactnative.dev/docs/turbo-native-modules-introduction), [custom events](https://reactnative.dev/docs/the-new-architecture/native-modules-custom-events).

### The legacy bridge

- `NativeModules.Name` in JavaScript, `RCT_EXPORT_MODULE` and `RCT_EXPORT_METHOD` in Objective-C, `@ReactMethod` in Kotlin or Java.
- React Native 0.89 still loads such a module through its interop layer. `NativeModules.Name` is `undefined` when the module isn't linked, and `TurboModuleRegistry.getEnforcing` and `requireNativeModule` throw.
- An Objective-C Turbo Module names itself with `+ (NSString *)moduleName`, and `RCT_EXPORT_MODULE` still works in one ([iOS guide](https://reactnative.dev/docs/turbo-native-modules-introduction)).

### Next versions

- **Expo Modules API 2.0** is in beta, "available in SDK 59 and later" ([get started](https://docs.expo.dev/modules/v2/get-started/), 2026-12-15). A module is a class with `@ExpoModule("Name")`, and each function has `@JS`. An event is a property with `@Event`: `onProgress` sends `progress`. Autolinking finds the class, so `expo-module.config.json` lists none, and on iOS a `modules` list turns that scan off.
- **Nitro 1.0** is a nightly on `main` since 2026-12-05. It declares `@Apple({…}) @Android({…}) export declare class Name extends HybridObject`, and the public docs already show that form. The release on npm, 0.37.2, uses `export interface Name extends HybridObject<{ ios: "swift"; android: "kotlin" }>`.

### What each project says about speed

| Source | Claim |
| --- | --- |
| [Expo](https://docs.expo.dev/modules/overview/) | "The Expo Modules API has similar performance characteristics to React Native's Turbo Modules API." It suggests Turbo Modules for C++ |
| [Nitro](https://nitro.margelo.com/docs/resources/comparison), by its author | 100,000 calls of `addNumbers`: Expo 434.85 ms, Turbo 115.86 ms, Nitro 7.27 ms. "These benchmarks only compare native method throughput in extreme cases, and do not necessarily reflect real world use-cases." |

By those numbers one call costs 4.3 µs, 1.2 µs and 0.07 µs.

## Security footguns

| Footgun | What the source says |
| --- | --- |
| Tokens in AsyncStorage | "an asynchronous, unencrypted, key-value store". Its "Don't use" list has token storage and secrets ([React Native security](https://reactnative.dev/docs/security#async-storage), 2026-12-09) |
| Tokens in MMKV | Plain text unless `createMMKV` gets an `encryptionKey`, and an empty one counts as none ([HybridMMKV.cpp](https://github.com/mrousavy/react-native-mmkv/blob/e98276c438529731638c62be16013f3ca55804e7/packages/react-native-mmkv/cpp/HybridMMKV.cpp#L22-L35), 4.3.2). A key that is written in the app ships with it |
| Secrets in `EXPO_PUBLIC_*` | "These variables will be visible in plain-text in your compiled application." Only `process.env.EXPO_PUBLIC_NAME` is inlined, and not `process.env["EXPO_PUBLIC_NAME"]` or a destructured one ([guide](https://docs.expo.dev/guides/environment-variables/)) |
| Secrets in the app config | "All values in extra will be passed to your app", through `Constants.expoConfig`. Only `ios.config`, `android.config`, `updates.codeSigningCertificate` and `updates.codeSigningMetadata` are filtered out ([guide](https://docs.expo.dev/workflow/configuration/)) |
| Deep links | "Deep links are not secure and you should never send any sensitive information in them." Another app can register the same scheme. OAuth needs PKCE ([React Native security](https://reactnative.dev/docs/security#authentication-and-deep-linking)) |
| `Linking.openURL` | On Android it starts `Intent.ACTION_VIEW` on any URL, with no check of the scheme ([IntentModule.kt](https://github.com/react/react-native/blob/83347d9dad0e9049beaa0ed77826832534af0bc2/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/modules/intent/IntentModule.kt#L117-L133)) |
| WebView `originWhitelist` | The default is `["http://*", "https://*"]`. A URL outside the list goes to `Linking.openURL`, and with `["*"]` the WebView loads every scheme itself ([WebViewShared.tsx](https://github.com/react-native-webview/react-native-webview/blob/d739834c05a008bf2f31151a358d3a9304068458/packages/react-native-webview/src/WebViewShared.tsx)). The guide uses `["*"]` for `source={{ html }}` |
| WebView files | `allowFileAccess`, `allowFileAccessFromFileURLs` and `allowUniversalAccessFromFileURLs` are off by default. The last two let a `file://` page read other files, or any origin |
| WebView `mixedContentMode` | `"never"` is the default. With `"always"`, an https page on Android loads content from an insecure origin (`WebViewTypes.ts` in `react-native-webview` 17.2.0) |
| WebView `injectedJavaScript` | It runs as code in the page. `injectedJavaScriptObject` passes data instead |
| Cleartext HTTP | Android 9 and iOS refuse it by default. `usesCleartextTraffic: true` and `NSAllowsArbitraryLoads: true` turn that off for every host. React Native's docs name `NSExceptionDomains` for one host ([network](https://reactnative.dev/docs/network)) |

### `expo-secure-store`

- Android keeps values in `SharedPreferences`, encrypted with the Keystore. iOS keeps them in the Keychain ([docs](https://docs.expo.dev/versions/latest/sdk/securestore/)).
- "Large payloads can be rejected by the underlying platform. Historically, some iOS releases refused values above roughly 2048 bytes."
- On iOS the data stays after the app is uninstalled, and a reinstall with the same bundle ID reads it.

### Advisories

Read in the GitHub advisory database on 2026-12-30.

| Package | Advisory | Severity | Year |
| --- | --- | --- | --- |
| `@react-native-community/cli-server-api` | [GHSA-399j-vxmf-hjvr](https://github.com/advisories/GHSA-399j-vxmf-hjvr) | critical | 2025 |
| `expo` | [GHSA-wr5g-q49g-548w](https://github.com/advisories/GHSA-wr5g-q49g-548w) (OAuth) | critical | 2023 |
| `react-native-mmkv` | [GHSA-4jh3-6jhv-2mgp](https://github.com/advisories/GHSA-4jh3-6jhv-2mgp) (the encryption key in the log) | medium | 2024 |
| `react-native-reanimated` | [GHSA-2j79-8pqc-r7x6](https://github.com/advisories/GHSA-2j79-8pqc-r7x6) | high | 2022 |
| `react-native` | [GHSA-7f53-fmmv-mfjv](https://github.com/advisories/GHSA-7f53-fmmv-mfjv) | high | 2021 |
| `react-native-webview` | [GHSA-36j3-xxf7-4pqg](https://github.com/advisories/GHSA-36j3-xxf7-4pqg) (cross-site scripting) | medium | 2020 |

None was found for `expo-secure-store`, AsyncStorage, `expo-router` or Nitro Modules.

## Crash and performance footguns

### Text outside `<Text>`

| Renderer | What a bare string in a `<View>` does |
| --- | --- |
| New Architecture (0.76.9 and 0.79 to 0.89.1 read) | In development it logs "Text strings must be rendered within a &lt;Text&gt; component." In production it says nothing. The raw text node has no view of its own |
| Legacy Architecture (0.81.0 read) | It throws the same message, in production too |

React Native's [text page](https://reactnative.dev/docs/text) still says "will raise exception".

### A virtualized list in a `ScrollView`

- `VirtualizedList` logs that it "should never be nested inside plain ScrollViews with the same orientation because it can break windowing" ([VirtualizedList.js](https://github.com/react/react-native/blob/83347d9dad0e9049beaa0ed77826832534af0bc2/packages/virtualized-lists/Lists/VirtualizedList.js#L1398-L1420)).
- It says nothing when one of the two is `horizontal`, when the list is in another virtualized list, or when the list has `scrollEnabled={false}`.
- It also says nothing for a list in a `Modal` in a `ScrollView`: `Modal` wraps its children in `VirtualizedListContextResetter` ([Modal.js](https://github.com/react/react-native/blob/83347d9dad0e9049beaa0ed77826832534af0bc2/packages/react-native/Libraries/Modal/Modal.js#L351-L360)).

### Safe areas

`SafeAreaView` from `react-native` is deprecated, and reading it logs a warning that names `react-native-safe-area-context` (`index.js` in 0.89.1).

### Lists

| List | How it recycles |
| --- | --- |
| `FlatList` | It unmounts rows outside the window, and mounts new ones |
| FlashList 2 | It reuses row components, and needs no size estimate |
| Legend List 3 | JavaScript only. Reuse is a choice (`recycleItems`) |

## Coverage limits

- Nothing here was run on a phone, a simulator or an emulator.
- The npm counts include CI installs, and `expo-modules-core` comes with every `expo` install.
- Speed claims are those of each project. No independent benchmark of the three module systems was found.
