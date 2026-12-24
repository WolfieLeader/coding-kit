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
  },
});
