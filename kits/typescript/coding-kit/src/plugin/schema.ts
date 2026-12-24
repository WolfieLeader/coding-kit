/**
 * Reads what a schema of Zod, Valibot, Effect, TypeBox or ArkType lets through, one field at a time, from the parts it
 * is built of. What this file doesn't know counts as "any text": a schema from another file, a method with no line here.
 */
import {
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  onlyReturnedValue,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
} from "./ast.ts";

/** The way to a value: `["filter", "sort"]` for `data.filter.sort`. An empty name is a key that the file doesn't show. */
export type Path = readonly string[];

/**
 * Whether any text can get in at a path. A schema that names no such field says `"kept"` when it hands on what it
 * doesn't name, and `undefined` when it drops that.
 */
export type TakesText = boolean | "kept" | undefined;
type Reader = (at: Path) => TakesText;

/** Questions about the functions that a schema is given. */
export interface SchemaFunctions {
  /** Whether what a function returns at `at` can be any text, when it gets what `from` lets through. */
  readonly returnsText: (fn: AstNode, at: Path, from: Reader) => boolean;
  /** Whether a function like `(sort) => COLUMNS.includes(sort)` refuses what the code doesn't list. */
  readonly allowsListed: (fn: AstNode, at: Path) => boolean;
  /** Whether a pattern such as `/^[a-z_]+$/` lets only harmless text through. */
  readonly allowsPattern: (pattern: RegExp) => boolean;
  /** Whether a whole URL is harmless: it begins with its scheme. What a `transform` cuts out of one is not. */
  readonly allowsUrl: () => boolean;
}

const LIBRARY =
  /^(?:arktype|astro|effect|elysia|typebox|valibot|zod)(?:$|[/:])|^@(?:effect\/|hono\/zod-openapi$|sinclair\/typebox|tanstack\/\w+-adapter$|zod\/)/;
/** By convention these are the library itself, also when a project passes it on from a file of its own. */
const NAMESPACES = new Set(["S", "Schema", "Type", "Value", "t", "v", "z"]);
const NAMESPACE_PARTS = new Set(["coerce", "iso"]);

/** They list the texts they take, or take none that can carry syntax. All names here are in lower case. */
const NARROW = new Set([
  "bigint",
  "bigintfromstring",
  "boolean",
  "booleanfromstring",
  "cuid2",
  "date",
  "datefromself",
  "datefromstring",
  "datetime",
  "datetimeutc",
  "digits",
  "duration",
  "enum",
  "enumerated",
  "enum_",
  "enums",
  "finite",
  "finitefromstring",
  "float32",
  "float64",
  "guid",
  "hex",
  "hexadecimal",
  "int",
  "int32",
  "int64",
  "integer",
  "ipv4",
  "isodate",
  "isodatetime",
  "isotime",
  "isotimestamp",
  "keyof",
  "literal",
  "literals",
  "multipleof",
  "nan",
  "nanoid",
  "nativeenum",
  "negative",
  "never",
  "nonnegative",
  "nonnegativeint",
  "nonpositive",
  "null",
  "number",
  "numberfromstring",
  "oneof",
  "picklist",
  "positive",
  "stringbool",
  "time",
  "tobigint",
  "toboolean",
  "todate",
  "tonumber",
  "uint32",
  "uint64",
  "ulid",
  "undefined",
  "uuid",
  "uuidv4",
  "uuidv6",
  "uuidv7",
  "values",
  "void",
]);
/** What ArkType reads in a text: `"'name' | 'age'"`, `"number.integer > 0"`. Its `string.date` takes a comment too. */
const ARK_NARROW =
  /^(?:'[^']*'|"[^"]*"|-?\d+|bigint|boolean|false|null|(?:\d+ *<=? *)?number(?:\.integer)?(?: *(?:[<>]=?|%) *\d+)?|string\.(?:(?:integer|numeric)\.parse|uuid)|true|undefined)$/;
const ARK_DEFAULT = / = (?:'[^']*'|[\w.-]+)$/;

const OBJECTS = new Set(["interface", "object", "strictobject", "struct", "taggedstruct"]);
/** They let through fields that the schema doesn't name. */
const OPEN_OBJECTS = new Set(["looseobject", "objectwithrest"]);
const OPENS = new Set(["catchall", "loose", "passthrough"]);
/** `class Query extends Schema.Class<Query>("Query")({ … })`. */
const CLASSES = new Set(["class", "taggedclass"]);
const LISTS = new Set(["array", "nonemptyarray", "set"]);
const TUPLES = new Set(["loosetuple", "stricttuple", "tuple", "tuplewithrest"]);
const TABLES = new Set(["map", "record"]);
const UNIONS = new Set(["discriminatedunion", "union", "variant", "xor"]);
/** A value has to pass each part. */
const INTERSECTIONS = new Set(["intersect", "intersection"]);
/** All that hold other schemas. */
const HOLDERS = new Set([...OBJECTS, ...OPEN_OBJECTS, ...LISTS, ...TUPLES, ...TABLES, ...UNIONS, ...INTERSECTIONS]);
/** They add fields. Of two with one name, the added one counts. */
const EXTENDS = new Set(["augment", "composite", "extend", "merge", "safeextend"]);
const MASKS = new Set(["omit", "pick"]);
/** What comes out is what their second schema makes. */
const CONVERTS = new Set(["codec", "compose", "decodeto", "transform", "transformorfail"]);
const TRANSFORMS = new Set(["rawtransform", "transform"]);
const LAZY = new Set(["lazy", "recursive", "suspend"]);
/** They hold a schema as their first argument and let through what it does. */
const WRAPS = new Set([
  "_default",
  "decodeunknown",
  "decodeunknowneffect",
  "decodeunknownsync",
  "exactoptional",
  "mutable",
  "nonnullable",
  "nonnullish",
  "nonoptional",
  "nullable",
  "nullish",
  "nullishor",
  "nullor",
  "optional",
  "optionalkey",
  "optionalwith",
  "partial",
  "prefault",
  "propertysignature",
  "readonly",
  "required",
  "standardschemav1",
  "strict",
  "tostandardschemav1",
  "undefinedor",
  "zodvalidator",
]);
/** Methods, and steps of a pipe, that check a value, describe it or allow its absence. */
const KEEPS = new Set([
  ...WRAPS,
  "annotate",
  "annotations",
  "between",
  "brand",
  "check",
  "clone",
  "deeppartial",
  "default",
  "describe",
  "description",
  "email",
  "endswith",
  "exclude",
  "extract",
  "filter",
  "greaterthan",
  "greaterthanorequalto",
  "gt",
  "gte",
  "includes",
  "length",
  "lengthbetween",
  "lessthan",
  "lessthanorequalto",
  "lowercase",
  "lt",
  "lte",
  "max",
  "maxlength",
  "maxvalue",
  "meta",
  "metadata",
  "min",
  "minlength",
  "minvalue",
  "nonempty",
  "normalize",
  "openapi",
  "pattern",
  "refine",
  "regex",
  "register",
  "safe",
  "safeinteger",
  "startswith",
  "step",
  "strip",
  "superrefine",
  "title",
  "tolowercase",
  "touppercase",
  "trim",
  "trimend",
  "trimmed",
  "trimstart",
  "unwrap",
  "uppercase",
  "url",
  "withconstructordefault",
]);
/** `Base.shape`, `Query.fields` and `Query.entries` hold the fields of the schema before the dot. */
const SHAPES = new Set(["entries", "fields", "shape"]);
/** `.validator(Query.parse)`. */
const PARSERS = new Set(["parse", "parseAsync", "assert"]);
const TO_PLAIN = new Set(["BigInt", "Boolean", "Number", "parseFloat", "parseInt"]);
const POSITION = /^\d*$/;
/** What an expression starts with: `z` in `z.string().min(1)`. */
function startOf(node: AstNode | null | undefined): AstNode | undefined {
  let start = unwrapExpression(node);
  while (start?.type === "CallExpression" || start?.type === "MemberExpression") {
    start = unwrapExpression(start.type === "CallExpression" ? start.callee : start.object);
  }
  return start;
}

/** Whether a name is the library's, by its import. Nothing in a snippet says where `z` comes from. */
export function isLibraryName(node: AstNode | undefined, context: RuleContext): boolean {
  const name = getIdentifierName(node);
  if (node === undefined || name === undefined) return false;
  const imported = findVariable(node, context)?.defs?.[0]?.node;
  if (imported === undefined) return true;
  const source = getStringValue(imported.parent?.source);
  return source !== undefined && (LIBRARY.test(source) || name === "z" || name === "v");
}

/** `z`, `Schema` and `z.coerce`: what holds the library's functions, and is no schema. */
export function isNamespace(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type === "MemberExpression") {
    return NAMESPACE_PARTS.has(getMemberPropertyName(target) ?? "") && isNamespace(target.object, context);
  }
  if (!isLibraryName(target, context)) return false;
  return NAMESPACES.has(getIdentifierName(target) ?? "") || (target !== undefined && isImported(target, context));
}

function isImported(name: AstNode, context: RuleContext): boolean {
  return findVariable(name, context)?.defs?.[0]?.node?.parent?.type === "ImportDeclaration";
}

/** Whether a value is built with the library: `z.string()`, or `Sort` when that is a constant for it. */
function isBuilt(node: AstNode | undefined, context: RuleContext, depth = 0): boolean {
  const start = startOf(node);
  if (start === undefined || depth > 8) return false;
  if (isLibraryName(start, context)) return true;
  const defined = findVariable(start, context)?.defs?.[0]?.node;
  const from = defined?.type === "ClassDeclaration" ? defined.superClass : defined?.init;
  return isAstNode(from) && isBuilt(from, context, depth + 1);
}

/** The function itself, or the one that a name stands for in this file. */
function functionOf(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const found = resolveConstExpr(node, context);
  const defined = found?.type === "Identifier" ? findVariable(found, context)?.defs?.[0] : undefined;
  // A parameter is defined by its function too, and stands for something else.
  const named = defined !== undefined && defined.name === defined.node?.id ? defined.node : found;
  return named !== undefined && FUNCTION_TYPES.has(named.type) ? named : undefined;
}

/** The names in `{ sort: true }`, `["sort"]` or `"sort"`, or undefined when the file doesn't show them. */
function namesIn(parts: readonly (AstNode | undefined)[], context: RuleContext): readonly string[] | undefined {
  const names = parts.flatMap((part) => {
    const mask = resolveConstExpr(part, context);
    if (mask?.type === "ArrayExpression") return (mask.elements ?? []).map((name) => getStringValue(name));
    if (mask?.type !== "ObjectExpression") return [getStringValue(mask)];
    return (mask.properties ?? []).map((field) => getPropertyName(field.key, field.computed));
  });
  return names.every((name) => name !== undefined) ? names : undefined;
}

/** Whether a path stops at the object itself, or at a field that the file doesn't show. */
function isWhole(at: Path): boolean {
  return at[0] === undefined || at[0] === "";
}

/** The way into an item of a list: `sort` for `rows[0].sort`. */
function inItem(at: Path): Path {
  return at[0] !== undefined && POSITION.test(at[0]) ? at.slice(1) : at;
}

/** True unless this file shows that what gets through all of the schemas can't be any text at `path`. */
export function takesAnyText(
  schemas: readonly (AstNode | null | undefined)[],
  path: Path,
  context: RuleContext,
  functions: SchemaFunctions,
): boolean {
  /** What each schema said about each path. One that is still being read leads back to itself, and adds nothing. */
  const answers = new Map<AstNode, Map<string, TakesText>>();
  /** The schemas that are being read, each with the length of the path. */
  const open = new Map<AstNode, number>();

  const isNarrow = (name: string): boolean => NARROW.has(name) || (name === "url" && functions.allowsUrl());

  const reader =
    (schema: AstNode | null | undefined): Reader =>
    (at) =>
      takes(schema, at);

  /** One of the parts lets a value through. */
  const some = (parts: readonly Reader[], at: Path): TakesText => {
    const found = parts.map((part) => part(at));
    return ([true, "kept", false] as const).find((answer) => found.includes(answer));
  };

  /** Each of the parts has to let a field through. The whole object holds what any of them names. */
  const every = (parts: readonly Reader[], at: Path): TakesText => {
    if (isWhole(at)) return some(parts, at);
    const found = parts.map((part) => part(at));
    return ([false, true, "kept"] as const).find((answer) => found.includes(answer));
  };

  /** The first of the parts that names the field decides about it. */
  const first = (parts: readonly Reader[], at: Path): TakesText => {
    let answer: TakesText;
    for (const part of parts) {
      const found = part(at);
      if (typeof found === "boolean") return found;
      answer ??= found;
    }
    return answer;
  };

  /** The parts of one object, the last one first: each adds fields, or replaces the ones before it. */
  const merged = (parts: readonly Reader[], at: Path): TakesText => (isWhole(at) ? some : first)(parts, at);

  /** `{ sort: z.enum([…]), ...paging }`. */
  const ofShape = (shape: AstNode, at: Path): TakesText => {
    const [field = "", ...rest] = at;
    const fields = (shape.properties ?? []).map((part): Reader => {
      if (part.type === "SpreadElement") return reader(part.argument);
      const name = getPropertyName(part.key, part.computed)?.replace(/\?$/, "");
      // ArkType's `"+": "reject"` is no field.
      if (name === "+") return () => undefined;
      const value = isAstNode(part.value) ? part.value : undefined;
      const schema = part.kind === "get" && value !== undefined ? onlyReturnedValue(value) : value;
      if (isWhole(at)) return () => takes(schema, rest);
      // `[KEY]: z.string()` may be the field, and may be another.
      if (name === undefined) return () => takes(schema, rest) !== false || undefined;
      return () => (name === field ? (takes(schema, rest) ?? true) : undefined);
    });
    return merged(fields.toReversed(), at);
  };

  const ofOpen = (named: Reader, at: Path): TakesText => isWhole(at) || (named(at) ?? "kept");

  /** `z.tuple([Column, Direction], More)`. */
  const ofTuple = (args: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const parts = membersOf(args);
    const more = resolveConstExpr(args[0], context)?.type === "ArrayExpression" ? args.slice(1) : [];
    if (isWhole(at)) return some([...parts, ...more].map(reader), inItem(at));
    return takes(parts[Number(at[0])] ?? more[0], at.slice(1));
  };

  /** `.transform(Number)` makes a number of any text. Another function has to show what it makes. */
  const ofTransform = (from: Reader, change: AstNode | undefined, at: Path): TakesText => {
    if (TO_PLAIN.has(nameOf(change) ?? "")) return false;
    const fn = functionOf(change, context);
    return fn === undefined || functions.returnsText(fn, at, from);
  };

  const ofMask = (name: string, from: Reader, mask: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const names = isWhole(at) ? undefined : namesIn(mask, context);
    const isGone = names !== undefined && names.includes(at[0] ?? "") === (name === "omit");
    return isGone ? undefined : from(at);
  };

  /** `.min(1)`, `.extend({ … })`, and the same as a step of a pipe: what they leave of what `from` lets through. */
  const ofMethod = (name: string, from: Reader, args: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const [argument] = args;
    if (isNarrow(name)) return false;
    if (name === "regex" || name === "pattern") {
      const pattern = argument?.value;
      if (at.length === 0 && pattern instanceof RegExp && functions.allowsPattern(pattern)) return false;
    }
    if (name === "refine" || name === "check" || name === "filter") {
      const fn = functionOf(argument, context);
      if (fn !== undefined && functions.allowsListed(fn, at)) return false;
    }
    if (KEEPS.has(name)) return from(at);
    if (OPENS.has(name)) return ofOpen(from, at);
    if (TRANSFORMS.has(name)) return ofTransform(from, argument, at);
    if (CONVERTS.has(name)) return takes(argument, at);
    if (EXTENDS.has(name)) return merged([reader(argument), from], at);
    if (MASKS.has(name)) return ofMask(name, from, args, at);
    if (name === "or") return some([reader(argument), from], at);
    if (name === "and") return every([reader(argument), from], at);
    if (name === "array") return from(inItem(at));
    if (name === "rest") return some([() => takes(argument, inItem(at)), from], at);
    // `.catch((failure) => failure.input)` hands on what was refused.
    if (name === "catch") return functionOf(argument, context) === undefined ? from(at) : true;
    return name === "pipe" ? ofPipe(from, args, at) : true;
  };

  /** Each step takes what the last one let through. */
  const ofPipe = (from: Reader, steps: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const last = steps.at(-1);
    if (last === undefined) return from(at);
    const before: Reader = (way) => ofPipe(from, steps.slice(0, -1), way);
    const step = resolveConstExpr(last, context);
    const callee = step?.type === "CallExpression" ? unwrapExpression(step.callee) : step;
    const args = (step?.arguments ?? []).map((argument) => unwrapExpression(argument));
    const name = nameOf(callee)?.toLowerCase() ?? "";
    const isOwn =
      callee?.type === "MemberExpression" ? !isNamespace(callee.object, context) : !isBuilt(callee, context);
    // `z.extend(Base, { … })` is a schema, and `Schema.extend(More)` is a step.
    const isSchema = isOwn || HOLDERS.has(name) || (EXTENDS.has(name) && args.length > 1);
    return isSchema ? first([reader(step), before], at) : ofMethod(name, before, args, at);
  };

  /** The members in `z.union([A, B])`, `Schema.Union(A, B)` and `v.variant("type", [A, B])`. */
  const membersOf = (args: readonly (AstNode | undefined)[]): readonly (AstNode | null | undefined)[] => {
    const list = args.map((argument) => resolveConstExpr(argument, context)).find((x) => x?.type === "ArrayExpression");
    return list?.elements ?? args.filter((argument) => argument?.type !== "Literal");
  };

  /** `format` in TypeBox's `Type.String({ format: "uuid" })`. */
  const optionOf = (options: AstNode | undefined, name: string): AstNode | undefined => {
    const found = resolveConstExpr(options, context);
    const value = found === undefined ? undefined : getObjectProperty(found, name)?.value;
    return isAstNode(value) ? value : undefined;
  };

  /** `z.object({ … })`, and `Schema.TaggedStruct("Query", { … })`. */
  const ofObject = (name: string, [argument, second]: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const shape = reader(argument?.type === "Literal" ? second : argument);
    const others = optionOf(second, "additionalProperties");
    const isOpen = others === undefined ? OPEN_OBJECTS.has(name) : others.value !== false;
    return isOpen ? ofOpen(shape, at) : shape(at);
  };

  /** ArkType's `type({ … })`, which keeps the fields that it doesn't name unless `"+"` says otherwise. */
  const ofArk = (argument: AstNode | undefined, at: Path): TakesText => {
    const isObject = resolveConstExpr(argument, context)?.type === "ObjectExpression";
    const isClosed = !isObject || ["delete", "reject"].includes(getStringValue(optionOf(argument, "+")) ?? "");
    return isClosed ? takes(argument, at) : ofOpen(reader(argument), at);
  };

  /** `z.map(Key, Value)` and `z.record(Key, Value)`. An entry of a map is a list of both. */
  const ofTable = (name: string, args: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const [, position = "", ...rest] = at;
    if (at.length === 0) return some(args.map(reader), at);
    if (name === "record") return takes(args.at(-1), at.slice(1));
    return position === "0" || position === "1" ? takes(args[Number(position)], rest) : some(args.map(reader), rest);
  };

  /** What holds other schemas: `z.array(Sort)`, `z.union([Sort, Order])`. */
  const ofHolder = (name: string, args: readonly (AstNode | undefined)[], at: Path): TakesText => {
    if (LISTS.has(name)) return takes(args[0], inItem(at));
    if (TUPLES.has(name)) return ofTuple(args, at);
    if (TABLES.has(name)) return ofTable(name, args, at);
    if (UNIONS.has(name)) return some(membersOf(args).map(reader), at);
    return INTERSECTIONS.has(name) ? every(membersOf(args).map(reader), at) : ofObject(name, args, at);
  };

  /** What the library's own functions make: `z.object({ … })`, `v.optional(Sort)`. */
  const ofMaker = (name: string, args: readonly (AstNode | undefined)[], at: Path): TakesText => {
    const [argument, second] = args;
    if (isNarrow(name)) return false;
    if (HOLDERS.has(name)) return ofHolder(name, args, at);
    if (name === "string") return !NARROW.has(getStringValue(optionOf(argument, "format")) ?? "");
    if (EXTENDS.has(name)) return merged(membersOf(args).map(reader).toReversed(), at);
    if (MASKS.has(name)) return ofMask(name, reader(argument), args.slice(1), at);
    if (CONVERTS.has(name)) return takes(second, at);
    if (LAZY.has(name)) return ofReturned(argument, at);
    if (name === "catch" || name === "fallback") return ofMethod("catch", reader(argument), [second], at);
    if (name === "pipe") return ofPipe(reader(argument), args.slice(1), at);
    if (name === "preprocess") return takes(second, at);
    if (name === "templateliteral") {
      const parts = membersOf(args).filter((part) => part?.type !== "Literal");
      return some(parts.map(reader), at) ?? false;
    }
    if (name === "instanceof") return getIdentifierName(argument) !== "Date";
    if (name === "type") return ofArk(argument, at);
    return WRAPS.has(name) ? takes(argument, at) : true;
  };

  /** The schema that a function makes. */
  const ofReturned = (target: AstNode | undefined, at: Path): TakesText => {
    const fn = functionOf(target, context);
    return takes(fn === undefined ? undefined : onlyReturnedValue(fn), at);
  };

  const ofCall = (call: AstNode, at: Path): TakesText => {
    const callee = unwrapExpression(call.callee);
    const args = (call.arguments ?? []).map((argument) => unwrapExpression(argument));
    const name = nameOf(callee)?.toLowerCase() ?? "";
    // `Schema.Class("Query")({ … })` and `Base.extend("Query")({ … })`.
    if (callee?.type === "CallExpression") {
      const made = unwrapExpression(callee.callee);
      const kind = nameOf(made)?.toLowerCase() ?? "";
      const fields = reader(args.find((argument) => argument?.type !== "Literal"));
      if (kind === "extend") return merged([fields, reader(made?.object)], at);
      return CLASSES.has(kind) ? fields(at) : true;
    }
    if (callee?.type !== "MemberExpression") {
      if (isLibraryName(callee, context)) return ofMaker(name, args, at);
      // `const paged = () => z.object({ … })`.
      return ofReturned(callee, at);
    }
    if (isNamespace(callee.object, context)) {
      // TypeBox's `Type.Object({ … })` checks the fields that it names, and keeps the others.
      const isTypeBox = name === "object" && getIdentifierName(callee.object) === "Type";
      return ofMaker(isTypeBox ? "looseobject" : name, args, at);
    }
    if (NARROW.has(name) && !isBuilt(callee, context)) return true;
    return ofMethod(name, reader(callee.object), args, at);
  };

  const ofMember = (member: AstNode, at: Path): TakesText => {
    const name = getMemberPropertyName(member) ?? "";
    // Effect's `Schema.Number`, which is no call.
    if (isNamespace(member.object, context)) return !NARROW.has(name.toLowerCase());
    if (PARSERS.has(name)) return takes(member.object, at);
    const isShape = SHAPES.has(name) && !SHAPES.has(nameOf(member.object) ?? "");
    if (isShape) return takes(member.object, at);
    // `Fields.sort` is a field of an object. A schema's other properties say nothing about what it takes.
    return resolveConstExpr(member.object, context)?.type === "CallExpression" || takes(member.object, [name, ...at]);
  };

  const ofSchema = (schema: AstNode, at: Path): TakesText => {
    if (FUNCTION_TYPES.has(schema.type)) return functions.returnsText(schema, at, () => true);
    if (schema.type === "ObjectExpression") return ofShape(schema, at);
    if (schema.type === "CallExpression") return ofCall(schema, at);
    if (schema.type === "MemberExpression") return ofMember(schema, at);
    if (schema.type === "ClassDeclaration") return takes(schema.superClass, at);
    if (schema.type === "ConditionalExpression") {
      const { consequent, alternate } = schema;
      return some([reader(isAstNode(consequent) ? consequent : undefined), reader(alternate)], at);
    }
    const text = schema.type === "Literal" ? getStringValue(schema) : undefined;
    const parts = text?.replace(ARK_DEFAULT, "").split("|") ?? [""];
    return !parts.every((part) => ARK_NARROW.test(part.trim()));
  };

  const takes = (schema: AstNode | null | undefined, at: Path): TakesText => {
    const found = resolveConstExpr(schema, context);
    const declared = found?.type === "Identifier" ? findVariable(found, context)?.defs?.[0]?.node : undefined;
    const target = declared?.type === "ClassDeclaration" ? declared : (functionOf(found, context) ?? found);
    if (target === undefined) return true;
    const known = answers.get(target) ?? new Map<string, TakesText>();
    answers.set(target, known);
    const key = [String(functions.allowsUrl()), ...at].join("\0");
    if (known.has(key)) return known.get(key);
    // Broken code: `const Query = Query.shape.a.or(Query.shape.b)` leads back here one name deeper each time.
    const before = open.get(target);
    if (before !== undefined && at.length > before) return true;
    known.set(key, undefined);
    open.set(target, at.length);
    const answer = ofSchema(target, at);
    if (before === undefined) open.delete(target);
    else open.set(target, before);
    known.set(key, answer);
    return answer;
  };

  return every(schemas.map(reader), path) !== false;
}
