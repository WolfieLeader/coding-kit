import {
  type AstNode,
  createModuleImportTracker,
  getObjectProperty,
  isAstNode,
  isUndefinedNode,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  resolveStaticStringValues,
  type RuleContext,
  type RuleModule,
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

function hasEnabledShellOption(optionsNode: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const obj = resolveConstExpr(optionsNode, context);
  if (obj?.type !== "ObjectExpression") return undefined;
  const shellProp = getObjectProperty(obj, "shell");
  if (shellProp === undefined || !isAstNode(shellProp.value)) return undefined;
  const val = resolveConstExpr(shellProp.value, context);
  if (val === undefined || isUndefinedNode(val)) return undefined;
  if (resolveStaticBoolean(val, context) === false) return undefined;
  // Any literal true, non-empty string, or dynamic expression (e.g. process.platform === "win32") enables a shell.
  return shellProp;
}

function isDynamicShellInvocation(args: readonly AstNode[], context: RuleContext): boolean {
  const programs = resolveStaticStringValues(args[0], context);
  if (programs.length === 0) return false;
  const argvNode = resolveConstExpr(args[1], context);
  if (argvNode?.type !== "ArrayExpression") return false;
  const elements = argvNode.elements ?? [];

  for (const program of programs) {
    const base = executableBasename(program);
    let startIdx = 0;
    let isShell = SHELL_BASENAMES.has(base);
    // Handle `/usr/bin/env sh -c ...` or `env VAR=1 bash -c ...` wrapper invocations.
    if (!isShell && base === "env") {
      while (startIdx < elements.length) {
        const tok = resolveStaticString(elements[startIdx], context);
        if (tok === undefined) break;
        if (tok.startsWith("-") || tok.includes("=")) {
          startIdx += 1;
          continue;
        }
        isShell = SHELL_BASENAMES.has(executableBasename(tok));
        startIdx += 1;
        break;
      }
    }
    if (!isShell) continue;

    for (let i = startIdx; i < elements.length; i += 1) {
      const strs = resolveStaticStringValues(elements[i], context);
      if (strs.some((s) => isShellCommandFlag(s))) {
        const scriptArg = elements[i + 1];
        if (scriptArg === null || scriptArg === undefined) continue;
        if (resolveStaticString(scriptArg, context) === undefined) {
          return true;
        }
      }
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
      TSImportEqualsDeclaration(node) {
        cpTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        cpTracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const resolved = cpTracker.resolveCall(node, context);
        if (resolved === undefined) return;
        const { name: fnName, args } = resolved;

        if (ALWAYS_SHELL_METHODS.has(fnName)) {
          context.report({ node, messageId: "noExec", data: { method: fnName } });
          return;
        }

        const optIndex = SHELL_OPTION_METHODS[fnName];
        if (optIndex === undefined) return;

        if (isDynamicShellInvocation(args, context)) {
          context.report({ node, messageId: "noDynamicShell", data: { method: fnName } });
          return;
        }

        // `execFile(file, opts, cb)` or `spawn(cmd, args, opts)` can place options at index 1 or 2.
        const candidates = [args[optIndex], args[optIndex - 1]];
        for (const candidate of candidates) {
          const shellProp = hasEnabledShellOption(candidate, context);
          if (shellProp !== undefined) {
            context.report({ node: shellProp, messageId: "noShellOption", data: { method: fnName } });
            return;
          }
        }
      },
    };
  },
};
