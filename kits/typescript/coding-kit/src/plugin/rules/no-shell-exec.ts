import {
  type AstNode,
  createBunTracker,
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  importedName,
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
import { isGuarded, letsAnyTextIn, matchedBy, originOf, refusesDash, textOf } from "../origin.ts";

const CHILD_PROCESS_SPECIFIERS = new Set(["node:child_process", "child_process"]);
const BUN_SPAWN_METHODS = new Set(["spawn", "spawnSync"]);

const ALWAYS_SHELL_METHODS = new Set(["exec", "execSync"]);

const SHELL_OPTION_METHODS: Readonly<Record<string, number>> = {
  spawn: 2,
  spawnSync: 2,
  execFile: 2,
  execFileSync: 2,
};

/** They join everything after `/c` or `-Command` into the script. For the others, it is `$0`, `$1` and so on. */
const JOINING_SHELLS = new Set(["cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe"]);
const SHELL_BASENAMES = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "csh", "tcsh", "fish", ...JOINING_SHELLS]);

function executableBasename(program: string): string {
  const normalized = program.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  return (idx === -1 ? normalized : normalized.slice(idx + 1)).toLowerCase();
}

const POWERSHELLS = new Set(["powershell", "powershell.exe", "pwsh", "pwsh.exe"]);
/** PowerShell takes the start of an option for the whole: `-e`, `-enc` and `-encodedcommand`. */
const POWERSHELL_COMMANDS = ["command", "commandwithargs", "cwa", "ec", "encodedcommand"];

/** Whether the shell called `base` takes a script after this flag. */
function isShellCommandFlag(flag: string, base: string): boolean {
  const name = /^[-/](\w+)$/.exec(flag.toLowerCase())?.[1];
  if (name === undefined) return false;
  if (POWERSHELLS.has(base)) return POWERSHELL_COMMANDS.some((command) => command.startsWith(name));
  // `/k` runs the command too, and leaves the shell open.
  if (flag.startsWith("/")) return name === "c" || name === "k";
  // POSIX short flags can stand together: `-lc`, `-ce`.
  return /^-[a-z]{0,4}c[a-z]{0,4}$/i.test(flag);
}

/** The options of `sh` that take the next argument as their value: `-o pipefail`. */
const SHELL_VALUE_OPTION = /^[-+][a-z]*[oO]$/;

/** Where the script is after a `-c` at `index`: the first argument that is no other option, in `sh -c -e -- "ls"`. */
function scriptIndex(elements: readonly (AstNode | null)[], index: number, context: RuleContext): number {
  let at = index + 1;
  for (; at < elements.length; at += 1) {
    const text = resolveStaticString(elements[at], context);
    if (text === "--") return at + 1;
    if (text === undefined || !/^[-+]./.test(text)) return at;
    if (SHELL_VALUE_OPTION.test(text)) at += 1;
  }
  return at;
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
    let base = executableBasename(program);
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
        base = executableBasename(tok);
        isShell = SHELL_BASENAMES.has(base);
        startIdx += 1;
        break;
      }
    }
    if (!isShell) continue;

    for (let i = startIdx; i < elements.length; i += 1) {
      const strs = resolveStaticStringValues(elements[i], context);
      if (strs.some((s) => isShellCommandFlag(s, base))) {
        const at = JOINING_SHELLS.has(base) ? i + 1 : scriptIndex(elements, i, context);
        const scriptArg = elements[at];
        if (scriptArg === null || scriptArg === undefined) continue;
        if (isOpenScript(scriptArg, context)) {
          return true;
        }
        const rest = JOINING_SHELLS.has(base) ? elements.slice(i + 2) : [];
        if (rest.some((part) => originOf(part, context, "written") === "request")) return true;
      }
    }
  }
  return false;
}

/** Options that are whole by themselves. After any other, such as `-m`, the next argument is its value. */
const WHOLE_OPTION =
  /=|^--(?:all|bare|force|json|mirror|no-[\w-]+|prune|quiet|recursive|silent|tags|verbose|yes)$|^--?$/;

/** `path.join` of `node:path` or `pathe`, and not of a variable that is called `path`. */
function pathMethod(callee: AstNode | null | undefined, context: RuleContext): string | undefined {
  const { from = "", name = "" } = importedName(callee, context) ?? {};
  return /^(?:(?:node:)?path(?:\/posix)?|pathe)$/.test(from) ? name.split(".").at(-1) : undefined;
}

/** The part of an argument that decides its first character, or undefined when the code or a whole path does. */
function firstPart(
  item: AstNode | null | undefined,
  context: RuleContext,
  seen = new Set<AstNode>(),
): AstNode | undefined {
  const target = resolveConstExpr(item, context);
  // `const name = name + "x"` leads back to itself.
  if (target === undefined || seen.has(target) || getStringValue(target) !== undefined) return undefined;
  seen.add(target);
  if (target.type === "TemplateLiteral") {
    return target.quasis?.[0]?.value.raw === "" ? firstPart(target.expressions?.[0], context, seen) : undefined;
  }
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return firstPart(resolveStaticString(target.left, context) === "" ? target.right : target.left, context, seen);
  }
  if (target.type === "CallExpression") {
    if (getIdentifierName(target.callee) === "String") return firstPart(target.arguments?.[0], context, seen);
    const method = pathMethod(target.callee, context);
    if (method === "resolve") return undefined;
    const [folder] = target.arguments ?? [];
    // `path.join(ROOT, name)`. In `path.join("files", name)`, `../--force` leaves only the `--force`.
    if (method === "join" && resolveStaticString(folder, context)?.startsWith("/") !== false) {
      return firstPart(folder, context, seen);
    }
  }
  // `new URL(address).href` begins with `https:`, and its `hostname` with what someone sent.
  const member = target.type === "CallExpression" ? unwrapExpression(target.callee) : target;
  const isWhole = /^(?:href|origin|toString)$/.test(getMemberPropertyName(member) ?? "");
  const url = isWhole ? resolveConstExpr(member?.object, context) : target;
  const isUrl = url?.type === "NewExpression" && getIdentifierName(url.callee) === "URL";
  return isUrl ? undefined : unwrapExpression(item);
}

/** Past `if (!/^[a-z0-9]+$/.test(ref)) return`, `if (/^-/.test(ref)) throw …` and `if (!url.startsWith("https://")) …`. */
function beginsWithWord(use: AstNode, context: RuleContext): boolean {
  const text = textOf(use, context);
  return isGuarded(use, context, (part, negated) => {
    // `if (ref && ref.startsWith("-")) return`: an empty one is no option either.
    if (negated && textOf(part, context) === text) return true;
    const matched = matchedBy(part, context);
    if (matched.pattern !== undefined) {
      const isRight = negated ? /^\^-\+?$/.test(matched.pattern.source) : refusesDash(matched.pattern);
      return isRight && textOf(matched.text, context) === text;
    }
    const callee = part.type === "CallExpression" ? unwrapExpression(part.callee) : undefined;
    if (getMemberPropertyName(callee) !== "startsWith" || textOf(callee?.object, context) !== text) return false;
    const start = resolveStaticString(part.arguments?.[0], context) ?? "";
    return negated ? start === "-" : /^[^-]/.test(start);
  });
}

/** The argument that a request fills whole, where a program looks for its options: `["fetch", "origin", branch]`. */
function inputAsOption(
  program: AstNode | null | undefined,
  argv: readonly (AstNode | null)[],
  context: RuleContext,
): AstNode | undefined {
  const names = resolveStaticStringValues(program, context).map(executableBasename);
  const isShell = names.some((name) => name === "env" || (SHELL_BASENAMES.has(name) && !JOINING_SHELLS.has(name)));
  for (const [index, item] of argv.entries()) {
    const before = resolveStaticString(argv[index - 1], context) ?? "";
    const text = resolveStaticString(item, context) ?? "";
    // What follows the script in `sh -c 'echo "$1"' _ <text>` are arguments of the script.
    if (text === "--" || (isShell && isShellCommandFlag(text, "sh"))) return undefined;
    // `gh pr list --json title` names the fields. Other programs have a `--json` without a value.
    const takesValue = !WHOLE_OPTION.test(before) || (before === "--json" && names.includes("gh"));
    const isValue = before.startsWith("-") && takesValue;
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
  let at = tokens.length - 1;
  while (at >= 0 && /^(?:-|\/[a-z]$)/i.test(tokens[at] ?? "")) at -= 1;
  const base = executableBasename(tokens[at] ?? "");
  return SHELL_BASENAMES.has(base) && tokens.slice(at + 1).some((flag) => isShellCommandFlag(flag, base));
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
