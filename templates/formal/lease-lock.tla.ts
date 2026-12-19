// TypeScript-native TLA+ specification checked directly by `tla-ts` (`tla lease-lock.tla.ts`).
// Models a bounded worker lease with monotonic fencing tokens and single-owner mutual exclusion.

type Worker = "w1" | "w2";
type LeaseState = "idle" | "held" | "done";

let state: LeaseState = "idle";
let owner: Worker | "none" = "none";
let token = 0;
let attempts = 0;
let completed = 0;

export const acquire = (worker: Worker) => {
  if (state !== "idle" || attempts >= 2) return;
  state = "held";
  owner = worker;
  token += 1;
  attempts += 1;
};

export const release = (worker: Worker) => {
  if (state !== "held" || owner !== worker) return;
  state = "idle";
  owner = "none";
};

export const finish = (worker: Worker) => {
  if (state !== "held" || owner !== worker) return;
  state = "done";
  owner = "none";
  completed += 1;
};

export const mutualExclusion = () => (state === "held") === (owner !== "none");

export const atMostOnceCompletion = () => completed <= 1 && (completed === 1) === (state === "done");

export const boundedAttempts = () => attempts >= 0 && attempts <= 2 && token === attempts;
