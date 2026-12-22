import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { parseSync, Visitor } from "oxc-parser";
import { ResolverFactory } from "oxc-resolver";

/** One module may import another, and why. */
export interface ArchitectureEdge {
  readonly from: string;
  readonly to: string;
  readonly why: string;
}

/**
 * Which folders are modules, and who may import them. Paths are relative to `cwd`: `"src/main.ts"` and
 * `"src/routes"` are that file or folder, and `"src/features/*"` is each folder in `src/features`.
 */
export interface ArchitecturePolicy {
  /** Default: the current folder. */
  readonly cwd?: string;
  /** Each folder is a module. A module imports another only through an edge. */
  readonly modules: readonly string[];
  /** What puts the modules together, such as `"src/main.ts"` or `"src/routes"`: it may import each of them. */
  readonly roots: readonly string[];
  readonly edges?: readonly ArchitectureEdge[];
  /** The files that a module shows to the outside. Default: `index.ts` and `index.tsx`. `[]` shows them all. */
  readonly entries?: readonly string[];
}

interface Import {
  readonly specifier: string;
  readonly line: number;
}

function readImports(file: string, source: string): Import[] {
  const found: { readonly specifier: string; readonly start: number }[] = [];
  const add = (node: { readonly type: string; readonly start: number } | null): void => {
    if (node?.type !== "Literal" || !("value" in node) || typeof node.value !== "string") return;
    found.push({ specifier: node.value, start: node.start });
  };
  new Visitor({
    ImportDeclaration: (node) => add(node.source),
    ExportNamedDeclaration: (node) => add(node.source),
    ExportAllDeclaration: (node) => add(node.source),
    ImportExpression: (node) => add(node.source),
    TSImportType: (node) => add(node.source),
    TSExternalModuleReference: (node) => add(node.expression),
  }).visit(parseSync(file, source).program);

  let line = 1;
  let read = 0;
  return found
    .toSorted((a, b) => a.start - b.start)
    .map(({ specifier, start }) => {
      line += source.slice(read, start).split("\n").length - 1;
      read = start;
      return { specifier, line };
    });
}

function readManifest(file: string): { readonly name: string | undefined; readonly hasExports: boolean } {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`can't read ${file}`, { cause: error });
  }
  if (typeof manifest !== "object" || manifest === null) return { name: undefined, hasExports: false };
  const name = "name" in manifest && typeof manifest.name === "string" ? manifest.name : undefined;
  return { name, hasExports: "exports" in manifest };
}

/** An alias: no package can have such a name, so one that leads nowhere is a check that reads nothing. */
const ALIAS = /^(?:@\/|[#$~])/;

/** The file or folder that `pattern` names around `path`: `src/features/billing` for `src/features/*`. */
function match(pattern: string, path: string): string | undefined {
  if (pattern === path || path.startsWith(`${pattern}/`)) return pattern;
  if (!pattern.endsWith("/*")) return undefined;
  const parent = pattern.slice(0, -1);
  const [name, ...rest] = path.slice(parent.length).split("/");
  return path.startsWith(parent) && rest.length > 0 ? `${parent}${name ?? ""}` : undefined;
}

function owner(patterns: readonly string[], path: string): string | undefined {
  return patterns
    .map((pattern) => match(pattern, path))
    .filter((folder) => folder !== undefined)
    .toSorted((a, b) => b.length - a.length)[0];
}

/**
 * Reads every TypeScript and JavaScript file that git knows, and returns what breaks the policy. An
 * import counts as the file it reaches (through `tsconfig.json` paths, `package.json` imports and
 * workspace packages), so an alias, a longer relative path and a type import make no difference.
 *
 * - A module imports another module only through an edge, and an edge that nothing uses is reported.
 * - Shared code, which is neither a module nor a root, imports no module: through it, each module that
 *   uses the shared code would reach that module too.
 * - A module is imported through its entry file, or through its package's `exports`.
 */
export function checkArchitecture(policy: ArchitecturePolicy): string[] {
  const { modules, roots, edges = [], entries = ["index.ts", "index.tsx"] } = policy;
  const cwd = realpathSync(policy.cwd ?? process.cwd());
  const paths = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(cwd, path)));

  const problems = [...modules, ...roots]
    .filter((pattern) => !paths.some((path) => match(pattern, path) !== undefined))
    .map((pattern) => `"${pattern}" matches no file: correct it, or remove it from the policy`);

  // Workspace packages by name: their `exports` may lead to a build that isn't there yet.
  const packages = new Map(
    paths
      .filter((path) => path.endsWith("/package.json") && owner(modules, path) === dirname(path))
      .map((path) => {
        const { name, hasExports } = readManifest(join(cwd, path));
        return [name, { folder: dirname(path), hasExports }];
      }),
  );

  const resolver = new ResolverFactory({
    tsconfig: "auto",
    conditionNames: ["types", "import", "node", "default"],
    extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"],
    extensionAlias: {
      ".js": [".ts", ".tsx", ".js"],
      ".jsx": [".tsx", ".jsx"],
      ".mjs": [".mts", ".mjs"],
      ".cjs": [".cts", ".cjs"],
    },
  });

  /** The module that an import reaches, and whether that is a way in that the module offers. */
  const reach = (file: string, specifier: string, at: string): { module: string; isEntry: boolean } | undefined => {
    const name = specifier.split("/", specifier.startsWith("@") ? 2 : 1).join("/");
    const workspace = packages.get(name);
    if (workspace !== undefined) {
      return { module: workspace.folder, isEntry: workspace.hasExports || specifier === name };
    }
    const absolute = join(cwd, file);
    // A file that isn't there yet, such as generated code, still says which module it is in.
    const target =
      resolver.resolveFileSync(absolute, specifier).path ??
      (specifier.startsWith(".") ? resolve(dirname(absolute), specifier) : undefined);
    if (target === undefined) {
      if (ALIAS.test(specifier)) problems.push(`${at}: can't find "${specifier}": add its path to tsconfig.json`);
      return undefined;
    }
    const path = relative(cwd, target).replaceAll("\\", "/");
    const module = owner(modules, path);
    if (module === undefined) return undefined;
    return { module, isEntry: path === module || entries.includes(path.slice(module.length + 1)) };
  };

  const used = new Set<ArchitectureEdge>();
  for (const file of paths.filter((path) => /\.[cm]?[jt]sx?$/.test(path))) {
    const from = owner(modules, file);
    const isRoot = from === undefined && owner(roots, file) !== undefined;
    for (const { specifier, line } of readImports(file, readFileSync(join(cwd, file), "utf8"))) {
      const at = `${file}:${String(line)}`;
      const target = reach(file, specifier, at);
      if (target === undefined || target.module === from) continue;
      const to = target.module;
      const edge = edges.find((one) => one.from === from && one.to === to);
      if (edge !== undefined) used.add(edge);
      else if (from !== undefined) {
        problems.push(
          `${at}: ${from} may not import ${to}: move what both need to shared code, or add an edge that says why`,
        );
      } else if (!isRoot) {
        problems.push(
          `${at}: shared code may not import the module ${to}: pass in what it needs, or move this file into a module`,
        );
      }
      if (!target.isEntry && entries.length > 0) {
        problems.push(`${at}: import ${to} through its ${entries[0] ?? ""}, and not "${specifier}"`);
      }
    }
  }

  for (const edge of edges) {
    if (edge.why.trim() === "") problems.push(`the edge from ${edge.from} to ${edge.to} doesn't say why`);
    if (!used.has(edge)) problems.push(`nothing uses the edge from ${edge.from} to ${edge.to}: remove it`);
  }
  return problems;
}
