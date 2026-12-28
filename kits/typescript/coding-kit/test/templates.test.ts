import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { tanstackQueryDefaults } from "../../templates/setups/tanstack-start.ts";

const setups = join(import.meta.dirname, "../../templates/setups");

describe("pnpm-workspace.yaml", () => {
  // With `trustPolicyIgnoreAfter: 1440`, pnpm skipped the check for each version older than a day, and
  // `minimumReleaseAge: 1440` refuses each younger one, so no version was ever checked.
  it("checks the trust of every version", () => {
    const text = readFileSync(join(import.meta.dirname, "../../templates/pnpm-workspace.yaml"), "utf8");
    expect(text).toMatch(/^minimumReleaseAge: 1440$/m);
    expect(text).toMatch(/^trustPolicy: no-downgrade$/m);
    expect(text).not.toMatch(/^trustPolicyIgnoreAfter:/m);
  });

  // Many projects have it below them, so it is the first version that this policy refuses.
  it("names the version of chokidar that lost its provenance, and why it is refused", () => {
    const text = readFileSync(join(import.meta.dirname, "../../templates/pnpm-workspace.yaml"), "utf8");
    expect(text).toMatch(/^# trustPolicyExclude:\n(?:#.*\n)*# {3}- "chokidar@4\.0\.3"$/m);
    expect(text).toContain("4.0.1 has a provenance attestation");
  });
});

describe("docker-compose.dev.yml", () => {
  const kits = join(import.meta.dirname, "../../..");
  const compose = join(setups, "docker-compose.dev.yml");

  // On a newer release than production, a query that only the newer one has works until it is deployed.
  it("runs the PostgreSQL release that the SQL kit's check targets", () => {
    const script = readFileSync(join(kits, "sql/scripts/check-migrations.sh"), "utf8");
    const floor = /PG_VERSION:-(\d+)\./.exec(script)?.[1];
    expect(floor).toBeDefined();
    expect(readFileSync(compose, "utf8")).toContain(`image: postgres:${floor}-alpine@sha256:`);
  });

  it("passes the Docker kit's check", () => {
    const run = spawnSync(process.execPath, [join(kits, "docker/scripts/check-docker.ts"), compose], {
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
  });
});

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
