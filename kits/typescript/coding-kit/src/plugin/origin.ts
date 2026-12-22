import {
  enclosingFunction,
  FUNCTION_TYPES,
  asNodeList,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type ScopeVariable,
} from "./ast.ts";

/**
 * Where a value comes from, as far as its own file shows:
 * - `fixed`: the code decides it, or it can't carry any syntax (a number, an escaped text);
 * - `unknown`: another file decides it;
 * - `text`: another file decides it, and the declared type lets any text in (`sort: string`);
 * - `request`: it came with a request, unchecked, as a query, a body, a header or a cookie, or in the page's address.
 */
export type Origin = "fixed" | "unknown" | "text" | "request";

const RANK: Readonly<Record<Origin, number>> = { fixed: 0, unknown: 1, text: 2, request: 3 };

const REQUEST_NAMES = new Set(["req", "request"]);
const REQUEST_PARTS = new Set([
  "body",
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
const FORMS = new Set(["formData", "searchParams"]);
const FORM_READS = new Set(["get", "getAll", "entries", "values"]);
/** What whoever wrote the link decides about a page's address. The path is one that the app has. */
const ADDRESS_PARTS = new Set(["hash", "search"]);
/** React Router's and TanStack Router's read of that address, then Next.js's and Hono's of a request. */
const REQUEST_READS = new Set(["useLocation", "useSearchParams", "cookies", "headers"]);
/** `getCookie(c, "sort")`, or a helper around it: `getCsrfCookie(c)`. A `getUserFromCookie` returns a user. */
const COOKIE_READ = /^(?:get|read)(?!\w*From)\w*Cookies?$/;
/** Callbacks that get what a request sent: Hono's `bearerAuth` and `basicAuth`, and its WebSocket messages. */
const REQUEST_CALLBACKS = new Set(["onMessage", "verifyToken", "verifyUser"]);
/** A schema that lists the texts it takes, which is the fix the rules ask for. */
const LISTS_TEXTS = /enum|literal|picklist/i;

/** They return the text that goes in, in another form. */
const DECODERS = new Set(["String", "atob", "decodeURI", "decodeURIComponent"]);

/** What they return can't carry syntax: a number, a yes or no, a date, a random ID. */
const PLAIN_FUNCTIONS = new Set(["BigInt", "Boolean", "Number", "parseFloat", "parseInt"]);
const PLAIN_OBJECTS = new Set(["Math", "Number", "crypto"]);
const PLAIN_MEMBERS = new Set(["byteLength", "length", "size"]);
const PLAIN_METHODS = new Set([
  "charCodeAt",
  "codePointAt",
  "getTime",
  "indexOf",
  "toExponential",
  "toFixed",
  "toISOString",
  "valueOf",
]);
/** Text or a list that is made of what goes in. */
const PASSING_METHODS = new Set([
  "at",
  "concat",
  "decode",
  "encode",
  "entries",
  "filter",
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
  "values",
]);
const MAPS = new Set(["flatMap", "map"]);
const REPLACES = new Set(["replace", "replaceAll"]);
/** What goes in comes out, parsed, written as text or awaited. */
const PASSING_OBJECTS = new Set(["JSON", "Promise"]);
/** Their callback gets an item first, and its index second. */
const ITEM_CALLBACKS = new Set([...MAPS, "every", "filter", "find", "findLast", "forEach", "some"]);
const OBJECT_LISTS = new Set(["entries", "freeze", "fromEntries", "keys", "values"]);
/** Not `escapeHtml` or `sanitizeInput`: what one syntax calls safe, another still reads. */
const ESCAPES = /(?:escape|quote)(?!_?(?:html|url))/i;
/** `COLUMNS.includes(sort)` and `ALLOWED.has(next)`, or a function that says so by its name: `isSafePath(next)`. */
const ALLOWING_METHODS = new Set(["has", "includes"]);
const ALLOWS = /^(?:is|assert|ensure)_?(?:allowed|known|local|relative|safe|same_?(?:origin|site)|trusted)/i;
/** `PAGE_SIZE`: by convention, a value that someone wrote down in the code. */
const CONSTANT = /^[A-Z][A-Z\d]*(?:_[A-Z\d]+)*$/;

/** They change what a list, a set or a map holds. */
const ADDING_METHODS = new Set(["add", "push", "set", "splice", "unshift"]);
const COLLECTIONS = new Set(["Array", "Map", "Set"]);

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
function resolveType(type: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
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
function declaredType(node: AstNode, context: RuleContext): AstNode | undefined {
  if (node.type === "MemberExpression") {
    const object = unwrapExpression(node.object);
    const owner = object === undefined ? undefined : declaredType(object, context);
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
    pattern.typeAnnotation?.typeAnnotation ?? (init === undefined ? undefined : declaredType(init, context));
  return typeOfMember(owner, getPropertyName(property?.key, property?.computed), context);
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

/** `c.req.query`, `request.headers`, `formData.get`, `props.searchParams` and `location.hash`. */
function isRequestPart(member: AstNode): boolean {
  const object = unwrapExpression(member.object);
  const owner = object?.type === "MemberExpression" ? getMemberPropertyName(object) : getIdentifierName(object);
  const part = getMemberPropertyName(member);
  if (owner === undefined || part === undefined) return false;
  if (part === "searchParams" || (owner === "location" && ADDRESS_PARTS.has(part))) return true;
  return (REQUEST_NAMES.has(owner) && REQUEST_PARTS.has(part)) || (FORMS.has(owner) && FORM_READS.has(part));
}

/** `[^\w-]`, which leaves no quote and no space. */
const KEEPS_WORDS = /^\[\^(?:\\[wd]|[\w-])+\]\+?$/;

/** `.replace(/[^\w]/g, "")`, `.replace(/[.*+?^${}()|[\]\\]/g, …)` and `.replaceAll("'", "''")`. */
function isEscapingReplace(call: AstNode): boolean {
  const [pattern, replacement] = (call.arguments ?? []).map((argument) => unwrapExpression(argument)?.value);
  if (replacement === "''" || replacement === '""') return true;
  if (!(pattern instanceof RegExp) || !pattern.global) return false;
  const { source } = pattern;
  return replacement === "" ? KEEPS_WORDS.test(source) : /^\(?\[(?!\^)[^(]*\(/.test(source) && /\]\)?$/.test(source);
}

/** Whether `test` says that the code allows the value written as `text`, or, with `negated`, that it doesn't. */
function allows(test: AstNode | null | undefined, text: string, context: RuleContext, negated = false): boolean {
  const node = unwrapExpression(test);
  if (node?.type === "UnaryExpression" && node.operator === "!") return allows(node.argument, text, context, !negated);
  if (node?.type === "LogicalExpression") {
    const isEnough = node.operator === (negated ? "||" : "&&");
    return isEnough && [node.left, node.right].some((side) => allows(side, text, context, negated));
  }
  if (node?.type !== "CallExpression" || negated) return false;
  const callee = unwrapExpression(node.callee);
  const method = getMemberPropertyName(callee);
  const says =
    (method !== undefined && ALLOWING_METHODS.has(method)) || ALLOWS.test(method ?? getIdentifierName(callee) ?? "");
  return says && (node.arguments ?? []).some((argument) => context.sourceCode.getText(argument) === text);
}

/** Whether a statement leaves the function or the loop: `return`, or a block that ends in one. */
function leaves(statement: AstNode | null | undefined): boolean {
  const last = statement?.type === "BlockStatement" ? asNodeList(statement.body).at(-1) : statement;
  return ["ReturnStatement", "ThrowStatement", "ContinueStatement"].includes(last?.type ?? "");
}

/** `if (!COLUMNS.includes(sort)) return;` before the use, or `COLUMNS.includes(sort) ? sort : "name"` around it. */
export function isChecked(use: AstNode, context: RuleContext): boolean {
  const text = context.sourceCode.getText(use);
  for (
    let child = use, parent = use.parent;
    parent !== null && parent !== undefined && !FUNCTION_TYPES.has(parent.type);
    child = parent, parent = parent.parent
  ) {
    const isBranch = parent.type === "ConditionalExpression" || parent.type === "IfStatement";
    if (isBranch && parent.consequent === child && allows(parent.test, text, context)) return true;
    if (parent.type !== "BlockStatement" && parent.type !== "Program") continue;
    const statements = asNodeList(parent.body);
    const isGuarded = statements.slice(0, statements.indexOf(child)).some(
      (statement) =>
        statement.type === "IfStatement" &&
        isAstNode(statement.consequent) &&
        leaves(statement.consequent) &&
        // Past `if (!ok) return`, the value is one that the code allows.
        isRefused(statement.test, text, context),
    );
    if (isGuarded) return true;
  }
  return false;
}

/** Whether a value that the code doesn't allow makes `test` true: `!sort || !COLUMNS.has(sort)`. */
function isRefused(test: AstNode | null | undefined, text: string, context: RuleContext): boolean {
  const node = unwrapExpression(test);
  if (node?.type === "LogicalExpression" && node.operator === "||") {
    return isRefused(node.left, text, context) || isRefused(node.right, text, context);
  }
  return node?.type === "UnaryExpression" && node.operator === "!" && allows(node.argument, text, context);
}

/** True when the file shows that any text can get in: it came with a request, or its type allows it. */
export function letsAnyTextIn(node: AstNode | null | undefined, context: RuleContext): boolean {
  return RANK[originOf(node, context)] >= RANK.text;
}

/** Says where a value comes from. A value made of several parts is as bad as its worst one. */
export function originOf(node: AstNode | null | undefined, context: RuleContext): Origin {
  const known = new Map<ScopeVariable, Origin>();
  /** The functions looked into, each with the property of its result that was read. */
  const entered = new Map<ScopeVariable, Set<string | undefined>>();
  /** The call whose result is being read: `wrap("a")` returns what it makes of "a", whoever else calls `wrap`. */
  const calls = new Map<AstNode, AstNode>();

  // `key` is the one property that is read: `clauses` in `const { clauses } = build(input)`.
  const ofReturns = (fn: AstNode, key?: string): Origin => {
    if (!isAstNode(fn.body)) return "unknown";
    if (fn.body.type !== "BlockStatement") return of(fn.body, key);
    const returned: Origin[] = [];
    walkAst(fn.body, (inner) => {
      if (FUNCTION_TYPES.has(inner.type)) return false;
      if (inner.type === "ReturnStatement") returned.push(of(inner.argument, key));
      return undefined;
    });
    return worst(returned);
  };

  /** What a function gets as its parameter `index` where it is called, `escape(value)`, or passed on, `list.map(escape)`. */
  const ofPassed = (fn: AstNode, index: number): Origin => {
    const call = fn.parent;
    if (call?.type !== "CallExpression") return "unknown";
    if (call.callee === fn) return of(call.arguments?.[index]);
    const callee = unwrapExpression(call.callee);
    if (callee?.type !== "MemberExpression" || call.arguments?.includes(fn) !== true) return "unknown";
    const method = getMemberPropertyName(callee) ?? "";
    if (method === "on" && getStringValue(call.arguments[0]) === "message") return "request";
    if (method === "from" && call.arguments[1] === fn) return index === 0 ? of(call.arguments[0]) : "fixed";
    if (method === "reduce") return index === 0 ? of(call.arguments[1]) : index === 1 ? of(callee.object) : "fixed";
    if (!ITEM_CALLBACKS.has(method)) return "unknown";
    return index === 0 ? of(callee.object) : "fixed";
  };

  /** What a function returns, for a function written in place or named here. */
  const ofResult = (fn: AstNode | undefined, call?: AstNode, key?: string): Origin => {
    if (fn === undefined) return "unknown";
    if (FUNCTION_TYPES.has(fn.type)) return ofReturns(fn, key);
    const name = getIdentifierName(fn);
    if (name === undefined) return "unknown";
    if (PLAIN_FUNCTIONS.has(name) || ESCAPES.test(name)) return "fixed";
    const variable = findVariable(fn, context);
    if (variable === undefined) return "unknown";
    // Looked at already, so only what goes in this time is new.
    const keys = entered.get(variable) ?? new Set();
    if (keys.has(key)) return ofEach(call?.arguments);
    entered.set(variable, keys.add(key));
    const defined = variable.defs?.[0]?.node;
    const body = defined?.type === "VariableDeclarator" ? unwrapExpression(defined.init) : defined;
    if (body === undefined || !FUNCTION_TYPES.has(body.type)) return "unknown";
    if (call !== undefined) calls.set(body, call);
    return ofReturns(body, key);
  };

  /** A parameter: what its type allows, what the list holds that calls back, or what the callers in this file pass. */
  const ofParameter = (fn: AstNode, name: AstNode): Origin => {
    const index = (fn.params ?? []).findIndex(
      (param) => param.range[0] <= name.range[0] && name.range[1] <= param.range[1],
    );
    const param = fn.params?.[index];
    const property = fn.parent?.type === "Property" ? getPropertyName(fn.parent.key, fn.parent.computed) : undefined;
    if (REQUEST_CALLBACKS.has(property ?? "") || getIdentifierName(name) === "searchParams") return "request";
    const byDefault = param?.type === "AssignmentPattern" ? of(param.right) : "fixed";
    const call = calls.get(fn);
    if (call !== undefined) return worst([byDefault, of(call.arguments?.[index])]);
    if (fn.parent?.type === "CallExpression" && fn.parent.callee !== fn) {
      return worst([byDefault, typed(name, () => ofPassed(fn, index))]);
    }

    const declared =
      fn.type === "FunctionDeclaration" ? fn.id : fn.parent?.type === "VariableDeclarator" ? fn.parent.id : undefined;
    const declaration = fn.type === "FunctionDeclaration" ? fn : fn.parent?.parent;
    const isExported = declaration?.parent?.type.startsWith("Export") === true;
    const variable = declared?.type === "Identifier" && !isExported ? findVariable(declared, context) : undefined;
    const uses = (variable?.references ?? []).filter(({ init }) => init !== true);
    if (uses.length === 0) return typed(name, () => "unknown");
    return worst([byDefault, ...uses.map(({ identifier }) => ofPassed(identifier, index))]);
  };

  const ofVariable = (variable: ScopeVariable): Origin => {
    const definition = variable.defs?.[0];
    const defined = definition?.node;
    if (defined === undefined || definition?.name === undefined) return "unknown";
    if (defined.type === "TSEnumDeclaration") return "fixed";
    if (FUNCTION_TYPES.has(defined.type)) {
      return definition.name === defined.id ? "unknown" : ofParameter(defined, definition.name);
    }
    if (defined.type !== "VariableDeclarator") return "unknown";
    // `const { body } = req`.
    const property = definition.name.parent;
    const isPart =
      property?.type === "Property" && REQUEST_PARTS.has(getPropertyName(property.key, property.computed) ?? "");
    if (isPart && REQUEST_NAMES.has(getIdentifierName(unwrapExpression(defined.init)) ?? "")) return "request";
    const loop = defined.parent?.parent;
    const isRow = (loop?.type === "ForOfStatement" || loop?.type === "ForInStatement") && loop.left === defined.parent;
    const isPicked = property?.type === "Property" && property.parent === defined.id;
    return worst([
      isRow
        ? of(loop.right)
        : of(defined.init, isPicked ? getPropertyName(property.key, property.computed) : undefined),
      ...variable.references.filter(({ init }) => init !== true).map(({ identifier }) => ofChange(identifier)),
    ]);
  };

  /** What a use of a variable puts into it: `text += part`, `list.push(part)`, `table[key] = part`. */
  const ofChange = (use: AstNode): Origin => {
    let changed = use;
    while (changed.parent?.type === "MemberExpression" && changed.parent.object === changed) changed = changed.parent;
    const parent = changed.parent;
    if (parent?.type === "AssignmentExpression" && parent.left === changed) return of(parent.right);
    const isAdded = parent?.type === "CallExpression" && parent.callee === changed && changed !== use;
    return isAdded && ADDING_METHODS.has(getMemberPropertyName(changed) ?? "") ? ofEach(parent.arguments) : "fixed";
  };

  /** What a schema lets through: whatever the request holds, unless it lists texts or another file holds it. */
  const ofSchema = (schema: AstNode | undefined): Origin => {
    const found = resolveConstExpr(schema, context);
    if (found === undefined || found.type === "Identifier") return "unknown";
    return LISTS_TEXTS.test(context.sourceCode.getText(found)) ? "unknown" : "request";
  };

  /** `Query` in `app.get("/", zValidator("query", Query), (c) => c.req.valid("query"))`. */
  const validatorSchema = (valid: AstNode): AstNode | undefined => {
    const target = getStringValue(valid.arguments?.[0]);
    const validator = enclosingFunction(valid)?.parent?.arguments?.find(
      (argument) => argument.type === "CallExpression" && getStringValue(argument.arguments?.[0]) === target,
    );
    return validator?.arguments?.[1];
  };

  /** `list.map(escape)`, `text.replace(…)`, `JSON.parse(text)`: what goes in, unless the method makes it harmless. */
  const ofMethodCall = (call: AstNode, callee: AstNode): Origin => {
    if (isRequestPart(callee)) return "request";
    const parts = (call.arguments ?? []).filter(({ type }) => !FUNCTION_TYPES.has(type));
    const [first, second] = (call.arguments ?? []).map((argument) => unwrapExpression(argument));
    const method = getMemberPropertyName(callee) ?? "";
    const owner = getIdentifierName(unwrapExpression(callee.object)) ?? "";
    if (method === "valid") return ofSchema(validatorSchema(call));
    if (owner === "HttpServerRequest" && method.startsWith("schema")) return ofSchema(first);
    if (PLAIN_METHODS.has(method) || PLAIN_OBJECTS.has(owner) || ESCAPES.test(method)) return "fixed";
    if (PASSING_OBJECTS.has(owner) || (owner === "Object" && OBJECT_LISTS.has(method))) return ofEach(parts);
    if (BYTES.has(owner) && method === "from") return of(first);
    if (owner === "Array" && method === "from") return second === undefined ? of(first) : ofResult(second);
    if (method === "reduce") return worst([ofResult(first), ofEach(parts)]);
    if (MAPS.has(method)) return getIdentifierName(first) === "String" ? of(callee.object) : ofResult(first);
    if (REPLACES.has(method)) return isEscapingReplace(call) ? "fixed" : worst([of(callee.object), of(second)]);
    return worst([of(callee.object), PASSING_METHODS.has(method) ? ofEach(parts) : "unknown"]);
  };

  const ofCall = (call: AstNode, key?: string): Origin => {
    const callee = unwrapExpression(call.callee);
    if (callee?.type === "MemberExpression") return ofMethodCall(call, callee);
    const name = getIdentifierName(callee);
    if (name === undefined) return "unknown";
    if (REQUEST_READS.has(name) || COOKIE_READ.test(name)) return "request";
    return DECODERS.has(name) ? ofEach(call.arguments) : ofResult(callee, call, key);
  };

  /** The declared type decides what the code leaves open. */
  const typed = (target: AstNode, trace: () => Origin): Origin => {
    const type = declaredType(target, context);
    const origin = trace();
    // `const { limit }: { limit: number } = await req.json()`: nothing checked that type.
    if (isPlainType(type, context)) return origin === "request" ? origin : "fixed";
    return origin === "unknown" && isTextType(type) ? "text" : origin;
  };

  const ofEach = (parts: readonly (AstNode | null)[] | null | undefined): Origin =>
    worst((parts ?? []).map((part) => of(part)));

  const ofIdentifier = (target: AstNode): Origin => {
    const name = getIdentifierName(target) ?? "";
    if (name === "undefined" || isChecked(target, context)) return "fixed";
    const variable = findVariable(target, context);
    if (variable === undefined && CONSTANT.test(name)) return "fixed";
    // Nothing in the file declares it. That's `process`, or a snippet whose name nothing narrows.
    if (variable === undefined) return name in globalThis ? "unknown" : "text";
    const found = known.get(variable);
    if (found !== undefined) return found;
    // `text += part` leads back here, and adds nothing to what the rest says.
    known.set(variable, "fixed");
    const isParameter = FUNCTION_TYPES.has(variable.defs?.[0]?.node?.type ?? "");
    const isPlain = isParameter && isPlainType(declaredType(target, context), context);
    const traced = isPlain ? "fixed" : isParameter ? ofVariable(variable) : typed(target, () => ofVariable(variable));
    const origin = traced === "unknown" && !isParameter && CONSTANT.test(name) ? "fixed" : traced;
    known.set(variable, origin);
    return origin;
  };

  const ofMember = (target: AstNode): Origin => {
    if (isChecked(target, context)) return "fixed";
    if (isRequestPart(target)) return "request";
    return PLAIN_MEMBERS.has(getMemberPropertyName(target) ?? "") ? "fixed" : typed(target, () => of(target.object));
  };

  const ofProperty = (property: AstNode, key?: string): Origin => {
    if (property.type === "SpreadElement") return of(property, key);
    const name = getPropertyName(property.key, property.computed);
    if (key !== undefined && name !== undefined && name !== key) return "fixed";
    return isAstNode(property.value) ? of(property.value) : "unknown";
  };

  /** ``String.raw`…` `` keeps the text as it is. Another tag makes what it likes of it. */
  const ofTagged = ({ tag, quasi }: AstNode): Origin => {
    const callee = unwrapExpression(tag);
    const isRaw = callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "raw";
    return isRaw && getIdentifierName(callee.object) === "String" ? of(quasi) : "unknown";
  };

  const ofNew = ({ callee, arguments: parts }: AstNode): Origin =>
    worst([COLLECTIONS.has(getIdentifierName(callee) ?? "") ? "fixed" : "unknown", ofEach(parts)]);

  const ofNode: Readonly<Record<string, (node: AstNode, key?: string) => Origin>> = {
    ArrayExpression: ({ elements }) => ofEach(elements),
    AwaitExpression: ({ argument }, key) => of(argument, key),
    BinaryExpression: ({ operator, left, right }) =>
      operator === "+" ? ofEach([left ?? null, right ?? null]) : "fixed",
    CallExpression: ofCall,
    ConditionalExpression: ({ consequent, alternate }, key) =>
      worst([isAstNode(consequent) ? of(consequent, key) : "unknown", of(alternate, key)]),
    Identifier: ofIdentifier,
    Literal: () => "fixed",
    LogicalExpression: ({ left, right }, key) => worst([of(left, key), of(right, key)]),
    MemberExpression: ofMember,
    NewExpression: ofNew,
    ObjectExpression: ({ properties }, key) => worst((properties ?? []).map((property) => ofProperty(property, key))),
    SpreadElement: ({ argument }, key) => of(argument, key),
    TaggedTemplateExpression: ofTagged,
    TemplateLiteral: ({ expressions }) => ofEach(expressions),
    UnaryExpression: () => "fixed",
    UpdateExpression: () => "fixed",
    YieldExpression: ({ argument }, key) => of(argument, key),
  };

  const of = (part: AstNode | null | undefined, key?: string): Origin => {
    const target = unwrapExpression(part);
    return target === undefined ? "fixed" : (ofNode[target.type]?.(target, key) ?? "unknown");
  };

  return of(node);
}
