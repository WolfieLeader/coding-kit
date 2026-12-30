import {
  isDecidedOn,
  nameOf,
  enclosingFunction,
  FUNCTION_TYPES,
  createBunTracker,
  createModuleImportTracker,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  resolveBunApi,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type ModuleImportTracker,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

// `ws` exports its server as `WebSocketServer` and, on the default export, as `Server`.
const WS_SERVER_EXPORTS = new Set(["WebSocketServer", "Server"]);
// Hono adapters whose `upgradeWebSocket` accepts every handshake (v5 packages and the v4 paths they replaced).
const HONO_WS_MODULES = new Set([
  "@hono/bun",
  "@hono/cloudflare-workers",
  "@hono/deno",
  "@hono/node-server",
  "@hono/node-ws",
  "hono/bun",
  "hono/cloudflare-workers",
  "hono/deno",
]);
// `checkOrigin`, `allowedOrigins`, `ORIGIN`; not `originalUrl`.
const ORIGIN_NAME = /origin(?!al)/i;
// `ws.ping()`, `answerPings`, or a helper such as the `heartbeat` of ws's README; not `mapping`.
const HEARTBEAT_NAME = /(?:^p|P)ings?(?![a-z])|[hH]eartbeat|[kK]eep-?[aA]live/;
const CLASS_TYPES = new Set(["ClassDeclaration", "ClassExpression"]);

// The Durable Object handlers that hibernation wakes with the socket as their first argument.
const HIBERNATION_HANDLERS = new Set(["webSocketMessage", "webSocketClose", "webSocketError"]);

interface StoredSocket {
  readonly node: AstNode;
  readonly owner: AstNode;
  readonly field: string;
  /** The accepted socket's name for a write; `undefined` for a read keyed by a handler's socket. */
  readonly socket: string | undefined;
}

function enclosing(node: AstNode, types: ReadonlySet<string>): AstNode | undefined {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (types.has(current.type)) return current;
  }
  return undefined;
}

function superClassName(cls: AstNode): string | undefined {
  return nameOf(cls.superClass);
}

/** A call, or an identifier passed to one (`app.get("/ws", checkOrigin, …)`), whose name matches. */
function callNames(node: AstNode, pattern: RegExp): boolean {
  const name = nameOf(node.callee);
  if (name !== undefined && pattern.test(name)) return true;
  return (node.arguments ?? []).some((arg) => {
    const argName = getIdentifierName(unwrapExpression(arg));
    return argName !== undefined && pattern.test(argName);
  });
}

/** Calls that read a request header by name: `headers.get`, Hono's `header`, Express's `get`, uWS's `getHeader`. */
const HEADER_READS = new Set(["get", "header", "getHeader"]);

/** `location.origin` and `new URL(…).origin` are the page's or URL's own origin, not the request's header. */
function isOwnOrigin(object: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(object, context);
  if (value?.type === "NewExpression") return getIdentifierName(unwrapExpression(value.callee)) === "URL";
  const name = value?.type === "MemberExpression" ? getMemberPropertyName(value) : getIdentifierName(value);
  return name === "location";
}

/** `cfg.origin` is an address of our own, and no header. */
const SETTINGS = /^(?:cfg|conf|config|env|opts|options|settings)$/i;

/** Code that decides by the `Origin` header, or a call, middleware or module named for an origin check. */
function readsOrigin(node: AstNode, context: RuleContext): boolean {
  switch (node.type) {
    case "Literal": {
      if (typeof node.value !== "string" || node.value.toLowerCase() !== "origin") return false;
      const parent = node.parent;
      // The `MemberExpression` of `headers["origin"]` is asked itself.
      if (parent?.type === "MemberExpression") return false;
      if (parent?.type !== "CallExpression" || parent.arguments?.[0] !== node) return false;
      const callee = unwrapExpression(parent.callee);
      const isRead = callee?.type === "MemberExpression" && HEADER_READS.has(getMemberPropertyName(callee) ?? "");
      return isRead && isDecidedOn(parent, context);
    }
    case "MemberExpression": {
      const isOther = isOwnOrigin(node.object, context) || SETTINGS.test(nameOf(node.object) ?? "");
      return getMemberPropertyName(node) === "origin" && !isOther && isDecidedOn(node, context);
    }
    case "Property": {
      const isTaken = node.parent?.type === "ObjectPattern" && isAstNode(node.value);
      return (
        isTaken && getPropertyName(node.key, Boolean(node.computed)) === "origin" && isDecidedOn(node.value, context)
      );
    }
    case "CallExpression":
      return callNames(node, ORIGIN_NAME);
    case "ImportDeclaration":
      return ORIGIN_NAME.test(getStringValue(node.source) ?? "");
    default:
      return false;
  }
}

/** A `verifyClient` that says yes and nothing else: `() => true`, `(_, done) => done(true)`, or none at all. */
function acceptsEveryone(verify: AstNode, context: RuleContext): boolean {
  const fn = resolveConstExpr(verify, context);
  if (getIdentifierName(fn) === "undefined") return true;
  if (fn === undefined || !FUNCTION_TYPES.has(fn.type) || !isAstNode(fn.body)) return false;
  const statements = getBlockStatements(fn.body);
  if (statements.length > 1) return false;
  const only = statements[0] ?? fn.body;
  const answer = unwrapExpression(
    only.type === "ReturnStatement" ? only.argument : only.type === "ExpressionStatement" ? only.expression : only,
  );
  const done = getIdentifierName(fn.params?.[1]);
  const isDone = answer?.type === "CallExpression" && done !== undefined && getIdentifierName(answer.callee) === done;
  const value = isDone ? answer.arguments?.[0] : answer;
  return isAstNode(value) && resolveStaticBoolean(value, context) === true;
}

/** True when `name` is the socket parameter of the `webSocketMessage`/`Close`/`Error` method around `node`. */
function isHandlerSocket(node: AstNode, name: string): boolean {
  const fn = enclosingFunction(node);
  const method = fn?.parent;
  if (method?.type !== "MethodDefinition" && method?.type !== "Property") return false;
  const key = getPropertyName(method.key, Boolean(method.computed));
  return key !== undefined && HIBERNATION_HANDLERS.has(key) && getIdentifierName(fn?.params?.[0]) === name;
}

/** `server.upgrade(req)` where `server` is the second handler parameter or the value `Bun.serve()` returned. */
function isBunServerReceiver(receiver: AstNode | undefined, context: RuleContext, bun: ModuleImportTracker): boolean {
  if (receiver?.type !== "Identifier") return false;
  const name = getIdentifierName(receiver);
  const fn = enclosingFunction(receiver);
  if (name !== undefined && getIdentifierName(fn?.params?.[1]) === name) return true;
  const value = resolveConstExpr(receiver, context);
  return value?.type === "CallExpression" && resolveBunApi(value.callee, bun, context) === "serve";
}

export const websocketServerSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an `Origin` check at every WebSocket upgrade (ws, Bun, Hono adapters, Workers), an explicit `maxPayload` and a ping heartbeat on `ws` servers, and Durable Object socket state that survives hibernation.",
    },
    messages: {
      originNotChecked:
        "This WebSocket upgrade never checks `Origin`, and CORS does not apply to WebSockets: any web page can open this socket from a visitor's browser, with their cookies and from inside their network (cross-site WebSocket hijacking). Compare `Origin` with an allowlist before upgrading; let a missing one through only for non-browser clients. CORS middleware and Hono's `csrf()`, which skips GET, do not do this.",
      unboundedPayload:
        "`ws` accepts messages up to 100 MiB by default and holds each one in memory before your handler runs, so a few clients can exhaust the process. Set `maxPayload` to the largest message the protocol needs.",
      noHeartbeat:
        "`ws` sends no pings and has no idle timeout, so a client that drops off without a close frame stays in `wss.clients` forever. Ping every client on an interval and `terminate()` the ones that missed the last pong.",
      hibernationStateInMemory:
        "`acceptWebSocket` lets this Durable Object hibernate, which clears memory and reruns the constructor while clients stay connected, so `this.{{field}}` is empty after an idle spell. Keep per-socket state with `serializeAttachment()` and list sockets with `this.ctx.getWebSockets()`, or rebuild `this.{{field}}` from them in the constructor.",
    },
    schema: [],
  },
  create(context) {
    const ws = createModuleImportTracker(new Set(["ws"]));
    const bun = createBunTracker();
    let honoWs = false;
    const honoUpgradeNames = new Set(["upgradeWebSocket"]);
    const nodeWsFactories = new Set(["createNodeWebSocket"]);
    let checksOrigin = false;
    let pings = false;
    let bunWebsocketHandler = false;
    const originSites: AstNode[] = [];
    const bunUpgrades: AstNode[] = [];
    const heartbeatSites: AstNode[] = [];
    // Hibernation: classes that accept sockets (and the names they accept), and classes that rebuild state.
    const accepted = new Map<AstNode, Set<string>>();
    const restoring = new Set<AstNode>();
    const stored: StoredSocket[] = [];

    const onWsServer = (node: AstNode): void => {
      heartbeatSites.push(node);
      const [given] = node.arguments ?? [];
      const options = resolveConstExpr(given, context);
      if (given !== undefined && (options?.type !== "ObjectExpression" || hasSpreadElement(options))) return;
      if (getObjectProperty(options, "maxPayload") === undefined) {
        context.report({ node, messageId: "unboundedPayload" });
      }
      const noServer = getObjectProperty(options, "noServer");
      const detached =
        noServer !== undefined && isAstNode(noServer.value) && resolveStaticBoolean(noServer.value, context) === true;
      // Attached to a server, ws upgrades every request itself; `verifyClient` is the only hook before it.
      const verify = getObjectProperty(options, "verifyClient")?.value;
      if (!detached && (!isAstNode(verify) || acceptsEveryone(verify, context))) originSites.push(node);
    };

    const onHibernationCall = (node: AstNode, callee: AstNode, method: string | undefined): void => {
      const owner = enclosing(node, CLASS_TYPES);
      if (owner === undefined) return;
      if (method === "getWebSockets") {
        restoring.add(owner);
        return;
      }
      const socket = getIdentifierName(unwrapExpression(node.arguments?.[0]));
      if (socket === undefined) return;
      if (method === "acceptWebSocket") {
        const names = accepted.get(owner) ?? new Set<string>();
        names.add(socket);
        accepted.set(owner, names);
        return;
      }
      // `this.sessions.set(server, …)` after accepting `server`, or `this.sessions.get(ws)` in `webSocketMessage(ws)`.
      const holder = unwrapExpression(callee.object);
      const field = holder?.type === "MemberExpression" ? getMemberPropertyName(holder) : undefined;
      if (field === undefined || unwrapExpression(holder?.object)?.type !== "ThisExpression") return;
      if (method === "set" || method === "add") {
        stored.push({ node, owner, field, socket });
      } else if ((method === "get" || method === "has") && isHandlerSocket(node, socket)) {
        stored.push({ node, owner, field, socket: undefined });
      }
    };

    return {
      ImportDeclaration(node) {
        ws.onImportDeclaration(node);
        bun.onImportDeclaration(node);
        if (!checksOrigin && readsOrigin(node, context)) checksOrigin = true;
        const source = getStringValue(node.source);
        if (source === undefined || !HONO_WS_MODULES.has(source)) return;
        honoWs = true;
        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          const imported = spec.type === "ImportSpecifier" ? getPropertyName(spec.imported) : undefined;
          if (local === undefined) continue;
          if (imported === "upgradeWebSocket") honoUpgradeNames.add(local);
          if (imported === "createNodeWebSocket") nodeWsFactories.add(local);
        }
      },
      VariableDeclarator(node) {
        ws.onVariableDeclarator(node);
        bun.onVariableDeclarator(node);
      },
      Literal(node) {
        if (!checksOrigin && readsOrigin(node, context)) checksOrigin = true;
      },
      MemberExpression(node) {
        if (!checksOrigin && readsOrigin(node, context)) checksOrigin = true;
      },
      Property(node) {
        if (!checksOrigin && readsOrigin(node, context)) checksOrigin = true;
        if (
          node.parent?.type === "ObjectExpression" &&
          getPropertyName(node.key, Boolean(node.computed)) === "websocket"
        ) {
          bunWebsocketHandler = true;
        }
      },
      NewExpression(node) {
        const callee = unwrapExpression(node.callee);
        const name = ws.resolveCallName(callee, context);
        if (name !== undefined && WS_SERVER_EXPORTS.has(name)) {
          onWsServer(node);
          return;
        }
        if (
          callee?.type === "Identifier" &&
          isGlobalOrBareIdentifier(callee, "WebSocketPair") &&
          !isShadowedIdentifier(context, callee, "WebSocketPair")
        ) {
          // A Durable Object is reached through the Worker in front of it, which is where the request is checked.
          const owner = enclosing(node, CLASS_TYPES);
          if (owner === undefined || superClassName(owner) === "WorkerEntrypoint") originSites.push(node);
        }
      },
      CallExpression(node) {
        if (!checksOrigin && readsOrigin(node, context)) checksOrigin = true;
        if (!pings && callNames(node, HEARTBEAT_NAME)) pings = true;
        const callee = unwrapExpression(node.callee);
        const name = nameOf(callee);
        if (name === undefined || callee === undefined) return;
        if (name === "handleUpgrade") {
          if (ws.hasImport()) originSites.push(node);
        } else if (name === "upgrade") {
          if (
            callee.type === "MemberExpression" &&
            isBunServerReceiver(unwrapExpression(callee.object), context, bun)
          ) {
            bunUpgrades.push(node);
          }
        } else if (honoWs && (honoUpgradeNames.has(name) || nodeWsFactories.has(name))) {
          (nodeWsFactories.has(name) ? heartbeatSites : originSites).push(node);
        } else if (callee.type === "MemberExpression") {
          onHibernationCall(node, callee, name);
        }
      },
      "Program:exit"() {
        // Bun refuses `upgrade()` unless `Bun.serve` has a `websocket` handler, so its absence means another API.
        const sites = bunWebsocketHandler ? [...originSites, ...bunUpgrades] : originSites;
        if (!checksOrigin) {
          for (const node of sites) context.report({ node, messageId: "originNotChecked" });
        }
        if (!pings) {
          for (const node of heartbeatSites) context.report({ node, messageId: "noHeartbeat" });
        }
        const reported = new Set<string>();
        for (const entry of stored) {
          const names = accepted.get(entry.owner);
          if (names === undefined || restoring.has(entry.owner)) continue;
          if (entry.socket !== undefined && !names.has(entry.socket)) continue;
          // One report per field: `this.sessions` written and read is one mistake.
          const key = `${String(entry.owner.range[0])}:${entry.field}`;
          if (reported.has(key)) continue;
          reported.add(key);
          context.report({ node: entry.node, messageId: "hibernationStateInMemory", data: { field: entry.field } });
        }
      },
    };
  },
};
