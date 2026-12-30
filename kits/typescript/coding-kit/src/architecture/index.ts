import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { parseSync, Visitor, type Node } from "oxc-parser";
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

/** The value itself, past `(…)`, `… as string` and `… satisfies string`. */
function unwrap(node: Node): Node {
  switch (node.type) {
    case "ParenthesizedExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "TSTypeAssertion":
      return unwrap(node.expression);
    default:
      return node;
  }
}

/** The text that code writes, also in parts and through `consts`. `undefined` when only the running program knows it. */
function textOf(node: Node, consts: ReadonlyMap<string, Node | undefined>, depth = 0): string | undefined {
  // `const path = path + "x"` leads back to itself.
  if (depth > 10) return undefined;
  const value = unwrap(node);
  const part = (inner: Node): string | undefined => textOf(inner, consts, depth + 1);
  if (value.type === "Literal") return typeof value.value === "string" ? value.value : undefined;
  if (value.type === "Identifier") {
    const made = consts.get(value.name);
    return made === undefined ? undefined : part(made);
  }
  if (value.type === "BinaryExpression" && value.operator === "+") {
    const [left, right] = [part(value.left), part(value.right)];
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (value.type !== "TemplateLiteral") return undefined;
  const holes = value.expressions.map(part);
  if (holes.includes(undefined)) return undefined;
  return value.quasis.map(({ value: { cooked } }, i) => `${cooked ?? ""}${holes[i] ?? ""}`).join("");
}

/** The names that a parameter or a variable gives a value: `path` in `path = "."`, `{ path }`, `[path]` and `...path`. */
function namesIn(pattern: Node | null): readonly string[] {
  switch (pattern?.type) {
    case "Identifier":
      return [pattern.name];
    case "AssignmentPattern":
      return namesIn(pattern.left);
    case "RestElement":
      return namesIn(pattern.argument);
    case "TSParameterProperty":
      return namesIn(pattern.parameter);
    case "ArrayPattern":
      return pattern.elements.flatMap(namesIn);
    case "ObjectPattern":
      return pattern.properties.flatMap((part) => namesIn(part.type === "Property" ? part.value : part));
    default:
      return [];
  }
}

/** What a file imports, or why it can't be read: past an error, its imports would be missing. */
function readImports(file: string, source: string): { readonly imports: Import[]; readonly error: string | undefined } {
  const found: Node[] = [];
  const add = (node: Node | null | undefined): void => {
    if (node != null) found.push(node);
  };
  /** What each `const` holds. A name that is declared twice can be either one, and a parameter can be anything. */
  const consts = new Map<string, Node | undefined>();
  const hide = (pattern: Node | null): void => {
    for (const name of namesIn(pattern)) consts.set(name, undefined);
  };
  const hideParams = ({ params }: { readonly params: readonly Node[] }): void => params.forEach(hide);
  const { program, errors } = parseSync(file, source);
  new Visitor({
    ImportDeclaration: (node) => add(node.source),
    ExportNamedDeclaration: (node) => add(node.source),
    ExportAllDeclaration: (node) => add(node.source),
    ImportExpression: (node) => add(node.source),
    ArrowFunctionExpression: hideParams,
    FunctionDeclaration: hideParams,
    FunctionExpression: hideParams,
    CatchClause: ({ param }) => hide(param),
    VariableDeclaration: ({ kind, declarations }) => {
      for (const { id, init } of declarations) {
        if (id.type === "Identifier" && kind === "const" && init !== null && !consts.has(id.name)) {
          consts.set(id.name, init);
        } else {
          hide(id);
        }
      }
    },
    TSImportType: (node) => add(node.source),
    TSExternalModuleReference: (node) => add(node.expression),
    // `require("./a.ts")`, and `require.resolve("./a.ts")`.
    CallExpression: ({ callee, arguments: [first] }) => {
      const target = callee.type === "MemberExpression" ? callee.object : callee;
      if (target.type === "Identifier" && target.name === "require") add(first);
    },
  }).visit(program);

  let line = 1;
  let read = 0;
  const imports = found
    .toSorted((a, b) => a.start - b.start)
    .flatMap((node) => {
      const specifier = textOf(node, consts);
      if (specifier === undefined) return [];
      const { start } = node;
      line += source.slice(read, start).split("\n").length - 1;
      read = start;
      return [{ specifier, line }];
    });
  return { imports, error: errors[0]?.message };
}

interface Manifest {
  readonly name: string | undefined;
  /** What `exports` offers: `.`, `./client` and `./ui/*`, with `null` for what it closes. `undefined` without the key. */
  readonly exports: ReadonlyMap<string, unknown> | undefined;
}

function readManifest(file: string): Manifest {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`can't read ${file}`, { cause: error });
  }
  if (typeof manifest !== "object" || manifest === null) return { name: undefined, exports: undefined };
  const name = "name" in manifest && typeof manifest.name === "string" ? manifest.name : undefined;
  if (!("exports" in manifest)) return { name, exports: undefined };
  const { exports } = manifest;
  const hasPaths =
    typeof exports === "object" && exports !== null && Object.keys(exports).some((key) => key[0] === ".");
  return { name, exports: new Map(hasPaths ? Object.entries(exports) : [[".", exports]]) };
}

/** Whether `exports` offers `./ui/button`. Node takes the exact key first, and then the longest one with a `*`. */
function isExported(exports: ReadonlyMap<string, unknown>, path: string): boolean {
  if (exports.has(path)) return exports.get(path) !== null;
  const key = [...exports.keys()]
    .filter((candidate) => {
      const [start = "", end] = candidate.split("*");
      return (
        end !== undefined && path.length > start.length + end.length && path.startsWith(start) && path.endsWith(end)
      );
    })
    .toSorted((a, b) => b.indexOf("*") - a.indexOf("*"))[0];
  return key !== undefined && exports.get(key) !== null;
}

/**
 * An alias: no package can have such a name, so one that leads nowhere is a check that reads nothing. SvelteKit makes
 * `$app/*`, `$env/*` and `$service-worker` itself, and they are in no file.
 */
const ALIAS = /^(?:@\/|[#~]|\$(?!(?:app|env)\/|service-worker$))/;

/** Like `match`, and a file right in `src/routes` is one of `src/routes/*` too. */
function matchRoot(pattern: string, path: string): string | undefined {
  const folder = pattern.endsWith("/*") ? pattern.slice(0, -2) : undefined;
  return match(pattern, path) ?? (folder === dirname(path) ? path : undefined);
}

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
    .filter((pattern) => !paths.some((path) => matchRoot(pattern, path) !== undefined))
    .map((pattern) => `"${pattern}" matches no file: correct it, or remove it from the policy`);

  // Workspace packages by name: their `exports` may lead to a build that isn't there yet.
  const packages = new Map(
    paths
      .filter((path) => path.endsWith("/package.json") && owner(modules, path) === dirname(path))
      .map((path) => {
        const { name, exports } = readManifest(join(cwd, path));
        return [name, { folder: dirname(path), exports }];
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
      const inside = `.${specifier.slice(name.length)}`;
      const isEntry = specifier === name || (workspace.exports !== undefined && isExported(workspace.exports, inside));
      return { module: workspace.folder, isEntry };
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
    const isRoot = from === undefined && roots.some((root) => matchRoot(root, file) !== undefined);
    const { imports, error } = readImports(file, readFileSync(join(cwd, file), "utf8"));
    if (error !== undefined) problems.push(`${file}: can't read it: ${error}`);
    for (const { specifier, line } of imports) {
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
