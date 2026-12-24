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
};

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
        const ch = chars[Math.floor(next() * chars.length)];
        if (ch !== undefined) {
          out += ch;
        }
      }
      return out;
    },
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

  for (const [index, sample] of cases.entries()) {
    try {
      property(sample);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Property failed (seed=${String(seed)}, case=${String(index)}, input=${JSON.stringify(sample)}): ${msg}`,
        { cause: error },
      );
    }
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
    const len = Number(encoded.slice(cursor, colon));
    const start = colon + 1;
    const end = start + len;
    out.push(encoded.slice(start, end));
    cursor = end;
    if (cursor < encoded.length) {
      if (encoded[cursor] !== ",") {
        throw new Error("corrupt frame: missing separator");
      }
      cursor += 1;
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
      sample: (next) => ({
        type: eventTypes[Math.floor(next() * eventTypes.length)]!,
        worker: workers[Math.floor(next() * workers.length)]!,
      }),
    };

    const maxAttempts = 3;
    forAll(genArray(eventGen, 25), (events) => {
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

        state = next;
      }
    });
  });
});
