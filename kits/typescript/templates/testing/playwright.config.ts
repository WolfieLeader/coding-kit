// Copy-and-adapt Playwright 1.66 E2E configuration (Chromium + WebKit/Mobile Safari + Mobile Chrome).
//
// Design rules:
// - Headless by default so automated runs never steal desktop focus.
// - Never use `page.waitForTimeout(...)` (banned by `coding-kit/no-real-time-wait-in-tests`);
//   rely on web-first assertions (`await expect(locator).toBeVisible()`).
// - Include WebKit alongside Chromium for mobile/web apps: desktop Playwright WebKit catches
//   WebKit layout, CSS, RTL, SVG, date, and secure-context bugs Chromium hides. Real iOS Safari
//   OS behaviors (virtual keyboard VisualViewport panning, hardware safe-area insets, dynamic
//   browser chrome, touch-callout sheets, haptics) still require iOS Simulator or real-device QA.
// - Reject stray `--` CLI separators: Playwright ignores arguments after `--` and would run
//   the whole suite instead of a targeted file.
//
// In your repo, wrap with `defineConfig` and `devices` from "@playwright/test":
//   import { defineConfig, devices } from "@playwright/test";

if (process.argv.includes("--")) {
  throw new Error(
    "Playwright ignores arguments after `--` and would run the entire suite. Drop `--` (for example: pnpm exec playwright test e2e/auth.spec.ts).",
  );
}

// As `isCi` in `ts/env.ts` reads it: `CI=false` is no CI job.
const isCi = !["", "0", "false"].includes((process.env["CI"] ?? "").trim().toLowerCase());
// An app that already runs, such as a preview deployment. Without one, Playwright starts the app here.
const deployedURL = process.env["E2E_BASE_URL"] ?? "";
const baseURL = deployedURL === "" ? "http://127.0.0.1:3000" : deployedURL;
// Optional local HTTPS proxy origin for WebKit secure-context APIs (WebAuthn, Clipboard, SW):
const secureBaseURL = process.env["E2E_HTTPS_BASE_URL"] ?? baseURL;
// Only a proxy on this machine may have a certificate that nobody signed.
const secureURL = URL.parse(secureBaseURL);
const isLocalProxy =
  secureURL?.protocol === "https:" && ["localhost", "127.0.0.1", "[::1]"].includes(secureURL.hostname);

export const playwrightConfig = {
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: true,
  failOnFlakyTests: isCi,
  retries: isCi ? 2 : 0,
  workers: isCi ? 2 : undefined,
  timeout: 30_000,
  expect: {
    timeout: 5_000,
  },
  reporter: isCi ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-webkit",
      // In your repo, spread `...devices["iPhone 15"]` (or newest iPhone preset) from `@playwright/test`.
      use: {
        browserName: "webkit",
        baseURL: secureBaseURL,
        ignoreHTTPSErrors: isLocalProxy,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "mobile-chromium",
      // In your repo, spread `...devices["Pixel 7"]` from `@playwright/test`.
      use: {
        browserName: "chromium",
        viewport: { width: 412, height: 915 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  ...(deployedURL === ""
    ? {
        webServer: {
          command: "pnpm dev --port 3000",
          url: baseURL,
          reuseExistingServer: !isCi,
          timeout: 60_000,
        },
      }
    : {}),
} as const;

export default playwrightConfig;
