# Native module check

What it is: a script that compares the two sides of a native module, TypeScript with Swift or Objective-C++ and Kotlin or Java. It reads Expo modules, Nitro modules and React Native's Turbo Modules.
Why: no compiler sees an Expo module's two sides together. A function that Kotlin spells differently is `undefined` on Android, and nobody knows before a user taps. For Nitro and Turbo Modules, the native build finds it, minutes later.
The one rule: run it wherever you run your linter, on every folder that holds native modules.

## Use it

Copy the four `.ts` files that aren't tests to `scripts/native-modules/`. They need Node 26 and no package.

```sh
node scripts/native-modules/check-native-modules.ts modules
```

A path is one package, or a folder of them, such as `modules/scanner` and `modules/@acme/scanner`. With no path it reads `modules`.

| Exit code | Means |
| --- | --- |
| 0 | Both sides agree |
| 1 | It printed at least one problem, as `file:line kind message` |
| 2 | It found no native module, so the path is wrong |

## What it reports

| Kind | Example | What happens without it |
| --- | --- | --- |
| `missing-native` | TypeScript has `isReady()`, and Kotlin has `Function("isready")` | `isReady is not a function`, on Android only |
| `missing-event` | TypeScript listens to `onFinish`, and Swift's `Events(…)` doesn't name it | The listener never runs |
| `missing-module` | `requireNativeModule("Scanner")`, and Swift has `Name("ScannerKit")` | The app crashes when it loads the file |
| `unregistered` | A class that `expo-module.config.json` or `nitro.json` doesn't list, or a package with no `.podspec` or `build.gradle` | The build passes, and the module isn't in the app |
| `legacy-bridge` | `RCT_EXTERN_MODULE` or `@ReactMethod` beside a new module | Two modules do one job, and one of them runs only through React Native's interop layer |
| `blocking-sync` | `Function("load") { runBlocking { … } }` | The JavaScript thread stands still, and so does every tap that needs it |
| `unsettled-promise` | `guard let scanner else { return }` before `promise.reject` | `await` in JavaScript never ends |
| `invalid-json` | `expo-module.config.json`, `nitro.json` or `package.json` with a comma too many | The tools that read it stop, or skip the module |

## What it reads

| | Expo | Nitro | Turbo |
| --- | --- | --- | --- |
| TypeScript | The type of `requireNativeModule<T>("Name")`. Without a type, the calls in the package | `*.nitro.ts` | `Spec` in `Native*.ts` |
| Native | `Name`, `Function`, `AsyncFunction`, `Events`, `Property`, `Constant` and `Class`, or `@ExpoModule`, `@JS` and `@Event` of the 2.0 API | The class that `nitro.json` names, or that extends `Hybrid<Name>Spec` | The class that extends or adopts `Native<Name>Spec` |
| Registered in | `expo-module.config.json` | `autolinking` in `nitro.json` | `codegenConfig`, `RCT_EXPORT_MODULE` and a `ReactPackage` |

- **One platform only:** mark the member optional (`vibrate?(): void`), or write `@platform android` or `Android only` in its comment. `requireOptionalNativeModule`, `scanner.android.ts` and a check of `Platform.OS` around an untyped call count too.
- **Give the module a type.** Untyped code that first asks `if (!Scanner.printAsync)` is trusted, and so is `Scanner.printAsync?.()`. The check says nothing there.

## An exception

Put the kind and a reason in a comment: at the end of the line, or alone on the line above it. A reason like `todo` or `ok` doesn't count.

```kotlin
// native-modules: allow blocking-sync -- the name ends in Sync, and it reads one short value
Function("getValueSync") { key: String -> runBlocking { store.read(key) } }
```

## What it can't see

It reads text, with no build. It stays silent when a name isn't written out, such as `Events(ScannerEvent.allCases.map(\.rawValue))`.

- The types of parameters and results. Expo's own `expo-modules typegen` and the Nitro and Turbo generators do that.
- Functions of a view or a shared object, which TypeScript reaches through a ref or an instance.
- A native function that TypeScript doesn't name.
- What a link inside a package leads to outside it. A package that is a link itself is read.

On 2026-12-30 we ran it on six public repositories and 10 npm packages. The largest, 95 packages in one repository, took 1.3 seconds. Each false report that we found there is now a test. Some true ones were on purpose, such as a `…Sync` function that waits.
