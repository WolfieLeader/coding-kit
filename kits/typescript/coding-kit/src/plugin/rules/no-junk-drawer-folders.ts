import { asNodeList, type AstNode, type RuleModule } from "../ast.ts";

const CATCH_ALL_NAMES = new Set(["utils", "util", "helpers", "helper", "common", "shared", "misc", "experiments"]);
const EXTENSION_SUFFIX = /\.(?:[cm]?[jt]sx?)$/i;
/** One or two functions can still share one subject, which the folder names. From three on, the file collects. */
const COLLECTS_FROM = 3;
const TYPE_DECLARATIONS = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration"]);

/** The catch-all name a file goes by: its own (`utils.ts`), or its folder's when it is an index (`utils/index.ts`). */
function catchAllName(filename: string): string | undefined {
  const [folder = "", file = ""] = filename.replaceAll("\\", "/").split("/").slice(-2);
  const base = file.replace(EXTENSION_SUFFIX, "").toLowerCase();
  if (CATCH_ALL_NAMES.has(base)) return file;
  return base === "index" && CATCH_ALL_NAMES.has(folder.toLowerCase()) ? `${folder}/${file}` : undefined;
}

/** How many values the file itself exports: not types, and not what it passes on from another file. */
function countOwnExports(program: AstNode): number {
  let count = 0;
  for (const statement of asNodeList(program.body)) {
    if (statement.type === "ExportDefaultDeclaration") count += 1;
    if (statement.type !== "ExportNamedDeclaration" || statement.source) continue;
    const { declaration } = statement;
    if (!declaration) count += statement.specifiers?.length ?? 0;
    else if (!TYPE_DECLARATIONS.has(declaration.type)) count += declaration.declarations?.length ?? 1;
  }
  return count;
}

export const noJunkDrawerFolders: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Refuse a file named after no subject (`utils.ts`, `helpers.ts`, `common.ts`, `shared.ts`, `misc.ts`, or the index of such a folder), once it exports three values or more: unrelated code collects there.",
    },
    messages: {
      junkFile:
        "File '{{name}}' names a catch-all category instead of what it owns. Name it after its concrete responsibility or move it into a domain module.",
    },
    schema: [],
  },
  create(context) {
    return {
      Program(node) {
        const name = catchAllName(context.filename ?? "");
        if (name !== undefined && countOwnExports(node) >= COLLECTS_FROM)
          context.report({ node, messageId: "junkFile", data: { name } });
      },
    };
  },
};
