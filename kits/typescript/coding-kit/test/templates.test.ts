import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const setups = join(import.meta.dirname, "../../templates/setups");

describe("the TanStack Start setup", () => {
  // `@vitejs/plugin-react` 6.0 took out its `babel` option and ignores one, so the compiler ran on nothing:
  // https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/CHANGELOG.md#600-2026-03-12
  it("turns on the React Compiler with an option that the plugin still has", () => {
    const text = readFileSync(join(setups, "tanstack-start.ts"), "utf8");
    expect(text).toContain("react({ compiler: true })");
    expect(text).toContain("oxc-transform-react");
    expect(text).not.toMatch(/babel\s*:|babel-plugin-react-compiler/);
  });
});
