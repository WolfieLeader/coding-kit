import { describe, expect, it } from "vitest";

import {
  defineCodingKitConfig,
  defineVitePlusCodingKit,
  domainPurity,
  oxfmtConfig,
  override,
} from "../src/vite-plus.ts";

/** Where a value holds what `isShareable` of `vite-plus` 1.12.0 refuses: anything that JSON can't give back as it was. */
function notShareable(value: unknown, at = "config"): string[] {
  if (value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)) return [];
  if (typeof value !== "object") return [`${at}: ${typeof value}`];
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== (Array.isArray(value) ? Array.prototype : Object.prototype)) return [`${at}: a class`];
  return Reflect.ownKeys(value).flatMap((key) => {
    if (Array.isArray(value) && key === "length") return [];
    if (typeof key === "symbol") return [`${at}: ${String(key)}`];
    return notShareable(Reflect.get(value, key), `${at}.${key}`);
  });
}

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

    expect(combined.lint).toStrictEqual(defineCodingKitConfig({ ...stack, typeCheck: true }));
    expect(combined.fmt).toStrictEqual(oxfmtConfig());
  });

  it("type-checks in `vp check`, unless the project runs the compiler by itself", () => {
    const stack = { runtime: ["node"], style: "plain" } as const;
    expect(defineVitePlusCodingKit({ lint: stack }).lint.options).toMatchObject({ typeAware: true, typeCheck: true });
    expect(defineVitePlusCodingKit({ lint: { ...stack, typeCheck: false } }).lint.options?.typeCheck).toBe(false);
  });

  it("builds a config that `vp check` can keep in its snapshot, and reads vite.config.ts once", () => {
    const reason = "Build scripts print status lines to stdout.";
    const files = ["scripts/**/*.ts"];
    const config = defineVitePlusCodingKit({
      lint: {
        runtime: ["node"],
        style: "plain",
        paths: { config: ["src/config.ts"], dom: ["src/dom.ts"], scripts: ["tools/**"] },
        overrides: [
          override({ files, rules: { "eslint/no-console": "off" }, reason }),
          domainPurity({ files: ["src/domain/**"] }),
        ],
        packages: {
          "apps/web": {
            runtime: ["browser"],
            frontend: "react",
            overrides: [override({ files: ["src/log.ts"], rules: { "eslint/no-console": "off" }, reason })],
          },
        },
      },
    });
    expect(config.lint.overrides?.length).toBeGreaterThan(5);
    expect(notShareable(config)).toStrictEqual([]);
  });
});
