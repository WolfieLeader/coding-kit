import { ByteSize, Effect, Layer } from "effect";
import { HttpIncomingMessage, HttpRouter, HttpServerResponse } from "effect/http";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Copy-and-adapt request body limit test for `effect/http`.
 *
 * `HttpIncomingMessage.MaxBodySize` defaults to `undefined`: with no limit set,
 * a route that reads the body accepts any size. Set it once for the whole app
 * and keep this test so a refactor of the wiring can't drop it silently.
 */

const limit = 1024;

const Routes = HttpRouter.add("POST", "/upload", (request) =>
  Effect.map(request.arrayBuffer, (body) => HttpServerResponse.text(String(body.byteLength))),
);

// `Layer.provideMerge`, not `Layer.provide`: the request fiber reads the limit
// from the app's output context. `Routes.pipe(Layer.provide(...))` compiles and
// does nothing, so every body is read in full.
const App = Routes.pipe(Layer.provideMerge(Layer.succeed(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(limit))));

const { handler, dispose } = HttpRouter.toWebHandler(App, { disableLogger: true });

afterAll(dispose);

const upload = (bytes: number) =>
  handler(new Request("http://localhost/upload", { method: "POST", body: new Uint8Array(bytes) }));

describe("request body limit", () => {
  it("rejects a body one byte over the limit with 413", async () => {
    const response = await upload(limit + 1);
    expect(response.status).toBe(413);
  });

  it("accepts a body exactly at the limit", async () => {
    const response = await upload(limit);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(String(limit));
  });
});
