// TypeScript-native TLA+ specification checked directly by `tla-ts` (`tla lease-lock.tla.ts`).
// Models a distributed lease lock with TTL expiry during worker pauses, competing workers,
// and monotonic fencing tokens validated by the storage layer.

type Worker = "w1" | "w2";

let leaseOwner: Worker | "none" = "none";
let leaseExpired = false;
let currentToken = 0;
const maxAcquires = 3;

// Per-worker local view (a paused worker may still believe it holds an older token).
let w1Token = 0;
let w2Token = 0;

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

export const acquire = (worker: Worker) => {
  if (currentToken >= maxAcquires) return;
  if (leaseOwner !== "none" && !leaseExpired) return;
  if (getWorkerToken(worker) !== 0) return;
  currentToken += 1;
  leaseOwner = worker;
  leaseExpired = false;
  setWorkerToken(worker, currentToken);
};

export const expireLease = () => {
  if (leaseOwner === "none" || leaseExpired) return;
  leaseExpired = true;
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
  }
  setWorkerToken(worker, 0);
};

// Non-tautological safety invariant: fails immediately if `if (tok < storageMaxToken)` is removed.
export const storageMatchesLatestWriter = () =>
  lastWriterToken === storageMaxToken && storageMaxToken >= 0 && storageMaxToken <= currentToken;

export const activeLeaseMatchesToken = () =>
  leaseOwner === "none" ||
  leaseExpired ||
  getWorkerToken(leaseOwner) === currentToken;
