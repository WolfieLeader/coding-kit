/**
 * Copy-and-adapt TanStack Start + TanStack Query + React 19 (+ React Compiler) defaults.
 *
 * Vite 8 plugin ordering in `vite.config.ts`:
 *   import { tanstackStart } from "@tanstack/react-start/plugin/vite";
 *   import react from "@vitejs/plugin-react";
 *   import tailwindcss from "@tailwindcss/vite";
 *   import { defineConfig } from "vite";
 *
 *   export default defineConfig({
 *     plugins: [
 *       tanstackStart(),
 *       // React Compiler: `pnpm add -D oxc-transform-react`, with `@vitejs/plugin-react` 6.4 or later. Its inline Babel
 *       // option is gone since 6.0.
 *       react({ compiler: true }),
 *       tailwindcss(),
 *     ],
 *   });
 *
 * Router + Query SSR hydration (`src/router.tsx`):
 *   const queryClient = new QueryClient({ defaultOptions: tanstackQueryDefaults });
 *   setupRouterSsrQueryIntegration({ router, queryClient });
 */

export const tanstackQueryDefaults = {
  queries: {
    // Avoid immediate client-side refetches right after SSR hydration.
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: (failureCount: number, error: unknown): boolean => {
      // A page on the server would wait for each try and the pause before it. The browser tries again.
      if (!("window" in globalThis)) return false;
      // Never retry client errors (4xx); retry transient network/5xx at most twice.
      if (typeof error === "object" && error !== null && "status" in error) {
        const status = (error as { readonly status?: unknown }).status;
        if (typeof status === "number" && status >= 400 && status < 500) {
          return false;
        }
      }
      return failureCount < 2;
    },
  },
  mutations: {
    retry: false,
  },
} as const;
