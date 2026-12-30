import type { CodingKitConfigOptions } from "../src/oxlint/index.ts";

/** Stacks that between them turn on every layer (completeness.test.ts checks), so a rule some layer turns on shows up. */
export const EVERY_LAYER: readonly CodingKitConfigOptions[] = [
  { runtime: ["node"], style: "plain", kind: "service" },
  { runtime: ["bun-compile"], style: "effect", server: "effect-server" },
  { runtime: ["cloudflare-workers"], style: "plain", server: "hono" },
  { runtime: ["browser"], style: "plain", framework: "tanstack-start" },
  { runtime: ["node", "browser"], style: "plain", framework: "nextjs" },
  { runtime: ["node", "browser"], style: "plain", framework: "astro" },
  { runtime: ["node", "browser"], style: "plain", framework: "nuxt" },
  { runtime: ["node", "browser"], style: "plain", framework: "sveltekit" },
  { runtime: ["browser"], style: "effect", frontend: "effect-ui" },
  { runtime: ["react-native"], style: "plain", framework: "expo", nativeModules: "expo" },
  { runtime: ["node"], style: "plain", kind: "library" },
  { runtime: ["node"], style: "plain", kind: "cli" },
];
