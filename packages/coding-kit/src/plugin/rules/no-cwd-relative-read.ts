import {
  type AstNode,
  createBunTracker,
  createModuleImportTracker,
  getStringValue,
  type ModuleImportTracker,
  resolveBunApi,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

/** `node:fs`, `fs/promises` and `fs-extra` calls that read the path in their first argument. */
const READS = new Set([
  "readFile",
  "readFileSync",
  "createReadStream",
  "readdir",
  "readdirSync",
  "opendir",
  "opendirSync",
  "stat",
  "statSync",
  "lstat",
  "lstatSync",
  "access",
  "accessSync",
  "exists",
  "existsSync",
  "open",
  "openSync",
  "openAsBlob",
  "realpath",
  "realpathSync",
  "watch",
  "watchFile",
  "pathExists",
  "pathExistsSync",
  "readJson",
  "readJsonSync",
  "readJSON",
  "readJSONSync",
]);
const FS_MODULES = new Set(["fs", "node:fs", "fs/promises", "node:fs/promises", "fs-extra"]);
const PATH_MODULES = new Set(["path", "node:path"]);
/** Absolute (`/`, `\`, `C:`), home (`~`) and URL (`file:`) paths don't depend on the start directory. */
const NOT_RELATIVE = /^(?:[/\\~]|[a-z][\d+.a-z-]*:)/i;
const MAX_DEPTH = 6;

/** `import { promises as fsp } from "fs"` makes `fsp` a namespace of the same reads. */
function promoteFsPromises(tracker: ModuleImportTracker): void {
  for (const [local, exported] of tracker.named) {
    if (exported !== "promises") continue;
    tracker.named.delete(local);
    tracker.namespaces.add(local);
  }
}

export const noCwdRelativeRead: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow reading a relative path in a Node or Bun service: it resolves against the directory the process started in, not the file's folder.",
      recommended: true,
    },
    schema: [],
    messages: {
      cwdRelativeRead:
        '`{{name}}` gets a relative path, which resolves against the directory the process started in, not this file\'s folder: started anywhere else, the service reads another file or none. For a file that ships with the code, start from `import.meta.dirname` or `new URL("./…", import.meta.url)`. For the start directory on purpose, write `path.join(process.cwd(), …)`.',
    },
  },
  create(context) {
    const fsTracker = createModuleImportTracker(FS_MODULES);
    const pathTracker = createModuleImportTracker(PATH_MODULES);
    const bunTracker = createBunTracker();
    const trackers = [fsTracker, pathTracker, bunTracker];

    /** The text a string, template or `+` concatenation starts with, through `const` bindings. */
    const leadingText = (node: AstNode | null | undefined, ctx: RuleContext, depth: number): string | undefined => {
      const target = resolveConstExpr(node, ctx);
      if (target === undefined || depth <= 0) return undefined;
      const value = getStringValue(target);
      if (value !== undefined) return value;
      if (target.type === "TemplateLiteral") {
        const head = target.quasis?.[0]?.value.cooked ?? "";
        return head === "" ? leadingText(target.expressions?.[0], ctx, depth - 1) : head;
      }
      if (target.type === "BinaryExpression" && target.operator === "+")
        return leadingText(target.left, ctx, depth - 1);
      return undefined;
    };

    /** True for a relative path literal, or `path.join`/`path.resolve` that can only build one. */
    const isCwdRelative = (node: AstNode | null | undefined, ctx: RuleContext, depth: number): boolean => {
      const target = resolveConstExpr(node, ctx);
      if (target === undefined || depth <= 0) return false;
      if (target.type === "CallExpression") {
        const call = pathTracker.resolveCall(target, ctx);
        const [first] = call?.args ?? [];
        if (call?.name === "join") return isCwdRelative(first, ctx, depth - 1);
        // A later argument from a variable may be absolute, so `resolve` needs every part to be relative.
        if (call?.name === "resolve") {
          return first !== undefined && call.args.every((arg) => isCwdRelative(arg, ctx, depth - 1));
        }
        return false;
      }
      const text = leadingText(target, ctx, depth);
      return text !== undefined && text !== "" && !NOT_RELATIVE.test(text);
    };

    return {
      ImportDeclaration(node) {
        for (const tracker of trackers) tracker.onImportDeclaration(node);
        promoteFsPromises(fsTracker);
      },
      TSImportEqualsDeclaration(node) {
        for (const tracker of trackers) tracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        for (const tracker of trackers) tracker.onVariableDeclarator(node);
        promoteFsPromises(fsTracker);
      },
      CallExpression(node) {
        const read = fsTracker.resolveCall(node, context);
        if (read !== undefined && READS.has(read.name)) {
          if (isCwdRelative(read.args[0], context, MAX_DEPTH)) {
            context.report({ node, messageId: "cwdRelativeRead", data: { name: read.name } });
          }
          return;
        }
        if (
          resolveBunApi(node.callee, bunTracker, context) === "file" &&
          isCwdRelative(node.arguments?.[0], context, MAX_DEPTH)
        ) {
          context.report({ node, messageId: "cwdRelativeRead", data: { name: "Bun.file" } });
        }
      },
    };
  },
};
