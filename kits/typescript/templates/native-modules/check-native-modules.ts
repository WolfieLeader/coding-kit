/**
 * Copy-and-adapt check that both sides of a native module agree: TypeScript, Swift or Objective-C++, and Kotlin or Java.
 *
 *   node scripts/native-modules/check-native-modules.ts modules
 *
 * No compiler sees an Expo module's two sides together, so a function that Kotlin spells differently is `undefined` on
 * Android, and nobody knows before a user taps. For Nitro and Turbo Modules, the native build finds it minutes later.
 * It reads text and runs no build. What it can't read, such as an event name that the code puts together, it leaves out.
 */
import { readdirSync, readFileSync, statSync, type Stats } from "node:fs";
import path from "node:path";

import {
  PLATFORMS,
  readContracts,
  returnsNothing,
  returnsPromise,
  type Contracts,
  type ExpoContract,
  type Member,
  type NitroContract,
  type Place,
  type Platform,
  type TurboContract,
} from "./contracts.ts";
import {
  blockingCall,
  openPromise,
  readClasses,
  readExpoModules,
  readObjectiveC,
  type ExpoModule,
  type NativeClass,
  type NativeFunction,
} from "./native.ts";
import { closeOf, lineOf, matchesIn, readSource, type Language, type SourceText } from "./source-text.ts";

export type ProblemKind =
  | "blocking-sync"
  | "invalid-json"
  | "legacy-bridge"
  | "missing-event"
  | "missing-module"
  | "missing-native"
  | "unregistered"
  | "unsettled-promise";

export interface Problem {
  readonly kind: ProblemKind;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export interface Report {
  /** The folders that hold a native module. */
  readonly packages: readonly string[];
  readonly problems: readonly Problem[];
}

const EXPO_CONFIG = "expo-module.config.json";
const LANGUAGES: Readonly<Record<string, Language>> = {
  ".cc": "c",
  ".cpp": "c",
  ".h": "c",
  ".hpp": "c",
  ".java": "java",
  ".kt": "kotlin",
  ".m": "c",
  ".mm": "c",
  ".swift": "swift",
  ".ts": "ts",
  ".tsx": "ts",
};
/**
 * Builds, tests and generated code, by their place in the package: `com/example/build` is a Kotlin package too.
 * `oldarch` is for apps without the New Architecture, which React Native 0.82 took away.
 */
const SKIPPED_FOLDER =
  /(?:^|\/)(?:\.[^/]*|__\w+__|androidTest|node_modules|nitrogen|Pods|\w*Tests)$|^(?:android\/)?(?:build|dist|examples?|tests?)$|^android\/src\/(?:oldarch|paper|test)$/;
const SKIPPED_FILE = /\.(?:d|test|spec)\.tsx?$/;
const OS: Readonly<Record<Platform, string>> = { android: "Android", ios: "iOS" };

interface Package {
  readonly folder: string;
  readonly files: readonly string[];
  /** The three configs of a package, by name. */
  readonly json: ReadonlyMap<string, Json>;
  /** Why a config can't be read. */
  readonly broken: ReadonlyMap<string, string>;
  readonly ts: readonly SourceText[];
  /** The sources that each phone's build compiles. Shared C++ is in both. */
  readonly native: Readonly<Record<Platform, readonly SourceText[]>>;
  /** The phones that the package has code for. */
  readonly platforms: readonly Platform[];
}

/** Through a link too. `undefined` for a link that leads nowhere, or to itself. */
function statOf(file: string): Stats | undefined {
  try {
    return statSync(file);
  } catch {
    return undefined;
  }
}
const isFile = (file: string): boolean => statOf(file)?.isFile() === true;
const isFolder = (folder: string): boolean => statOf(folder)?.isDirectory() === true;

/**
 * The files of a package, each once and under its own path. A link in it adds none: what it leads to is here already,
 * or belongs to something else.
 */
function listFiles(folder: string, prefix = ""): readonly string[] {
  return readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(prefix, entry.name);
    if (!entry.isDirectory()) return entry.isFile() ? [name] : [];
    return SKIPPED_FOLDER.test(name.replaceAll(path.sep, "/")) ? [] : listFiles(folder, name);
  });
}

/**
 * The source with what only the old architecture compiles blanked: React Native 0.82 and later always build with the
 * new one.
 */
function withoutOldArchitecture(source: string): string {
  if (!source.includes("RCT_NEW_ARCH_ENABLED")) return source;
  /** For each open `#if`, whether this part of it is the old architecture's. `undefined` when it asks something else. */
  const parts: (boolean | undefined)[] = [];
  return source
    .split("\n")
    .map((line) => {
      const [start = "", directive] = /^\s*#\s*(elif|else|endif|if|ifdef|ifndef)\b/.exec(line) ?? [];
      if (directive === undefined) return parts.includes(true) ? line.replaceAll(/\S/g, " ") : line;
      if (directive.startsWith("if")) {
        // `defined(RCT_NEW_ARCH_ENABLED) // Fabric` is the name alone.
        const asked = line
          .slice(start.length)
          .replace(/\/[/*].*$/, "")
          .replaceAll(/[\s()]|\bdefined\b/g, "");
        const isAlone = /^!?RCT_NEW_ARCH_ENABLED$/.test(asked);
        parts.push(isAlone ? (directive === "ifndef") !== asked.startsWith("!") : undefined);
      } else {
        const part = parts.pop();
        if (directive === "else") parts.push(part === undefined ? undefined : !part);
        else if (directive === "elif") parts.push(undefined);
      }
      return line;
    })
    .join("\n");
}

function platformsOfNative(file: string): readonly Platform[] {
  const folders = file.split(path.sep);
  if (/\.(?:java|kt)$/.test(file) || folders.includes("android")) return ["android"];
  if (/\.(?:mm?|swift)$/.test(file) || folders.some((name) => name === "ios" || name === "apple")) return ["ios"];
  return PLATFORMS;
}

function readPackage(folder: string): Package {
  const files = listFiles(folder);
  const ts: SourceText[] = [];
  const native: Record<Platform, SourceText[]> = { android: [], ios: [] };
  for (const file of files) {
    const language = LANGUAGES[path.extname(file)];
    if (language === undefined || SKIPPED_FILE.test(file)) continue;
    const text = withoutOldArchitecture(readFileSync(path.join(folder, file), "utf8"));
    const source = readSource(path.join(folder, file), text, language);
    if (language === "ts") ts.push(source);
    else for (const platform of platformsOfNative(file)) native[platform].push(source);
  }
  const json = new Map<string, Json>();
  const broken = new Map<string, string>();
  for (const file of [EXPO_CONFIG, "nitro.json", "package.json"].filter((name) => isFile(path.join(folder, name)))) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(path.join(folder, file), "utf8"));
      if (isJson(parsed)) json.set(file, parsed);
    } catch (error) {
      broken.set(file, error instanceof Error ? error.message : String(error));
    }
  }
  const platforms = PLATFORMS.filter((platform) => native[platform].length > 0);
  return { folder, files, json, broken, ts, native, platforms };
}

type Json = Readonly<Record<string, unknown>>;

const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const objectIn = (value: unknown, key: string): Json | undefined => {
  const found = isJson(value) ? value[key] : undefined;
  return isJson(found) ? found : undefined;
};
const listIn = (value: unknown, key: string): readonly unknown[] | undefined => {
  const found = isJson(value) ? value[key] : undefined;
  return Array.isArray(found) ? found : undefined;
};

/** `Swift`, `Kotlin or Java`, and `Swift, Kotlin or Java` for both. */
function languageOf(platforms: readonly Platform[], ios = "Swift"): string {
  if (platforms.length > 1) return `${ios}, Kotlin or Java`;
  return platforms[0] === "ios" ? ios : "Kotlin or Java";
}

const ALLOW = /native-modules: allow ([\w-]+) -- (.*)/g;
const NO_REASON =
  /^(?:(?:fixme|tbd|todo)\b|(?:because|fix later|hack|ignored?|later|legacy|needed|ok(?:ay)?|placeholder|reason|required|temp(?:orary)?|test(?:ing)?)\b[\s.:!-]*$)/i;

/** Whether a text says why: more than a `todo`, a few letters or `aaaaaaa`. Japanese says it in fewer than English. */
function isReason(text: string): boolean {
  const reason = text.replace(/\*\/.*$/, "").trim();
  const letters = reason.toLowerCase().match(/\p{L}/gu) ?? [];
  const dense = letters.filter((letter) => !/\p{Script=Latin}/u.test(letter));
  return !NO_REASON.test(reason) && letters.length + dense.length >= 6 && new Set(letters).size > 2;
}

/**
 * `// native-modules: allow blocking-sync -- the name says so`: a comment on the line, or one that has the line above to
 * itself.
 */
function isAllowed({ source, at }: Place, kind: ProblemKind): boolean {
  const { raw, text } = source;
  const start = raw.lastIndexOf("\n", at - 1) + 1;
  const above = start === 0 ? 0 : raw.lastIndexOf("\n", start - 2) + 1;
  const from = text.slice(above, start).trim() === "" ? above : start;
  const end = raw.indexOf("\n", at);
  const comments = raw
    .slice(from, end === -1 ? undefined : end)
    .split("")
    // `text` has a space where a comment is.
    .map((char, index) => (char !== "\n" && text[from + index] === char ? " " : char))
    .join("");
  return [...comments.matchAll(ALLOW)].some(([, allowed, reason = ""]) => allowed === kind && isReason(reason));
}

type Add = (kind: ProblemKind, place: Place | string, message: string) => void;

function checkNativeModule(pkg: Package): readonly Problem[] {
  const problems: Problem[] = [];
  const add: Add = (kind, place, message) => {
    if (typeof place !== "string" && isAllowed(place, kind)) return;
    const at =
      typeof place === "string"
        ? { file: path.join(pkg.folder, place), line: 1 }
        : { file: place.source.file, line: lineOf(place.source, place.at) };
    problems.push({ kind, ...at, message });
  };

  const contracts = readContracts(pkg.ts);
  const modules = {
    ios: readExpoModules(pkg.native.ios),
    android: readExpoModules(pkg.native.android),
  };
  const isExpo = modules.ios.length + modules.android.length > 0 || isFile(path.join(pkg.folder, EXPO_CONFIG));
  const isNitro = contracts.nitro.length > 0 || isFile(path.join(pkg.folder, "nitro.json"));

  for (const [file, why] of pkg.broken) add("invalid-json", file, `${file} is no valid JSON: ${why}.`);
  if (isExpo) checkExpo(pkg, contracts.expo, modules, add);
  if (isNitro) checkNitro(pkg, contracts, add);
  if (contracts.turbo.length > 0) checkTurbo(pkg, contracts.turbo, add);
  checkBuildFiles(pkg, add);
  const system = [
    ...(isExpo ? ["Expo module"] : []),
    ...(isNitro ? ["Nitro module"] : []),
    ...(contracts.turbo.length > 0 ? ["Turbo Module"] : []),
  ][0];
  checkLegacy(pkg, contracts.turbo, system, add);
  return problems.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** Autolinking looks for these two, and says nothing when one is missing. */
function checkBuildFiles(pkg: Package, add: Add): void {
  const has = (pattern: RegExp): boolean => pkg.files.some((file) => pattern.test(file));
  const config = pkg.json.get(EXPO_CONFIG);
  const android = objectIn(config, "android")?.["path"];
  const gradle = path.join(typeof android === "string" ? android : "android", "build.gradle");
  const isOwn = (platform: Platform): boolean =>
    pkg.native[platform].some(({ file }) => platformsOfNative(path.relative(pkg.folder, file)).length === 1);
  if (isOwn("ios") && !has(/\.podspec$|(?:^|[\\/])Package\.swift$/)) {
    add("unregistered", "ios", "The package has iOS code and no `.podspec`, so autolinking skips it on iOS.");
  }
  if (isOwn("android") && ![gradle, `${gradle}.kts`].some((file) => isFile(path.join(pkg.folder, file)))) {
    add(
      "unregistered",
      "android",
      `The package has Android code and no \`${gradle}\`, so autolinking skips it on Android.`,
    );
  }
}

function checkFunctions(
  functions: readonly NativeFunction[],
  isSync: (fn: NativeFunction) => boolean,
  fix: string,
  add: Add,
): void {
  for (const fn of functions) {
    const blocking = isSync(fn) ? blockingCall(fn) : undefined;
    if (blocking !== undefined) {
      const { call } = blocking;
      const message = `\`${fn.name}\` is synchronous and calls \`${call}\`, so the JavaScript thread stands still until it returns. ${fix}`;
      add("blocking-sync", blocking, message);
    }
    const open = openPromise(fn);
    if (open === undefined) continue;
    const { how, promise } = open;
    const waits = "so `await` in JavaScript waits forever";
    const still = promise.includes(" and ") ? `with ${promise} unused` : `with ${promise} still open`;
    const message = {
      catches: `\`${fn.name}\` catches the failure here ${still}, ${waits}. Reject it with the error.`,
      never: `\`${fn.name}\` never settles ${promise}, ${waits}. Resolve it, and reject it when the work fails.`,
      returns: `\`${fn.name}\` returns here ${still}, ${waits}. Reject it first.`,
    }[how];
    add("unsettled-promise", open, message);
  }
}

function checkExpo(
  pkg: Package,
  contracts: readonly ExpoContract[],
  modules: Readonly<Record<Platform, readonly ExpoModule[]>>,
  add: Add,
): void {
  checkExpoConfig(pkg, modules, add);
  for (const contract of contracts) {
    const { name } = contract;
    const found = new Map<Platform, ExpoModule>();
    for (const platform of PLATFORMS) {
      const module = modules[platform].find((candidate) => candidate.name === name);
      if (module !== undefined) found.set(platform, module);
    }
    const supported = contract.platforms.filter((platform) => pkg.platforms.includes(platform));
    const missing = supported.filter((platform) => !found.has(platform));
    if (missing.length > 0 && (found.size === 0 || !contract.isConditional)) {
      const where = missing.map((platform) => OS[platform]).join(" and ");
      const language = missing.length > 1 ? "native" : languageOf(missing);
      const message = `No ${language} module is called "${name}", so \`requireNativeModule\` throws on ${where}.`;
      add("missing-module", contract, message);
    }
    checkExpoMembers(contract, found, add);
    checkExpoEvents(contract, found, add);
  }
  for (const module of new Set([...modules.ios, ...modules.android])) {
    const fix = !module.isScanned
      ? "Make it an `AsyncFunction`."
      : `Make it ${module.source.file.endsWith(".swift") ? "`async`" : "a `suspend fun`"}.`;
    checkFunctions(module.members, (fn) => !fn.isAsync, fix, add);
  }
}

function checkExpoMembers(contract: ExpoContract, found: ReadonlyMap<Platform, ExpoModule>, add: Add): void {
  for (const member of contract.members) {
    const asked = PLATFORMS.filter(
      (platform) => member.platforms.includes(platform) && contract.platforms.includes(platform),
    );
    const isIn = (platform: Platform): boolean => {
      const module = found.get(platform);
      // A module that isn't there has its own report, and some constants have no name in the source.
      if (module === undefined || (!member.isCallable && module.hasUnknownConstants)) return true;
      return module.members.some(({ name }) => name === member.name);
    };
    const missing = asked.filter((platform) => !isIn(platform));
    const isMissingEverywhere =
      missing.length > 0 && missing.length === asked.filter((platform) => found.has(platform)).length;
    // Untyped code that reads a constant of one platform gets `undefined` on the other, and no crash.
    const isFine = member.isOptional || (!contract.isTyped && !member.isCallable);
    if (missing.length === 0 || (!isMissingEverywhere && isFine)) continue;
    const start = `"${contract.name}" has no \`${member.name}\` in ${languageOf(missing)}`;
    const isEverywhere = missing.length > 1;
    const message = isEverywhere
      ? `${start}, so it is always \`undefined\`. Write it, or take it out of the TypeScript type.`
      : `${start}, so on ${missing.map((platform) => OS[platform]).join("")} it is \`undefined\`. Write it, or mark it \`${member.name}?\` in TypeScript.`;
    add("missing-native", member, message);
  }
}

function checkExpoEvents(contract: ExpoContract, found: ReadonlyMap<Platform, ExpoModule>, add: Add): void {
  for (const event of contract.events) {
    const asked = PLATFORMS.filter(
      (platform) => event.platforms.includes(platform) && contract.platforms.includes(platform),
    );
    const missing = asked.filter((platform) => found.get(platform)?.events?.has(event.name) === false);
    const isElsewhere = asked.some((platform) => found.get(platform)?.events?.has(event.name) === true);
    if (missing.length === 0 || (isElsewhere && event.isOptional)) continue;
    const isScanned = missing.some((platform) => found.get(platform)?.isScanned === true);
    const where = missing.length > 1 ? "" : `on ${missing.map((platform) => OS[platform]).join("")} `;
    const message = `"${contract.name}" never declares the event \`${event.name}\` in ${languageOf(missing)}, so ${where}its listener never runs. ${isScanned ? "Declare it with `@Event`." : "Add it to `Events(…)`."}`;
    add("missing-event", event, message);
  }
}

/** The class names in a `modules` list: `com.example.ScannerModule`, or `{ class, name }`. */
function classesIn(list: readonly unknown[]): readonly string[] {
  return list.flatMap((entry) => {
    const name = typeof entry === "string" ? entry : isJson(entry) ? entry["class"] : undefined;
    return typeof name === "string" ? [name.split(/[.$]/).at(-1) ?? name] : [];
  });
}

function checkExpoConfig(pkg: Package, modules: Readonly<Record<Platform, readonly ExpoModule[]>>, add: Add): void {
  if (pkg.broken.has(EXPO_CONFIG)) return;
  const config = pkg.json.get(EXPO_CONFIG);
  if (config === undefined) {
    add("unregistered", ".", `The package has no ${EXPO_CONFIG}, so autolinking skips its modules.`);
    return;
  }
  const apple = objectIn(config, "apple") === undefined ? "ios" : "apple";
  const android = objectIn(config, "android");
  const projects = (listIn(android, "projects") ?? []).flatMap((project) => listIn(project, "modules") ?? []);
  const lists = {
    ios: { key: `${apple}.modules`, list: listIn(objectIn(config, apple), "modules") },
    android: { key: "android.modules", list: [...(listIn(android, "modules") ?? []), ...projects] },
  };
  for (const platform of PLATFORMS) {
    const { key, list } = lists[platform];
    const listed = classesIn(list ?? []);
    for (const module of modules[platform]) {
      // Autolinking finds `@ExpoModule` itself, and on iOS any list turns that off.
      const isFound = module.isScanned && (platform === "android" || list === undefined);
      if (isFound || listed.includes(module.className)) continue;
      add(
        "unregistered",
        module,
        `\`${module.className}\` isn't in \`${key}\` of ${EXPO_CONFIG}, so the app doesn't load it.`,
      );
    }
    if (pkg.native[platform].length === 0) continue;
    const declared = new Set(readClasses(pkg.native[platform]).map(({ name }) => name));
    for (const name of listed.filter((entry) => !declared.has(entry))) {
      const language = platform === "ios" ? "Swift" : "Kotlin or Java";
      const message = `${EXPO_CONFIG} lists \`${name}\`, and no ${language} file has that class. The ${OS[platform]} build fails.`;
      // A module left out of the list under its new name says the same.
      if (modules[platform].every(({ className }) => listed.includes(className)))
        add("unregistered", EXPO_CONFIG, message);
    }
  }
}

function checkNitro(pkg: Package, { nitro, created }: Contracts, add: Add): void {
  const autolinking = objectIn(pkg.json.get("nitro.json"), "autolinking");
  for (const { source, at, name } of created) {
    if (autolinking === undefined || autolinking[name] !== undefined) continue;
    const message = `\`createHybridObject("${name}")\` throws: \`autolinking\` in nitro.json has no "${name}".`;
    add("unregistered", { source, at }, message);
  }
  const classes = { ios: readClasses(pkg.native.ios), android: readClasses(pkg.native.android) };
  for (const spec of nitro) {
    const entry = objectIn(autolinking, spec.name);
    for (const platform of PLATFORMS) {
      const isAsked = Object.keys(spec.languages).length === 0 || spec.languages[platform] !== undefined;
      if (isAsked && pkg.native[platform].length > 0) {
        checkHybrid(spec, platform, classes[platform], implementationOf(entry, platform), add);
      }
    }
  }
}

/** The class that nitro.json names for an object, in the form of today or in the old one. */
function implementationOf(entry: Json | undefined, platform: Platform): string | undefined {
  const own = objectIn(entry, platform) ?? objectIn(entry, "all");
  const name = own?.["implementationClassName"] ?? entry?.[platform === "ios" ? "swift" : "kotlin"] ?? entry?.["cpp"];
  return typeof name === "string" ? name : undefined;
}

/** `getRounds`, `isOpaque` and `rounds` all stand for `rounds`. */
function hasMember(names: ReadonlySet<string>, member: Member, isCpp: boolean): boolean {
  if (names.has(member.name)) return true;
  const upper = member.name.charAt(0).toUpperCase() + member.name.slice(1);
  return isCpp && (names.has(`get${upper}`) || names.has(`is${upper}`));
}

function checkHybrid(
  spec: NitroContract,
  platform: Platform,
  classes: readonly NativeClass[],
  implementation: string | undefined,
  add: Add,
): void {
  const base = `Hybrid${spec.name}Spec`;
  const found = classes.find(({ name, heritage }) => name === implementation || heritage.split(/\W+/).includes(base));
  const isCpp = spec.languages[platform] === "c++" || /\.(?:cc|cpp|h|hpp)$/.test(found?.source.file ?? "");
  const language = isCpp ? "C++" : languageOf([platform]);
  const name = found?.name ?? implementation ?? `Hybrid${spec.name}`;
  if (found === undefined) {
    add(
      "missing-module",
      spec,
      `No ${language} class is called \`${name}\`, which implements \`${spec.name}\` on ${OS[platform]}.`,
    );
    return;
  }
  const parts = classes.filter((candidate) => candidate.name === found.name);
  const functions = parts.flatMap((part) => part.functions);
  // A class between this one and the spec can hold the rest. In Swift, an `extension` can name the spec.
  const isDirect = isCpp || parts.some(({ heritage }) => heritage.split(/\W+/).includes(base));
  const names = new Set(functions.map((fn) => fn.name));
  for (const member of spec.members) {
    if (!isDirect || hasMember(names, member, isCpp)) continue;
    const message = `\`${found.name}\` has no \`${member.name}\` in ${language}, and the spec \`${spec.name}\` asks for it. The ${OS[platform]} build fails once \`nitrogen\` runs.`;
    add("missing-native", member, message);
  }
  const sync = new Set(spec.members.filter((member) => !returnsPromise(member)).map((member) => member.name));
  checkFunctions(functions, (fn) => sync.has(fn.name), "Return a `Promise` in the spec.", add);
}

/** `RCTEventEmitter` has these on iOS. */
const EMITTER_METHODS = new Set(["addListener", "removeListeners"]);

function checkTurbo(pkg: Package, contracts: readonly TurboContract[], add: Add): void {
  const codegen = objectIn(pkg.json.get("package.json"), "codegenConfig");
  if (codegen === undefined && pkg.json.has("package.json")) {
    const specs = contracts.map(({ spec }) => `\`${spec}Spec\``).join(" and ");
    add("unregistered", "package.json", `package.json has no \`codegenConfig\`, so nothing generates ${specs}.`);
  }
  for (const contract of contracts) {
    for (const platform of pkg.platforms.filter((name) => contract.platforms.includes(name))) {
      const sources = pkg.native[platform];
      const shared = sources.filter(({ file }) => /\.(?:cc|cpp|h|hpp)$/.test(file));
      const isCpp = shared.some(({ code }) => code.includes(`${contract.spec}CxxSpec`));
      const functions = isCpp
        ? readClasses(shared).flatMap((part) => part.functions)
        : turboFunctions(contract, sources);
      checkTurboMembers(contract, platform, functions, sources, isCpp, add);
      if (!isCpp) checkTurboRegistration(contract, platform, sources, codegen, add);
    }
  }
}

/** The name of a class, with each class that extends it, directly or not. */
function withHeirs(base: string, classes: readonly Pick<NativeClass, "heritage" | "name">[]): ReadonlySet<string> {
  const names = new Set([base]);
  // A base class can come after the class that extends it.
  for (let known = 0; known < names.size;) {
    known = names.size;
    for (const { name, heritage } of classes)
      if (heritage.split(/\W+/).some((parent) => names.has(parent))) names.add(name);
  }
  return names;
}

/** The functions of the class that codegen's class is the base of, and of the package's own classes between the two. */
function turboFunctions({ spec }: TurboContract, sources: readonly SourceText[]): readonly NativeFunction[] {
  const base = `${spec}Spec`;
  const classes = readClasses(sources.filter(({ file }) => /\.(?:java|kt)$/.test(file)));
  const names = withHeirs(base, classes);
  const own = classes.filter(({ name }) => name !== base && names.has(name));
  const stem = (file: string): string => path.basename(file).replace(/\.\w+$/, "");
  const stems = new Set(sources.filter(({ code }) => code.includes(base)).map(({ file }) => stem(file)));
  const objectiveC = readObjectiveC(sources);
  const ownObjectiveC = objectiveC.filter(({ source }) => stems.has(stem(source.file)));
  return [
    ...(own.length > 0 ? own : classes).flatMap((part) => part.functions),
    ...(ownObjectiveC.length > 0 ? ownObjectiveC : objectiveC),
  ];
}

function checkTurboMembers(
  contract: TurboContract,
  platform: Platform,
  functions: readonly NativeFunction[],
  sources: readonly SourceText[],
  isCpp: boolean,
  add: Add,
): void {
  const names = new Set(functions.map(({ name }) => name));
  const language = isCpp ? "C++" : languageOf([platform], "Objective-C++");
  const { name } = contract;
  for (const member of contract.members) {
    if (/\bEventEmitter\s*</.test(member.type)) {
      const emit = `emit${member.name.charAt(0).toUpperCase()}${member.name.slice(1)}`;
      if (sources.some(({ code }) => code.includes(emit))) continue;
      const message = `"${name}" never calls \`${emit}\` in ${language}, so on ${OS[platform]} a listener of \`${member.name}\` never runs.`;
      add("missing-event", member, message);
      continue;
    }
    const isElsewhere = !member.platforms.includes(platform);
    const isInherited = platform === "ios" && EMITTER_METHODS.has(member.name);
    const isConstants =
      member.name === "getConstants" && (names.has("getTypedExportedConstants") || names.has("constantsToExport"));
    if (names.has(member.name) || isElsewhere || isInherited || isConstants || member.isOptional) continue;
    const result = platform === "android" || isCpp ? `The ${OS[platform]} build fails.` : "On iOS the call throws.";
    add(
      "missing-native",
      member,
      `"${name}" has no \`${member.name}\` in ${language}, and the spec asks for it. ${result}`,
    );
  }
  const isSync = (member: Member): boolean =>
    member.isCallable && !returnsPromise(member) && !returnsNothing(member) && member.name !== "getConstants";
  const sync = new Set(contract.members.filter(isSync).map((member) => member.name));
  const own = functions.filter((fn) => contract.members.some((member) => member.name === fn.name));
  checkFunctions(own, (fn) => sync.has(fn.name), "Return a `Promise` in the spec.", add);
}

function checkTurboRegistration(
  contract: TurboContract,
  platform: Platform,
  sources: readonly SourceText[],
  codegen: Json | undefined,
  add: Add,
): void {
  const { name } = contract;
  if (platform === "android") {
    if (sources.some(({ code }) => /\b\w*ReactPackage\b/.test(code))) return;
    const message = `No \`ReactPackage\` in Kotlin or Java hands "${name}" to React Native, so on Android \`getEnforcing\` throws.`;
    add("unregistered", contract, message);
    return;
  }
  const isProvided = objectIn(objectIn(codegen, "ios"), "modulesProvider")?.[name] !== undefined;
  if (isProvided || sources.some(({ code }) => /\bRCT_EXPORT_MODULE\w*/.test(code))) return;
  const message = `Nothing registers "${name}" on iOS: add \`RCT_EXPORT_MODULE()\`, or \`codegenConfig.ios.modulesProvider\` in package.json.`;
  add("unregistered", contract, message);
}

/** Objective-C's own part of a file: `@implementation Name … @end`. */
const IMPLEMENTATION = /@implementation\s+(\w+)/g;
const LEGACY = /\bRCT_(?:EXPORT|EXTERN)\w*MODULE\b|\bReactContextBaseJavaModule\b(?=\s*\()|@ReactMethod\b/g;
/** What an Objective-C class of the New Architecture has, in its `.mm` or in its `.h`. */
const TURBO_CLASS = /\bgetTurboModule\b|\bNative\w+Spec(?:Base)?\b|(?::|\bextends)\s*\w+Spec\b/;

/** Whether codegen's `NativeWalletSpec` is above a class of Kotlin or Java, or is that class. */
function extendsCodegen({ name, heritage }: NativeClass, classes: readonly NativeClass[], depth = 0): boolean {
  if (/^Native\w+Spec$/.test(name)) return true;
  // `: Closeable, WalletSpec(context)`, and `extends WalletSpec implements Closeable`.
  const parents = [...heritage.matchAll(/(?:[:,]|\b(?:extends|implements))\s*(\w+)/g)].map(([, parent = ""]) => parent);
  return parents.some((parent) => {
    const declared = classes.filter((other) => other.name === parent);
    if (declared.length === 0) return /Spec$/.test(parent);
    return depth < 20 && declared.some((other) => extendsCodegen(other, classes, depth + 1));
  });
}

/** Says whether the class that a macro of the bridge is in manages a view, which has nothing to do with functions. */
function viewManagersIn(sources: readonly SourceText[]): (source: SourceText, match: RegExpExecArray) => boolean {
  const interfaces = sources.flatMap((source) =>
    matchesIn(source, /@interface\s+(\w+)\s*:\s*(\w+)/g).map(([, name = "", base = ""]) => ({ name, base })),
  );
  const isManager = (name: string, depth = 0): boolean => {
    // Two for a class that an `#if` declares for C++ and for Objective-C.
    const declared = interfaces.filter((other) => other.name === name);
    // React Native's own, such as `RCTTextViewManager`.
    if (declared.length === 0) return depth > 0 && /ViewManager$/.test(name);
    return depth < 20 && declared.some(({ base }) => isManager(base, depth + 1));
  };
  return (source, match) => {
    // `RCT_EXTERN_MODULE(PageManager, RCTViewManager)` is all that Objective-C says about a Swift class.
    if (match[0].includes("EXTERN")) {
      const open = source.code.indexOf("(", match.index);
      const base =
        source.code
          .slice(open + 1, closeOf(source, open))
          .split(",")
          .at(-1) ?? "";
      return isManager(base.trim(), 1);
    }
    const own = matchesIn(source, IMPLEMENTATION, { start: 0, end: match.index }).at(-1)?.[1];
    return own !== undefined && isManager(own);
  };
}

/** A class on the legacy bridge. In a Turbo Module, `RCT_EXPORT_MODULE` and `RCT_EXPORT_METHOD` are still right. */
function checkLegacy(pkg: Package, turbo: readonly TurboContract[], system: string | undefined, add: Add): void {
  const stem = (file: string): string => file.replace(/\.\w+$/, "");
  const sources = [...new Set([...pkg.native.ios, ...pkg.native.android])];
  const isViewManager = viewManagersIn(sources);
  const classes = readClasses(sources.filter(({ file }) => /\.(?:java|kt)$/.test(file)));
  for (const source of sources) {
    const isObjectiveC = /\.mm?$/.test(source.file);
    const parts = sources.filter(
      ({ file }) => /\.(?:h|mm?)$/.test(file) && path.basename(stem(file)) === path.basename(stem(source.file)),
    );
    const isTurbo = (at: number): boolean => {
      if (isObjectiveC) return parts.some(({ code }) => TURBO_CLASS.test(code));
      const own = classes.findLast((part) => part.source === source && part.at < at && at < part.end);
      return own !== undefined && extendsCodegen(own, classes);
    };
    const found = matchesIn(source, LEGACY).find(
      (match) => !isViewManager(source, match) && !(turbo.length > 0 && isTurbo(match.index)),
    );
    if (found === undefined) continue;
    const start = `\`${found[0]}\` puts this class on the legacy bridge`;
    const message =
      system === undefined
        ? `${start}. Write it as an Expo, Nitro or Turbo module.`
        : `${start}, beside the package's ${system}. Move what is left of it into the module, and delete it.`;
    add("legacy-bridge", { source, at: found.index }, message);
  }
}

/** A folder with a native module: a config of one of the three systems, or code for a phone. */
function hasNativeModule(folder: string): boolean {
  if ([EXPO_CONFIG, "nitro.json"].some((file) => isFile(path.join(folder, file)))) return true;
  return ["ios", "apple", "android"].some((name) => isFolder(path.join(folder, name)));
}

/** The folder itself, or the packages in it: `modules/scanner`, and `modules/@example/scanner`. */
function findPackages(folder: string, depth = 0): readonly string[] {
  if (!isFolder(folder)) return [];
  if (hasNativeModule(folder)) return [folder];
  if (depth > 1) return [];
  return readdirSync(folder)
    .filter((entry) => !SKIPPED_FOLDER.test(entry))
    .flatMap((entry) => findPackages(path.join(folder, entry), depth + 1))
    .toSorted();
}

/** Checks each package in these folders. */
export function checkNativeModules(folders: readonly string[]): Report {
  const packages = folders.flatMap((folder) => findPackages(folder));
  return { packages, problems: packages.flatMap((folder) => checkNativeModule(readPackage(folder))) };
}

function main(folders: readonly string[]): number {
  const { packages, problems } = checkNativeModules(folders.length === 0 ? ["modules"] : folders);
  if (packages.length === 0) {
    console.error(`No native module in ${folders.join(", ") || "modules"}. Pass the folder that holds them.`);
    return 2;
  }
  for (const { file, line, kind, message } of problems) console.log(`${file}:${String(line)} ${kind} ${message}`);
  const count = `${String(packages.length)} ${packages.length === 1 ? "package" : "packages"} with native modules`;
  console.log(
    `${count}: ${problems.length === 0 ? "no" : String(problems.length)} ${problems.length === 1 ? "problem" : "problems"}.`,
  );
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
