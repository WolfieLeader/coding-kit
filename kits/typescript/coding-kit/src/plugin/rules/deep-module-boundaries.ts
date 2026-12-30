import { posix } from "node:path";

import { boundaryPaths, onModuleNames, type AstNode, type RuleModule } from "../ast.ts";

interface DeepModuleBoundariesOptions {
  readonly roots?: readonly string[];
  readonly testFolders?: readonly string[];
  readonly allowTestInternal?: boolean;
  readonly allowLooseFiles?: boolean;
  readonly allowDirectoryImports?: boolean;
}

interface ModuleCoords {
  readonly path: string;
  readonly root: string;
  readonly name: string;
  readonly inside: readonly string[];
}

function cleanRoot(root: string): string {
  return root
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/^\/+|(?<!\/)\/+$/g, "");
}

/** The module that the first of `paths` inside a root belongs to. */
function locateInRoots(paths: readonly string[], roots: readonly string[]): ModuleCoords | undefined {
  for (const path of paths) {
    const root = roots.find((candidate) => path.startsWith(`${candidate}/`));
    const [name, ...inside] = path
      .slice((root?.length ?? 0) + 1)
      .split("/")
      .filter((part) => part.length > 0);
    if (root !== undefined && name !== undefined) return { path, root, name, inside };
  }
  return undefined;
}

/** `@/modules/billing` and `~/modules/billing`. */
const ALIAS = /^[@~#]\//;

/**
 * The files that an import can mean. An alias stands for a folder above a root and above the file, such as `src` or the
 * package, whatever `tsconfig.json` says.
 */
function targetsOf(specifier: string, paths: readonly string[], roots: readonly string[]): readonly string[] {
  if (specifier.startsWith(".")) return paths.map((path) => posix.join(posix.dirname(path), specifier));
  if (!ALIAS.test(specifier)) return [];
  const rest = specifier.replace(ALIAS, "");
  const folders = roots.flatMap((root) => {
    const parts = root.split("/");
    return parts.map((_, length) => parts.slice(0, length).join("/"));
  });
  return folders
    .filter((folder) => folder === "" || paths.some((path) => path.startsWith(`${folder}/`)))
    .map((folder) => posix.join(folder, rest));
}

function isTestPath(relPath: string, testFolders: ReadonlySet<string>): boolean {
  const parts = relPath.split("/");
  if (parts.some((p) => testFolders.has(p))) return true;
  const last = parts[parts.length - 1] ?? "";
  return /\.(?:test|spec)\.[cm]?[tj]sx?$/.test(last);
}

export const deepModuleBoundaries: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce deep-module encapsulation: import other modules only through their root entry files, keep test fixtures private to their module, and never `export *` internal subfolders.",
    },
    messages: {
      looseFile: "File sits directly inside module root `{{root}}/` without belonging to a named module folder.",
      internalImport:
        "Import module `{{module}}` through its public root entry file instead of reaching into internal path `{{specifier}}`.",
      testInternalImport:
        "Tests should exercise module `{{module}}` through its public root entry file rather than importing internal path `{{specifier}}`.",
      crossModuleFixture: "Do not import test file or fixture `{{specifier}}` across module boundaries.",
      reexportAllInternal:
        "Do not `export *` from internal subfolder `{{specifier}}` in a module entrypoint; export an explicit public API instead.",
      directoryImport: "Import an explicit entry file inside `{{module}}` instead of bare directory `{{specifier}}`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          roots: { type: "array", items: { type: "string" } },
          testFolders: { type: "array", items: { type: "string" } },
          allowTestInternal: { type: "boolean" },
          allowLooseFiles: { type: "boolean" },
          allowDirectoryImports: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as DeepModuleBoundariesOptions;
    const roots = (options.roots ?? []).map(cleanRoot);
    if (roots.length === 0) return {};

    const testFolders = new Set<string>(options.testFolders ?? ["tests", "__tests__"]);
    const allowTestInternal = options.allowTestInternal === true;
    const allowLooseFiles = options.allowLooseFiles === true;
    const allowDirectoryImports = options.allowDirectoryImports === true;

    const paths = boundaryPaths(context);
    const fromCoords = locateInRoots(paths, roots);
    const fromIsTest = isTestPath(fromCoords?.path ?? paths[0] ?? "", testFolders);

    const checkSpecifier = (node: AstNode, specifier: string | undefined): void => {
      if (specifier === undefined) return;
      const target = locateInRoots(targetsOf(specifier, paths, roots), roots);
      if (target === undefined) return;

      const sameModule = fromCoords !== undefined && fromCoords.root === target.root && fromCoords.name === target.name;

      if (target.inside.length === 0) {
        if (!allowDirectoryImports && !sameModule) {
          context.report({ node, messageId: "directoryImport", data: { module: target.name, specifier } });
        }
        return;
      }

      if (target.inside.length === 1) return;

      if (isTestPath(target.path, testFolders)) {
        if (!sameModule || !fromIsTest) {
          context.report({ node, messageId: "crossModuleFixture", data: { specifier } });
        }
        return;
      }

      if (!sameModule) {
        context.report({ node, messageId: "internalImport", data: { module: target.name, specifier } });
        return;
      }

      if (fromIsTest && !allowTestInternal) {
        context.report({ node, messageId: "testInternalImport", data: { module: target.name, specifier } });
        return;
      }

      if (node.type === "ExportAllDeclaration" && fromCoords.inside.length === 1) {
        context.report({ node, messageId: "reexportAllInternal", data: { specifier } });
      }
    };

    return {
      Program(node) {
        if (!allowLooseFiles && fromCoords !== undefined && fromCoords.inside.length === 0 && !fromIsTest) {
          context.report({ node, messageId: "looseFile", data: { root: fromCoords.root } });
        }
      },
      ...onModuleNames(context, checkSpecifier),
    };
  },
};
