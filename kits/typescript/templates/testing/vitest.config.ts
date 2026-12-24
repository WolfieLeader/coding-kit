// Copy-and-adapt Vitest 5 configuration (Node 26 default).
//
// For Cloudflare Workers packages, use `@cloudflare/vitest-plugin`
// (replaces the deprecated `@cloudflare/vitest-pool-workers`):
//
//   import { cloudflareTest } from "@cloudflare/vitest-plugin";
//   export default defineConfig({
//     plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
//   });
//
// When using `vitest run --changed`, extend `forceRerunTriggers` with runtime-read fixtures and configs
// (spreading `...configDefaults.forceRerunTriggers` from `vitest/config`).
import { availableParallelism } from "node:os";

const workerCap = availableParallelism() <= 2 ? 2 : "50%";

export const vitestConfig = {
  test: {
    environment: "node",
    pool: "forks",
    // Keep half the machine free on multi-core laptops while using both cores on 2-vCPU CI runners.
    maxWorkers: workerCap,
    env: {
      TZ: "UTC",
      LC_ALL: "C",
    },
    include: ["src/**/*.{test,spec}.ts", "test/**/*.{test,spec}.ts", "tests/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/dist/**", "e2e/**"],
    forceRerunTriggers: ["**/package.json", "**/vitest.config.*", "**/vite.config.*"],
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    passWithNoTests: false,
    testTimeout: 10_000,
    hookTimeout: 15_000,
    // Shuffle test order to catch hidden cross-test state; replay failures with `--sequence.seed=<n>`.
    sequence: {
      shuffle: true,
    },
  },
} as const;

export default vitestConfig;
