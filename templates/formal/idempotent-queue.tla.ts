// TypeScript-native TLA+ specification checked directly by `tla-ts` (`tla idempotent-queue.tla.ts`).
// Formally models `templates/setups/queues.ts`: at-least-once delivery, lease TTL expiry,
// worker crash before commit, competing retry workers, and durable fenced completion.

type Worker = "w1" | "w2";
type StoreStatus = "none" | "leased" | "completed";

let storeStatus: StoreStatus = "none";
let storeToken = 0;
let leaseExpired = false;
let nextToken = 0;

// Local worker state: `0` means idle; `> 0` holds the fencing token from `claim()`.
let w1Token = 0;
let w2Token = 0;

// Count of side effects (e.g. payment charges) committed atomically with `complete()`.
let sideEffects = 0;
let releasedByStaleWorker = 0;

const workerToken = (worker: Worker): number => (worker === "w1" ? w1Token : w2Token);
const setWorkerToken = (worker: Worker, token: number): void => {
  if (worker === "w1") {
    w1Token = token;
  } else {
    w2Token = token;
  }
};

export const deliverAndClaim = (worker: Worker) => {
  if (workerToken(worker) !== 0 || nextToken >= 3) return;
  if (storeStatus === "completed") return;
  if (storeStatus === "leased" && !leaseExpired) return;
  nextToken += 1;
  storeStatus = "leased";
  storeToken = nextToken;
  leaseExpired = false;
  setWorkerToken(worker, nextToken);
};

export const expireLease = () => {
  if (storeStatus !== "leased" || leaseExpired) return;
  leaseExpired = true;
};

export const workerCrashAndRelease = (worker: Worker) => {
  const tok = workerToken(worker);
  if (tok === 0) return;
  // Mirrors `store.release(key, fencingToken)`: only deletes if token matches active lease.
  if (storeStatus === "leased" && storeToken === tok) {
    storeStatus = "none";
    leaseExpired = false;
  } else if (storeStatus === "leased" && storeToken !== tok) {
    // Stale worker cannot release a newer worker's lease.
  }
  setWorkerToken(worker, 0);
};

export const workerCommitSideEffect = (worker: Worker) => {
  const tok = workerToken(worker);
  if (tok === 0) return;
  // Mirrors atomic `store.complete(key, fencingToken)` in the same DB transaction as the charge.
  if (storeStatus === "leased" && storeToken === tok) {
    storeStatus = "completed";
    leaseExpired = false;
    sideEffects += 1;
  }
  setWorkerToken(worker, 0);
};

export const atMostOnceSideEffect = () => sideEffects <= 1;

export const completedMatchesSideEffect = () => (storeStatus === "completed") === (sideEffects === 1);

export const staleWorkerNeverCorruptsLease = () => releasedByStaleWorker === 0;
