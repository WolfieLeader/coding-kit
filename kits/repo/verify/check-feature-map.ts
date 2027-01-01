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
 * It reads the text of the code, without tests. So it sees a name that is written in the call, and follows a constant.
 * It says nothing about a name that the code puts together. Settings that the code reads as one typed object have no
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
      const name = groups?.["name"];
      const constant = groups?.["constant"]?.split(/[.:]/).at(-1);
      if (constant !== undefined) constants.add(constant);
      // A template string with a part that changes has no name to compare.
      if (name === undefined || name.includes("${") || reads.has(name)) continue;
      reads.set(name, { file, line: text.slice(0, index).split("\n").length });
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
    String.raw`(?<![\w$])(?:${names})(?:<[^<>()]*>)?\(\s*(?:(?<quote>["'\`])(?<name>[^"'\`\\\n]+)\k<quote>|(?<constant>[\w$.:]+))\s*[,)]`,
    "g",
  );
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

/** Leaves out Rust's tests at the end of a file, and empties each line that is a comment, so that the numbers stay right. */
function ownCode(file: string, text: string): string {
  const code = file.endsWith(".rs") ? text.replace(/^#\[cfg\(test\)\]\s+mod\s[\s\S]*/m, "") : text;
  // With a space after the #, because `#on = …` is a private field.
  return code.replaceAll(/^[ \t]*(?:\/\/|\/\*(?!.*\*\/[ \t]*\S)|\*[ \t/]|#[ \t]).*$/gm, "");
}

const SOURCE_RE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|go|rs|py|rb|php|swift|java|kts?|cs|blood)$/;
const TEST_RE =
  /(?:^|\/)(?:tests?|e2e|__tests__|benches)\/|[._](?:test|spec|e2e|bench)\.[^/]+$|(?:^|\/)test_[^/]+\.py$|Tests?\.(?:swift|java|kts?|cs)$/;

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
  const { flags, config, flagCallers = FLAG_CALLERS, configCallers = CONFIG_CALLERS, ...others } = manifest;
  const [unknown] = Object.keys(others);
  if (unknown !== undefined) return fail(`${path} has a key that means nothing here: "${unknown}"`);
  if (flags === undefined && config === undefined) return fail(`${path} has neither "flags" nor "config"`);

  const names = (list: unknown, key: string): readonly string[] => {
    if (!isRecord(list)) return fail(`"${key}" in ${path} is no object of names, each with what it does`);
    const silent = Object.keys(list).find((name) => !isText(list[name]));
    return silent === undefined ? Object.keys(list) : fail(`${path} doesn't say what "${silent}" does`);
  };
  const functions = (list: unknown, key: string): readonly string[] =>
    Array.isArray(list) && list.every(isText) ? list : fail(`"${key}" in ${path} is no list of function names`);
  return {
    declaredFlags: names(flags ?? {}, "flags"),
    declaredConfigKeys: names(config ?? {}, "config"),
    flagCallers: flags === undefined ? [] : functions(flagCallers, "flagCallers"),
    configCallers: config === undefined ? [] : functions(configCallers, "configCallers"),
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
