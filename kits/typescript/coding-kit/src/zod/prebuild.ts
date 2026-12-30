import { createHash } from "node:crypto";

import * as z from "zod";
import { compileFn } from "zod/v4/core";

export interface PrebuildOptions {
  /** How the generated module imports the schemas module, such as `"./schemas.ts"`. */
  readonly schemasImport: string;
  /** What the generated module imports zod's helpers from. By default `"zod/mini"` when each schema is a mini one. */
  readonly zodImport?: "zod" | "zod/mini";
  /**
   * Writes a second function for `validate()`, which builds no output. The file gets about twice as long, so turn it on
   * where `validate()` runs often on large input.
   */
  readonly assertOnly?: boolean;
}

export interface SkippedSchema {
  readonly name: string;
  readonly reason: string;
}

export interface PrebuildResult {
  readonly js: string;
  readonly dts: string;
  readonly built: readonly string[];
  readonly skipped: readonly SkippedSchema[];
}

/** A `new Function(...names, body)` call that zod made, and the values it passed to the factory. */
interface Factory {
  readonly names: readonly string[];
  readonly body: string;
  readonly values: readonly unknown[];
}

class Unsupported extends Error {}

/** An ECMAScript IdentifierName (ASCII), which covers keywords such as `default`: valid after `as` and after a dot. */
const IDENTIFIER_NAME = /^[A-Za-z_$][\w$]*$/u;

/** The zod exports a generated module can import, in import order. */
const ZOD_IMPORTS = ["INVALID", "core", "regexes", "util"] as const;

interface Known {
  /** The import the expression needs, or none for a global. */
  readonly owner: (typeof ZOD_IMPORTS)[number] | undefined;
  readonly expression: string;
}

/** zod's own values that generated parsers reference, keyed by identity: the generated module imports them. */
function zodValues(): ReadonlyMap<unknown, Known> {
  const table = new Map<unknown, Known>([[z.INVALID, { owner: "INVALID", expression: "INVALID" }]]);
  for (const [owner, values] of [
    ["regexes", z.regexes],
    ["util", z.util],
    // zod's helpers, such as validateURL and mergeValues, which compiled parsers call.
    ["core", z.core],
  ] as const) {
    for (const [key, value] of Object.entries<unknown>(values)) {
      const isReference = (typeof value === "object" && value !== null) || typeof value === "function";
      if (isReference && !table.has(value)) table.set(value, { owner, expression: `${owner}.${key}` });
    }
  }
  const propertyIsEnumerable: unknown = Reflect.get(Object.prototype, "propertyIsEnumerable");
  table.set(propertyIsEnumerable, { owner: undefined, expression: "Object.prototype.propertyIsEnumerable" });
  return table;
}

function literal(value: unknown): string | undefined {
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return String(value);
    case "undefined":
      return "undefined";
    case "bigint":
      return `${value.toString()}n`;
    case "number":
      return Object.is(value, -0) ? "-0" : String(value);
    default:
      return value === null ? "null" : undefined;
  }
}

/** The entries of a plain data object, or Unsupported when a copy would differ: a getter, a symbol or a hidden key. */
function plainEntries(value: object): (readonly [string, unknown])[] {
  return Reflect.ownKeys(value).map((key) => {
    const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) {
      throw new Unsupported(
        `its parser holds an object with a getter, a symbol or a hidden key, which a copy would lose`,
      );
    }
    return [key, descriptor.value] as const;
  });
}

/**
 * zod's private helpers that compiled parsers call (`zod/v4/core/compile.js`), keyed by the SHA-256 of their source, with
 * the values that source reads. The generated module rebuilds a helper from its source in a scope that binds those
 * values. A zod whose helper reads anything else has a different source, which matches no key: its schemas keep zod's
 * parser.
 */
const ZOD_HELPERS = new Map<string, Readonly<Record<string, unknown>>>([
  // zod 4.6.7 throwAsync: throws for a check that returned a promise, as zod's parser does.
  ["de39efcdf5f8cf783d508f767abe23c0c109e4f78aab9559a7c2548412a3d537", { $ZodAsyncError: z.core.$ZodAsyncError }],
  // zod 4.6.7 runtimeRun: runs a nested schema, such as a z.coerce field, on zod's parser.
  ["5cb56dc5fbe2dcb672ebd1087bc7807a000e150dd1106dfd3ec5844429d291bf", { INVALID: z.INVALID }],
  // zod 4.6.7 runtimeCatch: runs the schema inside a .catch() on zod's parser.
  ["c3793ffbe19dc501c9293b4003f27df147d53b21591b95c5edd83135317d19d9", { INVALID: z.INVALID }],
]);

/** A property access that works after any expression: `.name` when it is an IdentifierName, else `["key"]`. */
function member(key: string): string {
  return IDENTIFIER_NAME.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

/**
 * Every object and function an exported schema holds in data properties, with the expression that reaches it from the
 * generated module's `schemas` import: the shortest, so the output is stable. The walk reads no getter, so it runs none
 * of the schemas module's code, such as a `.default()` or `z.lazy()` callback. On a zod schema or check it follows only
 * `_zod`, so the instance's conveniences, which appear once read, cannot change a path. An object schema keeps its shape
 * behind a getter that copies it on first read; the walk reads the data properties of the shape zod copies from
 * (`util.rawShape`), which hold the same values. Taken before zod compiles anything, so it holds only what loading the
 * schemas module creates, which the generated module reaches the same way when it loads.
 */
function reachable(schemas: object, names: readonly string[]): ReadonlyMap<unknown, string> {
  const paths = new Map<unknown, string>();
  const queue: (readonly [unknown, string])[] = names.map((name) => [
    Reflect.get(schemas, name),
    `schemas${member(name)}`,
  ]);
  const visit = (holder: object, prefix: string): void => {
    for (const key of Reflect.ownKeys(holder)) {
      const descriptor = typeof key === "string" ? Reflect.getOwnPropertyDescriptor(holder, key) : undefined;
      if (descriptor !== undefined && "value" in descriptor)
        queue.push([descriptor.value, `${prefix}${member(String(key))}`]);
    }
  };
  for (const [value, expression] of queue) {
    if (typeof value === "function" && !paths.has(value)) paths.set(value, expression);
    if (typeof value !== "object" || value === null || paths.has(value)) continue;
    paths.set(value, expression);
    const internals = Reflect.getOwnPropertyDescriptor(value, "_zod");
    if (internals !== undefined && "value" in internals) {
      queue.push([internals.value, `${expression}._zod`]);
      continue;
    }
    visit(value, expression);
    if (Reflect.getOwnPropertyDescriptor(value, "shape")?.get !== undefined) {
      const shape = z.util.rawShape(value);
      if (shape !== undefined) visit(shape, `${expression}.shape`);
    }
  }
  return paths;
}

/** How `generateParser` reads zod's compiler. */
interface Writer {
  readonly known: ReadonlyMap<unknown, Known>;
  readonly paths: ReadonlyMap<unknown, string>;
  readonly used: Set<string>;
}

interface Capture {
  readonly known: ReadonlyMap<unknown, Known>;
  readonly factories: ReadonlyMap<unknown, Factory>;
  /** Values a copy cannot reproduce, such as callbacks and nested schemas, that the generated code reaches by path. */
  readonly paths: ReadonlyMap<unknown, string>;
  /** The imports the written code uses. */
  readonly used: Set<string>;
  /** The values around the one being written. */
  readonly open: Set<unknown>;
}

function serialize(value: unknown, capture: Capture): string {
  if (capture.open.has(value)) throw new Unsupported("its parser holds a value that leads back to itself");
  capture.open.add(value);
  try {
    return write(value, capture);
  } finally {
    capture.open.delete(value);
  }
}

/** In a literal, a bare `"__proto__": value` sets the prototype, and `["__proto__"]: value` is a key like any other. */
function writeObject(value: object, capture: Capture): string {
  const entries = plainEntries(value).map(([key, item]) => {
    const name = key === "__proto__" ? '["__proto__"]' : JSON.stringify(key);
    return `${name}: ${serialize(item, capture)}`;
  });
  return `{ ${[...(Object.getPrototypeOf(value) === null ? ["__proto__: null"] : []), ...entries].join(", ")} }`;
}

function write(value: unknown, capture: Capture): string {
  const known = capture.known.get(value);
  if (known !== undefined) {
    if (known.owner !== undefined) capture.used.add(known.owner);
    return known.expression;
  }
  const plain = literal(value);
  if (plain !== undefined) return plain;
  const factory = capture.factories.get(value);
  if (factory !== undefined) {
    const args = factory.values.map((v) => serialize(v, capture)).join(", ");
    return `(function (${factory.names.join(", ")}) {\n${factory.body}\n})(${args})`;
  }
  // Only the built-in classes: a copy of a subclass would lose its overrides, such as its own test().
  const proto: unknown = typeof value === "object" && value !== null ? Object.getPrototypeOf(value) : undefined;
  if (value instanceof RegExp && proto === RegExp.prototype) {
    return `new RegExp(${JSON.stringify(value.source)}, ${JSON.stringify(value.flags)})`;
  }
  if (value instanceof Set && proto === Set.prototype) {
    return `new Set([${[...value].map((item) => serialize(item, capture)).join(", ")}])`;
  }
  if (value instanceof Date && proto === Date.prototype) return `new Date(${String(value.getTime())})`;
  if (Array.isArray(value) && proto === Array.prototype && Reflect.ownKeys(value).length === value.length + 1) {
    return `[${value.map((item: unknown) => serialize(item, capture)).join(", ")}]`;
  }
  const path = capture.paths.get(value);
  if ((proto === Object.prototype || proto === null) && typeof value === "object" && value !== null) {
    try {
      return writeObject(value, capture);
    } catch (err: unknown) {
      if (path === undefined || !(err instanceof Unsupported)) throw err;
      return path;
    }
  }
  // A callback, a nested schema or an instance of another class: the generated code uses the schema's own.
  if (path !== undefined) return path;
  if (value instanceof z.core.$ZodType) {
    throw new Unsupported("part of it runs on zod's runtime parser, which the generated code cannot reach");
  }
  if (typeof value === "function") {
    const source = String(value);
    const scope = ZOD_HELPERS.get(createHash("sha256").update(source).digest("hex"));
    if (scope !== undefined) {
      const args = Object.values(scope).map((item) => serialize(item, capture));
      return `((${Object.keys(scope).join(", ")}) => ${source})(${args.join(", ")})`;
    }
    throw new Unsupported(
      "its parser calls a function the schemas module does not hold in a data property, such as one zod builds while compiling a .default(), .transform() or .superRefine(), which cannot be written to a file",
    );
  }
  const made: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "constructor") : undefined;
  const kind = typeof made === "function" ? made.name : typeof value;
  throw new Unsupported(`its parser holds a value of class ${kind}, which cannot be written to a file`);
}

/**
 * Runs zod's parser generator and records the `new Function` call it makes, so the same code can be written to a file
 * instead of evaluated. zod 4.6 builds every parser with `new Function(...constantNames, body)` and calls the result with
 * the constant values (`zod/v4/core/compile.js`).
 */
function generateParser(
  schema: z.core.$ZodType,
  { known, paths, used }: Writer,
  options: { readonly assertOnly?: boolean } = {},
): string {
  const factories = new Map<unknown, Factory>();
  const realFunction = globalThis.Function;
  globalThis.Function = new Proxy(realFunction, {
    construct(target, args: unknown[]) {
      const made: unknown = Reflect.construct(target, args);
      const names = args.slice(0, -1).map(String);
      const body = String(args.at(-1));
      return (...values: unknown[]): unknown => {
        const produced: unknown = typeof made === "function" ? Reflect.apply(made, undefined, values) : undefined;
        factories.set(produced, { names, body, values });
        return produced;
      };
    },
  });
  let parser: ReturnType<typeof compileFn>;
  try {
    parser = compileFn(schema, options);
  } catch (err: unknown) {
    throw new Unsupported(`zod cannot compile it: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    globalThis.Function = realFunction;
  }
  if (!factories.has(parser)) {
    throw new Error(
      `zod ${zodVersion()} built a parser without new Function; coding-kit zod-prebuild supports zod 4.6 and later 4.x`,
    );
  }
  // Collect imports in a copy, so a schema that turns out unsupported adds none.
  const usedHere = new Set<string>();
  const code = serialize(parser, { known, factories, paths, used: usedHere, open: new Set() });
  for (const owner of usedHere) used.add(owner);
  // zod sets it when an INVALID is certain. `validate()` then answers no without a parse of its own.
  return parser.definite === true ? `Object.assign(${code}, { definite: true })` : code;
}

/** The function behind `validate()`, or none where zod can write only the parser, which then answers for both. */
function generateValidator(schema: z.core.$ZodType, writer: Writer): string | undefined {
  try {
    return generateParser(schema, writer, { assertOnly: true });
  } catch (err: unknown) {
    if (err instanceof Unsupported) return undefined;
    throw err;
  }
}

function zodVersion(): string {
  const { major, minor, patch } = z.core.version;
  return `${String(major)}.${String(minor)}.${String(patch)}`;
}

/**
 * Writes, for every zod schema a module exports, the parser zod would generate at runtime as source code, installed with
 * `z.withParser`. A compiled program (`bun compile`) or a runtime without `eval` (Cloudflare Workers) then runs the fast
 * parser as ordinary code. A schema whose parser holds a callback or refers to itself keeps zod's own parser.
 */
export function prebuildZodParsers(schemas: object, options: PrebuildOptions): PrebuildResult {
  const known = zodValues();
  const used = new Set<string>();
  const built: string[] = [];
  const skipped: SkippedSchema[] = [];
  const consts: string[] = [];
  const names = Object.keys(schemas)
    .filter((name): boolean => Reflect.get(schemas, name) instanceof z.core.$ZodType)
    .toSorted();
  const writer: Writer = { known, used, paths: reachable(schemas, names) };
  for (const name of names) {
    const schema: unknown = Reflect.get(schemas, name);
    if (!(schema instanceof z.core.$ZodType)) continue;
    if (!IDENTIFIER_NAME.test(name)) {
      throw new Error(`export ${JSON.stringify(name)} is not an identifier, so the generated module cannot export it`);
    }
    // A `$` prefix makes every export name, `default` and other keywords included, a valid local name.
    try {
      const parser = generateParser(schema, writer);
      const validator = options.assertOnly === true ? generateValidator(schema, writer) : undefined;
      const install = validator === undefined ? "" : `\n$${name}._zod.bag.validator = ${validator};`;
      consts.push(`const $${name} = withParser(schemas.${name}, ${parser});${install}`);
      built.push(name);
    } catch (err: unknown) {
      if (!(err instanceof Unsupported)) throw err;
      // The message of an error that the schemas threw can have line breaks, which would end the comment.
      consts.push(`// Keeps zod's parser: ${err.message.replaceAll(/\s+/g, " ")}.\nconst $${name} = schemas.${name};`);
      skipped.push({ name, reason: err.message });
    }
  }

  // Where nothing else loads `zod`, an import of it would add all of it to the bundle.
  const isMini = names.length > 0 && !names.some((name) => Reflect.get(schemas, name) instanceof z.ZodType);
  const zodImport = options.zodImport ?? (isMini ? "zod/mini" : "zod");
  const exportList = `export {\n${names.map((name) => `  $${name} as ${name},\n`).join("")}};`;
  const body = [...consts, exportList].join("\n\n");
  const imports = [...ZOD_IMPORTS.filter((id) => used.has(id)), ...(built.length > 0 ? ["withParser"] : [])];
  const header = `// Generated by \`coding-kit zod-prebuild\` from zod ${zodVersion()}. Do not edit: run it again after you change the schemas or zod.`;
  const js = [
    header,
    ...(imports.length > 0 ? [`import { ${imports.join(", ")} } from ${JSON.stringify(zodImport)};`] : []),
    `import * as schemas from ${JSON.stringify(options.schemasImport)};`,
    "",
    body,
    "",
  ].join("\n");
  const dts = [
    header,
    `import type * as schemas from ${JSON.stringify(options.schemasImport)};`,
    "",
    ...names.map((name) => `declare const $${name}: typeof schemas.${name};`),
    "",
    exportList,
    "",
  ].join("\n");
  return { js, dts, built, skipped };
}
