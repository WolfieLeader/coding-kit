import {
  calledFunction,
  functionOf,
  claimsNothing,
  createModuleImportTracker,
  enclosingFunction,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  hasUseServerDirective,
  importedName,
  isAstNode,
  isTransparentWrapper,
  isUndefinedNode,
  nameOf,
  onlyReturnedValue,
  resolveConstExpr,
  resolveStaticString,
  someNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { CONNECT_SERVER_MODULES, resolveConnectServer } from "../connect.ts";
import { nuxtName } from "../nuxt.ts";
import { PARSES, REQUEST_NAMES } from "../origin.ts";

const ASTRO_ACTIONS = new Set(["astro:actions"]);
// `createValidateInterceptor` and per-handler `createValidator` come from these (@connectrpc/validate 0.2.0).
const PROTOVALIDATE_MODULES = new Set(["@connectrpc/validate", "@bufbuild/protovalidate"]);

/** h3's reads of a request, which give it the type that the code asks for, and the ones that take a schema. */
const H3_READS = new Map([
  ["getQuery", "getValidatedQuery"],
  ["getRouterParams", "getValidatedRouterParams"],
  ["readBody", "readValidatedBody"],
]);
/** SvelteKit's remote functions: each is an endpoint that any client can call. */
const REMOTE_FUNCTIONS = new Set(["command", "form", "prerender", "query", "query.batch", "query.live"]);

/** The type written on a parameter, through defaults and rest elements, or undefined when none is written. */
function getParamType(param: AstNode): AstNode | undefined {
  const target = param.type === "AssignmentPattern" ? param.left : param;
  const annotation =
    target?.typeAnnotation ?? (target?.type === "RestElement" ? target.argument?.typeAnnotation : undefined);
  return isAstNode(annotation?.typeAnnotation) ? annotation.typeAnnotation : undefined;
}

/** `unknown`, `FormData`, `{ id: unknown }`, or a union of those: the code has to look before it uses the value. */
function isUntrustedType(type: AstNode | null | undefined): boolean {
  if (type?.type === "TSUnionType") return (type.types ?? []).every((member) => isUntrustedType(member));
  return (
    (type?.type === "TSTypeReference" && getIdentifierName(type.typeName) === "FormData") || claimsNothing(type, true)
  );
}

/** Drizzle and Kysely write these to a row, whatever fields they hold. */
const WRITES = new Set(["set", "values"]);

/** The whole of `await c.req.json().catch(() => null)`, from the call of `json`. */
function awaited(call: AstNode): AstNode {
  let value = call;
  for (let parent = value.parent; parent != null; parent = value.parent) {
    const isCaught = getMemberPropertyName(parent) === "catch" && parent.object === value;
    if (isCaught && parent.parent?.type === "CallExpression") value = parent.parent;
    else if (parent.type === "AwaitExpression" || isTransparentWrapper(parent)) value = parent;
    else break;
  }
  return value;
}

/** Whether a row gets the whole value: `.values(body)`, `.values([body])` and `.set({ ...body, teamId })`. */
function goesToRow(value: AstNode): boolean {
  let whole = value;
  for (let { parent } = whole; parent != null; { parent } = parent) {
    const isAround =
      /^(?:ArrayExpression|ObjectExpression|SpreadElement)$/.test(parent.type) || isTransparentWrapper(parent);
    if (!isAround) break;
    whole = parent;
  }
  const { parent } = whole;
  const isOnly = parent?.type === "CallExpression" && parent.arguments?.length === 1 && parent.arguments[0] === whole;
  return isOnly && WRITES.has(getMemberPropertyName(unwrapExpression(parent.callee)) ?? "");
}

const LOOKS_AT = /^(?:assert|check|decode|ensure|is(?!Array)|parse|safeParse|validate|verify)/i;

/** `const body = await c.req.json(); db.insert(users).values(body)`, with nothing in between that looks at the body. */
function isWrittenUnseen(value: AstNode, context: RuleContext): boolean {
  if (goesToRow(value)) return true;
  const name = value.parent?.type === "VariableDeclarator" ? value.parent.id : undefined;
  const uses = name?.type === "Identifier" ? (findVariable(name, context)?.references ?? []) : [];
  const isSeen = uses.some(({ identifier }) => {
    const call = identifier.parent;
    return call?.type === "CallExpression" && call.callee !== identifier && LOOKS_AT.test(nameOf(call.callee) ?? "");
  });
  return !isSeen && uses.some(({ identifier }) => goesToRow(identifier));
}

/** `SignUp` in `(await c.req.json()) as SignUp`. */
function castType(call: AstNode, value: AstNode): AstNode | undefined {
  for (let node = call; node !== value && node.parent != null; node = node.parent) {
    const { type, typeAnnotation } = node.parent;
    if (/^TS(?:AsExpression|TypeAssertion)$/.test(type)) return typeAnnotation ?? undefined;
  }
  return undefined;
}

/** They read the text, and check nothing in it: `JSON.parse(raw)`, `new URL(raw)`, `qs.parse(raw)`. */
const READERS = new Set(["Date", "JSON", "TextDecoder", "URL", "cookie", "path", "qs", "querystring", "yaml", "YAML"]);
const READER_MODULES = /^(?:node:)?(?:cookie|devalue|json5|js-yaml|path|qs|querystring|smol-toml|superjson|url|yaml)$/;

/** Whether this is one of `READERS`: by its name, by the package it comes from, or made with `new TextDecoder()`. */
function isReader(node: AstNode | null | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(node, context);
  const name = getIdentifierName(made?.type === "NewExpression" ? unwrapExpression(made.callee) : made);
  return READERS.has(name ?? "") || READER_MODULES.test(importedName(made, context)?.from ?? "");
}

/** Whether a schema gets the value: `zReset.parse(body)`, `Schema.decodeUnknownSync(Reset)(body)`. */
function isParsed(value: AstNode, context: RuleContext): boolean {
  const call = value.parent;
  if (call?.type !== "CallExpression") return false;
  const callee = unwrapExpression(call.callee);
  const parser = callee?.type === "CallExpression" ? unwrapExpression(callee.callee) : callee;
  // `decode(token)` reads the text too.
  return PARSES.test(nameOf(parser) ?? "") && parser?.type !== "Identifier" && !isReader(parser?.object, context);
}

/** Whether the code uses the value, or the parameter, only to give it to a schema. */
function isOnlyParsed(value: AstNode, context: RuleContext): boolean {
  if (isParsed(value, context)) return true;
  const { parent } = value;
  const name = parent?.type === "VariableDeclarator" ? parent.id : value.type === "Identifier" ? value : undefined;
  const variable = name == null ? undefined : findVariable(name, context);
  if (variable === undefined) return false;
  const uses = variable.references.filter(({ init }) => init !== true);
  return uses.length > 0 && uses.every(({ identifier }) => isParsed(identifier, context));
}

/** The type that TypeScript takes for the body from the code around it: `const body: Reset = …`, `(): Promise<Reset> => …`. */
function expectedType(value: AstNode): AstNode | null | undefined {
  const { parent } = value;
  if (parent?.type === "VariableDeclarator") return parent.id?.typeAnnotation?.typeAnnotation;
  if (parent?.type !== "ReturnStatement" && parent?.type !== "ArrowFunctionExpression") return undefined;
  const type = enclosingFunction(value)?.returnType?.typeAnnotation;
  return getIdentifierName(type?.typeName) === "Promise" ? type?.typeArguments?.params?.[0] : type;
}

/** `c.req.json()`, and Hono's `c.req.parseBody()`, which reads a form. */
function isBodyRead(callee: AstNode): boolean {
  return BODY_READS.has(getMemberPropertyName(callee) ?? "") && REQUEST_NAMES.has(nameOf(callee.object) ?? "");
}

const BODY_READS = new Set(["json", "parseBody"]);

/** `c.req.json<Reset>()`: what a request sent gets a type, or goes into a row, and nothing checked it. */
function isTypedRead(call: AstNode, context: RuleContext): boolean {
  const value = awaited(call);
  if (isWrittenUnseen(value, context)) return true;
  const type = call.typeArguments?.params?.[0] ?? castType(call, value) ?? expectedType(value);
  return isAstNode(type) && !claimsNothing(type, true) && !isOnlyParsed(value, context);
}

/** True when an Astro Action handler reads its first parameter, the request input. */
function actionHandlerReadsInput(handler: AstNode | undefined, context: RuleContext): boolean {
  const fn = functionOf(handler, context);
  if (fn === undefined) return false;
  const param = fn.params?.[0];
  // `(input = {})` and `(...args)`.
  const input =
    param?.type === "AssignmentPattern" ? param.left : param?.type === "RestElement" ? param.argument : param;
  if (input?.type === "ObjectPattern" || input?.type === "ArrayPattern") return true;
  const name = getIdentifierName(input);
  if (name === undefined || name.startsWith("_")) return false;
  const variable = context.sourceCode.getDeclaredVariables(fn).find((v) => v.name === name);
  return variable === undefined || variable.references.length > 0;
}

/** `defineAction({ handler })` with no `input`: Astro passes the raw JSON or FormData to the handler. */
function isUnvalidatedAction(node: AstNode, context: RuleContext): boolean {
  const options = resolveConstExpr(node.arguments?.[0], context);
  if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return false;
  const input = getObjectProperty(options, "input")?.value;
  if (isAstNode(input) && !isUndefinedNode(input)) return false;
  const handler = getObjectProperty(options, "handler")?.value;
  return actionHandlerReadsInput(isAstNode(handler) ? handler : undefined, context);
}

/** True when `{ data }` or `{ ...rest }` takes the input out of a handler's context. */
function takesData(pattern: AstNode | null | undefined): boolean {
  return (
    pattern?.type === "ObjectPattern" &&
    (pattern.properties ?? []).some(
      (prop) => prop.type === "RestElement" || getPropertyName(prop.key, Boolean(prop.computed)) === "data",
    )
  );
}

/** Whether the code reads `data` out of this name or pattern: `{ data }`, `ctx.data`, `({ data } = ctx)`, `save(ctx)`. */
function readsData(target: AstNode | null | undefined, context: RuleContext, seen: Set<AstNode>): boolean {
  const holder = target?.type === "AssignmentPattern" ? target.left : target;
  if (takesData(holder)) return true;
  const variable = holder?.type === "Identifier" ? findVariable(holder, context) : undefined;
  return (variable?.references ?? []).some(({ identifier, init }) => {
    const read = identifier.parent;
    if (init === true || read == null) return false;
    if (read.type === "VariableDeclarator") return readsData(read.id, context, seen);
    if (read.type === "AssignmentExpression") return read.right === identifier && takesData(read.left);
    const index = read.type === "CallExpression" ? (read.arguments ?? []).indexOf(identifier) : -1;
    if (index === -1) return getMemberPropertyName(read) === "data" && read.object === identifier;
    // A function of this file gets all of it.
    const fn = calledFunction(read, context);
    if (fn === undefined || seen.has(fn)) return false;
    seen.add(fn);
    return readsData(fn.params?.[index], context, seen);
  });
}

/** True when the handler of a server function reads `data`, which its caller sends. */
function handlerReadsData(handler: AstNode | undefined, context: RuleContext): boolean {
  return readsData(functionOf(handler, context)?.params?.[0], context, new Set());
}

const START_MODULE = /^@tanstack\/[\w-]*start[\w-]*$/;

/** Whether this is TanStack Start's `createServerFn` or `createMiddleware`, also by another name or in a namespace. */
function isStartCall(callee: AstNode | undefined, name: string, context: RuleContext): boolean {
  const imported = importedName(callee, context);
  if (imported === undefined) return getIdentifierName(callee) === name;
  return imported.name === name && START_MODULE.test(imported.from);
}

/** The builder before a call in a chain. `makeFn()` of this file stands for the chain that it returns. */
function builderOf(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = resolveConstExpr(node, context);
  const made = target?.type === "CallExpression" ? calledFunction(target, context) : undefined;
  return made === undefined ? target : resolveConstExpr(onlyReturnedValue(made), context);
}

/** The call that validates, by the name of TanStack Start v1 and by the one before it. */
const VALIDATES = new Set(["inputValidator", "validator"]);

/** Whether a middleware validates the input: its chain has a `.validator(...)` that checks, or it is imported under a name that says so. */
function middlewareValidates(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target?.type === "ArrayExpression") {
    return (target.elements ?? []).some((element) => middlewareValidates(element, context));
  }
  const name = getIdentifierName(target);
  if (name !== undefined) return /valid|schema|parse/i.test(name);
  let cur = target;
  while (cur?.type === "CallExpression") {
    const callee = unwrapExpression(cur.callee);
    if (callee?.type !== "MemberExpression") return false;
    if (VALIDATES.has(getMemberPropertyName(callee) ?? "")) return !isEmptyValidator(cur.arguments?.[0], context);
    cur = builderOf(callee.object, context);
  }
  return false;
}

/** `(d: { id: string }) => d`, `(d) => d as T` or `(d: Save) => ({ ...d })`: it gives the input a type and checks nothing. */
function isEmptyValidator(node: AstNode | undefined, context: RuleContext): boolean {
  const fn = functionOf(node, context);
  const param = fn?.params?.[0];
  const body = isAstNode(fn?.body) ? fn.body : undefined;
  const statements = body?.type === "BlockStatement" ? getBlockStatements(body) : undefined;
  const returned = statements === undefined ? body : statements.length === 1 ? statements[0]?.argument : undefined;
  const name = getIdentifierName(param);
  const made = unwrapExpression(returned);
  const copied = made?.type === "ObjectExpression" && made.properties?.length === 1 ? made.properties[0] : undefined;
  const given = copied?.type === "SpreadElement" ? copied.argument : made;
  if (param === undefined || name === undefined || getIdentifierName(unwrapExpression(given)) !== name) return false;
  const type = getParamType(param);
  // Returned as `unknown`, it still has to be parsed in the handler.
  return returned?.type === "Identifier" ? type !== undefined && !isUntrustedType(type) : true;
}

/**
 * Walks a fluent chain back to `createServerFn`: whether the chain, or a middleware in it, validates the
 * input, or undefined when it does not start at `createServerFn`.
 */
function serverFnChainValidates(start: AstNode | null | undefined, context: RuleContext): boolean | undefined {
  let cur = builderOf(start, context);
  let hasValidator = false;
  for (let depth = 0; depth < 8 && cur?.type === "CallExpression"; depth += 1) {
    const innerCallee = unwrapExpression(cur.callee);
    if (isStartCall(innerCallee, "createServerFn", context)) return hasValidator;
    if (innerCallee?.type !== "MemberExpression") return undefined;
    const chainMethod = getMemberPropertyName(innerCallee);
    if (VALIDATES.has(chainMethod ?? "")) hasValidator = true;
    if (chainMethod === "middleware" && middlewareValidates(cur.arguments?.[0], context)) hasValidator = true;
    cur = builderOf(innerCallee.object, context);
  }
  return undefined;
}

/** Whether a chain of calls starts at TanStack Start's `createMiddleware`. */
function isMiddlewareChain(start: AstNode | null | undefined, context: RuleContext): boolean {
  let cur = builderOf(start, context);
  for (let depth = 0; depth < 8 && cur?.type === "CallExpression"; depth += 1) {
    const callee = unwrapExpression(cur.callee);
    if (isStartCall(callee, "createMiddleware", context)) return true;
    cur = builderOf(callee?.object, context);
  }
  return false;
}

const SCALARS = new Set([
  "TSBooleanKeyword",
  "TSLiteralType",
  "TSNumberKeyword",
  "TSStringKeyword",
  "TSUndefinedKeyword",
]);

/** `string`, `"new" | "old"`, `readonly number[]`: a key to look up, or a list of them. */
function isScalar(type: AstNode | null | undefined): boolean {
  if (type?.type === "TSArrayType") return isScalar(type.elementType);
  if (type?.type === "TSTypeOperator") return isScalar(type.typeAnnotation);
  if (type?.type === "TSUnionType") return (type.types ?? []).every((member) => isScalar(member));
  return SCALARS.has(type?.type ?? "");
}

const CHANGES = /^(?:add|create|delete|execute|insert|patch|put|remove|save|send|set|update|upsert|write)(?![a-z])/;

/**
 * SolidStart's `query(async (slug: string) => { "use server"; … }, "page")` reads what a page shows. A key of another
 * type finds nothing, as an unknown one does. Not when the function changes something.
 */
function isLookup(fn: AstNode, context: RuleContext): boolean {
  const { from, name } = fn.parent?.type === "CallExpression" ? (importedName(fn.parent.callee, context) ?? {}) : {};
  if (from !== "@solidjs/router" || (name !== "query" && name !== "cache") || !isAstNode(fn.body)) return false;
  const isChange = (node: AstNode): boolean =>
    node.type === "CallExpression" && CHANGES.test(nameOf(node.callee) ?? "");
  return !someNode([fn.body], isChange);
}

/** The function that a `"use server"` file exports: `save`, or the one in `withAuth(async (input: Save) => …)`. */
function serverFunctionOf(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const fn = functionOf(node, context);
  if (fn !== undefined) return fn;
  const call = resolveConstExpr(node, context);
  const name = call?.type === "CallExpression" ? getIdentifierName(unwrapExpression(call.callee)) : undefined;
  // `validated(zSave, async (input: Save) => …)` has a schema.
  if (name === undefined || /valid|schema|pars|input/i.test(name)) return undefined;
  const given = (call?.arguments ?? []).filter((part) => resolveStaticString(part, context) === undefined);
  return given.length === 1 ? functionOf(given[0], context) : undefined;
}

/** `command("unchecked", (item: Item) => …)`: the type says what nothing checks. */
function isUncheckedRemote(call: AstNode, context: RuleContext): boolean {
  if (resolveStaticString(call.arguments?.[0], context) !== "unchecked") return false;
  const callee = unwrapExpression(call.callee);
  // `server.query.batch` of `import * as server`.
  const owner = callee?.type === "MemberExpression" ? importedName(callee.object, context) : undefined;
  const isNested = owner !== undefined && owner.name !== "default";
  const { from, name } = isNested
    ? { from: owner.from, name: `${owner.name}.${getMemberPropertyName(callee) ?? ""}` }
    : (importedName(callee, context) ?? {});
  if (from !== "$app/server" || !REMOTE_FUNCTIONS.has(name ?? "")) return false;
  const input = functionOf(call.arguments?.[1], context)?.params?.[0];
  const type = input === undefined ? undefined : (getParamType(input) ?? call.typeArguments?.params?.[0]);
  return input !== undefined && type !== undefined && !isUntrustedType(type) && !isOnlyParsed(input, context);
}

export const requireServerInputValidation: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Require input validation on server functions that clients can call: `.validator(...)` on TanStack Start `createServerFn` handlers that read `data`, `input` on Astro Actions whose handler reads its input, `unknown` or `FormData` parameters on `"use server"` functions (Next.js Server Actions), a validation interceptor on Connect servers, a schema instead of `"unchecked"` on SvelteKit remote functions, and a schema on what a request sent before it gets a type (`c.req.json<T>()`, `(await c.req.json()) as T`, `readBody<T>(event)` in Nuxt) or goes into a row. Also flags the removed pre-1.0 `.inputValidator(...)`.',
    },
    messages: {
      missingValidator:
        "Server function `createServerFn().handler(...)` reads untrusted input without `.validator(...)`. Validate input with the package's schema before `.handler(...)`.",
      emptyValidator:
        "This `.validator(...)` returns its input unchecked, so any client can send any value whatever the type says. Pass the package's schema, or return `schema.parse(input)`.",
      missingActionInput:
        "Astro Action `defineAction(...)` reads its input without `input`. Actions are public endpoints, so Astro passes the raw request to the handler; declare `input` with a schema from `astro/zod` so Astro validates it first.",
      typedInput:
        'A `"use server"` function is a public POST endpoint: any client can send any value as this argument, whatever its type says. Type it `unknown` (or `FormData`) and parse it with the package\'s schema before use.',
      missingConnectValidation:
        "`{{method}}` hands request messages to the handlers unchecked: the `buf.validate` rules in your `.proto` files run only when protovalidate is called. Add `interceptors: [createValidateInterceptor()]` from `@connectrpc/validate`, so every request message, streams included, is checked before its handler.",
      typedBody:
        'Nothing checks this body, whatever its type says: a client can send `{"ne": ""}` where the type says text, leave a field out, or add `isAdmin`. Read the body as `unknown` and parse it with the package\'s schema, or validate it on the route (Hono: `zValidator("json", schema)`).',
      typedRead:
        'A type on `{{name}}()` checks nothing: a client can send `{"ne": ""}` where the type says text, leave a field out, or add `isAdmin`. Use `{{validated}}(event, (input) => schema.parse(input))`, or read it as `unknown` and parse it with the package\'s schema.',
      uncheckedInput:
        'With `"unchecked"`, SvelteKit hands over whatever a client sends, and any client can call this function, whatever the type says. Pass the package\'s schema in its place, or type the input `unknown` and parse it before use.',
      staleInputValidator:
        "TanStack Start v1 stabilized `.validator(...)` (replacing `.inputValidator(...)`). Rename `.inputValidator(...)` to `.validator(...)`.",
    },
    schema: [],
  },
  create(context) {
    const actions = createModuleImportTracker(ASTRO_ACTIONS);
    let fileIsServer = false;
    const checked = new Set<AstNode>();
    // A Connect server is reported only when the file sets no interceptors anywhere (a router, a
    // service, or a helper may add validation) and never imports protovalidate.
    const connect = createModuleImportTracker(CONNECT_SERVER_MODULES);
    const connectServers: { readonly node: AstNode; readonly name: string }[] = [];
    let validatesRpc = false;

    const checkConnectServer = (node: AstNode): boolean => {
      if (!connect.hasImport()) return false;
      const server = resolveConnectServer(node, connect, context);
      if (server === undefined) return false;
      const options = server.options === undefined ? undefined : resolveConstExpr(server.options, context);
      if (server.options === undefined || (options?.type === "ObjectExpression" && !hasSpreadElement(options))) {
        connectServers.push({ node, name: server.name });
      }
      return true;
    };

    // A `"use server"` function: every typed parameter must admit any value.
    const checkServerFunction = (fn: AstNode | null | undefined): void => {
      const target = serverFunctionOf(fn, context);
      if (target === undefined || checked.has(target)) return;
      checked.add(target);
      const isReadByKey = isLookup(target, context);
      for (const param of target.params ?? []) {
        const type = getParamType(param);
        if (isReadByKey && isScalar(type)) continue;
        if (type !== undefined && !isUntrustedType(type) && !isOnlyParsed(param, context)) {
          context.report({ node: param, messageId: "typedInput" });
        }
      }
    };

    const checkInline = (fn: AstNode): void => {
      if (
        isAstNode(fn.body) &&
        fn.body.type === "BlockStatement" &&
        hasUseServerDirective(getBlockStatements(fn.body))
      ) {
        checkServerFunction(fn);
      }
    };

    return {
      Program(node) {
        fileIsServer = hasUseServerDirective(getBlockStatements(node));
      },
      ExportNamedDeclaration(node) {
        if (!fileIsServer) return;
        if (node.source == null) {
          for (const { local } of node.specifiers ?? []) checkServerFunction(local);
        }
        const declaration = node.declaration;
        if (declaration?.type === "VariableDeclaration") {
          for (const declarator of declaration.declarations ?? []) checkServerFunction(declarator.init);
          return;
        }
        checkServerFunction(declaration);
      },
      ExportDefaultDeclaration(node) {
        if (!fileIsServer) return;
        checkServerFunction(node.declaration);
      },
      FunctionDeclaration: checkInline,
      FunctionExpression: checkInline,
      ArrowFunctionExpression: checkInline,
      ImportDeclaration(node) {
        actions.onImportDeclaration(node);
        connect.onImportDeclaration(node);
        if (PROTOVALIDATE_MODULES.has(getStringValue(node.source) ?? "")) validatesRpc = true;
      },
      TSImportEqualsDeclaration(node) {
        connect.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        connect.onVariableDeclarator(node);
      },
      Property(node) {
        if (getPropertyName(node.key, Boolean(node.computed)) === "interceptors") validatesRpc = true;
      },
      "Program:exit"() {
        if (validatesRpc) return;
        for (const { node, name } of connectServers) {
          context.report({ node, messageId: "missingConnectValidation", data: { method: name } });
        }
      },
      CallExpression(node) {
        if (actions.resolveCallName(node.callee, context) === "defineAction") {
          if (isUnvalidatedAction(node, context)) context.report({ node, messageId: "missingActionInput" });
          return;
        }
        if (checkConnectServer(node)) return;
        if (isUncheckedRemote(node, context)) context.report({ node, messageId: "uncheckedInput" });
        const callee = unwrapExpression(node.callee);
        const name = nuxtName(callee, context) ?? "";
        const validated = H3_READS.get(name);
        if (validated !== undefined && isTypedRead(node, context)) {
          context.report({ node, messageId: "typedRead", data: { name, validated } });
        }
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (BODY_READS.has(method ?? "")) {
          if (isBodyRead(callee) && isTypedRead(node, context)) context.report({ node, messageId: "typedBody" });
          return;
        }
        if (method !== "handler" && method !== "validator" && method !== "inputValidator") return;

        const hasValidator = serverFnChainValidates(callee.object, context);
        if (hasValidator === undefined) {
          const isEmpty =
            method !== "handler" &&
            isEmptyValidator(node.arguments?.[0], context) &&
            isMiddlewareChain(callee.object, context);
          if (isEmpty) context.report({ node, messageId: "emptyValidator" });
          return;
        }

        if (method === "validator") {
          if (isEmptyValidator(node.arguments?.[0], context)) context.report({ node, messageId: "emptyValidator" });
          return;
        }

        if (method === "inputValidator") {
          context.report({ node: callee.property ?? node, messageId: "staleInputValidator" });
          return;
        }

        if (!hasValidator && handlerReadsData(node.arguments?.[0], context)) {
          context.report({ node, messageId: "missingValidator" });
        }
      },
    };
  },
};
