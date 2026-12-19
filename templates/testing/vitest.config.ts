// Copy-and-adapt Vitest 5 configuration (Node 26 default).
//
// For Cloudflare Workers packages, use `@cloudflare/vitest-plugin`
// (replaces the deprecated `@cloudflare/vitest-pool-workers`):
//
//   import { cloudflareTest } from "@cloudflare/vitest-plugin";
//   export default defineConfig({
//     plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
//   });

export const vitestConfig = {
  test: {
    environment: "node",
    pool: "forks",
    env: {
      TZ: "UTC",
      LC_ALL: "C",
    },
    include: ["src/**/*.{test,spec}.ts", "test/**/*.{test,spec}.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "e2e/**"],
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
