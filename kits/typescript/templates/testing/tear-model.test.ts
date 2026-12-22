import { describe, expect, it } from "vitest";

import { applyLedgerAction, checkLedgerInvariants, type LedgerAction, type LedgerState } from "./tear-model.ts";

describe("tear-model planted-bug invariant check", () => {
  const sequence: readonly LedgerAction[] = [
    { kind: "deposit", amount: 100 },
    { kind: "hold", amount: 60 },
    { kind: "hold", amount: 60 },
  ];

  it("catches the planted over-hold bug (proving the invariant can fail)", () => {
    expect(() => {
      let state: LedgerState = { balance: 0, holds: 0 };
      for (const action of sequence) {
        state = applyLedgerAction(state, action, true);
        checkLedgerInvariants(state);
      }
    }).toThrow(/holds \(120\) exceeded balance \(100\)/);
  });

  it("preserves every invariant on the fixed implementation", () => {
    let state: LedgerState = { balance: 0, holds: 0 };
    for (const action of sequence) {
      state = applyLedgerAction(state, action, false);
      checkLedgerInvariants(state);
    }
    expect(state).toStrictEqual({ balance: 100, holds: 60 });
  });
});
