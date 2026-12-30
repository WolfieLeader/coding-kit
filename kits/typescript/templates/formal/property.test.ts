import { describe, expect, it } from "vitest";

/**
 * Deterministic 32-bit PRNG (Mulberry32) so every property failure is 100% reproducible by seed.
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Generator<T> = {
  readonly edges: readonly T[];
  readonly sample: (nextFloat: () => number) => T;
  /** Simpler values than a failing one, the simplest first. The first of them that fails too is the one to read. */
  readonly shrink?: (value: T) => readonly T[];
};

/** One of `items`, which has at least one. */
function pick<T>(items: ArrayLike<T>, next: () => number): T {
  const item = items[Math.floor(next() * items.length)];
  if (item === undefined) throw new RangeError("nothing to pick from");
  return item;
}

function genInt(min: number, max: number): Generator<number> {
  const edges = [min, max, 0, 1, -1].filter((n) => n >= min && n <= max);
  return {
    edges: [...new Set(edges)],
    sample: (next) => min + Math.floor(next() * (max - min + 1)),
  };
}

function genString(maxLen = 24): Generator<string> {
  const chars = "abcXYZ019-_/: \t\n";
  return {
    edges: ["", " ", "a", "a:b:c", "0000", "hello\nworld"],
    sample: (next) => {
      const len = Math.floor(next() * (maxLen + 1));
      let out = "";
      for (let i = 0; i < len; i += 1) {
        out += pick(chars, next);
      }
      return out;
    },
    shrink: (text) => Array.from({ length: text.length }, (_, end) => text.slice(0, end)),
  };
}

function genArray<T>(itemGen: Generator<T>, maxLen = 12): Generator<readonly T[]> {
  return {
    edges: [[], ...(itemGen.edges[0] !== undefined ? [[itemGen.edges[0], itemGen.edges[0]]] : [])],
    sample: (next) => {
      const len = Math.floor(next() * (maxLen + 1));
      const items: T[] = [];
      for (let i = 0; i < len; i += 1) {
        items.push(itemGen.sample(next));
      }
      return items;
    },
    shrink: (items) => items.map((_, end) => items.slice(0, end)),
  };
}

function forAll<T>(
  generator: Generator<T>,
  property: (value: T) => void,
  options: { readonly runs?: number; readonly seed?: number } = {},
): void {
  const runs = options.runs ?? 150;
  const seed = options.seed ?? 0x5eed1234;
  const next = mulberry32(seed);

  const cases: T[] = [...generator.edges];
  for (let i = 0; i < runs; i += 1) {
    cases.push(generator.sample(next));
  }

  const failureOf = (value: T): { readonly value: T; readonly error: unknown } | undefined => {
    try {
      property(value);
      return undefined;
    } catch (error) {
      return { value, error };
    }
  };

  for (const [index, sample] of cases.entries()) {
    const failure = failureOf(sample);
    if (failure === undefined) continue;
    let simplest = failure;
    for (const simpler of generator.shrink?.(sample) ?? []) {
      const again = failureOf(simpler);
      if (again !== undefined) {
        simplest = again;
        break;
      }
    }
    const { value, error } = simplest;
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Property failed (seed=${String(seed)}, case=${String(index)}, input=${JSON.stringify(value)}): ${msg}`,
      { cause: error },
    );
  }
}

// --- Example pure units verified by properties ---

function encodeFrames(parts: readonly string[]): string {
  return parts.map((part) => `${String(part.length)}:${part}`).join(",");
}

function decodeFrames(encoded: string): string[] {
  if (encoded.length === 0) {
    return [];
  }
  const out: string[] = [];
  let cursor = 0;
  while (cursor < encoded.length) {
    const colon = encoded.indexOf(":", cursor);
    if (colon === -1) {
      throw new Error("corrupt frame: missing colon");
    }
    const digits = encoded.slice(cursor, colon);
    // `Number` also takes "", "-4" and "1e3".
    if (!/^(?:0|[1-9]\d*)$/.test(digits)) {
      throw new Error("corrupt frame: length is not a whole number");
    }
    const start = colon + 1;
    const end = start + Number(digits);
    if (end > encoded.length) {
      throw new Error("corrupt frame: shorter than its length");
    }
    out.push(encoded.slice(start, end));
    cursor = end;
    if (cursor < encoded.length) {
      if (encoded[cursor] !== ",") {
        throw new Error("corrupt frame: missing separator");
      }
      cursor += 1;
      if (cursor === encoded.length) {
        throw new Error("corrupt frame: nothing after the separator");
      }
    }
  }
  return out;
}

function dedupeOrdered<T>(items: readonly T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

type ClaimStatus = "pending" | "claimed" | "succeeded" | "failed";

type ClaimState = {
  readonly status: ClaimStatus;
  readonly owner: string | null;
  readonly attempts: number;
  readonly delivered: boolean;
};

type ClaimEvent =
  | { readonly type: "claim"; readonly worker: string }
  | { readonly type: "complete"; readonly worker: string }
  | { readonly type: "requeue"; readonly worker: string }
  | { readonly type: "fail"; readonly worker: string };

function stepClaim(state: ClaimState, event: ClaimEvent, maxAttempts: number): ClaimState {
  if (state.status === "succeeded" || state.status === "failed") {
    return state;
  }
  switch (event.type) {
    case "claim":
      if (state.status !== "pending" || state.attempts >= maxAttempts) {
        return state;
      }
      return {
        status: "claimed",
        owner: event.worker,
        attempts: state.attempts + 1,
        delivered: state.delivered,
      };
    case "complete":
      if (state.status !== "claimed" || state.owner !== event.worker) {
        return state;
      }
      return {
        status: "succeeded",
        owner: null,
        attempts: state.attempts,
        delivered: true,
      };
    case "requeue":
      // The last attempt can only complete or fail: back in the queue, nobody could claim it again.
      if (state.status !== "claimed" || state.owner !== event.worker || state.attempts >= maxAttempts) {
        return state;
      }
      return {
        status: "pending",
        owner: null,
        attempts: state.attempts,
        delivered: state.delivered,
      };
    case "fail":
      if (state.status !== "claimed" || state.owner !== event.worker) {
        return state;
      }
      return {
        status: "failed",
        owner: null,
        attempts: state.attempts,
        delivered: state.delivered,
      };
  }
}

describe("property-based invariants", () => {
  it("round-trip: length-prefixed frame encoding decodes back to the exact input", () => {
    forAll(genArray(genString(20), 10), (parts) => {
      const encoded = encodeFrames(parts);
      expect(decodeFrames(encoded)).toStrictEqual(parts);
    });
  });

  it("refuses a corrupt frame, and never reads it as something else", () => {
    const lengths = ["0:,-4:", "-1:,", ":", ":abc", ":,1:a", "1.5:ab", " 1:a", "1e0:a", "01:a", `${"9".repeat(20)}:a`];
    const cut = ["999:abc", "abc", "1:a,", "1:ab"];
    // In `0:,-4:` the length steps back to the comma before it, and would read the same frame for ever.
    for (const corrupt of [...lengths, ...cut]) {
      expect(() => decodeFrames(corrupt), corrupt).toThrow("corrupt frame");
    }
  });

  it("fuzz: any text either is corrupt or is exactly what its frames encode to", () => {
    const frameText: Generator<string> = {
      edges: ["", ":", ",", "0:", "0:,0:"],
      sample: (next) => Array.from({ length: Math.floor(next() * 12) }, () => pick("0129-:,.ab e", next)).join(""),
    };
    const reencode = (text: string): string => {
      try {
        return encodeFrames(decodeFrames(text));
      } catch (error) {
        return String(error);
      }
    };
    let decoded = 0;
    forAll(
      frameText,
      (text) => {
        const result = reencode(text);
        if (result === text) decoded += 1;
        expect(result === text || result.includes("corrupt frame"), result).toBe(true);
      },
      { runs: 5_000 },
    );
    expect(decoded).toBeGreaterThan(10);
  });

  it("shrinks a failing list to its shortest failing start", () => {
    const fails = (): void =>
      forAll(genArray(genInt(5, 9), 12), (numbers) => {
        expect(numbers.length).toBeLessThan(3);
      });
    expect(fails).toThrow(/input=\[\d,\d,\d\]\)/);
  });

  it("idempotency: deduplicating an already-deduplicated sequence is a no-op", () => {
    forAll(genArray(genInt(-5, 5), 20), (numbers) => {
      const once = dedupeOrdered(numbers);
      const twice = dedupeOrdered(once);
      expect(twice).toStrictEqual(once);
      expect(new Set(once).size).toBe(once.length);
    });
  });

  it("monotonicity & safety: claim state machine obeys TLA+ invariants for any event sequence", () => {
    const workers = ["w1", "w2", "w3"] as const;
    const eventTypes = ["claim", "complete", "requeue", "fail"] as const;
    const eventGen: Generator<ClaimEvent> = {
      edges: [
        { type: "claim", worker: "w1" },
        { type: "complete", worker: "w1" },
        { type: "requeue", worker: "w1" },
        { type: "fail", worker: "w1" },
      ],
      sample: (next) => ({ type: pick(eventTypes, next), worker: pick(workers, next) }),
    };

    const maxAttempts = 3;
    // One worker that gives its claim back every time. A random list almost never gets to its last attempt.
    const retries = Array.from({ length: maxAttempts }, (): readonly ClaimEvent[] => [
      { type: "claim", worker: "w1" },
      { type: "requeue", worker: "w1" },
    ]).flat();
    const eventLists = genArray(eventGen, 25);
    forAll({ ...eventLists, edges: [...eventLists.edges, retries] }, (events) => {
      let state: ClaimState = {
        status: "pending",
        owner: null,
        attempts: 0,
        delivered: false,
      };

      for (const event of events) {
        const next = stepClaim(state, event, maxAttempts);

        // Monotonic attempts bound
        expect(next.attempts).toBeGreaterThanOrEqual(state.attempts);
        expect(next.attempts).toBeLessThanOrEqual(maxAttempts);

        // Mutual exclusion: owner exists if and only if claimed
        expect(next.owner !== null).toBe(next.status === "claimed");

        // Delivery matches succeeded exactly
        expect(next.delivered).toBe(next.status === "succeeded");

        // Terminal states are sticky
        const isTerminal = state.status === "succeeded" || state.status === "failed";
        expect(isTerminal ? next : state).toStrictEqual(state);

        // Only the owner ends or gives back a claim, and nobody takes one that is held
        const isOwner = state.owner === event.worker;
        expect(event.type === "claim" || isOwner ? state : next).toStrictEqual(state);
        expect(event.type === "claim" && state.status === "claimed" ? next : state).toStrictEqual(state);

        // AttemptBound: whatever isn't pending was tried, and the last attempt never goes back to wait for ever
        expect(next.status === "pending" || next.attempts >= 1).toBe(true);
        expect(next.status === "pending" && next.attempts >= maxAttempts).toBe(false);

        state = next;
      }
    });
  });
});
