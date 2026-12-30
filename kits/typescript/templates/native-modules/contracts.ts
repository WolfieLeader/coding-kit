import path from "node:path";

import { blockAfter, closeOf, matchesIn, skipSpace, stringAt, type SourceText, type Span } from "./source-text.ts";

/** What TypeScript says about the native side: the modules it asks for, with their functions, values and events. */

export type Platform = "android" | "ios";
export const PLATFORMS: readonly Platform[] = ["ios", "android"];

export interface Place {
  readonly source: SourceText;
  readonly at: number;
}

export interface Member extends Place {
  readonly name: string;
  /** `name?:` in a type, or a use beside a check of `Platform`: one phone can go without it. */
  readonly isOptional: boolean;
  readonly isCallable: boolean;
  /** Its type as text: `Promise<string>`, or `(amount: number) => Promise<string>`. */
  readonly type: string;
  /** From `@platform ios` or `iOS only` in its comment. Every platform without one. */
  readonly platforms: readonly Platform[];
}

/** One `requireNativeModule("Name")`. */
export interface ExpoContract extends Place {
  readonly name: string;
  readonly platforms: readonly Platform[];
  /** `requireOptionalNativeModule`, or a file that asks for the `Platform`: one phone can go without the module. */
  readonly isConditional: boolean;
  /** Whether TypeScript gives it a type. Without one, the members are what the code uses. */
  readonly isTyped: boolean;
  readonly members: readonly Member[];
  readonly events: readonly Member[];
}

/** One `interface Name extends HybridObject<…>`. */
export interface NitroContract extends Place {
  readonly name: string;
  /** `swift`, `kotlin` or `c++`, by platform. Empty when the spec doesn't say. */
  readonly languages: Readonly<Partial<Record<Platform, string>>>;
  readonly members: readonly Member[];
}

/** One `interface Spec extends TurboModule`. */
export interface TurboContract extends Place {
  /** `Wallet` in `getEnforcing<Spec>("Wallet")`. */
  readonly name: string;
  /** `NativeWallet`, the file's name, which codegen names its class after. */
  readonly spec: string;
  readonly platforms: readonly Platform[];
  readonly members: readonly Member[];
}

export interface Contracts {
  readonly expo: readonly ExpoContract[];
  readonly nitro: readonly NitroContract[];
  readonly turbo: readonly TurboContract[];
  /** Each `createHybridObject("Name")`. */
  readonly created: readonly (Place & { readonly name: string })[];
}

interface Declaration extends Place {
  readonly heritage: Span;
  readonly body: Span | undefined;
  /** What stands after `type Name =`. */
  readonly alias: Span | undefined;
}

/** What a file calls a module, and what it says about its type. */
interface Binding {
  readonly name: string | undefined;
  readonly picked: readonly Member[];
  readonly type: Span | undefined;
}

/** What every Expo module has from `EventEmitter`. */
const INHERITED = new Set([
  "addListener",
  "emit",
  "listenerCount",
  "removeAllListeners",
  "removeListener",
  "startObserving",
  "stopObserving",
]);

const DECLARATION = /\b(?:interface|class|type)\s+([\w$]+)/g;
const REQUIRE = /\brequire(Optional)?NativeModule\b(?=\s*[<(])/g;
const ACCESS = /([\w$]+)\s*(?:\?\.|!?\.)\s*([\w$]+)\s*(\??\.?\(|=(?!=))?/g;
const IMPORT = /\bimport\s+(?!type\b)(?:([\w$]+)[\s,]+)?(?:(\{[^{}]*\})\s*)?from\s*(?=["'])/g;
const KEY =
  /^(?:(?:abstract|async|declare|get|public|readonly|set|static)\s+(?=[\w$["']))*(?:([\w$]+)|\[\s*([\w$.]+)\s*\]|(?=["']))/;

const joinedEnd = /(?:[&|<,=:]|=>)\s*$/;
const joinedStart = /^\s*(?:[&|.?]|=>)/;

/** Where an entry of an object type, or a `type` alias, ends: at `;`, at `,`, or at a line that nothing goes on with. */
function entryEnd(source: SourceText, from: number, limit: number): number {
  for (let at = from; at < limit; at += 1) {
    const char = source.code[at] ?? "";
    if ("([{<".includes(char)) at = Math.min(closeOf(source, at), limit);
    else if (char === ";" || char === ",") return at;
    else if (
      char === "\n" &&
      !joinedEnd.test(source.code.slice(from, at)) &&
      !joinedStart.test(source.code.slice(at, limit))
    ) {
      if (source.code.slice(from, at).trim() !== "") return at;
    }
  }
  return limit;
}

/** The phones that a comment names, and none for `@platform web`. Every phone when it names no platform. */
function platformsIn(comment: string): readonly Platform[] {
  const words = [...comment.matchAll(/@platform\s+(\w+)|\b(android|ios)[ -]only\b/gi)];
  const said = new Set(words.map((match) => (match[1] ?? match[2] ?? "").toLowerCase()));
  return said.size === 0 ? PLATFORMS : PLATFORMS.filter((platform) => said.has(platform));
}

/** What is said about the entry from `start` to `end`: above it, and after it on its last line. */
function commentsOn({ raw, code }: SourceText, from: number, start: number, end: number): string {
  const above = raw.slice(from, start);
  // The rest of the line above is about the entry there.
  const isMidLine = from > 0 && raw[from - 1] !== "\n" && code[from - 1] !== "{";
  const lineStart = Math.max(start, raw.lastIndexOf("\n", end - 1) + 1);
  const found = raw.indexOf("\n", end);
  const lineEnd = found === -1 ? raw.length : found;
  const isLast = code.slice(end + 1, lineEnd).trim() === "";
  return `${isMidLine ? above.slice(Math.max(0, above.indexOf("\n"))) : above}\n${isLast ? raw.slice(lineStart, lineEnd) : ""}`;
}

/** The entries of `{ … }` in a type, an interface or a class. */
function membersOf(source: SourceText, body: Span, constants: ReadonlyMap<string, string>): readonly Member[] {
  const members: Member[] = [];
  let at = body.start;
  while (at < body.end) {
    const start = skipSpace(source, at);
    const end = entryEnd(source, start, body.end);
    const key = KEY.exec(source.code.slice(start, end));
    if (key !== null) {
      const literal = stringAt(source, start + key[0].length);
      const name = literal ?? key[1] ?? constants.get((key[2] ?? "").split(".").at(-1) ?? "");
      const rest = source.code.slice(start + key[0].length + (literal === undefined ? 0 : literal.length + 2), end);
      const [, optional = "", type = ""] = /^(\?)?:?([\s\S]*)$/.exec(rest.trimStart()) ?? [];
      if (name !== undefined && name !== "constructor") {
        members.push({
          source,
          at: start,
          name,
          isOptional: optional !== "",
          isCallable: /^\s*[(<]|=>/.test(type),
          type: type.trim(),
          platforms: platformsIn(commentsOn(source, at, start, end)),
        });
      }
    }
    at = Math.max(end, start) + 1;
  }
  return members;
}

/** What a call gives back: `Image` in `(onProgress: () => Promise<void>): Image`, and a type that is no function itself. */
function resultOf({ type }: Member): string {
  let depth = 0;
  for (let at = 0; at < type.length; at += 1) {
    const char = type[at] ?? "";
    if (depth === 0 && (char === ":" || type.startsWith("=>", at)))
      return type.slice(at + (char === ":" ? 1 : 2)).trim();
    if ("(<[{".includes(char)) depth += 1;
    else if (")>]}".includes(char) && type[at - 1] !== "=") depth -= 1;
  }
  return type;
}

/** Whether the native function returns before its work is done. */
export function returnsPromise(member: Member): boolean {
  return /^Promise\s*</.test(resultOf(member));
}

export function returnsNothing(member: Member): boolean {
  return resultOf(member) === "void";
}

const asksPlatform = (code: string): boolean => /\bPlatform\s*\./.test(code);

/** Where the function or the class around `at` starts and ends: at a `}` in the first column. */
function topLevelPart({ code }: SourceText, at: number): readonly [start: number, end: number] {
  const end = code.indexOf("\n}", at);
  return [code.lastIndexOf("\n}", at) + 1, end === -1 ? code.length : end];
}

const SUFFIX = /\.(android|ios|macos|native|web|windows)(?=\.tsx?$)/;

/** The phones that run a file. Metro takes `x.ios.ts` before `x.ts`, so `x.ts` is for the other ones. */
function platformsOf(file: string, files: ReadonlySet<string>): readonly Platform[] {
  const suffix = SUFFIX.exec(file)?.[1];
  if (suffix === "ios" || suffix === "android") return [suffix];
  if (suffix !== undefined && suffix !== "native") return [];
  const stem = file.replace(SUFFIX, "").replace(/\.tsx?$/, "");
  const has = (platform: string): boolean =>
    files.has(`${stem}.${platform}.ts`) || files.has(`${stem}.${platform}.tsx`);
  if (suffix === undefined && has("native")) return [];
  return PLATFORMS.filter((platform) => !has(platform));
}

const withoutSuffix = (file: string): string =>
  path
    .resolve(file)
    .replace(/\.tsx?$/, "")
    .replace(/\.(?:android|ios|macos|native|web|windows)$/, "")
    .replace(/[\\/]index$/, "");

export function readContracts(sources: readonly SourceText[]): Contracts {
  const files = new Set(sources.map((source) => source.file));
  const declarations = new Map<string, Declaration[]>();
  const constants = new Map<string, string>();

  for (const source of sources) {
    for (const match of matchesIn(source, DECLARATION)) {
      const at = match.index;
      const from = at + match[0].length;
      const isAlias = match[0].startsWith("type");
      // `import { type Name }` declares nothing.
      const equals = isAlias && /^\s*[<=]/.test(source.code.slice(from)) ? source.code.indexOf("=", from) : -1;
      if (isAlias && equals === -1) continue;
      const body = isAlias ? undefined : blockAfter(source, from);
      const heritage = { start: from, end: body?.start ?? from };
      const alias =
        equals === -1
          ? undefined
          : { start: equals + 1, end: entryEnd(source, skipSpace(source, equals + 1), source.code.length) };
      const name = match[1] ?? "";
      declarations.set(name, [...(declarations.get(name) ?? []), { source, at, heritage, body, alias }]);
    }
    for (const match of matchesIn(source, /\bconst\s+([\w$]+)\s*(?::\s*string\s*)?=\s*(?=["'`])/g)) {
      const text = stringAt(source, match.index + match[0].length);
      if (text !== undefined) constants.set(match[1] ?? "", text);
    }
  }

  /** The declaration of a type: this file's own, or the one in the package. */
  const declarationOf = (name: string, near: SourceText): Declaration | undefined => {
    const found = declarations.get(name) ?? [];
    return found.find(({ source }) => source === near) ?? found[0];
  };

  /** The members of `{ … }`, of a name, and of several with `&`. `undefined` for a type that this can't read. */
  const membersOfType = (source: SourceText, span: Span, depth = 0): readonly Member[] | undefined => {
    if (depth > 5) return undefined;
    const members: Member[] = [];
    let at = skipSpace(source, span.start);
    if (at >= span.end) return undefined;
    while (at < span.end) {
      const name = /^[\w$]+/.exec(source.code.slice(at, span.end))?.[0];
      if (source.code[at] === "{") {
        const end = closeOf(source, at);
        members.push(...membersOf(source, { start: at + 1, end }, constants));
        at = end + 1;
      } else if (name !== undefined) {
        const declared = declarationOf(name, source);
        const own = declared === undefined ? undefined : membersOfDeclaration(declared, depth + 1);
        if (own === undefined) return undefined;
        members.push(...own);
        at += name.length;
      } else if (source.code[at] === "&") {
        at += 1;
      } else {
        // `Omit<…>`, `typeof x`, `a | b`.
        return undefined;
      }
      at = skipSpace(source, at);
    }
    return members;
  };

  const membersOfDeclaration = (declared: Declaration, depth: number): readonly Member[] | undefined => {
    const { source, alias, body, heritage } = declared;
    if (alias !== undefined) return membersOfType(source, alias, depth);
    if (body === undefined) return undefined;
    const parents = matchesIn(source, /\bextends\s+([\w$]+)/g, heritage).flatMap((match) => {
      const parent = declarationOf(match[1] ?? "", source);
      return parent === undefined || parent === declared || depth > 5
        ? []
        : (membersOfDeclaration(parent, depth + 1) ?? []);
    });
    return [...membersOf(source, body, constants), ...parents];
  };

  /** The events of `class X extends NativeModule<Events>`. */
  const eventsOfType = (source: SourceText, span: Span | undefined, depth = 0): readonly Member[] => {
    const name = span === undefined ? undefined : /^\s*([\w$]+)\s*$/.exec(source.code.slice(span.start, span.end))?.[1];
    const declared = name === undefined ? undefined : declarationOf(name, source);
    if (declared === undefined || depth > 5) return [];
    const parts = declared.alias ?? declared.heritage;
    return matchesIn(declared.source, /\b(?:NativeModule|EventEmitter)\s*(?=<)/g, parts).flatMap((match) => {
      const open = match.index + match[0].length;
      const events = { start: open + 1, end: closeOf(declared.source, open) };
      return membersOfType(declared.source, events, depth + 1) ?? [];
    });
  };

  /** `Scanner` in `const Scanner: Type = requireNativeModule(…)`, and each name in `const { scan } = …`. */
  const bindingAt = (source: SourceText, at: number): Binding => {
    const from = Math.max(source.code.lastIndexOf("const ", at), source.code.lastIndexOf("let ", at));
    const none: Binding = { name: undefined, picked: [], type: undefined };
    if (from === -1 || !/=\s*$/.test(source.code.slice(from, at))) return none;
    const start = skipSpace(source, source.code.indexOf(" ", from));
    const isPattern = source.code[start] === "{";
    const name = isPattern ? undefined : /^[\w$]+/.exec(source.code.slice(start, at))?.[0];
    const end = isPattern ? closeOf(source, start) + 1 : start + (name?.length ?? 0);
    const colon = skipSpace(source, end);
    // A second statement between the two: this `const` is another one.
    if (source.code[colon] !== ":" && source.code[colon] !== "=") return none;
    const picked = isPattern
      ? membersOf(source, { start: start + 1, end: end - 1 }, constants).map((member) => ({
          ...member,
          isCallable: true,
        }))
      : [];
    const type = { start: colon + 1, end: source.code.lastIndexOf("=", at) };
    return { name, picked, type: source.code[colon] === ":" ? type : undefined };
  };

  /** The names that other files give the module that `source` exports, with the file. */
  const importsOf = (
    source: SourceText,
    local: string | undefined,
    at: number,
  ): readonly (readonly [SourceText, string])[] => {
    const isDefault =
      /\bexport\s+default\s+$/.test(source.code.slice(0, at)) ||
      (local !== undefined && matchesIn(source, /\bexport\s+default\s+([\w$]+)/g).some((match) => match[1] === local));
    const target = withoutSuffix(source.file);
    return sources.flatMap((other) =>
      matchesIn(other, IMPORT).flatMap((match) => {
        const from = stringAt(other, match.index + match[0].length) ?? "";
        const found = from.startsWith(".") ? path.resolve(path.dirname(other.file), from.replace(/\.js$/, "")) : "";
        if (found === "" || withoutSuffix(found) !== target) return [];
        const named = (match[2] ?? "")
          .replaceAll(/[{}]/g, "")
          .split(",")
          .map((part) => part.trim().split(/\s+as\s+/))
          .find(([imported]) => local !== undefined && imported === local);
        const names = [isDefault ? match[1] : undefined, named?.at(-1)];
        return names.flatMap((name) => (name === undefined ? [] : [[other, name] as const]));
      }),
    );
  };

  /** What code does with a module: the members it uses, and the events it listens to. */
  const usesOf = (source: SourceText, name: string): { members: readonly Member[]; events: readonly Member[] } => {
    const uses = matchesIn(source, ACCESS).filter((match) => match[1] === name && match[3] !== "=");
    const platforms = platformsOf(source.file, files);
    // `if (!Scanner.printAsync) throw …` before the call: the code knows that it can be missing.
    const read = new Set(uses.filter((match) => match[3] === undefined).map((match) => match[2]));
    const called = new Set(uses.filter((match) => match[3] !== undefined).map((match) => match[2]));
    const use = (at: number, used: string, isCallable: boolean): Member => {
      const isOptional = asksPlatform(source.code.slice(...topLevelPart(source, at)));
      return { source, at, name: used, isOptional, isCallable, type: "", platforms };
    };
    return {
      members: uses
        // `Scanner.printAsync?.()` knows it too.
        .filter((match) => match[3]?.startsWith("?") !== true && (!read.has(match[2]) || !called.has(match[2])))
        .map((match) => use(match.index, match[2] ?? "", (match[3] ?? "").endsWith("("))),
      events: uses
        .filter((match) => match[2] === "addListener" && match[3] !== undefined)
        .flatMap((match) => {
          const argument = skipSpace(source, match.index + match[0].length);
          const constant = /^[\w$]+(?=\s*,)/.exec(source.code.slice(argument))?.[0] ?? "";
          const event = stringAt(source, argument) ?? constants.get(constant);
          return event === undefined ? [] : [use(match.index, event, false)];
        }),
    };
  };

  const expoContract = (source: SourceText, match: RegExpExecArray): readonly ExpoContract[] => {
    const at = match.index;
    const platforms = platformsOf(source.file, files);
    const afterName = skipSpace(source, at + match[0].length);
    const hasType = source.code[afterName] === "<";
    const open = hasType ? skipSpace(source, closeOf(source, afterName) + 1) : afterName;
    const argument = skipSpace(source, open + 1);
    const constant = /^[\w$]+(?=\s*\))/.exec(source.code.slice(argument))?.[0] ?? "";
    const name = stringAt(source, argument) ?? constants.get(constant);
    if (name === undefined || platforms.length === 0) return [];

    const binding = bindingAt(source, at);
    const type = hasType ? { start: afterName + 1, end: closeOf(source, afterName) } : binding.type;
    const declared = type === undefined ? undefined : membersOfType(source, type);
    const users: readonly (readonly [SourceText, string])[] = [
      ...(binding.name === undefined ? [] : [[source, binding.name] as const]),
      ...importsOf(source, binding.name, at),
    ];
    const uses = users.map(([user, local]) => usesOf(user, local));
    const members = declared ?? [...binding.picked, ...uses.flatMap((use) => use.members)];
    return [
      {
        source,
        at,
        name,
        platforms,
        isConditional:
          match[1] !== undefined || [source, ...users.map(([user]) => user)].some(({ code }) => asksPlatform(code)),
        isTyped: declared !== undefined,
        members: uniqueByName(members.filter((member) => !INHERITED.has(member.name))),
        events: uniqueByName([...eventsOfType(source, type), ...uses.flatMap((use) => use.events)]),
      },
    ];
  };

  const interfaces = [...declarations].flatMap(([name, found]) => found.map((declared) => ({ name, ...declared })));

  const nitro = interfaces.flatMap(({ name, source, at, body, heritage }): NitroContract[] => {
    const base = matchesIn(source, /\bextends\s+HybridObject\b\s*(<)?/g, heritage)[0];
    if (body === undefined || base === undefined || !source.file.endsWith(".nitro.ts")) return [];
    const languages: Partial<Record<Platform, string>> = {};
    for (const match of matchesIn(source, /\b(ios|android)\s*:\s*(?=["'])/g, heritage)) {
      const language = stringAt(source, match.index + match[0].length);
      if (language !== undefined) languages[match[1] === "ios" ? "ios" : "android"] = language;
    }
    return [{ source, at, name, languages, members: membersOf(source, body, constants) }];
  });

  const turbo = interfaces.flatMap(({ source, at, body, heritage }): TurboContract[] => {
    if (body === undefined || !/\bextends\s+TurboModule\b/.test(source.code.slice(heritage.start, heritage.end)))
      return [];
    const [found] = matchesIn(source, /\bTurboModuleRegistry\s*\.\s*get(?:Enforcing)?\s*(?:<[^<>]*>\s*)?\(\s*/g);
    const argument = found === undefined ? -1 : found.index + found[0].length;
    const name = stringAt(source, argument) ?? constants.get(/^[\w$]+/.exec(source.code.slice(argument))?.[0] ?? "");
    const platforms = platformsOf(source.file, files);
    if (name === undefined || platforms.length === 0) return [];
    const spec = path
      .basename(source.file)
      .replace(/\.tsx?$/, "")
      .replace(/\.\w+$/, "");
    return [{ source, at, name, spec, platforms, members: membersOf(source, body, constants) }];
  });

  const created = sources.flatMap((source) =>
    matchesIn(source, /\bcreateHybridObject\s*(?:<[^<>()]*>\s*)?\(\s*/g).flatMap((match) => {
      const name = stringAt(source, match.index + match[0].length);
      return name === undefined ? [] : [{ source, at: match.index, name }];
    }),
  );

  return {
    expo: sources.flatMap((source) => matchesIn(source, REQUIRE).flatMap((match) => expoContract(source, match))),
    nitro,
    turbo,
    created,
  };
}

/** One of each name: the first use that asks for no platform, or else the first one. */
function uniqueByName(members: readonly Member[]): readonly Member[] {
  const byName = new Map<string, Member>();
  for (const member of members) {
    const other = byName.get(member.name);
    if (other === undefined || (other.isOptional && !member.isOptional)) byName.set(member.name, member);
  }
  return [...byName.values()];
}
