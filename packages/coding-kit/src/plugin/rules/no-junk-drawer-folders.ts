import { getStringValue, type AstNode, type RuleModule } from "../ast.ts";

const JUNK_DRAWER_SEGMENTS = new Set(["utils", "util", "helpers", "helper", "common", "shared", "misc", "experiments"]);
const EXTENSION_SUFFIX = /\.(?:[cm]?[jt]sx?)$/i;

function isLocalOrAliasSpecifier(specifier: string): boolean {
  return (
    specifier.startsWith(".") ||
    specifier.startsWith("/") ||
    specifier.startsWith("@/") ||
    specifier.startsWith("~/") ||
    specifier.startsWith("#") ||
    specifier.startsWith("src/")
  );
}

function findJunkDrawerSegment(specifier: string): string | undefined {
  if (!isLocalOrAliasSpecifier(specifier)) return undefined;

  const withoutQuery = specifier.split("?")[0] ?? specifier;
  const cleaned = withoutQuery.startsWith("#")
    ? (withoutQuery.slice(1).split("#")[0] ?? "")
    : (withoutQuery.split("#")[0] ?? "");
  const withoutExt = cleaned.replace(EXTENSION_SUFFIX, "");

  const segments = withoutExt.split("/").filter((s) => s.length > 0 && s !== "." && s !== "..");
  for (const segment of segments) {
    const lower = segment.toLowerCase();
    if (JUNK_DRAWER_SEGMENTS.has(lower)) {
      return segment;
    }
  }

  return undefined;
}

function projectRelativeParts(filename: string): string[] {
  const normalized = filename.replaceAll("\\", "/");
  // Inspect only segments under a project source root when an absolute OS path is given,
  // avoiding false positives from parent directories like `/tmp/shared/...`.
  const anchorMatch = /(?:^|\/)((?:src|app|apps|packages|libs|lib|server|web|client)\/.*)$/.exec(normalized);
  const rel = anchorMatch?.[1] ?? normalized.split("/").slice(-2).join("/");
  return rel.split("/").filter((part) => part.length > 0);
}

function findJunkInFilename(filename: string): { readonly kind: "folder" | "file"; readonly name: string } | undefined {
  if (filename.length === 0 || filename === "<input>") return undefined;
  const parts = projectRelativeParts(filename);
  if (parts.length === 0) return undefined;

  const file = parts[parts.length - 1] ?? "";
  const dirParts = parts.slice(0, -1);

  for (const folder of dirParts) {
    if (JUNK_DRAWER_SEGMENTS.has(folder.toLowerCase())) {
      return { kind: "folder", name: folder };
    }
  }

  const base = file.replace(EXTENSION_SUFFIX, "").toLowerCase();
  if (JUNK_DRAWER_SEGMENTS.has(base)) {
    return { kind: "file", name: file };
  }

  return undefined;
}

export const noJunkDrawerFolders: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow catch-all folders and filenames (utils, helpers, common, shared, misc, experiments) in favor of domain-named modules.",
    },
    messages: {
      junkDrawer:
        "Avoid importing from catch-all path '{{source}}' ('{{segment}}'); move this code into a domain-named module (e.g., billing/, auth/, dates/).",
      junkFolder:
        "Folder '{{name}}/' names a catch-all category instead of an owner; move this file into a domain-named module.",
      junkFile:
        "File '{{name}}' names a catch-all category instead of what it owns. Name it after its concrete responsibility or move it into a domain module.",
    },
    schema: [],
  },
  create(context) {
    const checkSource = (sourceNode: AstNode | null | undefined): void => {
      const source = getStringValue(sourceNode);
      if (source === undefined || sourceNode === null || sourceNode === undefined) return;
      const segment = findJunkDrawerSegment(source);
      if (segment !== undefined) {
        context.report({
          node: sourceNode,
          messageId: "junkDrawer",
          data: { source, segment },
        });
      }
    };

    return {
      Program(node) {
        const hit = findJunkInFilename(context.filename ?? "");
        if (hit === undefined) return;
        if (hit.kind === "file") {
          context.report({ node, messageId: "junkFile", data: { name: hit.name } });
        } else {
          context.report({ node, messageId: "junkFolder", data: { name: hit.name } });
        }
      },
      ImportDeclaration(node) {
        checkSource(node.source);
      },
      ExportNamedDeclaration(node) {
        checkSource(node.source);
      },
      ExportAllDeclaration(node) {
        checkSource(node.source);
      },
      ImportExpression(node) {
        checkSource(node.source);
      },
    };
  },
};
