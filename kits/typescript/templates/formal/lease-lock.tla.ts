// TypeScript-native TLA+ specification checked directly by `tla-ts` (`tla lease-lock.tla.ts`).
// Models a distributed lease lock with TTL expiry during worker pauses, workers that crash and never release,
// competing workers, and monotonic fencing tokens validated by the storage layer.

type Worker = "w1" | "w2";

let leaseOwner: Worker | "none" = "none";
let leaseExpired = false;
let currentToken = 0;
const maxAcquires = 3;

// Per-worker local view (a paused worker may still believe it holds an older token).
let w1Token = 0;
let w2Token = 0;

// What the lock promised, apart from what its record says: true from the moment a worker gets the lease until that
// lease expires or its own worker releases it. A crash leaves it true, because the lock can't see one. No step reads
// these. They are here so that an invariant can tell a stolen lease from one that ran out.
let w1Promised = false;
let w2Promised = false;

// Storage server tracks the monotonic high-water mark and the token of the most recent write.
// Crucially, `storageMaxToken` only ever moves forward (`Math.max`), while `lastWriterToken`
// records whatever token actually wrote — so removing the fence guard lets a stale worker write
// with `tok < storageMaxToken` and immediately violates `storageMatchesLatestWriter`.
let storageMaxToken = 0;
let lastWriterToken = 0;
let validWrites = 0;

const getWorkerToken = (worker: Worker): number => (worker === "w1" ? w1Token : w2Token);
const setWorkerToken = (worker: Worker, token: number): void => {
  if (worker === "w1") {
    w1Token = token;
  } else {
    w2Token = token;
  }
};

const setPromised = (worker: Worker, isHeld: boolean): void => {
  if (worker === "w1") {
    w1Promised = isHeld;
  } else {
    w2Promised = isHeld;
  }
};

const canAcquire = (worker: Worker): boolean => {
  if (currentToken >= maxAcquires) return false;
  if (leaseOwner !== "none" && !leaseExpired) return false;
  return getWorkerToken(worker) === 0;
};

export const acquire = (worker: Worker) => {
  if (!canAcquire(worker)) return;
  currentToken += 1;
  leaseOwner = worker;
  leaseExpired = false;
  setWorkerToken(worker, currentToken);
  setPromised(worker, true);
};

export const expireLease = () => {
  if (leaseOwner === "none" || leaseExpired) return;
  leaseExpired = true;
  setPromised(leaseOwner, false);
};

export const fencedWrite = (worker: Worker) => {
  const tok = getWorkerToken(worker);
  if (tok === 0 || validWrites >= maxAcquires) return;
  if (tok < storageMaxToken) {
    // Storage server rejects stale fencing token; worker aborts its local lease.
    setWorkerToken(worker, 0);
    return;
  }
  // Storage records the writer's token and updates its monotonic high-water mark.
  lastWriterToken = tok;
  if (tok > storageMaxToken) {
    storageMaxToken = tok;
  }
  validWrites += 1;
};

export const release = (worker: Worker) => {
  const tok = getWorkerToken(worker);
  if (tok === 0) return;
  if (leaseOwner === worker && currentToken === tok) {
    leaseOwner = "none";
    leaseExpired = false;
    setPromised(worker, false);
  }
  setWorkerToken(worker, 0);
};

// The process dies and starts again: it forgets its token, and its lease stays until it expires.
export const workerCrashWithoutRelease = (worker: Worker) => {
  if (getWorkerToken(worker) === 0) return;
  setWorkerToken(worker, 0);
};

// Non-tautological safety invariant: fails immediately if `if (tok < storageMaxToken)` is removed.
export const storageMatchesLatestWriter = () =>
  lastWriterToken === storageMaxToken && storageMaxToken >= 0 && storageMaxToken <= currentToken;

// Fails if `acquire` takes a lease that hasn't expired.
export const atMostOneLeaseHolder = () => !(w1Promised && w2Promised);

// Fails if a worker's `release` frees or its `acquire` replaces the lease of another one.
export const noStolenActiveLease = () =>
  (!w1Promised || (leaseOwner === "w1" && !leaseExpired)) && (!w2Promised || (leaseOwner === "w2" && !leaseExpired));

// A lease that ran out is free again: without this, one crash locks everyone out for good.
export const expiredLeaseCanBeTaken = () =>
  !leaseExpired ||
  currentToken >= maxAcquires ||
  (w1Token !== 0 && w2Token !== 0) ||
  canAcquire("w1") ||
  canAcquire("w2");
