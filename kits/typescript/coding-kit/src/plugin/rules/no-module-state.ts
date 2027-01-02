import {
  enclosingFunction,
  FUNCTION_TYPES,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  isShadowedIdentifier,
  isTransparentWrapper,
  resolveConstExpr,
  someNode,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from "../ast.ts";
import { originOf } from "../origin.ts";

const COLLECTIONS = new Set(["Map", "Set", "Array"]);
/** Methods that add an entry, with the argument that tells entries apart. */
const ADDS = new Set(["set", "add", "push", "unshift"]);
/** Methods and properties that keep a collection in bounds: an entry goes, or its size is looked at. */
const BOUNDS = new Set(["delete", "clear", "pop", "shift", "splice", "size", "length"]);
const GLOBAL_OBJECTS = new Set(["globalThis", "global", "self"]);
/** Words that name one caller, or what belongs to one: `currentUser`, `sessionId`. A bare `id` is as often a plugin's. */
const CALLER_WORDS = new Set(
  "account actor auth ctx customer email identity ip member org organization phone principal req request session team tenant token user viewer workspace".split(
    " ",
  ),
);
/** A variable that holds one caller, whatever sets it: `currentUser`, `sessionId`. A `sessionStore` holds them all. */
const ONE_CALLER = /(?:user|member|customer|viewer|actor|principal|identity|tenant|session)(?:_?id)?$/i;

const POSTGRES_POOL = ["createPool", "connect"];
const REDIS_FACTORIES = new Set([
  "createClient",
  "createClientPool",
  "createCluster",
  "createSentinel",
  "createMultiDbClient",
  "createMultiDbClientPool",
  "createMultiDbCluster",
  "createMultiDbSentinel",
]);

/**
 * Factories and classes that open a TCP socket or a WebSocket, by module, from each package's exports (drizzle-orm
 * 1.0.0-rc.6, postgres 4.3.0, pg, @valkey/valkey-glide, mysql2 3.27.0, redis 6.4.0, @neondatabase/serverless 1.2.2). `default` is a default import called directly. On Workers, a socket
 * belongs to the request that opened it: "TCP sockets cannot be created in global scope and shared across requests".
 * On workerd a module-scope Drizzle `neon-ws` pool fails the 2nd request with "Cannot perform I/O on behalf of a
 * different request".
 */
const SOCKET_FACTORIES: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ["drizzle-orm/postgres", new Set(["drizzle", ...POSTGRES_POOL])],
  ["drizzle-orm/postgres/cf", new Set(["drizzle", ...POSTGRES_POOL])],
  ["drizzle-orm/postgres/client", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/cf", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/core", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/node", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/neon-ws", new Set(POSTGRES_POOL)],
  ["drizzle-orm/node-postgres", new Set(["drizzle"])],
  ["drizzle-orm/postgres-js", new Set(["drizzle"])],
  ["drizzle-orm/mysql2", new Set(["drizzle"])],
  ["@neondatabase/serverless", new Set(["Pool", "Client"])],
  ["postgres", new Set(["default"])],
  ["pg", new Set(["Client", "Pool"])],
  ["cloudflare:sockets", new Set(["connect"])],
  ["@valkey/valkey-glide", new Set(["GlideClient.createClient", "GlideClusterClient.createClient"])],
  ["mysql2", new Set(["createConnection", "connect", "createPool", "createPoolCluster"])],
  ["mysql2/promise", new Set(["createConnection", "createPool", "createPoolCluster"])],
  ["redis", REDIS_FACTORIES],
  ["@redis/client", REDIS_FACTORIES],
]);

const RUNS_LATER = new Set([...FUNCTION_TYPES, "ClassDeclaration", "ClassExpression"]);

/** Functions called once by the program that owns the module, to set it up: `setLogger(logger)`. */
const SETS_UP =
  /^(?:set|configure|init|register|install|start|open|boot|load|reset|mock|provide|define|use)(?:[A-Z]|$)/;

interface NoModuleStateOptions {
  readonly socketClients?: boolean;
  /** Refuse all state at module scope, whoever's it is. */
  readonly strict?: boolean;
  /** With `strict`, the classes whose instances may live there: `Hono`, `Intl.NumberFormat`. */
  readonly allowedClasses?: readonly string[];
  /** With `strict`, the properties of `globalThis` that code may set. */
  readonly allowedGlobalWrites?: readonly string[];
}

/** They hold no state until something writes to them, so `strict` asks for the write. */
const CONTAINERS = new Set(["Array", "Map", "Set", "WeakMap", "WeakSet"]);
const MUTATORS = /^(?:add|clear|copyWithin|delete|fill|pop|push|reverse|set|shift|sort|splice|unshift)$/;

const className = (made: AstNode | undefined, context: RuleContext): string | undefined =>
  made?.type === "NewExpression" ? context.sourceCode.getText(unwrapExpression(made.callee)) : undefined;

/** `rows.push(row)`, `config.flags.isOn = true`, `counts.done++`, `delete byId[id]` and `Object.assign(settings, more)`. */
export function mutates(identifier: AstNode, isPlainObject: boolean, context: RuleContext): boolean {
  let held = identifier;
  while (held.parent != null && (isTransparentWrapper(held.parent) || held.parent.object === held)) held = held.parent;
  const { parent } = held;
  if (parent?.type === "CallExpression") {
    const isAssigned =
      parent.arguments?.[0] === held && context.sourceCode.getText(parent.callee ?? undefined) === "Object.assign";
    if (isAssigned) return true;
    const callMember = unwrapExpression(held);
    const isDirectOnObject = isPlainObject && unwrapExpression(callMember?.object) === identifier;
    return !isDirectOnObject && parent.callee === held && MUTATORS.test(getMemberPropertyName(callMember) ?? "");
  }
  return (
    held !== identifier &&
    (parent?.type === "UpdateExpression" ||
      (parent?.type === "AssignmentExpression" && parent.left === held) ||
      (parent?.type === "UnaryExpression" && parent.operator === "delete"))
  );
}

/** `export const KINDS = new Set(…)` and `export { KINDS }`, where no type says that it stays as it is. */
function isExportedCollection(id: AstNode, made: string | undefined, variable: ScopeVariable): boolean {
  if (made !== "Map" && made !== "Set") return false;
  if (/^Readonly/.test(getIdentifierName(id.typeAnnotation?.typeAnnotation?.typeName) ?? "")) return false;
  return (
    id.parent?.parent?.parent?.type === "ExportNamedDeclaration" ||
    variable.references.some(({ identifier }) => identifier.parent?.type === "ExportSpecifier")
  );
}

/** The factory or the class that a call or a `new` opens a socket with, by its name in the package. */
function socketFactoryName(call: AstNode, context: RuleContext): string | undefined {
  const { from = "", name = "" } = importedName(call.callee, context) ?? {};
  if (SOCKET_FACTORIES.get(from)?.has(name) !== true) return undefined;
  return name === "default" ? from : name;
}

/** Drizzle's Effect client, and Effect's own. */
const EFFECT_POSTGRES = /^(?:drizzle-orm\/postgres\/client\/effect|@effect\/sql-pg)(?:\/|$)/;

/** Whether a Layer makes a Postgres client, also through the names of other Layers in this file. */
function makesPostgres(layer: AstNode | undefined, context: RuleContext, seen = new Set<AstNode>()): boolean {
  return someNode([layer], (part) => {
    if (part.type === "CallExpression") return EFFECT_POSTGRES.test(importedName(part.callee, context)?.from ?? "");
    const made = part.type === "Identifier" ? resolveConstExpr(part, context) : undefined;
    if (made === undefined || made === part || seen.has(made)) return false;
    seen.add(made);
    return makesPostgres(made, context, seen);
  });
}

/**
 * `ManagedRuntime.make(AppLive)`: the first request builds the Layer, and each one after it gets the same client. The Layer
 * by itself opens nothing.
 */
function keepsPostgres(call: AstNode, context: RuleContext): boolean {
  const { from = "", name = "" } = importedName(call.callee, context) ?? {};
  const isRuntime =
    (from === "effect" && name === "ManagedRuntime.make") || (from === "effect/ManagedRuntime" && name === "make");
  return isRuntime && makesPostgres(call.arguments?.[0], context);
}

function isModuleScopeDeclaration(node: AstNode): boolean {
  const parent = node.parent;
  if (parent === null || parent === undefined) return false;
  if (parent.type === "Program") return true;
  return parent.type === "ExportNamedDeclaration" && parent.parent?.type === "Program";
}

/** The name of a property written on the global object: `globalThis.currentUser`. */
function globalPropertyName(left: AstNode, context: RuleContext): string | undefined {
  const target = unwrapExpression(left);
  const owner = target?.type === "MemberExpression" ? getIdentifierName(unwrapExpression(target.object)) : undefined;
  // `const self = this` is an object of the program itself.
  if (owner === undefined || !GLOBAL_OBJECTS.has(owner) || isShadowedIdentifier(context, left, owner)) return undefined;
  return `${owner}.${getMemberPropertyName(target) ?? "[…]"}`;
}

/** Whether a name in the code is about one caller: `currentUser = await load(c)` or `seen.add(session.id)`. */
function namesCaller(texts: readonly string[]): boolean {
  return texts.some((text) => splitWords(text).some((word) => CALLER_WORDS.has(word)));
}

function functionName(fn: AstNode): string {
  const holder = fn.parent;
  const own = getIdentifierName(fn.id);
  if (own !== undefined) return own;
  if (holder?.type === "VariableDeclarator") return getIdentifierName(holder.id) ?? "";
  return holder?.type === "Property" || holder?.type === "MethodDefinition" ? (getPropertyName(holder.key) ?? "") : "";
}

/** Whether a value comes from what the function around it was called with: a parameter, or a local made from one. */
function comesFromCall(node: AstNode | null | undefined, context: RuleContext, depth = 3): boolean {
  let found = false;
  walkAst(node, (child) => {
    if (found || FUNCTION_TYPES.has(child.type)) return false;
    const isKey =
      child.parent?.type === "MemberExpression" && child.parent.property === child && !child.parent.computed;
    if (child.type !== "Identifier" || isKey) return undefined;
    const from = findVariable(child, context)?.defs?.[0]?.node;
    if (from === undefined) return undefined;
    if (FUNCTION_TYPES.has(from.type)) found = getIdentifierName(from.id) !== getIdentifierName(child);
    const isLocal = from.type === "VariableDeclarator" && enclosingFunction(from) !== undefined;
    if (isLocal && depth > 0) found = comesFromCall(from.init, context, depth - 1);
    return !found;
  });
  return found;
}

function isNamedIn(test: AstNode | null | undefined, name: string): boolean {
  let isNamed = false;
  walkAst(test, (child) => {
    isNamed ||= getIdentifierName(child) === name;
    return !isNamed;
  });
  return isNamed;
}

/** `x ??= make()`, and `if (x === undefined) x = make()`: made once, and then the same for every caller. */
function isMadeOnce(write: AstNode, name: string): boolean {
  if (write.type === "AssignmentExpression" && write.operator !== "=") return true;
  for (let cur = write.parent; cur !== null && cur !== undefined && !FUNCTION_TYPES.has(cur.type); cur = cur.parent) {
    if (cur.type === "IfStatement" && isNamedIn(cur.test, name)) return true;
  }
  return false;
}

/** Runs per call, and not only while the program sets itself up. */
function runsPerCall(node: AstNode): boolean {
  const fn = enclosingFunction(node);
  return fn !== undefined && !SETS_UP.test(functionName(fn));
}

interface Write {
  readonly node: AstNode;
  /** The variable, property or key that is written. */
  readonly name: string;
  readonly value: AstNode | null | undefined;
}

/** What code writes through a module variable: `user = v`, `state.user = v` or `cache.set("user", v)`. */
function writeThrough(identifier: AstNode, holds: string | undefined): Write | undefined {
  const parent = identifier.parent;
  if (parent?.type === "AssignmentExpression" && parent.left === identifier) {
    return { node: parent, name: getIdentifierName(identifier) ?? "", value: parent.right };
  }
  if (parent?.type !== "MemberExpression" || parent.object !== identifier) return undefined;
  const use = parent.parent;
  const member = getMemberPropertyName(parent);
  if (holds === "ObjectExpression" && use?.type === "AssignmentExpression" && use.left === parent) {
    return member === undefined ? undefined : { node: use, name: member, value: use.right };
  }
  const key = holds === "NewExpression" && member === "set" ? getStringValue(use?.arguments?.[0]) : undefined;
  return use?.type === "CallExpression" && key !== undefined
    ? { node: use, name: key, value: use.arguments?.[1] }
    : undefined;
}

/** `createClient({ token: req.headers.authorization })`: the first caller's, for everyone after. */
function holdsRequest(value: AstNode | null | undefined, context: RuleContext): boolean {
  let holds = false;
  walkAst(value, (child) => {
    holds ||= child.type === "MemberExpression" && originOf(child, context) === "request";
    return !holds;
  });
  return holds;
}

/** Whether a write keeps what one caller sent for the next one. */
function keepsCaller({ node, name, value }: Write, context: RuleContext): boolean {
  if (enclosingFunction(node) === undefined || !comesFromCall(value, context)) return false;
  if (ONE_CALLER.test(name)) return true;
  if (isMadeOnce(node, name)) return holdsRequest(value, context);
  return runsPerCall(node) && namesCaller([name, context.sourceCode.getText(value ?? undefined)]);
}

/** They read a whole list, and take nothing out of it: `Array.from(seen)`, `c.json(seen)`, `JSON.stringify(seen)`. */
const READS = new Set(["from", "json", "stringify"]);

/** `return seen`, `[...seen]`, `for (const user of seen)` and `c.json(seen)`: the whole collection, read and kept. */
function isRead(node: AstNode): boolean {
  const parent = node.parent;
  if (parent?.type === "ForOfStatement") return parent.right === node;
  if (parent?.type === "CallExpression") return READS.has(getMemberPropertyName(unwrapExpression(parent.callee)) ?? "");
  return parent?.type === "ReturnStatement" || parent?.type === "SpreadElement" || parent?.body === node;
}

interface EntryValue {
  readonly key?: string | undefined;
  readonly value: AstNode;
}

/** The values in an entry: `order.user` in `{ owner: order.user, paid: true }`, with each field's key beside its value. */
function valuesOf(node: unknown, key?: string): readonly EntryValue[] {
  const value = isAstNode(node) ? unwrapExpression(node) : undefined;
  if (value?.type !== "ObjectExpression") return value === undefined ? [] : [{ key, value }];
  return (value.properties ?? []).flatMap((prop) =>
    prop.type === "SpreadElement"
      ? valuesOf(prop.argument)
      : valuesOf(prop.value, getPropertyName(prop.key, prop.computed === true)),
  );
}

/** The names and texts that a value is made of, with no types. `make.onRequest` is a handler, whoever asks. */
function namesIn(value: AstNode): readonly string[] {
  const names: string[] = [];
  walkAst(value, (part) => {
    if (FUNCTION_TYPES.has(part.type) || (part.type.startsWith("TS") && !isTransparentWrapper(part))) return false;
    names.push(getIdentifierName(part) ?? getStringValue(part) ?? "", ...(part.quasis ?? []).map((q) => q.value.raw));
    return undefined;
  });
  return names.filter((name) => !/^on[A-Z]/.test(name));
}

interface Add {
  readonly node: AstNode;
  /** The entry's parts, with the one that tells entries apart first. */
  readonly entry: readonly AstNode[];
}

/** `ring[slot % 8]`: a buffer of a fixed size, unless the caller picks the size. */
function isFixedSlot(key: AstNode | null | undefined, context: RuleContext): boolean {
  const slot = resolveConstExpr(key, context);
  return slot?.type === "BinaryExpression" && slot.operator === "%" && !comesFromCall(slot.right, context);
}

/** What `seen.set(id, user)` and `seen[id] = user` add, for the member that reads the collection. */
function addedBy(member: AstNode, context: RuleContext): Add | undefined {
  const use = member.parent;
  if (use?.type === "AssignmentExpression" && use.left === member && member.computed === true) {
    if (isFixedSlot(member.property, context)) return undefined;
    return { node: use, entry: [member.property, use.right].filter(isAstNode) };
  }
  const isCall = use?.type === "CallExpression" && use.callee === member;
  return isCall && ADDS.has(getMemberPropertyName(member) ?? "")
    ? { node: use, entry: use.arguments ?? [] }
    : undefined;
}

/** The first write that adds an entry per caller to a collection from which nothing is ever taken out. */
function growsPerCall(variable: ScopeVariable, context: RuleContext): AstNode | undefined {
  let adds: AstNode | undefined;
  for (const { identifier, init } of variable.references) {
    if (init === true || isRead(identifier)) continue;
    const member = identifier.parent;
    // Passed on or replaced: other code may empty it.
    if (member?.type !== "MemberExpression" || member.object !== identifier) return undefined;
    // `seen.delete(id)` and `delete seen[id]`.
    const isDeleted = member.parent?.type === "UnaryExpression" && member.parent.operator === "delete";
    if (isDeleted || BOUNDS.has(getMemberPropertyName(member) ?? "")) return undefined;
    const added = addedBy(member, context);
    if (added === undefined) continue;
    const { node, entry } = added;
    // `members.set(id, member)` and `seen.push({ userId: id })`: a field key counts when its value comes from the call.
    const isCallers = ({ key, value }: EntryValue): boolean => {
      if (!comesFromCall(value, context) || FUNCTION_TYPES.has(value.type)) return false;
      const names = namesIn(value);
      return namesCaller(key !== undefined && !/^on[A-Z]/.test(key) ? [...names, key] : names);
    };
    if (runsPerCall(node) && comesFromCall(entry[0], context) && entry.flatMap((p) => valuesOf(p)).some(isCallers)) {
      adds ??= node;
    }
  }
  return adds;
}

/** TanStack Query's client is a cache of one user's answers, so a server needs a new one per request. */
function isQueryClient(init: AstNode | undefined): boolean {
  return init?.type === "NewExpression" && getIdentifierName(unwrapExpression(init.callee)) === "QueryClient";
}

/** `new Map()`, `new Set()`, `[]`, `{}`: a collection that starts empty. */
function startsEmpty(init: AstNode | undefined): boolean {
  if (init?.type === "ArrayExpression") return (init.elements?.length ?? 0) === 0;
  if (init?.type === "ObjectExpression") return (init.properties?.length ?? 0) === 0;
  if (init?.type !== "NewExpression" || !COLLECTIONS.has(getIdentifierName(unwrapExpression(init.callee)) ?? "")) {
    return false;
  }
  return (init.arguments?.length ?? 0) === 0;
}

export const noModuleState: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse server state at module scope that one request leaves for the next: a variable or a `globalThis` property that keeps one caller's data, a collection that gains an entry per caller and loses none, a shared `QueryClient`, and (with `socketClients`, on Workers) a database or Redis client made there.",
    },
    messages: {
      callData:
        "`{{name}}` lives as long as the server, so what this call puts in it is there for the next request, another user's included. Pass the value as an argument, or keep it in the request's context or an `AsyncLocalStorage`.",
      grows:
        "Each call adds to `{{name}}` and nothing takes entries out, so it grows until the server runs out of memory. Limit its size, delete entries when they are done, or keep it in the request.",
      queryClient:
        "`{{name}}` caches answers per server, not per user, so a page rendered for one user can show another's data. Make the `QueryClient` for each request.",
      moduleVariable:
        "`{{name}}` can change at module scope, so one request can leave a value for the next. Make it a `const`, or keep it in the function that needs it.",
      mutatedState:
        "A function changes `{{name}}`, which lives as long as the server, so each call sees what the ones before it left. Make it in the function, or keep it in the request's context.",
      classInstance:
        "This `new {{name}}()` lives as long as the server and may keep state between requests. Make it for each request, or name the class in `allowedClasses` when it keeps none.",
      exportedCollection: "Any file can change the exported `{{name}}`. Type it as a `ReadonlyMap` or a `ReadonlySet`.",
      globalWrite:
        "`{{name}}` is shared by all code in the process. Pass the value as an argument, or name the property in `allowedGlobalWrites`.",
      socketClient:
        '`{{name}}(...)` at module scope opens or keeps a socket that Cloudflare Workers ties to the first request; the next request fails with "Cannot perform I/O on behalf of a different request". Create the client inside the handler (or a Durable Object) and close it with `ctx.waitUntil(...)`.',
    },
    schema: [
      {
        type: "object",
        properties: {
          socketClients: { type: "boolean" },
          strict: { type: "boolean" },
          allowedClasses: { type: "array", items: { type: "string" } },
          allowedGlobalWrites: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    // A tla-ts model declares its state as top-level `let`s; `tla` checks it and no program runs it.
    if (context.filename.endsWith(".tla.ts")) return {};
    // The script of a Vue or Svelte component runs for each one of them, and nothing here tells its module block apart.
    if (/\.(?:svelte|vue)$/.test(context.filename)) return {};
    // A component's module state is almost always the browser's, which has one user. The query client is not.
    const isComponentFile = /\.[jt]sx$/.test(context.filename);
    const options = (context.options?.[0] ?? {}) as NoModuleStateOptions;

    const allowedClasses = new Set(options.allowedClasses);
    const allowedGlobalWrites = new Set(options.allowedGlobalWrites);

    /** What `strict` adds: any state, where the checks below ask whether it is a caller's. */
    const reportState = (
      declaration: AstNode,
      id: AstNode,
      init: AstNode | undefined,
      variable: ScopeVariable,
    ): void => {
      const report = (messageId: string, name = variable.name, node = declaration): void => {
        context.report({ node, messageId, data: { name } });
      };
      const made = className(init, context);
      const isPlainObject = init?.type === "ObjectExpression";
      const change = variable.references.find(
        ({ identifier }) => enclosingFunction(identifier) !== undefined && mutates(identifier, isPlainObject, context),
      );
      const isLiteral = isPlainObject || init?.type === "ArrayExpression";
      if (declaration.kind !== "const") report("moduleVariable");
      else if (made !== undefined && !CONTAINERS.has(made)) {
        if (!allowedClasses.has(made)) report("classInstance", made);
      } else if (change !== undefined && (isLiteral || made !== undefined)) {
        report("mutatedState", variable.name, change.identifier);
      } else if (isExportedCollection(id, made, variable)) report("exportedCollection");
    };

    const reportSocketClients = (statement: AstNode): void => {
      if (options.socketClients !== true) return;
      walkAst(statement, (node) => {
        if (RUNS_LATER.has(node.type)) return false;
        if (node.type !== "CallExpression" && node.type !== "NewExpression") return undefined;
        const name = keepsPostgres(node, context) ? "ManagedRuntime.make" : socketFactoryName(node, context);
        if (name !== undefined) context.report({ node, messageId: "socketClient", data: { name } });
        return undefined;
      });
    };

    return {
      ExportDefaultDeclaration(node) {
        reportSocketClients(node);
      },
      AssignmentExpression(node) {
        const name = isAstNode(node.left) ? globalPropertyName(node.left, context) : undefined;
        if (name !== undefined && keepsCaller({ node, name, value: node.right }, context)) {
          context.report({ node, messageId: "callData", data: { name } });
        } else if (
          name !== undefined &&
          options.strict === true &&
          !allowedGlobalWrites.has(name.replace(/^\w+\./, ""))
        ) {
          context.report({ node, messageId: "globalWrite", data: { name } });
        }
      },
      VariableDeclaration(node) {
        // `declare let version: string` makes nothing.
        if (!isModuleScopeDeclaration(node) || node.declare === true) return;
        reportSocketClients(node);
        for (const { id, init } of node.declarations ?? []) {
          const name = getIdentifierName(id);
          const variable = isAstNode(id) ? findVariable(id, context) : undefined;
          if (name === undefined || variable === undefined) continue;
          const isClient = isQueryClient(unwrapExpression(init));
          if (isClient) context.report({ node, messageId: "queryClient", data: { name } });
          const isStrict = options.strict === true && !isClient && isAstNode(id);
          if (isComponentFile) {
            if (isStrict) reportState(node, id, unwrapExpression(init), variable);
            continue;
          }
          const holds = unwrapExpression(init)?.type;
          const keeps = variable.references
            .map((ref) => writeThrough(ref.identifier, holds))
            .find((write) => write !== undefined && keepsCaller(write, context));
          if (keeps !== undefined) context.report({ node: keeps.node, messageId: "callData", data: { name } });
          const isExported = node.parent?.type === "ExportNamedDeclaration";
          const grows =
            !isExported && startsEmpty(unwrapExpression(init)) ? growsPerCall(variable, context) : undefined;
          if (grows !== undefined) context.report({ node: grows, messageId: "grows", data: { name } });
          if (isStrict && keeps === undefined && grows === undefined) {
            reportState(node, id, unwrapExpression(init), variable);
          }
        }
      },
    };
  },
};
