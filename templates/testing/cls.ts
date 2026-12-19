/**
 * Zero-CLS (`CLS <= 0.001`) Playwright layout-stability gate.
 *
 * Uses structural Playwright `Page` types so this module stays dependency-free inside
 * `coding-kit` and plugs directly into `@playwright/test` once copied into an app:
 *
 * ```ts
 * import { expect, test } from "@playwright/test";
 * import { CLS_BUDGET, measurePageCls, MOBILE_VIEWPORT } from "./cls.ts";
 *
 * test("home stays jitter-free on cold load, theme switch, and slow API", async ({ page }) => {
 *   await page.setViewportSize(MOBILE_VIEWPORT);
 *   const report = await measurePageCls(page, {
 *     url: "/",
 *     onLoaded: async (p) => {
 *       await p.getByRole("button", { name: /theme/i }).click();
 *     },
 *   });
 *   expect(report.cls, report.summary).toBeLessThanOrEqual(CLS_BUDGET);
 * });
 * ```
 */

export const CLS_BUDGET = 0.001;

export const MOBILE_VIEWPORT = {
  width: 390,
  height: 844,
} as const;

export type LayoutShiftRecord = {
  readonly value: number;
  readonly hadRecentInput: boolean;
  readonly startTime: number;
};

export type ClsReport = {
  readonly cls: number;
  readonly shiftCount: number;
  readonly passed: boolean;
  readonly budget: number;
  readonly shifts: readonly LayoutShiftRecord[];
  readonly summary: string;
};

export type PlaywrightLikePage = {
  addInitScript(script: string): Promise<void>;
  goto(url: string, options?: { readonly waitUntil?: "load" | "domcontentloaded" | "commit" }): Promise<unknown>;
  evaluate<T>(script: string): Promise<T>;
};

/**
 * Browser init script installed before navigation to capture every `layout-shift` entry
 * via `PerformanceObserver` without missing early hydration/font shifts.
 */
export const CLS_OBSERVER_INIT_SCRIPT = `(() => {
  const entries = [];
  window.__codingKitClsEntries = entries;
  if (typeof PerformanceObserver === "undefined") return;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        entries.push({
          value: Number(entry.value || 0),
          hadRecentInput: Boolean(entry.hadRecentInput),
          startTime: Number(entry.startTime || 0),
        });
      }
    });
    observer.observe({ type: "layout-shift", buffered: true });
  } catch {
    // Unsupported browser engines (such as desktop WebKit without Layout Instability API)
    // leave entries empty so callers can detect lack of support explicitly if needed.
  }
})();`;

export const CLS_READ_SCRIPT = `(() => Array.isArray(window.__codingKitClsEntries) ? window.__codingKitClsEntries : [])()`;

/**
 * Compute cumulative layout shift ignoring entries caused within 500ms of user input
 * (`hadRecentInput: true`), matching the W3C Layout Instability specification.
 */
export function evaluateCls(
  entries: readonly LayoutShiftRecord[],
  budget: number = CLS_BUDGET,
): ClsReport {
  const unexpected = entries.filter((entry) => !entry.hadRecentInput && entry.value > 0);
  const cls = Number(unexpected.reduce((sum, entry) => sum + entry.value, 0).toFixed(6));
  const passed = cls <= budget;
  const summary = passed
    ? `CLS ${String(cls)} <= ${String(budget)} (${String(unexpected.length)} unexpected shifts)`
    : `CLS ${String(cls)} exceeded budget ${String(budget)} across ${String(unexpected.length)} unexpected layout shifts`;

  return {
    cls,
    shiftCount: unexpected.length,
    passed,
    budget,
    shifts: unexpected,
    summary,
  };
}

export type MeasurePageClsOptions = {
  readonly url: string;
  readonly budget?: number;
  /** Optional post-load actions (for example, theme toggle or out-of-order delayed API settlement). */
  readonly onLoaded?: (page: PlaywrightLikePage) => Promise<void>;
};

/**
 * Navigate to `url` with the CLS observer armed from byte zero, execute optional interactions,
 * and evaluate the resulting Cumulative Layout Shift against `budget` (default `0.001`).
 */
export async function measurePageCls(
  page: PlaywrightLikePage,
  options: MeasurePageClsOptions,
): Promise<ClsReport> {
  await page.addInitScript(CLS_OBSERVER_INIT_SCRIPT);
  await page.goto(options.url, { waitUntil: "load" });
  if (options.onLoaded !== undefined) {
    await options.onLoaded(page);
  }
  const entries = await page.evaluate<readonly LayoutShiftRecord[]>(CLS_READ_SCRIPT);
  return evaluateCls(entries, options.budget ?? CLS_BUDGET);
}
