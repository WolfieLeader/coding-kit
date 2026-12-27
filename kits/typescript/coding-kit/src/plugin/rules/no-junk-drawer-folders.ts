import { asNodeList, getStringValue, type AstNode, type RuleModule } from "../ast.ts";

const CATCH_ALL_NAMES = new Set(["utils", "util", "helpers", "helper", "common", "shared", "misc", "experiments"]);
/** `shared` and `common` can say who uses a folder: `client/`, `server/` and `shared/`. */
const CATCH_ALL_FOLDERS = new Set(["utils", "util", "helpers", "helper", "misc"]);
/** Where an app's folders are named for subjects. In `protocols/utils/`, the folder above already names one. */
const SOURCE_ROOTS = new Set(["app", "lib", "src"]);
/** `../billing/invoice.ts` and `@/billing/invoice`: the app's own code, outside the file's folder. */
const OWN_CODE = /^(?:\.\.|[@~#])\//;
const EXTENSION_SUFFIX = /\.(?:[cm]?[jt]sx?)$/i;
/** One or two functions can still share one subject, which the folder names. From three on, the file collects. */
const COLLECTS_FROM = 3;
const TYPE_DECLARATIONS = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration"]);

/** How many values the file itself exports: not types, and not what it passes on from another file. */
function countOwnExports(program: AstNode): number {
  let count = 0;
  for (const statement of asNodeList(program.body)) {
    if (statement.type === "ExportDefaultDeclaration") count += 1;
    if (statement.type !== "ExportNamedDeclaration" || statement.source || statement.exportKind === "type") continue;
    const { declaration, specifiers = [] } = statement;
    if (!declaration) count += specifiers.filter(({ exportKind }) => exportKind !== "type").length;
    else if (!TYPE_DECLARATIONS.has(declaration.type)) count += declaration.declarations?.length ?? 1;
  }
  return count;
}

export const noJunkDrawerFolders: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Refuse a file named after no subject (`utils.ts`, `helpers.ts`, `common.ts`, `shared.ts`, `misc.ts`, or the index of such a folder) once it exports three values, and a file in `src/utils/`, `src/helpers/` or `src/misc/` that imports the app's own code: it belongs with that code.",
    },
    messages: {
      junkFolder:
        "This file uses '{{source}}', so it is no general helper, and '{{name}}/' hides what it is about. Move it next to the code that it works on, or into a folder named for its subject, such as `billing/`.",
      junkFile:
        "File '{{name}}' names a catch-all category instead of what it owns. Name it after its concrete responsibility or move it into a domain module.",
    },
    schema: [],
  },
  create(context) {
    return {
      Program(node) {
        const [file = "", folder = "", root = ""] = context.filename.split(/[\\/]/).toReversed();
        const base = file.replace(EXTENSION_SUFFIX, "").toLowerCase();
        const isIndex = base === "index" && CATCH_ALL_NAMES.has(folder.toLowerCase());
        if (isIndex || CATCH_ALL_NAMES.has(base)) {
          const name = isIndex ? `${folder}/${file}` : file;
          if (countOwnExports(node) >= COLLECTS_FROM) context.report({ node, messageId: "junkFile", data: { name } });
        } else if (SOURCE_ROOTS.has(root) && CATCH_ALL_FOLDERS.has(folder.toLowerCase())) {
          const source = asNodeList(node.body)
            .map((statement) => getStringValue(statement.source) ?? "")
            .find((from) => OWN_CODE.test(from));
          if (source !== undefined) context.report({ node, messageId: "junkFolder", data: { name: folder, source } });
        }
      },
    };
  },
};
