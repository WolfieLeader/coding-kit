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
// (spreading `...configDefaults.forceRerunTriggers` from `vitest/config`). Vitest matches them against absolute
// paths, so `**/` also finds the lockfile of the workspace around this package.
import { availableParallelism } from "node:os";

// Half the cores. Of two, Vitest itself needs the other one.
const workerCap = availableParallelism() <= 2 ? 1 : "50%";

export const vitestConfig = {
  test: {
    environment: "node",
    pool: "forks",
    maxWorkers: workerCap,
    env: {
      TZ: "UTC",
      LC_ALL: "C",
    },
    include: ["src/**/*.{test,spec}.ts", "test/**/*.{test,spec}.ts", "tests/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/dist/**", ".worktrees/**", "e2e/**"],
    forceRerunTriggers: [
      "**/package.json",
      "**/pnpm-lock.yaml",
      "**/pnpm-workspace.yaml",
      "**/vitest.config.*",
      "**/vite.config.*",
    ],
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
