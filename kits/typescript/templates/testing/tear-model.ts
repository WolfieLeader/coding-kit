// Copy-and-adapt model test for `@anomaly/tear` (https://github.com/anomalyco/tear, tried with 0.4.0).
//
// Pick the lightest layer that reaches the risk:
//
// | Layer | The right answer | Use | A failure |
// | --- | --- | --- | --- |
// | 1. Model test | depends on what came before: a queue, a cache, calls that overlap | `host` and `test` in a `*.tear.ts` | `tpbt1_` token |
// | 2. Property test | follows from the input alone: a parser, a round trip | `@anomaly/tear/pbt` in Vitest | `tpbt2_` token |
// | 3. Unit test | is one example: CRUD, a validation, an old bug | Vitest, without tear | its own message |
//
// Rules for a model test:
// - Drive the REAL app. A second copy of its rules has the same bugs. Stand in only for the services of
//   others, at the network: `services: ["llm"]`, which the test answers.
// - See it fail: `--plant-bug` opens the app with the bug, and `--fixed` without.
// - Name each assertion. tear shrinks a failure, and tells it from others, by that name.
// - No wall clock, `Math.random` or real network, or a token can't replay.
//
// `e2e/ledger.tear.ts` in your repository (`tear test` needs Bun on PATH):
//
//   import { assert, choice, host, test } from "@anomaly/tear/mbt";
//   import { LEDGER_BUG, ledgerActions, ledgerHooks, type LedgerAction } from "./tear-model.ts";
//
//   const ledger = host(ledgerHooks);
//
//   export default test<LedgerAction, undefined, { ledger: typeof ledger }>({
//     id: "ledger",
//     bug: LEDGER_BUG,
//     maxSteps: 12,
//     hosts: { ledger },
//     choices: () => ledgerActions.map((action) => choice(action)),
//     act: (w, action) => {
//       w.hosts.ledger.send(action);
//     },
//     check: ({ snapshots: { ledger: now } }) => assert(now.holds >= 0 && now.holds <= now.balance, "holds-covered"),
//   });
//
// Run:
//   npx tear test e2e/ledger.tear.ts --plant-bug         # must FAIL, with the shortest sequence and a token
//   npx tear test e2e/ledger.tear.ts --fixed --runs 200  # must PASS
//
// Keep a failure:
// - Layer 1: `npx tear pin e2e/ledger.tear.ts <tpbt1_…>`, then `npx tear export --pins --runner vitest`
//   writes it as a Vitest test.
// - Layer 2: rerun it with `PBT_REPLAY=<tpbt2_…>`, and pin its input with `.example(…)`.
//
// The app can be in another language: `tear-host` and `tear-pbt` in Rust, `TearHost` and `TearPBT` in
// Swift, `tear-host` in Kotlin. An Effect app, a browser, a Worker and MySQL have hosts of their own.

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
    throw new Error(`Invariant violated: holds (${String(state.holds)}) exceeded balance (${String(state.balance)})`);
  }
}

/** What `--plant-bug` turns on. */
export const LEDGER_BUG = "over-hold";

/** What a trial can do next. Small numbers meet at a limit more often than large ones. */
export const ledgerActions: readonly LedgerAction[] = [
  { kind: "deposit", amount: 1 },
  { kind: "deposit", amount: 2 },
  { kind: "hold", amount: 1 },
  { kind: "hold", amount: 2 },
  { kind: "capture", amount: 1 },
  { kind: "release", amount: 1 },
];

/** Yours is the real thing: a service with its store. */
export interface LedgerApp {
  state: LedgerState;
  readonly plantBug: boolean;
}

/** What `host` takes. */
export const ledgerHooks = {
  /** A fresh app for each trial. */
  open: (ctx: { readonly bug?: string }): LedgerApp => ({
    state: { balance: 0, holds: 0 },
    plantBug: ctx.bug === LEDGER_BUG,
  }),
  /** Does one thing, and returns what the app answers. */
  act: (app: LedgerApp, action: LedgerAction): LedgerState => {
    app.state = applyLedgerAction(app.state, action, app.plantBug);
    return app.state;
  },
  /** The app at rest, as JSON. */
  observe: (app: LedgerApp): LedgerState => app.state,
  close: (_app: LedgerApp): void => {
    // Yours ends its connections and timers.
  },
};
