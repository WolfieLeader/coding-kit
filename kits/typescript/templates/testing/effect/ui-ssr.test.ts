// @vitest-environment happy-dom
import { Effect, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { ssr } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { describe, expect, it } from "vitest";

/**
 * Copy-and-adapt server-rendering test for an `effect/ui` page.
 *
 * In production a hydration mismatch is silent: the client builds the rest of
 * the instance fresh and carries on. `ssr` renders on the server, hydrates the
 * HTML in a fresh document and fails with `SsrError` when the two disagree,
 * such as a view that renders other nodes on the client (a clock, locale or
 * `window` read in `view`), a Model or head that drifts, a query entry that
 * doesn't round-trip, or a crash on either side. A passing call is the main
 * assertion. Replace `Page` and its props with your root component; for a
 * routed app pass `Router.props(AppRoute)` and provide `Router.memory`.
 *
 * Keep one element around the view's content, as `h.main` does here: before
 * effect 4.2.2, `ssr` misses a change to the view's top-level element itself
 * (https://github.com/Effect-TS/effect/issues/12068).
 */

const Page = Html.component({
  name: "Page",
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ($) => [Head.title($.props.title)],
  view: (h) => h.main.children(h.h1.children(h.props.title), h.p.children("Rendered on the server.")),
});

// `ssr` runs on `TestHost`'s scheduler and the test clock.
const SsrTest = Layer.mergeAll(TestHost.layer(), TestClock.layer());

describe("server rendering", () => {
  it("hydrates what the server rendered", async () => {
    const result = await Effect.runPromise(ssr(Page, { title: "Home" }).pipe(Effect.scoped, Effect.provide(SsrTest)));
    expect(result.adopted).toStrictEqual(["/Page"]);
    expect(result.head.title).toBe("Home");
  });
});
