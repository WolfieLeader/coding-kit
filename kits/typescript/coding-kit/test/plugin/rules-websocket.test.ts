import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

const WS = 'import { WebSocketServer } from "ws";\ndeclare const verify: any;\n';
const PING = "\nsetInterval(() => { for (const c of wss.clients) c.ping(); }, 30_000);";
const BUN_WS = "websocket: { message() {} },";

tester.run("websocket-server-security", getRule("websocket-server-security"), {
  valid: [
    // ws: origin checked in `verifyClient`, a size cap, and a heartbeat.
    `${WS}const wss = new WebSocketServer({ port: 8080, maxPayload: 65_536, verifyClient: verify });${PING}`,
    // ws in noServer mode: the upgrade handler checks Origin before `handleUpgrade`.
    `${WS}declare const server: any;
const ALLOWED = new Set(["https://app.example"]);
const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
server.on("upgrade", (req: any, socket: any, head: any) => {
  if (!ALLOWED.has(req.headers.origin ?? "")) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws: any) => wss.emit("connection", ws, req));
});${PING}`,
    // A helper whose name says it checks the origin.
    `${WS}declare const server: any;\ndeclare function isAllowedOrigin(req: unknown): boolean;
const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
server.on("upgrade", (req: any, socket: any, head: any) => {
  if (!isAllowedOrigin(req)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, () => {});
});${PING}`,
    // A spread may carry `maxPayload` and `verifyClient`.
    `${WS}declare const base: object;\nconst wss = new WebSocketServer({ ...base, port: 8080 });${PING}`,
    // A heartbeat helper, as in ws's README.
    'import ws from "ws";\ndeclare function startHeartbeat(s: unknown): void;\nconst wss = new ws.Server({ port: 8080, maxPayload: 65_536, verifyClient: verify });\nstartHeartbeat(wss);',
    // A heartbeat passed as the connection listener.
    `${WS}import { answerPings } from "./heartbeat";\nconst wss = new WebSocketServer({ port: 8080, maxPayload: 65_536, verifyClient: verify });\nwss.on("connection", answerPings);`,
    // The check lives in a module named for it.
    `import { upgradeWebSocket } from "@hono/bun";
import { approvedRequest } from "../auth/request-origin";
declare const app: any;
app.get("/ws", upgradeWebSocket((c: any) => (approvedRequest(c.req.raw) ? { onMessage() {} } : {})));`,
    // The ws client is not a server.
    'import WebSocket from "ws";\nexport const c = new WebSocket("wss://api.example");',
    // A local class of the same name is not ws's.
    "class WebSocketServer { constructor(_o: object) {} }\nexport const s = new WebSocketServer({ port: 1 });",
    // Bun: Origin compared before `server.upgrade`.
    `const ALLOWED = new Set(["https://app.example"]);
Bun.serve({
  fetch(req, server) {
    const origin = req.headers.get("origin");
    if (origin !== null && !ALLOWED.has(origin)) return new Response(null, { status: 403 });
    if (server.upgrade(req)) return;
    return new Response("Upgrade required", { status: 426 });
  },
  ${BUN_WS}
});`,
    // A second-parameter `.upgrade()` in a file with no Bun `websocket` handler is something else.
    "export function migrate(db: unknown, migrator: any) {\n  return migrator.upgrade(db);\n}",
    // Hono: a middleware named for the origin check runs before the upgrade.
    `import { upgradeWebSocket } from "@hono/bun";
import { checkOrigin } from "./origin";
declare const app: any;
app.get("/ws", checkOrigin, upgradeWebSocket(() => ({ onMessage() {} })));`,
    // Hono: the createEvents callback reads the header.
    `import { upgradeWebSocket } from "@hono/cloudflare-workers";
declare const app: any;
declare const allowed: Set<string>;
app.get("/ws", upgradeWebSocket((c: any) => {
  if (!allowed.has(c.req.header("Origin"))) throw new Error("forbidden");
  return { onMessage() {} };
}));`,
    // The header read by a computed key, and by Express's `req.get`.
    `${WS}declare const server: any;
const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 });${PING}
server.on("upgrade", (req: any, socket: any, head: any) => {
  if (req.headers["origin"] !== "https://app.example" || req.get("Origin") === undefined) return socket.destroy();
  wss.handleUpgrade(req, socket, head, () => {});
});`,
    // Workers: Origin checked before the pair is made.
    `export default {
  async fetch(request: Request) {
    if (request.headers.get("Origin") !== "https://app.example") return new Response(null, { status: 403 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    return new Response(null, { status: 101, webSocket: client });
  },
};`,
    // Durable Objects: the Worker in front validates the request; the class only accepts.
    `import { DurableObject } from "cloudflare:workers";
export class Room extends DurableObject {
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ joinedAt: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }
}`,
    // Hibernation: the class rebuilds its map from the runtime's sockets.
    `import { DurableObject } from "cloudflare:workers";
export class Room extends DurableObject {
  sessions = new Map<WebSocket, unknown>();
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    for (const ws of this.ctx.getWebSockets()) this.sessions.set(ws, ws.deserializeAttachment());
  }
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.sessions.set(server, {});
    return new Response(null, { status: 101, webSocket: client });
  }
}`,
    // Logging the accepted socket is not storing it.
    `import { DurableObject } from "cloudflare:workers";
export class Room extends DurableObject {
  log = console;
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.log.info(server);
    return new Response(null, { status: 101, webSocket: client });
  }
}`,
    // Without hibernation (`accept()`), the object stays in memory while sockets are open.
    `import { DurableObject } from "cloudflare:workers";
export class Room extends DurableObject {
  sessions = new Set<WebSocket>();
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.sessions.add(server);
    return new Response(null, { status: 101, webSocket: client });
  }
}`,
  ],
  invalid: [
    {
      // The page's own origin and a Vary header are not the request's Origin.
      code: `Bun.serve({
  fetch(req, server) {
    const url = new URL(req.url);
    console.log(url.origin, new URL(req.url).origin, location.origin, self.location.origin);
    if (server.upgrade(req, { headers: { Vary: "Origin" } })) return;
    return new Response("Upgrade required", { status: 426, headers: { "Access-Control-Allow-Origin": "*" } });
  },
  ${BUN_WS}
});`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `declare const res: any;
export default {
  async fetch(request: Request) {
    res.setHeader("Vary", "Origin");
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    return new Response(null, { status: 101, webSocket: client });
  },
};`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `${WS}const wss = new WebSocketServer({ port: 8080, verifyClient: verify });${PING}`,
      errors: [{ messageId: "unboundedPayload" }],
    },
    {
      code: `${WS}const anyone = () => true;\nconst wss = new WebSocketServer({ port: 8080, maxPayload: 65_536, verifyClient: anyone });${PING}`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `${WS}const wss = new WebSocketServer({ port: 8080, maxPayload: 65_536 });${PING}`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `${WS}const wss = new WebSocketServer({ port: 8080, maxPayload: 65_536, verifyClient: verify });`,
      errors: [{ messageId: "noHeartbeat" }],
    },
    {
      // `mapping` is not a ping.
      code: `${WS}declare function mapping(s: unknown): void;\nconst wss = new WebSocketServer({ port: 8080, maxPayload: 65_536, verifyClient: verify });\nmapping(wss);`,
      errors: [{ messageId: "noHeartbeat" }],
    },
    {
      code: `import WebSocket from "ws";\ndeclare const server: any;\nconst wss = new WebSocket.Server({ server, maxPayload: 1024 });${PING}`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `const { WebSocketServer: Wss } = require("ws");\nconst opts = { port: 8080 };\nconst wss = new Wss(opts);${PING}`,
      errors: [{ messageId: "unboundedPayload" }, { messageId: "originNotChecked" }],
    },
    {
      // noServer: the upgrade handler authenticates but never compares Origin.
      code: `${WS}declare const server: any;\ndeclare function authenticate(req: unknown): boolean;
const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
server.on("upgrade", (req: any, socket: any, head: any) => {
  if (!authenticate(req)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, () => {});
});${PING}`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      // `originalUrl` is the request path, not the Origin header.
      code: `${WS}declare const server: any;\ndeclare function route(url: string): boolean;
const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
server.on("upgrade", (req: any, socket: any, head: any) => {
  const originalUrl = req.url;
  if (route(originalUrl)) wss.handleUpgrade(req, socket, head, () => {});
});${PING}`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `Bun.serve({\n  fetch(req, server) {\n    if (server.upgrade(req)) return;\n    return new Response("no");\n  },\n  ${BUN_WS}\n});`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      // The server bound by `Bun.serve`, used from a closure.
      code: `const server = Bun.serve({\n  fetch(req) {\n    return server.upgrade(req) ? undefined : new Response("no");\n  },\n  ${BUN_WS}\n});`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      // CORS sets response headers and Hono's csrf() skips GET, so neither stops a cross-site upgrade.
      code: `import { upgradeWebSocket } from "@hono/bun";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
declare const app: any;
declare const allowedOrigins: string[];
app.use(cors({ origin: allowedOrigins, credentials: true }), csrf());
app.get("/ws", upgradeWebSocket(() => ({ onMessage() {} })));`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `import { upgradeWebSocket as ws } from "@hono/cloudflare-workers";\ndeclare const app: any;\napp.get("/ws", ws(() => ({})));`,
      errors: [{ messageId: "originNotChecked" }],
    },
    // Every adapter that has one, now and in Hono 4.
    ...["@hono/node-server", "@hono/deno", "hono/deno"].map((adapter) => ({
      code: `import { upgradeWebSocket } from "${adapter}";\nimport { Hono } from "hono";\nexport const routes = new Hono().get("/ws", upgradeWebSocket(() => ({ onMessage() {} })));`,
      errors: [{ messageId: "originNotChecked" }],
    })),
    {
      // @hono/node-ws runs ws with its defaults: no pings, and no Origin check of its own.
      code: `import { createNodeWebSocket } from "@hono/node-ws";
declare const app: any;
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
app.get("/ws", upgradeWebSocket(() => ({ onMessage() {} })));
export { injectWebSocket };`,
      errors: [{ messageId: "noHeartbeat" }, { messageId: "originNotChecked" }],
    },
    {
      code: `export default {
  async fetch(request: Request) {
    if (request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    return new Response(null, { status: 101, webSocket: client });
  },
};`,
      errors: [{ messageId: "originNotChecked" }],
    },
    {
      code: `import { DurableObject } from "cloudflare:workers";
export class Room extends DurableObject {
  sessions = new Map<WebSocket, { name: string }>();
  async fetch(request: Request) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.sessions.set(server, { name: new URL(request.url).searchParams.get("name") ?? "" });
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws: WebSocket, message: string) {
    for (const peer of this.sessions.keys()) if (peer !== ws) peer.send(message);
  }
  async webSocketClose(ws: WebSocket) {
    if (this.sessions.has(ws)) this.sessions.delete(ws);
  }
}`,
      errors: [{ messageId: "hibernationStateInMemory", data: { field: "sessions" } }],
    },
    {
      // Written through a helper, read in the handler hibernation wakes: `get(ws)` is undefined after a sleep.
      code: `import { DurableObject } from "cloudflare:workers";
export class Relay extends DurableObject {
  sessions = new Map<WebSocket, { ready: boolean }>();
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.bind(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  private bind(ws: WebSocket) {
    this.sessions.set(ws, { ready: false });
  }
  webSocketMessage(ws: WebSocket) {
    const session = this.sessions.get(ws);
    if (session) session.ready = true;
  }
}`,
      errors: [{ messageId: "hibernationStateInMemory", data: { field: "sessions" } }],
    },
  ],
});
