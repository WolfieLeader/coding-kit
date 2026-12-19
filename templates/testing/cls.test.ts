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
    expect(report.passed).toBe(false);
    expect(report.cls).toBe(0.0032);
  });
});
