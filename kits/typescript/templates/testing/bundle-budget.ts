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

/** `src/a.ts imports src/b.ts`, or `src/index.ts re-exports from src/b.ts, and nothing uses that re-export`. */
const CHUNK_CYCLE_EDGE = / (?:imports|re-exports from) /;
const THIRD_PARTY_PATH = /(?:^|[\s/])node_modules\//;
/** Rolldown names the first 5 cycles, and only counts the others. */
const UNNAMED_CYCLES = /^[ \t]*\.\.\. and (\d+) more$/m;

/**
 * Returns an actionable error when a Rolldown `INEFFECTIVE_CHUNK_OPTIMIZATION` warning contains
 * a cycle of first-party modules alone. One that goes through `node_modules/` is not yours to break.
 * A cycle that the warning only counts can be first-party too, so that is an error as well.
 */
export function firstPartyChunkCycleProblem(log: RolldownLogEntry): string | undefined {
  if (log.code !== "INEFFECTIVE_CHUNK_OPTIMIZATION") {
    return undefined;
  }

  const [, ...cycles] = log.message.split(/^[ \t]*Cycle \d+:$/m);
  const edges = cycles.flatMap((cycle) => {
    const lines = cycle.split("\n").filter((line) => CHUNK_CYCLE_EDGE.test(line));
    return lines.some((line) => THIRD_PARTY_PATH.test(line)) ? [] : lines.map((line) => line.trim());
  });

  const problems: string[] = [];
  if (edges.length > 0) {
    problems.push(
      `Client chunk graph has a first-party import cycle blocking Rolldown chunk folding: ${edges.join("; ")}. Import directly from the defining module instead of a barrel or shared helper.`,
    );
  }
  const unnamed = UNNAMED_CYCLES.exec(log.message)?.[1];
  if (unnamed !== undefined) {
    problems.push(
      `Rolldown doesn't name ${unnamed} more import cycle${unnamed === "1" ? "" : "s"}, and a first-party one can be among them. Break the cycles it names until it names them all.`,
    );
  }
  return problems.length === 0 ? undefined : problems.join(" ");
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
 * naming the largest chunks if any entry exceeds `maxGzipBytes`, or if there is no entry to measure.
 */
export async function firstLoadBudgetProblem(
  chunks: readonly BuiltChunkSummary[],
  maxGzipBytes: number,
): Promise<string | undefined> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk] as const));
  const entries = chunks.filter((chunk) => chunk.isEntry);
  if (entries.length === 0) {
    return `No entry chunk among the ${String(chunks.length)} chunks, so nothing was measured. Pass every chunk of the client build, with its \`isEntry\`.`;
  }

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
