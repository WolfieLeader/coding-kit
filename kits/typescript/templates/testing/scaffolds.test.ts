import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { drizzleConfig } from "../setups/drizzle.config.ts";
import { e2eConfig } from "./e2e.config.ts";

const MODULES = resolve(import.meta.dirname, "../../coding-kit/node_modules");

it("sets no Drizzle Kit option that 1.0 took out", () => {
  // `Config` in drizzle-kit 1.0.0-rc.6 has no `strict`, so `defineConfig({ strict: true })` doesn't compile.
  expect(drizzleConfig).not.toHaveProperty("strict");
});

it("waits for the route that the kit's service answers on", () => {
  const service = readFileSync(join(import.meta.dirname, "../setups/hono-service.ts"), "utf8");
  for (const { app } of e2eConfig.targets) {
    const { pathname } = new URL(app.readyUrl);
    expect(service).toContain(`\`${pathname}\``);
  }
});

describe("the Playwright config", () => {
  const load = async (url: string | undefined): Promise<Readonly<Record<string, unknown>>> => {
    vi.resetModules();
    vi.stubEnv("E2E_BASE_URL", url);
    return (await import("./playwright.config.ts")).playwrightConfig;
  };
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("starts no server when the tests run against a deployed app", async () => {
    const config = await load("https://staging.example.com");
    expect(config).not.toHaveProperty("webServer");
    expect(config).toMatchObject({ use: { baseURL: "https://staging.example.com" } });
  });

  // A workflow sets a variable that has no value to "".
  it.each([undefined, ""])("starts the app when E2E_BASE_URL is %j", async (url) => {
    const local = "http://127.0.0.1:3000";
    expect(await load(url)).toMatchObject({ use: { baseURL: local }, webServer: { url: local } });
  });
});

describe("the database posture test", () => {
  const TEMPLATE = join(import.meta.dirname, "db-posture.test.ts");

  /** Runs the test as a project that copied it does, with `connect()` written as given. */
  const run = (connect?: string): { readonly status: number | null; readonly said: string } => {
    const dir = mkdtempSync(join(tmpdir(), "db-posture-"));
    try {
      const copy = join(dir, "db-posture.test.ts");
      cpSync(TEMPLATE, copy);
      symlinkSync(MODULES, join(dir, "node_modules"));
      if (connect !== undefined) {
        const text = readFileSync(copy, "utf8");
        const wired = text.replace(/(function connect\(\)[^{]*\{\n)[\s\S]*?\n\}\n/, `$1${connect}\n}\n`);
        expect(wired).not.toBe(text);
        writeFileSync(copy, wired);
      }
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [join(MODULES, "vitest/vitest.mjs"), "run", "--root", dir],
        { cwd: dir, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } },
      );
      return { status, said: stdout + stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const answering = (zone: string): string =>
    `return Promise.resolve({ query: async (sql: string) =>
      sql.includes("TimeZone") ? [{ tz: "${zone}" }]
      : sql.includes("pg_roles") ? [{ role: "app", rolsuper: false, rolbypassrls: false }]
      : [{ can_truncate: false }] });`;

  it("fails until it is connected to a database, and says so", () => {
    const { status, said } = run();
    expect(said).toContain("This test has checked no database yet");
    expect(said).toMatch(/Tests {2}1 failed \| 3 passed/);
    expect(status).toBe(1);
  }, 30_000);

  it("then says what the database gets wrong, and passes when that is nothing", () => {
    const paris = run(answering("Europe/Paris"));
    expect(paris.said).toContain('got \\"Europe/Paris\\"');
    expect(paris.status).toBe(1);
    expect(run(answering("UTC"))).toMatchObject({ status: 0 });
  }, 60_000);
});
