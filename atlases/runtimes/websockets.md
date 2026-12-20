# WebSockets

How the WebSocket servers on Node (`ws`, `@hono/node-ws`, Effect), Bun 1.5, Cloudflare Workers and Durable Objects, and the browser `WebSocket` client behave by default: message size, `Origin`, authentication at the upgrade, idle connections, backpressure and compression. Checked on 2026-12-20.

This page does not repeat [built-ins.md](built-ins.md), which lists which runtime has a WebSocket server built in.

## Snapshot

- Date: 2026-12-20. Versions read with `npm view <pkg> version` on 2026-12-20.
- Read from the npm tarballs (`npm pack`): `ws` 8.23.4, `@hono/node-ws` 1.3.2, `hono` 5.0.3, `@hono/bun` 1.0.2, `@hono/cloudflare-workers` 1.0.1, `effect` 4.2.1, `@effect/platform-node` 4.2.1, `@effect/platform-bun` 4.2.1, `bun-types` 1.5.0 (with its `docs/`), `@cloudflare/workers-types` 5.20261217.1.
- Docs read: `websockets/ws` `doc/ws.md` at tag `8.23.4`; Bun `docs/runtime/http/websockets.mdx` and `packages/bun-types/serve.d.ts` at tag `bun-v1.5.0`; developers.cloudflare.com pages fetched as Markdown on 2026-12-20; MDN; the OWASP WebSocket Security Cheat Sheet on `master` on 2026-12-20.

## Method

- Read the installed code of each package; citations are `package/path:line`.
- Nothing was run against a live server. The defaults below are what the code and docs say.
- [Public code](#public-code) ran one lint rule over 38 files from public GitHub repositories, found with `gh search code`.

## Servers

| | `ws` 8.23.4 | `@hono/node-ws` 1.3.2 | Bun 1.5 `Bun.serve` | Workers `WebSocketPair` | Durable Objects, hibernation |
| --- | --- | --- | --- | --- | --- |
| Largest message | 100 MiB (`maxPayload`, `lib/websocket-server.js:76`); the whole message is buffered before `message` fires (`lib/receiver.js:605-639`) | 100 MiB: it makes `new WebSocketServer({ noServer: true })` and takes no ws options (`dist/index.mjs:60`) | 16 MB (`maxPayloadLength`), checked after decompression; larger closes with `1009` ([websockets.mdx L404](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L404), `serve.d.ts:520-529`) | 32 MiB, fixed; larger closes with `1009` ([WebSockets](https://developers.cloudflare.com/workers/runtime-apis/websockets/)) | 32 MiB, as Workers |
| `Origin` checked | No. Without `verifyClient` "the handshake is automatically accepted" ([ws.md L130](https://github.com/websockets/ws/blob/8.23.4/doc/ws.md?plain=1#L130)); `verifyClient` defaults to `null` (`lib/websocket-server.js:83`) | No. It runs the Hono app for the upgrade request and upgrades if the route called `upgradeWebSocket` (`dist/index.mjs:116-136`) | No. The docs say to "Check the `Origin` header against an allowlist before calling `server.upgrade()`" ([websockets.mdx L202](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L202)) | No | No |
| Auth at the upgrade | `verifyClient(info)`, where `info.origin` is the `Origin` header (`lib/websocket-server.js:333-360`); its use "is discouraged", in favour of the HTTP server's `'upgrade'` event with `noServer: true` ([ws.md L111-L128](https://github.com/websockets/ws/blob/8.23.4/doc/ws.md?plain=1#L111-L128)) | Hono middleware before `upgradeWebSocket`, or the `createEvents(c)` callback | In `fetch` before `server.upgrade(req, { data })`; `data` is attached to the socket | In `fetch` before the pair is made | "Validate requests in a Worker to avoid billing for invalid requests against a Durable Object" ([Use WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)) |
| Idle connections | No idle timeout and no pings; it answers pings (`autoPong: true`, `lib/websocket-server.js:73`). The README's heartbeat pings every 30 s and calls `terminate()` on peers that missed a pong (README "How to detect and close broken connections?") | As `ws`: no pings in `dist/index.mjs` | Closes after 120 s idle, and pings shortly before (`idleTimeout`, `sendPings: true`); `idleTimeout: 0` turns off both ([websockets.mdx L391-L402](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L391-L402)) | Not documented on the WebSockets page | The runtime answers ping frames without waking the object ([Use WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), "Automatic ping/pong handling") |
| Backpressure | No option caps what `send()` queues (`lib/websocket-server.js:71-86`); `bufferedAmount` reports it ([ws.md](https://github.com/websockets/ws/blob/8.23.4/doc/ws.md#websocketbufferedamount)) | As `ws` | `send()` returns `-1` under backpressure and `0` when it drops the message past `backpressureLimit`, 16 MB by default; `closeOnBackpressureLimit: false` (`serve.d.ts:531-547`, [websockets.mdx L321-L328](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L321-L328)) | Not documented | Not documented |
| Compression | Off on the server, on in the ws client (`perMessageDeflate`, `lib/websocket-server.js:79`, `lib/websocket.js:702`) | Off, as `ws` | Off (`perMessageDeflate`, `serve.d.ts:577-584`) | Not documented | Not documented |
| Memory between messages | The process | The process | The process | The request | Cleared by hibernation: "In-memory state is reset" and the constructor runs again while clients stay connected; `serializeAttachment()` keeps per-socket state ([Use WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)) |

## Hono

- `upgradeWebSocket` in `hono/ws` (`dist/helper/websocket/index.js:27-45`), `@hono/bun` (`dist/websocket.js:36-44`) and `@hono/cloudflare-workers` (`dist/websocket.js:3-28`) reads no `Origin` header.
- `csrf()` skips `GET`, `HEAD` and `OPTIONS` (`hono/dist/middleware/csrf/index.js:10,35`). A WebSocket handshake is a `GET`, so `csrf()` does not cover it.
- `cors()` sets response headers. "The same-origin policy doesn't apply to WebSocket handshakes" ([websockets.mdx L202](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L202)).

## Effect 4.2

- `effect/socket` holds the `Socket` service and the WebSocket client (`effect/dist/socket/Socket.js:491`). A server upgrade is `HttpServerRequest.upgrade` or `upgradeWith` inside a handler (`effect/dist/http/HttpServerRequest.d.ts:68-90`); it reads no `Origin` header.
- `NodeHttpServer` passes its `websocket` options to a `ws` `WebSocketServer` with `noServer: true` (`@effect/platform-node/dist/NodeHttpServer.js:175-182`), so `maxPayload` is 100 MiB unless set. Inbound bytes waiting for a reader pause the connection at `highWaterMark`, 64 KiB by default (`NodeHttpServer.d.ts:63-64`).
- `BunHttpServer` spreads its `websocket` options into `Bun.serve` (`@effect/platform-bun/dist/BunHttpServer.js:111`). "Inbound buffering is unbounded by default"; `highWaterMark` closes the connection with `1008` past the limit (`BunHttpServer.d.ts:62-78`).

## Browser client

- The browser sets `Origin` on the handshake, and page code cannot change it ([OWASP L85](https://github.com/OWASP/CheatSheetSeries/blob/fdd74a30ff147436f218df84778651cad6b8d9a4/cheatsheets/WebSocket_Security_Cheat_Sheet.md)). Cookies for the server's site go with the handshake, subject to `SameSite` ([websockets.mdx L202](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L202)).
- `bufferedAmount` "does not reset to zero when the connection is closed; if you keep calling `send()`, this will continue to climb" ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/bufferedAmount)).
- The constructor accepts `ws`, `wss`, `http` and `https` URLs ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/WebSocket)). Node 26 has the same client as a stable global ([built-ins.md](built-ins.md#built-ins)).

## Guidance

From the [OWASP WebSocket Security Cheat Sheet](https://github.com/OWASP/CheatSheetSeries/blob/fdd74a30ff147436f218df84778651cad6b8d9a4/cheatsheets/WebSocket_Security_Cheat_Sheet.md) and [CWE-1385](https://cwe.mitre.org/data/definitions/1385.html):

- "Validate the `Origin` header on every handshake. Always use an explicit allowlist of trusted origins" (L85). For `ws`, check it "in the HTTP server's `upgrade` event before calling `handleUpgrade`" (L87).
- Message size limits, "typically 64KB or less" (L148, L208).
- Idle timeouts and "heartbeat monitoring with ping/pong frames to detect and clean up dead connections" (L210).
- "Never use unencrypted `ws://` connections in production" (L26).
- CWE-1385 is Missing Origin Validation in WebSockets. The cheat sheet cites a 2023 Gitpod advisory where "Insufficient origin validation allowed full account takeover" (L17).

## Public code

`coding-kit/websocket-server-security` run with `oxlint` on 38 TypeScript files from public GitHub repositories that make a WebSocket server, on 2026-12-20:

| Count | Finding |
| ---: | --- |
| 52 | Findings, in 25 of the 38 files |
| 17 | Upgrades in a file that never reads `Origin`; 5 of them in adapters, frameworks or a proxy, where the calling app makes the decision |
| 14 | `ws` servers without `maxPayload` |
| 20 | `ws` servers with no ping or heartbeat in the file |
| 1 | A Durable Object that keeps hibernatable sockets in a `Map` and reads it in `webSocketMessage` without `getWebSockets()` |

Five Durable Object files that keep sockets in a `Map` rebuild it from `getWebSockets()` in the constructor or use `getWebSockets()` for broadcast.

## Not checked

- Behaviour under load: no server here was run.
- Idle timeouts, backpressure and compression on hosted Workers, which the WebSockets page does not document.
- WebSocket libraries other than those above (Socket.IO, uWebSockets.js, `@fastify/websocket`).
- How often token authentication in the URL or first message, rather than cookies, makes a missing `Origin` check harmless; the public code above was not classified by auth method.
