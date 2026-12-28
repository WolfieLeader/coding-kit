// Copy-and-adapt Vite 8 / Rolldown build gates:
//   1. `firstPartyChunkCycleProblem` — wire into `build.rolldownOptions.onLog` so first-party
//      import cycles that block Rolldown's `avoidRedundantChunkLoads` fail the build.
//   2. `firstLoadBudgetProblem` — wire into a `writeBundle` plugin so entry bundles never
//      silently exceed a gzip first-load budget.
//   3. `assetBudgetProblem` — the same for the images and fonts that one page loads.
//   4. `releaseHashProblem` — build twice with two release IDs, and compare the chunks.

export interface RolldownLogEntry {
  readonly code?: string;
  readonly message: string;
}

export interface BuiltChunkSummary {
  readonly fileName: string;
  readonly isEntry: boolean;
  readonly imports: readonly string[];
  readonly dynamicImports?: readonly string[];
  readonly facadeModuleId?: string | null;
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

type ChunkMap = ReadonlyMap<string, BuiltChunkSummary>;

function reachable(
  roots: readonly BuiltChunkSummary[],
  chunks: ChunkMap,
  entryFiles?: ReadonlySet<string>,
): BuiltChunkSummary[] {
  const seen = new Set<string>();
  const pending = [...roots];
  const result: BuiltChunkSummary[] = [];
  for (const chunk of pending) {
    if (seen.has(chunk.fileName)) continue;
    seen.add(chunk.fileName);
    result.push(chunk);
    const lazy = entryFiles && !entryFiles.has(chunk.fileName) ? (chunk.dynamicImports ?? []) : [];
    for (const name of [...chunk.imports, ...lazy]) {
      const next = chunks.get(name);
      if (next) pending.push(next);
    }
  }
  return result;
}

export function staticClosure(roots: readonly BuiltChunkSummary[], chunks: ChunkMap): BuiltChunkSummary[] {
  return reachable(roots, chunks);
}

/** Follow lazy features of a route, without following the entry router to every other route. */
export function eventualClosure(
  roots: readonly BuiltChunkSummary[],
  chunks: ChunkMap,
  entryFiles: ReadonlySet<string>,
): BuiltChunkSummary[] {
  return reachable(roots, chunks, entryFiles);
}

const ASSET_ONLY = /[?&](?:url|transform-only)(?:[=&]|$)/;

export function vendorProblem(
  built: readonly (BuiltChunkSummary & { readonly moduleIds: readonly string[] })[],
  stable: RegExp,
  firstParty: RegExp,
): string | undefined {
  const chunks = new Map(built.map((chunk) => [chunk.fileName, chunk]));
  const modules = (chunk: BuiltChunkSummary): readonly string[] =>
    chunks.get(chunk.fileName)!.moduleIds.filter((id) => !ASSET_ONLY.test(id));
  const entries = built.filter((chunk) => chunk.isEntry);
  const holders = staticClosure(entries, chunks).filter((chunk) => modules(chunk).some((id) => stable.test(id)));
  if (holders.length === 0) return "No stable dependency found in the entry chunks. Check the vendor pattern.";
  const own = staticClosure(holders, chunks)
    .flatMap(modules)
    .filter((id) => firstParty.test(id));
  if (own.length === 0) return undefined;
  return `Vendor chunks ${holders.map((chunk) => chunk.fileName).join(", ")} include or import first-party modules: ${own.slice(0, 3).join(", ")}. Separate them to preserve the vendor cache.`;
}

async function budgetProblem(
  name: string,
  chunks: readonly BuiltChunkSummary[],
  max: number,
): Promise<string | undefined> {
  const files = await Promise.all(
    chunks.map(async (chunk) => ({
      fileName: chunk.fileName,
      bytes: await gzipByteLength(chunk.code),
    })),
  );
  const total = files.reduce((sum, item) => sum + item.bytes, 0);
  if (total <= max) return undefined;
  const largest = files
    .toSorted((a, b) => b.bytes - a.bytes)
    .slice(0, 3)
    .map((file) => `${file.fileName} (${String(file.bytes)} B)`)
    .join(", ");
  return `${name} loads ${String(files.length)} chunks totaling ${String(total)} B gzip, over the ${String(max)} B budget. Largest: ${largest}.`;
}

type RouteBudget = { readonly routes: readonly string[]; readonly maxGzipBytes: number };

/** Route names are facade module suffixes, including any split query. Count shared bytes only on first load. */
export async function routeBudgetProblem(
  built: readonly BuiltChunkSummary[],
  budget: RouteBudget & { readonly secondStage?: RouteBudget },
): Promise<string | undefined> {
  const chunks = new Map(built.map((chunk) => [chunk.fileName, chunk]));
  const entries = built.filter((chunk) => chunk.isEntry);
  if (entries.length === 0) return "No entry chunk to measure";
  const loaded = new Set<string>();
  for (const stage of [budget, budget.secondStage]) {
    if (!stage) continue;
    const roots = stage === budget ? [...entries] : [];
    if (stage.routes.length === 0) return "No route roots to measure";
    for (const route of stage.routes) {
      const matches = built.filter(
        ({ facadeModuleId }) => facadeModuleId === route || facadeModuleId?.endsWith("/" + route),
      );
      if (matches.length === 0) return `No built chunk holds required route ${route}`;
      roots.push(...matches);
    }
    const files = staticClosure(roots, chunks).filter((chunk) => !loaded.has(chunk.fileName));
    const name = stage.routes.join(", ") + (stage === budget ? " first load" : " second stage");
    const problem = await budgetProblem(name, files, stage.maxGzipBytes);
    if (problem) return problem;
    for (const file of files) loaded.add(file.fileName);
  }
  return undefined;
}

/** Check each entry separately when a build serves independent pages. */
export async function firstLoadBudgetProblem(
  chunks: readonly BuiltChunkSummary[],
  maxGzipBytes: number,
): Promise<string | undefined> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk] as const));
  const entries = chunks.filter((chunk) => chunk.isEntry);
  if (entries.length === 0) {
    return `No entry chunk among the ${String(chunks.length)} chunks, so nothing was measured. Pass every chunk of the client build, with its \`isEntry\`.`;
  }
  for (const entry of entries) {
    const problem = await budgetProblem(entry.fileName, staticClosure([entry], byName), maxGzipBytes);
    if (problem) return problem;
  }
  return undefined;
}

export interface BuiltAssetSummary {
  readonly fileName: string;
  readonly source: string | Uint8Array;
}

const ASSET_KINDS = {
  images: /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i,
  fonts: /\.(?:otf|ttf|woff2?)$/i,
} as const;

/**
 * The most bytes that the images and the fonts may have together, as they are: their formats are compressed already.
 * Pass the assets of one page. A budget that finds no file fails, since Vite leaves those in `public/` out of the bundle.
 */
export function assetBudgetProblem(
  assets: readonly BuiltAssetSummary[],
  budget: { readonly images?: number; readonly fonts?: number },
): string | undefined {
  for (const kind of ["images", "fonts"] as const) {
    const max = budget[kind];
    if (max === undefined) continue;
    const files = assets
      .filter((asset) => ASSET_KINDS[kind].test(asset.fileName))
      .map(({ fileName, source }) => ({ fileName, bytes: Buffer.byteLength(source) }))
      .toSorted((a, b) => b.bytes - a.bytes);
    if (files.length === 0) return `No ${kind} among the ${String(assets.length)} assets, so nothing was measured.`;
    const total = files.reduce((sum, file) => sum + file.bytes, 0);
    if (total > max) {
      const largest = files.slice(0, 3).map((file) => `${file.fileName} (${String(file.bytes)} B)`);
      return `The ${kind} have ${String(total)} B, over the ${String(max)} B budget. Largest: ${largest.join(", ")}.`;
    }
  }
  return undefined;
}

/**
 * Compares two builds of one commit that differ in their release ID alone. Only entry chunks may change: another one
 * that does holds the ID, or imports the entry by its hashed name, and each release makes every visitor load it again.
 */
export function releaseHashProblem(
  first: readonly BuiltChunkSummary[],
  second: readonly BuiltChunkSummary[],
): string | undefined {
  for (const [name, chunks] of Object.entries({ first, second })) {
    if (!chunks.some((chunk) => chunk.isEntry))
      return `The ${name} build has no entry chunk, so nothing was compared. Pass every chunk of both, with its \`isEntry\`.`;
  }
  const codes = new Map(second.map((chunk) => [chunk.fileName, chunk.code]));
  const changed = first.filter((chunk) => codes.get(chunk.fileName) !== chunk.code);
  if (changed.length === 0)
    return "The two builds are the same, so nothing was compared. Give each its own release ID.";
  const lazy = changed.filter((chunk) => !chunk.isEntry).map((chunk) => chunk.fileName);
  if (lazy.length === 0) return undefined;
  return `A new release ID changes chunks besides the entry (${String(lazy.length)}): ${lazy.slice(0, 3).join(", ")}. Read the ID in the entry alone, and move what they import from the entry to a chunk of its own.`;
}
