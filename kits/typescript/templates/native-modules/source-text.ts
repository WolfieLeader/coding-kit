/**
 * Reads Swift, Kotlin, Java, Objective-C, C++ and TypeScript as text: enough to find a declaration and the end of its
 * block, with no compiler and nothing to install.
 */

export type Language = "c" | "java" | "kotlin" | "swift" | "ts";

export interface SourceText {
  readonly file: string;
  readonly raw: string;
  /** The source with every comment blanked. */
  readonly text: string;
  /** The same, with what each string says blanked too, so a bracket or a name here is code. */
  readonly code: string;
  /** Each string, by the index of its first quote. */
  readonly strings: ReadonlyMap<number, StringSpan>;
}

/** A piece of a source: `start` is in it, and `end` isn't. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** What stands between two quotes. */
interface StringSpan extends Span {
  /** `false` for `` `on${name}` ``, which another value ends. */
  readonly isFixed: boolean;
}

const CLOSERS: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };
/** Swift can put `#` around a string, and then `\` alone escapes nothing. */
const QUOTES: Readonly<Record<Language, RegExp>> = {
  c: /["']/y,
  java: /"""|["']/y,
  kotlin: /"""|["']/y,
  swift: /#*(?:"""|")/y,
  ts: /["'`]/y,
};
/** What a `/` comes after when it starts a regex. After a name, a `)` or a tag, it divides or closes. */
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{;+*%~^-]|=>|\b(?:await|case|else|in|of|return|throw|typeof|yield))$/;

export function readSource(file: string, raw: string, language: Language): SourceText {
  // Split into UTF-16 units, so an index here is an index in `raw`.
  const text = raw.split("");
  const code = raw.split("");
  const strings = new Map<number, StringSpan>();
  const blank = (target: string[], start: number, end: number): void => {
    for (let at = start; at < Math.min(end, raw.length); at += 1) if (target[at] !== "\n") target[at] = " ";
  };

  /** The index after the comment that starts at `open`. In Swift and Kotlin, one can hold another. */
  const skipComment = (open: number): number => {
    if (raw[open + 1] === "/") {
      const end = raw.indexOf("\n", open);
      return end === -1 ? raw.length : end;
    }
    let at = open + 2;
    for (let depth = 1; at < raw.length && depth > 0;) {
      const isEnd = raw.startsWith("*/", at);
      const isStart = (language === "swift" || language === "kotlin") && raw.startsWith("/*", at);
      depth += isEnd ? -1 : isStart ? 1 : 0;
      at += isEnd || isStart ? 2 : 1;
    }
    return at;
  };

  /** The index after the regex that starts at `open`, or after its `/` when that starts none. */
  const skipRegex = (open: number): number => {
    const before = code
      .slice(Math.max(0, open - 200), open)
      .join("")
      .trimEnd();
    if (!BEFORE_REGEX.test(before)) return open + 1;
    let isInClass = false;
    for (let at = open + 1; at < raw.length && raw[at] !== "\n"; at += 1) {
      const char = raw[at];
      if (char === "\\") at += 1;
      else if (char === "[" || char === "]") isInClass = char === "[";
      else if (char === "/" && !isInClass) {
        blank(code, open + 1, at);
        return at + 1;
      }
    }
    return open + 1;
  };

  /** What starts a value inside a string: `${` and, in Swift, `\(`. */
  const interpolationOf = (quote: string, hashes: string): string | undefined => {
    if (language === "swift") return `\\${hashes}(`;
    return quote === "`" || (language === "kotlin" && quote !== "'") ? "${" : undefined;
  };

  /** The index after the string that starts at `open`. Code in it stays code. */
  const skipString = (open: number, opener: string): number => {
    const quote = opener.replaceAll("#", "");
    const hashes = "#".repeat(opener.length - quote.length);
    const closer = quote + hashes;
    const isRaw = language === "kotlin" && quote === '"""';
    const spansLines = quote === '"""' || quote === "`";
    const interpolation = interpolationOf(quote, hashes);
    const start = open + opener.length;
    let isFixed = true;
    let from = start;
    let at = start;
    while (at < raw.length && !raw.startsWith(closer, at)) {
      // An apostrophe in `#pragma mark - Don't` opens no string.
      if (raw[at] === "\n" && !spansLines) return at;
      if (interpolation !== undefined && raw.startsWith(interpolation, at)) {
        isFixed = false;
        blank(code, from, at + interpolation.length);
        at = skipCode(at + interpolation.length, language === "swift" ? ")" : "}");
        from = at - 1;
        continue;
      }
      if (language === "kotlin" && /^\$[a-z_]/i.test(raw.slice(at, at + 2))) isFixed = false;
      at += !isRaw && raw.startsWith(`\\${hashes}`, at) ? 2 + hashes.length : 1;
    }
    // `"""a""""` ends in a quote of its own.
    if (isRaw) while (raw[at + closer.length] === '"') at += 1;
    blank(code, from, at);
    strings.set(open, { start, end: Math.min(at, raw.length), isFixed });
    return at + closer.length;
  };

  /** Blanks comments and strings from `from` on, and gives the index after the bracket that closes this part. */
  const skipCode = (from: number, closer?: string): number => {
    const quotes = QUOTES[language];
    let at = from;
    while (at < raw.length) {
      const char = raw[at] ?? "";
      if (char === closer) return at + 1;
      quotes.lastIndex = at;
      const opener = quotes.exec(raw)?.[0];
      if (raw.startsWith("//", at) || raw.startsWith("/*", at)) {
        const end = skipComment(at);
        blank(text, at, end);
        blank(code, at, end);
        at = end;
      } else if (opener !== undefined) {
        at = skipString(at, opener);
      } else if (closer !== undefined && CLOSERS[char] !== undefined) {
        at = skipCode(at + 1, CLOSERS[char]);
      } else {
        at = language === "ts" && char === "/" ? skipRegex(at) : at + 1;
      }
    }
    return at;
  };

  skipCode(0);
  return { file, raw, text: text.join(""), code: code.join(""), strings };
}

/** The index of the bracket that closes the one at `open`, or the end of the source. */
export function closeOf(source: SourceText, open: number): number {
  const opener = source.code[open] ?? "";
  const closer = opener === "<" ? ">" : CLOSERS[opener];
  let depth = 0;
  for (let at = open; at < source.code.length; at += 1) {
    const char = source.code[at];
    if (char === opener) depth += 1;
    // The arrow of `() => T` closes no `<`.
    else if (char === closer && !(char === ">" && /[=-]/.test(source.code[at - 1] ?? ""))) depth -= 1;
    if (depth === 0) return at;
  }
  return source.code.length;
}

/** The index of the `(` that the `)` at `close` closes, or the start of the source. */
export function openOf(source: SourceText, close: number): number {
  let depth = 0;
  for (let at = close; at > 0; at -= 1) {
    if (source.code[at] === ")") depth += 1;
    else if (source.code[at] === "(") depth -= 1;
    if (depth === 0) return at;
  }
  return 0;
}

/** Each pair of brackets that isn't in another one of this span. */
export function bracketsIn(source: SourceText, { start, end }: Span): readonly Span[] {
  const found: Span[] = [];
  for (let at = start; at < end; at += 1) {
    if (CLOSERS[source.code[at] ?? ""] === undefined) continue;
    const close = closeOf(source, at);
    found.push({ start: at, end: close });
    at = close;
  }
  return found;
}

/** The index of the first character that isn't a space, from `at` on. */
export function skipSpace(source: SourceText, at: number): number {
  let next = at;
  while (/\s/.test(source.code[next] ?? "")) next += 1;
  return next;
}

/** The text of the string that starts at `at`, or `undefined` when the code puts it together as it runs. */
export function stringAt(source: SourceText, at: number): string | undefined {
  const found = source.strings.get(at);
  return found?.isFixed === true ? source.raw.slice(found.start, found.end) : undefined;
}

/** The keys in a span: `a` in `["a": 1]` and in `"a" to "b"`. */
export function keysIn(source: SourceText, span: Span): readonly string[] {
  return [...source.strings].flatMap(([open, { end }]) => {
    const isKey = open > span.start && open < span.end && /^"\s*(?::|to\b)/.test(source.code.slice(end, end + 40));
    const key = isKey ? stringAt(source, open) : undefined;
    return key === undefined ? [] : [key];
  });
}

/** Every match of a pattern that starts in the code of a span, and not in a comment or a string. */
export function matchesIn(source: SourceText, pattern: RegExp, span?: Span): readonly RegExpExecArray[] {
  const { start, end } = span ?? { start: 0, end: source.code.length };
  return [...source.code.slice(start, end).matchAll(pattern)].map((match) => {
    match.index += start;
    return match;
  });
}

/** The block of a declaration: from the first `{` after `from`, unless a `;` or a `stop` comes before it. */
export function blockAfter(source: SourceText, from: number, stop = ""): Span | undefined {
  for (let at = from; at < source.code.length; at += 1) {
    const char = source.code[at] ?? "";
    if (char === "{") return { start: at + 1, end: closeOf(source, at) };
    if (char === "(" || char === "[") at = closeOf(source, at);
    else if (char === "<") at = Math.min(closeOf(source, at), source.code.length);
    else if (char === ";" || stop.includes(char)) return undefined;
  }
  return undefined;
}

export function lineOf(source: SourceText, index: number): number {
  return source.raw.slice(0, index).split("\n").length;
}
