# Swift in React Native modules

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md). The behavior below was read in the source at the linked version. No module was built.

## Versions

| Project | Version (date) | License | Stars |
| --- | --- | --- | ---: |
| [Expo](https://github.com/expo/expo) | `expo` 58.1.5 (2026-12-22), `expo-modules-core` 58.2.4 | MIT | 54,346 |
| [Nitro Modules](https://github.com/margelo/nitro) | 0.37.2 (2026-11-03) | MIT | 2,040 |
| [React Native](https://github.com/react/react-native) | 0.89.1 (2026-12-15) | MIT | 127,264 |

## Failure modes side by side

| Failure | Expo Modules (DSL) | Nitro Modules | Turbo Modules |
| --- | --- | --- | --- |
| Where a synchronous function runs | JS thread | JS thread | JS thread |
| Where an asynchronous function runs | One serial queue that all modules share | Where the code sends it: a `Task` or a dispatch queue | The module's method queue, a shared serial queue by default |
| Promise settled twice | The second call does nothing | `fatalError`: the app stops | `RCTLogError`, and the second call is ignored |
| Callback called twice | not read | Allowed | `LOG(FATAL)`: the app stops |
| Promise never settled | The JavaScript promise stays pending | Rejected when the native `Promise` is destroyed | The JavaScript promise stays pending |
| Argument of the wrong type | The call fails while arguments are converted, on the JS thread | The call throws while arguments are converted, on the JS thread | Codegen types it. A plain `Object` arrives untyped |

## Expo Modules

- [`Function`](https://docs.expo.dev/modules/module-api/#function) is synchronous, and blocks the JS thread while it runs.
- [`AsyncFunction`](https://docs.expo.dev/modules/module-api/#asyncfunction) returns a promise. If its last argument is a `Promise`, the module settles it. Otherwise the return value or the thrown error does.
- The default queue is `DispatchQueue(label: "expo.modules.AsyncFunctionQueue", qos: .userInitiated)`. It is serial, so one blocking function delays the asynchronous functions of every module. `.runOnQueue(.main)` changes the queue of one function ([source](https://unpkg.com/expo-modules-core@58.2.4/ios/Core/Functions/AsyncFunctionDefinition.swift)).
- `Promise` holds the app context weakly. After the context is gone, `resolve` returns and does nothing ([source](https://unpkg.com/expo-modules-core@58.2.4/ios/Core/Promise.swift)).
- The settled check is in [`JavaScriptPromise`](https://unpkg.com/expo-modules-jsi@58.0.24/apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptPromise.swift): "If the promise is already settled, do nothing."
- `OnStartObserving` and `OnStopObserving` run with the first and the last listener of an event. `OnDestroy` runs when the module is about to be deallocated ([module API](https://docs.expo.dev/modules/module-api/)).
- `Constants` is deprecated in favor of `Constant` (same page).

Expo Modules API 2.0 is in beta, from SDK 59 ([overview](https://docs.expo.dev/modules/v2/overview/)):

- Swift macros (`@ExpoModule`, `@JS`, `@Event`, `@Record`, `@SharedObject`) replace the DSL.
- An asynchronous function starts on the JS thread. In the DSL it starts off that thread.
- `@JS(.concurrent)` or `@MainActor` moves the function elsewhere.

## Nitro Modules

- `nitrogen` reads `*.nitro.ts` and writes a Swift protocol, `Hybrid<Name>Spec`. A class that lacks a method, or has another signature, doesn't compile ([nitrogen](https://nitro.margelo.com/docs/concepts/nitrogen)).
- Methods are synchronous on the JS thread. A method that returns `Promise<T>` moves the work with `Promise.async` (a `Task`) or `Promise.parallel` (`DispatchQueue.global()` by default) ([source](https://github.com/margelo/nitro/blob/v0.37.2/packages/nitro-core/native/apple/core/Promise.swift)).
- A second `resolve` or `reject` calls `fatalError`, in release builds too. A pending promise that is destroyed rejects with "Timeouted: Promise<T> was destroyed!" (same file).
- A callback is a strong reference on the native side, and can be called as often as needed ([callbacks](https://nitro.margelo.com/docs/types/callbacks)).
- `memorySize` tells the JavaScript garbage collector how much native memory an object holds. `dispose()` frees it early ([hybrid objects](https://nitro.margelo.com/docs/concepts/hybrid-objects)).

## Turbo Modules and Fabric

- React Native 0.82 is the first version that runs entirely on the New Architecture ([release post](https://reactnative.dev/blog/2025/10/08/react-native-0.82)).
- The [Swift guide](https://reactnative.dev/docs/the-new-architecture/turbo-modules-with-swift) says that its module "won't be a pure Swift implementation". A thin Objective-C++ adapter and a bridging header connect the Swift class.
- Codegen reads a TypeScript or Flow spec, and `codegenConfig` in `package.json` names it. It writes the Objective-C++ protocol of the module ([Codegen](https://reactnative.dev/docs/the-new-architecture/what-is-codegen)).
- [`RCT_EXPORT_MODULE`](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/React/Base/RCTBridgeModule.h#L77-L103) isn't marked as deprecated in the header. It registers the class in `+load`, except in builds that define the flags for static registration or for the removal of the legacy interop.
- The `bridge` and `methodQueue` properties of `RCTBridgeModule` are marked `RCT_DEPRECATED` ([source](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/React/Base/RCTBridgeModule.h#L208-L221)).
- The page for [legacy iOS modules](https://reactnative.dev/docs/legacy/native-modules-ios) says of a callback: "If the callback is never invoked, some memory is leaked."
- The double-settle and double-callback behavior is in [`RCTTurboModule.mm`](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/ReactCommon/react/nativemodule/core/platform/ios/ReactCommon/RCTTurboModule.mm#L318-L575).
