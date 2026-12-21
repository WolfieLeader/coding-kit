import { getStringValue, type AstNode, type RuleModule } from "../ast.ts";

interface DeepModuleBoundariesOptions {
  readonly roots?: readonly string[];
  readonly testFolders?: readonly string[];
  readonly allowTestInternal?: boolean;
  readonly allowLooseFiles?: boolean;
  readonly allowDirectoryImports?: boolean;
}

interface ModuleCoords {
  readonly root: string;
  readonly name: string;
  readonly inside: readonly string[];
}

function normalizePath(p: string): string {
  return p.replaceAll("\\", "/").replace(/^\.\//, "");
}

function relativeToRoot(filename: string, cwd: string | undefined, roots: readonly string[]): string {
  const normFile = normalizePath(filename);
  if (cwd !== undefined && cwd.length > 0) {
    const normCwd = normalizePath(cwd).replace(/(?<!\/)\/+$/, "");
    if (normFile.startsWith(`${normCwd}/`)) {
      return normFile.slice(normCwd.length + 1);
    }
  }
  // Fall back to matching the longest configured root segment inside absolute filenames so
  // linting from a subdirectory produces identical coordinates to linting from the repo root.
  for (const rawRoot of roots) {
    const root = normalizePath(rawRoot).replace(/^\/+|(?<!\/)\/+$/g, "");
    if (root.length === 0) continue;
    const marker = `/${root}/`;
    const idx = normFile.indexOf(marker);
    if (idx !== -1) {
      return normFile.slice(idx + 1);
    }
  }
  return normFile.replace(/^\/+/, "");
}

function resolveRelativePath(fromFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const parts = fromFile.split("/");
  parts.pop();
  for (const seg of specifier.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join("/");
}

function locateInRoots(relPath: string, roots: readonly string[]): ModuleCoords | undefined {
  for (const rawRoot of roots) {
    const root = normalizePath(rawRoot).replace(/^\/+|(?<!\/)\/+$/g, "");
    if (root.length === 0) continue;
    if (!relPath.startsWith(`${root}/`)) continue;
    const rest = relPath
      .slice(root.length + 1)
      .split("/")
      .filter((s) => s.length > 0);
    const modName = rest[0];
    if (modName === undefined) continue;
    return { root, name: modName, inside: rest.slice(1) };
  }
  return undefined;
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
    const roots = options.roots ?? [];
    if (roots.length === 0) return {};

    const testFolders = new Set<string>(options.testFolders ?? ["tests", "__tests__"]);
    const allowTestInternal = options.allowTestInternal === true;
    const allowLooseFiles = options.allowLooseFiles === true;
    const allowDirectoryImports = options.allowDirectoryImports === true;

    const currentFile = relativeToRoot(context.filename ?? "", context.cwd, roots);
    const fromCoords = locateInRoots(currentFile, roots);
    const fromIsTest = isTestPath(currentFile, testFolders);

    const checkSpecifier = (node: AstNode, specifier: string | undefined, isExportAll: boolean): void => {
      if (specifier === undefined) return;
      const resolved = resolveRelativePath(currentFile, specifier);
      if (resolved === undefined) return;
      const target = locateInRoots(resolved, roots);
      if (target === undefined) return;

      const sameModule = fromCoords !== undefined && fromCoords.root === target.root && fromCoords.name === target.name;

      if (target.inside.length === 0) {
        if (!allowDirectoryImports && !sameModule) {
          context.report({ node, messageId: "directoryImport", data: { module: target.name, specifier } });
        }
        return;
      }

      if (target.inside.length === 1) return;

      if (isTestPath(resolved, testFolders)) {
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

      if (isExportAll && fromCoords.inside.length === 1) {
        context.report({ node, messageId: "reexportAllInternal", data: { specifier } });
      }
    };

    return {
      Program(node) {
        if (!allowLooseFiles && fromCoords !== undefined && fromCoords.inside.length === 0 && !fromIsTest) {
          context.report({ node, messageId: "looseFile", data: { root: fromCoords.root } });
        }
      },
      ImportDeclaration(node) {
        checkSpecifier(node, getStringValue(node.source), false);
      },
      ExportNamedDeclaration(node) {
        checkSpecifier(node, getStringValue(node.source), false);
      },
      ExportAllDeclaration(node) {
        checkSpecifier(node, getStringValue(node.source), true);
      },
      ImportExpression(node) {
        checkSpecifier(node, getStringValue(node.source), false);
      },
    };
  },
};
