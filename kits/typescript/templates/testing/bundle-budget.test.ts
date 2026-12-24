import { describe, expect, it } from "vitest";

import { firstLoadBudgetProblem, firstPartyChunkCycleProblem } from "./bundle-budget.ts";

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
