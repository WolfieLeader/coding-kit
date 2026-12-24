import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { tanstackQueryDefaults } from "../../templates/setups/tanstack-start.ts";

const setups = join(import.meta.dirname, "../../templates/setups");

describe("the TanStack Start setup", () => {
  // `@vitejs/plugin-react` 6.0 took out its `babel` option and ignores one, so the compiler ran on nothing:
  // https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/CHANGELOG.md#600-2026-03-12
  it("turns on the React Compiler with an option that the plugin still has", () => {
    const text = readFileSync(join(setups, "tanstack-start.ts"), "utf8");
    expect(text).toContain("react({ compiler: true })");
    expect(text).toContain("oxc-transform-react");
    expect(text).not.toMatch(/babel\s*:|babel-plugin-react-compiler/);
    // The peer range of 6.1 to 6.3 ends before `oxc-transform-react` 0.164.0.
    expect(text).toContain("`@vitejs/plugin-react` 6.4 or later");
  });

  describe("tanstackQueryDefaults", () => {
    const { queries } = tanstackQueryDefaults;
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    // A page waits for each try and the pause before it: two of them held the answer back for three seconds.
    it("never retries on the server", () => {
      expect(globalThis).not.toHaveProperty("window");
      expect(queries.retry(0, new Error("down"))).toBe(false);
    });

    it("retries in the browser twice, and never a 4xx", () => {
      vi.stubGlobal("window", {});
      const tries = [0, 1, 2].map((failures) => queries.retry(failures, new Error("down")));
      expect(tries).toStrictEqual([true, true, false]);
      expect(queries.retry(0, { status: 503 })).toBe(true);
      expect(queries.retry(0, { status: 404 })).toBe(false);
    });

    // Query's own default is five minutes in the browser and `Infinity` on the server. A number sets both, and on the
    // server each query then starts a timer that keeps its answer in memory.
    it("leaves the garbage collection to Query", () => {
      expect(queries).not.toHaveProperty("gcTime");
    });
  });
});
