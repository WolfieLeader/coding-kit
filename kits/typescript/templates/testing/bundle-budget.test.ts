import { describe, expect, it } from "vitest";

import {
  assetBudgetProblem,
  releaseHashProblem,
  staticClosure,
  eventualClosure,
  vendorProblem,
  routeBudgetProblem,
  firstLoadBudgetProblem,
  firstPartyChunkCycleProblem,
} from "./bundle-budget.ts";

describe("bundle-budget", () => {
  it("fails on first-party chunk import cycles and allows upstream-only cycles", () => {
    const firstParty = {
      code: "INEFFECTIVE_CHUNK_OPTIMIZATION",
      message: [
        "`avoidRedundantChunkLoads` cannot fold modules into the chunks that already load them: 2 cycle(s).",
        "  Cycle 1:",
        "    src/dom/browser.ts imports src/dom/device.ts",
        "    src/features/desktop.ts imports src/dom/browser.ts",
        "  Cycle 2:",
        "    ../../packages/codes/src/index.ts re-exports from ../../packages/codes/src/reserved.ts",
      ].join("\n"),
    };

    const upstreamOnly = {
      code: "INEFFECTIVE_CHUNK_OPTIMIZATION",
      message: [
        "  Cycle 1:",
        "    ../../node_modules/pkg/a.js imports ../../node_modules/pkg/b.js",
        "  Cycle 2:",
        "    src/ui/dialog.tsx re-exports from ../../node_modules/motion/index.mjs",
      ].join("\n"),
    };

    const problem = firstPartyChunkCycleProblem(firstParty);
    expect(problem).toContain("src/dom/browser.ts imports src/dom/device.ts");
    expect(problem).toContain("../../packages/codes/src/index.ts re-exports from ../../packages/codes/src/reserved.ts");
    expect(firstPartyChunkCycleProblem(upstreamOnly)).toBeUndefined();
    expect(firstPartyChunkCycleProblem({ code: "OTHER", message: firstParty.message })).toBeUndefined();
  });

  // The format of Rolldown 1.6.0:
  // https://github.com/rolldown/rolldown/blob/v1.6.0/crates/rolldown_error/src/build_diagnostic/events/ineffective_chunk_optimization.rs
  it("reads an edge that nothing uses, and says so", () => {
    const problem = firstPartyChunkCycleProblem({
      code: "INEFFECTIVE_CHUNK_OPTIMIZATION",
      message: [
        "`avoidRedundantChunkLoads` cannot fold modules into the chunks that already load them: the chunk graph it plans on has 1 import cycle(s) before any fold.",
        "  Cycle 1:",
        "    src/ui/index.ts re-exports from src/ui/dialog.tsx, and nothing uses that re-export",
        "    src/ui/dialog.tsx re-exports from src/ui/index.ts, and nothing uses that re-export",
      ].join("\n"),
    });
    expect(problem).toContain(
      "src/ui/index.ts re-exports from src/ui/dialog.tsx, and nothing uses that re-export; src/ui/dialog.tsx re-exports from src/ui/index.ts",
    );
  });

  it("allows a cycle that goes through a dependency, also when one of its edges is first-party", () => {
    const mixed = [
      "  Cycle 1:",
      "    src/ui/sheet.tsx imports src/ui/motion.tsx",
      "    src/ui/motion.tsx imports ../../node_modules/motion/index.mjs",
      "    ../../node_modules/motion/index.mjs re-exports from ../../node_modules/motion/dom.mjs",
      "    ../../node_modules/motion/dom.mjs imports ../../node_modules/motion/index.mjs",
    ];
    const own = ["  Cycle 2:", "    src/a.ts imports src/b.ts", "    src/b.ts imports src/a.ts", "  ... and 3 more"];
    const read = (lines: readonly string[]): string | undefined =>
      firstPartyChunkCycleProblem({ code: "INEFFECTIVE_CHUNK_OPTIMIZATION", message: lines.join("\n") });

    expect(read(mixed)).toBeUndefined();
    // The cycle after it is judged by its own edges.
    const problem = read([...mixed, ...own]);
    expect(problem).toContain("src/a.ts imports src/b.ts; src/b.ts imports src/a.ts.");
    expect(problem).not.toContain("src/ui/sheet.tsx");
  });

  // Rolldown names 5 cycles and counts the rest: `MAX_CYCLES` in the file above.
  it("fails when a cycle that Rolldown doesn't name can be first-party", () => {
    const upstream = Array.from({ length: 5 }, (_, i) => [
      `  Cycle ${String(i + 1)}:`,
      `    node_modules/pkg/${String(i)}.js imports node_modules/pkg/index.js`,
      `    node_modules/pkg/index.js imports node_modules/pkg/${String(i)}.js`,
    ]).flat();
    const read = (lines: readonly string[]): string | undefined =>
      firstPartyChunkCycleProblem({ code: "INEFFECTIVE_CHUNK_OPTIMIZATION", message: lines.join("\n") });

    expect(read(upstream)).toBeUndefined();
    expect(read([...upstream, "  ... and 1 more"])).toContain("doesn't name 1 more import cycle");
    const own = ["  Cycle 1:", "    src/a.ts imports src/b.ts", "    src/b.ts imports src/a.ts"];
    const both = read([...own, ...upstream.slice(3), "  ... and 12 more"]);
    expect(both).toContain("src/a.ts imports src/b.ts; src/b.ts imports src/a.ts.");
    expect(both).toContain("doesn't name 12 more import cycles");
  });

  it("fails when there is no entry chunk to measure", async () => {
    const lazy = { fileName: "assets/lazy.js", isEntry: false, imports: [], code: "export {};" };
    await expect(firstLoadBudgetProblem([], 500)).resolves.toContain("No entry chunk among the 0 chunks");
    await expect(firstLoadBudgetProblem([lazy], 500)).resolves.toContain("No entry chunk among the 1 chunks");
  });

  it("fails when an entry static closure exceeds the gzip budget and passes under budget", async () => {
    // High-entropy string that does not collapse to a few bytes under gzip.
    const heavyCode = Array.from({ length: 400 }, (_, i) => `export const v${String(i)} = "${String(i * 7919)}";`).join(
      "\n",
    );
    const chunks = [
      {
        fileName: "assets/entry.js",
        isEntry: true,
        imports: ["assets/shared.js"],
        code: "import './shared.js';",
      },
      { fileName: "assets/shared.js", isEntry: false, imports: [], code: heavyCode },
      { fileName: "assets/lazy.js", isEntry: false, imports: [], code: heavyCode.repeat(4) },
    ];

    const over = await firstLoadBudgetProblem(chunks, 500);
    expect(over).toContain("assets/entry.js loads 2 chunks");
    expect(over).toContain("assets/shared.js");

    const ok = await firstLoadBudgetProblem(chunks, 50_000);
    expect(ok).toBeUndefined();
  });
});

describe("images and fonts", () => {
  const assets = [
    { fileName: "assets/hero-Ab12.AVIF", source: new Uint8Array(300) },
    { fileName: "assets/logo.svg", source: "<svg>é</svg>" },
    { fileName: "assets/inter.woff2", source: new Uint8Array(100) },
    { fileName: "assets/app.css", source: "x".repeat(9000) },
  ];

  it("measures each kind by its own budget, in bytes", () => {
    expect(assetBudgetProblem(assets, { images: 313, fonts: 100 })).toBeUndefined();
    expect(assetBudgetProblem(assets, { images: 312 })).toBe(
      "The images have 313 B, over the 312 B budget. Largest: assets/hero-Ab12.AVIF (300 B), assets/logo.svg (13 B).",
    );
    expect(assetBudgetProblem(assets, { images: 313, fonts: 99 })).toContain("The fonts have 100 B");
  });

  it("measures only what has a budget, and fails when that finds no file", () => {
    expect(assetBudgetProblem(assets, {})).toBeUndefined();
    expect(assetBudgetProblem(assets.slice(0, 2), { images: 313 })).toBeUndefined();
    expect(assetBudgetProblem(assets.slice(0, 2), { fonts: 100 })).toContain("No fonts among the 2 assets");
  });
});

describe("two builds with two release IDs", () => {
  const chunk = (fileName: string, code: string, isEntry = false) => ({ fileName, code, isEntry, imports: [] });
  const first = [
    chunk("entry-A.js", "release 1", true),
    chunk("orders-X.js", "orders"),
    chunk("vendor-Y.js", "vendor"),
  ];
  const entry = chunk("entry-B.js", "release 2", true);

  it("lets the entry alone change", () => {
    expect(releaseHashProblem(first, [entry, ...first.slice(1)])).toBeUndefined();
  });

  it("names a chunk with a new hash, and one with new code under its old name", () => {
    const renamed = releaseHashProblem(first, [
      entry,
      chunk("orders-Z.js", "orders 2"),
      chunk("vendor-Y.js", "vendor"),
    ]);
    expect(renamed).toContain("changes chunks besides the entry (1): orders-X.js.");
    const stale = releaseHashProblem(first, [entry, chunk("orders-X.js", "orders"), chunk("vendor-Y.js", "vendor 2")]);
    expect(stale).toContain("changes chunks besides the entry (1): vendor-Y.js.");
  });

  it("fails when the two builds are one build", () => {
    expect(releaseHashProblem(first, first)).toContain("The two builds are the same, so nothing was compared");
  });

  it("fails when a build has no entry chunk", () => {
    expect(releaseHashProblem(first.slice(0, 1), [])).toContain("The second build has no entry chunk");
    expect(releaseHashProblem(first, first.slice(1))).toContain("The second build has no entry chunk");
    expect(releaseHashProblem([], first)).toContain("The first build has no entry chunk");
  });
});

describe("split routes", () => {
  const chunk = (
    fileName: string,
    imports: string[] = [],
    dynamicImports: string[] = [],
    moduleIds: string[] = [],
  ) => ({
    fileName,
    imports,
    dynamicImports,
    moduleIds,
    isEntry: fileName === "entry",
    facadeModuleId: "/src/" + fileName,
    code: "x",
  });
  const entry = chunk("entry", ["vendor"], ["orders", "users"]);
  const vendor = chunk("vendor", ["shared"], [], ["node_modules/ui/library.js"]);
  const shared = chunk("shared", [], [], ["src/icon.svg?url", "src/icon.svg?x&transform-only"]);
  const orders = chunk("orders", ["shared", "entry"], ["details"]);
  const details = chunk("details", ["vendor"], ["orders"]);
  const built = [entry, vendor, shared, orders, details, chunk("users")];
  const chunks = new Map(built.map((item) => [item.fileName, item]));
  it("counts shared chunks once and follows lazy edges without walking into sibling routes", () => {
    const first = staticClosure([entry, orders], chunks);
    expect(first.map((c) => c.fileName).toSorted()).toStrictEqual(["entry", "orders", "shared", "vendor"]);
    const eventual = eventualClosure([orders], chunks, new Set(["entry", "shared", "vendor"]));
    expect(eventual.map((c) => c.fileName).toSorted()).toStrictEqual([
      "details",
      "entry",
      "orders",
      "shared",
      "vendor",
    ]);
  });
  it("proves vendor isolation through transitive edges, ignoring only asset references", () => {
    const check = (items: typeof built) => vendorProblem(items, /node_modules\/ui\//, /^src\//);
    expect(check(built)).toBeUndefined();
    expect(check(built.filter((c) => c !== vendor))).toContain("No stable");
    expect(
      check(built.map((c) => (c === shared ? { ...shared, moduleIds: ["src/orders.ts?urlBuilder"] } : c))),
    ).toContain("src/orders.ts");
  });
  it("requires all roots and budgets only new second-stage bytes", async () => {
    const budget = { routes: ["orders"], maxGzipBytes: 200, secondStage: { routes: ["details"], maxGzipBytes: 30 } };
    await expect(routeBudgetProblem(built, budget)).resolves.toBeUndefined();
    await expect(routeBudgetProblem(built, { ...budget, routes: ["orders", "gone"] })).resolves.toContain("gone");
    await expect(routeBudgetProblem(built.slice(0, 4), budget)).resolves.toContain("details");
    await expect(routeBudgetProblem(built, { ...budget, maxGzipBytes: 1 })).resolves.toContain("4 chunks");
    const over = await routeBudgetProblem(built, { ...budget, secondStage: { routes: ["details"], maxGzipBytes: 1 } });
    expect(over).toMatch(/second stage.*1 chunk.*Largest: details/);
  });
});
