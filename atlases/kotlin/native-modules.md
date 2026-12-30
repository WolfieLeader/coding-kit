# Kotlin in React Native modules

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md). The behavior below was read in the source at the linked version. No module was built.

Versions, licenses and stars are in the [Swift atlas](../swift/native-modules.md#versions): `expo-modules-core` 58.2.4, Nitro Modules 0.37.2 and React Native 0.89.1.

## Failure modes side by side

| Failure | Expo Modules (DSL) | Nitro Modules | Turbo Modules |
| --- | --- | --- | --- |
| Where a synchronous function runs | JS thread | JS thread | JS thread |
| Where an asynchronous function runs | One `HandlerThread` that all modules share | Where the code sends it: a coroutine or a new thread | One native modules thread that all modules share |
| Promise settled twice | The second call does nothing | Debug builds check and throw. Release builds replace the stored result, after the listeners have already run | The second call does nothing |
| Callback called twice | not read | Allowed | `LOG(FATAL)`: the app stops |
| Promise never settled | The JavaScript promise stays pending | Rejected when the native `Promise` is destroyed | The JavaScript promise stays pending |

## Expo Modules

- `Function` is synchronous and blocks the JS thread. `AsyncFunction` returns a promise, and settles it from the return value, the exception, or a `Promise` in the last argument ([module API](https://docs.expo.dev/modules/module-api/)).
- `AsyncFunction("name") Coroutine { … }` takes a `suspend` body. It can't take a `Promise` argument (same page).
- The default queue is a `HandlerThread` named `expo.modules.AsyncFunctionQueue`. A `Coroutine` body starts on the same queue, so blocking code in it delays every module. `Queues.MAIN` chooses the main thread ([`AppContext.kt`](https://unpkg.com/expo-modules-core@58.2.4/android/src/main/java/expo/modules/kotlin/AppContext.kt), [`SuspendFunctionComponent.kt`](https://unpkg.com/expo-modules-core@58.2.4/android/src/main/java/expo/modules/kotlin/functions/SuspendFunctionComponent.kt)).
- When the app context is destroyed, its three scopes are cancelled. A coroutine that was cancelled doesn't resolve its promise (same files).
- `PromiseImpl` keeps an `AtomicBoolean` named `settled`. A second `resolve` or `reject` returns at once ([source](https://unpkg.com/expo-modules-core@58.2.4/android/src/main/java/expo/modules/kotlin/jni/PromiseImpl.kt)).
- `appContext.reactContext` is a `Context?`, held weakly. `appContext.currentActivity` is an `Activity?`. `throwingActivity` throws `MissingActivity` when there is none (`AppContext.kt`).
- A module outlives an `Activity`: `OnActivityDestroys` and `OnDestroy` are separate events (module API page).
- In [Expo Modules API 2.0](https://docs.expo.dev/modules/v2/overview/) (beta, from SDK 59), a Kotlin compiler plugin replaces the DSL, and an asynchronous function starts on the JS thread.

## Nitro Modules

- `nitrogen` reads `*.nitro.ts` and writes an abstract Kotlin class, `Hybrid<Name>Spec`, with its JNI bindings in C++ ([nitrogen](https://nitro.margelo.com/docs/concepts/nitrogen)).
- `Promise.async` starts a coroutine on `Dispatchers.Default` unless it gets another scope. `Promise.parallel` starts a new `thread` ([source](https://github.com/margelo/nitro/blob/v0.37.2/packages/nitro-core/native/android/src/main/java/com/margelo/nitro/core/Promise.kt)).
- The Kotlin `Promise` calls the C++ one. The check for a second settlement is inside `#ifdef NITRO_DEBUG` ([`Promise.hpp`](https://github.com/margelo/nitro/blob/v0.37.2/packages/nitro-core/native/cpp/core/Promise.hpp#L107)), and on Android a build without `NDEBUG` defines it ([`NitroDefines.hpp`](https://github.com/margelo/nitro/blob/v0.37.2/packages/nitro-core/native/cpp/utils/NitroDefines.hpp#L14-L25)). The Swift `Promise` stops the app in every build.
- `NitroModules.applicationContext` is a `ReactApplicationContext?` ([source](https://github.com/margelo/nitro/blob/v0.37.2/packages/react-native-nitro-modules/android/src/main/java/com/margelo/nitro/NitroModules.kt#L74)).

## Turbo Modules and Fabric

- Codegen reads a TypeScript or Flow spec, and writes an abstract Java class that extends `ReactContextBaseJavaModule` ([Codegen](https://reactnative.dev/docs/the-new-architecture/what-is-codegen)).
- `TurboReactPackage` is deprecated in favor of `BaseReactPackage` ([source](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/TurboReactPackage.kt#L10-L14)).
- `PromiseImpl` sets its two callbacks to `null` after the first settlement, so a later call does nothing ([source](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/bridge/PromiseImpl.kt#L27-L31)).
- A second call of a `Callback` ends in [`LOG(FATAL)`](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/ReactCommon/react/nativemodule/core/platform/android/ReactCommon/JavaTurboModule.cpp#L146).
- `getCurrentActivity()` of `ReactContextBaseJavaModule` is deprecated since 0.80, in favor of the one on `reactApplicationContext`. Its comment says: "DO NOT HOLD LONG-LIVED REFERENCES TO THE OBJECT RETURNED BY THIS METHOD, AS THIS WILL CAUSE MEMORY LEAKS." ([source](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/bridge/ReactContextBaseJavaModule.kt#L18-L31))
- `@ReactMethod` isn't deprecated. With `isBlockingSynchronousMethod = true` the method runs on the JS thread ([source](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/bridge/ReactMethod.kt)).
- React Native 0.89.1 sets `minSdk` 24, and `compileSdk` and `targetSdk` 37 ([version catalog](https://github.com/react/react-native/blob/v0.89.1/packages/react-native/gradle/libs.versions.toml)).
