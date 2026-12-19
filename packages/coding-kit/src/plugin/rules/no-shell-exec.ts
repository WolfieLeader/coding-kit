import {
  type AstNode,
  createModuleImportTracker,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isStaticString,
  isUndefinedNode,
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

const SHELL_BASENAMES = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "ash",
  "csh",
  "tcsh",
  "fish",
  "cmd",
  "cmd.exe",
  "powershell",
  "powershell.exe",
  "pwsh",
  "pwsh.exe",
]);

function executableBasename(program: string): string {
  const normalized = program.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  return (idx === -1 ? normalized : normalized.slice(idx + 1)).toLowerCase();
}

function isShellCommandFlag(flag: string): boolean {
  const lower = flag.toLowerCase();
  if (lower === "/c" || lower === "-c" || lower === "-command" || lower === "-encodedcommand" || lower === "-enc") {
    return true;
  }
  // Combined POSIX short flags like `-lc`, `-ec`, `-xc`.
  return /^-[a-zA-Z]*c$/.test(flag);
}

function hasEnabledShellOption(optionsNode: AstNode | undefined): AstNode | undefined {
  const obj = unwrapExpression(optionsNode);
  if (obj?.type !== "ObjectExpression") return undefined;
  const shellProp = getObjectProperty(obj, "shell");
  if (shellProp === undefined || !isAstNode(shellProp.value)) return undefined;
  const val = unwrapExpression(shellProp.value);
  if (val === undefined || isUndefinedNode(val)) return undefined;
  if (val.type === "Literal" && val.value === false) return undefined;
  // Any literal true, non-empty string, or dynamic expression (e.g. process.platform === "win32") enables a shell.
  return shellProp;
}

function isDynamicShellInvocation(args: readonly AstNode[]): boolean {
  const program = getStringValue(args[0]);
  if (program === undefined || !SHELL_BASENAMES.has(executableBasename(program))) {
    return false;
  }
  const argvNode = unwrapExpression(args[1]);
  if (argvNode?.type !== "ArrayExpression") return false;
  const elements = argvNode.elements ?? [];
  for (let i = 0; i < elements.length; i++) {
    const str = getStringValue(elements[i]);
    if (str !== undefined && isShellCommandFlag(str)) {
      // Only inspect the script argument immediately following `-c` / `/c` / `-Command`.
      // Positional parameters after the script (e.g. `sh -c 'echo "$1"' _ userInput`) are safe.
      const scriptArg = elements[i + 1];
      return scriptArg !== null && scriptArg !== undefined && !isStaticString(scriptArg);
    }
  }
  return false;
}

export const noShellExec: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow spawning a subshell via child_process.exec/execSync, enabled shell options, or spawn('sh', ['-c', dynamic]); use execFile/spawn with an explicit argv array.",
      recommended: true,
    },
    schema: [],
    messages: {
      noExec:
        "Avoid `{{method}}()` which invokes a subshell and enables command injection. Use `execFile`/`execFileSync` or `spawn` with an argv array.",
      noShellOption:
        "Avoid enabling `shell` in `{{method}}()`. Pass the executable and argv array directly without a subshell.",
      noDynamicShell:
        "Avoid spawning a shell (`sh -c` / `cmd /c`) with a dynamic command string in `{{method}}()`. Invoke the target binary directly with an argv array or pass dynamic values as positional args.",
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
        const fnName = cpTracker.resolveCallName(node.callee, context);
        if (fnName === undefined) return;

        if (ALWAYS_SHELL_METHODS.has(fnName)) {
          context.report({ node, messageId: "noExec", data: { method: fnName } });
          return;
        }

        const optIndex = SHELL_OPTION_METHODS[fnName];
        if (optIndex === undefined) return;
        const args = node.arguments ?? [];

        if (isDynamicShellInvocation(args)) {
          context.report({ node, messageId: "noDynamicShell", data: { method: fnName } });
          return;
        }

        // `execFile(file, opts, cb)` or `spawn(cmd, args, opts)` can place options at index 1 or 2.
        const candidates = [args[optIndex], args[optIndex - 1]];
        for (const candidate of candidates) {
          const shellProp = hasEnabledShellOption(candidate);
          if (shellProp !== undefined) {
            context.report({ node: shellProp, messageId: "noShellOption", data: { method: fnName } });
            return;
          }
        }
      },
    };
  },
};
