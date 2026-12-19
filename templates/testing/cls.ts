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
 * test("home stays jitter-free on cold load and slow API settlement", async ({ page }) => {
 *   await page.setViewportSize(MOBILE_VIEWPORT);
 *   const report = await measurePageCls(page, {
 *     url: "/",
 *     onLoaded: async (p) => {
 *       // Wait for deferred API hydration / font swap (note: W3C CLS ignores shifts within
 *       // 500ms of a user click via `hadRecentInput: true`, so test click-triggered layout
 *       // stability separately via element bounding-box assertions).
 *       await p.waitForSelector?.("[data-ready='true']");
 *     },
 *   });
 *   expect(report.supported, report.summary).toBe(true);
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

export type ClsRawSnapshot = {
  readonly supported: boolean;
  readonly entries: readonly LayoutShiftRecord[];
};

export type ClsReport = {
  readonly supported: boolean;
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
 * Explicitly records `supported: false` on engines without the Layout Instability API
 * (such as WebKit or Firefox) so callers never mistake an unsupported engine for `CLS = 0`.
 */
export const CLS_OBSERVER_INIT_SCRIPT = `(() => {
  const entries = [];
  const state = { supported: false, observer: null, entries };
  window.__codingKitClsState = state;
  if (typeof PerformanceObserver === "undefined") return;
  const supportedTypes = Array.isArray(PerformanceObserver.supportedEntryTypes)
    ? PerformanceObserver.supportedEntryTypes
    : [];
  if (!supportedTypes.includes("layout-shift")) return;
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
    state.supported = true;
    state.observer = observer;
  } catch {
    state.supported = false;
  }
})();`;

/**
 * Wait two animation frames for pending paints to settle, drain any buffered entries via
 * `observer.takeRecords()`, and return `{ supported, entries }`.
 */
export const CLS_READ_SCRIPT = `(() => new Promise((resolve) => {
  const finish = () => {
    const state = window.__codingKitClsState;
    if (!state || typeof state !== "object") {
      resolve({ supported: false, entries: [] });
      return;
    }
    if (state.observer && typeof state.observer.takeRecords === "function") {
      for (const entry of state.observer.takeRecords()) {
        state.entries.push({
          value: Number(entry.value || 0),
          hadRecentInput: Boolean(entry.hadRecentInput),
          startTime: Number(entry.startTime || 0),
        });
      }
    }
    resolve({ supported: Boolean(state.supported), entries: state.entries.slice() });
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(finish));
  } else {
    finish();
  }
}))()`;

const SESSION_WINDOW_MAX_GAP_MS = 1_000;
const SESSION_WINDOW_MAX_DURATION_MS = 5_000;

/**
 * Compute Cumulative Layout Shift per the W3C Layout Instability / Core Web Vitals
 * maximum session window algorithm (matching `web-vitals` `LayoutShiftManager.ts`):
 * - Fails closed when `supported: false` OR when passed a bare empty array `[]` (callers must
 *   pass `{ supported: true, entries: [] }` from `CLS_READ_SCRIPT` to prove the observer ran).
 * - Ignores shifts with `hadRecentInput: true` or `value <= 0`.
 * - Groups shifts in chronological order into session windows with gap `< 1000ms` and total
 *   window span `< 5000ms` from the first shift in the window.
 * - Compares the raw maximum session window sum against `budget` before rounding for display.
 */
export function evaluateCls(
  input: readonly LayoutShiftRecord[] | ClsRawSnapshot,
  budget: number = CLS_BUDGET,
): ClsReport {
  if (Array.isArray(input) && input.length === 0) {
    return {
      supported: false,
      cls: Number.NaN,
      shiftCount: 0,
      passed: false,
      budget,
      shifts: [],
      summary:
        "CLS measurement unverified: bare empty array passed without `{ supported: true, entries: [] }` snapshot from CLS_READ_SCRIPT",
    };
  }
  const supported = Array.isArray(input) ? true : (input as ClsRawSnapshot).supported;
  const entries: readonly LayoutShiftRecord[] = Array.isArray(input) ? input : (input as ClsRawSnapshot).entries;

  if (!supported) {
    return {
      supported: false,
      cls: Number.NaN,
      shiftCount: 0,
      passed: false,
      budget,
      shifts: [],
      summary: "CLS measurement unsupported in this browser engine (PerformanceObserver lacks layout-shift)",
    };
  }

  const unexpected = entries
    .filter((entry) => !entry.hadRecentInput && entry.value > 0)
    .toSorted((a, b) => a.startTime - b.startTime);

  let maxWindowScore = 0;
  let windowScore = 0;
  let windowStart = 0;
  let prevStart = 0;

  for (const entry of unexpected) {
    // Strict `<` matches W3C / GoogleChrome/web-vitals LayoutShiftManager.ts (gap < 1000 && span < 5000).
    const continuesWindow =
      windowScore > 0 &&
      entry.startTime - prevStart < SESSION_WINDOW_MAX_GAP_MS &&
      entry.startTime - windowStart < SESSION_WINDOW_MAX_DURATION_MS;
    if (continuesWindow) {
      windowScore += entry.value;
    } else {
      windowScore = entry.value;
      windowStart = entry.startTime;
    }
    prevStart = entry.startTime;
    if (windowScore > maxWindowScore) {
      maxWindowScore = windowScore;
    }
  }

  // Compare raw score against budget before display rounding so `0.0010004` never slips under `0.001`.
  const passed = maxWindowScore <= budget;
  const cls = Number(maxWindowScore.toFixed(6));
  const summary = passed
    ? `CLS ${String(cls)} <= ${String(budget)} (${String(unexpected.length)} unexpected shifts)`
    : `CLS ${String(maxWindowScore)} exceeded budget ${String(budget)} across ${String(unexpected.length)} unexpected layout shifts`;

  return {
    supported: true,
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
 * drain trailing layout-shift records, and evaluate the maximum session window against `budget`.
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
  const snapshot = await page.evaluate<ClsRawSnapshot | readonly LayoutShiftRecord[]>(CLS_READ_SCRIPT);
  return evaluateCls(snapshot, options.budget ?? CLS_BUDGET);
}
