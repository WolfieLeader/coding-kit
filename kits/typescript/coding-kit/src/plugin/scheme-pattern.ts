/**
 * How far a match has come in the start of a URL: `anywhere` before a `^`, at its `start`, in the letters of its
 * `scheme`, `pinned` after the `:`, or `open`, when it takes a text that the pattern doesn't spell out.
 */
type Place = "anywhere" | "open" | "pinned" | "scheme" | "start";
type Places = ReadonlySet<Place>;

/** After one character. A `/` at the start stays on this site, and picks no scheme. */
function after(place: Place, char: string): Place {
  if (place === "pinned" || place === "open") return place;
  if (place === "start") return char === "/" ? "pinned" : /[a-z]/i.test(char) ? "scheme" : "open";
  if (place === "scheme") return char === ":" ? "pinned" : /[a-z\d+.-]/i.test(char) ? "scheme" : "open";
  return "open";
}

const afterAny = (places: Places, chars: readonly string[]): Places =>
  new Set([...places].flatMap((place) => chars.map((char) => after(place, char))));
/** `.`, `\w` and `[a-z]` take what the caller likes. */
const afterUnknown = (places: Places): Places => new Set([...places].map((place) => after(place, "")));

/** `*`, `+`, `?`, `{2}` and `{0,1}`, also lazy. */
const QUANTIFIER = /(?:[*+?]|\{(\d+)(,\d*)?\})\??/y;
const GROUP = /\((?:\?(?:<?[=!]|<\w+>|[a-z-]*:))?/y;
/** One character of a class or of the pattern. `\/` is a `/`, and `\w` is many. */
const CHARACTER = /\\?[\s\S]/y;

/**
 * Whether each text that a pattern matches starts with a scheme that the pattern spells out: `^(?:https?|mailto):`, and
 * not `^[a-z]+:`, `^(https:)?` or `https:` anywhere in the text. It walks every branch of the pattern at once.
 */
export function pinsSchemeOf({ source, multiline }: RegExp): boolean {
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(source);
    at += found?.[0].length ?? 0;
    return found;
  };

  /** `[hH]` is one of two characters. `[a-z]`, `[^/]` and `[\w-]` are too many to spell out. */
  const readClass = (places: Places): Places => {
    const chars: string[] = [];
    at += 1;
    let isKnown = source[at] !== "^";
    while (at < source.length && source[at] !== "]") {
      const [char = ""] = take(CHARACTER) ?? [];
      const isRange = char === "-" && chars.length > 0 && source[at] !== "]";
      if (isRange || /^\\\w$/.test(char)) isKnown = false;
      chars.push(char.slice(-1));
    }
    at += 1;
    return isKnown ? afterAny(places, chars) : afterUnknown(places);
  };

  const readGroup = (places: Places): Places => {
    const opener = take(GROUP)?.[0] ?? "";
    const inner = readBranches(places);
    at += 1;
    // `(?=https:)` asks, and takes nothing.
    if (!/[=!]$/.test(opener)) return inner;
    return opener === "(?=" && [...inner].every((place) => place === "pinned") ? inner : places;
  };

  const readOne = (places: Places): Places => {
    const char = source[at] ?? "";
    if (char === "(") return readGroup(places);
    if (char === "[") return readClass(places);
    const [taken = ""] = take(CHARACTER) ?? [];
    if (taken === "^") return new Set([...places].map((place) => (place === "anywhere" ? "start" : place)));
    // The text ends here, so it has no scheme: `^$`.
    if (taken === "$") return new Set([...places].map((place) => (place === "anywhere" ? "open" : "pinned")));
    return taken === "." || /^\\\w$/.test(taken) ? afterUnknown(places) : afterAny(places, [taken.slice(-1)]);
  };

  const readSequence = (from: Places): Places => {
    let places = from;
    while (at < source.length && source[at] !== "|" && source[at] !== ")") {
      const start = at;
      const once = readOne(places);
      const quantifier = take(QUANTIFIER);
      const [text = "", least] = quantifier ?? [];
      const end = at;
      const isOptional = /^[*?]/.test(text) || Number(least ?? 1) === 0;
      let all = once;
      // A second turn starts where the first one ends. There are five places, so this ends.
      for (let known = 0; /^[*+{]/.test(text) && known < all.size;) {
        known = all.size;
        at = start;
        all = new Set([...all, ...readOne(all)]);
      }
      at = end;
      places = isOptional ? new Set([...places, ...all]) : all;
    }
    return places;
  };

  const readBranches = (from: Places): Places => {
    const places = new Set(readSequence(from));
    while (source[at] === "|") {
      at += 1;
      for (const place of readSequence(from)) places.add(place);
    }
    return places;
  };

  // With `m`, `^` is the start of any line.
  return !multiline && [...readBranches(new Set<Place>(["anywhere"]))].every((place) => place === "pinned");
}
