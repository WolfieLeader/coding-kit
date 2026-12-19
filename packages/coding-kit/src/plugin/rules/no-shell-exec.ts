import {
  type AstNode,
  createModuleImportTracker,
  getObjectProperty,
  isAstNode,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const CHILD_PROCESS_SPECIFIERS = new Set(["node:child_process", "child_process"]);

const ALWAYS_SHELL_METHODS = new Set(["exec", "execSync"]);

const SHELL_OPTION_METHODS: Readonly<Record<string, number>> = {
  spawn: 2,
  spawnSync: 2,
  execFile: 2,
  execFileSync: 2,
};

function hasTruthyShellOption(optionsNode: AstNode | undefined): AstNode | undefined {
  const obj = unwrapExpression(optionsNode);
  if (obj?.type !== "ObjectExpression") return undefined;
  const shellProp = getObjectProperty(obj, "shell");
  if (shellProp === undefined || !isAstNode(shellProp.value)) return undefined;
  const val = unwrapExpression(shellProp.value);
  if (val?.type === "Literal") {
    if (val.value === true || (typeof val.value === "string" && val.value.length > 0)) {
      return shellProp;
    }
    return undefined;
  }
  return undefined;
}

export const noShellExec: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow spawning a subshell via child_process.exec/execSync or shell: true; use execFile/spawn with an explicit argv array.",
      recommended: true,
    },
    schema: [],
    messages: {
      noExec:
        "Avoid `{{method}}()` which invokes a subshell and enables command injection. Use `execFile`/`execFileSync` or `spawn` with an argv array.",
      noShellOption:
        "Avoid `shell: true` (or a shell path) in `{{method}}()`. Pass the executable and argv array directly without a subshell.",
    },
  },
  create(context) {
    const cpTracker = createModuleImportTracker(CHILD_PROCESS_SPECIFIERS);

    return {
      ImportDeclaration(node) {
        cpTracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        cpTracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        if (!cpTracker.hasImport()) return;
        const fnName = cpTracker.resolveCallName(node.callee);
        if (fnName === undefined) return;

        if (ALWAYS_SHELL_METHODS.has(fnName)) {
          context.report({ node, messageId: "noExec", data: { method: fnName } });
          return;
        }

        const optIndex = SHELL_OPTION_METHODS[fnName];
        if (optIndex === undefined) return;
        const args = node.arguments ?? [];

        // `execFile(file, opts, cb)` or `spawn(cmd, args, opts)` can place options at index 1 or 2.
        const candidates = [args[optIndex], args[optIndex - 1]];
        for (const candidate of candidates) {
          const shellProp = hasTruthyShellOption(candidate);
          if (shellProp !== undefined) {
            context.report({ node: shellProp, messageId: "noShellOption", data: { method: fnName } });
            return;
          }
        }
      },
    };
  },
};
