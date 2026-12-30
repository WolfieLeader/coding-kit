import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { smokeTarball } from "../../../../.github/scripts/smoke-tarball.ts";
import { checkEffectiveConfig } from "../src/oxlint/effective-config.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "..");
const binDir = join(pkgRoot, "node_modules", ".bin");

function runBin(
  bin: string,
  args: readonly string[],
  cwd: string,
): { readonly status: number; readonly output: string } {
  try {
    const stdout = execFileSync(join(binDir, bin), args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_PATH: join(pkgRoot, "node_modules"),
        // oxlint finds the type-aware linter (`tsrs-lint`) on PATH, which pnpm sets and a bare vitest run does not.
        PATH: `${binDir}${delimiter}${process.env["PATH"] ?? ""}`,
      },
    });
    return { status: 0, output: stdout };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      output: `${e.stdout ?? ""}\n${e.stderr ?? ""}`,
    };
  }
}

/** What Expo's own templates and guides look like: images by `require`, roles on a `View`, and a list. */
const EXPO_SCREEN = `import { Link, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

interface Shop {
  readonly id: string;
  readonly name: string;
  readonly tags: readonly string[];
}

const copyOf = (shop: Shop): unknown => JSON.parse(JSON.stringify(shop));

function Row({ item, onOpen }: { readonly item: Shop; readonly onOpen: (shop: unknown) => void }) {
  return (
    <Pressable
      accessibilityLabel={item.name}
      accessibilityRole="button"
      hitSlop={8}
      onPress={() => {
        onOpen(copyOf(item));
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text>{item.name}</Text>
      {item.tags.length > 0 ? <Text>{item.tags.join(", ")}</Text> : null}
    </Pressable>
  );
}

export default function ShopsScreen({ shops }: { readonly shops: readonly Shop[] | undefined }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<unknown>();

  if (shops === undefined) return <ActivityIndicator accessibilityLabel="Loading" />;

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <Image accessibilityIgnoresInvertColors alt="" source={require("../../assets/logo.png")} style={styles.logo} />
      <View role="summary">
        <Text role="heading">Shop {id}</Text>
        <TextInput autoFocus inputMode="search" onChangeText={setQuery} placeholder="Search" value={query} />
      </View>
      <FlatList
        data={shops.filter((shop) => shop.name.includes(query))}
        keyExtractor={(shop) => shop.id}
        ListEmptyComponent={<Text>No shops</Text>}
        refreshControl={<RefreshControl refreshing={false} />}
        renderItem={({ item }) => <Row item={item} onOpen={setOpen} />}
      />
      {open === undefined ? null : <Text>Open</Text>}
      <Link asChild href="/settings">
        <Pressable>
          <Text>Settings</Text>
        </Pressable>
      </Link>
      <Text
        onPress={() => {
          void Linking.openURL("https://example.com/help");
        }}
      >
        Help
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  logo: { height: 40, width: 120 },
  pressed: { opacity: 0.6 },
  row: { minHeight: 44, paddingVertical: Platform.select({ default: 8, ios: 12 }) },
  screen: { flex: 1 },
});
`;

describe("end-to-end consumer monorepo proof", () => {
  let root = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "coding-kit-consumer-e2e-"));

    // Pack with `npm pack` (matching the release workflow's exact packer) and extract into
    // consumer node_modules/coding-kit so tests exercise the exact published archive layout.
    const packDir = join(root, ".pack");
    mkdirSync(packDir, { recursive: true });
    const tgzName = execFileSync("npm", ["pack", "--silent", "--pack-destination", packDir], {
      cwd: pkgRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: root,
        NPM_CONFIG_CACHE: join(root, ".npm-cache"),
        npm_config_userconfig: join(root, ".npmrc"),
      },
    })
      .trim()
      .split("\n")
      .pop();
    if (!tgzName) {
      throw new Error("npm pack did not output a tarball path");
    }
    const tgzPath = tgzName.startsWith("/") ? tgzName : join(packDir, tgzName);
    const installedKit = join(root, "node_modules", "coding-kit");
    mkdirSync(installedKit, { recursive: true });
    execFileSync("tar", ["-xzf", tgzPath, "--strip-components=1", "-C", installedKit]);
    rmSync(packDir, { recursive: true, force: true });

    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ name: "consumer-monorepo", private: true, type: "module" }, null, 2),
    );

    // 1. Workers + Effect + Service app
    const apiDir = join(root, "apps", "api", "src");
    mkdirSync(apiDir, { recursive: true });
    writeFileSync(
      join(root, "apps", "api", "oxlint.config.ts"),
      [
        'import { defineCodingKitConfig, override } from "coding-kit";',
        "export default defineCodingKitConfig({",
        '  runtime: ["cloudflare-workers"],',
        '  style: "effect",',
        '  kind: "service",',
        "  overrides: [",
        "    override({",
        '      files: ["src/config.ts"],',
        '      rules: { "coding-kit/env-only-in-config": "off" },',
        '      reason: "Dedicated config module reads environment variables once at startup.",',
        "    }),",
        "  ],",
        "});",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(apiDir, "config.ts"),
      [
        "declare const process: { readonly env: Readonly<Record<string, string | undefined>> };",
        "",
        "export function readApiBase(): string {",
        '  return process.env["API_BASE"] ?? "https://api.example.com";',
        "}",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(apiDir, "clean.ts"),
      [
        "export async function fetchStatus(url: string): Promise<number> {",
        '  const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5000), redirect: "manual" });',
        "  return res.status;",
        "}",
        "",
        'export const RELEASE_AT = "2026-12-18T12:00:00Z";',
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(apiDir, "flagged.ts"),
      [
        'export const BAD_DATE = new Date("2026-12-18T12:00");',
        "export async function badFetch(url: string): Promise<Response> {",
        "  return fetch(url);",
        "}",
        'export const badEnv = process.env["SECRET"];',
        "export function badDelete(db: { delete(t: unknown): unknown }, users: unknown): unknown {",
        "  return db.delete(users);",
        "}",
        "",
      ].join("\n"),
    );

    // 2. Web app (React + TanStack Start + Stylelint + html-validate + oxfmt)
    const webDir = join(root, "apps", "web", "src");
    mkdirSync(webDir, { recursive: true });
    writeFileSync(
      join(root, "apps", "web", "oxlint.config.ts"),
      [
        'import { defineCodingKitConfig } from "coding-kit";',
        "export default defineCodingKitConfig({",
        '  runtime: ["browser"],',
        '  style: "plain",',
        '  framework: "tanstack-start",',
        "});",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(webDir, "bad-viewport.tsx"),
      'export function Head(): unknown {\n  return <meta name="viewport" content="width=device-width, maximum-scale=1" />;\n}\n',
    );

    // 3. Library package extending coding-kit/tsconfig/*
    const libDir = join(root, "packages", "lib", "src");
    mkdirSync(libDir, { recursive: true });
    writeFileSync(
      join(root, "packages", "lib", "tsconfig.json"),
      JSON.stringify(
        {
          extends: [
            "../../node_modules/coding-kit/dist/tsconfig/base.json",
            "../../node_modules/coding-kit/dist/tsconfig/node.json",
            "../../node_modules/coding-kit/dist/tsconfig/library.json",
          ],
          compilerOptions: {
            rootDir: "src",
            outDir: "dist",
            types: [],
          },
          include: ["src/**/*.ts"],
        },
        null,
        2,
      ),
    );
    writeFileSync(
      join(libDir, "index.ts"),
      "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
    );

    // 4. CLI app (Node + CLI) — proves console.log is permitted while interpolated logger calls still fail.
    const cliDir = join(root, "apps", "cli", "src");
    mkdirSync(cliDir, { recursive: true });
    writeFileSync(
      join(root, "apps", "cli", "oxlint.config.ts"),
      [
        'import { defineCodingKitConfig } from "coding-kit";',
        "export default defineCodingKitConfig({",
        '  runtime: ["node"],',
        '  style: "plain",',
        '  kind: "cli",',
        "});",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(cliDir, "main.ts"),
      ["export function runCli(name: string): void {", '  console.log("hello", name);', "}", ""].join("\n"),
    );

    // 5. Effect app extending coding-kit/tsconfig/effect.json — proves effect-tsgo tsrs catches floating Effects.
    symlinkSync(join(pkgRoot, "node_modules", "effect"), join(root, "node_modules", "effect"), "dir");
    const effectDir = join(root, "apps", "effect-app", "src");
    mkdirSync(effectDir, { recursive: true });
    writeFileSync(
      join(root, "apps", "effect-app", "tsconfig.json"),
      JSON.stringify(
        {
          extends: ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/effect.json"],
          include: ["src/**/*.ts"],
        },
        null,
        2,
      ),
    );
    writeFileSync(
      join(effectDir, "floating.ts"),
      [
        'import { Effect } from "effect";',
        "const save = (id: number) => Effect.succeed(id);",
        "export const program = Effect.gen(function* () {",
        "  save(1);",
        "  return yield* Effect.succeed(42);",
        "});",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(effectDir, "clean.ts"),
      [
        'import { Effect } from "effect";',
        "const save = (id: number) => Effect.succeed(id);",
        "export const program = Effect.gen(function* () {",
        "  yield* save(1);",
        "  return yield* Effect.succeed(42);",
        "});",
        "",
      ].join("\n"),
    );

    // 6. Synthetic Workers + tests app — verifies env-only-in-config lifts in tests, fires once per import in prod,
    //    and passes checkEffectiveConfig on oxlint --print-config.
    const workerSrc = join(root, "apps", "worker", "src");
    const workerTest = join(root, "apps", "worker", "test");
    mkdirSync(workerSrc, { recursive: true });
    mkdirSync(workerTest, { recursive: true });
    writeFileSync(
      join(root, "apps", "worker", "oxlint.config.ts"),
      [
        'import { defineCodingKitConfig } from "coding-kit";',
        "export default defineCodingKitConfig({",
        '  runtime: ["cloudflare-workers"],',
        '  style: "plain",',
        '  kind: "service",',
        '  paths: { config: ["src/config.ts"] },',
        "});",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(root, "apps", "worker", "tsconfig.json"),
      JSON.stringify(
        {
          extends: ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/cloudflare-workers.json"],
          include: ["src/**/*.ts", "test/**/*.ts", "worker-env.d.ts"],
        },
        null,
        2,
      ),
    );
    writeFileSync(
      join(root, "apps", "worker", "worker-env.d.ts"),
      'declare module "cloudflare:workers" {\n  export const env: { readonly DB: string; readonly CACHE: string };\n}\n',
    );
    writeFileSync(
      join(workerSrc, "config.ts"),
      'import { env } from "cloudflare:workers";\n\nexport const dbBinding: string = env.DB;\n',
    );
    writeFileSync(
      join(workerSrc, "handler.ts"),
      'import { env } from "cloudflare:workers";\n\nexport function readTwo(): readonly string[] {\n  return [env.DB, env.CACHE];\n}\n',
    );
    writeFileSync(
      join(workerTest, "worker.test.ts"),
      'import { env } from "cloudflare:workers";\n\nexport function seedTest(): readonly string[] {\n  return [env.DB, env.CACHE];\n}\n',
    );

    // 7. Expo app — an ordinary screen passes, and the rules still see what is wrong in one.
    const mobile = join(root, "apps", "mobile");
    mkdirSync(join(mobile, "src", "app"), { recursive: true });
    for (const style of ["plain", "effect"]) {
      writeFileSync(
        join(mobile, `oxlint.${style}.config.ts`),
        [
          'import { defineCodingKitConfig, override } from "coding-kit";',
          "export default defineCodingKitConfig({",
          '  runtime: ["react-native"],',
          `  style: "${style}",`,
          '  framework: "expo",',
          "  overrides: [",
          "    override({",
          '      files: ["src/**"],',
          "      rules: {",
          ...["argument", "assignment", "call", "member-access", "return"].map(
            (kind) => `"typescript/no-unsafe-${kind}": "off",`,
          ),
          "      },",
          '      reason: "This folder has no node_modules, so every type of React Native is an error here.",',
          "    }),",
          "  ],",
          "});",
          "",
        ].join("\n"),
      );
    }
    writeFileSync(join(mobile, "src", "app", "index.tsx"), EXPO_SCREEN);
    writeFileSync(
      join(mobile, "src", "app", "bad.tsx"),
      EXPO_SCREEN.replace("<Text>{item.name}</Text>", "{item.name}")
        .replace('role="summary"', 'role="sumary"')
        .replace('"https://example.com/help"', "String(id)"),
    );
    writeFileSync(join(mobile, "src", "dates.ts"), 'import moment from "moment";\n\nexport const now = moment();\n');
  });

  afterAll(() => {
    if (root.length > 0) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("passes the release workflow's smoke check on the packed tarball", async () => {
    await expect(smokeTarball(join(root, "node_modules", "coding-kit"))).resolves.toBeGreaterThanOrEqual(100);
  });

  it("passes clean API files and lifts env-only-in-config via override()", () => {
    const res = runBin(
      "oxlint",
      ["-c", "oxlint.config.ts", "src/config.ts", "src/clean.ts"],
      join(root, "apps", "api"),
    );
    expect(res.status, res.output).toBe(0);
  });

  it("catches all expected custom coding-kit/* violations in flagged API file", () => {
    const res = runBin("oxlint", ["-c", "oxlint.config.ts", "src/flagged.ts"], join(root, "apps", "api"));
    expect(res.status).not.toBe(0);
    expect(res.output).toContain("coding-kit(no-local-date-string)");
    expect(res.output).toContain("coding-kit(require-fetch-deadline)");
    expect(res.output).toContain("coding-kit(env-only-in-config)");
    expect(res.output).toContain("coding-kit(drizzle-write-needs-where)");
  });

  it("catches zoom lock violation in React web-app layer", () => {
    const res = runBin("oxlint", ["-c", "oxlint.config.ts", "src/bad-viewport.tsx"], join(root, "apps", "web"));
    expect(res.status).not.toBe(0);
    expect(res.output).toContain("coding-kit(no-zoom-lock)");
  });

  it("passes an ordinary Expo screen, and still finds what is wrong in one", () => {
    const mobile = join(root, "apps", "mobile");
    for (const style of ["plain", "effect"]) {
      // The formats that Oxlint picks by itself, on GitHub Actions and for agents, leave the help text out.
      const config = ["--format=default", "-c", `oxlint.${style}.config.ts`];
      const clean = runBin("oxlint", [...config, "--deny-warnings", "src/app/index.tsx"], mobile);
      expect(clean.status, clean.output).toBe(0);
      const bad = runBin("oxlint", [...config, "src/app/bad.tsx"], mobile);
      expect(bad.status).not.toBe(0);
      expect(bad.output).toContain("coding-kit(react-native-footguns)");
      expect(bad.output).toContain("coding-kit(react-native-security)");
      const dates = runBin("oxlint", [...config, "src/dates.ts"], mobile);
      expect(dates.output).toContain(style === "effect" ? 'DateTime from "effect"' : "Intl.DateTimeFormat");
      expect(dates.output.includes("date-fns"), dates.output).toBe(style === "plain");
    }
  });

  it("emits declarations for a library package extending coding-kit/tsconfig/{base,node,library}.json with tsrs (no TS5096)", () => {
    const res = runBin("tsrs", ["-p", "tsconfig.json"], join(root, "packages", "lib"));
    expect(res.status, res.output).toBe(0);
  });

  it("permits console.log in the CLI layer without contradicting coding-kit/structured-logs", () => {
    const res = runBin("oxlint", ["-c", "oxlint.config.ts", "src/main.ts"], join(root, "apps", "cli"));
    expect(res.status, res.output).toBe(0);
  });

  it("verifies effective oxlint --print-config output passes checkEffectiveConfig", () => {
    const res = runBin("oxlint", ["-c", "oxlint.config.ts", "--print-config"], join(root, "apps", "api"));
    expect(res.status, res.output).toBe(0);
    const printed = JSON.parse(res.output) as unknown;
    const checked = checkEffectiveConfig(printed);
    expect(checked.ok, checked.violations.join("\n")).toBe(true);
    expect(checked.exceptionCount).toBe(1);
  });

  it("catches a planted floating Effect via coding-kit/tsconfig/effect.json + effect-tsgo tsrs", () => {
    const appDir = join(root, "apps", "effect-app");
    const tsrsVer = runBin("tsrs", ["--version"], appDir);
    expect(tsrsVer.status, tsrsVer.output).toBe(0);
    expect(tsrsVer.output).toMatch(/\b7\./);

    const bad = runBin("effect-tsgo", ["tsrs", "--noEmit", "-p", "tsconfig.json"], appDir);
    expect(bad.status).not.toBe(0);
    expect(bad.output).toContain("floatingEffect");

    rmSync(join(appDir, "src", "floating.ts"));
    const good = runBin("effect-tsgo", ["tsrs", "--noEmit", "-p", "tsconfig.json"], appDir);
    expect(good.status, good.output).toBe(0);
  });

  it("approves the Effect modules that the kit's own import bans send a CLI to, and no other unstable one", () => {
    const appDir = join(root, "apps", "effect-cli");
    mkdirSync(join(appDir, "src"), { recursive: true });
    writeFileSync(
      join(appDir, "tsconfig.json"),
      JSON.stringify({
        extends: ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/effect.json"],
        include: ["src/**/*.ts"],
      }),
    );
    writeFileSync(
      join(appDir, "src", "cli.ts"),
      [
        'import { Effect, FileSystem, Path, Stdio, Terminal } from "effect";',
        'import { CliError, Command } from "effect/cli";',
        'import type { PlatformError } from "effect/PlatformError";',
        'import { ChildProcess, ChildProcessSpawner } from "effect/process";',
        "",
        "export const failed = (cause: PlatformError) => new CliError.UserError({ cause });",
        "",
        'export const install = Command.make("install", {}, () =>',
        "  Effect.gen(function* () {",
        "    const fs = yield* FileSystem.FileSystem;",
        "    const path = yield* Path.Path;",
        "    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;",
        "    yield* Stdio.Stdio;",
        "    yield* Terminal.Terminal;",
        '    yield* fs.makeDirectory(path.join("a", "b"));',
        '    yield* spawner.exitCode(ChildProcess.make("ls", []));',
        "  }),",
        ");",
        "",
      ].join("\n"),
    );
    const cli = runBin("effect-tsgo", ["tsrs", "--noEmit", "-p", "tsconfig.json"], appDir);
    expect(cli.status, cli.output).toBe(0);

    writeFileSync(
      join(appDir, "src", "sql.ts"),
      'import { SqlClient } from "effect/sql";\n\nexport const client = SqlClient.SqlClient;\n',
    );
    const sql = runBin("effect-tsgo", ["tsrs", "--noEmit", "-p", "tsconfig.json"], appDir);
    expect(sql.status).not.toBe(0);
    expect(sql.output).toContain("unstableApiUsage");
    expect(sql.output).not.toContain("cli.ts");
  });

  it("runs Knip with knipConfig() whether a project has generated files or not, and still finds an unused file", () => {
    const appDir = join(root, "apps", "knip-app");
    const write = (file: string, text: string): void => writeFileSync(join(appDir, "src", file), text);
    mkdirSync(join(appDir, "src"), { recursive: true });
    writeFileSync(join(appDir, "package.json"), JSON.stringify({ name: "knip-app", private: true, type: "module" }));
    writeFileSync(
      join(appDir, "knip.config.ts"),
      'import { knipConfig } from "coding-kit";\n\nexport default knipConfig({ ignoreDependencies: ["coding-kit"] });\n',
    );
    write("index.ts", "console.log(1);\n");
    const without = runBin("knip", ["--no-progress"], appDir);
    expect(without.status, without.output).toBe(0);

    write("index.ts", 'import { routes } from "./routes.gen.ts";\n\nconsole.log(routes);\n');
    write("routes.gen.ts", "export const routes = 1;\n");
    write("schemas.gen.ts", "export const unused = 1;\n");
    const generated = runBin("knip", ["--no-progress"], appDir);
    expect(generated.status, generated.output).toBe(0);

    write("forgotten.ts", "export const unused = 1;\n");
    const unused = runBin("knip", ["--no-progress"], appDir);
    expect(unused.status).not.toBe(0);
    expect(unused.output).toContain("src/forgotten.ts");
    expect(unused.output).not.toContain("schemas.gen.ts");
  });

  it("accepts the agent hook that a project copies, in Oxlint, tsrs and Knip", () => {
    const appDir = join(root, "apps", "hook-app");
    mkdirSync(join(appDir, "src"), { recursive: true });
    mkdirSync(join(appDir, ".claude", "hooks"), { recursive: true });
    copyFileSync(
      resolve(pkgRoot, "../../repo/claude/hooks/git-restore.mts"),
      join(appDir, ".claude", "hooks", "git-restore.mts"),
    );
    writeFileSync(
      join(appDir, "package.json"),
      JSON.stringify({ name: "hook-app", private: true, type: "module", devDependencies: { oxlint: "1.0.0" } }),
    );
    writeFileSync(
      join(appDir, "tsconfig.json"),
      JSON.stringify({
        extends: ["coding-kit/tsconfig/base.json", "coding-kit/tsconfig/node.json"],
        include: ["src/**/*.ts", "*.config.ts", ".claude/hooks/*.mts"],
        compilerOptions: { typeRoots: [join(pkgRoot, "node_modules", "@types")] },
      }),
    );
    writeFileSync(join(appDir, "src", "index.ts"), 'process.stdout.write("ok");\n');
    writeFileSync(
      join(appDir, "oxlint.config.ts"),
      'import { defineCodingKitConfig } from "coding-kit";\n\nexport default defineCodingKitConfig({ runtime: ["node"], style: "effect", kind: "service" });\n',
    );
    writeFileSync(
      join(appDir, "knip.config.ts"),
      'import { knipConfig } from "coding-kit";\n\nexport default knipConfig({ ignoreDependencies: ["coding-kit", "oxlint"] });\n',
    );

    for (const [bin, args] of [
      ["oxlint", ["--type-aware", ".claude"]],
      ["tsrs", ["--noEmit"]],
      ["knip", ["--no-progress"]],
    ] as const) {
      const run = runBin(bin, args, appDir);
      expect(run.output.trim(), bin).not.toContain("git-restore.mts");
      expect(run.status, `${bin}: ${run.output}`).toBe(0);
    }
  });

  it("allows cloudflare:workers env reads in Workers tests and paths.config while flagging prod imports once", () => {
    const workerDir = join(root, "apps", "worker");
    const clean = runBin("oxlint", ["-c", "oxlint.config.ts", "src/config.ts", "test/worker.test.ts"], workerDir);
    expect(clean.status, clean.output).toBe(0);

    const flagged = runBin("oxlint", ["-c", "oxlint.config.ts", "src/handler.ts", "--format=json"], workerDir);
    expect(flagged.status).not.toBe(0);
    const parsed = JSON.parse(flagged.output) as { diagnostics: { code: string }[] };
    const envHits = parsed.diagnostics.filter((d) => d.code === "coding-kit(env-only-in-config)");
    expect(envHits).toHaveLength(1);

    const printed = runBin("oxlint", ["-c", "oxlint.config.ts", "--print-config"], workerDir);
    expect(printed.status, printed.output).toBe(0);
    const checked = checkEffectiveConfig(JSON.parse(printed.output));
    expect(checked.ok, checked.violations.join("\n")).toBe(true);
  });

  it("preserves every package and overlapping boundary restriction (domainPurity + coreOnlyImports + boundaries) in real oxlint", () => {
    const monoDir = join(root, "mono-overlap");
    mkdirSync(join(monoDir, "apps", "web", "src", "core"), { recursive: true });
    mkdirSync(join(monoDir, "apps", "server", "src", "domain"), { recursive: true });
    mkdirSync(join(monoDir, "apps", "server", "src", "features", "billing"), { recursive: true });

    writeFileSync(
      join(monoDir, "oxlint.config.ts"),
      [
        'import { boundaries, coreOnlyImports, defineCodingKitConfig, domainPurity } from "coding-kit";',
        "",
        "export default defineCodingKitConfig({",
        '  runtime: ["node"],',
        '  style: "plain",',
        "  packages: {",
        '    "apps/web": { runtime: ["browser"], frontend: "react" },',
        '    "apps/server": { runtime: ["cloudflare-workers"], style: "effect", kind: "service" },',
        "  },",
        "  overrides: [",
        '    domainPurity({ files: ["apps/server/src/domain/**/*.ts"], extraBannedImports: ["^drizzle-orm"] }),',
        '    coreOnlyImports({ files: ["apps/*/src/**/*.{ts,tsx}"], excludeFiles: ["apps/*/src/core/**"] }),',
        "    ...boundaries([",
        "      {",
        '        files: ["apps/server/src/features/billing/**/*.ts"],',
        '        disallow: ["^\\\\.\\\\./auth/internal/"],',
        '        message: "Billing must not import auth internals directly.",',
        "      },",
        "    ]),",
        "  ],",
        "});",
        "",
      ].join("\n"),
    );

    // 1. Web non-core file: MUST keep the web package's `zod` -> `zod/mini` ban AND enforce coreOnlyImports (`pg`).
    writeFileSync(
      join(monoDir, "apps", "web", "src", "page.tsx"),
      ['import { z } from "zod";', 'import { Pool } from "pg";', "export const out = [z, Pool];", ""].join("\n"),
    );
    // 2. Web core file: exempt from coreOnlyImports (`pg`), STILL enforces the web package's `zod` ban.
    writeFileSync(join(monoDir, "apps", "web", "src", "core", "db.ts"), ['export { Pool } from "pg";', ""].join("\n"));
    // 3. Domain file: matches BOTH domainPurity (`drizzle-orm`, `node:fs`) AND coreOnlyImports (`pg`).
    writeFileSync(
      join(monoDir, "apps", "server", "src", "domain", "price.ts"),
      [
        'import { readFileSync } from "node:fs";',
        'import { eq } from "drizzle-orm";',
        'import { Pool } from "pg";',
        "export const out = [readFileSync, eq, Pool];",
        "",
      ].join("\n"),
    );
    // 4. Billing feature file: matches BOTH boundaries (`../auth/internal/x`) AND coreOnlyImports (`pg`).
    writeFileSync(
      join(monoDir, "apps", "server", "src", "features", "billing", "query.ts"),
      [
        'import { secret } from "../auth/internal/secret.ts";',
        'import { Pool } from "pg";',
        "export const out = [secret, Pool];",
        "",
      ].join("\n"),
    );

    const webRes = runBin("oxlint", ["-c", "oxlint.config.ts", "--format=json", "apps/web/src/page.tsx"], monoDir);
    expect(webRes.status).not.toBe(0);
    const webDiags = (JSON.parse(webRes.output) as { diagnostics: { code: string; message: string; help?: string }[] })
      .diagnostics;
    expect(
      webDiags.some(
        (d) =>
          d.code === "eslint(no-restricted-imports)" &&
          d.message.includes("'zod'") &&
          (d.message.includes("zod/mini") || (d.help ?? "").includes("zod/mini")),
      ),
      JSON.stringify(webDiags, null, 2),
    ).toBe(true);
    expect(webDiags.some((d) => d.code === "coding-kit(import-boundaries)" && d.message.includes("`pg`"))).toBe(true);

    const coreRes = runBin("oxlint", ["-c", "oxlint.config.ts", "--format=json", "apps/web/src/core/db.ts"], monoDir);
    expect(coreRes.status, coreRes.output).toBe(0);

    const domainRes = runBin(
      "oxlint",
      ["-c", "oxlint.config.ts", "--format=json", "apps/server/src/domain/price.ts"],
      monoDir,
    );
    expect(domainRes.status).not.toBe(0);
    const domainDiags = (JSON.parse(domainRes.output) as { diagnostics: { code: string; message: string }[] })
      .diagnostics;
    expect(domainDiags.some((d) => d.code === "coding-kit(import-boundaries)" && d.message.includes("`node:fs`"))).toBe(
      true,
    );
    expect(
      domainDiags.some((d) => d.code === "coding-kit(import-boundaries)" && d.message.includes("`drizzle-orm`")),
    ).toBe(true);
    expect(domainDiags.some((d) => d.code === "coding-kit(import-boundaries)" && d.message.includes("`pg`"))).toBe(
      true,
    );

    const billingRes = runBin(
      "oxlint",
      ["-c", "oxlint.config.ts", "--format=json", "apps/server/src/features/billing/query.ts"],
      monoDir,
    );
    expect(billingRes.status).not.toBe(0);
    const billingDiags = (JSON.parse(billingRes.output) as { diagnostics: { code: string; message: string }[] })
      .diagnostics;
    expect(
      billingDiags.some(
        (d) => d.code === "coding-kit(import-boundaries)" && d.message.includes("`../auth/internal/secret.ts`"),
      ),
    ).toBe(true);
    expect(billingDiags.some((d) => d.code === "coding-kit(import-boundaries)" && d.message.includes("`pg`"))).toBe(
      true,
    );

    const printed = runBin("oxlint", ["-c", "oxlint.config.ts", "--print-config"], monoDir);
    expect(printed.status, printed.output).toBe(0);
    const checked = checkEffectiveConfig(JSON.parse(printed.output));
    expect(checked.ok, checked.violations.join("\n")).toBe(true);
  });

  it("enforces each package's own picks in real oxlint, nearest package wins, and root keys never leak", () => {
    const stackDir = join(root, "mono-stack");
    const files: Record<string, string> = {
      // Root files outside every package: a plain Node CLI.
      "scripts/build.ts": 'import { Effect } from "effect";\nconsole.log("built");\nexport const out = Effect;\n',
      // Effect + zod + Hono: a deep `effect/Schema` import is the second way to validate.
      "apps/api/src/schema.ts": 'import * as Schema from "effect/Schema";\nexport const out = Schema;\n',
      "apps/api/src/ok.ts":
        'import { Effect } from "effect";\nimport { Hono } from "hono";\nimport { z } from "zod";\nexport const out = [Effect, Hono, z];\n',
      "apps/api/src/log.ts": 'export function hello(): void {\n  console.log("hello");\n}\n',
      // Effect server: Hono is the second way to serve HTTP, zod the second schema library.
      "apps/effect-api/src/server.ts":
        'import { Hono } from "hono";\nimport { z } from "zod";\nexport const out = [Hono, z];\n',
      "apps/effect-api/src/ok.ts":
        'import { Schema } from "effect";\nimport { HttpRouter } from "effect/http";\nexport const out = [Schema, HttpRouter];\n',
      // Effect UI: React is the second way to render.
      "apps/ui/src/view.ts": 'import { useState } from "react";\nexport const out = useState;\n',
      // A nested package is its own package: plain style, so `effect` is the second way to structure code.
      "apps/api/tools/gen/src/gen.ts":
        'import { Effect } from "effect";\nconsole.log("generated");\nexport const out = Effect;\n',
      // Astro: zod comes from `astro/zod`, env from `astro:env`, and an Action that reads input declares `input`.
      "apps/site/src/pages/index.astro":
        '---\nimport { z } from "zod";\nconst key = import.meta.env.SECRET_KEY;\n---\n<p>{key}{z.string()}</p>\n',
      "apps/site/src/actions/index.ts": [
        'import { defineAction } from "astro:actions";',
        'import { z } from "astro/zod";',
        "export const server = {",
        "  like: defineAction({ input: z.object({ id: z.string() }), handler: async ({ id }) => id }),",
        "  unchecked: defineAction({ handler: async (input) => input }),",
        "};",
        "",
      ].join("\n"),
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(stackDir, file)), { recursive: true });
      writeFileSync(join(stackDir, file), text);
    }
    writeFileSync(
      join(stackDir, "oxlint.config.ts"),
      [
        'import { defineCodingKitConfig } from "coding-kit";',
        "",
        "export default defineCodingKitConfig({",
        '  runtime: ["node"],',
        '  style: "plain",',
        '  kind: "cli",',
        "  packages: {",
        '    "apps/api": { runtime: ["node"], style: "effect", schema: "zod", server: "hono" },',
        '    "apps/api/tools/gen": { runtime: ["node"], style: "plain", kind: "cli" },',
        '    "apps/effect-api": { runtime: ["bun"], server: "effect-server" },',
        '    "apps/ui": { runtime: ["browser"], frontend: "effect-ui" },',
        '    "apps/site": { runtime: ["node", "browser"], framework: "astro" },',
        "  },",
        "});",
        "",
      ].join("\n"),
    );

    // One oxlint run over every file, then each file's diagnostics.
    const res = runBin("oxlint", ["-c", "oxlint.config.ts", "--format=json", ...Object.keys(files)], stackDir);
    const all = (
      JSON.parse(res.output) as { diagnostics: { filename: string; code: string; message: string; help?: string }[] }
    ).diagnostics;
    const lint = (file: string): { code: string; message: string; help?: string }[] =>
      all.filter((d) => d.filename === file);
    const bans = (file: string): string[] =>
      lint(file)
        .filter((d) => d.code === "eslint(no-restricted-imports)")
        .map((d) => `${d.message} ${d.help ?? ""}`);

    const rootDiags = lint("scripts/build.ts");
    expect(rootDiags.map((d) => d.code)).toEqual(["eslint(no-restricted-imports)"]);
    expect(`${rootDiags[0]?.message} ${rootDiags[0]?.help ?? ""}`).toContain('style: "effect"');

    expect(bans("apps/api/src/schema.ts").join("\n")).toContain("effect/Schema");
    expect(lint("apps/api/src/ok.ts"), "effect + hono + zod are this package's picks").toEqual([]);
    // The root's `kind: "cli"` allows console only in the root's own files.
    expect(
      lint("apps/api/src/log.ts")
        .map((d) => d.code)
        .toSorted(),
    ).toEqual(["coding-kit(structured-logs)", "eslint(no-console)"]);

    const effectServerBans = bans("apps/effect-api/src/server.ts");
    expect(effectServerBans.some((b) => b.includes("'hono'"))).toBe(true);
    expect(effectServerBans.some((b) => b.includes("'zod'"))).toBe(true);
    expect(lint("apps/effect-api/src/ok.ts"), "Effect Schema and HttpRouter are this package's picks").toEqual([]);

    expect(bans("apps/ui/src/view.ts").some((b) => b.includes("'react'"))).toBe(true);
    // The nested CLI package wins over apps/api: plain style, and console allowed.
    const genDiags = lint("apps/api/tools/gen/src/gen.ts");
    expect(genDiags.map((d) => d.code)).toEqual(["eslint(no-restricted-imports)"]);
    expect(genDiags[0]?.message ?? "").toContain("effect");

    const page = lint("apps/site/src/pages/index.astro");
    expect(page.map((d) => d.code).toSorted()).toEqual([
      "coding-kit(env-only-in-config)",
      "eslint(no-restricted-imports)",
    ]);
    expect(bans("apps/site/src/pages/index.astro")[0]).toContain("astro/zod");
    expect(page.find((d) => d.code === "coding-kit(env-only-in-config)")?.message).toContain("astro:env/server");
    // `astro:actions` is not installed here, so only the kit's own rules are read.
    const actions = lint("apps/site/src/actions/index.ts").filter((d) => d.code.startsWith("coding-kit("));
    expect(actions.map((d) => d.code)).toEqual(["coding-kit(require-server-input-validation)"]);
  });

  it("bundles the coding-kit skill in the packed tarball in sync with repo skills/", () => {
    const packagedSkill = readFileSync(
      join(root, "node_modules", "coding-kit", "skills", "coding-kit", "SKILL.md"),
      "utf8",
    );
    const sourceSkill = readFileSync(join(resolve(pkgRoot, "../../.."), "skills", "coding-kit", "SKILL.md"), "utf8");
    expect(packagedSkill).toBe(sourceSkill);
  });
});
