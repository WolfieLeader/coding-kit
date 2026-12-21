// Copy-and-adapt stateful model-based testing pattern for `@anomaly/tear` (https://github.com/anomalyco/tear).
//
// Design rules:
// - Drive the REAL stateful system (not a mock reimplementation) with sequences of actions and
//   assert invariants after every step.
// - Every check must be seen to fail: support a `--plant-bug` switch (or bug fixture) so you prove
//   the model catches the failure, shrinks it to the shortest sequence, and emits a replay token.
// - Save regression replay tokens with `tear export` into your standard Vitest suite.
//
// In your repo (with `@anomaly/tear` installed and named `*.tear.ts`):
//   import { assert, choice, test } from "@anomaly/tear/mbt";
//
// Run:
//   npx tear test e2e/ledger.tear.ts --plant-bug   # must FAIL and print shrunk replay token
//   npx tear test e2e/ledger.tear.ts --runs 200    # must PASS

export interface LedgerState {
  readonly balance: number;
  readonly holds: number;
}

export type LedgerAction =
  | { readonly kind: "deposit"; readonly amount: number }
  | { readonly kind: "hold"; readonly amount: number }
  | { readonly kind: "capture"; readonly amount: number }
  | { readonly kind: "release"; readonly amount: number };

export function applyLedgerAction(state: LedgerState, action: LedgerAction, plantBug = false): LedgerState {
  switch (action.kind) {
    case "deposit":
      return { balance: state.balance + action.amount, holds: state.holds };
    case "hold": {
      const available = state.balance - state.holds;
      if (!plantBug && action.amount > available) return state;
      return { balance: state.balance, holds: state.holds + action.amount };
    }
    case "capture": {
      if (action.amount > state.holds) return state;
      return { balance: state.balance - action.amount, holds: state.holds - action.amount };
    }
    case "release": {
      if (action.amount > state.holds) return state;
      return { balance: state.balance, holds: state.holds - action.amount };
    }
  }
}

export function checkLedgerInvariants(state: LedgerState): void {
  if (state.balance < 0) {
    throw new Error(`Invariant violated: negative balance (${String(state.balance)})`);
  }
  if (state.holds < 0) {
    throw new Error(`Invariant violated: negative holds (${String(state.holds)})`);
  }
  if (state.holds > state.balance) {
    throw new Error(
      `Invariant violated: holds (${String(state.holds)}) exceeded balance (${String(state.balance)})`,
    );
  }
}
