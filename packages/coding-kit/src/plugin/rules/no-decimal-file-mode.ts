import {
  type AstNode,
  createModuleImportTracker,
  getObjectProperty,
  isAstNode,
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

function isNonOctalNumericLiteral(context: RuleContext, node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "Literal" || typeof target.value !== "number") return undefined;
  const raw = (target.raw ?? context.sourceCode.getText(target)).trim();
  if (/^0[oO][0-7_]+$/.test(raw) || raw === "0") return undefined;
  return raw;
}

export const noDecimalFileMode: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require octal literals (0o755, 0o600) instead of decimal or hex numbers for Node.js fs permission modes.",
      recommended: true,
    },
    schema: [],
    messages: {
      nonOctalMode:
        "File permission mode `{{raw}}` is not an octal literal (decimal 755 is 0o1363!). Use an explicit octal literal like `0o755` or `0o600`.",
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
        if (!fsTracker.hasImport()) return;
        const fnName = fsTracker.resolveCallName(node.callee);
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
