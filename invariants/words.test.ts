import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const read = (path: string) => readFileSync(join(import.meta.dirname, "../kits", path), "utf8");
const plugin = (file: string) => read(`typescript/coding-kit/src/plugin/${file}.ts`);
const go = (file: string) => read(`go/analyzers/${file}.go`);
const python = read("python/analyzers/src/coding_kit/names.py");
const rust = read("rust/analyzers/src/names.rs");
const blood = read("blood/src/attack.blood");
const bloodCalls = read("blood/src/calls.blood");
const swift = read("swift/analyzers/Sources/CodingKitSwift/Names.swift");
const kotlin = read("kotlin/analyzers/src/main/kotlin/dev/codingkit/kotlin/Names.kt");
const csharp = read("csharp/analyzers/src/CodingKit.Analyzers/Helpers/SensitiveNames.cs");
const pythonWeb = read("python/analyzers/src/coding_kit/rules/web.py");
const rustWeb = read("rust/analyzers/src/rules/web.rs");

/** Read the named literal list in the syntax of any kit, with or without a type after its name. */
function words(code: string, name: string): string[] {
  const list = new RegExp(
    `\\b${name}(?::[^=]+)?\\s*=\\s*(?:new Set\\(\\[|\\[\\]string\\{|frozenset\\(\\s*\\{|setOf\\(|&?\\[)([^\\]})]+)`,
  ).exec(code)?.[1];
  if (!list) throw new Error(`No list named ${name}`);
  const items = [...list.matchAll(/"([^"]+)"/g)].map(([, word = ""]) => word.toLowerCase());
  expect(items.length).toBeGreaterThan(0);
  return items.sort();
}

it.each([
  ['const NAMES = new Set(["b", "A"]);'],
  ['export const NAMES: ReadonlySet<string> = new Set([\n  "b",\n  "A",\n]);'],
  ['export const NAMES: readonly string[] = ["b", "A"];'],
  ['priv const NAMES: [str; 2] = ["b", "A"]'],
  ['\tNAMES = []string{"b", "A"}'],
  ['NAMES = frozenset({"b", "A"})'],
  ['NAMES = frozenset(\n    {"b", "A"}\n)'],
  ['pub const NAMES: &[&str] = &[\n    "b",\n    "A",\n];'],
  ['val NAMES = setOf("b", "A")'],
  ['public static let NAMES: Set<String> = ["b", "A"]'],
  ['public static readonly string[] NAMES =\n[\n    "b", "A",\n];'],
])("reads the list in %j", (code) => {
  expect(words(code, "NAMES")).toEqual(["a", "b"]);
});

it("recognizes the same host headers in links", () => {
  const headers = words(plugin("url-host"), "HOST_HEADERS");
  // Go exposes Host as its own request field.
  expect(["host", ...words(go("hostlink/hostlink"), "forwarded")].sort()).toEqual(headers);
  expect(words(blood, "HOST_HEADERS")).toEqual(headers);
  expect(words(pythonWeb, "_HOST_HEADERS")).toEqual(headers);
  expect(words(rustWeb, "HOST_HEADERS")).toEqual(headers);
  expect(words(swift, "hostHeaders")).toEqual(headers);
  expect(words(kotlin, "HOST_HEADERS")).toEqual(headers);
  expect(words(csharp, "HOST_HEADERS")).toEqual(headers);
});

it("recognizes the same headers for shared caches", () => {
  const headers = words(plugin("rules/no-public-cache-with-cookie"), "SHARED_CACHE_HEADERS");
  expect(words(go("sharedcache/sharedcache"), "forCaches")).toEqual(headers);
  expect(words(blood, "CACHE_HEADERS")).toEqual(headers);
  expect(words(pythonWeb, "_CDN_HEADERS")).toEqual(headers);
  expect(words(rustWeb, "CDN_HEADERS")).toEqual(headers);
  expect(words(swift, "cacheHeaders")).toEqual(headers);
  expect(words(kotlin, "CACHE_HEADERS")).toEqual(headers);
  expect(words(csharp, "CACHE_HEADERS")).toEqual(headers);
});

it("recognizes the same headers that make one answer differ from the next", () => {
  const headers = words(plugin("rules/no-public-cache-with-cookie"), "VARYING_HEADERS");
  // Go reads a cookie and a token in other ways too, so it lists only what a proxy adds.
  expect(["authorization", "cookie", ...words(go("sharedcache/sharedcache"), "proxied")].sort()).toEqual(headers);
  expect(words(bloodCalls, "VARYING_HEADERS")).toEqual(headers);
  expect(words(pythonWeb, "_VARYING_HEADERS")).toEqual(headers);
  expect(words(rustWeb, "VARYING_HEADERS")).toEqual(headers);
  expect(words(swift, "varyingHeaders")).toEqual(headers);
  expect(words(kotlin, "VARYING_HEADERS")).toEqual(headers);
  expect(words(csharp, "VARYING_HEADERS")).toEqual(headers);
});

it.each([
  ["SECRETS", "secrets"],
  ["PERSONAL", "personal"],
  ["SAME_DATA", "sameData"],
  ["HIDDEN", "hidden"],
  ["OPENS_NOTHING", "opensNothing"],
  ["OWN_MACHINES", "ownMachines"],
])("keeps %s in step with Go", (name, goName) => {
  const names = words(go("internal/sensitive/sensitive"), goName);
  expect(words(plugin("sensitive-names"), name)).toEqual(names);
  expect(words(python, name)).toEqual(names);
  expect(words(rust, name)).toEqual(names);
  expect(words(swift, goName)).toEqual(names);
  expect(words(kotlin, name)).toEqual(names);
  expect(words(csharp, name)).toEqual(names);
});

// The TypeScript rules have no list of their own for these.
it.each([
  ["PASSWORDS", "passwords"],
  ["PASSWORD_HASHES", "passwordHashes"],
  ["ACTS", "acts"],
])("keeps %s of Python, Rust, Swift, Kotlin and C# in step with Go", (name, goName) => {
  const names = words(go("internal/sensitive/sensitive"), goName);
  expect(words(python, name)).toEqual(names);
  expect(words(rust, name)).toEqual(names);
  expect(words(swift, goName)).toEqual(names);
  // Kotlin lets nothing pass for what an act is named.
  if (name !== "ACTS") expect(words(kotlin, name)).toEqual(names);
  expect(words(csharp, name)).toEqual(names);
});

// Only Go and Rust read a name without the form of its secret, and the hash of what a person picked.
it.each([
  ["JOINS", "joins"],
  ["PICKED", "picked"],
])("keeps %s of Rust in step with Go", (name, goName) => {
  expect(words(rust, name)).toEqual(words(go("internal/sensitive/sensitive"), goName));
});

it("keeps FORMS of Rust in step with Go", () => {
  // Without types, `token_sent` is as likely a flag.
  const forms = [...words(rust, "FORMS"), "sent", "submitted"].sort();
  expect(forms).toEqual(words(go("internal/sensitive/sensitive"), "forms"));
});
