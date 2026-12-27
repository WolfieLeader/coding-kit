// Copy-and-adapt `e2e` (https://github.com/e2e-inc/e2e) configuration for web and mobile.
//
// Design rules:
// - Combine deterministic locators (`expect(screen.getByRole(...))`) with natural-language
//   `agent.act(...)` steps where helpful.
// - Commit `.e2e/cache/` recordings and run `npx e2e run --strict-cache` in CI so release gates
//   replay `agent.act(...)` deterministically with zero LLM calls and fail on stale or missing recordings.
// - `--strict-cache` caches `agent.act(...)` only; NEVER use `agent.assert(...)` or `agent.extract(...)`
//   in zero-LLM CI gates — pair every `agent.act(...)` with deterministic locator assertions instead.
// - For mobile apps (Expo / React Native / SwiftUI / Compose), swap or add `@e2e-dev/mobile`
//   as a faster, unified alternative or companion to Maestro flows.
//
// In your repo:
//   import { web } from "@e2e-dev/web";
//   // import { mobile } from "@e2e-dev/mobile";
//   import type { E2EConfig } from "e2e";

const webPort = process.env["E2E_WEB_PORT"] ?? "3000";
const webUrl = `http://127.0.0.1:${webPort}`;

export const e2eConfig = {
  tests: "e2e/agentic/**/*.e2e.ts",
  output: ".e2e",
  workers: 1,
  targets: [
    {
      name: "web",
      // Replace with: engine: web({ viewport: { width: 390, height: 844 } }),
      engine: { kind: "web", viewport: { width: 390, height: 844 } },
      app: {
        url: webUrl,
        readyUrl: `${webUrl}/healthz`,
        command: {
          executable: "pnpm",
          args: ["dev", "--port", webPort],
          cwd: ".",
          startupTimeout: 120_000,
          log: ".e2e/logs/web.log",
        },
      },
    },
    // Optional mobile target (iOS Simulator / Android Emulator via `@e2e-dev/mobile`):
    // {
    //   name: "ios",
    //   engine: mobile({ platform: "ios" }),
    //   app: { bundleId: "com.example.app" },
    // },
  ],
} as const;

export default e2eConfig;
