import {
  asNodeList,
  definedHandler,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  isGlobalOrBareIdentifier,
  nameOf,
  onlyReturnedValue,
  resolveConstExpr,
  resolveStaticString,
  someNode,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type ScopeVariable,
} from "./ast.ts";
import { letsSiteThrough } from "./attack.ts";
import { nuxtName } from "./nuxt.ts";
import { isLibraryName, isNamespace, takesAnyText, type Path } from "./schema.ts";

/**
 * Where a value comes from, as far as its own file shows:
 * - `fixed`: the code decides it, or it can't carry any syntax (a number, an escaped text);
 * - `unknown`: another file decides it;
 * - `text`: another file decides it, and the declared type lets any text in (`sort: string`);
 * - `request`: it came with a request, unchecked, as a query, a body, a header or a cookie, or in the page's address.
 */
export type Origin = "fixed" | "unknown" | "text" | "request";

const RANK: Readonly<Record<Origin, number>> = { fixed: 0, unknown: 1, text: 2, request: 3 };

export const REQUEST_NAMES = new Set(["req", "request"]);
const REQUEST_PARTS = new Set([
  "arrayBuffer",
  "blob",
  "body",
  "bytes",
  "cookies",
  "formData",
  "get",
  "header",
  "headers",
  "hostname",
  "json",
  "originalUrl",
  "param",
  "params",
  "parseBody",
  "path",
  "queries",
  "query",
  "text",
  "url",
]);
/** What an AWS Lambda function gets from API Gateway or a function URL. No other object has these names. */
const LAMBDA_PARTS = new Set([
  "multiValueHeaders",
  "multiValueQueryStringParameters",
  "pathParameters",
  "queryStringParameters",
  "rawQueryString",
]);
const EVENT_PARTS = new Set(["body", "cookies", "headers"]);
const FORMS = new Set(["formData", "searchParams"]);
const FORM_READS = new Set(["get", "getAll", "entries", "values"]);
/** What whoever wrote the link decides about a page's address. The path is one that the app has. */
const ADDRESS_PARTS = new Set(["hash", "search"]);
const OWN_SITE = new Set(["host", "hostname", "origin", "port", "protocol"]);
/** React Router's and TanStack Router's read of that address. */
const ADDRESS_READS = new Set(["useLocation", "useSearchParams"]);
/** Next.js's and Hono's read of a request. */
const REQUEST_READS = new Set(["cookies", "headers"]);
/** h3's, which Nuxt runs its server routes with. */
const H3_READS = new Set([
  "getHeader",
  "getHeaders",
  "getQuery",
  "getRequestHeader",
  "getRequestHeaders",
  "getRouterParam",
  "getRouterParams",
  "readBody",
  "readFormData",
  "readRawBody",
]);
/** What a link decides about a Vue Router route. Its path and parameters are ones that the app has. */
const ROUTE_ADDRESS = new Set(["fullPath", "hash", "query"]);
/** `getCookie(c, "sort")`, or a helper around it: `getCsrfCookie(c)`. A `getUserFromCookie` returns a user. */
const COOKIE_READ = /^(?:get|read)(?!\w*From)\w*Cookies?$/;
/** Callbacks that get what a request sent: Hono's `bearerAuth` and `basicAuth`, and its WebSocket messages. */
const REQUEST_CALLBACKS = new Set(["onMessage", "verifyToken", "verifyUser"]);
/** Where a handler finds what a step of its chain checked: TanStack Start's `.validator(Query)`, tRPC's `.input(Query)`. */
const INPUT_STEPS = new Map([
  ["validator", "data"],
  ["inputValidator", "data"],
  ["input", "input"],
  ["inputSchema", "parsedInput"],
]);
/** Where `@hono/zod-openapi` keeps the schema of each part, where the name differs. */
const ROUTE_PARTS = new Map([
  ["cookie", "cookies"],
  ["form", "body"],
  ["header", "headers"],
  ["json", "body"],
  ["param", "params"],
]);
/** They put back what an escape took out: `%3C` is a `<` again. */
const DECODERS = new Set(["atob", "decodeURI", "decodeURIComponent", "unescape"]);
/** What is left of a text can begin with something else than the text did. */
const CUTS = new Set(["replace", "replaceAll", "slice", "split", "substr", "substring"]);
/** `Query.parse(input)`, `v.safeParse(Query, input)` and `Schema.decodeUnknownSync(Query)(input)`. */
export const PARSES =
  /^(?:safe)?(?:decode|parser?|validate)(?:Unknown)?(?:Async|Effect|Either|Exit|Option|Promise|Sync)?$/i;
/** Where `safeParse` keeps what it let through. */
const PARSED = new Set(["data", "output", "value"]);

/** What they return can't carry syntax: a number, a yes or no, a date, a random ID. */
const PLAIN_FUNCTIONS = new Set(["BigInt", "Boolean", "Number", "parseFloat", "parseInt"]);
/** Drizzle reads these names from the schema of the code: `getTableColumns(users)`. */
const SCHEMA_FUNCTIONS = new Set(["getColumns", "getTableColumns", "getTableName"]);
const PLAIN_OBJECTS = new Set(["Date", "Math", "Number", "crypto"]);
/** `z.NEVER` is what a transform returns after it refused the value. */
const PLAIN_MEMBERS = new Set(["NEVER", "byteLength", "length"]);
const STARTS_PROGRAM = /(?:^|\.)(?:exec|execFile|fork|spawn)$/;
const PLAIN_METHODS = new Set([
  "charCodeAt",
  "codePointAt",
  "getTime",
  "indexOf",
  "toExponential",
  "toFixed",
  "toISOString",
]);
/** Text or a list that is made of what goes in. */
const PASSING_METHODS = new Set([
  "at",
  "concat",
  "decode",
  "encode",
  "entries",
  "filter",
  "find",
  "findLast",
  "flat",
  "join",
  "keys",
  "normalize",
  "padEnd",
  "padStart",
  "repeat",
  "reverse",
  "slice",
  "sort",
  "split",
  "substring",
  "toLowerCase",
  "toReversed",
  "toSorted",
  "toString",
  "toUpperCase",
  "trim",
  "trimEnd",
  "trimStart",
  "valueOf",
  "values",
]);
const MAPS = new Set(["flatMap", "map"]);
const REPLACES = new Set(["replace", "replaceAll"]);
/** What goes in comes out, parsed, written as text or awaited. */
const PASSING_OBJECTS = new Set(["JSON", "Promise"]);
/** They return the list, or a part of it. */
const LIST_METHODS = new Set(["concat", "filter", "reverse", "slice", "sort", "toReversed", "toSorted"]);
const ITEM_METHODS = new Set(["at", "find", "findLast"]);
const PICKING_METHODS = new Set(["filter", "find", "findLast"]);
/** On a list or a map they get a callback, or nothing. */
const OWN_METHODS = new Set([...PICKING_METHODS, "entries", "keys", "values"]);
/** They move the items of a list, in the list itself. */
const MOVING_METHODS = new Set(["reverse", "shift", "sort", "splice", "unshift"]);
/** Their callback gets an item first, and its index second. */
const ITEM_CALLBACKS = new Set([...MAPS, "every", "filter", "find", "findLast", "forEach", "some"]);
const OBJECT_LISTS = new Set(["entries", "fromEntries", "keys", "values"]);
const OBJECT_COPIES = new Set(["assign", "freeze"]);
/** Not `escapeHtml` or `sanitizeInput`: what one syntax calls safe, another still reads. */
const ESCAPES = /(?<!un)(?:escape|quote)(?!_?(?:html|url))/i;
/** `escapeId`, `quote_literal` and `mysql_real_escape_string`: every word of the name is about SQL. */
const HTML_ESCAPES =
  /(?<!un)(?:escape|purify|sanitize)(?!_?(?:file|glob|like|path|reg_?exp?|shell|sql|url))|clean_?html|encode/i;
const SQL_ESCAPE_WORDS = new Set(
  [
    ["escape", "escaped", "quote", "quoted", "quotes", "apostrophe", "single", "real", "as", "for"],
    ["db", "sql", "my", "mysql", "pg", "postgre", "postgres", "postgresql", "sq", "lite", "sqlite"],
    ["column", "field", "key", "schema", "string", "table", "value"],
    ["id", "ident", "identifier", "literal", "name"],
  ].flatMap((words) => words.flatMap((word) => [word, `${word}s`])),
);
/** Not `escapeLike`, `shellQuote` or `unescape`, which leave the quotes of SQL, or `quoteFor`, which says for nobody. */
function escapesSql(name: string): boolean {
  const words = splitWords(name);
  return (
    ESCAPES.test(name) && !/^(?:as|for)$/.test(words.at(-1) ?? "") && words.every((word) => SQL_ESCAPE_WORDS.has(word))
  );
}
const NO_SQL_PACKAGE = /css|glob(?!al)|html|markdown|reg_?exp?|shell|url/i;
/** `COLUMNS.includes(sort)` and `ALLOWED.has(next)`, or a function that says so by its name: `isSafePath(next)`. */
const ALLOWING_METHODS = new Set(["has", "includes"]);
const ALLOWS =
  /^(?:is|assert|ensure)_?(?:valid_?)?(?:allowed|internal_?(?:link|path|redirect|route|url)|known|local(?!e|i[sz]|_?date|_?time)|relative|safe|same_?(?:origin|site)|trusted)/i;
/** `PAGE_SIZE`: by convention, a value that someone wrote down in the code. */
const CONSTANT = /^[A-Z][A-Z\d]*(?:_[A-Z\d]+)*$/;

/** They change what a list, a set or a map holds. */
const ADDING_METHODS = new Set(["add", "push", "set", "splice", "unshift"]);
const COLLECTIONS = new Set(["Array", "Map", "Set"]);
/** Their entries have a key and a value, and `forEach` hands on both. */
const KEYED = new Set(["FormData", "Headers", "Map", "URLSearchParams"]);

const INDEX = /^\d+$/;
/** Past this many looks into functions, one that was read before is not read again. */
const MOST_READS = 100;
/** Past this many functions that parse inside one another, nothing is sure. */
const MOST_PARSES = 8;

const TEXT_TYPES = new Set(["TSAnyKeyword", "TSStringKeyword", "TSUnknownKeyword"]);
const BYTES = new Set(["Buffer", "Uint8Array"]);
const LISTS = new Set(["Array", "ReadonlyArray"]);
const PLAIN_TYPES = new Set([
  "TSBigIntKeyword",
  "TSBooleanKeyword",
  "TSLiteralType",
  "TSNullKeyword",
  "TSNumberKeyword",
  "TSUndefinedKeyword",
]);

function worst(origins: Iterable<Origin>): Origin {
  let found: Origin = "fixed";
  for (const origin of origins) if (RANK[origin] > RANK[found]) found = origin;
  return found;
}

/** The type behind an alias or an interface of this file. */
export function resolveType(type: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const name = type?.type === "TSTypeReference" ? unwrapExpression(type.typeName) : undefined;
  const declared = name === undefined ? undefined : findVariable(name, context)?.defs?.[0]?.node;
  if (declared?.type === "TSTypeAliasDeclaration") return declared.typeAnnotation ?? undefined;
  return declared?.type === "TSInterfaceDeclaration" ? declared : (type ?? undefined);
}

/** `sort` in `{ sort: string }`, written in place, as an alias or as an interface. */
function typeOfMember(owner: AstNode | undefined, name: string | undefined, context: RuleContext): AstNode | undefined {
  const type = resolveType(owner, context);
  const members =
    type?.type === "TSInterfaceDeclaration" && isAstNode(type.body)
      ? asNodeList(type.body.body)
      : (type?.members ?? []);
  const member = members.find(({ key, computed }) => name !== undefined && getPropertyName(key, computed) === name);
  return member?.typeAnnotation?.typeAnnotation ?? undefined;
}

/** The type someone wrote for `sort`, `{ sort }` or `input.sort`. */
export function declaredType(node: AstNode, context: RuleContext, depth = 0): AstNode | undefined {
  // Half-typed code can name itself: `const { user } = user`.
  if (depth > 8) return undefined;
  if (node.type === "MemberExpression") {
    const object = unwrapExpression(node.object);
    const owner = object === undefined ? undefined : declaredType(object, context, depth + 1);
    return owner === undefined ? undefined : typeOfMember(owner, getMemberPropertyName(node), context);
  }
  if (node.type !== "Identifier") return undefined;
  const name = findVariable(node, context)?.defs?.[0]?.name;
  if (name?.typeAnnotation !== undefined && name.typeAnnotation !== null) {
    return name.typeAnnotation.typeAnnotation ?? undefined;
  }
  const property = name?.parent?.type === "AssignmentPattern" ? name.parent.parent : name?.parent;
  const pattern = property?.type === "Property" ? property.parent : undefined;
  if (pattern?.type !== "ObjectPattern") return undefined;
  // `({ sort }: Query)`, or `const { sort } = query`.
  const init = pattern.parent?.type === "VariableDeclarator" ? unwrapExpression(pattern.parent.init) : undefined;
  const owner =
    pattern.typeAnnotation?.typeAnnotation ?? (init === undefined ? undefined : declaredType(init, context, depth + 1));
  return typeOfMember(owner, getPropertyName(property?.key, property?.computed), context);
}

/** The `process` of Node, and `spawn("ls")`. The system gives each of them a number, its `pid`. */
function isProgram(node: AstNode | null | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(node, context);
  const from = importedName(made?.type === "CallExpression" ? made.callee : made, context);
  if (made?.type === "CallExpression") {
    return /^(?:node:)?child_process$/.test(from?.from ?? "") && STARTS_PROGRAM.test(from?.name ?? "");
  }
  // `const { process } = await req.json()` is someone else's.
  const isNamed = made?.type === "Identifier" && findVariable(made, context)?.defs?.[0] !== undefined;
  return isNamed ? /^(?:node:)?process$/.test(from?.from ?? "") : isGlobalOrBareIdentifier(made, "process");
}

/** The `randomUUID` of `node:crypto`. Another function with that name can return anything. */
function isRandomId(callee: AstNode, context: RuleContext): boolean {
  const { from, name } = importedName(callee, context) ?? {};
  return name === "randomUUID" && /^(?:node:)?crypto$/.test(from ?? "");
}

/** `number`, `"asc" | "desc"`, `keyof Row`, and lists of them. */
function isPlainType(type: AstNode | undefined, context: RuleContext, depth = 0): boolean {
  const target = resolveType(type, context);
  // An alias can name itself: `type Tree = 1 | Tree[]`.
  if (target === undefined || depth > 8) return false;
  const isPlain = (part: AstNode | null | undefined): boolean => isPlainType(part ?? undefined, context, depth + 1);
  if (target.type === "TSUnionType") return (target.types ?? []).every(isPlain);
  if (target.type === "TSArrayType") return isPlain(target.elementType);
  if (target.type === "TSTypeOperator") {
    return target.operator === "keyof" || (target.operator === "readonly" && isPlain(target.typeAnnotation));
  }
  if (target.type === "TSTypeReference") return getIdentifierName(target.typeName) === "Date";
  return PLAIN_TYPES.has(target.type);
}

/** `string`, `string | undefined`, `string[]`, `Buffer`, `unknown` and `any`. */
function isTextType(type: AstNode | null | undefined): boolean {
  if (type?.type === "TSUnionType") return (type.types ?? []).some(isTextType);
  if (type?.type === "TSArrayType") return isTextType(type.elementType);
  if (type?.type === "TSTypeOperator") return type.operator === "readonly" && isTextType(type.typeAnnotation);
  if (type?.type === "TSTypeReference") {
    const name = getIdentifierName(type.typeName) ?? "";
    return BYTES.has(name) || (LISTS.has(name) && isTextType(type.typeArguments?.params?.[0]));
  }
  return TEXT_TYPES.has(type?.type ?? "");
}

/** `{ handler: async (input) => … }`. */
function isRequestCallback({ parent }: AstNode): boolean {
  return parent?.type === "Property" && REQUEST_CALLBACKS.has(getPropertyName(parent.key, parent.computed) ?? "");
}

/** `(...parts) => parts[1]`: the argument after the first one that `parts` holds. */
function pathInRest(index: number, [position = "", ...rest]: Path): Path {
  return INDEX.test(position) ? [String(index + Number(position)), ...rest] : ["", ...rest];
}

/** TypeScript makes `(hours = 24) => …` a number. */
function isCountedByDefault(param: AstNode | undefined): boolean {
  const given = param?.type === "AssignmentPattern" ? unwrapExpression(param.right) : undefined;
  return given?.type === "Literal" && /^(?:boolean|number)$/.test(typeof given.value);
}

/** `Query` in `{ input: Query }`, where `options` is written in place or is a constant of this file. */
function getOption(options: AstNode | null | undefined, name: string, context: RuleContext): AstNode | undefined {
  const found = resolveConstExpr(options, context);
  const value = found?.type === "ObjectExpression" ? getObjectProperty(found, name)?.value : undefined;
  return isAstNode(value) ? value : undefined;
}

/** `query` in `c.req.query`, `body` in `event.body`, `get` in `formData.get`: `owner` is the name before the dot. */
function isRequestPart(owner: string | undefined, part: string): boolean {
  if (LAMBDA_PARTS.has(part)) return true;
  if (owner === undefined) return false;
  if (part === "searchParams" || (owner === "location" && ADDRESS_PARTS.has(part))) return true;
  if (owner === "event" && EVENT_PARTS.has(part)) return true;
  return (REQUEST_NAMES.has(owner) && REQUEST_PARTS.has(part)) || (FORMS.has(owner) && FORM_READS.has(part));
}

const PAGE_OBJECTS = new Set(["document", "globalThis", "self", "window"]);

/** Whether a value is read from the page's own address or form: `new URL(location.href).searchParams`. */
function isPagesOwn(
  node: AstNode | null | undefined,
  context: RuleContext,
  seen: ReadonlySet<AstNode> = new Set(),
): boolean {
  const target = unwrapExpression(node);
  // `const url = new URL(url.pathname)` leads back to itself.
  if (target === undefined || seen.has(target)) return false;
  const reads = (part: AstNode | null | undefined): boolean => isPagesOwn(part, context, new Set([...seen, target]));
  const callee = unwrapExpression(target.callee);
  const name = nameOf(target.type === "CallExpression" || target.type === "NewExpression" ? callee : target) ?? "";
  switch (target.type) {
    case "Identifier": {
      const variable = findVariable(target, context);
      const defined = variable?.defs?.[0]?.node;
      return variable === undefined
        ? name === "location"
        : defined?.type === "VariableDeclarator" && reads(defined.init);
    }
    case "MemberExpression": {
      const owner = unwrapExpression(target.object);
      const isGlobal = owner?.type === "Identifier" && findVariable(owner, context) === undefined;
      return (isGlobal && name === "location" && PAGE_OBJECTS.has(nameOf(owner) ?? "")) || reads(owner);
    }
    case "NewExpression":
      return name === "FormData" || (/^URL(?:SearchParams)?$/.test(name) && reads(target.arguments?.[0]));
    case "CallExpression":
      return (
        ADDRESS_READS.has(name) ||
        nuxtName(callee, context) === "useRoute" ||
        (callee?.type === "MemberExpression" && reads(callee.object))
      );
    default:
      return false;
  }
}

/** The arguments of a call that are no callback. */
function valuesIn(call: AstNode): readonly AstNode[] {
  return (call.arguments ?? []).filter(({ type }) => !FUNCTION_TYPES.has(type));
}

/** Whether a request is read on the way from `owner` to a value. */
function readsRequest(owner: string | undefined, path: Path): boolean {
  return path.some((part, index) => isRequestPart(index === 0 ? owner : path[index - 1], part));
}

/** `{ sort }` in `({ data: { sort } })` is `data.sort`: the way from the whole pattern to one of its names. */
function pathInPattern(name: AstNode, whole: AstNode | null | undefined): Path {
  const path: string[] = [];
  let part: AstNode | null | undefined = name;
  while (part !== whole && part != null) {
    const parent: AstNode | null | undefined = part.parent;
    if (part.type === "Property") path.unshift(getPropertyName(part.key, part.computed) ?? "");
    if (parent?.type === "ArrayPattern" && part.type !== "RestElement") {
      path.unshift(String(parent.elements?.indexOf(part) ?? ""));
    }
    part = parent;
  }
  return path;
}

const PATTERN_PARTS = new Set(["ArrayPattern", "ObjectPattern", "Property", "RestElement"]);

/** `{ ref }` in `({ ref } = input)`, or the name itself when it stands in no pattern. */
function wholePattern(name: AstNode): AstNode {
  let whole = name;
  for (let { parent } = name; parent != null; { parent } = parent) {
    const isDefault = parent.type === "AssignmentPattern" && parent.left === whole;
    if (!isDefault && !PATTERN_PARTS.has(parent.type)) break;
    whole = parent;
  }
  return whole;
}

/** `[^\w-]`, which leaves no quote and no space. */
const KEEPS_WORDS = /^\[\^-?(?:(?:\\[dw]|[a-z]-[a-z]|[A-Z]-[A-Z]|\d-\d|\w)+-?)?\]\+?$/;

/** `^[a-z][a-z0-9_]*$`: letters, digits and `_` from start to end. */
const ONLY_WORDS =
  /^\^(?:(?:\[(?:\\[dw]|[a-z]-[a-z]|[A-Z]-[A-Z]|\d-\d|\w)+\]|\\[dw]|\w)(?:[+*?]|\{\d+(?:,\d*)?\})?)+\$$/;
/** The same with a `-`, which could begin an option, or a comment in SQL. */
const WORDS_AND_DASHES =
  /^\^(?:(?:\[-?(?:\\[dw-]|[a-z]-[a-z]|[A-Z]-[A-Z]|\d-\d|\w)+-?\]|\\[dw-]|[\w-])(?:[+*?]|\{\d+(?:,\d*)?\})?)+\$$/;

/** One character of a pattern: `[a-z]`, `\d`, `@` or `v`. */
const ONE = String.raw`(?:\[(?:\\.|[^\]\\])+\]|\\[dw]|[\w@/])`;
/** The first one, after one that may be missing: `v?\d`, `(?:v)?\d`. */
const FIRST = new RegExp(String.raw`^(?:(${ONE}|\((?:\?:)?${ONE}+\))[?*])?(${ONE})(?![?*]|\{0)`);

/** Whether a pattern is one of several, `^a|b$`, and not only in a group: `^(?:a|b)$`. */
function hasWays(source: string): boolean {
  let depth = 0;
  let isInList = false;
  for (let at = 0; at < source.length; at += 1) {
    const character = source.charAt(at);
    if (character === "\\") at += 1;
    else if (isInList) isInList = character !== "]";
    else if (character === "[") isInList = true;
    else if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (character === "|" && depth === 0) return true;
  }
  return false;
}

/** The same few parts of patterns come back in every file. */
const readsDash = new Map<string, boolean>();

/** Whether `-` is one of the characters that a part of a pattern takes: `[\\w-]`. */
function takesDash(one: string): boolean {
  const known = readsDash.get(one) ?? new RegExp(one).test("-");
  readsDash.set(one, known);
  return known;
}

/** Whether no text that the pattern lets through begins with a `-`: `^[a-z0-9][a-z0-9-]*$`, `^(main|develop)$`. */
export function refusesDash({ source, multiline }: RegExp): boolean {
  if (multiline || !source.startsWith("^") || hasWays(source)) return false;
  if (source.startsWith("^(?!-)")) return true;
  const [, group] = /^\^\((?:\?:)?([^()]*)\)\$$/.exec(source) ?? [];
  return (group?.split("|") ?? [source.slice(1)]).every((way) => {
    const [, optional, first = "-"] = FIRST.exec(way) ?? [];
    return ![optional ?? first, first].some(takesDash);
  });
}

/** `sort` and its pattern in `NAME.test(sort)` and in `sort.match(NAME)`. */
export function matchedBy(
  call: AstNode,
  context: RuleContext,
): { readonly text?: AstNode | undefined; readonly pattern?: RegExp } {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee);
  const [argument] = call.arguments ?? [];
  const isTest = method === "exec" || method === "test";
  const [holder, text] = isTest ? [callee?.object, argument] : [argument, callee?.object ?? undefined];
  const pattern = isTest || method === "match" ? resolveConstExpr(holder, context)?.value : undefined;
  return pattern instanceof RegExp ? { text, pattern } : {};
}

/** `ref.slice(0, 40)`, `url.split("#")[0]` and `url.replace(/\/$/, "")` begin as before. */
function keepsStart(call: AstNode, method: string, path: Path): boolean {
  const [first, second] = (call.arguments ?? []).map((argument) => unwrapExpression(argument)?.value);
  if (method === "split") return path[0] === "0";
  if (method !== "replace") return first === 0;
  return first instanceof RegExp && /^(?:\\\W|[\w-])+\+?\$$/.test(first.source) && second === "";
}

/** `<` or `[<>&"]` by itself, also as one of `&|<|>`. `<script>` and `<[^>]*>` leave `<img src=x onerror=…`. */
function takesEveryTag(source: string): boolean {
  const whole = source.replace(/^\((?:\?:)?([^()]*)\)$/, "$1");
  return [whole, ...whole.split("|")].some((part) => /^(?:<|\[(?!\^)[^\]<]*<[^\]]*\]\+?)$/.test(part));
}

const takesSyntax = new Map<string, boolean>();

/** `[^\w\s]` takes everything that HTML reads as more than text. */
function keepsNoSyntax({ source, flags }: RegExp): boolean {
  if (!/^\[\^(?:\\.|[^\]\\])+\]\+?$/.test(source)) return false;
  // Without `u`, `\p{L}` is a list of five characters. With `g`, a test begins where the last one ended.
  const key = `${flags}/${source}`;
  const known = takesSyntax.get(key);
  if (known !== undefined) return known;
  const taken = new RegExp(source, flags.replaceAll(/[gy]/g, ""));
  const isEvery = ["<", ">", "&", '"', "'"].every((character) => taken.test(character));
  takesSyntax.set(key, isEvery);
  return isEvery;
}

/** `.replace(/[^\w]/g, "")`, `.replaceAll("'", "''")` and, but not for SQL, `.replace(/[.*+?^${}()|[\]\\]/g, …)`. */
function isEscapingReplace(call: AstNode, trust: Trust): boolean {
  const [pattern, replacement] = (call.arguments ?? []).map((argument) => unwrapExpression(argument)?.value);
  const isForAll = getMemberPropertyName(unwrapExpression(call.callee)) === "replaceAll";
  if (trust === "option") return false;
  if (trust === "html") {
    if (!(pattern instanceof RegExp)) return isForAll && pattern === "<";
    const isKept = keepsNoSyntax(pattern) && typeof replacement === "string" && !/[<>&"']/.test(replacement);
    return pattern.global && (isKept || takesEveryTag(pattern.source));
  }
  const quote = replacement === "''" || replacement === '""' ? replacement.charAt(0) : undefined;
  // `.replace("'", "''")` stops at the first quote.
  if (quote !== undefined && pattern === quote) return isForAll;
  if (!(pattern instanceof RegExp) || !pattern.global) return false;
  const { source } = pattern;
  if (quote !== undefined) return source.includes(quote);
  if (replacement === "") return KEEPS_WORDS.test(source);
  return trust !== "sql" && trust !== "written" && /^\(?\[(?!\^)[^(]*\(/.test(source) && /\]\)?$/.test(source);
}

/** Comparisons whose other side is being read: in `if (a !== b) return`, each of the two asks about the other. */
const comparing = new Set<AstNode>();
/** What the other side of a comparison was found to be. Without it, checks that ask about each other never end. */
const ownSides = new WeakMap<AstNode, boolean>();
/** Sides that were not our own while another comparison was still being read, which can change its answer. */
const unsureSides = new Set<AstNode>();

/** Whether `side`, which `check` holds a value against, is our own, so not `isSent`. */
function isOwn(side: AstNode, check: AstNode, isSent: () => boolean): boolean {
  const known = ownSides.get(side);
  if (known !== undefined || unsureSides.has(side)) return known ?? false;
  comparing.add(check);
  const isOurs = !isSent();
  comparing.delete(check);
  if (isOurs || comparing.size === 0) ownSides.set(side, isOurs);
  else unsureSides.add(side);
  if (comparing.size === 0) unsureSides.clear();
  return isOurs;
}

/** `next` for `next as Path` and `next!`: a type changes nothing in what runs. */
export function textOf(node: AstNode | null | undefined, context: RuleContext): string {
  return context.sourceCode.getText(unwrapExpression(node));
}

/** Whether a part of a check is the value that the code uses later. */
type IsValue = (part: AstNode) => boolean;

/** `url.origin === SITE`, where the other side is no text that anyone can send. */
function isEqualToOwn(comparison: AstNode, isValue: IsValue, context: RuleContext): boolean {
  const { left, right } = comparison;
  if (left == null || right == null || comparing.has(comparison)) return false;
  const other = isValue(left) ? right : isValue(right) ? left : undefined;
  return other !== undefined && isOwn(other, comparison, () => letsAnyTextIn(other, context));
}

/**
 * Whether `test` being true, or with `negated` being false, means that one of its parts `holds`. With a `context`, a
 * test can wait in a const: `const isKnown = COLUMNS.has(sort);`.
 */
export function implies(
  test: AstNode | null | undefined,
  holds: (part: AstNode, negated: boolean) => boolean,
  negated = false,
  context?: RuleContext,
  /** What each const says when it is true, and when it is false. */
  known: readonly [Map<AstNode, boolean>, Map<AstNode, boolean>] = [new Map(), new Map()],
): boolean {
  const node = unwrapExpression(test);
  if (node?.type === "UnaryExpression" && node.operator === "!") {
    return implies(node.argument, holds, !negated, context, known);
  }
  if (node?.type === "AwaitExpression") return implies(node.argument, holds, negated, context, known);
  if (node?.type === "LogicalExpression") {
    const sides = [node.left, node.right].map((side) => implies(side, holds, negated, context, known));
    return node.operator === (negated ? "||" : "&&") ? sides.includes(true) : !sides.includes(false);
  }
  if (node === undefined || holds(node, negated)) return node !== undefined;
  const made = node.type === "Identifier" && context !== undefined ? resolveConstExpr(node, context) : undefined;
  if (made === undefined || made.type === "Identifier") return false;
  const answers = known[negated ? 1 : 0];
  const before = answers.get(made);
  if (before !== undefined) return before;
  // `const isKnown = isKnown && …` leads back to itself.
  answers.set(made, false);
  const answer = implies(made, holds, negated, context, known);
  answers.set(made, answer);
  return answer;
}

/** What `isAllowed({ redirectPath: next, base })` asks about. In `isAllowed({ user, action, sort })`, that is the user. */
const ASKED_KEYS = new Set(["href", "link", "path", "target", "to", "uri", "url", "value"]);

/** `next` in `isSafe(next)`, in `isSafe({ path: next, base })` and in `isSafe({ next })`. */
function askedValues(argument: AstNode): readonly AstNode[] {
  if (argument.type !== "ObjectExpression") return [argument];
  const properties = argument.properties ?? [];
  return properties
    .filter(({ key, computed }) => {
      return properties.length === 1 || ASKED_KEYS.has(splitWords(getPropertyName(key, computed) ?? "").at(-1) ?? "");
    })
    .map(({ value }) => value)
    .filter(isAstNode);
}

/**
 * Whether the code allows a value wherever `test` is true: past `if (!COLUMNS.has(sort)) return`, and in
 * `sort === "id" || sort === "name" ? sort : "id"`.
 */
function allows(
  test: AstNode | null | undefined,
  isValue: IsValue,
  context: RuleContext,
  trust: Trust = "any",
  isNegated = false,
): boolean {
  return implies(
    test,
    (node, negated) => {
      // `if (next && !ALLOWED.has(next)) return`: past it, `next` is allowed, or empty.
      if (negated && isValue(node)) return true;
      if (node.type === "BinaryExpression") {
        return node.operator === (negated ? "!==" : "===") && isEqualToOwn(node, isValue, context);
      }
      if (node.type !== "CallExpression" || negated) return false;
      const callee = unwrapExpression(node.callee);
      const method = getMemberPropertyName(callee);
      const { text, pattern } = matchedBy(node, context);
      if (text !== undefined && isValue(text)) {
        return pattern !== undefined && allowsOnlyWords(pattern, trust);
      }
      if (!(node.arguments ?? []).flatMap(askedValues).some(isValue)) return false;
      const list = method !== undefined && ALLOWING_METHODS.has(method) ? callee?.object : undefined;
      if (list == null) {
        const sent = (node.arguments ?? []).flatMap(askedValues).find(isValue);
        const isPage = trust === "page";
        const isWeak = (isPage || trust === "site") && letsSiteThrough(node, sent, context, isPage) === true;
        return ALLOWS.test(method ?? getIdentifierName(callee) ?? "") && !isWeak;
      }
      // A list that the caller sends allows what the caller likes.
      return !comparing.has(node) && isOwn(list, node, () => originOf(list, context) === "request");
    },
    isNegated,
  );
}

/** A `-` begins an option, and two of them a comment in SQL. */
function allowsOnlyWords({ source, multiline }: RegExp, trust: Trust): boolean {
  return !multiline && (trust === "sql" || trust === "option" ? ONLY_WORDS : WORDS_AND_DASHES).test(source);
}

/** `(field) => COLUMNS.has(field)`, or for `at` a field of the item: `(row) => COLUMNS.has(row.name)`. */
function allowsItem(fn: AstNode, at: Path, context: RuleContext, trust: Trust): boolean {
  const name = getIdentifierName(fn.params?.[0]);
  const text = [name, ...at].join(".");
  const isValue: IsValue = (part) => textOf(part, context) === text;
  return name !== undefined && allows(onlyReturnedValue(fn), isValue, context, trust);
}

/** The function that a declaration names: `function run() {}`, `const run = () => {}`. */
function functionIn(defined: AstNode | undefined): AstNode | undefined {
  const body = defined?.type === "VariableDeclarator" ? unwrapExpression(defined.init) : defined;
  return FUNCTION_TYPES.has(body?.type ?? "") ? body : undefined;
}

/** They throw. SvelteKit's `fail(400)` returns an answer. */
const THROWING = new Set([
  "@sveltejs/kit error",
  "@sveltejs/kit redirect",
  "next/navigation forbidden",
  "next/navigation notFound",
  "next/navigation permanentRedirect",
  "next/navigation redirect",
  "next/navigation unauthorized",
]);

function lastStatement(statement: AstNode | readonly AstNode[] | null | undefined): AstNode | undefined {
  const only = isAstNode(statement) ? statement : undefined;
  return only?.type === "BlockStatement" ? asNodeList(only.body).at(-1) : only;
}

/** Whether a statement leaves the function or the loop: `return`, or a block that ends in one. */
export function leaves(statement: AstNode | readonly AstNode[] | null | undefined, context?: RuleContext): boolean {
  const last = lastStatement(statement);
  const called = last?.type === "ExpressionStatement" ? unwrapExpression(last.expression)?.callee : undefined;
  if (called != null && context !== undefined) {
    const { from, name } = importedName(called, context) ?? {};
    return THROWING.has(`${from} ${name}`);
  }
  return ["ReturnStatement", "ThrowStatement", "ContinueStatement"].includes(last?.type ?? "");
}

/** The variable that `sort` or `data.sort` starts with. */
function rootVariable(node: AstNode, context: RuleContext): ScopeVariable | undefined {
  let root = unwrapExpression(node);
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  return root?.type === "Identifier" ? findVariable(root, context) : undefined;
}

/** A write to one of them changes the others, and the whole URL: `url.host = next` changes `url.origin`. */
const URL_SITE = /\.(?:host|hostname|href|origin)\.$/;

/** Where the code gives `sort`, or the `data` of `data.sort`, another value. */
function writesOf(use: AstNode, path: Path, context: RuleContext): readonly AstNode[] {
  const { getText } = context.sourceCode;
  const text = `${[textOf(use, context), ...path].join(".")}.`;
  return (rootVariable(use, context)?.references ?? [])
    .filter((ref) => {
      const { whole } = wholeMember(ref.identifier);
      const { parent } = whole;
      // `Object.assign(data, input)`.
      const isFilled = parent?.type === "CallExpression" && parent.arguments?.[0] === whole;
      if (isFilled && getText(unwrapExpression(parent.callee)) === "Object.assign") return true;
      if (whole === ref.identifier) return ref.init !== true && ref.isWrite?.() === true;
      if (parent?.type !== "AssignmentExpression" || parent.left !== whole) return false;
      const written = `${getText(whole)}.`;
      const url = written.replace(URL_SITE, ".");
      const isSite = url !== written && [text, text.replace(URL_SITE, ".")].includes(url);
      return isSite || text.startsWith(written.endsWith(".href.") ? url : written);
    })
    .map(({ identifier }) => identifier);
}

/** `next = "/"` in `if (!ALLOWED.has(next)) next = "/";`: past it, the value is an allowed one or this one. */
function replaces(statement: AstNode, use: AstNode, context: RuleContext): boolean {
  const write = unwrapExpression(lastStatement(statement)?.expression);
  if (write?.type !== "AssignmentExpression" || write.operator !== "=") return false;
  // `const DEFAULT = c.req.query("d")` in the function holds what someone sent.
  const declared = write.right == null ? undefined : findVariable(write.right, context)?.defs?.[0]?.node;
  const isConstant =
    CONSTANT.test(nameOf(write.right) ?? "") && (declared === undefined || enclosingFunction(declared) === undefined);
  const isOwnValue = isConstant || resolveStaticString(write.right, context) !== undefined;
  return isOwnValue && textOf(write.left, context) === textOf(use, context);
}

export const LOOPS = new Set([
  "DoWhileStatement",
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "WhileStatement",
]);

/** The test in `assert(ALLOWED.has(next))`, or all of `await assertAllowed(next)`: past either, it was right. */
function assertedBy(expression: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = unwrapExpression(expression);
  const call = target?.type === "AwaitExpression" ? unwrapExpression(target.argument) : target;
  if (/^(?:assert(?:\.ok)?|invariant)$/.test(textOf(call?.callee, context))) return call?.arguments?.[0];
  // `ensureSafePath(next)` gives back another one, and `ensureSafe(next)` says something about this one.
  const isAsserting = /^assert|^ensure_?(?:allowed|safe|same_?(?:origin|site)|trusted\w*)$/i;
  return isAsserting.test(nameOf(call?.callee) ?? "") ? call : undefined;
}

/**
 * Whether this code runs only where a test says that something `holds`: past `if (!ok) return;`, in the branch of an
 * `if` or a `?:`, and after `ok &&` or `!ok ||`. A test says nothing about a value that came after it.
 */
export function isGuarded(
  use: AstNode,
  context: RuleContext,
  holds: (part: AstNode, negated: boolean) => boolean,
  path: Path = [],
): boolean {
  const writes = writesOf(use, path, context);
  const variable = rootVariable(use, context);
  const loops: AstNode[] = [];
  // Written between the check and the use, or on the last round of a loop that doesn't check again.
  const isOld = (part: AstNode, own?: AstNode): boolean =>
    writes.some(
      (write) =>
        !isInside(write, own) &&
        ((part.range[0] < write.range[0] && write.range[0] < use.range[0]) ||
          loops.some((loop) => isInside(write, loop) && !isInside(part, loop))),
    );
  /** `own` is a branch whose writes the test already decides about. */
  const says = (test: AstNode | null | undefined, isNegated = false, own?: AstNode): boolean =>
    implies(test, (part, negated) => holds(part, negated) && !isOld(part, own), isNegated, context);
  const isPast = ({ type, consequent, test, expression }: AstNode): boolean => {
    // `assertAllowed(next);` throws when it isn't.
    if (type === "ExpressionStatement") return says(assertedBy(expression, context));
    if (type !== "IfStatement" || !isAstNode(consequent)) return false;
    // A `break` goes past the rest of this block. `break outer` can end one that this code is not in.
    const last = lastStatement(consequent);
    const isBreak = last?.type === "BreakStatement" && last.label == null;
    return isBreak || leaves(consequent, context)
      ? says(test, true)
      : replaces(consequent, use, context) && says(test, true, consequent);
  };
  // A callback sees what was checked outside it, when nothing ever writes the value again.
  const isSeenInside = (fn: AstNode): boolean =>
    fn.type !== "FunctionDeclaration" &&
    writes.length === 0 &&
    variable !== undefined &&
    variable.defs?.every(({ name }) => name != null && !isInside(name, fn)) === true;
  for (let child = use, parent = use.parent; parent != null; child = parent, parent = parent.parent) {
    if (FUNCTION_TYPES.has(parent.type) && !isSeenInside(parent)) return false;
    if (LOOPS.has(parent.type)) loops.push(parent);
    const isBranch = parent.type === "ConditionalExpression" || parent.type === "IfStatement";
    if (isBranch && parent.consequent === child && says(parent.test)) return true;
    if (isBranch && parent.alternate === child && says(parent.test, true)) return true;
    if (parent.type === "LogicalExpression" && parent.right === child && parent.operator !== "??") {
      if (says(parent.left, parent.operator === "||")) return true;
    }
    if (!/^(?:BlockStatement|Program|SwitchCase)$/.test(parent.type)) continue;
    const statements = asNodeList(parent.type === "SwitchCase" ? parent.consequent : parent.body);
    if (statements.slice(0, statements.indexOf(child)).some(isPast)) return true;
  }
  return false;
}

/** What `isChecked` found for each use. Thirty variables made of each other ask the same 100 things 200,000 times. */
const checked = new WeakMap<AstNode, Map<string, boolean>>();

/** `if (!COLUMNS.includes(sort)) return;` before the use, or `COLUMNS.includes(sort) ? sort : "name"` around it. */
export function isChecked(use: AstNode, context: RuleContext, path: Path = [], trust: Trust = "any"): boolean {
  const answers = checked.get(use) ?? new Map<string, boolean>();
  const key = [trust, ...path].join("\0");
  const found = answers.get(key);
  if (found !== undefined) return found;
  // `const { sort } = data` reads what a check of `data.sort` allowed.
  const text = [textOf(use, context), ...path].join(".");
  const variable = rootVariable(use, context);
  // Another function can have a `sort` too.
  const isValue: IsValue = (part) => textOf(part, context) === text && rootVariable(part, context) === variable;
  const isAllowed = isGuarded(use, context, (part, negated) => allows(part, isValue, context, trust, negated), path);
  checked.set(use, answers.set(key, isAllowed));
  return isAllowed;
}

/** `timingSafeEqual(a, b)`, `constantTimeEqual(a, b)`: nobody compares anything but proofs that way. */
const EQUAL_IN_CONSTANT_TIME = /^(?:timing_?safe|constant_?time)_?(?:equals?|compare)$/i;
const EQUAL = /equals?$/i;
/** `verifyStripeSignature(secret, body, header)`, `validateWebhook({ body, header })`. */
const VERIFIES = /^(?:is|check|validate|verify)\w*(?:hmac|signature|webhook)/i;
const MAC_WORDS = new Set(["hmac", "mac", "sign", "signature"]);

/** Whether `test` is true of an identifier in an expression, or in what its variables were made from. */
function someSource(
  node: AstNode,
  context: RuleContext,
  test: (identifier: AstNode, variable: ScopeVariable) => boolean,
  seen = new Set<ScopeVariable>(),
): boolean {
  let isFound = false;
  walkAst(node, (part) => {
    const variable = part.type === "Identifier" && !isFound ? findVariable(part, context) : undefined;
    if (variable === undefined) return !isFound;
    isFound = test(part, variable);
    const defined = variable.defs?.[0]?.node;
    if (isFound || seen.has(variable) || defined?.type !== "VariableDeclarator" || !isAstNode(defined.init)) {
      return !isFound;
    }
    seen.add(variable);
    isFound = someSource(defined.init, context, test, seen);
    return !isFound;
  });
  return isFound;
}

/** `req.body` for the `req` in `req.body.slice(1)`: what is read of a variable, without the methods. */
function wholeRead(identifier: AstNode): AstNode {
  let whole = identifier;
  while (whole.parent?.type === "MemberExpression" && whole.parent.object === whole) {
    if (whole.parent.parent?.type === "CallExpression" && whole.parent.parent.callee === whole.parent) break;
    whole = whole.parent;
  }
  return whole;
}

const readOf = (identifier: AstNode, context: RuleContext): string => context.sourceCode.getText(wholeRead(identifier));

/** `validateEvent(body, headers, secret)` and `stripe.webhooks.constructEvent(body, signature, secret)`, which throw. */
const VERIFIES_OR_THROWS = /^(?:constructEvent(?:Async)?|validateEvent)$/;

/**
 * Whether a call that throws for a wrong signature ran before this code, or whether this is the `catch` around it, past
 * `if (error instanceof WebhookVerificationError) throw`.
 */
function isPastVerifier(use: AstNode, covers: (part: AstNode) => boolean, context: RuleContext): boolean {
  const verifies = (part: AstNode): boolean =>
    part.type === "CallExpression" &&
    VERIFIES_OR_THROWS.test(nameOf(part.callee) ?? "") &&
    (part.arguments?.length ?? 0) > 2 &&
    covers(part.arguments?.[0] ?? part);
  const runs = (statement: AstNode): boolean => {
    if (statement.type === "TryStatement") {
      const { block, handler } = statement;
      return (
        isAstNode(block) && asNodeList(block.body).some(runs) && (handler == null || leaves(handler.body, context))
      );
    }
    return (
      /^(?:ExpressionStatement|ReturnStatement|VariableDeclaration)$/.test(statement.type) &&
      someNode([statement], verifies)
    );
  };
  const refuses = ({ type, test, consequent }: AstNode): boolean =>
    type === "IfStatement" &&
    test?.type === "BinaryExpression" &&
    test.operator === "instanceof" &&
    /signature|verif/i.test(nameOf(test.right) ?? "") &&
    leaves(consequent, context);
  for (let child = use, { parent } = use; parent != null; child = parent, { parent } = parent) {
    if (FUNCTION_TYPES.has(parent.type)) return false;
    if (parent.type !== "BlockStatement") continue;
    const before = asNodeList(parent.body).slice(0, asNodeList(parent.body).indexOf(child));
    if (before.some(runs)) return true;
    const around = parent.parent?.type === "CatchClause" ? parent.parent.parent : undefined;
    const isTried = isAstNode(around?.block) && someNode([around.block], verifies);
    if (isTried && before.some(refuses)) return true;
  }
  return false;
}

/**
 * Whether someone with the key signed this very text, and this code runs only after the signature was right: past
 * `if (!timingSafeEqual(sent, hmac(secret, body))) return`. A check of another value says nothing about this one.
 */
export function isSigned(text: AstNode, context: RuleContext): boolean {
  const sent: { readonly variable: ScopeVariable; readonly name: unknown; readonly read: string }[] = [];
  walkAst(text, (part) => {
    const variable = part.type === "Identifier" ? findVariable(part, context) : undefined;
    if (variable !== undefined && [part, wholeRead(part)].some((read) => letsAnyTextIn(read, context))) {
      sent.push({ variable, name: part.name, read: readOf(part, context) });
    }
  });
  // `verify(req.body)` and `verify(req)` cover `req.body`, and `verify(req.headers)` doesn't.
  const covers = (part: AstNode): boolean =>
    sent.length > 0 &&
    sent.every(({ variable, name, read }) =>
      someSource(part, context, (identifier, other) => {
        return other === variable && [name, read].includes(readOf(identifier, context));
      }),
    );
  if (isPastVerifier(text, covers, context)) return true;
  return isGuarded(text, context, (part, negated) => {
    if (negated) return false;
    // `const isValid = await verifySignature(body, header); if (!isValid) return`.
    const answer = resolveConstExpr(part, context);
    const call = unwrapExpression(answer?.type === "AwaitExpression" ? answer.argument : answer);
    if (call?.type !== "CallExpression") return false;
    const name = nameOf(call.callee) ?? "";
    const args = call.arguments ?? [];
    if (VERIFIES.test(name) || EQUAL_IN_CONSTANT_TIME.test(name)) return args.some(covers);
    const isMac = (arg: AstNode): boolean =>
      arg.type === "CallExpression" && splitWords(nameOf(arg.callee) ?? "").some((word) => MAC_WORDS.has(word));
    return EQUAL.test(name) && args.some((arg) => isMac(arg) && covers(arg));
  });
}

/** True when the file shows that any text can get in: it came with a request, or its type allows it. */
export function letsAnyTextIn(node: AstNode | null | undefined, context: RuleContext): boolean {
  return RANK[originOf(node, context)] >= RANK.text;
}

export function isInside(node: AstNode, whole: AstNode | null | undefined): boolean {
  return whole != null && whole.range[0] <= node.range[0] && node.range[1] <= whole.range[1];
}

/** Without positions: a list whose items moved. */
function withoutPositions(path: Path): Path {
  return path.map((name) => (INDEX.test(name) ? "" : name));
}

/** `query.parts.push`, as a whole and as the names after `query`. */
function wholeMember(use: AstNode): { readonly whole: AstNode; readonly names: readonly string[] } {
  const names: string[] = [];
  let whole = use;
  while (whole.parent?.type === "MemberExpression" && whole.parent.object === whole) {
    whole = whole.parent;
    names.push(getMemberPropertyName(whole) ?? "");
  }
  return { whole, names };
}

/** All uses of a variable but the one that declares it. */
function usesOfVariable({ references }: ScopeVariable): readonly AstNode[] {
  return references.filter(({ init }) => init !== true).map(({ identifier }) => identifier);
}

/** Whether `parts[0]` can be another item than the one that was put first. */
function hasMoved(variable: ScopeVariable): boolean {
  const holder = variable.defs?.[0]?.name?.parent;
  // `const [first, ...others] = parts`, where `others[0]` is the second part.
  if (holder?.type === "RestElement" && holder.parent?.type === "ArrayPattern") return true;
  return usesOfVariable(variable).some((use) => {
    const { whole, names } = wholeMember(use);
    const isCalled = whole.parent?.type === "CallExpression" && whole.parent.callee === whole;
    return isCalled && MOVING_METHODS.has(names.at(-1) ?? "");
  });
}

/**
 * Another name for the same value: `const copy = row`, or for an item of it: `for (const row of rows)` and
 * `rows.forEach((row) => …)`.
 */
function otherName(whole: AstNode, method = ""): { name?: AstNode | null | undefined; isItem?: boolean } {
  const { parent } = whole;
  if (parent?.type === "VariableDeclarator" && parent.init === whole) return { name: parent.id };
  if (parent?.type === "ForOfStatement" && parent.right === whole) {
    return { name: parent.left?.declarations?.[0]?.id, isItem: true };
  }
  return ITEM_CALLBACKS.has(method) ? { name: parent?.arguments?.[0]?.params?.[0], isItem: true } : {};
}

/**
 * One reading of a function: `wrap("a")` returns what it makes of "a", whoever else calls `wrap`. The path that `gets`
 * takes starts with the position of the argument, or with an empty name for any of them.
 */
interface Frame {
  readonly fn?: AstNode;
  readonly call?: AstNode | undefined;
  readonly outer?: Frame;
  /** Which path of the result is read. */
  readonly key?: string;
  readonly gets?: (way: Path) => Origin;
  /** A schema is given this function. The types of its parameters say what someone hopes for. */
  readonly isGiven?: boolean;
  /** What was found for each variable, by the path that was read. */
  readonly known: Map<ScopeVariable, Map<string, Origin>>;
  /** What is being read. `node = node.next` leads back here one name deeper each time, so then the whole value counts. */
  readonly open: Set<ScopeVariable>;
}

/**
 * What makes a value `fixed` besides being written in the code: an escape for `any` syntax, or one that holds for `html`
 * or `sql`, and a check by its name, which for a `site` may not let another one through, nor for a `page` a script. No
 * escape keeps a text from being an `option`. With `written`, only a number does. With `caller`, what a page reads from
 * its own address or form is no `request`: nobody else sent it.
 */
type Trust = "any" | "caller" | "html" | "option" | "page" | "site" | "sql" | "written";

/** Says where a value comes from. A value made of several parts is as bad as its worst one. */
export function originOf(node: AstNode | null | undefined, context: RuleContext, trust: Trust = "any"): Origin {
  const isWritten = trust === "written";
  let frame: Frame = { known: new Map(), open: new Set() };
  /** The functions that were read, each with the paths of its result. */
  const entered = new Map<AstNode, Set<string>>();
  let reads = 0;
  /** The variables that are read as another name for a value. */
  const renamed = new Set<ScopeVariable>();
  /** Functions that parse, and are being read. */
  const asked = new Set<AstNode>();
  /** Addresses of a URL that are being read: `const url = new URL(url.pathname)` leads back to itself. */
  const addresses = new Set<AstNode>();
  /** Whether the code decodes or cuts what is being read: an escape and a safe start no longer say anything about it. */
  let isChanged = false;

  const changed = (read: () => Origin): Origin => {
    const before = isChanged;
    isChanged = true;
    const origin = read();
    isChanged = before;
    return origin;
  };

  const isEscape = (name: string) =>
    !isWritten &&
    !isChanged &&
    trust !== "option" &&
    (trust === "sql" ? escapesSql(name) : (trust === "html" ? HTML_ESCAPES : ESCAPES).test(name));

  const within = (next: Frame, read: () => Origin): Origin => {
    const before = frame;
    frame = next;
    const origin = read();
    frame = before;
    return origin;
  };

  /** The readings of `fn` that this code is in, the innermost one first. */
  const readingsOf = (fn: AstNode | undefined): readonly Frame[] => {
    const found: Frame[] = [];
    for (let at: Frame | undefined = frame; at !== undefined; at = at.outer) if (at.fn === fn) found.push(at);
    return fn === undefined ? [] : found;
  };

  /** Reads what `fn` returns when it gets what `gets` says, which belongs to the code outside. */
  const entering = (
    reading: Omit<Frame, "known" | "open" | "outer"> & { readonly fn: AstNode },
    path: Path,
  ): Origin => {
    const outer = frame;
    const gets = (way: Path): Origin => within(outer, () => reading.gets?.(way) ?? "unknown");
    return within({ ...reading, gets, outer, known: new Map(), open: new Set() }, () => ofReturns(reading.fn, path));
  };

  // `path` is what is read of a value: `["clauses"]` in `const { clauses } = build(input)`.
  const ofReturns = (fn: AstNode, path: Path): Origin => {
    if (!isAstNode(fn.body)) return "unknown";
    if (fn.body.type !== "BlockStatement") return of(fn.body, path);
    const returned: Origin[] = [];
    walkAst(fn.body, (inner) => {
      if (FUNCTION_TYPES.has(inner.type)) return false;
      if (inner.type === "ReturnStatement") returned.push(of(inner.argument, path));
      return undefined;
    });
    return worst(returned);
  };

  /** What a function gets where it is called, `escape(value)`, or passed on, `list.map(escape)`. */
  const ofPassed = (fn: AstNode, way: Path): Origin => {
    const call = fn.parent;
    if (call?.type !== "CallExpression") return "unknown";
    if (call.callee === fn) return ofArguments(call, way);
    const callee = unwrapExpression(call.callee);
    if (callee?.type !== "MemberExpression" || call.arguments?.includes(fn) !== true) return "unknown";
    const method = getMemberPropertyName(callee) ?? "";
    const [position = "", ...path] = way;
    const index = Number(position);
    const item = ["", ...path];
    const listens = method === "on" || method === "once";
    if (listens && getStringValue(call.arguments[0]) === "message") return "request";
    if (method === "then") return index === 0 ? of(callee.object, path) : "fixed";
    if (method === "from" && call.arguments[1] === fn) return index === 0 ? of(call.arguments[0], item) : "fixed";
    if (method === "reduce") {
      return index === 0 ? of(call.arguments[1], path) : index === 1 ? of(callee.object, item) : "fixed";
    }
    // `params.forEach((value, key) => …)`.
    if (method === "forEach" && index < 2 && isKeyed(callee.object)) {
      return of(callee.object, ["", index === 0 ? "1" : "0", ...path]);
    }
    if (!ITEM_CALLBACKS.has(method)) return "unknown";
    return index === 0 ? of(callee.object, item) : "fixed";
  };

  const isKeyed = (target: AstNode | null | undefined): boolean => {
    const made = resolveConstExpr(target, context);
    if (made?.type === "NewExpression") return KEYED.has(getIdentifierName(made.callee) ?? "");
    return FORMS.has(nameOf(target) ?? "");
  };

  const ofArguments = (call: AstNode, way: Path): Origin => ofArray({ ...call, elements: call.arguments ?? [] }, way);

  /** The argument behind a parameter, while its function is read for one call. */
  const argumentOf = (node: AstNode | undefined, from = frame): AstNode | undefined => {
    const { node: fn, name } = (node === undefined ? undefined : findVariable(node, context)?.defs?.[0]) ?? {};
    const index = name === undefined ? -1 : (fn?.params?.indexOf(name) ?? -1);
    let at: Frame | undefined = from;
    while (at !== undefined && (at.fn !== fn || at.call === undefined)) at = at.outer;
    if (index < 0 || at?.outer === undefined) return node;
    return argumentOf(unwrapExpression(at.call?.arguments?.[index]), at.outer);
  };

  /** What is read at a path can depend on what becomes of it. */
  const keyOf = (path: Path): string => [String(isChanged), ...path].join("\0");

  /** What a function returns, for a function written in place or named here. */
  const ofResult = (named: AstNode | undefined, path: Path, call?: AstNode): Origin => {
    const fn = argumentOf(named);
    if (named === undefined || fn === undefined) return "unknown";
    if (FUNCTION_TYPES.has(fn.type) && fn === named) return ofReturns(fn, path);
    const name = getIdentifierName(fn) ?? "";
    const { node: defined, name: definedAs } = findVariable(fn, context)?.defs?.[0] ?? {};
    const source = defined?.parent?.type === "ImportDeclaration" ? getStringValue(defined.parent.source) : undefined;
    const isForSql = trust !== "sql" || !NO_SQL_PACKAGE.test(source ?? "");
    if (
      isRandomId(fn, context) ||
      PLAIN_FUNCTIONS.has(name) ||
      SCHEMA_FUNCTIONS.has(name) ||
      (isEscape(name) && isForSql)
    )
      return "fixed";
    const isNamed = definedAs !== undefined && definedAs === defined?.id;
    const body = FUNCTION_TYPES.has(fn.type) ? fn : isNamed ? functionIn(defined) : undefined;
    if (body === undefined) return "unknown";
    const gets = (way: Path): Origin => (call === undefined ? ofPassed(named, way) : ofArguments(call, way));
    const around = readingsOf(body);
    const at = around.length === 0 ? path : [];
    const key = keyOf(at);
    const before = entered.get(body) ?? new Set();
    // Looked at already, so only what goes in this time is new.
    if (around.some((reading) => reading.key === key) || (reads > MOST_READS && before.has(key))) return gets([""]);
    reads += 1;
    entered.set(body, before.add(key));
    return entering({ fn: body, call, key, gets }, at);
  };

  /** Where a function is used by its name. */
  const usesOf = (fn: AstNode): readonly AstNode[] => {
    const name =
      fn.type === "FunctionDeclaration" ? fn.id : fn.parent?.type === "VariableDeclarator" ? fn.parent.id : undefined;
    const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
    return variable === undefined ? [] : usesOfVariable(variable);
  };

  /** The calls of a function by its name, in this file. */
  const callsOf = (fn: AstNode): readonly AstNode[] =>
    usesOf(fn).filter((use) => use.parent?.type === "CallExpression" && use.parent.callee === use);

  /** What `defineHandler({ query: Page })(async (c, { query }) => …)` lets through as its second argument. */
  const ofDefinedHandler = (fn: AstNode, [kind = "", ...inKind]: Path): Origin | undefined => {
    const schemas = definedHandler(fn, context)?.options;
    return schemas === undefined ? undefined : ofSent([getOption(schemas, kind, context)], inKind);
  };

  /** A parameter: what its type allows, what the list holds that calls back, or what the callers in this file pass. */
  const ofParameter = (fn: AstNode, name: AstNode, path: Path): Origin => {
    const index = (fn.params ?? []).findIndex((param) => isInside(name, param));
    const param = fn.params?.[index];
    const at = [...pathInPattern(name, param), ...path];
    const [reading] = readingsOf(fn);
    const way = param?.type === "RestElement" ? pathInRest(index, at) : [String(index), ...at];
    if (reading?.isGiven === true) return reading.gets?.(way) ?? "request";
    const validated = index === 1 ? ofDefinedHandler(fn, at) : undefined;
    if (validated !== undefined) return validated;
    const byDefault = param?.type === "AssignmentPattern" ? of(param.right, at) : "fixed";
    const places = index === 0 && reading === undefined ? handlerPlaces(fn) : [];
    const sent = places.map((place) => ofHandlerInput(place, at)).filter((origin) => origin !== undefined);
    if (sent.length > 0) return worst([byDefault, ...sent, ...callsOf(fn).map((call) => ofPassed(call, way))]);
    const type = declaredType(name, context);
    if (isPlainType(type, context) || (type === undefined && isCountedByDefault(param))) return "fixed";
    const isForm = FORMS.has(getIdentifierName(name) ?? "") || getIdentifierName(type?.typeName) === "FormData";
    if (isRequestCallback(fn) || isForm || readsRequest(undefined, at)) return "request";
    return worst([byDefault, reading?.gets?.(way) ?? ofCallers(fn, name, way)]);
  };

  /** What the callers in this file pass as the parameter `name`, or what its type allows when they are elsewhere. */
  const ofCallers = (fn: AstNode, name: AstNode, way: Path): Origin => {
    // `((sort) => …)(input)` and `each((sort) => …)` show all that they get. One run in place that has a name can call itself too.
    if (fn.parent?.type === "CallExpression" && (fn.parent.callee !== fn || !fn.id)) {
      return typed(name, () => ofPassed(fn, way));
    }
    const declaration = fn.type === "FunctionDeclaration" ? fn : fn.parent?.parent;
    const isExported = declaration?.parent?.type.startsWith("Export") === true;
    const uses = isExported ? [] : usesOf(fn);
    if (uses.length === 0) return typed(name, () => "unknown");
    return worst(uses.map((use) => ofPassed(use, way)));
  };

  const ofVariable = (variable: ScopeVariable, path: Path): Origin => {
    const { node: defined, name } = variable.defs?.[0] ?? {};
    if (defined === undefined || name === undefined) return "unknown";
    if (defined.type === "TSEnumDeclaration") return "fixed";
    if (FUNCTION_TYPES.has(defined.type)) return name === defined.id ? "unknown" : ofParameter(defined, name, path);
    if (defined.type !== "VariableDeclarator") return "unknown";
    const at = [...pathInPattern(name, defined.id), ...path];
    const loop = defined.parent?.parent;
    if (loop?.type === "ForOfStatement" && loop.left === defined.parent) return of(loop.right, ["", ...at]);
    return loop?.type === "ForInStatement" && loop.left === defined.parent ? of(loop.right) : of(defined.init, at);
  };

  /** What is put into a value under another name that it has. */
  const ofOtherName = (name: AstNode | null | undefined, path: Path): Origin => {
    const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
    // `const same = row`, where `row` is another name for `same`.
    if (variable === undefined || renamed.has(variable)) return "fixed";
    renamed.add(variable);
    const origin = worst(usesOfVariable(variable).map((use) => ofChange(use, path)));
    renamed.delete(variable);
    return origin;
  };

  /** What a use of a variable puts into it: `text += part`, `list.push(part)`, `table[key] = part`. */
  const ofChange = (use: AstNode, path: Path): Origin => {
    const { whole, names } = wholeMember(use);
    const { parent } = whole;
    const parts = parent?.arguments ?? [];
    const method = parent?.type === "CallExpression" && parent.callee === whole ? names.at(-1) : undefined;
    const way = method === undefined ? names : names.slice(0, -1);
    // `data.page = 1` says nothing about `data.sort`.
    if (way.some((name, index) => name !== "" && (path[index] ?? "") !== "" && name !== path[index])) return "fixed";
    const rest = path.slice(way.length);
    // `({ ref } = input)`, `[ref] = parts` and `for (ref of parts)`.
    const target = wholePattern(whole);
    const into = [...pathInPattern(whole, target), ...rest];
    if (target.parent?.left === target) {
      if (target.parent.type === "AssignmentExpression") return of(target.parent.right, into);
      if (target.parent.type === "ForOfStatement") return of(target.parent.right, ["", ...into]);
      if (target.parent.type === "ForInStatement") return of(target.parent.right);
    }
    // `Object.assign(options, input)`.
    if (parts[0] === whole && nameOf(parent?.callee) === "assign") return ofEach(parts.slice(1), rest);
    if (ADDING_METHODS.has(method ?? "")) return method === "set" ? ofEntry(parts, rest) : ofEach(parts, rest.slice(1));
    const { name, isItem = false } = otherName(whole, method);
    return ofOtherName(name, isItem ? rest.slice(1) : rest);
  };

  /** `cache.get(key)` reads a value that `cache.set(key, value)` put in, and never the key. */
  const ofEntry = (parts: readonly AstNode[], [, position = "", ...rest]: Path): Origin =>
    position === "0" || position === "1" ? of(parts[Number(position)], rest) : ofEach(parts);

  /** What the schemas between a client and this code let through at `path`. */
  const letsText = (schemas: readonly (AstNode | undefined)[], path: Path): boolean =>
    takesAnyText(schemas, path, context, {
      returnsText(fn, at, from) {
        // A function that parses with itself shows nothing.
        if (asked.has(fn) || asked.size >= MOST_PARSES) return true;
        asked.add(fn);
        const gets = ([position, ...way]: Path): Origin =>
          position !== "0" || from(way) === false ? "fixed" : "request";
        const origin = entering({ fn, isGiven: true, gets }, at);
        asked.delete(fn);
        return origin !== "fixed";
      },
      allowsListed(fn, at) {
        return !isWritten && allowsItem(fn, at, context, trust);
      },
      allowsPattern: (pattern) =>
        (trust === "option" && !isChanged && refusesDash(pattern)) || allowsOnlyWords(pattern, trust),
      allowsUrl: () => trust === "option" && !isChanged,
    });
  const ofSent = (schemas: readonly (AstNode | undefined)[], path: Path): Origin =>
    letsText(schemas, path) ? "request" : "fixed";

  /** The schema of `c.req.valid("query")`: in `zValidator("query", Query)`, or in the route of `app.openapi(route, …)`. */
  const validatorSchema = (valid: AstNode): AstNode | undefined => {
    const target = getStringValue(valid.arguments?.[0]) ?? "";
    // `valid()` may sit in a callback inside the handler.
    for (let fn = enclosingFunction(valid); fn !== undefined; fn = enclosingFunction(fn)) {
      const registered = fn.parent?.type === "CallExpression" ? (fn.parent.arguments ?? []) : [];
      const validator = registered.find(
        (argument) => argument.type === "CallExpression" && getStringValue(argument.arguments?.[0]) === target,
      );
      if (validator !== undefined) return validator.arguments?.[1];
      const route = resolveConstExpr(registered[0], context);
      const request = getOption(route?.arguments?.[0], "request", context);
      const part = getOption(request, ROUTE_PARTS.get(target) ?? target, context);
      if (part === undefined) continue;
      // `{ content: { "application/json": { schema: Body } } }`.
      const content = resolveConstExpr(getOption(part, "content", context), context);
      const media = content?.properties?.filter(({ key }) => getPropertyName(key)?.includes(target) === true);
      if (media !== undefined) {
        return media.length === 1 && isAstNode(media[0]?.value)
          ? getOption(media[0].value, "schema", context)
          : undefined;
      }
      // `body: jsonContent(Body, "…")`, where a helper puts the schema there.
      const isHelper = part.type === "CallExpression" && getIdentifierName(part.callee) !== undefined;
      return isHelper && ROUTE_PARTS.get(target) === "body" ? part.arguments?.[0] : part;
    }
    return undefined;
  };

  /** The places that a function is put in: itself, its name, or a wrapper around either, `.handler(withAuth(run))`. */
  const handlerPlaces = (fn: AstNode): readonly AstNode[] =>
    [fn, ...usesOf(fn)].map((place) => {
      let whole = place;
      while (
        whole.parent?.type === "CallExpression" &&
        whole.parent.callee !== whole &&
        getIdentifierName(whole.parent.callee) !== undefined
      ) {
        whole = whole.parent;
      }
      return whole;
    });

  /** The schema of an MCP tool: `registerTool(name, { inputSchema }, run)`, and `tool(name, shape, run)` before it. */
  const ofToolInput = (args: readonly AstNode[], run: AstNode, isOld: boolean, path: Path): Origin | undefined => {
    const before = resolveConstExpr(args[args.indexOf(run) - 1], context);
    if (args.indexOf(run) < 1 || before?.type === "Literal") return undefined;
    if (isOld) return ofSent([before], path);
    const schema = getOption(before, "inputSchema", context);
    return schema === undefined && before?.type === "ObjectExpression" ? undefined : ofSent([schema], path);
  };

  /** What a client sends a handler, at `path` in the handler's first parameter, or undefined for anything else there. */
  const ofHandlerInput = (fn: AstNode, path: Path): Origin | undefined => {
    const [first, ...rest] = path;
    const owner = fn.parent;
    if (owner?.type === "Property") {
      // Astro's `defineAction({ input, handler })`, and TanStack Router's `{ validateSearch, beforeLoad }`.
      const input = getOption(owner.parent, "input", context);
      const isHandler = getPropertyName(owner.key, owner.computed) === "handler";
      if (input !== undefined && isHandler) return ofSent([input], path);
      const search = first === "search" ? getOption(owner.parent, "validateSearch", context) : undefined;
      return search === undefined ? undefined : ofSent([search], rest);
    }
    const callee = owner?.type === "CallExpression" ? unwrapExpression(owner.callee) : undefined;
    // `defineNuxtRouteMiddleware((to) => … to.query.next)`.
    if (ROUTE_ADDRESS.has(first ?? "") && nuxtName(callee, context) === "defineNuxtRouteMiddleware") {
      return trust === "caller" ? "unknown" : "request";
    }
    if (callee?.type !== "MemberExpression") return undefined;
    const method = getMemberPropertyName(callee);
    if (method === "registerTool" || method === "tool") {
      return ofToolInput(owner?.arguments ?? [], fn, method === "tool", path);
    }
    const schemas: (AstNode | undefined)[] = [];
    // `const list = list.input(Query)` leads back to itself.
    const seen = new Set<AstNode>();
    let step = resolveConstExpr(callee.object, context);
    while (step?.type === "CallExpression" && !seen.has(step)) {
      seen.add(step);
      const next = unwrapExpression(step.callee);
      const name = INPUT_STEPS.get(getMemberPropertyName(next) ?? "");
      if (name !== undefined && name === first) schemas.push(step.arguments?.[0]);
      step = resolveConstExpr(next?.object, context);
    }
    return schemas.length === 0 ? undefined : ofSent(schemas, rest);
  };

  /** `type({ sort: "'name' | 'age'" })`, which ArkType then calls with the input. */
  const isArkType = (target: AstNode | null | undefined): boolean => {
    const made = resolveConstExpr(target, context);
    return made?.type === "CallExpression" && getIdentifierName(unwrapExpression(made.callee)) === "type";
  };

  /** The schema and the input of a call that parses, or undefined for any other call. */
  const partsOfParse = (called: AstNode | undefined, args: readonly AstNode[]): readonly (AstNode | undefined)[] => {
    const callee = called?.type === "CallExpression" ? unwrapExpression(called.callee) : called;
    const object = unwrapExpression(callee?.object);
    const name = nameOf(callee) ?? "";
    if (isArkType(called)) return [called, args[0]];
    if (name === "assert" && isArkType(object)) return [object, args[0]];
    if (!PARSES.test(name)) return [];
    // `Schema.decodeUnknownSync(Query)(input)`.
    if (called?.type === "CallExpression") return [called.arguments?.[0], args[0]];
    // `Query.parse(input)`, and `v.parse(Query, input)`. A plain `parse(text)` may be anyone's.
    if (object !== undefined && !isNamespace(object, context)) return [object, args[0]];
    return object !== undefined || isLibraryName(callee, context) ? args : [];
  };

  /** What a schema that is given its input here lets through. */
  const ofParse = (call: AstNode, path: Path): Origin | undefined => {
    // `const parse = Query.parse`.
    const callee = resolveConstExpr(call.callee, context);
    const [schema, input] = partsOfParse(callee, call.arguments ?? []);
    if (schema === undefined || input === undefined) return undefined;
    const [part, ...rest] = path;
    const isSafe = /safe/i.test(nameOf(callee) ?? "") && part !== undefined;
    if (isSafe && !PARSED.has(part)) return "unknown";
    const at = isSafe ? rest : path;
    return letsText([argumentOf(unwrapExpression(schema))], at) ? of(input, at) : "fixed";
  };

  /** `list.map(escape)`, `text.replace(…)`: what goes in, unless the method makes it harmless. */
  const ofDerived = (call: AstNode, callee: AstNode, path: Path): Origin => {
    const method = getMemberPropertyName(callee) ?? "";
    const parts = valuesIn(call);
    const [first, second] = (call.arguments ?? []).map((argument) => unwrapExpression(argument));
    if (method === "reduce") return worst([ofResult(first, path), ofEach(parts, path)]);
    if (MAPS.has(method)) {
      const name = first?.type === "Identifier" ? getIdentifierName(first) : undefined;
      if (name === "String") return of(callee.object, path);
      return DECODERS.has(name ?? "") ? changed(() => of(callee.object, path)) : ofResult(first, path.slice(1));
    }
    if (trust === "option" && CUTS.has(method) && !isChanged && !keepsStart(call, method, path))
      return changed(() => ofDerived(call, callee, path));
    if (REPLACES.has(method)) {
      const isEscaping = !isWritten && !isChanged && isEscapingReplace(call, trust);
      return isEscaping ? "fixed" : worst([of(callee.object), of(second)]);
    }
    // `fields.filter((field) => COLUMNS.has(field))`.
    if (!isWritten && PICKING_METHODS.has(method) && first !== undefined && allowsItem(first, [], context, trust))
      return "fixed";
    const inValue = method === "get" ? ["", "1", ...path] : ITEM_METHODS.has(method) ? ["", ...path] : [];
    const at = LIST_METHODS.has(method) ? [...withoutPositions(path.slice(0, 1)), ...path.slice(1)] : inValue;
    // What `clients.find({ id })` finds is not what it got.
    const isLookup = !PASSING_METHODS.has(method) || (OWN_METHODS.has(method) && parts.length > 0);
    return worst([of(callee.object, at), isLookup ? "unknown" : ofEach(parts)]);
  };

  /** `JSON.parse(text)`, `Object.values(row)`, `Query.parse(input)`, and every other method. */
  const ofMethodCall = (call: AstNode, callee: AstNode, path: Path): Origin => {
    const method = getMemberPropertyName(callee) ?? "";
    const object = unwrapExpression(callee.object);
    if (isRequested(object, method)) return "request";
    const [first, second] = call.arguments ?? [];
    const owner = getIdentifierName(object) ?? "";
    if (method === "valid") return ofSent([validatorSchema(call)], path);
    if (owner === "HttpServerRequest" && method.startsWith("schema")) return ofSent([first], path);
    if (PLAIN_METHODS.has(method) || PLAIN_OBJECTS.has(owner)) return "fixed";
    // `new TextEncoder().encode(html)` makes bytes of it.
    const isToBytes =
      method === "encode" && /encoder/i.test(context.sourceCode.getText(resolveConstExpr(object, context)));
    if (isEscape(method) && !isToBytes && !(trust === "sql" && owner === "CSS")) return "fixed";
    if (owner === "Object" && OBJECT_LISTS.has(method)) return ofEach(valuesIn(call));
    if (PASSING_OBJECTS.has(owner) || (owner === "Object" && OBJECT_COPIES.has(method))) {
      return ofEach(valuesIn(call), path);
    }
    if (BYTES.has(owner) && method === "from") return of(first);
    if (owner === "Array" && method === "from") {
      return second === undefined ? of(first, path) : ofResult(unwrapExpression(second), path.slice(1));
    }
    // A validator answers with `c.text("Invalid", 400)`, which is no value.
    return isGivenContext(object) ? "fixed" : (ofParse(call, path) ?? ofDerived(call, callee, path));
  };

  /** `c` in a validator, `(value, c) => …`. */
  const isGivenContext = (target: AstNode | undefined): boolean => {
    const { node: fn, name } = (target === undefined ? undefined : findVariable(target, context)?.defs?.[0]) ?? {};
    return name !== undefined && readingsOf(fn)[0]?.isGiven === true && !isInside(name, fn?.params?.[0]);
  };

  const ofCall = (call: AstNode, path: Path): Origin => {
    const callee = unwrapExpression(call.callee);
    if (callee?.type === "MemberExpression") return ofMethodCall(call, callee, path);
    const parsed = ofParse(call, path);
    const name = getIdentifierName(callee);
    if (parsed !== undefined || name === undefined) return parsed ?? "unknown";
    if (REQUEST_READS.has(name) || COOKIE_READ.test(name)) return "request";
    const known = nuxtName(callee, context) ?? "";
    if (H3_READS.has(known)) return "request";
    const isRouteAddress = known === "useRoute" && ROUTE_ADDRESS.has(path[0] ?? "");
    if (ADDRESS_READS.has(name) || isRouteAddress) return trust === "caller" ? "unknown" : "request";
    if (name === "structuredClone") return ofEach(call.arguments, path);
    if (name === "String") return of(call.arguments?.[0]);
    return DECODERS.has(name) ? changed(() => of(call.arguments?.[0])) : ofResult(callee, path, call);
  };

  /** The declared type decides what the code leaves open. */
  const typed = (target: AstNode, trace: () => Origin): Origin => {
    const type = declaredType(target, context);
    const origin = trace();
    // `const { limit }: { limit: number } = await req.json()`: nothing checked that type.
    if (isPlainType(type, context)) return origin === "request" ? origin : "fixed";
    return origin === "unknown" && isTextType(type) ? "text" : origin;
  };

  /** The name of what a part is read from, but for `const req = await fetch(url)`, which is an answer. */
  const ownerName = (target: AstNode | undefined): string | undefined => {
    const name = nameOf(target);
    if (target?.type !== "Identifier" || !REQUEST_NAMES.has(name ?? "")) return name;
    const defined = findVariable(target, context)?.defs?.[0]?.node;
    return defined?.type === "VariableDeclarator" && unwrapExpression(defined.init)?.type === "AwaitExpression"
      ? undefined
      : name;
  };

  const isRequested = (target: AstNode | undefined, part: string): boolean =>
    isRequestPart(ownerName(target), part) && !(trust === "caller" && isPagesOwn(target, context));

  const ofEach = (parts: readonly (AstNode | null)[] | null | undefined, path: Path = []): Origin =>
    worst((parts ?? []).map((part) => of(part, path)));

  const ofIdentifier = (target: AstNode, path: Path): Origin => {
    const name = getIdentifierName(target) ?? "";
    if (name === "undefined") return "fixed";
    if (!isWritten && [[], path].some((at) => isChecked(target, context, at, trust))) return "fixed";
    const variable = findVariable(target, context);
    // `const DIR = process.env.DIR` shows that nobody wrote it down.
    const isConstant = CONSTANT.test(name) && !(isWritten && variable?.defs?.[0]?.node?.type === "VariableDeclarator");
    // Nothing in the file declares it. That's `process`, or a snippet whose name nothing narrows.
    if (variable === undefined) return isConstant ? "fixed" : name in globalThis ? "unknown" : "text";
    const isParameter = FUNCTION_TYPES.has(variable.defs?.[0]?.node?.type ?? "");
    const origin = ofUses(variable, path, (at) => {
      const declared = (): Origin => ofVariable(variable, at);
      return isParameter ? declared() : typed(target, declared);
    });
    return origin === "unknown" && !isParameter && isConstant ? "fixed" : origin;
  };

  /** What `declared` says about a variable, and what the code puts into it later. */
  const ofUses = (variable: ScopeVariable, path: Path, declared: (at: Path) => Origin): Origin => {
    const { known, open } = frame;
    const isOpen = open.has(variable);
    // `cache.set(key, cache.get(key))` leads back to the value of an entry, and never to its key.
    const entry = path[0] === "" && /^[01]$/.test(path[1] ?? "") ? path.slice(0, 2) : [];
    const at = isOpen ? entry : hasMoved(variable) ? withoutPositions(path) : path;
    const key = keyOf(at);
    const answers = known.get(variable) ?? new Map<string, Origin>();
    const found = answers.get(key);
    if (found !== undefined) return found;
    // `text += part` leads back here, and adds nothing to what the rest says.
    known.set(variable, answers.set(key, "fixed"));
    open.add(variable);
    const origin = worst([declared(at), ...usesOfVariable(variable).map((use) => ofChange(use, at))]);
    if (!isOpen) open.delete(variable);
    answers.set(key, origin);
    return origin;
  };

  /** `c.req.url`. */
  const isRequestUrl = (address: AstNode | null | undefined): boolean => {
    const whole = unwrapExpression(address);
    return (
      whole?.type === "MemberExpression" &&
      getMemberPropertyName(whole) === "url" &&
      REQUEST_NAMES.has(nameOf(whole.object) ?? "")
    );
  };

  /** `new URL(c.req.url)`: the browser fills in the site, and the caller only what follows. */
  const isOwnAddress = (url: AstNode | null | undefined): boolean => {
    const made = resolveConstExpr(url, context);
    return made?.type === "NewExpression" && made.arguments?.length === 1 && isRequestUrl(made.arguments[0]);
  };

  /** A URL whose path holds `%3C`, and not `<`. In `a:<img src=x>`, which someone else can pick whole, nothing does that. */
  const escapesPath = (target: AstNode): boolean => {
    const made = resolveConstExpr(target, context);
    const name = nameOf(made?.type === "NewExpression" ? made.callee : target) ?? "";
    if (!/url$|^location$/i.test(name)) return false;
    const [address] = made?.type === "NewExpression" ? (made.arguments ?? []) : [];
    if (address === undefined || isRequestUrl(address)) return true;
    if (addresses.has(address)) return false;
    addresses.add(address);
    const isUrl = resolveConstExpr(address, context)?.type === "NewExpression";
    const isEscaped = isUrl ? escapesPath(address) : of(address) !== "request";
    addresses.delete(address);
    return isEscaped;
  };

  const ofMember = (target: AstNode, path: Path): Origin => {
    if (!isWritten && isChecked(target, context, [], trust)) return "fixed";
    const name = getMemberPropertyName(target) ?? "";
    // The `size` of a set, and not the one in `?size=20`.
    const isCount = name === "size" && resolveConstExpr(target.object, context)?.type === "NewExpression";
    if (PLAIN_MEMBERS.has(name) || isCount || (name === "origin" && isOwnAddress(target.object))) return "fixed";
    if (name === "pid" && isProgram(target.object, context)) return "fixed";
    // `location.origin`: no link changes the site that a page is on.
    const isPage = /^(?:(?:document|globalThis|self|window)\.)?location$/.test(textOf(target.object, context));
    if (isPage && OWN_SITE.has(name) && rootVariable(target, context) === undefined) return "fixed";
    return typed(target, () => of(target.object, [name, ...path]));
  };

  /** `{ sort, ...rest }`, where a later part replaces an earlier one. */
  const ofObject = ({ properties }: AstNode, path: Path): Origin => {
    const [key = "", ...rest] = path;
    const found: Origin[] = [];
    for (const property of (properties ?? []).toReversed()) {
      if (property.type === "SpreadElement") {
        found.push(of(property.argument, path));
        continue;
      }
      const name = getPropertyName(property.key, property.computed);
      if (key !== "" && name !== undefined && name !== key) continue;
      found.push(isAstNode(property.value) ? of(property.value, rest) : "unknown");
      if (name === key) break;
    }
    return worst(found);
  };

  const ofArray = ({ elements = [] }: AstNode, path: Path): Origin => {
    const [position = "", ...rest] = path;
    const hasSpread = elements.slice(0, Number(position) + 1).some((part) => part?.type === "SpreadElement");
    if (INDEX.test(position) && !hasSpread) return of(elements[Number(position)], rest);
    return worst(
      elements.map((part) => (part?.type === "SpreadElement" ? of(part.argument, ["", ...rest]) : of(part, rest))),
    );
  };

  /** ``String.raw`…` `` keeps the text as it is. Another tag makes what it likes of it. */
  const ofTagged = ({ tag, quasi }: AstNode): Origin => {
    const callee = unwrapExpression(tag);
    const isRaw = callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "raw";
    return isRaw && getIdentifierName(callee.object) === "String" ? of(quasi) : "unknown";
  };

  const ofNew = ({ callee, arguments: parts }: AstNode): Origin =>
    worst([COLLECTIONS.has(getIdentifierName(callee) ?? "") ? "fixed" : "unknown", ofEach(parts)]);

  const ofNode: Readonly<Record<string, (node: AstNode, path: Path) => Origin>> = {
    ArrayExpression: ofArray,
    AwaitExpression: ({ argument }, path) => of(argument, path),
    BinaryExpression: ({ operator, left, right }) =>
      operator === "+" ? ofEach([left ?? null, right ?? null]) : "fixed",
    CallExpression: ofCall,
    ConditionalExpression: ({ consequent, alternate }, path) =>
      worst([isAstNode(consequent) ? of(consequent, path) : "unknown", of(alternate, path)]),
    Identifier: ofIdentifier,
    Literal: () => "fixed",
    LogicalExpression: ({ left, right }, path) => worst([of(left, path), of(right, path)]),
    MemberExpression: ofMember,
    NewExpression: ofNew,
    ObjectExpression: ofObject,
    SpreadElement: ({ argument }, path) => of(argument, ["", ...path]),
    TaggedTemplateExpression: ofTagged,
    TemplateLiteral: ({ expressions }) => ofEach(expressions),
    UnaryExpression: () => "fixed",
    UpdateExpression: () => "fixed",
    YieldExpression: ({ argument }, path) => of(argument, path),
  };

  const of = (part: AstNode | null | undefined, path: Path = []): Origin => {
    const target = unwrapExpression(part);
    if (target === undefined) return "fixed";
    if (trust === "html" && !isChanged && path[0] === "pathname" && escapesPath(target)) return "fixed";
    return path[0] !== undefined && isRequested(target, path[0])
      ? "request"
      : (ofNode[target.type]?.(target, path) ?? "unknown");
  };

  return of(node);
}
