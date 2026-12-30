import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkNativeModules, type Problem } from "./check-native-modules.ts";

type Files = Readonly<Record<string, string>>;

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "native-modules-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

/** The problems of one package, as `kind: message`. */
function problemsOf(files: Files): readonly string[] {
  write(files);
  return checkNativeModules([root]).problems.map((problem: Problem) => `${problem.kind}: ${problem.message}`);
}

/** The files with one text in one of them replaced. A text that isn't there is a mistake in the test. */
function edit(files: Files, file: string, from: string, to: string): Files {
  const text = files[file];
  if (text?.includes(from) !== true) throw new Error(`${file} has no ${from}`);
  return { ...files, [file]: text.replace(from, () => to) };
}

function without(files: Files, file: string): Files {
  return Object.fromEntries(Object.entries(files).filter(([name]) => name !== file));
}

const SWIFT = "ios/ScannerModule.swift";
const KOTLIN = "android/src/main/java/com/example/scanner/ScannerModule.kt";
const TS = "src/ScannerModule.ts";
const CONFIG = "expo-module.config.json";

const EXPO: Files = {
  [CONFIG]: JSON.stringify({
    platforms: ["apple", "android"],
    apple: { modules: ["ScannerModule"] },
    android: { modules: ["com.example.scanner.ScannerModule"] },
  }),
  "ios/Scanner.podspec": "Pod::Spec.new do |s| end",
  "android/build.gradle": "apply plugin: 'expo-module-gradle-plugin'",
  [TS]: `import { NativeModule, requireNativeModule } from "expo";
import type { ScannerEvents } from "./Scanner.types";

declare class ScannerModule extends NativeModule<ScannerEvents> {
  readonly version: string;
  isReady(): boolean;
  scanAsync(options: { depth: number; mode: "fast" | "deep" }): Promise<string>;
  /** Reads the paper size.
   * @platform ios */
  paperSizeAsync(): Promise<number>;
  vibrate?: () => void;
}

export default requireNativeModule<ScannerModule>("Scanner");
`,
  "src/Scanner.types.ts": `export type ScannerEvents = {
  onProgress(event: { done: number }): void;
  onFinish: (event: { path: string }) => void;
};
`,
  [SWIFT]: `import ExpoModulesCore

public class ScannerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Scanner")
    Constant("version") { "1.0 (don't parse)" }
    Events("onProgress", "onFinish")

    // Function("commentedOut") { }
    Function("isReady") { () -> Bool in
      return self.scanner != nil
    }

    AsyncFunction("scanAsync") { (options: ScanOptions, promise: Promise) in
      guard let scanner = self.scanner else {
        promise.reject("ERR_SCANNER", "The scanner isn't ready")
        return
      }
      scanner.scan(options) { path, error in
        if let error { promise.reject(error) } else { promise.resolve(path) }
      }
    }

    AsyncFunction("paperSizeAsync") { () -> Int in 4 }
  }
}
`,
  [KOTLIN]: `package com.example.scanner

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val FINISH_EVENT = "onFinish"

class ScannerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Scanner")
    Constant("version") { "1.0" }
    Events("onProgress", FINISH_EVENT)

    Function("isReady") { scanner != null }

    AsyncFunction("scanAsync") Coroutine { options: ScanOptions ->
      scanner.scan(options)
    }

    Function("vibrate") { vibrator.vibrate(50) }
  }
}
`,
};

describe("Expo modules", () => {
  it("passes a package whose three sides agree", () => {
    expect(problemsOf(EXPO)).toStrictEqual([]);
  });

  it.each<[string, Files, string]>([
    [
      "a function that Kotlin spells differently",
      edit(EXPO, KOTLIN, '"isReady"', '"isready"'),
      'missing-native: "Scanner" has no `isReady` in Kotlin or Java, so on Android it is `undefined`. Write it, or mark it `isReady?` in TypeScript.',
    ],
    [
      "a function that only a Swift comment has",
      edit(
        EXPO,
        SWIFT,
        'Function("isReady") { () -> Bool in\n      return self.scanner != nil\n    }',
        '/* Function("isReady") { () -> Bool in\n      return self.scanner != nil\n    } */',
      ),
      'missing-native: "Scanner" has no `isReady` in Swift, so on iOS it is `undefined`. Write it, or mark it `isReady?` in TypeScript.',
    ],
    [
      "an optional function that neither side has",
      edit(EXPO, KOTLIN, '"vibrate"', '"buzz"'),
      'missing-native: "Scanner" has no `vibrate` in Swift, Kotlin or Java, so it is always `undefined`. Write it, or take it out of the TypeScript type.',
    ],
    [
      "a constant",
      edit(EXPO, SWIFT, 'Constant("version") { "1.0 (don\'t parse)" }', ""),
      'missing-native: "Scanner" has no `version` in Swift, so on iOS it is `undefined`. Write it, or mark it `version?` in TypeScript.',
    ],
    [
      "an event",
      edit(EXPO, SWIFT, 'Events("onProgress", "onFinish")', 'Events("onProgress")'),
      'missing-event: "Scanner" never declares the event `onFinish` in Swift, so on iOS its listener never runs. Add it to `Events(…)`.',
    ],
    [
      "a module under another name",
      edit(EXPO, SWIFT, 'Name("Scanner")', 'Name("ScannerKit")'),
      'missing-module: No Swift module is called "Scanner", so `requireNativeModule` throws on iOS.',
    ],
    [
      "a module that the config leaves out on iOS",
      edit(EXPO, CONFIG, '"apple":{"modules":["ScannerModule"]}', '"apple":{"modules":[]}'),
      "unregistered: `ScannerModule` isn't in `apple.modules` of expo-module.config.json, so the app doesn't load it.",
    ],
    [
      "a module that the config leaves out on Android",
      edit(EXPO, CONFIG, '"com.example.scanner.ScannerModule"', '"com.example.old.OtherModule"'),
      "unregistered: `ScannerModule` isn't in `android.modules` of expo-module.config.json, so the app doesn't load it.",
    ],
    [
      "a class in the config that is gone",
      edit(EXPO, CONFIG, '["ScannerModule"]', '["ScannerModule","PrinterModule"]'),
      "unregistered: expo-module.config.json lists `PrinterModule`, and no Swift file has that class. The iOS build fails.",
    ],
    [
      "no config",
      without(EXPO, CONFIG),
      "unregistered: The package has no expo-module.config.json, so autolinking skips its modules.",
    ],
    [
      "no podspec",
      without(EXPO, "ios/Scanner.podspec"),
      "unregistered: The package has iOS code and no `.podspec`, so autolinking skips it on iOS.",
    ],
    [
      "no Gradle file",
      without(EXPO, "android/build.gradle"),
      "unregistered: The package has Android code and no `android/build.gradle`, so autolinking skips it on Android.",
    ],
    [
      "a leftover of the bridge",
      { ...EXPO, "ios/ScannerBridge.m": "@interface RCT_EXTERN_MODULE(Scanner, NSObject)\n@end\n" },
      "legacy-bridge: `RCT_EXTERN_MODULE` puts this class on the legacy bridge, beside the package's Expo module. Move what is left of it into the module, and delete it.",
    ],
    [
      "a sync function that waits",
      edit(EXPO, SWIFT, "return self.scanner != nil", "semaphore.wait()\n      return true"),
      "blocking-sync: `isReady` is synchronous and calls `semaphore.wait()`, so the JavaScript thread stands still until it returns. Make it an `AsyncFunction`.",
    ],
    [
      "a sync function that reads the network",
      edit(EXPO, KOTLIN, "scanner != null", "runBlocking { api.status() }"),
      "blocking-sync: `isReady` is synchronous and calls `runBlocking`, so the JavaScript thread stands still until it returns. Make it an `AsyncFunction`.",
    ],
    [
      "a guard that leaves its promise open",
      edit(EXPO, SWIFT, 'promise.reject("ERR_SCANNER", "The scanner isn\'t ready")\n', 'log("not ready")\n'),
      "unsettled-promise: `scanAsync` returns here with `promise` still open, so `await` in JavaScript waits forever. Reject it first.",
    ],
    [
      "a promise that nothing settles",
      edit(
        EXPO,
        KOTLIN,
        "Coroutine { options: ScanOptions ->\n      scanner.scan(options)",
        "{ options: ScanOptions, promise: Promise ->\n      scanner.scan(options)",
      ),
      "unsettled-promise: `scanAsync` never settles `promise`, so `await` in JavaScript waits forever. Resolve it, and reject it when the work fails.",
    ],
    [
      "a catch that swallows the failure",
      edit(
        EXPO,
        KOTLIN,
        "Coroutine { options: ScanOptions ->\n      scanner.scan(options)",
        '{ options: ScanOptions, promise: Promise ->\n      try { promise.resolve(scanner.scan(options)) } catch (error: Exception) { Log.e("scan", "failed", error) }',
      ),
      "unsettled-promise: `scanAsync` catches the failure here with `promise` still open, so `await` in JavaScript waits forever. Reject it with the error.",
    ],
  ])("reports %s", (_name, files, expected) => {
    expect(problemsOf(files)).toStrictEqual([expected]);
  });

  it("points at the line in TypeScript", () => {
    write(edit(EXPO, KOTLIN, '"isReady"', '"isready"'));
    expect(checkNativeModules([root]).problems).toStrictEqual([
      expect.objectContaining({ kind: "missing-native", file: path.join(root, TS), line: 6 }),
    ]);
  });

  it("reads the calls of a module that has no type", () => {
    const untyped: Files = {
      ...without(EXPO, "src/Scanner.types.ts"),
      [TS]: 'import { requireNativeModule } from "expo";\nexport default requireNativeModule("Scanner");\n',
      "src/index.ts": `import Scanner from "./ScannerModule";
export const start = () => Scanner.scanAsnyc({ depth: 1 });
export const listen = (run: () => void) => Scanner.addListener("onDone", run);
export const version = Scanner.version;
`,
    };
    expect(problemsOf(untyped).map((problem) => problem.split(",")[0])).toStrictEqual([
      'missing-native: "Scanner" has no `scanAsnyc` in Swift',
      'missing-event: "Scanner" never declares the event `onDone` in Swift',
    ]);
  });

  it("reads a type that another file has, behind `import { type … }`", () => {
    const imported: Files = {
      ...EXPO,
      [TS]: 'import { requireNativeModule } from "expo";\nimport { type ScannerModule } from "./Scanner.types";\nexport const Scanner = requireNativeModule<ScannerModule>("Scanner");\n',
      "src/Scanner.types.ts":
        "export type ScannerModule = {\n  isReady: () => boolean;\n  resetAsync: () => Promise<void>;\n};\n",
    };
    expect(problemsOf(imported)).toStrictEqual([expect.stringContaining("no `resetAsync` in Swift, Kotlin or Java")]);
  });

  it("asks one platform for what the comment gives to it", () => {
    const only = edit(EXPO, TS, "@platform ios", "iOS only: Android has no paper.");
    expect(problemsOf(only)).toStrictEqual([]);
  });

  it("lets untyped code read a constant that one platform has", () => {
    const untyped: Files = {
      ...without(EXPO, "src/Scanner.types.ts"),
      [KOTLIN]: (EXPO[KOTLIN] ?? "").replace('Constant("version") { "1.0" }', ""),
      [TS]: 'import { requireNativeModule } from "expo";\nconst Scanner = requireNativeModule("Scanner");\nexport const version = Scanner.version;\n',
    };
    expect(problemsOf(untyped)).toStrictEqual([]);
    expect(problemsOf(edit(untyped, TS, "Scanner.version", "Scanner.edition"))).toHaveLength(1);
  });

  it("trusts untyped code that asks whether a function is there", () => {
    const untyped: Files = {
      ...without(EXPO, "src/Scanner.types.ts"),
      [TS]: `import { requireNativeModule } from "expo";
const Scanner = requireNativeModule("Scanner");
export const print = () => {
  if (!Scanner.printAsync) throw new Error("Only the web can print");
  return Scanner.printAsync();
};
`,
    };
    expect(problemsOf(untyped)).toStrictEqual([]);
  });

  it("counts a class that the module gives to JavaScript", () => {
    const withClass = edit(
      edit(EXPO, TS, "  isReady(): boolean;", "  isReady(): boolean;\n  Page: typeof Page;"),
      SWIFT,
      'Name("Scanner")',
      'Name("Scanner")\n    Class("Page", Page.self) { Function("turn") {} }',
    );
    expect(problemsOf(withClass)).toStrictEqual([expect.stringContaining("no `Page` in Kotlin or Java")]);
  });

  it("asks each platform's own file for that platform only", () => {
    const split: Files = {
      ...edit(EXPO, TS, "  vibrate?: () => void;\n", ""),
      "src/Vibrate.android.ts":
        'import { requireNativeModule } from "expo";\nconst Scanner = requireNativeModule("Scanner");\nexport const vibrate = () => Scanner.vibrate();\n',
      "src/Vibrate.ios.ts": "export const vibrate = () => {};\n",
      "src/Vibrate.web.ts":
        'import { requireNativeModule } from "expo";\nexport default requireNativeModule("Nowhere");\n',
    };
    expect(problemsOf(split)).toStrictEqual([]);
  });

  it("lets a module exist on one platform when TypeScript asks whether it is there", () => {
    const android: Files = {
      ...without(without(EXPO, SWIFT), "ios/Scanner.podspec"),
      [CONFIG]: JSON.stringify({
        platforms: ["apple", "android"],
        android: { modules: ["com.example.scanner.ScannerModule"] },
      }),
      [TS]: 'import { requireOptionalNativeModule } from "expo";\nexport default requireOptionalNativeModule<{ isReady(): boolean }>("Scanner");\n',
      "ios/Other.swift": "class Other {}",
      "ios/Other.podspec": "",
    };
    expect(problemsOf(android)).toStrictEqual([]);
  });

  it("holds an optional module to its type where it exists", () => {
    const optional = edit(EXPO, TS, "default requireNativeModule", "default requireOptionalNativeModule");
    expect(problemsOf(edit(optional, KOTLIN, '"isReady"', '"isready"'))).toStrictEqual([
      expect.stringContaining("no `isReady` in Kotlin"),
    ]);
  });

  it("excuses only the untyped call that asks for the platform", () => {
    const untyped: Files = {
      ...without(EXPO, "src/Scanner.types.ts"),
      [TS]: `import { requireNativeModule } from "expo";
import { Platform } from "react-native";
const Scanner = requireNativeModule("Scanner");
export function vibrate() {
  if (Platform.OS === "android") Scanner.vibrate();
}
export function paperSizeAsync() {
  return Scanner.paperSizeAsync();
}
`,
    };
    expect(problemsOf(untyped)).toStrictEqual([expect.stringContaining("no `paperSizeAsync` in Kotlin")]);
  });

  it("leaves out a function of a view or a shared object, which no module call reaches", () => {
    const view = edit(
      EXPO,
      KOTLIN,
      'Function("isReady") { scanner != null }',
      'View(ScannerView::class) { AsyncFunction("isReady") { view: ScannerView -> view.ready } }',
    );
    expect(problemsOf(view)).toStrictEqual([expect.stringContaining("no `isReady` in Kotlin")]);
  });

  it("stays silent about events and constants that it can't read", () => {
    const dynamic = edit(
      edit(EXPO, SWIFT, 'Events("onProgress", "onFinish")', "Events(ScannerEvent.allCases.map(\\.rawValue))"),
      SWIFT,
      'Constant("version") { "1.0 (don\'t parse)" }',
      "Constants(ScannerInfo.all)",
    );
    expect(problemsOf(dynamic)).toStrictEqual([]);
  });

  it("lets a sync function start blocking work on another thread", () => {
    const started = edit(
      EXPO,
      SWIFT,
      "return self.scanner != nil",
      "DispatchQueue.global().async { self.cache = try? Data(contentsOf: self.url) }\n      return true",
    );
    expect(problemsOf(started)).toStrictEqual([]);
  });

  it("takes an exception with a reason, for one kind of problem", () => {
    const waits = (comment: string): Files =>
      edit(EXPO, KOTLIN, "scanner != null", `\n      ${comment}\n      runBlocking { api.status() }`);
    expect(problemsOf(waits("// native-modules: allow blocking-sync -- the name says Sync"))).toStrictEqual([]);
    expect(problemsOf(waits("// native-modules: allow blocking-sync"))).toHaveLength(1);
    expect(problemsOf(waits("// native-modules: allow missing-event -- another kind"))).toHaveLength(1);
  });

  it("trusts a promise that goes to another function", () => {
    const passed = edit(
      EXPO,
      KOTLIN,
      "Coroutine { options: ScanOptions ->\n      scanner.scan(options)",
      "{ options: ScanOptions, promise: Promise ->\n      if (scanner == null) return@AsyncFunction\n      scanner.scan(options, promise)",
    );
    expect(problemsOf(passed)).toStrictEqual([]);
  });
});

const EXPO_V2: Files = {
  [CONFIG]: JSON.stringify({ platforms: ["apple", "android"] }),
  "ios/Light.podspec": "",
  "android/build.gradle.kts": "",
  "src/Light.ts": `import { requireNativeModule } from "expo";
const Light = requireNativeModule<{ isOn: boolean; import(): void; toggleAsync(on: boolean): Promise<void> }>("Light");
export const watch = (run: () => void) => Light.addListener("change", run);
export default Light;
`,
  "ios/LightModule.swift": `@ExpoModule("Light")
public final class LightModule: Module {
  @JS
  var isOn: Bool { device.isOn }

  @JS("import")
  func importSettings() {}

  @JS
  @MainActor
  func toggleAsync(on: Bool) async throws { try Data(contentsOf: url) }

  @Event
  var onChange: (LightEvent) -> Void
}
`,
  "android/src/main/java/com/example/Light.kt": `package com.example

internal const val CHANGE = "change"

@ExpoModule
class Light : Module() {
  @JS
  val isOn: Boolean get() = device.isOn

  @JS
  fun \`import\`() {}

  @JS
  suspend fun toggleAsync(on: Boolean) { file.readBytes() }

  @Event(name = CHANGE)
  private val onLightChange = event<LightEvent>()
}
`,
};

describe("Expo modules with the 2.0 API", () => {
  it("passes a package whose three sides agree", () => {
    expect(problemsOf(EXPO_V2)).toStrictEqual([]);
  });

  it("reports a function without `@JS`, and an event under another name", () => {
    const swift = "ios/LightModule.swift";
    const files = edit(
      edit(EXPO_V2, swift, "@JS\n  @MainActor", "@MainActor"),
      swift,
      "@Event\n",
      '@Event("changed")\n',
    );
    expect(problemsOf(files).map((problem) => problem.split(",")[0])).toStrictEqual([
      'missing-native: "Light" has no `toggleAsync` in Swift',
      'missing-event: "Light" never declares the event `change` in Swift',
    ]);
  });

  it("reads a class that has both `definition()` and `@JS`", () => {
    const swift = "ios/LightModule.swift";
    const mixed = edit(
      edit(EXPO_V2, swift, '@ExpoModule("Light")', '@ExpoModule("Light", classes: [Lamp.self])'),
      swift,
      "  @JS\n  var isOn: Bool { device.isOn }",
      '  public func definition() -> ModuleDefinition {\n    Name("Light")\n    Property("isOn") { true }\n  }',
    );
    expect(
      problemsOf(edit(mixed, "src/Light.ts", "isOn: boolean;", "isOn: boolean; Lamp?: typeof Lamp;")),
    ).toStrictEqual([]);
  });

  it("reports a `modules` list that turns the scan off", () => {
    const listed = edit(EXPO_V2, CONFIG, '"platforms"', '"apple":{"modules":[]},"platforms"');
    expect(problemsOf(listed)).toStrictEqual([
      "unregistered: `LightModule` isn't in `apple.modules` of expo-module.config.json, so the app doesn't load it.",
    ]);
  });

  it("reports a sync `@JS` function that reads a file", () => {
    const kotlin = "android/src/main/java/com/example/Light.kt";
    expect(problemsOf(edit(EXPO_V2, kotlin, "suspend fun", "fun"))).toStrictEqual([
      "blocking-sync: `toggleAsync` is synchronous and calls `file.readBytes()`, so the JavaScript thread stands still until it returns. Make it a `suspend fun`.",
    ]);
  });
});

const NITRO_KOTLIN = "android/src/main/java/com/margelo/nitro/image/HybridImage.kt";
const NITRO: Files = {
  "nitro.json": JSON.stringify({
    autolinking: {
      Image: {
        ios: { language: "swift", implementationClassName: "HybridImage" },
        android: { language: "kotlin", implementationClassName: "HybridImage" },
      },
      Hasher: { all: { language: "c++", implementationClassName: "HybridHasher" } },
    },
  }),
  "NitroImage.podspec": "",
  "android/build.gradle": "",
  "src/specs/Image.nitro.ts": `import type { HybridObject } from "react-native-nitro-modules";

export interface Image extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  readonly width: number;
  isOpaque: boolean;
  crop(x: number, y: number): Image;
  saveAsync(path: string): Promise<void>;
}
`,
  "src/specs/Hasher.nitro.ts": `import type { HybridObject } from "react-native-nitro-modules";

export interface Hasher extends HybridObject<{ ios: "c++"; android: "c++" }> {
  readonly rounds: number;
  hash(text: string): string;
}
`,
  "src/index.ts": `import { NitroModules } from "react-native-nitro-modules";
import type { Image } from "./specs/Image.nitro";
export const image = NitroModules.createHybridObject<Image>("Image");
`,
  "ios/HybridImage.swift": `class HybridImage: HybridImageSpec {
  let width: Double = 1
  var isOpaque = true
  func crop(x: Double, y: Double) throws -> any HybridImageSpec { self }
}

extension HybridImage {
  func saveAsync(path: String) throws -> Promise<Void> {
    return Promise.async { try self.data.write(to: URL(fileURLWithPath: path)) }
  }
}
`,
  [NITRO_KOTLIN]: `package com.margelo.nitro.image

class HybridImage : HybridImageSpec() {
  override val width: Double = 1.0
  override var isOpaque: Boolean = true
  override fun crop(x: Double, y: Double): HybridImageSpec = this
  override fun saveAsync(path: String): Promise<Unit> {
    val promise = Promise<Unit>()
    thread {
      try { write(path); promise.resolve(Unit) } catch (e: Throwable) { promise.reject(e) }
    }
    return promise
  }
}
`,
  "cpp/HybridHasher.hpp": `class HybridHasher final : public HybridHasherSpec {
public:
  double getRounds() override { return 10; }
  std::string hash(const std::string& text) override;
};
`,
};

describe("Nitro modules", () => {
  it("passes a package whose three sides agree", () => {
    expect(problemsOf(NITRO)).toStrictEqual([]);
  });

  it.each<[string, Files, string]>([
    [
      "a method that Kotlin lacks",
      edit(NITRO, NITRO_KOTLIN, "override fun crop(", "fun cropped("),
      "missing-native: `HybridImage` has no `crop` in Kotlin or Java, and the spec `Image` asks for it. The Android build fails once `nitrogen` runs.",
    ],
    [
      "a property that C++ lacks",
      edit(NITRO, "cpp/HybridHasher.hpp", "getRounds", "getLaps"),
      "missing-native: `HybridHasher` has no `rounds` in C++, and the spec `Hasher` asks for it. The iOS build fails once `nitrogen` runs.",
    ],
    [
      "a class that is gone",
      without(NITRO, "ios/HybridImage.swift"),
      "missing-module: No Swift class is called `HybridImage`, which implements `Image` on iOS.",
    ],
    [
      "an object that nitro.json leaves out",
      edit(NITRO, "src/index.ts", '<Image>("Image")', '<Image>("ImageFactory")'),
      'unregistered: `createHybridObject("ImageFactory")` throws: `autolinking` in nitro.json has no "ImageFactory".',
    ],
    [
      "a leftover of the bridge",
      {
        ...NITRO,
        "android/src/main/java/Old.kt":
          "class Old(c: ReactApplicationContext) : ReactContextBaseJavaModule(c) {\n  @ReactMethod fun crop() {}\n}\n",
      },
      "legacy-bridge: `ReactContextBaseJavaModule` puts this class on the legacy bridge, beside the package's Nitro module. Move what is left of it into the module, and delete it.",
    ],
    [
      "a sync method that sleeps",
      edit(
        NITRO,
        NITRO_KOTLIN,
        "HybridImageSpec = this",
        "HybridImageSpec {\n    Thread.sleep(100)\n    return this\n  }",
      ),
      "blocking-sync: `crop` is synchronous and calls `Thread.sleep()`, so the JavaScript thread stands still until it returns. Return a `Promise` in the spec.",
    ],
    [
      "a promise that a failure leaves open",
      edit(NITRO, NITRO_KOTLIN, "promise.reject(e)", 'Log.e("image", "failed", e)'),
      "unsettled-promise: `saveAsync` catches the failure here with `promise` still open, so `await` in JavaScript waits forever. Reject it with the error.",
    ],
  ])("reports %s", (_name, files, expected) => {
    expect(problemsOf(files)).toContain(expected);
  });
});

const TURBO_KOTLIN = "android/src/main/java/com/example/wallet/WalletModule.kt";
const TURBO: Files = {
  "package.json": JSON.stringify({
    name: "wallet",
    codegenConfig: { name: "WalletSpec", type: "modules", jsSrcsDir: "src" },
  }),
  "wallet.podspec": "",
  "android/build.gradle": "",
  "src/NativeWallet.ts": `import type { CodegenTypes, TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";

export interface Spec extends TurboModule {
  readonly getConstants: () => { currency: string };
  readonly onPaid: CodegenTypes.EventEmitter<{ id: string }>;
  balance(): number;
  pay: (amount: number) => Promise<string>;
  addListener(name: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>("Wallet");
`,
  "ios/Wallet.h": "@interface Wallet : NativeWalletSpecBase <NativeWalletSpec>\n@end\n",
  "ios/Wallet.mm": `#import "Wallet.h"

@implementation Wallet
RCT_EXPORT_MODULE()
#pragma mark - Don't stop here

- (facebook::react::ModuleConstants<JS::NativeWallet::Constants>)getConstants { return {}; }

- (NSNumber *)balance {
  return @(1);
}

RCT_EXPORT_METHOD(pay:(double)amount
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  [self.store pay:amount completion:^(NSString *receipt, NSError *error) {
    if (error) { reject(@"ERR_PAY", error.localizedDescription, error); return; }
    [self emitOnPaid:@{ @"id" : receipt }];
    resolve(receipt);
  }];
}
@end
`,
  [TURBO_KOTLIN]: `package com.example.wallet

class WalletModule(context: ReactApplicationContext) : NativeWalletSpec(context) {
  override fun getTypedExportedConstants() = mapOf("currency" to "ILS")
  override fun balance(): Double = 1.0
  override fun pay(amount: Double, promise: Promise) {
    store.pay(amount, onDone = { promise.resolve(it); emitOnPaid(it) }, onError = { promise.reject(it) })
  }
  override fun addListener(name: String) {}
  override fun removeListeners(count: Double) {}
}
`,
  "android/src/main/java/com/example/wallet/WalletPackage.kt": "class WalletPackage : BaseReactPackage() {}\n",
};

describe("Turbo Modules", () => {
  it("passes a package whose three sides agree", () => {
    expect(problemsOf(TURBO)).toStrictEqual([]);
  });

  it.each<[string, Files, string]>([
    [
      "a method that Objective-C lacks",
      edit(TURBO, "ios/Wallet.mm", "RCT_EXPORT_METHOD(pay:", "RCT_EXPORT_METHOD(charge:"),
      'missing-native: "Wallet" has no `pay` in Objective-C++, and the spec asks for it. On iOS the call throws.',
    ],
    [
      "a method that Kotlin lacks",
      edit(TURBO, TURBO_KOTLIN, "override fun balance", "private fun balances"),
      'missing-native: "Wallet" has no `balance` in Kotlin or Java, and the spec asks for it. The Android build fails.',
    ],
    [
      "an event that nothing sends",
      edit(TURBO, TURBO_KOTLIN, "emitOnPaid(it)", "log(it)"),
      'missing-event: "Wallet" never calls `emitOnPaid` in Kotlin or Java, so on Android a listener of `onPaid` never runs.',
    ],
    [
      "no codegenConfig",
      { ...TURBO, "package.json": JSON.stringify({ name: "wallet" }) },
      "unregistered: package.json has no `codegenConfig`, so nothing generates `NativeWalletSpec`.",
    ],
    [
      "no React package",
      without(TURBO, "android/src/main/java/com/example/wallet/WalletPackage.kt"),
      'unregistered: No `ReactPackage` in Kotlin or Java hands "Wallet" to React Native, so on Android `getEnforcing` throws.',
    ],
    [
      "a class that React Native never sees on iOS",
      edit(TURBO, "ios/Wallet.mm", "RCT_EXPORT_MODULE()\n", ""),
      'unregistered: Nothing registers "Wallet" on iOS: add `RCT_EXPORT_MODULE()`, or `codegenConfig.ios.modulesProvider` in package.json.',
    ],
    [
      "a leftover of the bridge",
      { ...TURBO, "ios/Old.m": "@implementation Old\nRCT_EXPORT_MODULE()\nRCT_EXPORT_METHOD(pay) {}\n@end\n" },
      "legacy-bridge: `RCT_EXPORT_MODULE` puts this class on the legacy bridge, beside the package's Turbo Module. Move what is left of it into the module, and delete it.",
    ],
    [
      "a sync method that waits",
      edit(
        TURBO,
        "ios/Wallet.mm",
        "return @(1);",
        "dispatch_semaphore_wait(lock, DISPATCH_TIME_FOREVER);\n  return @(1);",
      ),
      "blocking-sync: `balance` is synchronous and calls `dispatch_semaphore_wait()`, so the JavaScript thread stands still until it returns. Return a `Promise` in the spec.",
    ],
    [
      "a failure that leaves its promise open",
      edit(TURBO, "ios/Wallet.mm", 'reject(@"ERR_PAY", error.localizedDescription, error); return;', "return;"),
      "unsettled-promise: `pay` returns here with `resolve` and `reject` unused, so `await` in JavaScript waits forever. Reject it first.",
    ],
  ])("reports %s", (_name, files, expected) => {
    expect(problemsOf(files)).toStrictEqual([expected]);
  });

  it("doesn't take another class's method for the module's", () => {
    const helpers: Files = {
      ...edit(
        edit(TURBO, TURBO_KOTLIN, "override fun balance", "private fun balances"),
        "ios/Wallet.mm",
        "RCT_EXPORT_METHOD(pay:",
        "RCT_EXPORT_METHOD(charge:",
      ),
      "ios/Store.swift": "class Store {\n  func pay(amount: Double) {}\n}\n",
      "android/src/main/java/com/example/wallet/Store.kt": "class Store {\n  fun balance(): Double = 1.0\n}\n",
    };
    expect(problemsOf(helpers)).toStrictEqual([
      expect.stringContaining("no `balance` in Kotlin"),
      expect.stringContaining("no `pay` in Objective-C++"),
    ]);
  });

  it("doesn't take codegen's abstract class for the module", () => {
    const generated: Files = {
      ...edit(TURBO, TURBO_KOTLIN, "override fun balance", "private fun balances"),
      "android/src/main/java/com/example/wallet/NativeWalletSpec.java":
        "public abstract class NativeWalletSpec extends ReactContextBaseJavaModule {\n  public abstract double balance();\n}\n",
    };
    expect(problemsOf(generated)).toStrictEqual([expect.stringContaining("no `balance` in Kotlin")]);
  });

  it("leaves out what only the old architecture compiles", () => {
    const guarded = edit(
      edit(
        TURBO,
        "ios/Wallet.mm",
        "- (NSNumber *)balance {\n  return @(1);\n}",
        "#ifndef RCT_NEW_ARCH_ENABLED\n- (NSNumber *)balance {\n  return @(1);\n}\n#endif",
      ),
      "ios/Wallet.mm",
      "@end",
      "@end\n",
    );
    expect(problemsOf(guarded)).toStrictEqual([expect.stringContaining("no `balance` in Objective-C++")]);
  });

  it("leaves out a spec for another system than a phone's", () => {
    const windows = {
      ...TURBO,
      "src/NativePrinter.windows.ts": (TURBO["src/NativeWallet.ts"] ?? "")
        .replaceAll("Wallet", "Printer")
        .replace("balance()", "print()"),
    };
    expect(problemsOf(windows)).toStrictEqual([]);
  });

  it("reads a module whose base class is the package's own", () => {
    const own: Files = {
      ...edit(TURBO, TURBO_KOTLIN, "NativeWalletSpec(context)", "WalletSpec(context)"),
      "android/src/newarch/WalletSpec.kt":
        "abstract class WalletSpec(c: ReactApplicationContext) : NativeWalletSpec(c)\n",
    };
    const annotated = edit(own, TURBO_KOTLIN, "  override fun balance", "  @ReactMethod override fun balance");
    expect(problemsOf(annotated)).toStrictEqual([]);
  });

  it("asks one platform for a method that the spec gives to it", () => {
    const only = edit(
      TURBO,
      "src/NativeWallet.ts",
      "  balance(): number;",
      "  // Android only\n  tap(): void;\n  balance(): number;",
    );
    expect(problemsOf(only)).toStrictEqual([expect.stringContaining("no `tap` in Kotlin or Java")]);
  });

  it("reads a module that keeps its registration in `codegenConfig`", () => {
    const provider = edit(
      edit(TURBO, "ios/Wallet.mm", "RCT_EXPORT_MODULE()\n", ""),
      "package.json",
      '"type":"modules"',
      '"type":"modules","ios":{"modulesProvider":{"Wallet":"Wallet"}}',
    );
    expect(problemsOf(provider)).toStrictEqual([]);
  });

  it("reads one C++ class for both platforms", () => {
    const shared: Files = {
      ...without(without(without(TURBO, "ios/Wallet.mm"), "ios/Wallet.h"), TURBO_KOTLIN),
      "src/NativeWallet.ts": (TURBO["src/NativeWallet.ts"] ?? "").replace(/ {2}addListener[^}]*/, ""),
      "shared/Wallet.h":
        "class Wallet : public NativeWalletCxxSpec<Wallet> {\n  Constants getConstants(jsi::Runtime& rt);\n  double balance(jsi::Runtime& rt);\n  AsyncPromise<std::string> pay(jsi::Runtime& rt, double amount);\n  void paid() { emitOnPaid({}); }\n};\n",
    };
    expect(problemsOf(shared)).toStrictEqual([]);
  });
});

describe("the legacy bridge", () => {
  it("reports a package that has nothing else", () => {
    const files: Files = {
      "ios/Old.m": "@implementation Old\nRCT_EXPORT_MODULE()\n@end\n",
      "old.podspec": "",
      "src/index.ts": 'import { NativeModules } from "react-native";\nexport default NativeModules.Old;\n',
    };
    expect(problemsOf(files)).toStrictEqual([
      "legacy-bridge: `RCT_EXPORT_MODULE` puts this class on the legacy bridge. Write it as an Expo, Nitro or Turbo module.",
    ]);
  });

  it("leaves out a view's manager that extends another one of the package", () => {
    const files: Files = {
      ...TURBO,
      "ios/Page.h": "@interface PageManager : RCTViewManager\n@end\n",
      "ios/Modal.h": "@interface ModalManager : PageManager\n@end\n",
      "ios/Modal.mm": "@implementation ModalManager\nRCT_EXPORT_MODULE()\n@end\n",
    };
    expect(problemsOf(files)).toStrictEqual([]);
    expect(problemsOf(edit(files, "ios/Page.h", "RCTViewManager", "NSObject"))).toStrictEqual([
      expect.stringContaining("legacy-bridge"),
    ]);
  });

  it.each<[string, Files]>([
    [
      "of a Swift class, after a space",
      { "ios/Page.m": "@interface RCT_EXTERN_MODULE (Page, RCTViewManager)\n@end\n" },
    ],
    [
      "that C++ and Objective-C declare apart",
      {
        "ios/Page.h":
          "#if defined(__cplusplus)\n@interface Page : RCTViewManager\n#else\n@interface Page : NSObject\n#endif\n@end\n",
        "ios/Page.mm": "@implementation Page\nRCT_EXPORT_MODULE()\n@end\n",
      },
    ],
    ["of a Swift class", { "ios/Page.m": "@interface RCT_EXTERN_MODULE(PageManager, RCTViewManager)\n@end\n" }],
    [
      "that extends one of React Native's",
      {
        "ios/Label.h": "@interface Label : RCTTextViewManager\n@end\n",
        "ios/Label.m": "@implementation Label\nRCT_EXPORT_MODULE()\n@end\n",
      },
    ],
  ])("leaves out a view's manager %s", (_name, files) => {
    expect(problemsOf({ ...TURBO, ...files })).toStrictEqual([]);
  });

  it("reports a module that only mentions a view's manager", () => {
    const files: Files = {
      ...TURBO,
      "ios/PageManager.h": "@interface PageManager : RCTViewManager\n@end\n",
      "ios/PageManager.m": "@implementation PageManager\nRCT_EXPORT_MODULE()\n@end\n",
      "ios/Old.h": "@interface Old : NSObject\n@end\n",
    };
    for (const old of [
      "#import <Pkg/PageManager.h>\n@implementation Old\nRCT_EXPORT_MODULE()\n@end\n",
      "@implementation Old\nRCT_EXPORT_MODULE()\n- (Class)page { return [PageManager class]; }\n@end\n",
      `${files["ios/PageManager.m"] ?? ""}@implementation Old\nRCT_EXPORT_MODULE()\n@end\n`,
    ]) {
      expect(problemsOf({ ...files, "ios/Old.m": old }), old).toStrictEqual([expect.stringContaining("legacy-bridge")]);
    }
  });

  it("takes no other `Spec` and no file of the same name for a Turbo Module", () => {
    const old = (body: string): string =>
      `class Wallet(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {\n${body}\n}\n`;
    for (const body of [
      "  @ReactMethod fun open() {}",
      "  private val keys: KeyGenParameterSpec = make()\n  @ReactMethod fun open() {}",
    ]) {
      const files = { ...TURBO, "android/src/main/java/com/example/old/Wallet.kt": old(body) };
      expect(problemsOf(files), body).toStrictEqual([expect.stringContaining("legacy-bridge")]);
    }
  });

  it("finds codegen's class above the package's own, in any order", () => {
    const own: Files = {
      ...edit(TURBO, TURBO_KOTLIN, "NativeWalletSpec(context)", "Closeable, WalletBase(context)"),
      "android/src/main/java/com/example/wallet/WalletBase.kt":
        "abstract class WalletBase(c: ReactApplicationContext) : NativeWalletSpec(c)\n",
    };
    expect(
      problemsOf(edit(own, TURBO_KOTLIN, "  override fun balance", "  @ReactMethod override fun balance")),
    ).toStrictEqual([]);
  });

  it("doesn't put a method in the class without a block above it", () => {
    const method = "  override fun balance";
    const files = edit(TURBO, TURBO_KOTLIN, method, `  data class Opt(val depth: Int)\n\n  @ReactMethod\n${method}`);
    expect(problemsOf(files)).toStrictEqual([]);
  });

  it("reads codegen's class in Java, and the one that extends it", () => {
    const java = "android/src/main/java/com/example/wallet";
    const files: Files = {
      ...without(TURBO, TURBO_KOTLIN),
      [`${java}/NativeWalletSpec.java`]:
        "public abstract class NativeWalletSpec extends ReactContextBaseJavaModule implements TurboModule {\n  @ReactMethod public abstract double balance();\n}\n",
      [`${java}/WalletModule.java`]:
        "class WalletModule extends NativeWalletSpec {\n  public Map getTypedExportedConstants() { return MAP; }\n  @ReactMethod public double balance() { return 1; }\n  public void pay(double amount, Promise promise) { promise.resolve(1); emitOnPaid(amount); }\n  public void addListener(String name) {}\n  public void removeListeners(double count) {}\n}\n",
    };
    expect(problemsOf(files)).toStrictEqual([]);
  });
});

const missing = (name: string, language: string): unknown => expect.stringContaining(`no \`${name}\` in ${language}`);
const LIGHT_KOTLIN = "android/src/main/java/com/example/Light.kt";
const IMAGE_SWIFT = "ios/HybridImage.swift";
const IMAGE_TS = "src/specs/Image.nitro.ts";
const WALLET_IOS = "ios/Wallet.mm";
const READY_KOTLIN = 'Function("isReady") { scanner != null }';
const SCAN_KOTLIN = "Coroutine { options: ScanOptions ->\n      scanner.scan(options)";
const READY_SWIFT = "return self.scanner != nil";

/** The Kotlin side of `scanAsync` with this body, which holds `promise`. */
const scanWith = (body: string): Files =>
  edit(EXPO, KOTLIN, SCAN_KOTLIN, `{ options: ScanOptions, promise: Promise ->\n      ${body}`);
/** The Swift side of it. */
const scanInSwift = (body: string): Files => {
  const text = EXPO[SWIFT] ?? "";
  const from = text.indexOf("      guard let scanner");
  const to = text.indexOf('    AsyncFunction("paperSizeAsync")');
  return { ...EXPO, [SWIFT]: `${text.slice(0, from)}      ${body}\n    }\n\n${text.slice(to)}` };
};

describe("text that isn't code", () => {
  it.each<[string, Files]>([
    [
      "a TypeScript regex with a comment in it",
      edit(EXPO, TS, "declare class", "const GLOB = /[/*]/g;\ndeclare class"),
    ],
    ["a TypeScript regex with a backtick", edit(EXPO, TS, "declare class", "const TICK = /`/g;\ndeclare class")],
    [
      "a regex after `return`",
      edit(EXPO, TS, "declare class", "const tick = () => { return /[`/*]/; };\ndeclare class"),
    ],
  ])("reads what comes after %s", (_name, files) => {
    expect(problemsOf(files)).toStrictEqual([]);
    expect(problemsOf(edit(files, KOTLIN, '"isReady"', '"isready"'))).toStrictEqual([missing("isReady", "Kotlin")]);
  });

  it("takes no division and no closing tag for a regex", () => {
    const component = {
      ...edit(EXPO, KOTLIN, '"isReady"', '"isready"'),
      "src/Half.tsx": "export const half = (all: number) => <Text>{all / 2}</Text>; // `a / b`\n",
      [TS]: `const half = (4 + 4) / 2; const rest = half / 2; // it's one\n${EXPO[TS] ?? ""}`,
    };
    expect(problemsOf(component)).toStrictEqual([missing("isReady", "Kotlin")]);
  });

  it("reads a comment in a comment as Swift and Kotlin do", () => {
    const nested = `/* outer /* inner */ ${READY_KOTLIN} */`;
    expect(problemsOf(edit(EXPO, KOTLIN, READY_KOTLIN, nested))).toStrictEqual([missing("isReady", "Kotlin")]);
    const swift = edit(EXPO, SWIFT, 'Function("isReady")', '/* a /* b */ c */ Function("isReady")');
    expect(problemsOf(swift)).toStrictEqual([]);
  });

  it("ends a comment at the first end in Java", () => {
    const java: Files = {
      ...without(TURBO, TURBO_KOTLIN),
      "android/src/main/java/com/example/wallet/WalletModule.java":
        "/** Serves /api/* */\nclass WalletModule extends NativeWalletSpec {\n  public Map getTypedExportedConstants() { return MAP; }\n  public double balance() { return 1; }\n  public void pay(double amount, Promise promise) { store.pay(amount, promise); emitOnPaid(amount); }\n  public void addListener(String name) {}\n  public void removeListeners(double count) {}\n}\n",
    };
    expect(problemsOf(java)).toStrictEqual([]);
  });

  it("knows Kotlin's and Swift's raw strings, where `\\` escapes nothing", () => {
    const kotlin = edit(
      EXPO,
      KOTLIN,
      'Name("Scanner")',
      'Name("Scanner")\n    val root = """C:\\"""\n    val quoted = """a"""""',
    );
    expect(problemsOf(kotlin)).toStrictEqual([]);
    const swift = edit(
      EXPO,
      SWIFT,
      READY_SWIFT,
      `let shape = #"{"a": "}"#\n      let path = ##"C:\\"#}"##\n      ${READY_SWIFT}`,
    );
    expect(problemsOf(swift)).toStrictEqual([]);
  });

  it("takes no name from a text that is put together", () => {
    const events: Files = {
      ...without(EXPO, "src/Scanner.types.ts"),
      [TS]: `import { requireNativeModule } from "expo";\nconst Scanner = requireNativeModule("Scanner");\nexport const on = (name: string, run: () => void) => Scanner.addListener(\`on\${name}\`, run);\n`,
    };
    expect(problemsOf(events)).toStrictEqual([]);
    const kotlin = edit(EXPO, KOTLIN, 'Events("onProgress", FINISH_EVENT)', `Events("on$NAME", "on\${other}")`);
    expect(problemsOf(kotlin)).toStrictEqual([]);
  });

  it("reads the code in a text", () => {
    const waits = edit(EXPO, KOTLIN, "scanner != null", `"\${runBlocking { api.status("a") }}" == "on"`);
    expect(problemsOf(waits)).toStrictEqual([expect.stringContaining("calls `runBlocking`")]);
  });
});

describe("what belongs to a class", () => {
  it("doesn't take a local name for a member", () => {
    const swift = edit(
      edit(NITRO, IMAGE_SWIFT, "  let width: Double = 1\n", ""),
      IMAGE_SWIFT,
      "{ self }",
      "{\n    let width = 2.0\n    return self.scaled(width)\n  }",
    );
    expect(problemsOf(swift)).toStrictEqual([missing("width", "Swift")]);
  });

  it("doesn't take a call in a Java method for one of the class", () => {
    const java: Files = {
      ...without(TURBO, TURBO_KOTLIN),
      "android/src/main/java/com/example/wallet/WalletModule.java":
        "class WalletModule extends NativeWalletSpec {\n  public Map getTypedExportedConstants() { return MAP; }\n  public void pay(double amount, Promise promise) { promise.resolve(account.balance()); emitOnPaid(amount); }\n  public void addListener(String name) {}\n  public void removeListeners(double count) {}\n}\n",
    };
    expect(problemsOf(java)).toStrictEqual([missing("balance", "Kotlin or Java")]);
  });

  it("holds a class to its spec when an extension names the spec", () => {
    const split = edit(NITRO, IMAGE_SWIFT, "class HybridImage: HybridImageSpec {", "class HybridImage {");
    const conforming = edit(split, IMAGE_SWIFT, "extension HybridImage {", "extension HybridImage: HybridImageSpec {");
    expect(problemsOf(conforming)).toStrictEqual([]);
    expect(problemsOf(edit(conforming, IMAGE_SWIFT, "func crop(", "func cropped("))).toStrictEqual([
      missing("crop", "Swift"),
    ]);
  });

  it("counts a property of a Kotlin constructor", () => {
    const constructed = edit(
      edit(NITRO, NITRO_KOTLIN, "class HybridImage :", "class HybridImage(override val width: Double = 1.0) :"),
      NITRO_KOTLIN,
      "  override val width: Double = 1.0\n",
      "",
    );
    expect(problemsOf(constructed)).toStrictEqual([]);
    const plain = edit(constructed, NITRO_KOTLIN, "override val width", "width");
    expect(problemsOf(plain)).toStrictEqual([missing("width", "Kotlin")]);
  });

  it("names a module after the class around its definition", () => {
    const helper = (text: string): string => `${text}\n  private class Helper { val size = 1 }\n`;
    const kotlin = edit(EXPO, KOTLIN, "class ScannerModule : Module() {", helper("class ScannerModule : Module() {"));
    const swift = edit(
      kotlin,
      SWIFT,
      "class ScannerModule: Module {",
      "class ScannerModule: Module {\n  private class Helper {}",
    );
    expect(problemsOf(swift)).toStrictEqual([]);
    const extended = edit(
      EXPO,
      SWIFT,
      "class ScannerModule: Module {",
      "class ScannerModule: Module {}\nextension ScannerModule {",
    );
    expect(problemsOf(extended)).toStrictEqual([]);
  });

  it("names no module after a class without a block", () => {
    const definition = "  override fun definition() = ModuleDefinition {";
    const files = edit(
      edit(EXPO, KOTLIN, definition, `  data class Opt(val depth: Int)\n\n${definition}`),
      KOTLIN,
      "definition() = ModuleDefinition {",
      "definition(): ModuleDefinitionData { return ModuleDefinition {",
    );
    expect(
      problemsOf(edit(files, KOTLIN, "vibrator.vibrate(50) }\n  }", "vibrator.vibrate(50) }\n  } }")),
    ).toStrictEqual([]);
  });

  it("keeps the members of a class with `::class` in its header", () => {
    const header = edit(NITRO, NITRO_KOTLIN, "HybridImageSpec()", "HybridImageSpec(Image::class)");
    expect(problemsOf(header)).toStrictEqual([]);
  });

  it("takes the extension of a protocol for no module", () => {
    const protocol =
      "public extension AnyModule {\n  func definition() -> ModuleDefinition { ModuleDefinition {} }\n}\n";
    expect(problemsOf({ ...EXPO, "ios/AnyModule.swift": protocol })).toStrictEqual([]);
  });

  it("says nothing about constants whose names the code makes", () => {
    const made = "constants.forEach { Constant(it.key) { it.value } }";
    expect(problemsOf(edit(EXPO, KOTLIN, 'Constant("version") { "1.0" }', made))).toStrictEqual([]);
  });

  it("reads `name =` and a type parameter of the 2.0 API", () => {
    const named = edit(
      edit(EXPO_V2, LIGHT_KOTLIN, "@ExpoModule\nclass Light ", '@ExpoModule(name = "Light")\nclass LightModule '),
      LIGHT_KOTLIN,
      "  @JS\n  suspend fun toggleAsync(",
      "  @JS\n  suspend fun <T : Comparable<T>> toggleAsync(",
    );
    expect(problemsOf(named)).toStrictEqual([]);
  });

  it("reads indented Objective-C, and the macro that has a type first", () => {
    const balance = "- (NSNumber *)balance {\n  return @(1);\n}";
    expect(problemsOf(edit(TURBO, WALLET_IOS, balance, balance.replace("- (", "  - (")))).toStrictEqual([]);
    for (const type of ["NSNumber *", "NSDictionary<NSString *, id> *"]) {
      const macro = `RCT_EXPORT_SYNCHRONOUS_TYPED_METHOD(${type}, balance) {\n  return @(1);\n}`;
      expect(problemsOf(edit(TURBO, WALLET_IOS, balance, macro))).toStrictEqual([]);
    }
  });

  it("takes the keys of `Constants(…)`, and not their values", () => {
    const constants = edit(
      edit(EXPO, KOTLIN, 'Constant("version") { "1.0" }', 'Constants("version" to "isReady", "mode" to MODE)'),
      KOTLIN,
      READY_KOTLIN,
      "",
    );
    expect(problemsOf(constants)).toStrictEqual([missing("isReady", "Kotlin")]);
    const swift = edit(EXPO, SWIFT, 'Constant("version") { "1.0 (don\'t parse)" }', 'Constants(["version": "1.0"])');
    expect(problemsOf(swift)).toStrictEqual([]);
  });

  it("leaves out both forms of the old architecture, with an `#ifdef` inside", () => {
    const balance = "- (NSNumber *)balance {\n  return @(1);\n}";
    const debug = '#import "Old.h"\n#ifdef DEBUG\n  NSLog(@"old");\n#endif\n';
    const guards = [
      `#ifndef RCT_NEW_ARCH_ENABLED\n${debug}${balance}\n#endif`,
      `#ifdef RCT_NEW_ARCH_ENABLED\n#else\n${debug}${balance}\n#endif`,
      `#if !defined(RCT_NEW_ARCH_ENABLED)\n${debug}${balance}\n#endif // old`,
    ];
    for (const guard of guards) {
      expect(problemsOf(edit(TURBO, WALLET_IOS, balance, guard)), guard).toStrictEqual([
        missing("balance", "Objective-C++"),
      ]);
    }
    const both = `#ifndef RCT_NEW_ARCH_ENABLED\n${debug}#else\n${balance}\n#endif`;
    expect(problemsOf(edit(TURBO, WALLET_IOS, balance, both))).toStrictEqual([]);
  });
});

describe("what TypeScript says", () => {
  it("asks no phone for a member of another platform", () => {
    expect(
      problemsOf(edit(EXPO, TS, "  vibrate?:", "  /** @platform web */\n  share(): void;\n  vibrate?:")),
    ).toStrictEqual([]);
  });

  it("lets one phone go without a function that is called with `?.(`", () => {
    const untyped: Files = {
      ...without(EXPO, "src/Scanner.types.ts"),
      [TS]: 'import { requireNativeModule } from "expo";\nconst Scanner = requireNativeModule("Scanner");\nScanner.vibrate?.();\n',
    };
    expect(problemsOf(untyped)).toStrictEqual([]);
    expect(problemsOf(edit(untyped, TS, "vibrate?.()", "vibrate()"))).toStrictEqual([missing("vibrate", "Swift")]);
  });

  it("gives a comment at the end of a line to that line", () => {
    const trailing = edit(EXPO, TS, "  isReady(): boolean;", "  tap?(): void; // iOS only\n  isReady(): boolean;");
    const files = edit(
      edit(trailing, SWIFT, 'Name("Scanner")', 'Name("Scanner")\n    Function("tap") {}'),
      KOTLIN,
      '"isReady"',
      '"isready"',
    );
    expect(problemsOf(files)).toStrictEqual([missing("isReady", "Kotlin")]);
  });

  it("takes the promise of a callback for no result", () => {
    const sleeps = edit(
      NITRO,
      NITRO_KOTLIN,
      "HybridImageSpec = this",
      "HybridImageSpec {\n    Thread.sleep(100)\n    return this\n  }",
    );
    const callback = edit(
      sleeps,
      IMAGE_TS,
      "crop(x: number, y: number): Image;",
      "crop(onProgress: () => Promise<void>, y: number): Image;",
    );
    expect(problemsOf(callback)).toStrictEqual([expect.stringContaining("calls `Thread.sleep()`")]);
    const result = edit(
      sleeps,
      IMAGE_TS,
      "crop(x: number, y: number): Image;",
      "crop: (x: number, y: number) => Promise<Image>;",
    );
    expect(problemsOf(result)).toStrictEqual([]);
  });
});

describe("work that blocks", () => {
  it.each([
    ['File("/etc/hosts").readText() != ""', "readText()"],
    ["client.newCall(Request.Builder().url(link).build()).execute().isSuccessful", "newCall(…).execute()"],
    ["client.newCall(request).execute().isSuccessful", "newCall(…).execute()"],
    ["file.readText().isEmpty()", "file.readText()"],
    ["file!!.readText().isEmpty()", "file!!.readText()"],
    ["files[0].readText().isEmpty()", "readText()"],
  ])("reports %s", (code, call) => {
    expect(problemsOf(edit(EXPO, KOTLIN, "scanner != null", code))).toStrictEqual([
      expect.stringContaining(`calls \`${call}\``),
    ]);
  });
});

describe("a promise that stays open", () => {
  const returns = expect.stringContaining("returns here with `promise` still open") as unknown;
  const catches = expect.stringContaining("catches the failure here with `promise` still open") as unknown;

  it.each<[string, Files, unknown]>([
    [
      "a Swift `if` without parentheses",
      scanInSwift("if self.count < 1, let a = b[0] { return }\n      promise.resolve(1)"),
      returns,
    ],
    [
      "a Swift `catch` with a pattern",
      scanInSwift('do { promise.resolve(try scan()) } catch let error as ScanError { log("failed", error) }'),
      catches,
    ],
    [
      "a second early return in Kotlin",
      scanWith(
        'if (scanner == null) { promise.reject("a", "b", null); return@AsyncFunction }\n      if (options.depth == 0) return@AsyncFunction\n      promise.resolve(scanner.scan(options))',
      ),
      returns,
    ],
    [
      "the other branch of a settled one",
      scanWith('if (scanner != null) { promise.resolve(1) } else { log("none"); return@AsyncFunction }'),
      returns,
    ],
    [
      "an early return after a count that isn't the test",
      scanWith(
        "if (scanner == null) {\n        misses++\n        return@AsyncFunction\n      }\n      promise.resolve(1)",
      ),
      returns,
    ],
    ["a count up", scanWith("if (retries++ > 3) return@AsyncFunction\n      promise.resolve(1)"), returns],
    [
      "a countdown beside another test",
      scanWith("if (scanner == null || --left > 0) return@AsyncFunction\n      promise.resolve(1)"),
      returns,
    ],
    [
      "another case of a `when`",
      scanWith(
        "when (options.depth) {\n        1 -> { promise.resolve(1) }\n        2 -> { return@AsyncFunction }\n        else -> promise.resolve(3)\n      }",
      ),
      returns,
    ],
    [
      "another case of a `when` without blocks",
      scanWith(
        "when {\n        isQuick -> promise.resolve(1)\n        else -> return@AsyncFunction\n      }\n      log(1)",
      ),
      returns,
    ],
    [
      "another case of a Swift `switch`",
      scanInSwift("switch mode {\n      case .fast: promise.resolve(1)\n      case .deep: return\n      }"),
      returns,
    ],
    [
      "a callback that returns early",
      scanInSwift(
        "scanner.scan(options) { path, error in\n        guard let path else { return }\n        promise.resolve(path)\n      }",
      ),
      returns,
    ],
  ])("reports %s", (_name, files, expected) => {
    expect(problemsOf(files)).toStrictEqual([expected]);
  });

  it.each<[string, Files]>([
    [
      "a `return` of a filter",
      scanInSwift(
        "let found = pages.filter { page in\n        guard page.isOpen else { return false }\n        return page.isNew\n      }\n      promise.resolve(found)",
      ),
    ],
    [
      "a Kotlin lambda that leaves only itself",
      scanWith(
        "val found = pages.map { page ->\n        if (page.isOpen) { return@map 1 }\n        2\n      }\n      promise.resolve(found)",
      ),
    ],
    [
      "a return after the promise is settled",
      scanWith("promise.resolve(1)\n      if (options.isQuiet) { return@AsyncFunction }\n      log(1)"),
    ],
    [
      "a cleanup that fails after the promise is settled",
      scanWith('promise.resolve(1)\n      try { file.delete() } catch (e: Exception) { Log.w("scan", e) }'),
    ],
    [
      "a branch that may have settled it",
      scanWith(
        "if (options.isQuick) { promise.resolve(1) }\n      if (options.isQuick) { return@AsyncFunction }\n      promise.resolve(2)",
      ),
    ],
    ["a promise that is settled in a `return`", scanInSwift("return promise.resolve(scan())")],
    [
      "an early `return` that settles it",
      scanWith("if (options.isQuiet) return@AsyncFunction promise.resolve(1)\n      promise.resolve(2)"),
    ],
    [
      "an early `return` of work that settles it",
      scanInSwift("if isQuick {\n        return scan { promise.resolve($0) }\n      }\n      promise.resolve(2)"),
    ],
    [
      "a return after a `when` whose cases settle it",
      scanWith(
        "when (options.depth) {\n        1 -> promise.resolve(1)\n        else -> { promise.reject(error); return@AsyncFunction }\n      }\n      if (options.isQuiet) return@AsyncFunction\n      log(1)",
      ),
    ],
    [
      "a case that Swift falls through to",
      scanInSwift(
        "switch mode {\n      case .fast:\n        promise.resolve(1)\n        fallthrough\n      case .deep: return\n      }",
      ),
    ],
    ["a countdown in the test", scanWith("onEach { if (--left > 0) return@AsyncFunction\n      promise.resolve(1) }")],
    [
      "a callback that counts down to the last one",
      scanWith(
        "val left = AtomicInteger(2)\n      pages.forEach { it.load {\n        if (left.decrementAndGet() > 0) { return@AsyncFunction }\n        promise.resolve(1)\n      } }",
      ),
    ],
    [
      "a failure that goes on",
      scanWith("try { promise.resolve(scan()) } catch (e: Exception) { throw ScanFailed(e) }"),
    ],
  ])("passes %s", (_name, files) => {
    expect(problemsOf(files)).toStrictEqual([]);
  });

  it("passes a hand-made promise beside one that is ready", () => {
    const early = edit(
      NITRO,
      NITRO_KOTLIN,
      "    thread {",
      "    if (path.isEmpty()) return Promise.rejected(Error(path))\n    thread {",
    );
    expect(problemsOf(early)).toStrictEqual([]);
  });

  it("reports a hand-made promise that goes back before anything can settle it", () => {
    const early = edit(NITRO, NITRO_KOTLIN, "    thread {", "    if (path.isEmpty()) return promise\n    thread {");
    expect(problemsOf(early)).toStrictEqual([returns]);
    const started = edit(
      NITRO,
      NITRO_KOTLIN,
      "    thread {",
      "    if (path.isEmpty()) {\n      thread { promise.reject(Error(path)) }\n      return promise\n    }\n    thread {",
    );
    expect(problemsOf(started)).toStrictEqual([]);
  });

  it("knows where Java falls through to the next case", () => {
    const java = (first: string): Files => ({
      ...without(TURBO, TURBO_KOTLIN),
      "android/src/main/java/com/example/wallet/WalletModule.java": `class WalletModule extends NativeWalletSpec {\n  public Map getTypedExportedConstants() { return MAP; }\n  public double balance() { return 1; }\n  public void pay(double amount, Promise promise) {\n    emitOnPaid(amount);\n    switch (mode) {\n      case 1: promise.resolve(1);${first}\n      default: return;\n    }\n  }\n  public void addListener(String name) {}\n  public void removeListeners(double count) {}\n}\n`,
    });
    expect(problemsOf(java(""))).toStrictEqual([]);
    expect(problemsOf(java(" break;"))).toStrictEqual([returns]);
  });
});

describe("an exception", () => {
  const WAITS = "runBlocking { api.status() }";
  const ready = (code: string): Files => edit(EXPO, KOTLIN, READY_KOTLIN, code);
  const ALLOW = "native-modules: allow blocking-sync --";

  it.each<[string, string]>([
    ["no real reason", `// ${ALLOW} x\n    Function("isReady") { ${WAITS} }`],
    ["a placeholder", `// ${ALLOW} todo\n    Function("isReady") { ${WAITS} }`],
    ["a placeholder with more words", `// ${ALLOW} todo fix it\n    Function("isReady") { ${WAITS} }`],
    ["a short word for later", `// ${ALLOW} 後で\n    Function("isReady") { ${WAITS} }`],
    ["filler", `// ${ALLOW} aaaaaaa\n    Function("isReady") { ${WAITS} }`],
    ["a text that isn't a comment", `Function("isReady") { log("${ALLOW} the name says Sync"); ${WAITS} }`],
    ["the end of the line above", `val a = 1 // ${ALLOW} the name says Sync\n    Function("isReady") { ${WAITS} }`],
  ])("isn't taken with %s", (_name, code) => {
    expect(problemsOf(ready(code))).toStrictEqual([expect.stringContaining("blocking-sync")]);
  });

  it.each<[string, string]>([
    ["above", `// ${ALLOW} the name says Sync\n    Function("isReady") { ${WAITS} }`],
    ["in a block comment above", `/* ${ALLOW} the name says Sync */\n    Function("isReady") { ${WAITS} }`],
    ["with five letters of Japanese", `// ${ALLOW} 短い値だけ\n    Function("isReady") { ${WAITS} }`],
    ["at the end of the line", `Function("isReady") { ${WAITS} } // ${ALLOW} the name says Sync`],
  ])("is taken %s", (_name, code) => {
    expect(problemsOf(ready(code))).toStrictEqual([]);
  });
});

describe("files as they are on a disk", () => {
  it.each<[string, Files, string]>([
    ["expo-module.config.json", { ...EXPO, [CONFIG]: '{ "platforms": [ }' }, CONFIG],
    ["nitro.json", { ...NITRO, "nitro.json": "{" }, "nitro.json"],
    ["package.json", { ...TURBO, "package.json": "" }, "package.json"],
  ])("reports a broken %s, and nothing that follows from it", (_name, files, file) => {
    write(files);
    expect(checkNativeModules([root]).problems).toStrictEqual([
      {
        kind: "invalid-json",
        file: path.join(root, file),
        line: 1,
        message: expect.stringContaining(`${file} is no valid JSON`) as unknown,
      },
    ]);
  });

  it("leaves out the tests of a pod", () => {
    const mock = (EXPO[SWIFT] ?? "").replace("class ScannerModule", "class MockModule");
    expect(problemsOf({ ...EXPO, "ios/ScannerTests/MockModule.swift": mock })).toStrictEqual([]);
  });

  it("follows a link to a package", () => {
    write(
      Object.fromEntries(
        Object.entries(edit(EXPO, KOTLIN, '"isReady"', '"isready"')).map(([file, text]) => [
          `packages/scanner/${file}`,
          text,
        ]),
      ),
    );
    mkdirSync(path.join(root, "modules"));
    symlinkSync(path.join(root, "packages", "scanner"), path.join(root, "modules", "scanner"), "dir");
    expect(checkNativeModules([path.join(root, "modules")]).problems).toHaveLength(1);
    expect(checkNativeModules([path.join(root, "modules", "scanner")]).problems).toHaveLength(1);
  });

  it("reads each file of a package once, whatever links to it", () => {
    write(edit(EXPO, KOTLIN, '"isReady"', '"isready"'));
    write({ "shared/0/Old.m": "@implementation Old\nRCT_EXPORT_MODULE()\n@end\n" });
    const link = (target: string, name: string): void => {
      symlinkSync(target, path.join(root, name));
    };
    link("loop.ts", "src/loop.ts");
    link("nowhere.ts", "src/dangling.ts");
    link("../ScannerModule.kt", "src/gone.kt");
    for (let from = 0; from < 4; from += 1) {
      mkdirSync(path.join(root, "shared", String(from)), { recursive: true });
      for (let to = 0; to < 4; to += 1) link(`../${String(to)}`, `shared/${String(from)}/to${String(to)}`);
    }
    expect(checkNativeModules([root]).problems).toHaveLength(2);
  });

  it("doesn't leave the package through a link", () => {
    const legacy = "@implementation Old\nRCT_EXPORT_MODULE()\n@end\n";
    write(Object.fromEntries(Object.entries(EXPO).map(([file, text]) => [`packages/scanner/${file}`, text])));
    write({ "packages/other/Old.m": legacy, "packages/scanner/node_modules/old/Old.m": legacy });
    const inside = path.join(root, "packages", "scanner");
    symlinkSync("../..", path.join(inside, "src", "up"));
    symlinkSync("../node_modules/old", path.join(inside, "ios", "old"));
    expect(checkNativeModules([inside]).problems).toStrictEqual([]);
  });

  it("finds a config and a build file through a link", () => {
    write(without(EXPO, "android/build.gradle"));
    write({ "config/expo.json": EXPO[CONFIG] ?? "", "config/build.gradle": "" });
    rmSync(path.join(root, CONFIG));
    symlinkSync("config/expo.json", path.join(root, CONFIG));
    symlinkSync("../config/build.gradle", path.join(root, "android", "build.gradle"));
    expect(checkNativeModules([root]).problems).toStrictEqual([]);
  });

  it("passes over a folder of links that lead nowhere", () => {
    symlinkSync("loop", path.join(root, "loop"));
    expect(checkNativeModules([root]).packages).toStrictEqual([]);
  });
});

describe("the command", () => {
  const run = (...args: readonly string[]) =>
    spawnSync(process.execPath, [path.join(import.meta.dirname, "check-native-modules.ts"), ...args], {
      cwd: root,
      encoding: "utf8",
    });

  it("checks every package in a folder, and exits 0 when they agree", () => {
    for (const [name, files] of Object.entries({ scanner: EXPO, "@example/wallet": TURBO })) {
      write(Object.fromEntries(Object.entries(files).map(([file, text]) => [`modules/${name}/${file}`, text])));
    }
    const { status, stdout } = run("modules");
    expect({ status, stdout }).toStrictEqual({ status: 0, stdout: "2 packages with native modules: no problems.\n" });
  });

  it("follows a module through an import, with a path relative to here", () => {
    const untyped = {
      ...EXPO,
      [TS]: 'export default requireNativeModule("Scanner");\n',
      "src/index.ts": 'import Scanner from "./ScannerModule";\nScanner.nowhere();\n',
    };
    write(Object.fromEntries(Object.entries(untyped).map(([file, text]) => [`modules/scanner/${file}`, text])));
    expect(run("modules").stdout).toContain("modules/scanner/src/index.ts:2 missing-native");
  });

  it("prints file, line and problem, and exits 1", () => {
    const files = edit(EXPO, KOTLIN, '"isReady"', '"isready"');
    write(Object.fromEntries(Object.entries(files).map(([file, text]) => [`modules/scanner/${file}`, text])));
    const { status, stdout } = run("modules");
    expect(status).toBe(1);
    expect(stdout).toContain('modules/scanner/src/ScannerModule.ts:6 missing-native "Scanner" has no `isReady`');
  });

  it("exits 2 when it finds no native module, so a wrong path can't pass", () => {
    write({ "modules/README.md": "" });
    for (const { status, stderr } of [run("modules"), run("nowhere")]) {
      expect(status).toBe(2);
      expect(stderr).toContain("No native module");
    }
  });
});
