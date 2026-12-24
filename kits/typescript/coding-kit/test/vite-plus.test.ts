import { describe, expect, it } from "vitest";

import { defineCodingKitConfig, defineVitePlusCodingKit, oxfmtConfig, override } from "../src/vite-plus.ts";

describe("coding-kit/vite-plus", () => {
  it("builds managed lint and fmt blocks ready for Vite+ vite.config.ts", () => {
    const config = defineVitePlusCodingKit({
      lint: {
        runtime: ["node"],
        style: "plain",
        overrides: [
          override({
            files: ["scripts/**/*.ts"],
            rules: { "eslint/no-console": "off" },
            reason: "Build scripts print status lines to stdout.",
          }),
        ],
      },
      fmt: {
        tailwindStylesheet: "src/app.css",
        ignorePatterns: ["src/generated/**"],
      },
    });

    expect(config.lint.settings).toMatchObject({
      "coding-kit": { managed: true },
    });
    expect(config.fmt.printWidth).toBe(120);
    expect(config.fmt.sortTailwindcss).toStrictEqual({ stylesheet: "./src/app.css" });
    expect(config.fmt.ignorePatterns).toContain("src/generated/**");
    expect(config.lint.overrides?.length).toBeGreaterThan(0);
  });

  it("matches standalone defineCodingKitConfig and oxfmtConfig defaults", () => {
    const stack = { runtime: ["cloudflare-workers"], style: "effect", server: "hono" } as const;
    const combined = defineVitePlusCodingKit({ lint: stack });

    expect(combined.lint).toStrictEqual(defineCodingKitConfig(stack));
    expect(combined.fmt).toStrictEqual(oxfmtConfig());
  });
});
