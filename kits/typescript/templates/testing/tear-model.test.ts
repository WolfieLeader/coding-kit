import { describe, expect, it } from "vitest";

import {
  LEDGER_BUG,
  applyLedgerAction,
  checkLedgerInvariants,
  ledgerActions,
  ledgerHooks,
  type LedgerAction,
  type LedgerState,
} from "./tear-model.ts";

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

/** Every sequence of actions, the shortest first. */
function* sequences(maxLength: number): Generator<readonly LedgerAction[]> {
  let longest: readonly (readonly LedgerAction[])[] = [[]];
  for (let length = 1; length <= maxLength; length += 1) {
    longest = longest.flatMap((before) => ledgerActions.map((action) => [...before, action]));
    yield* longest;
  }
}

/** One trial, as `tear test` runs it: open, act, observe and check after each step, close. */
function trial(actions: readonly LedgerAction[], bug?: string): string | undefined {
  const app = ledgerHooks.open(bug === undefined ? {} : { bug });
  try {
    for (const action of actions) {
      const reply = ledgerHooks.act(app, action);
      const seen = ledgerHooks.observe(app);
      expect(reply).toStrictEqual(seen);
      checkLedgerInvariants(seen);
    }
    return undefined;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Invariant violated")) return error.message;
    throw error;
  } finally {
    ledgerHooks.close(app);
  }
}

describe("tear-model host", () => {
  it("holds its invariants for every sequence of five actions", () => {
    const failing = [...sequences(5)].filter((actions) => trial(actions) !== undefined);
    expect(failing).toStrictEqual([]);
  });

  it("fails with the planted bug, at the shortest sequence that `tear test` shrinks to", () => {
    const first = [...sequences(3)].find((actions) => trial(actions, LEDGER_BUG) !== undefined);
    expect(first).toStrictEqual([{ kind: "hold", amount: 1 }]);
  });

  it("plants no other bug than its own", () => {
    expect(trial([{ kind: "hold", amount: 1 }], "another")).toBeUndefined();
  });

  it("opens a fresh app for each trial", () => {
    const used = ledgerHooks.open({});
    ledgerHooks.act(used, { kind: "deposit", amount: 5 });
    expect(ledgerHooks.observe(ledgerHooks.open({}))).toStrictEqual({ balance: 0, holds: 0 });
  });
});
