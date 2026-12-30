import { availableParallelism } from "node:os";

import { configDefaults, defineConfig } from "vitest/config";

// Half the cores. Of two, Vitest itself needs the other one.
const workerCap = availableParallelism() <= 2 ? 1 : "50%";

export default defineConfig({
  test: {
    environment: "node",
    maxWorkers: workerCap,
    include: ["test/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ".worktrees/**"],
    // The limits are there to end a hang. `verify` runs these beside the Go tests, which slows them up to seven times.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    sequence: {
      shuffle: true,
    },
    // `pnpm test` counts what the tests reach, and fails below 90%. The CLI counts as never reached, because
    // its tests start it as a program of its own.
    coverage: {
      include: ["src/**"],
      reporter: [["text", { skipFull: true }]],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
    },
  },
});
