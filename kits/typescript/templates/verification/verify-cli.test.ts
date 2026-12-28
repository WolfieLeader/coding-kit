import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { FeatureSpec } from "./feature-map.ts";
import { comparisonVerdict, runVerification } from "./verify-cli.ts";

describe("runVerification", () => {
  it("marks dry-run probes as skipped (0 passed) and writes dry-run-summary.json separately", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "coding-kit-vcli-dry-"));
    try {
      const summary = await runVerification({
        baseUrl: "http://127.0.0.1:3000",
        outDir,
        dryRun: true,
      });

      expect(summary.dryRun).toBe(true);
      expect(summary.passed).toBe(0);
      expect(summary.failed).toBe(0);
      expect(summary.skipped).toBe(summary.total);
      expect(summary.total).toBeGreaterThan(0);
      expect(existsSync(join(outDir, "dry-run-summary.json"))).toBe(true);
      expect(existsSync(join(outDir, "summary.json"))).toBe(false);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("rejects stale screenshots, missing required artifacts, zero-probe features, and redacts CLI secrets", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "coding-kit-vcli-real-"));
    try {
      // Pre-populate a stale screenshot to ensure the browser probe does not accept it.
      const staleDir = join(outDir, "stale-browser");
      mkdirSync(staleDir, { recursive: true });
      writeFileSync(join(staleDir, "page.png"), "stale-bytes");

      const features: readonly FeatureSpec[] = [
        {
          id: "stale-browser",
          title: "Browser probe that exits 0 without writing a fresh screenshot",
          owner: "web",
          routes: ["/"],
          probes: [
            {
              kind: "browser",
              name: "noop-browser",
              path: "/",
              command: "node",
              args: ["-e", "process.exit(0)"],
              screenshotFile: "page.png",
            },
          ],
          artifacts: [{ name: "page.png", kind: "screenshot", required: true }],
        },
        {
          id: "missing-artifact",
          title: "Passing CLI probe missing a declared required artifact",
          owner: "platform",
          routes: [],
          probes: [
            {
              kind: "cli",
              name: "secret-echo",
              command: "node",
              args: [
                "-e",
                `console.log("ok authorization: superSecretVal123");
                 console.log("Authorization: Bearer superSecretVal123");
                 console.log(JSON.stringify({ accessToken: "superSecretVal123", password: 'a "superSecretVal123' }));`,
              ],
              expectExitCode: 0,
              expectStdoutIncludes: "ok",
            },
          ],
          artifacts: [
            { name: "secret-echo.txt", kind: "text", required: true },
            { name: "never-created.json", kind: "json", required: true },
          ],
        },
        {
          id: "empty-probes",
          title: "Feature declaring zero probes",
          owner: "platform",
          routes: [],
          probes: [],
          artifacts: [],
        },
      ];

      const summary = await runVerification({
        features,
        baseUrl: "http://127.0.0.1:3000?token=secretQuery",
        outDir,
      });

      expect(summary.baseUrl).toBe("http://127.0.0.1:3000/?REDACTED");
      expect(summary.passed).toBe(1);
      expect(summary.failed).toBe(4);

      const cliArtifact = readFileSync(join(outDir, "missing-artifact", "secret-echo.txt"), "utf8");
      expect(cliArtifact).toContain("[REDACTED]");
      expect(cliArtifact).not.toContain("superSecretVal123");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it.each([
    "bearer=SECRET123",
    "Authorization: Token SECRET123",
    '{"password":"SECRET123',
    JSON.stringify({ body: JSON.stringify({ password: "SECRET123" }) }),
    "api_key='SECRET123 x'",
  ])("keeps the secret out of the saved output: %s", async (line) => {
    const outDir = mkdtempSync(join(tmpdir(), "coding-kit-vcli-secret-"));
    try {
      const command = { command: "node", args: ["-e", "console.log(process.argv[1])", line] };
      const probe = { kind: "cli", name: "echo", ...command, expectExitCode: 0, expectStdoutIncludes: "" } as const;
      const artifacts = [{ name: "echo.txt", kind: "text", required: true }] as const;
      await runVerification({
        features: [{ id: "cli", title: "CLI", owner: "platform", routes: [], probes: [probe], artifacts }],
        baseUrl: "http://127.0.0.1:3000",
        outDir,
      });
      const saved = readFileSync(join(outDir, "cli", "echo.txt"), "utf8");
      expect(saved).toContain("[REDACTED]");
      expect(saved).not.toContain("SECRET123");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("reports a command that can't start as a failed probe", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "coding-kit-vcli-missing-"));
    try {
      const { failed, results } = await runVerification({
        features: [
          {
            id: "cli",
            title: "CLI",
            owner: "platform",
            routes: [],
            probes: [
              {
                kind: "cli",
                name: "missing",
                command: "no-such-command",
                args: [],
                expectExitCode: 0,
                expectStdoutIncludes: "ok",
              },
            ],
            artifacts: [],
          },
        ],
        baseUrl: "http://127.0.0.1:3000",
        outDir,
      });
      expect(failed).toBe(1);
      expect(results[0]?.detail).toContain("ENOENT");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal in feature IDs", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "coding-kit-vcli-path-"));
    try {
      const bad: readonly FeatureSpec[] = [
        {
          id: "../escape",
          title: "Bad id",
          owner: "platform",
          routes: [],
          probes: [],
          artifacts: [],
        },
      ];
      await expect(runVerification({ features: bad, baseUrl: "http://127.0.0.1:3000", outDir })).rejects.toThrow(
        RangeError,
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});

describe("phone proof", () => {
  it("records at the mobile viewport size and saves only after closing", async () => {
    const { openPhoneContext, finishRecording } = await import("./phone-context.ts");
    const events: string[] = [];
    const context = {
      close: async () => {
        events.push("close");
      },
    };
    const browser = {
      newContext: async (options: { userAgent: string }) => {
        const viewport = { width: 390, height: 844 };
        expect(options.userAgent).toContain("Mobile");
        expect(options).toMatchObject({
          viewport,
          isMobile: true,
          hasTouch: true,
          recordVideo: { size: viewport, dir: "proof" },
        });
        return context;
      },
    };
    const page = {
      video: () => ({
        saveAs: async (file: string) => {
          events.push(file);
        },
        delete: async () => {
          events.push("delete");
        },
      }),
    };
    await finishRecording(await openPhoneContext(browser, "proof/order.webm"), page, "proof/order.webm");
    expect(events).toStrictEqual(["close", "proof/order.webm", "delete"]);
    await expect(finishRecording(context, { video: () => null }, "missing.webm")).rejects.toThrow(/recording/);
    expect(events.at(-1)).toBe("close");
    await openPhoneContext({
      newContext: async (options) => {
        expect(options).not.toHaveProperty("recordVideo");
        return context;
      },
    });
  });

  it.each([
    ["failed", "passed", "fixed"],
    ["passed", "failed", "regressed"],
    ["passed", "passed", "unchanged"],
    ["failed", "failed", "still failing"],
    ["skipped", "passed", "inconclusive"],
    ["failed", "skipped", "inconclusive"],
    [undefined, "passed", "inconclusive"],
  ] as const)("compares %s to %s", (before, after, expected) => {
    expect(comparisonVerdict(before, after)).toBe(expected);
  });

  it("requires fresh video only when recording is requested", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "phone-proof-"));
    try {
      const features: FeatureSpec[] = [
        {
          id: "orders",
          title: "Orders",
          owner: "web",
          routes: ["/"],
          artifacts: [],
          probes: [
            {
              kind: "browser",
              name: "orders",
              path: "/",
              screenshotFile: "orders.png",
              command: "node",
              args: ["-e", "require('node:fs').writeFileSync(process.env.VERIFY_SCREENSHOT_PATH, 'screen')"],
            },
          ],
        },
      ];
      const options = { features, baseUrl: "http://127.0.0.1", outDir };
      expect((await runVerification(options)).passed).toBe(1);
      expect((await runVerification({ ...options, record: true })).failed).toBe(1);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
