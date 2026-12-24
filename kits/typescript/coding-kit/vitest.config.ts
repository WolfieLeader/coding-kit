import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // The limits are there to end a hang. `verify` runs these beside the Go tests, which slows them up to seven times.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    sequence: {
      shuffle: true,
    },
    // `pnpm test` counts what the tests reach, and fails below these. Raise them when it is more. The CLI
    // counts as never reached, because its tests start it as a program of its own.
    coverage: {
      include: ["src/**"],
      reporter: [["text", { skipFull: true }]],
      thresholds: { lines: 98, statements: 96, functions: 98, branches: 90 },
    },
  },
});
