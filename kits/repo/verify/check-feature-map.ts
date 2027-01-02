import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { parseArgs } from "node:util";

/**
 * Keeps the list of flags and settings in step with the code:
 *
 *   node scripts/check-feature-map.ts [--manifest=features.json]
 *
 * `features.json` has each name, and one line on what it does:
 *
 *   {
 *     "flags": { "new-cart": "The cart on one page" },
 *     "config": { "retentionDays": "How many days the history stays" },
 *     "flagCallers": ["isFeatureEnabled"],
 *     "configCallers": ["config.get"]
 *   }
 *
 * It fails on a name that the code reads and the list doesn't have: a knob that nobody can find. It fails too on a
 * name that no code reads any more. Leave `flags` or `config` out, and that kind isn't checked. The callers are your
 * functions that read one; without them it looks for `FLAG_CALLERS` and `CONFIG_CALLERS`.
 *
 * It reads the text of the code, without tests. So it sees a name that is written in the call, and follows a constant of
 * the same file. A constant from another file only shows that a listed name is read. It says nothing about one that isn't
 * listed, or about a name that the code puts together. Settings that the code reads as one typed object have no
 * such calls. Leave `config` out then: the type already stops a name that doesn't exist.
 */
export const FLAG_CALLERS: readonly string[] = ["experiment", "isFeatureEnabled", "featureFlag"];
export const CONFIG_CALLERS: readonly string[] = ["config.get", "getConfigValue"];

export type FeatureMapInput = {
  readonly declaredFlags: readonly string[];
  readonly declaredConfigKeys: readonly string[];
  /** The text of each source file by its path, without tests. */
  readonly files: ReadonlyMap<string, string>;
  readonly flagCallers?: readonly string[];
  readonly configCallers?: readonly string[];
};

type Kind = "flag" | "config key";

export type FeatureMapFinding =
  /** With the place that reads it first. */
  | {
      readonly kind: Kind;
      readonly problem: "undeclared";
      readonly name: string;
      readonly file: string;
      readonly line: number;
    }
  | { readonly kind: Kind; readonly problem: "dead"; readonly name: string };

export function auditFeatureMap(input: FeatureMapInput): readonly FeatureMapFinding[] {
  const files = new Map([...input.files].map(([file, text]) => [file, ownCode(file, text)]));
  return [
    ...auditKind("flag", input.declaredFlags, input.flagCallers ?? FLAG_CALLERS, files),
    ...auditKind("config key", input.declaredConfigKeys, input.configCallers ?? CONFIG_CALLERS, files),
  ];
}

function auditKind(
  kind: Kind,
  declared: readonly string[],
  callers: readonly string[],
  files: ReadonlyMap<string, string>,
): readonly FeatureMapFinding[] {
  const reads = new Map<string, { readonly file: string; readonly line: number }>();
  const constants = new Set<string>();
  const call = callPattern(callers);
  for (const [file, text] of callers.length === 0 ? [] : files) {
    for (const { index, groups } of text.matchAll(call)) {
      const path = groups?.["constant"]?.split(/[.:]+/) ?? [];
      constants.add(path.at(-1) ?? "");
      for (const name of [groups?.["name"] ?? [], valuesIn(text, path)].flat()) {
        // A template string with a part that changes has no name to compare.
        if (name.includes("${") || reads.has(name)) continue;
        reads.set(name, { file, line: text.slice(0, index).split("\n").length });
      }
    }
  }

  const undeclared = [...reads].filter(([name]) => !declared.includes(name));
  const unread = declared.filter((name) => !reads.has(name));
  const followed = unread.length === 0 ? new Set<string>() : valuesOf(constants, files);
  return [
    ...undeclared.map(([name, place]) => ({ kind, problem: "undeclared", name, ...place }) as const),
    ...unread.filter((name) => !followed.has(name)).map((name) => ({ kind, problem: "dead", name }) as const),
  ];
}

/** A call of one of these functions, with a name or a constant as its first argument. */
function callPattern(callers: readonly string[]): RegExp {
  const names = callers.map((caller) => RegExp.escape(caller)).join("|");
  return new RegExp(
    String.raw`(?<![\w$])(?:${names})(?:(?:::)?<[^()]*>)?\(\s*(?:(?<quote>["'\`])(?<name>[^"'\`\\\n]+)\k<quote>|(?<constant>[\w$.:]+))\s*(?:[,)]|as\s|satisfies\s)`,
    "g",
  );
}

/**
 * The strings that a constant of the same file stands for: `NEW_CART`, or `FLAGS.newCart` of a list without other lists
 * in it. A name that starts with a small letter can also be a parameter or a local one, so that has to stand at the
 * start of a line.
 */
function valuesIn(text: string, path: readonly string[]): readonly string[] {
  const [owner = "", key, ...deeper] = path;
  if (owner === "" || deeper.length > 0) return [];
  const value = String.raw`(?:[ ]*:[ ]*[&'\w]+|[ ]+\w+)?[ ]*=[ ]*(["'\`])(?<value>[^"'\`\\\n]+)\1`;
  if (key === undefined) {
    const before = /^[A-Z]/.test(owner) ? String.raw`(?<![\w$.])` : String.raw`^(?:\w+(?:\(\w+\))?[ ]+)*`;
    return groupsOf(text, new RegExp(before + RegExp.escape(owner) + value, "gm"), "value");
  }
  const list = String.raw`\b(?:const|let|var|val|enum|class|object|struct|mod)[ ]+${RegExp.escape(owner)}\b[^{};\n]{0,200}\{(?<body>[^{}]*)\}`;
  const entry = String.raw`(?<![\w$])${RegExp.escape(key)}["']?(?:[ ]*:[ ]*[&'\w]+)?[ ]*[:=][ ]*(["'\`])(?<value>[^"'\`\\\n]+)\1`;
  return groupsOf(text, new RegExp(list, "g"), "body").flatMap((body) =>
    groupsOf(body, new RegExp(entry, "g"), "value"),
  );
}

function groupsOf(text: string, re: RegExp, group: string): readonly string[] {
  return [...text.matchAll(re)].map(({ groups }) => groups?.[group] ?? "");
}

/** The strings that these names stand for anywhere: `NEW_CART = "new-cart"`, or `newCart: "new-cart"` in a list. */
function valuesOf(constants: ReadonlySet<string>, files: ReadonlyMap<string, string>): ReadonlySet<string> {
  const binding = /(?<![\w$])([\w$]+)["']?(?::[ ]*[&'\w]+)?[ ]*[:=][ ]*(["'`])([^"'`\\\n]+)\2/g;
  const values = new Set<string>();
  for (const text of files.values()) {
    for (const [, constant = "", , value = ""] of text.matchAll(binding)) {
      if (constants.has(constant)) values.add(value);
    }
  }
  return values;
}

/**
 * Rust's tests inside of a file, and not `mod tests;`, which names another file. They end at the next `}` as far left as
 * they start, with code or nothing behind it: a text in a test can have such a line too.
 */
const RUST_TESTS_RE =
  /^([ \t]*)#\[cfg\(test\)\]\s+(?:#\[[^\]\n]*\]\s+)*(?:pub(?:\(\w+\))?\s+)?mod\s+\w+\s*\{(?:[ \t]*\}|[\s\S]*?\n\1\}(?=\s*(?:[\w#/}]|(?![\s\S]))))/gm;

/** Empties the tests in a Rust file, and each line that is a comment, so that the numbers stay right. */
function ownCode(file: string, text: string): string {
  const code = file.endsWith(".rs") ? text.replaceAll(RUST_TESTS_RE, (tests) => tests.replaceAll(/.+/g, "")) : text;
  // With a space after the #, because `#on = …` is a private field.
  return code.replaceAll(/^[ \t]*(?:\/\/|\/\*(?!.*\*\/[ \t]*\S)|\*[ \t/]|#[ \t]).*$/gm, "");
}

const SOURCE_RE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|go|rs|py|rb|php|swift|java|kts?|cs|blood)$/;
const TEST_RE =
  /(?:^|\/)(?:tests?|e2e|__tests__|benches)\/|[._](?:test|spec|e2e|bench)\.[^/]+$|(?:^|\/)test_[^/]+\.py$|(?:^|[/_])tests\.rs$|Tests?\.(?:swift|java|kts?|cs)$/;

function fail(message: string): never {
  console.error(`check-feature-map: ${message}`);
  process.exit(2);
}

type Manifest = Pick<FeatureMapInput, "declaredFlags" | "declaredConfigKeys"> &
  Required<Pick<FeatureMapInput, "flagCallers" | "configCallers">>;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

function readManifest(path: string): Manifest {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return fail(`can't read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(manifest)) return fail(`${path} is no object`);
  const { flags, config, flagCallers, configCallers, ...others } = manifest;
  const [unknown] = Object.keys(others);
  if (unknown !== undefined) return fail(`${path} has a key that means nothing here: "${unknown}"`);
  if (flags === undefined && config === undefined) return fail(`${path} has neither "flags" nor "config"`);

  const names = (list: unknown, key: string): readonly string[] => {
    if (!isRecord(list)) return fail(`"${key}" in ${path} is no object of names, each with what it does`);
    const silent = Object.keys(list).find((name) => !isText(list[name]));
    return silent === undefined ? Object.keys(list) : fail(`${path} doesn't say what "${silent}" does`);
  };
  // Without a list, its functions aren't looked for. To name them then is a mistake.
  const functions = (list: unknown, key: string, usual: readonly string[], declared: unknown): readonly string[] => {
    if (list === undefined) return declared === undefined ? [] : usual;
    if (declared === undefined) return fail(`"${key}" in ${path} has no list of names to compare with`);
    const isList = Array.isArray(list) && list.length > 0 && list.every(isText);
    return isList ? list : fail(`"${key}" in ${path} is no list of function names`);
  };
  return {
    declaredFlags: flags === undefined ? [] : names(flags, "flags"),
    declaredConfigKeys: config === undefined ? [] : names(config, "config"),
    flagCallers: functions(flagCallers, "flagCallers", FLAG_CALLERS, flags),
    configCallers: functions(configCallers, "configCallers", CONFIG_CALLERS, config),
  };
}

function sourceFiles(): ReadonlyMap<string, string> {
  const { status, stdout, stderr } = spawnSync("git", ["ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (status !== 0) return fail(`git ls-files failed: ${stderr.trim()}`);
  const names = stdout.split("\0").filter((name) => SOURCE_RE.test(name) && !TEST_RE.test(name));
  return new Map(names.flatMap((name) => readTracked(name)));
}

/** Nothing for a file that was deleted and not committed yet, or a link to a folder. */
function readTracked(name: string): readonly (readonly [string, string])[] {
  try {
    return [[name, readFileSync(name, "utf8")]];
  } catch {
    return [];
  }
}

function manifestPath(): string {
  try {
    return parseArgs({ options: { manifest: { type: "string", default: "features.json" } } }).values.manifest;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

const count = (number: number, word: string): string => `${String(number)} ${word}${number === 1 ? "" : "s"}`;

if (import.meta.main) {
  const path = manifestPath();
  const manifest = readManifest(path);
  const findings = auditFeatureMap({ ...manifest, files: sourceFiles() });
  for (const finding of findings) {
    const what = `the ${finding.kind} "${finding.name}"`;
    if (finding.problem === "dead") console.error(`${path}: no code reads ${what}`);
    else console.error(`${finding.file}:${String(finding.line)}: ${what} isn't in ${path}`);
  }
  if (findings.length > 0) process.exitCode = 1;
  else {
    const names = `${count(manifest.declaredFlags.length, "flag")} and ${count(manifest.declaredConfigKeys.length, "config key")}`;
    console.log(`check-feature-map: ${names} agree with the code`);
  }
}
