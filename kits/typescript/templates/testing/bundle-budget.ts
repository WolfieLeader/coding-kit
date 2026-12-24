// Copy-and-adapt Vite 8 / Rolldown build gates:
//   1. `firstPartyChunkCycleProblem` — wire into `build.rolldownOptions.onLog` so first-party
//      import cycles that block Rolldown's `avoidRedundantChunkLoads` fail the build.
//   2. `firstLoadBudgetProblem` — wire into a `writeBundle` plugin so entry bundles never
//      silently exceed a gzip first-load budget.

export interface RolldownLogEntry {
  readonly code?: string;
  readonly message: string;
}

export interface BuiltChunkSummary {
  readonly fileName: string;
  readonly isEntry: boolean;
  readonly imports: readonly string[];
  readonly code: string;
}

const CHUNK_CYCLE_EDGE = /^\s+(\S+)\s+(?:imports|re-exports from)\s+(\S+)\s*$/;
const THIRD_PARTY_PATH = /(?:^|\/)node_modules\//;

/**
 * Returns an actionable error when a Rolldown `INEFFECTIVE_CHUNK_OPTIMIZATION` warning contains
 * an import edge between two first-party modules, while allowing upstream-only `node_modules/` cycles.
 */
export function firstPartyChunkCycleProblem(log: RolldownLogEntry): string | undefined {
  if (log.code !== "INEFFECTIVE_CHUNK_OPTIMIZATION") {
    return undefined;
  }

  const edges = log.message.split("\n").flatMap((line) => {
    const match = CHUNK_CYCLE_EDGE.exec(line);
    const from = match?.[1];
    const to = match?.[2];
    return from !== undefined && to !== undefined && !THIRD_PARTY_PATH.test(from) && !THIRD_PARTY_PATH.test(to)
      ? [line.trim()]
      : [];
  });

  if (edges.length === 0) {
    return undefined;
  }

  return `Client chunk graph has a first-party import cycle blocking Rolldown chunk folding: ${edges.join("; ")}. Import directly from the defining module instead of a barrel or shared helper.`;
}

async function gzipByteLength(code: string): Promise<number> {
  const compressed = new Blob([code]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(compressed).arrayBuffer()).byteLength;
}

function staticClosure(entry: BuiltChunkSummary, byName: ReadonlyMap<string, BuiltChunkSummary>): BuiltChunkSummary[] {
  const seen = new Map<string, BuiltChunkSummary>([[entry.fileName, entry]]);
  const pending = [...entry.imports];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const chunk = byName.get(next);
    if (chunk !== undefined && !seen.has(next)) {
      seen.set(next, chunk);
      pending.push(...chunk.imports);
    }
  }
  return [...seen.values()];
}

/**
 * Computes the static gzip closure of every entry chunk and returns an actionable error
 * naming the largest chunks if any entry exceeds `maxGzipBytes`.
 */
export async function firstLoadBudgetProblem(
  chunks: readonly BuiltChunkSummary[],
  maxGzipBytes: number,
): Promise<string | undefined> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk] as const));
  const entries = chunks.filter((chunk) => chunk.isEntry);

  const loads = await Promise.all(
    entries.map(async (entry) => {
      const files = await Promise.all(
        staticClosure(entry, byName).map(async (chunk) => ({
          fileName: chunk.fileName,
          bytes: await gzipByteLength(chunk.code),
        })),
      );
      const sorted = files.toSorted((a, b) => b.bytes - a.bytes);
      const total = sorted.reduce((sum, item) => sum + item.bytes, 0);
      return { fileName: entry.fileName, files: sorted, total };
    }),
  );

  const over = loads.find((load) => load.total > maxGzipBytes);
  if (over === undefined) {
    return undefined;
  }

  const largest = over.files
    .slice(0, 3)
    .map((file) => `${file.fileName} (${String(file.bytes)} B)`)
    .join(", ");

  return `${over.fileName} loads ${String(over.files.length)} chunks totaling ${String(over.total)} B gzip, over the ${String(maxGzipBytes)} B budget. Largest: ${largest}.`;
}
