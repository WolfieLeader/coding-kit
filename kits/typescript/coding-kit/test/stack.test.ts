import { matchesGlob } from "node:path";

import type { OxlintConfig, OxlintOverride } from "oxlint";
import { describe, expect, it } from "vitest";

import {
  checkEffectiveConfig,
  defineCodingKitConfig,
  domainPurity,
  effectPluginConfig,
  override,
} from "../src/oxlint/index.ts";
import type { CodingKitConfigOptions } from "../src/oxlint/types.ts";

interface ImportRule {
  readonly paths?: readonly {
    readonly name: string;
    readonly importNames?: readonly string[];
    readonly message: string;
  }[];
  readonly patterns?: readonly { readonly regex: string; readonly message: string }[];
}

const RULE = "eslint/no-restricted-imports";

/** The module bans, with the bans on some of a module's names from `coding-kit/no-restricted-import-names`. */
function importRule(rules: OxlintConfig["rules"]): ImportRule {
  const value = (rules as Record<string, unknown> | undefined)?.[RULE];
  if (!Array.isArray(value)) throw new Error(`${RULE} is not set`);
  const own = (value[1] ?? {}) as ImportRule;
  const names = (rules as Record<string, unknown> | undefined)?.["coding-kit/no-restricted-import-names"];
  const named = Array.isArray(names) ? (((names[1] ?? {}) as ImportRule).paths ?? []) : [];
  return { ...own, paths: [...(own.paths ?? []), ...named] };
}

function unit(config: OxlintConfig, folder: string): OxlintOverride {
  const found = config.overrides?.find((ov) => ov.files[0] === `${folder}/**`);
  if (found === undefined) throw new Error(`no override for ${folder}`);
  return found;
}

/** The message that bans `name` imported from `specifier`, or undefined when the import is allowed. */
function banOf(rule: ImportRule, specifier: string, name?: string): string | undefined {
  for (const entry of rule.paths ?? []) {
    if (entry.name !== specifier) continue;
    if (entry.importNames === undefined || (name !== undefined && entry.importNames.includes(name))) {
      return entry.message;
    }
  }
  return rule.patterns?.find((pattern) => new RegExp(pattern.regex).test(specifier))?.message;
}

const banned = (rule: ImportRule, specifier: string, name?: string): boolean =>
  banOf(rule, specifier, name) !== undefined;

describe("stack keys", () => {
  it("bans every choice but the picked one, and never the picked one, in every valid combination", () => {
    const runtimes = [["node"], ["cloudflare-workers"], ["browser"], ["universal"], ["bun-compile"]] as const;
    const styles = ["plain", "effect"] as const;
    const frontends = [undefined, "react", "effect-ui", "vue", "svelte"] as const;
    const frameworks = [undefined, "tanstack-start", "nextjs", "astro", "nuxt", "sveltekit"] as const;
    const servers = [undefined, "hono", "effect-server"] as const;
    const schemas = [undefined, "zod", "effect-schema", "valibot", "arktype", "typebox", "none"] as const;
    const kinds = [undefined, "service", "library", "cli"] as const;

    const probes = {
      zod: ["zod/mini", "z"],
      "effect-schema": ["effect", "Schema"],
      valibot: ["valibot", "object"],
      arktype: ["arktype", "type"],
      typebox: ["typebox", "Type"],
      hono: ["hono", "Hono"],
      "effect-server": ["effect/http", "HttpRouter"],
      react: ["react", "useState"],
      "effect-ui": ["effect/ui", "Component"],
      vue: ["vue", "ref"],
      svelte: ["svelte", "onMount"],
    } as const;

    let valid = 0;
    let refused = 0;
    for (const runtime of runtimes)
      for (const style of styles)
        for (const frontend of frontends)
          for (const framework of frameworks)
            for (const server of servers)
              for (const schema of schemas)
                for (const kind of kinds) {
                  const options: CodingKitConfigOptions = {
                    runtime,
                    style,
                    ...(frontend === undefined ? {} : { frontend }),
                    ...(framework === undefined ? {} : { framework }),
                    ...(server === undefined ? {} : { server }),
                    ...(schema === undefined ? {} : { schema }),
                    ...(kind === undefined ? {} : { kind }),
                  };
                  let config: OxlintConfig;
                  try {
                    config = defineCodingKitConfig(options);
                  } catch (error) {
                    expect(String(error), JSON.stringify(options)).toMatch(/^Error: coding-kit: the root config: /);
                    // Only contradictions are refused: every value tried here is a real one.
                    expect(String(error), JSON.stringify(options)).not.toMatch(/is not one of/);
                    refused++;
                    continue;
                  }
                  valid++;
                  const rule = importRule(config.rules);
                  const label = JSON.stringify(options);
                  const effectiveSchema =
                    schema ??
                    (framework !== "astro" &&
                    (server === "effect-server" || frontend === "effect-ui" || style === "effect")
                      ? "effect-schema"
                      : "zod");
                  const effectiveFrontend =
                    frontend ??
                    (framework === "tanstack-start"
                      ? "react"
                      : framework === "nuxt"
                        ? "vue"
                        : framework === "sveltekit"
                          ? "svelte"
                          : undefined);

                  // Under Astro, zod comes from `astro/zod`, and every other zod path is banned.
                  if (framework === "astro") expect(banned(rule, "zod/mini"), `${label} zod/mini`).toBe(true);
                  for (const choice of ["zod", "effect-schema", "valibot", "arktype", "typebox"] as const) {
                    const [specifier, name] =
                      framework === "astro" && choice === "zod" ? (["astro/zod", "z"] as const) : probes[choice];
                    expect(banned(rule, specifier, name), `${label} ${choice}`).toBe(choice !== effectiveSchema);
                  }
                  expect(banned(rule, "effect", "Effect"), `${label} style`).toBe(style === "plain");
                  expect(banned(rule, "express"), `${label} express`).toBe(server !== undefined || kind === "service");
                  if (server !== undefined) {
                    for (const choice of ["hono", "effect-server"] as const) {
                      const [specifier, name] = probes[choice];
                      expect(banned(rule, specifier, name), `${label} ${choice}`).toBe(choice !== server);
                    }
                  }
                  if (effectiveFrontend !== undefined) {
                    const others =
                      effectiveFrontend === "vue" || effectiveFrontend === "svelte" ? (["vue", "svelte"] as const) : [];
                    for (const choice of ["react", "effect-ui", ...others] as const) {
                      const [specifier, name] = probes[choice];
                      expect(banned(rule, specifier, name), `${label} ${choice}`).toBe(choice !== effectiveFrontend);
                    }
                  }
                }
    expect(valid).toBeGreaterThan(500);
    expect(refused).toBeGreaterThan(100);
  });

  it("catches deep imports of a choice that is not picked", () => {
    const zodPackage = importRule(defineCodingKitConfig({ runtime: ["node"], style: "effect", schema: "zod" }).rules);
    expect(banned(zodPackage, "effect/Schema")).toBe(true);
    expect(banned(zodPackage, "effect/SchemaGetter")).toBe(true);
    expect(banned(zodPackage, "effect/schema/SchemaAOTCompiler")).toBe(true);
    expect(banned(zodPackage, "effect", "SchemaTransformation")).toBe(true);
    expect(banned(zodPackage, "effect", "Effect")).toBe(false);

    const honoService = importRule(defineCodingKitConfig({ runtime: ["bun"], style: "effect", server: "hono" }).rules);
    expect(banned(honoService, "effect/http/HttpRouter")).toBe(true);
    expect(banned(honoService, "effect/http-api/HttpApiBuilder")).toBe(true);
    expect(banned(honoService, "@effect/platform-bun/BunHttpServer")).toBe(true);
    expect(banned(honoService, "effect/http", "HttpClient")).toBe(false);
    expect(banned(honoService, "hono/quick")).toBe(true);
    expect(banned(honoService, "hono/cors")).toBe(false);

    const workers = importRule(defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "effect" }).rules);
    expect(banned(workers, "effect/schema/SchemaJITCompiler")).toBe(true);
    expect(banned(workers, "effect/schema", "SchemaJITCompiler")).toBe(true);
    expect(banned(workers, "effect/schema", "SchemaAOTCompiler")).toBe(false);
  });

  it("bans the migration runners that keep a history of their own, and keeps Drizzle's migrator", () => {
    const node = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain" }).rules);
    for (const runner of ["dbmate", "graphile-migrate"]) {
      expect(banned(node, runner), runner).toBe(true);
    }
    for (const kept of [
      "drizzle-orm/migrator",
      "drizzle-orm/node-postgres/migrator",
      "drizzle-orm/postgres/migrator",
    ]) {
      expect(banned(node, kept), kept).toBe(false);
    }
  });

  it("bans each schema library's subpaths, companions and adapters, and the older TypeBox line", () => {
    const zodPackage = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain" }).rules);
    for (const specifier of [
      "arktype/config",
      "@ark/aot",
      "arkregex",
      "@hono/arktype-validator",
      "@valibot/to-json-schema",
      "@hono/valibot-validator",
      "drizzle-valibot",
      "@sinclair/typebox/compiler",
      "typebox/schema",
      "@hono/typebox-validator",
    ]) {
      expect(banned(zodPackage, specifier), specifier).toBe(true);
    }

    const typebox = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain", schema: "typebox" }).rules);
    expect(banned(typebox, "typebox", "Type")).toBe(false);
    expect(banned(typebox, "typebox/schema")).toBe(false);
    expect(banOf(typebox, "@sinclair/typebox")).toMatch(/typebox/);
    expect(banOf(typebox, "typebox/compile")).toMatch(/typebox\/schema/);
    expect(banned(typebox, "zod")).toBe(true);

    const arktype = importRule(defineCodingKitConfig({ runtime: ["node"], style: "effect", schema: "arktype" }).rules);
    expect(banned(arktype, "@ark/aot")).toBe(false);
    expect(banned(arktype, "effect", "Schema")).toBe(true);
    expect(banned(arktype, "effect", "Effect")).toBe(false);
  });

  it("tells a plain package how to write Effect, and keeps the zod/mini rule to zod web apps", () => {
    const plain = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain" }).rules);
    expect(banOf(plain, "effect", "Effect")).toContain('style: "effect"');
    expect(banOf(plain, "@effect/vitest")).toContain('style: "effect"');

    const zodWeb = importRule(defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" }).rules);
    expect(banOf(zodWeb, "zod")).toContain("zod/mini");
    expect(banned(zodWeb, "zod/mini")).toBe(false);

    const zodLibrary = importRule(
      defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react", kind: "library" }).rules,
    );
    expect(banned(zodLibrary, "zod")).toBe(false);

    const none = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain", schema: "none" }).rules);
    expect(banOf(none, "zod")).toContain("paths.schemaBoundary");
    expect(banned(none, "valibot")).toBe(true);
    expect(banned(none, "typebox")).toBe(true);
  });

  it("says what to use instead of an Effect-only answer in plain code", () => {
    const plain = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain", kind: "service" }).rules);
    expect(banOf(plain, "moment")).toContain("Temporal");
    expect(banOf(plain, "moment")).not.toContain("DateTime");
    expect(banOf(plain, "axios")).not.toContain("HttpClient");
    expect(banOf(plain, "winston")).not.toContain("Effect.log");

    const effect = importRule(defineCodingKitConfig({ runtime: ["node"], style: "effect", kind: "service" }).rules);
    expect(banOf(effect, "axios")).toContain("HttpClient");
    expect(banOf(effect, "winston")).toContain("Effect.log");
  });

  it("refuses contradictions when the config loads, naming where", () => {
    const refuse = (options: unknown, message: RegExp): void => {
      expect(() => defineCodingKitConfig(options as CodingKitConfigOptions)).toThrow(message);
    };
    refuse({ runtime: ["node"], style: "plain", server: "effect-server" }, /server "effect-server" .*style "effect"/);
    refuse({ runtime: ["node"], style: "effect", server: "effect-server", schema: "zod" }, /schema "effect-schema"/);
    refuse({ runtime: ["browser"], style: "effect", frontend: "effect-ui", schema: "zod" }, /schema "effect-schema"/);
    refuse({ runtime: ["node"], style: "plain", schema: "effect-schema" }, /style "effect"/);
    refuse(
      { runtime: ["browser"], style: "plain", framework: "tanstack-start", frontend: "effect-ui" },
      /tanstack-start/,
    );
    refuse(
      { runtime: ["node", "browser"], style: "plain", framework: "nextjs", frontend: "effect-ui" },
      /framework "nextjs" renders React/,
    );
    for (const [framework, frontend, renders] of [
      ["nextjs", "vue", "React"],
      ["tanstack-start", "svelte", "React"],
      ["nuxt", "react", "Vue"],
      ["nuxt", "effect-ui", "Vue"],
      ["sveltekit", "react", "Svelte"],
      ["sveltekit", "vue", "Svelte"],
    ] as const) {
      refuse(
        { runtime: ["node", "browser"], style: "plain", framework, frontend },
        new RegExp(`framework "${framework}" renders ${renders}, so it cannot take frontend "${frontend}"`),
      );
    }
    refuse({ runtime: ["node"], style: "plain", framework: "astro", frontend: "effect-ui" }, /astro.*effect-ui/);
    refuse({ runtime: ["node"], style: "effect", framework: "astro", server: "effect-server" }, /astro.*effect-server/);
    refuse({ runtime: ["browser"], style: "plain", framework: "astro" }, /astro.*"node" or "cloudflare-workers"/);
    refuse({ runtime: ["bun"], style: "plain", framework: "astro" }, /astro.*"bun"/);
    refuse({ runtime: ["node"], style: "plain", framework: "astro", schema: "valibot" }, /astro\/zod/);
    refuse({ runtime: ["node"], style: "effect", framework: "astro", schema: "effect-schema" }, /astro\/zod/);
    refuse({ runtime: ["node"], style: "plain", server: "hono", kind: "library" }, /kind "library"/);
    refuse({ runtime: ["browser"], style: "plain", server: "hono" }, /server runtime/);
    refuse({ runtime: [], style: "plain" }, /runtime/);
    refuse({ runtime: ["universal", "node"], style: "plain" }, /universal/);
    refuse({ runtime: ["workers"], style: "plain" }, /"cloudflare-workers"/);
    refuse({ runtime: ["node"] }, /style/);
    refuse({ runtime: ["node"], style: "plain", packages: { "../x": { runtime: ["node"] } } }, /packages\["\.\.\/x"\]/);
    refuse({ runtime: ["node"], style: "plain", packages: { "apps/*": { runtime: ["node"] } } }, /folder/);
    refuse(
      { runtime: ["node"], style: "plain", packages: { "a/": { runtime: ["node"] }, "./a": { runtime: ["node"] } } },
      /twice/,
    );
    refuse(
      {
        runtime: ["node"],
        style: "plain",
        packages: { "apps/web": { runtime: ["browser"], style: "plain", schema: "effect-schema" } },
      },
      /packages\["apps\/web"\]/,
    );
  });

  it("rewrites a 0.2 layers config into the new keys in its error", () => {
    expect(() =>
      defineCodingKitConfig({ layers: ["node", "effect", "service"] } as unknown as CodingKitConfigOptions),
    ).toThrow(/runtime: \["node"\], style: "effect", schema: "zod", server: "hono"/);
    expect(() =>
      defineCodingKitConfig({
        layers: ["workers", "react", "tanstackStart", "webApp"],
      } as unknown as CodingKitConfigOptions),
    ).toThrow(/runtime: \["cloudflare-workers"\], style: "plain", framework: "tanstack-start"/);
    expect(() =>
      defineCodingKitConfig({ runtime: ["node"], style: "plain", scopes: [] } as unknown as CodingKitConfigOptions),
    ).toThrow(/`scopes` became `packages`/);
  });
  it("suggests a 0.3 config that loads, for every 0.2 layers list", () => {
    const names = ["node", "bun", "bunCompile", "workers", "browser", "react", "tanstackStart", "webApp", "effect"];
    const roles = ["service", "library", "cli", "regexp"];
    const lists: string[][] = [[]];
    for (const name of [...names, ...roles]) {
      for (const list of lists.slice()) if (list.length < 4) lists.push([...list, name]);
    }
    for (const layers of lists) {
      let message = "";
      try {
        defineCodingKitConfig({ layers } as unknown as CodingKitConfigOptions);
      } catch (error) {
        message = error instanceof Error ? error.message : "";
      }
      const suggested = /Write (\{.*?\})\. /u.exec(message)?.[1];
      expect(suggested, JSON.stringify(layers)).toBeDefined();
      // oxlint-disable-next-line no-new-func -- reads back the config source the error itself wrote
      const options = new Function(`return ${suggested ?? ""};`)() as CodingKitConfigOptions;
      expect(() => defineCodingKitConfig(options), `${JSON.stringify(layers)} → ${suggested ?? ""}`).not.toThrow();
    }
  });
});

describe("packages", () => {
  const config = defineCodingKitConfig({
    runtime: ["cloudflare-workers"],
    style: "effect",
    schema: "zod",
    packages: {
      "apps/api": { runtime: ["bun"], server: "effect-server" },
      "apps/web/": { runtime: ["browser"], frontend: "react" },
      "./apps/web/src/legacy": { runtime: ["browser"], style: "plain" },
      "packages/codes": { runtime: ["universal"], kind: "library" },
    },
  });

  it("keeps root keys to files outside every package", () => {
    // The Workers root turns console off for its own files only.
    const rules = config.rules as Record<string, unknown>;
    expect(rules["eslint/no-console"]).toBeUndefined();
    expect(rules["coding-kit/structured-logs"]).toBe("error");

    const root = config.overrides?.find((ov) => ov.files[0] === "**/*");
    expect(root?.excludeFiles).toEqual(["apps/api/**", "apps/web/**", "packages/codes/**", "apps/web/src/legacy/**"]);
    expect((root?.rules as Record<string, unknown>)["eslint/no-console"]).toBe("off");
    expect((unit(config, "apps/web").rules as Record<string, unknown>)["eslint/no-console"]).not.toBe("off");
  });

  it("gives each file to its nearest package", () => {
    expect(unit(config, "apps/web").excludeFiles).toEqual(["apps/web/src/legacy/**"]);
    const order = (config.overrides ?? []).map((ov) => ov.files[0]);
    expect(order.indexOf("apps/web/**")).toBeLessThan(order.indexOf("apps/web/src/legacy/**"));
  });

  it("inherits style and schema, and lets a package's own keys win", () => {
    const api = importRule(unit(config, "apps/api").rules);
    expect(banned(api, "zod")).toBe(true);
    expect(banned(api, "effect", "Schema")).toBe(false);
    expect(banned(api, "hono")).toBe(true);

    const web = importRule(unit(config, "apps/web").rules);
    expect(banned(web, "zod/mini")).toBe(false);
    expect(banned(web, "effect", "Schema")).toBe(true);
    expect(banned(web, "effect", "Effect")).toBe(false);
    expect(banned(web, "effect/ui")).toBe(true);

    const legacy = importRule(unit(config, "apps/web/src/legacy").rules);
    expect(banned(legacy, "effect", "Effect")).toBe(true);

    const codes = importRule(unit(config, "packages/codes").rules);
    expect(banned(codes, "zod/mini")).toBe(false);
    expect(banned(codes, "effect", "Effect")).toBe(false);
  });

  it("does not leak the root runtime's bans into a package", () => {
    const root = config.overrides?.find((ov) => ov.files[0] === "**/*");
    expect(banned(importRule(root?.rules), "@cloudflare/vitest-pool-workers")).toBe(true);
    expect(banned(importRule(unit(config, "apps/web").rules), "@cloudflare/vitest-pool-workers")).toBe(false);
  });
  it("reads a package's own globs relative to its folder", () => {
    const local = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: {
        "apps/a": {
          runtime: ["node"],
          excludeFiles: ["src/generated/**"],
          overrides: [
            override({
              files: ["src/**"],
              rules: { "eslint/curly": "error" },
              reason: "This package wants braces everywhere.",
            }),
            domainPurity({ files: ["src/domain/**"] }),
          ],
        },
      },
    });
    const files = (local.overrides ?? []).map((ov) => ov.files.join(","));
    expect(files).toContain("apps/a/src/**");
    expect(files).not.toContain("src/**");
    expect(unit(local, "apps/a").excludeFiles).toEqual(["apps/a/src/generated/**"]);
    expect(JSON.stringify(local.rules?.["coding-kit/import-boundaries"])).toContain("apps/a/src/domain/**");
    expect(JSON.stringify(local.rules?.["coding-kit/import-boundaries"])).not.toContain('"src/domain/**"');
    expect(() =>
      defineCodingKitConfig({
        runtime: ["node"],
        style: "plain",
        packages: { "apps/a": { runtime: ["node"], excludeFiles: ["apps/a/src/**"] } },
      }),
    ).toThrow(/packages\["apps\/a"\]: "apps\/a\/src\/\*\*" already starts with the package folder/);
  });

  it("ignores a package's generated files in its own folder", () => {
    const web = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: { "apps/web": { runtime: ["browser"], framework: "tanstack-start" } },
    });
    expect(web.ignorePatterns).toContain("apps/web/src/routeTree.gen.ts");
    expect(web.ignorePatterns).not.toContain("src/routeTree.gen.ts");
    expect(web.ignorePatterns).toContain("**/*.zod.gen.js");
  });

  it("lets a package's own style pick its default schema over the root's", () => {
    const mixed = defineCodingKitConfig({
      runtime: ["node"],
      style: "effect",
      schema: "effect-schema",
      packages: { "apps/plain": { runtime: ["node"], style: "plain" } },
    });
    const plain = importRule(unit(mixed, "apps/plain").rules);
    expect(banned(plain, "zod")).toBe(false);
    expect(banned(plain, "effect", "Effect")).toBe(true);

    // The root bans Effect's Schema exports (zod is its schema); an Effect package must not inherit that ban.
    const effectPackage = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: { "apps/effect": { runtime: ["node"], style: "effect" } },
    });
    expect(banned(importRule(unit(effectPackage, "apps/effect").rules), "effect", "Schema")).toBe(false);
    const printed = JSON.parse(JSON.stringify(effectPackage)) as {
      settings: { "coding-kit": Record<string, unknown> };
    };
    expect(checkEffectiveConfig(printed).violations).toEqual([]);
    // The package lifts only the root bans its style allows; an undeclared lift is still caught.
    expect(printed.settings["coding-kit"]["packageLifts"]).toEqual([
      {
        files: ["apps/effect/**"],
        lifts: ["effect", "effect/schema", "coding-kit/no-restricted-import-names"],
      },
    ]);
    delete printed.settings["coding-kit"]["packageLifts"];
    expect(checkEffectiveConfig(printed).violations.join("\n")).toContain("replaces 'eslint/no-restricted-imports'");
  });

  it("merges an override's import bans with the stack's, whatever spelling and option form it uses", () => {
    const reason = "Legacy reports module keeps its own extra bans.";
    const kitRule = importRule(defineCodingKitConfig({ runtime: ["node"], style: "plain" }).rules);
    const kitBan = kitRule.paths?.find((entry) => entry.importNames === undefined)?.name ?? "";
    expect(banned(kitRule, kitBan)).toBe(true);
    for (const key of ["eslint/no-restricted-imports", "no-restricted-imports"]) {
      const forms: NonNullable<OxlintOverride["rules"]>[string][] = [
        ["error", "lodash", { name: "pg", message: "Use the shared pool." }],
        ["error", { paths: ["lodash", { name: "pg", message: "Use the shared pool." }] }],
      ];
      for (const value of forms) {
        const ruleSet = { [key]: value };
        const root = defineCodingKitConfig({
          runtime: ["node"],
          style: "plain",
          overrides: [override({ files: ["src/legacy/**"], rules: ruleSet, reason })],
        });
        const pkg = defineCodingKitConfig({
          runtime: ["node"],
          style: "plain",
          packages: {
            "apps/a": {
              runtime: ["node"],
              overrides: [override({ files: ["src/legacy/**"], rules: ruleSet, reason })],
            },
          },
        });
        for (const [config, files] of [
          [root, "src/legacy/**"],
          [pkg, "apps/a/src/legacy/**"],
        ] as const) {
          const legacy = config.overrides?.find((ov) => ov.files[0] === files);
          expect(Object.keys(legacy?.rules ?? {}), key).toEqual(["eslint/no-restricted-imports"]);
          const rule = importRule(legacy?.rules);
          const names = rule.paths?.map((entry) => entry.name);
          expect(names, key).toEqual(expect.arrayContaining(["lodash", "pg", kitBan]));
        }
      }
    }
    expect(() =>
      defineCodingKitConfig({
        runtime: ["node"],
        style: "plain",
        overrides: [
          override({ files: ["a/**"], rules: { "eslint/no-restricted-imports": ["error", "lodash"] }, reason }),
          override({ files: ["b/**"], rules: { "no-restricted-imports": ["error", "pg"] }, reason }),
        ],
      }),
    ).toThrow(/multiple overrides set 'eslint\/no-restricted-imports'/);
  });

  it("refuses rules that change a kit rule through an Oxlint alias or an unprefixed name", () => {
    const react = { runtime: ["browser"], style: "plain", frontend: "react" } as const;
    for (const key of ["react-hooks/rules-of-hooks", "rules-of-hooks", "react/rules-of-hooks"]) {
      expect(() => defineCodingKitConfig({ ...react, rules: { [key]: "off" } }), key).toThrow(/which the kit sets/);
    }
    for (const key of [
      "import-x/no-cycle",
      "no-cycle",
      "eslint-plugin-import/no-cycle",
      "eslint-plugin-react-hooks/rules-of-hooks",
      "typescript-eslint/no-explicit-any",
      "@typescript-eslint/eslint-plugin/no-explicit-any",
      "eslint-plugin-eslint/no-debugger",
      "@typescript-eslint/no-restricted-imports",
      "typescript/no-restricted-imports",
      "eslint-plugin-eslint/no-restricted-imports",
    ]) {
      const config = { runtime: ["node"], style: "plain", frontend: "react" } as const;
      expect(() => defineCodingKitConfig({ ...config, runtime: ["browser"], rules: { [key]: "off" } }), key).toThrow(
        /which the kit sets/,
      );
    }
    // A restriction rule under another spelling still joins the stack's bans, and still cannot sit beside packages.
    const reason = "Legacy reports module keeps its own extra bans.";
    expect(() =>
      defineCodingKitConfig({
        runtime: ["node"],
        style: "plain",
        packages: { "apps/a": { runtime: ["node"] } },
        overrides: [
          override({
            files: ["apps/a/src/**"],
            rules: { "typescript/no-restricted-imports": ["error", "pg"] },
            reason,
          }),
        ],
      }),
    ).toThrow(/top-level override sets 'eslint\/no-restricted-imports'/);
  });

  it("lets a package's own overrides win over the test-file override", () => {
    const rule = "coding-kit/no-real-time-wait-in-tests";
    const config = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: {
        "apps/a": {
          runtime: ["node"],
          overrides: [
            override({
              files: ["test/**"],
              rules: { [rule]: "off" },
              reason: "These suites time a real network retry on purpose.",
            }),
          ],
        },
      },
    });
    // Oxlint applies overrides in order, so the last one that matches the file sets the rule.
    const file = "apps/a/test/retry.test.ts";
    const value = (config.overrides ?? [])
      .filter(
        (ov) =>
          ov.files.some((glob) => matchesGlob(file, glob)) &&
          !(ov.excludeFiles ?? []).some((glob) => matchesGlob(file, glob)) &&
          ov.rules?.[rule] !== undefined,
      )
      .at(-1)?.rules?.[rule];
    expect(value).toBe("off");
  });

  it("refuses root rules that change a rule a package's stack sets", () => {
    expect(() =>
      defineCodingKitConfig({
        runtime: ["node"],
        style: "plain",
        rules: { "coding-kit/no-sensitive-output": "off" },
        packages: { "apps/web": { runtime: ["browser"] } },
      }),
    ).toThrow(/changes coding-kit\/no-sensitive-output, which the kit sets/);
  });
});

describe('framework: "astro"', () => {
  it("takes zod from astro/zod, bans the other zod paths and keeps islands optional", () => {
    const site = defineCodingKitConfig({ runtime: ["node", "browser"], style: "effect", framework: "astro" });
    const rule = importRule(site.rules);
    expect(banned(rule, "astro/zod", "z")).toBe(false);
    for (const specifier of ["zod", "zod/mini", "zod/v4", "zod/v4/core", "@zod/mini", "astro:schema"]) {
      expect(banOf(rule, specifier), specifier).toContain("astro/zod");
    }
    expect(banOf(rule, "astro:content", "z")).toContain("astro/zod");
    expect(banned(rule, "astro:content", "getCollection")).toBe(false);
    expect(banned(rule, "effect", "Schema")).toBe(true);
    expect(banned(rule, "effect", "Effect")).toBe(false);
    expect(banned(rule, "react", "useState")).toBe(false);
    expect(site.ignorePatterns).toContain(".astro/**");

    const rules = site.rules as Record<string, unknown>;
    expect(rules["coding-kit/env-only-in-config"]).toEqual(["error", { astro: true }]);
    expect(rules["coding-kit/require-server-input-validation"]).toBe("error");
    expect(rules["coding-kit/astro-security"]).toBe("error");
    expect(rules["coding-kit/design-system-footguns"]).toBeUndefined();
  });

  it("gives React islands the astro/zod message, not the zod/mini one", () => {
    const islands = importRule(
      defineCodingKitConfig({
        runtime: ["cloudflare-workers", "browser"],
        style: "plain",
        framework: "astro",
        frontend: "react",
      }).rules,
    );
    expect(banOf(islands, "zod")).toContain("astro/zod");
    expect(banOf(islands, "zod/v4")).toContain("astro/zod");
    expect(banOf(islands, "effect/ui")).toBeDefined();
  });

  it("keeps the other packages' own schema pick", () => {
    const mono = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      schema: "valibot",
      packages: {
        "apps/site": { runtime: ["node"], framework: "astro" },
        "apps/api": { runtime: ["node"], server: "hono" },
      },
    });
    const site = importRule(unit(mono, "apps/site").rules);
    expect(banned(site, "astro/zod", "z")).toBe(false);
    expect(banned(site, "valibot")).toBe(true);
    const api = importRule(unit(mono, "apps/api").rules);
    expect(banned(api, "valibot")).toBe(false);
    expect(banOf(api, "zod")).not.toContain("astro/zod");
    expect(mono.ignorePatterns).toContain("apps/site/.astro/**");
  });
});

describe('frontend: "vue" and "svelte"', () => {
  const compose = (options: CodingKitConfigOptions): NonNullable<OxlintConfig["rules"]> =>
    defineCodingKitConfig(options).rules ?? {};
  const vueRulesOf = (rules: Record<string, unknown>): string[] =>
    Object.keys(rules).filter((name) => name.startsWith("vue/"));

  it("turns Oxlint's Vue rules on for Vue and Nuxt, and for nothing else", () => {
    const vue = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "vue" });
    expect(vue.plugins).toContain("vue");
    expect(vue.plugins).not.toContain("react");
    expect(vueRulesOf(vue.rules ?? {})).toContain("vue/no-side-effects-in-computed-properties");
    expect(vueRulesOf(compose({ runtime: ["node", "browser"], style: "plain", framework: "nuxt" }))).toEqual(
      vueRulesOf(vue.rules ?? {}),
    );
    for (const other of [
      { frontend: "react" },
      { frontend: "svelte" },
      { framework: "nextjs" },
      { framework: "sveltekit" },
      { framework: "astro" },
    ] as const) {
      const config = defineCodingKitConfig({ runtime: ["node", "browser"], style: "plain", ...other });
      expect(config.plugins, JSON.stringify(other)).not.toContain("vue");
      expect(vueRulesOf(config.rules ?? {}), JSON.stringify(other)).toEqual([]);
    }
  });

  it("gives a Vue or Svelte app the browser rules and leaves React's out", () => {
    for (const frontend of ["vue", "svelte"] as const) {
      const rules = compose({ runtime: ["browser"], style: "plain", frontend });
      for (const name of ["no-raw-html-sinks", "no-public-env-secret", "design-system-footguns"]) {
        expect(rules[`coding-kit/${name}`], `${frontend} ${name}`).toBe("error");
      }
      expect(rules["coding-kit/react-effect-discipline"], frontend).toBeUndefined();
      // One page load has one user, so state at module scope is shared with nobody.
      expect(rules["coding-kit/no-module-state"], frontend).toBeUndefined();
      expect(banOf(importRule(rules), "zod"), frontend).toContain("zod/mini");
      expect(banOf(importRule(rules), "webpack"), frontend).toContain("Vite 8");
      expect(rules["coding-kit/svelte-runes"], frontend).toBe(frontend === "svelte" ? "error" : undefined);
    }
    const library = compose({ runtime: ["browser"], style: "plain", frontend: "vue", kind: "library" });
    expect(library["coding-kit/no-public-env-secret"]).toBe("error");
    expect(library["coding-kit/design-system-footguns"]).toBeUndefined();
    expect(library["coding-kit/no-raw-html-sinks"]).toBe("error");
  });

  it("composes Nuxt and SvelteKit with their server checks, and lifts those in tests", () => {
    for (const [framework, own] of [
      ["nuxt", "nuxt-security"],
      ["sveltekit", "sveltekit-security"],
    ] as const) {
      // Also when only the browser is listed: the framework renders on a server.
      for (const runtime of [["node", "browser"], ["browser"]] as const) {
        const config = defineCodingKitConfig({ runtime, style: "plain", framework });
        const lifted = config.overrides?.[0]?.rules as Record<string, unknown>;
        for (const name of [own, "throw-route-answers", "require-server-input-validation", "no-module-state"]) {
          expect((config.rules as Record<string, unknown>)[`coding-kit/${name}`], `${framework} ${name}`).toBe("error");
          expect(lifted[`coding-kit/${name}`], `${framework} ${name} in tests`).toBe("off");
        }
      }
    }
    const nuxt = compose({ runtime: ["node", "browser"], style: "plain", framework: "nuxt" });
    expect(nuxt["coding-kit/sveltekit-security"]).toBeUndefined();
    expect(nuxt["coding-kit/create-route-property-order"]).toBeUndefined();
  });

  it("skips what Nuxt and SvelteKit generate", () => {
    const nuxt = defineCodingKitConfig({ runtime: ["node", "browser"], style: "plain", framework: "nuxt" });
    expect(nuxt.ignorePatterns).toEqual(expect.arrayContaining([".nuxt/**", ".output/**"]));
    const kit = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: { "apps/web": { runtime: ["node", "browser"], framework: "sveltekit" } },
    });
    expect(kit.ignorePatterns).toContain("apps/web/.svelte-kit/**");
  });

  it("bans every other library that renders a page", () => {
    const own = {
      react: ["react", "react-dom", "react-dom/client"],
      "effect-ui": ["effect/ui"],
      vue: ["vue", "vue/server-renderer"],
      svelte: ["svelte", "svelte/store"],
    };
    for (const frontend of ["react", "effect-ui", "vue", "svelte"] as const) {
      const style = frontend === "effect-ui" ? "effect" : "plain";
      const rule = importRule(compose({ runtime: ["browser"], style, frontend }));
      for (const [other, specifiers] of Object.entries(own)) {
        for (const specifier of specifiers) {
          expect(banned(rule, specifier), `${frontend} and ${specifier}`).toBe(other !== frontend);
        }
      }
    }
  });

  it("bans what Vue, Svelte 5 and SvelteKit 3 replaced", () => {
    const vue = importRule(compose({ runtime: ["browser"], style: "plain", frontend: "vue" }));
    expect(banOf(vue, "vuex")).toContain("Pinia");
    expect(banned(vue, "pinia")).toBe(false);

    const svelte = importRule(compose({ runtime: ["browser"], style: "plain", frontend: "svelte" }));
    expect(banOf(svelte, "svelte", "createEventDispatcher")).toContain("callback prop");
    expect(banOf(svelte, "svelte", "beforeUpdate")).toContain("$effect.pre");
    expect(banOf(svelte, "svelte", "afterUpdate")).toContain("$effect");
    expect(banned(svelte, "svelte/legacy")).toBe(true);
    expect(banned(svelte, "svelte", "onMount")).toBe(false);
    expect(banned(svelte, "$app/stores")).toBe(false);

    const kit = importRule(compose({ runtime: ["node", "browser"], style: "plain", framework: "sveltekit" }));
    for (const access of ["private", "public"]) {
      expect(banOf(kit, `$env/static/${access}`), access).toContain("$app/env");
      expect(banOf(kit, `$env/dynamic/${access}`), access).toContain("$app/env");
      expect(banned(kit, `$app/env/${access}`), access).toBe(false);
    }
    expect(banOf(kit, "$app/stores")).toContain("$app/state");
    expect(banOf(kit, "$app/environment")).toContain("$app/env");
    expect(banOf(kit, "@sveltejs/kit", "json")).toContain("Response.json");
    expect(banned(kit, "@sveltejs/kit", "redirect")).toBe(false);
  });
});

describe('runtime: "react-native"', () => {
  const RULE_PROPERTIES = "eslint/no-restricted-properties";
  const rulesOf = (options: Partial<CodingKitConfigOptions>): NonNullable<OxlintConfig["rules"]> =>
    defineCodingKitConfig({ runtime: ["react-native"], style: "plain", ...options }).rules ?? {};

  it("turns on the React Native rules, and none that need a page or a server", () => {
    for (const options of [{ framework: "expo" }, { frontend: "react" }] as const) {
      const rules = rulesOf(options);
      const label = JSON.stringify(options);
      for (const name of [
        "coding-kit/react-native-security",
        "coding-kit/react-native-footguns",
        "coding-kit/no-public-env-secret",
        "coding-kit/react-no-leaked-render",
      ]) {
        expect(rules[name], `${label} ${name}`).toBe("error");
      }
      for (const name of [
        "coding-kit/no-raw-html-sinks",
        "coding-kit/no-dynamic-member-write",
        "coding-kit/require-image-dimensions",
        "coding-kit/env-only-in-config",
        // One app instance has one user.
        "coding-kit/no-module-state",
      ]) {
        expect(rules[name], `${label} ${name}`).toBeUndefined();
      }
    }
    expect(rulesOf({ kind: "library" })["coding-kit/no-module-state"]).toBe("error");
    // Jest, and text fields that open the keyboard.
    expect(rulesOf({})["vitest/prefer-import-in-mock"]).toBe("off");
    const expo = rulesOf({ framework: "expo" });
    expect(expo["jsx-a11y/no-autofocus"]).toEqual(["error", { ignoreNonDOM: true }]);
    // `<View role="summary">` is React Native's own role, and Metro reads `require("./logo.png")`.
    expect(expo["jsx-a11y/aria-role"]).toEqual(["error", { ignoreNonDOM: true }]);
    expect(expo["unicorn/prefer-module"]).toBe("off");
    // `<Text role="heading">` has no `aria-level`.
    expect(expo["jsx-a11y/role-has-required-aria-props"]).toBe("off");
    // Global from React Native 0.89 on, and before that only with Expo.
    expect(expo["unicorn/prefer-structured-clone"]).toBe("off");
  });

  it("adds the web rules for Expo web, and the server rules for API routes", () => {
    const rules = rulesOf({ runtime: ["react-native", "browser", "node"], framework: "expo" });
    for (const name of [
      "coding-kit/react-native-footguns",
      "coding-kit/no-raw-html-sinks",
      "coding-kit/require-image-dimensions",
      "coding-kit/env-only-in-config",
      "coding-kit/no-module-state",
    ]) {
      expect(rules[name], name).toBe("error");
    }
  });

  it("lifts the rules in tests, and stays off without the runtime", () => {
    const config = defineCodingKitConfig({ runtime: ["react-native"], style: "plain", framework: "expo" });
    const lifted = config.overrides?.[0]?.rules as Record<string, unknown>;
    expect(lifted["coding-kit/react-native-security"]).toBe("off");
    expect(lifted["coding-kit/react-native-footguns"]).toBe("off");
    const web = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" });
    expect(web.rules).not.toHaveProperty("coding-kit/react-native-security");
    expect(web.rules).not.toHaveProperty("coding-kit/react-native-footguns");
    expect(checkEffectiveConfig(config).violations).toEqual([]);
  });

  it("gives answers that React Native can run", () => {
    const rule = importRule(rulesOf({ framework: "expo" }));
    // It has no `Temporal` and no `<form>`, and its test preset is for Jest.
    expect(banOf(rule, "moment")).toContain("Intl.DateTimeFormat");
    expect(banned(rule, "react-hook-form")).toBe(false);
    expect(banned(rule, "@jest/globals")).toBe(false);
    expect(banOf(rule, "react-native", "SafeAreaView")).toContain("react-native-safe-area-context");
    expect(banOf(rule, "react-router")).toContain("Expo Router");
    expect(banned(rule, "react-native", "View")).toBe(false);
    expect(JSON.stringify(rulesOf({ framework: "expo" })[RULE_PROPERTIES])).toContain("expo-crypto");
    // Effect has its own dates, and bans `date-fns`.
    const effect = importRule(rulesOf({ framework: "expo", style: "effect" }));
    expect(banOf(effect, "moment")).toContain('DateTime from "effect"');
    // The web keeps its own.
    const web = defineCodingKitConfig({ runtime: ["browser"], style: "plain", frontend: "react" }).rules;
    expect(banOf(importRule(web), "moment")).toContain("Use native `Temporal`");
    expect(banned(importRule(web), "react-hook-form")).toBe(true);
    expect(JSON.stringify((web as Record<string, unknown>)[RULE_PROPERTIES])).not.toContain("expo-crypto");
  });

  it("keeps an app to its native module system", () => {
    const probes = {
      expo: ["expo", "requireNativeModule"],
      nitro: ["react-native-nitro-modules", "NitroModules"],
      turbo: ["react-native", "TurboModuleRegistry"],
    } as const;
    for (const nativeModules of ["expo", "nitro", "turbo"] as const) {
      const rules = rulesOf({ nativeModules });
      expect(rules["coding-kit/react-native-footguns"]).toEqual(["error", { nativeModules }]);
      for (const [name, [specifier, imported]] of Object.entries(probes)) {
        expect(banned(importRule(rules), specifier, imported), `${nativeModules} ${name}`).toBe(name !== nativeModules);
      }
    }
    const open = importRule(rulesOf({}));
    for (const [specifier, imported] of Object.values(probes)) expect(banned(open, specifier, imported)).toBe(false);
  });

  it("keeps the base bans in a package beside a Node one", () => {
    const mono = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: {
        "apps/api": { runtime: ["node"], server: "hono" },
        "apps/mobile": { runtime: ["react-native"], framework: "expo", nativeModules: "expo" },
      },
    });
    const mobile = unit(mono, "apps/mobile").rules ?? {};
    expect(JSON.stringify(mobile[RULE_PROPERTIES])).toContain("allSettledKeyed");
    expect(JSON.stringify(mobile[RULE_PROPERTIES])).toContain("expo-crypto");
    expect(banned(importRule(mobile), "axios")).toBe(true);
    expect(banned(importRule(mobile), "@jest/globals")).toBe(false);
    expect(mobile["coding-kit/no-module-state"]).toBe("off");
    const api = unit(mono, "apps/api").rules ?? {};
    expect(api).not.toHaveProperty("coding-kit/react-native-security");
    expect(banned(importRule(api), "@jest/globals")).toBe(true);
    expect(checkEffectiveConfig(mono).violations).toEqual([]);
  });

  it("refuses contradictions", () => {
    const refused: [Partial<CodingKitConfigOptions>, RegExp][] = [
      [{ runtime: ["browser"], framework: "expo" }, /framework "expo" .* runtime "react-native"/],
      [{ framework: "expo", frontend: "effect-ui" }, /framework "expo" renders React/],
      [{ framework: "nextjs" }, /framework "nextjs" .* "react-native"/],
      [{ framework: "tanstack-start" }, /framework "tanstack-start" .* "react-native"/],
      [{ runtime: ["node"], nativeModules: "expo" }, /nativeModules "expo" .* runtime "react-native"/],
      [{ nativeModules: "bridge" as "expo" }, /nativeModules "bridge" is not one of "expo", "nitro", "turbo"/],
      [{ runtime: ["react-native", "universal"] }, /universal/],
    ];
    for (const [options, message] of refused) {
      expect(() => rulesOf(options), JSON.stringify(options)).toThrow(message);
    }
  });
});

describe("effect style", () => {
  it("adds no backend rules to browser or standard-JavaScript code", () => {
    for (const runtime of ["browser", "universal"] as const) {
      const effect = defineCodingKitConfig({ runtime: [runtime], style: "effect" }).rules as Record<string, unknown>;
      const plain = defineCodingKitConfig({ runtime: [runtime], style: "plain" }).rules as Record<string, unknown>;
      for (const rule of [
        "coding-kit/env-only-in-config",
        "coding-kit/no-raw-sql-sinks",
        "coding-kit/hono-security-and-rpc",
      ]) {
        expect(effect[rule], `${runtime} ${rule}`).toBe(plain[rule]);
      }
    }
  });
});

describe("effectPluginConfig()", () => {
  it("allows Effect's platform packages and their services, its CLI and HttpApi, and needs the Effect style", () => {
    const plugin = effectPluginConfig({ runtime: ["node"], style: "effect", kind: "service" });
    expect(plugin.allowedUnstableApis).toEqual([
      "effect/http",
      "effect/observability",
      "effect/http-api",
      "effect/FileSystem",
      "effect/Path",
      "effect/PlatformError",
      "effect/Stdio",
      "effect/Terminal",
      "effect/process",
      "effect/cli",
      "@effect/vitest",
      "@effect/platform-node",
      "@effect/platform-bun",
      "@effect/platform-browser",
    ]);
    expect(plugin.diagnosticSeverity["floatingEffect"]).toBe("error");
    expect(() => effectPluginConfig({ runtime: ["node"], style: "plain" })).toThrow(/style "effect"/);
  });
});
