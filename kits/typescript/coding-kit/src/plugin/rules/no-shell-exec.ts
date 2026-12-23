import {
  type AstNode,
  createBunTracker,
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isTestFile,
  isUndefinedNode,
  resolveBunApi,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  resolveStaticStringValues,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";
import { isGuarded, letsAnyTextIn, matchedBy, originOf } from "../origin.ts";

const CHILD_PROCESS_SPECIFIERS = new Set(["node:child_process", "child_process"]);
const BUN_SPAWN_METHODS = new Set(["spawn", "spawnSync"]);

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
  const argvNode = resolveConstExpr(args[1], context);
  if (argvNode?.type !== "ArrayExpression") return false;
  return isDynamicShellCommand(args[0], argvNode.elements ?? [], context);
}

/**
 * Whether a shell can run something that the code didn't write. `git rev-parse HEAD`, a text picked from two and a
 * number can't carry a command. A test makes up its own script, so there only a value that any caller sets counts.
 */
function isOpenScript(script: AstNode | null | undefined, context: RuleContext): boolean {
  if (script === null || script === undefined || resolveStaticString(script, context) !== undefined) return false;
  return isTestFile(context) ? letsAnyTextIn(script, context) : originOf(script, context, "written") !== "fixed";
}

/** True when `program` is a shell (directly or through `env`) and the script after its `-c` flag is not static. */
function isDynamicShellCommand(
  program: AstNode | null | undefined,
  elements: readonly (AstNode | null)[],
  context: RuleContext,
): boolean {
  const programs = resolveStaticStringValues(program, context);
  if (programs.length === 0) return false;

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
        if (isOpenScript(scriptArg, context)) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Options that are whole by themselves. After any other, such as `-m`, the next argument is its value. */
const WHOLE_OPTION =
  /=|^--(?:all|bare|force|json|mirror|no-[\w-]+|prune|quiet|recursive|silent|tags|verbose|yes)$|^--?$/;

/** The part of an argument that decides its first character, or undefined when the code or a path does. */
function firstPart(item: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = resolveConstExpr(item, context);
  if (getStringValue(target) !== undefined) return undefined;
  if (target?.type === "TemplateLiteral") {
    return target.quasis?.[0]?.value.raw === "" ? firstPart(target.expressions?.[0], context) : undefined;
  }
  if (target?.type === "BinaryExpression" && target.operator === "+") return firstPart(target.left, context);
  const callee = target?.type === "CallExpression" ? unwrapExpression(target.callee) : target;
  const owner = resolveConstExpr(callee?.object, context);
  // `path.join(ROOT, name)`, `path.resolve(name)` and `new URL(address).href`.
  if (getIdentifierName(owner) === "path" && target?.type === "CallExpression") {
    return getMemberPropertyName(callee) === "join" ? firstPart(target.arguments?.[0], context) : undefined;
  }
  return owner?.type === "NewExpression" && getIdentifierName(owner.callee) === "URL"
    ? undefined
    : unwrapExpression(item);
}

/** Past `if (!/^[a-z0-9][a-z0-9-]*$/.test(branch)) return`: a pattern whose first character can't be a `-`. */
function beginsWithWord(use: AstNode, context: RuleContext): boolean {
  return isGuarded(use, context, (part, negated) => {
    const { text, pattern } = negated ? {} : matchedBy(part, context);
    if (pattern === undefined || context.sourceCode.getText(text) !== context.sourceCode.getText(use)) return false;
    const [, first] = /^\^(?:\(\?:)?(\[(?:\\.|[^\]\\])+\]|\\[dw]|\w)(?![*?]|\{[0,])/.exec(pattern.source) ?? [];
    const isOnlyWay = !pattern.multiline && !pattern.source.includes("|");
    return first !== undefined && isOnlyWay && !new RegExp(first).test("-");
  });
}

/** The argument that a request fills whole, where a program looks for its options: `["fetch", "origin", branch]`. */
function inputAsOption(
  program: AstNode | null | undefined,
  argv: readonly (AstNode | null)[],
  context: RuleContext,
): AstNode | undefined {
  const isShell = resolveStaticStringValues(program, context)
    .map(executableBasename)
    .some((name) => name === "env" || SHELL_BASENAMES.has(name));
  for (const [index, item] of argv.entries()) {
    const before = resolveStaticString(argv[index - 1], context) ?? "";
    const text = resolveStaticString(item, context) ?? "";
    // What follows the script in `sh -c 'echo "$1"' _ <text>` are arguments of the script.
    if (text === "--" || (isShell && isShellCommandFlag(text))) return undefined;
    const isValue = before.startsWith("-") && !WHOLE_OPTION.test(before);
    if (item === null || item.type === "SpreadElement" || isValue) continue;
    const first = firstPart(item, context);
    if (first === undefined || beginsWithWord(first, context) || beginsWithWord(item, context)) continue;
    if ([item, first].every((part) => originOf(part, context, "option") === "request")) return item;
  }
  return undefined;
}

/** The argv of `Bun.spawn(argv, options)` or `Bun.spawn({ cmd: argv })`. */
function bunSpawnArgv(arg: AstNode | undefined, context: RuleContext): readonly (AstNode | null)[] | undefined {
  let target = resolveConstExpr(arg, context);
  if (target?.type === "ObjectExpression") {
    const cmd = getObjectProperty(target, "cmd");
    target = isAstNode(cmd?.value) ? resolveConstExpr(cmd.value, context) : undefined;
  }
  return target?.type === "ArrayExpression" ? (target.elements ?? []) : undefined;
}

/** Where an unclosed quote opens in Bun Shell text, or -1 when every quote is closed. */
function openQuoteIndex(text: string): number {
  let open = -1;
  let quote = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\" && quote !== "'") {
      i += 1;
    } else if (quote === "" && (ch === '"' || ch === "'")) {
      quote = ch;
      open = i;
    } else if (ch === quote) {
      quote = "";
      open = -1;
    }
  }
  return open;
}

/**
 * True when Bun Shell text ends where a shell takes its script: right after `<shell> [-flags] -c`, or inside a quote
 * opened there, as in `bash -c "echo `. A value interpolated at that point runs as shell code.
 */
function endsInShellScript(text: string): boolean {
  const open = openQuoteIndex(text);
  const head = open === -1 ? text : text.slice(0, open);
  if (open === -1 && !/\s$/u.test(text)) return false;
  const tokens = head.trim().split(/\s+/u);
  let i = tokens.length - 1;
  if (!isShellCommandFlag(tokens[i] ?? "")) return false;
  i -= 1;
  while (i >= 0 && (tokens[i] ?? "").startsWith("-")) i -= 1;
  return i >= 0 && SHELL_BASENAMES.has(executableBasename(tokens[i] ?? ""));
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
        "Avoid `{{method}}()` with a value in the command: a shell reads it, so the value can run commands. Use `execFile`/`execFileSync` or `spawn` with an argv array.",
      noShellOption:
        "Avoid enabling `shell` in `{{method}}()`. Pass the executable and argv array directly without a subshell.",
      inputAsOption:
        'The request fills this argument whole, so it can be an option: `--upload-pack=<command>` makes `git fetch` run a command. Put `"--"` before it, or check it against a list or a pattern first.',
      noDynamicShell:
        "Avoid spawning a shell (`sh -c` / `cmd /c`) with a dynamic command string in `{{method}}()`. Invoke the target binary directly with an argv array or pass dynamic values as positional args.",
      noRawShell:
        "Avoid `{ raw: ... }` with a dynamic value in Bun Shell: it turns off escaping, so the value runs as shell code. Interpolate the value directly, which Bun escapes.",
    },
  },
  create(context) {
    const cpTracker = createModuleImportTracker(CHILD_PROCESS_SPECIFIERS);
    const bunTracker = createBunTracker();

    return {
      ImportDeclaration(node) {
        cpTracker.onImportDeclaration(node);
        bunTracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        cpTracker.onImportEqualsDeclaration(node);
        bunTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        cpTracker.onVariableDeclarator(node);
        bunTracker.onVariableDeclarator(node);
      },
      TaggedTemplateExpression(node) {
        if (resolveBunApi(node.tag, bunTracker, context) !== "$") return;
        const expressions = node.quasi?.expressions ?? [];
        for (const expression of expressions) {
          const value = resolveConstExpr(expression, context);
          const raw = value?.type === "ObjectExpression" ? getObjectProperty(value, "raw") : undefined;
          if (isAstNode(raw?.value) && resolveStaticString(raw.value, context) === undefined) {
            context.report({ node: expression, messageId: "noRawShell" });
            return;
          }
        }
        // Each dynamic value, checked against the shell text before it; a static value is part of that text.
        let text = "";
        const quasis = node.quasi?.quasis ?? [];
        for (const [index, expression] of expressions.entries()) {
          const quasi = quasis[index];
          text += quasi === undefined ? "" : (quasi.value.cooked ?? quasi.value.raw);
          const value = resolveStaticString(expression, context);
          if (value !== undefined) {
            text += value;
          } else if (endsInShellScript(text)) {
            context.report({ node, messageId: "noDynamicShell", data: { method: "$" } });
            return;
          } else {
            text += "value";
          }
        }
      },
      CallExpression(node) {
        const bunMethod = resolveBunApi(node.callee, bunTracker, context);
        if (bunMethod !== undefined && BUN_SPAWN_METHODS.has(bunMethod)) {
          const argv = bunSpawnArgv(node.arguments?.[0], context);
          if (argv !== undefined && isDynamicShellCommand(argv[0], argv.slice(1), context)) {
            context.report({ node, messageId: "noDynamicShell", data: { method: `Bun.${bunMethod}` } });
            return;
          }
          const option = argv === undefined ? undefined : inputAsOption(argv[0], argv.slice(1), context);
          if (option !== undefined) context.report({ node: option, messageId: "inputAsOption" });
          return;
        }
        const resolved = cpTracker.resolveCall(node, context);
        if (resolved === undefined) return;
        const { name: fnName, args } = resolved;

        if (ALWAYS_SHELL_METHODS.has(fnName)) {
          // With no argument to read, `exec(...parts)` may run anything.
          if (args[0] === undefined || args[0].type === "SpreadElement" || isOpenScript(args[0], context)) {
            context.report({ node, messageId: "noExec", data: { method: fnName } });
          }
          return;
        }

        const optIndex = SHELL_OPTION_METHODS[fnName];
        if (optIndex === undefined) return;

        if (isDynamicShellInvocation(args, context)) {
          context.report({ node, messageId: "noDynamicShell", data: { method: fnName } });
          return;
        }

        const argv = resolveConstExpr(args[1], context);
        const elements = argv?.type === "ArrayExpression" ? (argv.elements ?? []) : [];
        const option = inputAsOption(args[0], elements, context);
        if (option !== undefined) context.report({ node: option, messageId: "inputAsOption" });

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
