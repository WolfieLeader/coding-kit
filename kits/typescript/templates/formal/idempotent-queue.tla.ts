// TypeScript-native TLA+ specification checked directly by `tla-ts` (`tla idempotent-queue.tla.ts`).
// Models `kits/typescript/templates/setups/queues.ts` with SEPARATE external provider charge and durable store
// completion steps: at-least-once delivery, lease TTL expiry mid-charge, worker crash before/after
// external charge, competing retry workers, provider-side idempotency key deduplication, and
// fenced lease completion/release.

type Worker = "w1" | "w2";
type StoreStatus = "none" | "leased" | "completed";
type WorkerPhase = "idle" | "claimed" | "charged";

let storeStatus: StoreStatus = "none";
let storeToken = 0;
let leaseExpired = false;
let nextToken = 0;

// Per-worker token and phase (`charged` means external side effect succeeded, before local commit).
let w1Token = 0;
let w2Token = 0;
let w1Phase: WorkerPhase = "idle";
let w2Phase: WorkerPhase = "idle";

// Downstream external payment provider tracks whether `job.idempotencyKey` was already charged
// (with an optional 24h key-window expiry), plus total charges and store-level commit count.
let providerChargedForJobKey = false;
let providerCharges = 0;
let completedCommits = 0;
let lastCompletedToken = 0;

const workerToken = (worker: Worker): number => (worker === "w1" ? w1Token : w2Token);
const workerPhase = (worker: Worker): WorkerPhase => (worker === "w1" ? w1Phase : w2Phase);
const setWorker = (worker: Worker, token: number, phase: WorkerPhase): void => {
  if (worker === "w1") {
    w1Token = token;
    w1Phase = phase;
  } else {
    w2Token = token;
    w2Phase = phase;
  }
};

export const deliverAndClaim = (worker: Worker) => {
  if (workerPhase(worker) !== "idle" || nextToken >= 3) return;
  if (storeStatus === "completed") return;
  if (storeStatus === "leased" && !leaseExpired) return;
  nextToken += 1;
  storeStatus = "leased";
  storeToken = nextToken;
  leaseExpired = false;
  setWorker(worker, nextToken, "claimed");
};

export const expireLease = () => {
  if (storeStatus !== "leased" || leaseExpired) return;
  leaseExpired = true;
};

// Separate step: worker executes the external charge using the STABLE `job.idempotencyKey`
// (not the per-attempt fencing token). Even if the lease expires mid-charge and a second worker
// also calls the provider, the provider deduplicates by `job.idempotencyKey`.
export const callExternalProvider = (worker: Worker) => {
  const tok = workerToken(worker);
  if (workerPhase(worker) !== "claimed" || tok === 0) return;
  if (!providerChargedForJobKey) {
    providerChargedForJobKey = true;
    providerCharges += 1;
  }
  setWorker(worker, tok, "charged");
};

export const workerCrashAndRelease = (worker: Worker) => {
  const tok = workerToken(worker);
  if (workerPhase(worker) === "idle" || tok === 0) return;
  // Mirrors `store.release(key, fencingToken)`: only deletes if token matches the active lease.
  if (storeStatus === "leased" && storeToken === tok) {
    storeStatus = "none";
    leaseExpired = false;
  }
  setWorker(worker, 0, "idle");
};

export const workerCommitCompletion = (worker: Worker) => {
  const tok = workerToken(worker);
  if (workerPhase(worker) !== "charged" || tok === 0) return;
  // Mirrors `store.complete(key, fencingToken)`: succeeds only while lease is active & unexpired.
  if (storeStatus === "leased" && !leaseExpired && storeToken === tok) {
    storeStatus = "completed";
    leaseExpired = false;
    completedCommits += 1;
    lastCompletedToken = tok;
  }
  setWorker(worker, 0, "idle");
};

export const atMostOnceProviderCharge = () => providerCharges <= 1;

export const atMostOneStoreCommit = () => completedCommits <= 1;

export const completedWithCurrentToken = () =>
  storeStatus !== "completed" || (lastCompletedToken === storeToken && storeToken > 0);

export const completedImpliesChargedOnce = () => storeStatus !== "completed" || providerCharges === 1;

export const noOverlapAfterCompletion = () =>
  storeStatus !== "completed" || (w1Token <= lastCompletedToken && w2Token <= lastCompletedToken);

export const activeLeaseBelongsToCurrentHolder = () =>
  storeStatus !== "leased" ||
  leaseExpired ||
  (storeToken === nextToken && (w1Token === storeToken || w2Token === storeToken));

// Fails immediately if a stale worker's `release()` can delete the store record without checking `storeToken === tok`.
export const noStolenActiveLease = () => {
  const currentHolderStillRunning =
    nextToken > 0 &&
    ((w1Token === nextToken && w1Phase !== "idle") || (w2Token === nextToken && w2Phase !== "idle"));
  return !currentHolderStillRunning || storeStatus !== "none";
};
