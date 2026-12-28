import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const read = (path: string) => readFileSync(join(import.meta.dirname, "../kits", path), "utf8");
const plugin = (file: string) => read(`typescript/coding-kit/src/plugin/${file}.ts`);
const go = (file: string) => read(`go/analyzers/${file}.go`);
const python = read("python/analyzers/src/coding_kit/names.py");
const rust = read("rust/analyzers/src/names.rs");
const blood = read("blood/src/attack.blood");

/** Read the named literal list in a Set, a Go slice, a Python frozenset, or a Rust or Blood array, with or without a type after its name. */
function words(code: string, name: string): string[] {
  const list = new RegExp(
    `\\b${name}(?::[^=]+)?\\s*= (?:new Set\\(|\\[\\]string|frozenset\\(|&)?[\\[{]([^\\]}]+)`,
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
  ['pub const NAMES: &[&str] = &[\n    "b",\n    "A",\n];'],
])("reads the list in %j", (code) => {
  expect(words(code, "NAMES")).toEqual(["a", "b"]);
});

it("recognizes the same host headers in links", () => {
  const headers = words(plugin("url-host"), "HOST_HEADERS");
  // Go exposes Host as its own request field.
  expect(["host", ...words(go("hostlink/hostlink"), "forwarded")].sort()).toEqual(headers);
  expect(words(blood, "HOST_HEADERS")).toEqual(headers);
});

it("recognizes the same headers for shared caches", () => {
  expect(words(blood, "CACHE_HEADERS")).toEqual(words(go("sharedcache/sharedcache"), "forCaches"));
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
});

// The TypeScript rules have no list of their own for these.
it.each([
  ["PASSWORDS", "passwords"],
  ["PASSWORD_HASHES", "passwordHashes"],
  ["ACTS", "acts"],
])("keeps %s of Python and Rust in step with Go", (name, goName) => {
  const names = words(go("internal/sensitive/sensitive"), goName);
  expect(words(python, name)).toEqual(names);
  expect(words(rust, name)).toEqual(names);
});
