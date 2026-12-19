import { describe, expect, it } from "vitest";
import {
  CLS_BUDGET,
  CLS_OBSERVER_INIT_SCRIPT,
  CLS_READ_SCRIPT,
  MOBILE_VIEWPORT,
  evaluateCls,
  measurePageCls,
  type LayoutShiftRecord,
  type PlaywrightLikePage,
} from "./cls.ts";

describe("CLS layout-stability gate", () => {
  it("ignores input-driven shifts and fails when unexpected shifts exceed 0.001", () => {
    const clean = evaluateCls([
      { value: 0.05, hadRecentInput: true, startTime: 120 },
      { value: 0.0004, hadRecentInput: false, startTime: 300 },
    ]);
    expect(clean.passed).toBe(true);
    expect(clean.cls).toBe(0.0004);
    expect(clean.shiftCount).toBe(1);

    const jittery = evaluateCls([
      { value: 0.0008, hadRecentInput: false, startTime: 250 },
      { value: 0.0007, hadRecentInput: false, startTime: 610 },
    ]);
    expect(jittery.passed).toBe(false);
    expect(jittery.cls).toBe(0.0015);
    expect(jittery.summary).toContain("exceeded budget 0.001");
  });

  it("arms the observer before navigation and collects shifts through post-load interactions", async () => {
    const events: string[] = [];
    const recorded: LayoutShiftRecord[] = [];
    const fakePage: PlaywrightLikePage = {
      async addInitScript(script) {
        expect(script).toBe(CLS_OBSERVER_INIT_SCRIPT);
        events.push("init");
      },
      async goto(url, opts) {
        events.push(`goto:${url}:${opts?.waitUntil ?? ""}`);
        recorded.push({ value: 0.0002, hadRecentInput: false, startTime: 100 });
      },
      async evaluate<T>(script: string): Promise<T> {
        expect(script).toBe(CLS_READ_SCRIPT);
        events.push("read");
        return recorded as unknown as T;
      },
    };

    const report = await measurePageCls(fakePage, {
      url: "/inbox",
      onLoaded: async () => {
        events.push("theme-toggle");
        recorded.push({ value: 0.003, hadRecentInput: false, startTime: 500 });
      },
    });

    expect(events).toEqual(["init", "goto:/inbox:load", "theme-toggle", "read"]);
    expect(MOBILE_VIEWPORT).toEqual({ width: 390, height: 844 });
    expect(CLS_BUDGET).toBe(0.001);
    expect(report.supported).toBe(true);
    expect(report.passed).toBe(false);
    expect(report.cls).toBe(0.0032);
  });

  it("computes W3C max session windows (1s gap / 5s cap) and fails closed on unsupported engines", () => {
    // Two 0.0008 shifts separated by >1000ms belong to separate session windows -> max window = 0.0008 (passes 0.001).
    const splitWindows = evaluateCls([
      { value: 0.0008, hadRecentInput: false, startTime: 100 },
      { value: 0.0008, hadRecentInput: false, startTime: 1_500 },
    ]);
    expect(splitWindows.cls).toBe(0.0008);
    expect(splitWindows.passed).toBe(true);

    // Shifts spanning >5000ms from window start split into a fresh window.
    const cappedWindow = evaluateCls([
      { value: 0.0004, hadRecentInput: false, startTime: 0 },
      { value: 0.0004, hadRecentInput: false, startTime: 900 },
      { value: 0.0004, hadRecentInput: false, startTime: 1_800 },
      { value: 0.0004, hadRecentInput: false, startTime: 2_700 },
      { value: 0.0004, hadRecentInput: false, startTime: 3_600 },
      { value: 0.0004, hadRecentInput: false, startTime: 4_500 },
      { value: 0.0009, hadRecentInput: false, startTime: 5_200 },
    ]);
    expect(cappedWindow.cls).toBe(0.0024);

    // Unsupported engine (e.g. WebKit without layout-shift PerformanceObserver) must NOT pass silently.
    const unsupported = evaluateCls({ supported: false, entries: [] });
    expect(unsupported.supported).toBe(false);
    expect(unsupported.passed).toBe(false);
    expect(unsupported.summary).toContain("unsupported");

    // Bare empty array without explicit `{ supported: true, entries: [] }` must fail closed.
    const bareEmpty = evaluateCls([]);
    expect(bareEmpty.supported).toBe(false);
    expect(bareEmpty.passed).toBe(false);
    expect(evaluateCls({ supported: true, entries: [] }).passed).toBe(true);

    // Exact 1,000ms gap starts a NEW session window (strict `< 1000`, matching web-vitals).
    const exact1s = evaluateCls([
      { value: 0.0007, hadRecentInput: false, startTime: 0 },
      { value: 0.0007, hadRecentInput: false, startTime: 1_000 },
    ]);
    expect(exact1s.cls).toBe(0.0007);
    expect(exact1s.passed).toBe(true);

    // Exact 5,000ms span starts a NEW session window (strict `< 5000`, matching web-vitals).
    const exact5s = evaluateCls([
      { value: 0.0002, hadRecentInput: false, startTime: 0 },
      { value: 0.0002, hadRecentInput: false, startTime: 900 },
      { value: 0.0002, hadRecentInput: false, startTime: 1_800 },
      { value: 0.0002, hadRecentInput: false, startTime: 2_700 },
      { value: 0.0002, hadRecentInput: false, startTime: 3_600 },
      { value: 0.0002, hadRecentInput: false, startTime: 4_500 },
      { value: 0.0009, hadRecentInput: false, startTime: 5_000 },
    ]);
    expect(exact5s.cls).toBe(0.0012);

    // Raw comparison before display rounding: 0.0010004 must FAIL a 0.001 budget.
    const justOver = evaluateCls([{ value: 0.0010004, hadRecentInput: false, startTime: 100 }], 0.001);
    expect(justOver.passed).toBe(false);
  });
});
