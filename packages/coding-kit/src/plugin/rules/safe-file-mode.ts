import {
  type AstNode,
  createModuleImportTracker,
  getObjectProperty,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const FS_SPECIFIERS = new Set(["node:fs", "node:fs/promises", "fs", "fs/promises"]);

/** Methods where a direct numeric mode argument sits at a specific parameter index. */
const DIRECT_MODE_ARG_INDEX: Readonly<Record<string, number>> = {
  chmod: 1,
  chmodSync: 1,
  fchmod: 1,
  fchmodSync: 1,
  lchmod: 1,
  lchmodSync: 1,
  mkdir: 1,
  mkdirSync: 1,
  open: 2,
  openSync: 2,
};

/** Methods whose options object at a specific argument index accepts `{ mode }`. */
const OPTIONS_MODE_ARG_INDEX: Readonly<Record<string, number>> = {
  mkdir: 1,
  mkdirSync: 1,
  writeFile: 2,
  writeFileSync: 2,
  appendFile: 2,
  appendFileSync: 2,
  mkdtemp: 1,
  mkdtempSync: 1,
};

/**
 * `chmod` sets the mode as given, while `mkdir`, `open` and `writeFile` pass theirs through the
 * umask (Node defaults them to 0o777 and 0o666). So only a chmod mode is checked for others-write.
 */
const CHMOD_CALLS = new Set(["chmod", "chmodSync", "fchmod", "fchmodSync", "lchmod", "lchmodSync"]);
const OTHERS_WRITE = 0o002;
/** A sticky shared folder (0o1777, like /tmp) lets each user delete only their own files. */
const STICKY_BIT = 0o1000;
const OCTAL_LITERAL = /^0[oO][0-7_]+$/;
const OCTAL_STRING = /^[0-7]+$/;

/** A constant mode: a number, or a string, which Node reads as octal. */
function staticMode(node: AstNode | undefined, context: RuleContext): number | undefined {
  const target = resolveConstExpr(node, context);
  if (target?.type === "Literal" && typeof target.value === "number") return target.value;
  const text = getStringValue(target);
  return text !== undefined && OCTAL_STRING.test(text) ? Number.parseInt(text, 8) : undefined;
}

function isNonOctalNumericLiteral(context: RuleContext, node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "Literal" || typeof target.value !== "number") return undefined;
  const raw = (target.raw ?? context.sourceCode.getText(target)).trim();
  if (OCTAL_LITERAL.test(raw) || raw === "0") return undefined;
  return raw;
}

export const safeFileMode: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require octal literals (0o755, 0o600) for Node.js fs permission modes, and disallow `chmod` to a mode every user can write.",
      recommended: true,
    },
    schema: [],
    messages: {
      nonOctalMode:
        "File permission mode `{{raw}}` is not an octal literal (decimal 755 is 0o1363!). Use an explicit octal literal like `0o755` or `0o600`.",
      worldWritableMode:
        "`chmod` to `{{mode}}` lets every user on the host write this path, and chmod ignores the umask. Drop the others-write bit: `0o755` for a folder, `0o644` or `0o600` for a file.",
    },
  },
  create(context) {
    const fsTracker = createModuleImportTracker(FS_SPECIFIERS);

    return {
      ImportDeclaration(node) {
        fsTracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        fsTracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const fnName = fsTracker.resolveCallName(node.callee, context);
        if (fnName === undefined) return;
        const args = node.arguments ?? [];

        const directIndex = DIRECT_MODE_ARG_INDEX[fnName];
        if (directIndex !== undefined) {
          const modeArg = args[directIndex];
          const badRaw = isNonOctalNumericLiteral(context, modeArg);
          if (badRaw !== undefined && modeArg !== undefined) {
            context.report({
              node: modeArg,
              messageId: "nonOctalMode",
              data: { raw: badRaw },
            });
            return;
          }
        }

        if (CHMOD_CALLS.has(fnName)) {
          const mode = staticMode(args[1], context);
          if (mode !== undefined && (mode & OTHERS_WRITE) !== 0 && (mode & STICKY_BIT) === 0) {
            context.report({
              node: args[1] ?? node,
              messageId: "worldWritableMode",
              data: { mode: `0o${mode.toString(8)}` },
            });
          }
          return;
        }

        const optIndex = OPTIONS_MODE_ARG_INDEX[fnName];
        if (optIndex !== undefined) {
          const optArg = unwrapExpression(args[optIndex]);
          if (optArg?.type === "ObjectExpression") {
            const modeProp = getObjectProperty(optArg, "mode");
            const modeVal = modeProp !== undefined && isAstNode(modeProp.value) ? modeProp.value : undefined;
            const badRaw = isNonOctalNumericLiteral(context, modeVal);
            if (badRaw !== undefined && modeVal !== undefined) {
              context.report({
                node: modeVal,
                messageId: "nonOctalMode",
                data: { raw: badRaw },
              });
            }
          }
        }
      },
    };
  },
};
