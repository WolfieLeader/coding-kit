import type { Place } from "./contracts.ts";
import {
  blockAfter,
  bracketsIn,
  closeOf,
  keysIn,
  matchesIn,
  openOf,
  skipSpace,
  stringAt,
  type SourceText,
  type Span,
} from "./source-text.ts";

/** What Swift, Kotlin, Java, Objective-C++ and C++ give to JavaScript. */

export interface NativeFunction extends Place {
  readonly name: string;
  /** What stands before the block: the parameters, `async`, and in a closure of the DSL its first line too. */
  readonly head: string;
  readonly body: Span | undefined;
  /** It gives a promise: `AsyncFunction`, `async`, `suspend`. */
  readonly isAsync: boolean;
}

export interface ExpoModule extends Place {
  readonly name: string;
  readonly className: string;
  /** `@ExpoModule`, which autolinking finds without a list. */
  readonly isScanned: boolean;
  /** Functions, properties and constants. */
  readonly members: readonly NativeFunction[];
  /** `undefined` when the code makes the names as it runs. */
  readonly events: ReadonlySet<string> | undefined;
  /** `Constants(…)` with keys that nothing here spells out. */
  readonly hasUnknownConstants: boolean;
}

export interface NativeClass extends Place {
  readonly name: string;
  readonly heritage: string;
  readonly functions: readonly NativeFunction[];
  /** The index after its last member, or after its name and its parameters when it has no block. */
  readonly end: number;
}

/** `let changeEvent = "onChange"`, by name. */
export function readConstants(sources: readonly SourceText[]): ReadonlyMap<string, string> {
  const constants = new Map<string, string>();
  for (const source of sources) {
    for (const match of matchesIn(source, /\b(?:let|val|var|String)\s+(\w+)\s*(?::\s*String\s*)?=\s*(?=")/g)) {
      const text = stringAt(source, match.index + match[0].length);
      if (text !== undefined) constants.set(match[1] ?? "", text);
    }
  }
  return constants;
}

/** `func save(`, `override fun <T> save(`, `var width` and `let height`. */
const SWIFT_OR_KOTLIN = /\b(func|fun|let|val|var)\s+(?:<[^(){}]*>\s*)?`?(\w+)`?/g;

const isInside = (at: number, spans: readonly Span[]): boolean =>
  spans.some(({ start, end }) => at > start && at < end);

const DSL_FUNCTION = /\b(?:Static)?(Async)?Function\s*(?:<[^()"]*>\s*)?\(\s*(?=")/g;
const DSL_VALUE = /\b(?:Constant|Property)\s*(?:<[^()"]*>\s*)?\(\s*(?=")/g;
/** Their functions belong to a view or to an object, and not to the module. */
const DSL_NESTED = /\b(?:Class|View)\s*(?:<[^()"]*>\s*)?(?=\()/g;

/** The names in `Events("a", B)`, or `undefined` when one of them is more than a string or a constant. */
function namesIn(
  source: SourceText,
  open: number,
  constants: ReadonlyMap<string, string>,
): readonly string[] | undefined {
  const list = source.text
    .slice(open + 1, closeOf(source, open))
    .trim()
    .replace(/^\[([\s\S]*)\]$/, "$1");
  const names: string[] = [];
  for (const part of list.split(",")) {
    const item = part.trim();
    if (item === "") continue;
    const name =
      /^"([^"\\$]*)"$/.exec(item)?.[1] ??
      (/^[\w.]+$/.test(item) ? constants.get(item.split(".").at(-1) ?? "") : undefined);
    if (name === undefined) return undefined;
    names.push(name);
  }
  return names;
}

/** One `ModuleDefinition { … }`. */
function readDefinition(
  source: SourceText,
  at: number,
  body: Span,
  constants: ReadonlyMap<string, string>,
  classes: ReadonlySet<string>,
): ExpoModule | undefined {
  // The class around it, and not a helper that stands before it.
  const declared = matchesIn(source, /\b(?:class|extension)\s+(\w+)/g, { start: 0, end: at }).findLast((match) => {
    const from = match.index + match[0].length;
    const block = source.file.endsWith(".kt") ? readKotlinHeader(source, from).body : blockAfter(source, from);
    return block !== undefined && isInside(at, [block]);
  });
  const className = declared?.[1] ?? "";
  // The extension of a protocol is no module.
  if (declared === undefined || !classes.has(className)) return undefined;
  const nested = matchesIn(source, DSL_NESTED, body).flatMap((match) => {
    const open = match.index + match[0].length;
    const next = skipSpace(source, closeOf(source, open) + 1);
    return source.code[next] === "{" ? [{ start: open, end: closeOf(source, next) }] : [];
  });
  const own = (pattern: RegExp): readonly RegExpExecArray[] =>
    matchesIn(source, pattern, body).filter((match) => !isInside(match.index, nested));

  const members = [...own(DSL_FUNCTION), ...own(DSL_VALUE)].map((match): NativeFunction => {
    const name = stringAt(source, match.index + match[0].length) ?? "";
    const end = closeOf(source, source.code.indexOf("(", match.index));
    const [between = ""] = /^\s*(?:Coroutine\b)?\s*/.exec(source.code.slice(end + 1)) ?? [];
    const open = end + 1 + between.length;
    const block = source.code[open] === "{" ? { start: open + 1, end: closeOf(source, open) } : undefined;
    const isAsync = match[1] !== undefined;
    return { source, at: match.index, name, head: closureHead(source, block), body: block, isAsync };
  });

  // `Class("Page", …) { … }`, and `Class(Page.self) { … }`.
  for (const match of own(/\bClass\s*(?:<[^()"]*>\s*)?\(\s*/g)) {
    const from = match.index + match[0].length;
    const name = stringAt(source, from) ?? /^\w+/.exec(source.code.slice(from))?.[0] ?? "";
    members.push({ source, at: match.index, name, head: "", body: undefined, isAsync: false });
  }

  // `Constant(it.key) { … }`
  let hasUnknownConstants = own(/\bConstant\s*(?:<[^()"]*>\s*)?\((?!\s*")/g).length > 0;
  for (const match of own(/\bConstants\s*(?=[({])/g)) {
    const open = match.index + match[0].length;
    const span = { start: open, end: closeOf(source, open) };
    const keys = keysIn(source, span);
    hasUnknownConstants ||= keys.length === 0;
    for (const name of keys) {
      members.push({ source, at: match.index, name, head: "", body: undefined, isAsync: false });
    }
  }

  let events: Set<string> | undefined = new Set();
  for (const match of own(/\bEvents\s*(?=\()/g)) {
    const names = namesIn(source, match.index + match[0].length, constants);
    if (names === undefined) events = undefined;
    else for (const name of names) events?.add(name);
  }

  const [named] = own(/\bName\s*\(\s*/g);
  const nameAt = named === undefined ? -1 : named.index + named[0].length;
  const constant = /^[\w.]+/.exec(source.code.slice(nameAt))?.[0].split(".").at(-1) ?? "";
  const name = named === undefined ? className : (stringAt(source, nameAt) ?? constants.get(constant));
  if (name === undefined) return undefined;
  return { source, at: declared.index, name, className, isScanned: false, members, events, hasUnknownConstants };
}

/** `(options: Options, promise: Promise) in` and `options: Options, promise: Promise ->`. */
function closureHead(source: SourceText, body: Span | undefined): string {
  if (body === undefined) return "";
  const text = source.code.slice(body.start, body.end);
  const kotlin = /^[^{}]*?->/.exec(text)?.[0] ?? "";
  if (!/^\s*(?:\[[^\]]*\]\s*)?\(/.test(text)) return kotlin;
  const open = source.code.indexOf("(", body.start);
  return source.code.slice(body.start, closeOf(source, open) + 1);
}

/** The block of `func name(…) async throws -> T { … }`, or of `fun name() = run { … }`. */
function declaredFunction(
  source: SourceText,
  at: number,
  nameAt: number,
  name: string,
  before: string,
): NativeFunction {
  const isObjectiveC = /\.mm?$/.test(source.file);
  let from = nameAt;
  const open = skipSpace(source, nameAt);
  if (source.code[open] === "(") from = closeOf(source, open) + 1;
  // A declaration with no block ends where the next one starts.
  const body = blockAfter(source, from, isObjectiveC ? "" : "}@");
  const next = matchesIn(source, /\b(?:class|func|fun|val|var|override)\b/g, {
    start: from,
    end: body?.start ?? from,
  })[0];
  const own = next === undefined ? body : undefined;
  const head = source.code.slice(nameAt, own?.start ?? from);
  const isAsync = /\b(?:async|suspend)\b/.test(`${before} ${head.slice(from - nameAt)}`);
  return { source, at, name, head, body: own, isAsync };
}

/** One class with `@ExpoModule`, where each `@JS` member is for JavaScript. */
function readScanned(
  source: SourceText,
  match: RegExpExecArray,
  constants: ReadonlyMap<string, string>,
): ExpoModule | undefined {
  const afterName = match.index + match[0].length;
  const hasArguments = source.code[afterName] === "(";
  const from = hasArguments ? closeOf(source, afterName) + 1 : afterName;
  const [declared] = matchesIn(source, /\b(?:class|object)\s+(\w+)/g, { start: from, end: source.code.length });
  if (declared === undefined) return undefined;
  const body = blockAfter(source, declared.index + declared[0].length);
  if (body === undefined) return undefined;
  const className = declared[1] ?? "";
  // `@ExpoModule("Light")`, and `@ExpoModule(name = "Light")`.
  const [label = ""] = /^\s*(?:name\s*=\s*)?/.exec(source.code.slice(afterName + 1)) ?? [];
  const given = hasArguments ? stringAt(source, afterName + 1 + label.length) : undefined;

  /** The declaration that an annotation is on, with the name it gives instead. */
  const annotated = (annotation: RegExp) =>
    matchesIn(source, annotation, body).flatMap((found) => {
      const start = found.index + found[0].length;
      const hasName = source.code[start] === "(";
      const end = hasName ? closeOf(source, start) + 1 : start;
      const [target] = matchesIn(source, SWIFT_OR_KOTLIN, { start: end, end: body.end });
      if (target === undefined) return [];
      const argument = hasName
        ? source.text
            .slice(start + 1, end - 1)
            .replace(/^\s*name\s*=\s*/, "")
            .trim()
        : "";
      const other = /^"([^"]*)"/.exec(argument)?.[1] ?? constants.get(argument.split(".").at(-1) ?? "");
      return [{ target, argument, other, before: source.code.slice(end, target.index) }];
    });

  const members = annotated(/@JS\b/g).map(({ target, other, before }) => {
    const nameAt = target.index + target[0].length;
    const isFunction = (target[1] ?? "").startsWith("fun");
    const name = other ?? target[2] ?? "";
    return isFunction
      ? declaredFunction(source, target.index, nameAt, name, before)
      : { source, at: target.index, name, head: "", body: undefined, isAsync: false };
  });
  const events = annotated(/@Event\b/g).map(({ target, argument, other }) => {
    const property = target[2] ?? "";
    // `onProgress` sends `progress`.
    const bare = property.replace(/^on(?=[A-Z])/, "");
    return argument === "" ? bare.charAt(0).toLowerCase() + bare.slice(1) : other;
  });
  // `classes: [Page.self]` and `classes = [Page::class]`.
  const listed = matchesIn(source, /\b(\w+)(?:\.self|::class)\b/g, { start: afterName, end: from }).map((found) => {
    return { source, at: found.index, name: found[1] ?? "", head: "", body: undefined, isAsync: false };
  });
  return {
    source,
    at: declared.index,
    name: given ?? className,
    className,
    isScanned: true,
    members: [...members, ...listed],
    events: events.includes(undefined) ? undefined : new Set(events.filter((event) => event !== undefined)),
    hasUnknownConstants: false,
  };
}

function merge(definition: ExpoModule, scanned: ExpoModule): ExpoModule {
  const { events } = definition;
  return {
    ...definition,
    isScanned: definition.isScanned || scanned.isScanned,
    members: [...definition.members, ...scanned.members],
    events: events === undefined || scanned.events === undefined ? undefined : new Set([...events, ...scanned.events]),
    hasUnknownConstants: definition.hasUnknownConstants || scanned.hasUnknownConstants,
  };
}

export function readExpoModules(sources: readonly SourceText[]): readonly ExpoModule[] {
  const constants = readConstants(sources);
  const classes = new Set(
    sources.flatMap((source) => matchesIn(source, /\bclass\s+(\w+)/g).map((match) => match[1] ?? "")),
  );
  const found = sources.flatMap((source) => [
    ...matchesIn(source, /\bModuleDefinition\s*(?=\{)/g).flatMap((match) => {
      const open = match.index + match[0].length;
      return (
        readDefinition(source, match.index, { start: open + 1, end: closeOf(source, open) }, constants, classes) ?? []
      );
    }),
    ...matchesIn(source, /@ExpoModule\b/g).flatMap((match) => readScanned(source, match, constants) ?? []),
  ]);
  // One class can have both `definition()` and `@JS`.
  const byClass = new Map<string, ExpoModule>();
  for (const module of found) {
    const other = byClass.get(module.className);
    byClass.set(module.className, other === undefined ? module : merge(other, module));
  }
  return [...byClass.values()];
}

const JAVA_OR_C = /\b([a-zA-Z_]\w*)\s*(?=\()/g;

/** The functions and properties of a class. A name in one of its functions is no member. */
function functionsIn(source: SourceText, body: Span): readonly NativeFunction[] {
  const isNew = /\.(?:swift|kt)$/.test(source.file);
  const nested = bracketsIn(source, body);
  return matchesIn(source, isNew ? SWIFT_OR_KOTLIN : JAVA_OR_C, body)
    .filter((match) => !isInside(match.index, nested))
    .map((match) => {
      const lineStart = source.code.lastIndexOf("\n", match.index);
      const before = source.code.slice(Math.max(lineStart, body.start), match.index);
      const name = match[isNew ? 2 : 1] ?? "";
      return declaredFunction(source, match.index, match.index + match[0].length, name, before);
    });
}

/** What follows the name of a Kotlin class: the parameters of its constructor, what it extends, and a block or none. */
function readKotlinHeader(source: SourceText, from: number): Record<"heritage" | "parameters", Span> & { body?: Span } {
  const constructed = /^[^(:{}=]*\(/.exec(source.code.slice(from))?.[0];
  const hasOwn = constructed !== undefined && !/\b(?:class|fun|object|val|var)\b/.test(constructed);
  const open = from + (constructed?.length ?? 1) - 1;
  const parameters = hasOwn ? { start: open, end: closeOf(source, open) } : { start: from, end: from };
  const after = hasOwn ? parameters.end + 1 : from;
  const found = blockAfter(source, after);
  // The next declaration, and not the `class` of `Image::class`.
  const next = /(?<!::)\b(?:class|fun|interface|object|val|var)\b/.exec(source.code.slice(after, found?.start));
  if (next === null && found !== undefined)
    return { parameters, heritage: { start: after, end: found.start - 1 }, body: found };
  return { parameters, heritage: { start: after, end: after + (next?.index ?? source.code.length) } };
}

/** One class of Kotlin, which can have properties in its constructor, and no block. */
function readKotlinClass(source: SourceText, at: number, name: string, from: number): NativeClass {
  const { parameters, heritage, body } = readKotlinHeader(source, from);
  const properties = matchesIn(source, /\b(?:val|var)\s+(\w+)/g, parameters).map((match): NativeFunction => {
    return { source, at: match.index, name: match[1] ?? "", head: "", body: undefined, isAsync: false };
  });
  const functions = [...properties, ...(body === undefined ? [] : functionsIn(source, body))];
  return {
    source,
    at,
    name,
    heritage: source.code.slice(heritage.start, heritage.end),
    functions,
    end: body?.end ?? heritage.start,
  };
}

/** Each class and each Swift `extension`, with its functions and properties. */
export function readClasses(sources: readonly SourceText[]): readonly NativeClass[] {
  return sources.flatMap((source) =>
    matchesIn(source, /\b(?:class|extension|object|struct)\s+(\w+)/g).flatMap((match) => {
      const from = match.index + match[0].length;
      const name = match[1] ?? "";
      if (source.file.endsWith(".kt")) return [readKotlinClass(source, match.index, name, from)];
      const body = blockAfter(source, from);
      if (body === undefined) return [];
      const heritage = source.code.slice(from, body.start - 1);
      return [{ source, at: match.index, name, heritage, functions: functionsIn(source, body), end: body.end }];
    }),
  );
}

const OBJC_MACRO = /\bRCT_(?:EXPORT|EXTERN|REMAP)\w*METHOD\s*\(/g;
const OBJC_METHOD = /^[ \t]*[-+]\s*(?=\()/gm;

/** `balance` in `RCT_EXPORT_METHOD(balance:…)`, and in `RCT_EXPORT_SYNCHRONOUS_TYPED_METHOD(NSNumber *, balance)`. */
function macroName(source: SourceText, macro: string, open: number): string {
  let at = open + 1;
  if (macro.includes("TYPED")) {
    while (at < source.code.length && source.code[at] !== ",")
      at = "<(".includes(source.code[at] ?? " ") ? closeOf(source, at) + 1 : at + 1;
    at += 1;
  }
  return /^\s*(\w+)/.exec(source.code.slice(at))?.[1] ?? "";
}

/** The methods of an Objective-C class, exported by a macro or not. */
export function readObjectiveC(sources: readonly SourceText[]): readonly NativeFunction[] {
  return sources
    .filter(({ file }) => /\.mm?$/.test(file))
    .flatMap((source) => [
      ...matchesIn(source, OBJC_MACRO).map((match): NativeFunction => {
        const open = source.code.indexOf("(", match.index);
        const end = closeOf(source, open);
        const next = skipSpace(source, end + 1);
        const body = source.code[next] === "{" ? { start: next + 1, end: closeOf(source, next) } : undefined;
        const head = source.code.slice(open, end);
        return { source, at: match.index, name: macroName(source, match[0], open), head, body, isAsync: false };
      }),
      ...matchesIn(source, OBJC_METHOD).flatMap((match): NativeFunction[] => {
        const nameAt = skipSpace(source, closeOf(source, match.index + match[0].length) + 1);
        const name = /^\w+/.exec(source.code.slice(nameAt))?.[0];
        const body = blockAfter(source, nameAt);
        if (name === undefined || body === undefined) return [];
        return [
          { source, at: match.index, name, head: source.code.slice(nameAt, body.start - 1), body, isAsync: false },
        ];
      }),
    ]);
}

interface Pattern {
  readonly pattern: RegExp;
  readonly files: RegExp;
}

const BLOCKING: readonly Pattern[] = [
  {
    files: /\.(?:mm?|swift)$/,
    pattern:
      /\bThread\.sleep|\b\w*[sS]emaphore\.wait|\bdispatch_semaphore_wait|\bDispatchQueue\.main\.sync|\bdispatch_sync(?=\s*\(\s*dispatch_get_main_queue)|\b(?:Data|String|NSData|NSString)(?=\(contentsOf)|\bsendSynchronousRequest/g,
  },
  {
    files: /\.(?:java|kt)$/,
    pattern:
      /\bThread\.sleep|\brunBlocking\b|\bTasks\.await|\b\w*[lL]atch\.await|(?:\b\w+|[)\]])(?:\?|!!)?\s*\.(?:readBytes|readText|writeBytes|writeText|openConnection)(?=\()|\bnewCall(?=\()/g,
  },
];

/** Work that a block hands to another thread, so the function that starts it goes on. */
const ELSEWHERE =
  /(?:\.async(?:After)?|\bTask(?:\.detached)?|\.?\blaunch|\bthread|\bThread|\.execute|\.submit|\bdispatch_async|\bPromise\.(?:async|parallel))\b\s*(?=[({])/g;

/** The first call in a function that keeps its thread waiting, as `Thread.sleep()`. */
export function blockingCall({ source, body }: NativeFunction): (Place & { readonly call: string }) | undefined {
  if (body === undefined) return undefined;
  const elsewhere = matchesIn(source, ELSEWHERE, body).map((match) => {
    const open = match.index + match[0].length;
    const end = closeOf(source, open);
    const next = skipSpace(source, end + 1);
    // `launch(Dispatchers.IO) { … }`
    return { start: open, end: source.code[open] === "(" && source.code[next] === "{" ? closeOf(source, next) : end };
  });
  /** `newCall(request)` alone starts nothing, and `.enqueue` runs it elsewhere. */
  const isRun = ({ 0: call, index }: RegExpExecArray): boolean => {
    if (call !== "newCall") return true;
    const end = closeOf(source, index + call.length);
    return /^\)\s*\.\s*execute\b/.test(source.code.slice(end, end + 200));
  };
  const found = BLOCKING.filter(({ files }) => files.test(source.file))
    .flatMap(({ pattern }) => matchesIn(source, pattern, body))
    .find((match) => !isInside(match.index, elsewhere) && isRun(match));
  if (found === undefined) return undefined;
  const [text] = found;
  const calls: Readonly<Record<string, string>> = { newCall: "newCall(…).execute()", runBlocking: text };
  return { source, at: found.index, call: calls[text] ?? `${text.replace(/^\W+/, "")}()` };
}

export interface OpenPromise extends Place {
  readonly how: "catches" | "never" | "returns";
  readonly promise: string;
}

/** `return`, and Kotlin's `return@AsyncFunction`. A `return@forEach` leaves only a loop. */
const LEAVES = /\breturn\b(?!@(?!\w*Function))/g;

/** `--left > 0` and `left.decrementAndGet() != 0`: the last of several calls settles the promise. */
const COUNTS_DOWN = /^\s*(?:--\s*[\w.[\]]+|[\w.[\]]+\.decrementAndGet\s*\(\s*\))\s*(?:>|!==?)\s*0\s*$/;

/** What the `if (…)` asks that ends before `at`, with the `{` of its block. */
function testBefore(source: SourceText, at: number): string {
  const before = source.code.slice(0, at).trimEnd().replace(/\{$/, "").trimEnd();
  if (!before.endsWith(")")) return "";
  const open = openOf(source, before.length - 1);
  const isIf = /\bif\s*$/.test(before.slice(Math.max(0, open - 20), open));
  return isIf ? before.slice(open + 1, -1) : "";
}

/** Where the statement at `from` ends, with the blocks and the brackets in it. */
function statementEnd(source: SourceText, from: number): number {
  let at = from;
  while (at < source.code.length && !"\n;}".includes(source.code[at] ?? ""))
    at = "({[".includes(source.code[at] ?? " ") ? closeOf(source, at) + 1 : at + 1;
  return at;
}

/** The names under which a function holds a promise that it has to settle by hand. */
function promiseNames({ source, head, body }: NativeFunction): { names: readonly string[]; isMade: boolean } {
  const parameter = /\b(\w+)\s*:\s*Promise\b(?!\s*<)/.exec(head)?.[1] ?? /\bPromise\s+(\w+)/.exec(head)?.[1];
  if (parameter !== undefined) return { names: [parameter], isMade: false };
  const blocks = [/RCTPromiseResolveBlock\s*\)\s*(\w+)/, /RCTPromiseRejectBlock\s*\)\s*(\w+)/].flatMap(
    (pattern) => pattern.exec(head)?.[1] ?? [],
  );
  if (blocks.length > 0 || body === undefined) return { names: blocks, isMade: false };
  const [made] = matchesIn(source, /\b(?:let|val)\s+(\w+)\s*(?::[^=\n]*)?=\s*Promise\s*(?:<[^()]*>\s*)?\(\s*\)/g, body);
  return { names: made?.[1] === undefined ? [] : [made[1]], isMade: true };
}

/** The `if`, `when` or `try` that the `{` at `open` belongs to. `undefined` for a closure, which a `return` ends alone. */
function keywordOf(source: SourceText, open: number): string | undefined {
  const before = source.code.slice(Math.max(0, open - 1000), open).trimEnd();
  const alone = /\b(?:defer|do|else|finally|try|when)$/.exec(before)?.[0];
  if (alone !== undefined) return alone;
  if (source.file.endsWith(".swift")) {
    const statement = before.slice(Math.max(...["{", "}", ";"].map((end) => before.lastIndexOf(end))) + 1);
    const [, keyword, header = ""] = /\b(catch|else|for|guard|if|switch|while)\b([\s\S]*)/.exec(statement) ?? [];
    // In `if pages.contains(where: { … })`, the block is in the test.
    return header.split("(").length === header.split(")").length ? keyword : undefined;
  }
  // `is Failed -> { … }` in a `when`.
  if (source.file.endsWith(".kt") && before.endsWith("->")) return "case";
  if (!before.endsWith(")")) return undefined;
  const opener = openOf(source, source.code.lastIndexOf(")", open));
  const text = source.code.slice(Math.max(0, opener - 20), opener);
  return /\b(catch|for|if|switch|synchronized|when|while)\s*$/.exec(text)?.[1];
}

/** Where each case of a `when` or a `switch` starts. In a `when`, at its arrow. */
function casesIn(source: SourceText, { start, end }: Span): readonly number[] {
  const inner = { start: start + 1, end };
  const nested = bracketsIn(source, inner);
  return matchesIn(source, source.file.endsWith(".kt") ? /->/g : /\b(?:case|default)\b/g, inner)
    .map(({ index }) => index)
    .filter((index) => !isInside(index, nested));
}

/** Whether a case that goes on at `at` runs into the next one, at `next`. */
function fallsThrough(source: SourceText, at: number, next: number): boolean {
  if (source.file.endsWith(".kt")) return false;
  if (source.file.endsWith(".swift")) return /\bfallthrough\b/.test(source.code.slice(at, next));
  const isArrow = /^(?:case|default)\b[^:;{}]*->/.test(source.code.slice(next, next + 200));
  return !isArrow && !/\b(?:break|continue|return|throw|yield)\b/.test(source.code.slice(at, next));
}

/** A way out of a function that leaves its promise open, so `await` never ends. */
export function openPromise(fn: NativeFunction): OpenPromise | undefined {
  const { source, body } = fn;
  const { names, isMade } = promiseNames(fn);
  if (body === undefined || names.length === 0) return undefined;
  const promise = names.map((name) => `\`${name}\``).join(" and ");
  const start = body.start + (source.code.startsWith(fn.head, body.start) ? fn.head.length : 0);
  const isSettling = (match: RegExpExecArray): boolean => /\.|\(/.test(match[3] ?? "");
  const uses = matchesIn(source, /\b(return\s+)?(\w+)(\s*\??\.\s*(?:resolve|reject)\b|\s*\(|\s*=(?!=)|\s*:)?/g, {
    start,
    end: body.end,
  })
    .filter((match) => names.includes(match[2] ?? ""))
    // `val promise = …`, and `return promise` of a function that makes one.
    .filter((match) => !(match[3] ?? "").includes("=") && (match[1] === undefined || isSettling(match)));
  // Another function has it now.
  if (uses.some((match) => !isSettling(match) && !(match[3] ?? "").includes(":"))) return undefined;
  if (uses.length === 0) return { source, at: fn.at, how: "never", promise };

  const usedIn = (span: Span): boolean => uses.some((match) => match.index >= span.start && match.index < span.end);
  const blocks = matchesIn(source, /\{/g, { start, end: body.end }).map(({ index }) => {
    const block = { start: index, end: closeOf(source, index) };
    const keyword = keywordOf(source, index);
    const hasCases = keyword === "when" || keyword === "switch";
    return { ...block, isControl: keyword !== undefined, cases: hasCases ? casesIn(source, block) : [] };
  });
  const isIn = (at: number, span: Span): boolean => isInside(at, [span]);
  const holding = (at: number) => blocks.filter((block) => isIn(at, block));
  const leavesIn = (span: Span): boolean =>
    matchesIn(source, LEAVES, span).length > 0 || /\bthrow\b/.test(source.code.slice(span.start, span.end));

  /** Whether the code at `at` can run after one of the calls that settle the promise. */
  const isSettledBefore = (at: number): boolean =>
    uses.some(({ index }) => {
      if (index >= at) return false;
      const isOtherCase = holding(index).some((block) => {
        const next = block.cases.find((start) => start > index);
        return isIn(at, block) && next !== undefined && next < at && !fallsThrough(source, index, next);
      });
      if (isOtherCase) return false;
      const branch = holding(index).find((block) => !isIn(at, block));
      if (branch === undefined || !branch.isControl) return true;
      const end = branch.cases.find((start) => start > index) ?? branch.end;
      if (leavesIn({ start: index, end })) return false;
      // The `else` of a branch runs in its place, and a `catch` when it failed.
      const other = holding(at).find((block) => !isIn(index, block));
      const between = other === undefined ? "" : source.code.slice(branch.end + 1, other.start);
      return !/^\s*(?:else|@?catch)\b[^{}]*$/.test(between);
    });

  for (const { index, 0: leave } of matchesIn(source, LEAVES, { start, end: body.end })) {
    const holders = holding(index);
    // `return@AsyncFunction` leaves the function from a closure too.
    const closure =
      source.code[index + leave.length] === "@" ? undefined : holders.findLast((block) => !block.isControl);
    if (closure !== undefined && !usedIn(closure)) continue;
    const isInBranch = holders.length > 0 && holders.at(-1) !== closure;
    // `if (scanner == null) return`, and `scanner ?: return@AsyncFunction`.
    const isAlone = /(?:\)|\belse|\?:)\s*$/.test(source.code.slice(Math.max(start, index - 100), index));
    if (!isInBranch && !isAlone) continue;
    // A function that makes its promise can give back another one, which is ready.
    const given = source.code.slice(index + leave.length, statementEnd(source, index)).trim();
    if (isMade && closure === undefined && !names.includes(given)) continue;
    // `return promise.resolve(1)`, and `return scan { promise.resolve(it) }`.
    if (usedIn({ start: index, end: statementEnd(source, index) })) continue;
    if (COUNTS_DOWN.test(testBefore(source, index))) continue;
    if (!isSettledBefore(index)) return { source, at: index, how: "returns", promise };
  }
  for (const match of matchesIn(source, /(?<!\.)\bcatch\b[^{}]*(?=\{)/g, { start, end: body.end })) {
    const open = match.index + match[0].length;
    const block = { start: open, end: closeOf(source, open) };
    if (usedIn(block) || usedIn({ start: block.end, end: body.end }) || isSettledBefore(open + 1)) continue;
    if (!/\bthrow\b/.test(source.code.slice(block.start, block.end))) {
      return { source, at: match.index, how: "catches", promise };
    }
  }
  return undefined;
}
