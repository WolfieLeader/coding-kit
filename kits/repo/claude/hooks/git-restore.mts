/**
 * Stops a `git restore` or `git checkout` that throws away changes to files, and lets a `git restore` pass that only
 * takes a file out of the next commit. A permission rule can't tell the two apart: `*` is its one wildcard, so what
 * matches `git restore a.ts` also matches `git restore a.ts --staged`, and an allow rule can't make an exception to a
 * deny rule (https://code.claude.com/docs/en/permissions).
 *
 * `git checkout a.ts` and `git checkout HEAD a.ts` throw away the same changes. Only the disk and the branches tell
 * them from `git checkout main`, so it looks there, in each folder that a `cd` or `-C` may lead to. With `--force`
 * any `git checkout` throws them away.
 *
 * `git checkout --ours a.ts` and `git restore --theirs a.ts` pass for a file in conflict that still is as git wrote it:
 * they pick a side of a merge, rebase or cherry-pick, and both sides are in a commit. Each file must be named. Once it is
 * edited, or when `git checkout -m` or `git stash pop` made the conflict, the file holds work that no commit has.
 *
 * It also stops what the deny rules can only match as text, however it is spelled (`git -c a.b=c push -uf`): a forced
 * `git push`, `git switch` or `git clean`, `git reset --hard`, `git stash drop` and `clear`, `--no-verify` (and `-n` on
 * `git commit` or `git am`), `git -c` / `--config-env` / `git config` overrides of `core.hooksPath`, `include.path` or
 * `includeIf.*.path` (reading those keys passes), mutating `gh api` requests to `git/refs` (read-only GETs pass), and
 * broad process kills (`pkill`, `killall`, `kill -1`, `kill 0`; single-PID `kill "$pid"` and `kill -0 "$pid"` pass).
 *
 * It reads the command as typed. It can't see a command that only the shell puts together: one inside a string
 * (`sh -c "…"`, `eval "…"`, `env -S "…"`), a heredoc that a shell runs (`bash <<'EOF'`), a variable (`$g restore a.ts`), an alias of
 * the shell or of git, or a script that runs it. What `git checkout "$name"` or `xargs git checkout` gets could
 * be a branch as well, so those pass, and `xargs git checkout --` doesn't.
 *
 * The name ends in `.mts` because Node reads `.ts` as CommonJS in a package that is CommonJS, and then `import` fails.
 */

import { spawnSync } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import process from "node:process";
import { text } from "node:stream/consumers";

/** A heredoc whose text starts on the next line. When its name has quotes, `$(…)` in it is text too. */
type Heredoc = { readonly name: string; readonly quoted: boolean };

const HEREDOC_RE = /<-?[ \t]*(["'\\]?)([\w.-]+)["']?/y;

/** Far deeper than a real command, and far less than what Node can call. */
const MAX_DEPTH = 200;

/** The commands in a piece of shell, each as the words that it gets: without quotes, comments and redirects. */
function commandsOf(shell: string): readonly (readonly string[])[] {
  const commands: string[][] = [];
  let heredocs: Heredoc[] = [];
  let at = 0;
  let depth = 0;

  const lineEnd = (from: number): number => {
    const end = shell.indexOf("\n", from);
    return end === -1 ? shell.length : end;
  };
  const lineAt = (from: number): string => shell.slice(from, lineEnd(from)).replace(/^\t+/, "");

  // Where each line stands for the last time, so a heredoc with no end costs no search.
  const lastLine = new Map<string, number>();
  for (let line = 0; line < shell.length; line = lineEnd(line) + 1) lastLine.set(lineAt(line), line);

  function readHeredoc({ name, quoted }: Heredoc): void {
    // It has no end, so it is something else: `$((1<<n))`.
    if ((lastLine.get(name) ?? -1) < at) return;
    let end = at;
    while (lineAt(end) !== name) end = lineEnd(end) + 1;
    if (!quoted) readText("", end);
    at = Math.max(at, lineEnd(end) + 1);
  }

  /** Text in which only `$(…)` and backticks are code: up to a closing quote, or the end of a heredoc. */
  function readText(close: string, end = shell.length): string {
    let text = "";
    while (at < end) {
      const char = shell.charAt(at);
      at += 1;
      if (char === close) break;
      if (char === "`" || (char === "$" && shell[at] === "(")) {
        readNested(char);
        // What it gives is for the shell to know, as with a variable: `"$(pwd)/a.ts"` is not `/a.ts`.
        text += "$";
      } else if (char === "\\") {
        at += 1;
      } else {
        text += char;
      }
    }
    return text;
  }

  /** The text in `'…'`, or in `$'…'`, the one kind in which a backslash counts. */
  function readQuote(opened: string): string {
    if (opened === "$") at += 1;
    const start = at;
    while (at < shell.length && shell[at] !== "'") at += opened === "$" && shell[at] === "\\" ? 2 : 1;
    at += 1;
    return shell.slice(start, at - 1);
  }

  function readNested(opened: string): void {
    if (opened !== "`") at += 1;
    readCode(opened === "`" ? opened : ")");
  }

  function readCode(close = ""): void {
    depth += 1;
    if (depth > MAX_DEPTH) throw new RangeError("its commands are nested too deep");
    let words: string[] = [];
    let word: string | undefined;
    let isRedirect = false;

    const add = (text: string): void => {
      word = (word ?? "") + text;
    };
    const endWord = (): void => {
      if (word === undefined) return;
      if (!isRedirect) words.push(word);
      isRedirect = false;
      word = undefined;
    };
    const endCommand = (): void => {
      endWord();
      commands.push(words);
      words = [];
      isRedirect = false;
    };
    const readRedirect = (char: string): void => {
      // The `2` of `2>` is no word of the command.
      if (/^\d+$/.test(word ?? "")) word = undefined;
      endWord();
      HEREDOC_RE.lastIndex = at;
      const [, quote, name] = (char === "<" && HEREDOC_RE.exec(shell)) || [];
      if (name !== undefined) {
        heredocs.push({ name, quoted: quote !== "" });
        at = HEREDOC_RE.lastIndex;
        return;
      }
      while (at < shell.length && "<>&|".includes(shell.charAt(at))) at += 1;
      isRedirect = true;
    };

    while (at < shell.length) {
      const char = shell.charAt(at);
      at += 1;
      if (char === close) break;
      if (char === "`" || (char === "$" && shell[at] === "(")) {
        readNested(char);
        add("$");
      } else if (char === '"') {
        add(readText(char));
      } else if (char === "'" || (char === "$" && shell[at] === "'")) {
        add(readQuote(char));
      } else if (char === "\\") {
        if (close === "`" && shell[at] === "`") {
          at += 1;
          endCommand();
        } else {
          if (shell[at] !== "\n") add(shell.charAt(at));
          at += 1;
        }
      } else if (char === "#" && word === undefined) {
        const ends = close === "`" ? "\n`" : "\n";
        while (at < shell.length && !ends.includes(shell.charAt(at))) at += 1;
      } else if (char === "<" || char === ">") {
        readRedirect(char);
      } else if (char === " " || char === "\t") {
        endWord();
      } else if ("\n;&|()".includes(char)) {
        endCommand();
        if (char === "(") readCode(")");
        if (char === "\n") {
          const due = heredocs;
          heredocs = [];
          for (const heredoc of due) readHeredoc(heredoc);
        }
      } else {
        add(char);
      }
    }
    endCommand();
    depth -= 1;
  }

  readCode();
  return commands;
}

/** Git's own options that take the next word as their value (`handle_options` in git.c). */
const TAKES_VALUE = new Set([
  "-C",
  "-c",
  "--attr-source",
  "--config-env",
  "--git-dir",
  "--namespace",
  "--shallow-file",
  "--super-prefix",
  "--work-tree",
]);

type VerifyOptionSpec = {
  readonly shortNoVerify: boolean;
  readonly shortValue: string;
  readonly shortOptional: string;
  readonly longValue: readonly string[];
};

/** Git subcommands that accept `--no-verify` (and `-n` on `commit` and `am`) to bypass hooks. */
const VERIFY_COMMANDS: ReadonlyMap<string, VerifyOptionSpec> = new Map([
  [
    "commit",
    {
      shortNoVerify: true,
      shortValue: "FmcCtU",
      shortOptional: "uS",
      longValue: [
        "file",
        "author",
        "date",
        "message",
        "reedit-message",
        "reuse-message",
        "fixup",
        "squash",
        "trailer",
        "template",
        "cleanup",
        "unified",
        "inter-hunk-context",
        "pathspec-from-file",
      ],
    },
  ],
  [
    "am",
    {
      shortNoVerify: true,
      shortValue: "Cp",
      shortOptional: "S",
      longValue: ["quoted-cr", "whitespace", "directory", "exclude", "include", "patch-format", "resolvemsg", "empty"],
    },
  ],
  [
    "push",
    {
      shortNoVerify: false,
      shortValue: "o",
      shortOptional: "",
      longValue: ["repo", "recurse-submodules", "receive-pack", "exec", "push-option"],
    },
  ],
  [
    "merge",
    {
      shortNoVerify: false,
      shortValue: "sXmF",
      shortOptional: "S",
      longValue: ["cleanup", "strategy", "strategy-option", "message", "file", "into-name"],
    },
  ],
  [
    "pull",
    {
      shortNoVerify: false,
      shortValue: "sXo",
      shortOptional: "Sjr",
      longValue: [
        "cleanup",
        "strategy",
        "strategy-option",
        "upload-pack",
        "depth",
        "shallow-since",
        "shallow-exclude",
        "negotiation-tip",
        "server-option",
        "refmap",
      ],
    },
  ],
  [
    "rebase",
    {
      shortNoVerify: false,
      shortValue: "CxsX",
      shortOptional: "Sr",
      longValue: ["onto", "trailer", "whitespace", "empty", "exec", "strategy", "strategy-option"],
    },
  ],
]);

/** Built-in git subcommands that never run commit/push/merge/rebase/am hooks, so `--no-verify` isn't a hook bypass. */
const SAFE_NO_HOOK_SUBCOMMANDS = new Set([
  "add",
  "blame",
  "branch",
  "cat-file",
  "check-ignore",
  "check-ref-format",
  "cherry",
  "describe",
  "diff",
  "fetch",
  "for-each-ref",
  "format-patch",
  "grep",
  "hash-object",
  "help",
  "log",
  "ls-files",
  "ls-tree",
  "merge-base",
  "merge-tree",
  "mv",
  "notes",
  "reflog",
  "remote",
  "rev-list",
  "rev-parse",
  "rm",
  "shortlog",
  "show",
  "show-ref",
  "status",
  "symbolic-ref",
  "tag",
  "update-index",
  "version",
  "worktree",
]);

/** Conservative option spec for unknown git subcommands / user aliases (`git ci --no-verify -m x`). */
const ALIAS_VERIFY_SPEC: VerifyOptionSpec = {
  shortNoVerify: false,
  shortValue: "FmcCo",
  shortOptional: "uS",
  longValue: ["file", "message", "author", "date", "trailer", "push-option"],
};

const HOOK_SECTION_RE = /^(?:core|include(?:if\..*)?)$/i;
const HOOK_CONFIG_KEY_RE = /^(?:core\.hookspath|include(?:if\..*)?\.path)$/i;
const ALIAS_KEY_RE = /^alias\.(.+)$/i;

const HOOK_CONFIG_OVERRIDE =
  "git -c or --config-env with core.hooksPath, include.path or includeIf can turn off the repository's hooks: run git without it.";
const NO_VERIFY_BYPASS =
  "git --no-verify (or -n on commit/am) bypasses the repository's hooks: fix what the hook reports instead of skipping it.";

type InlineAlias = { readonly name: string; readonly value: string };

/** One of them: what follows it, the folders of git's own `-C`, and whether `xargs` adds more. */
type GitCall = {
  readonly name: string | undefined;
  readonly args: readonly string[];
  readonly folders: readonly string[];
  readonly getsMore: boolean;
  /** Whether only `-C` stands between it and a `git` that starts the command, so nothing in front changes what it does. */
  readonly isPlain: boolean;
  /** Whether `-c` or `--config-env` sets `core.hooksPath`, `include.path`, or `includeIf.*.path`. */
  readonly overridesHooks: boolean;
  /** Any `-c alias.<name>=<value>` defined inline on this `git` invocation. */
  readonly aliases: readonly InlineAlias[];
};

const GIT_BIN_RE = /(?:^|[\\/`])git(?:\.exe)?$/;
const MAX_NESTED_DEPTH = 10;
const MAX_ALIAS_EXPANSIONS = 4;

/** Pure text, search, or lookup commands whose arguments are data rather than wrapped programs. */
const TEXT_COMMANDS = new Set([
  "[",
  "ack",
  "ag",
  "awk",
  "cat",
  "cut",
  "echo",
  "egrep",
  "false",
  "fgrep",
  "grep",
  "head",
  "help",
  "info",
  "less",
  "man",
  "more",
  "printf",
  "rg",
  "sed",
  "sort",
  "tail",
  "tee",
  "test",
  "tr",
  "true",
  "type",
  "uniq",
  "wc",
  "whereis",
  "which",
]);

function configKeyOf(spec: string, splitLast = false): string {
  const eq = splitLast ? spec.lastIndexOf("=") : spec.indexOf("=");
  return eq === -1 ? spec : spec.slice(0, eq);
}

function inlineAliasOf(spec: string): InlineAlias | undefined {
  const eq = spec.indexOf("=");
  if (eq === -1) return undefined;
  const match = ALIAS_KEY_RE.exec(spec.slice(0, eq));
  return match?.[1] === undefined ? undefined : { name: match[1].toLowerCase(), value: spec.slice(eq + 1) };
}

type HookConfigResult = {
  readonly overrides: boolean;
  readonly alias?: InlineAlias | undefined;
  readonly step: number;
};

function hookConfigOption(opt: string, next: string | undefined): HookConfigResult {
  if (opt === "-c") {
    const spec = next ?? "";
    return { overrides: HOOK_CONFIG_KEY_RE.test(configKeyOf(spec)), alias: inlineAliasOf(spec), step: 2 };
  }
  if (opt.startsWith("-c")) {
    const spec = opt.slice(2);
    return { overrides: HOOK_CONFIG_KEY_RE.test(configKeyOf(spec)), alias: inlineAliasOf(spec), step: 1 };
  }
  if (opt === "--config-env") {
    const key = configKeyOf(next ?? "", true);
    return { overrides: HOOK_CONFIG_KEY_RE.test(key) || ALIAS_KEY_RE.test(key), step: 2 };
  }
  if (opt.startsWith("--config-env=")) {
    const key = configKeyOf(opt.slice("--config-env=".length), true);
    return { overrides: HOOK_CONFIG_KEY_RE.test(key) || ALIAS_KEY_RE.test(key), step: 1 };
  }
  return { overrides: false, step: TAKES_VALUE.has(opt) ? 2 : 1 };
}

function gitCallIndices(words: readonly string[]): readonly number[] {
  const first = words[0];
  if (first === undefined || GH_BIN_RE.test(first)) return [];
  if (GIT_BIN_RE.test(first)) return [0];
  const indices: number[] = [];
  for (let i = 1; i < words.length; i += 1) {
    if (GIT_BIN_RE.test(words[i] ?? "")) indices.push(i);
  }
  return indices;
}

/** Parses one `git` invocation starting at `start` in normalized `words`. */
function gitCallAt(words: readonly string[], start: number, hadPrefix: boolean): GitCall {
  let at = start + 1;
  const folders: string[] = [];
  const aliases: InlineAlias[] = [];
  let overridesHooks = false;
  while (words[at]?.startsWith("-") === true) {
    const opt = words[at] ?? "";
    if (opt === "--") {
      at += 1;
      break;
    }
    if (opt === "-C") {
      folders.push(words[at + 1] ?? "");
      at += 2;
      continue;
    }
    const configOpt = hookConfigOption(opt, words[at + 1]);
    overridesHooks ||= configOpt.overrides;
    if (configOpt.alias !== undefined) aliases.push(configOpt.alias);
    at += configOpt.step;
  }
  const name = words[at];
  const isPlain = !hadPrefix && start === 0 && words[0] === "git" && at === 1 + folders.length * 2;
  const getsMore = words.slice(0, start).some((word) => basenameOf(word) === "xargs");
  return {
    name,
    args: name === undefined ? [] : words.slice(at + 1),
    folders,
    getsMore,
    isPlain,
    overridesHooks,
    aliases,
  };
}

/** All candidate `git` invocations in a normalized command, so wrapper arguments named `git` or `/srv/git` don't hide the real command. */
function gitCalls(words: readonly string[], hadPrefix: boolean): readonly GitCall[] {
  return gitCallIndices(words).map((start) => gitCallAt(words, start, hadPrefix));
}

function shortSkipsHooks(
  word: string,
  spec: VerifyOptionSpec,
): { readonly skips: boolean; readonly consumesNext: boolean } {
  for (let i = 1; i < word.length; i += 1) {
    const ch = word.charAt(i);
    if (spec.shortNoVerify && ch === "n") return { skips: true, consumesNext: false };
    if (spec.shortValue.includes(ch)) return { skips: false, consumesNext: i === word.length - 1 };
    if (spec.shortOptional.includes(ch)) return { skips: false, consumesNext: false };
  }
  return { skips: false, consumesNext: false };
}

/** Whether a git command (or unknown alias) passes `--no-verify` (or `-n` for `commit`/`am`) as an option. */
function skipsHooks(name: string, args: readonly string[]): boolean {
  if (SAFE_NO_HOOK_SUBCOMMANDS.has(name)) return false;
  const spec = VERIFY_COMMANDS.get(name) ?? ALIAS_VERIFY_SPEC;
  const words = args.values();
  for (const word of words) {
    if (word === "--") break;
    if (!word.startsWith("-") || word === "-") continue;
    if (word.startsWith("--")) {
      if (isLong(word, "--no-verify", "--no-v")) return true;
      if (!word.includes("=")) {
        const flag = word.slice(2);
        if (flag.length > 0 && spec.longValue.some((opt) => opt.startsWith(flag))) words.next();
      }
      continue;
    }
    const short = shortSkipsHooks(word, spec);
    if (short.skips) return true;
    if (short.consumesNext) words.next();
  }
  return false;
}

const CLONE_TAKES_VALUE = new Set([
  "-b",
  "-j",
  "-o",
  "-u",
  "--branch",
  "--bundle-uri",
  "--depth",
  "--filter",
  "--jobs",
  "--origin",
  "--ref-format",
  "--reference",
  "--reference-if-able",
  "--revision",
  "--separate-git-dir",
  "--server-option",
  "--shallow-exclude",
  "--shallow-since",
  "--template",
  "--upload-pack",
]);

function cloneConfigSpecs(args: readonly string[]): readonly string[] {
  const specs: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--") break;
    if (arg === "-c" || (arg.startsWith("--") && !arg.includes("=") && isLong(arg, "--config", "--con"))) {
      specs.push(args[(i += 1)] ?? "");
    } else if (arg.startsWith("-c") && arg.length > 2) {
      specs.push(arg.slice(2));
    } else if (arg.startsWith("--") && arg.includes("=")) {
      const eq = arg.indexOf("=");
      if (isLong(arg.slice(0, eq), "--config", "--con")) specs.push(arg.slice(eq + 1));
    } else if (CLONE_TAKES_VALUE.has(arg)) {
      i += 1;
    }
  }
  return specs;
}

const REBASE_SHORT_VALUE = "CsX";
const REBASE_LONG_VALUE = ["onto", "trailer", "whitespace", "empty", "strategy", "strategy-option"];

function rebaseShortExec(arg: string, next: string | undefined): { readonly cmd?: string; readonly step: number } {
  for (let j = 1; j < arg.length; j += 1) {
    const ch = arg.charAt(j);
    if (ch === "x") {
      const rest = arg.slice(j + 1);
      return rest.length > 0 ? { cmd: rest, step: 0 } : { cmd: next ?? "", step: 1 };
    }
    if (REBASE_SHORT_VALUE.includes(ch)) return { step: j === arg.length - 1 ? 1 : 0 };
    if (ch === "S" || ch === "r") return { step: 0 };
  }
  return { step: 0 };
}

function rebaseExecCommands(args: readonly string[]): readonly string[] {
  const cmds: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--") break;
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const flag = eq === -1 ? arg : arg.slice(0, eq);
      if (isLong(flag, "--exec", "--ex")) {
        cmds.push(eq === -1 ? (args[(i += 1)] ?? "") : arg.slice(eq + 1));
      } else if (eq === -1 && REBASE_LONG_VALUE.some((opt) => opt.startsWith(flag.slice(2)) && flag.length > 3)) {
        i += 1;
      }
      continue;
    }
    if (arg.startsWith("-") && arg.length > 1) {
      const res = rebaseShortExec(arg, args[i + 1]);
      if (res.cmd !== undefined) cmds.push(res.cmd);
      i += res.step;
    }
  }
  return cmds;
}

function submoduleForeachArgs(args: readonly string[]): readonly string[] | undefined {
  let i = 0;
  while (args[i] === "-q" || args[i] === "--quiet") i += 1;
  if (args[i] !== "foreach") return undefined;
  i += 1;
  while (args[i] === "-q" || args[i] === "--quiet" || args[i] === "--recursive") i += 1;
  if (args[i] === "--") i += 1;
  return args.slice(i);
}

function bisectRunArgs(args: readonly string[]): readonly string[] | undefined {
  if (args[0] !== "run") return undefined;
  const start = args[1] === "--" ? 2 : 1;
  return args.slice(start);
}

function forEachRepoArgs(args: readonly string[]): readonly string[] {
  let i = 0;
  while (i < args.length) {
    const arg = args[i] ?? "";
    if (arg === "--") return args.slice(i + 1);
    if (arg === "--config" || (arg.startsWith("--") && !arg.includes("=") && isLong(arg, "--config", "--con"))) {
      i += 2;
    } else if (arg.startsWith("-")) {
      i += 1;
    } else {
      break;
    }
  }
  return args.slice(i);
}

const RESTORE_TAKES_VALUE = ["source", "conflict", "unified", "inter-hunk-context", "pathspec-from-file"];

type RestoreFlags = {
  staged: boolean | undefined;
  worktree: boolean | undefined;
};

function applyRestoreShort(arg: string, flags: RestoreFlags): "help" | "consume" | "none" {
  for (let i = 1; i < arg.length; i += 1) {
    const ch = arg.charAt(i);
    if (ch === "h") return "help";
    if (ch === "W") flags.worktree = true;
    else if (ch === "S") flags.staged = true;
    else if (ch === "s" || ch === "U") return i === arg.length - 1 ? "consume" : "none";
  }
  return "none";
}

function applyRestoreLong(arg: string, flags: RestoreFlags): "help" | "consume" | "none" {
  const long = /^--([^=]+)/.exec(arg)?.[1] ?? "";
  if (long === "help") return "help";
  if (long.length > 0 && "worktree".startsWith(long)) {
    flags.worktree = true;
    return "none";
  }
  if (long.length >= 4 && "no-worktree".startsWith(long)) {
    flags.worktree = false;
    return "none";
  }
  if (long.length >= 2 && "staged".startsWith(long)) {
    flags.staged = true;
    return "none";
  }
  if (long.length >= 5 && "no-staged".startsWith(long)) {
    flags.staged = false;
    return "none";
  }
  if (!arg.includes("=") && long.length >= 2 && RESTORE_TAKES_VALUE.some((opt) => opt.startsWith(long))) {
    return "consume";
  }
  return "none";
}

/** Whether `git restore` changes files with these arguments, tracking `--staged`/`--no-staged` and `--worktree`/`--no-worktree` in order. */
function changesFiles(args: readonly string[]): boolean {
  const flags: RestoreFlags = { staged: undefined, worktree: undefined };
  const words = args.values();
  for (const arg of words) {
    if (arg === "--") break;
    if (!arg.startsWith("-") || arg === "-") continue;
    const action = arg.startsWith("--") ? applyRestoreLong(arg, flags) : applyRestoreShort(arg, flags);
    if (action === "help") return false;
    if (action === "consume") words.next();
  }
  return flags.worktree === true || (flags.worktree === undefined && flags.staged !== true);
}

/** Names of files that the shell or git looks up. No branch can have one: https://git-scm.com/docs/git-check-ref-format */
const PATTERN_RE = /^:|[*?[]|\{[^{,]*,/;

/** A name as the shell gives it to git. */
function expandHome(name: string): string {
  return name.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, () => homedir());
}

/** A path as git, and `cd`, read it: `..` takes the name before it away, also when that is a link to somewhere else. */
function pathOf(folder: string, name: string): string {
  return resolve(folder, expandHome(name));
}

/**
 * The folder where a program is after each of these steps, or nothing when one isn't there. Here `..` goes up from where
 * a link leads to. Only the native `realpath` reads it so: the other one takes the names away first.
 */
function realFolder(from: string, steps: readonly string[]): string | undefined {
  try {
    let folder = realpathSync.native(from);
    for (const step of steps) {
      const to = expandHome(step);
      folder = realpathSync.native(isAbsolute(to) ? to : `${folder}/${to}`);
    }
    return folder;
  } catch {
    return undefined;
  }
}

/** Where a `cd` in a command goes, also in `{ cd web`, `if cd web` and `cd -P web`. */
function cdTarget(words: readonly string[]): string | undefined {
  const at = words.indexOf("cd");
  if (at === -1) return undefined;
  const args = words.slice(at + 1);
  const end = args.indexOf("--");
  return (end === -1 ? args.find((arg) => !/^-./.test(arg)) : args[end + 1]) ?? "~";
}

/** The commit that a name stands for, or nothing. */
function commitOf(folder: string, name: string): string | undefined {
  const parse = ["rev-parse", "--verify", "--quiet", `${name}^{commit}`];
  const { status, stdout } = spawnSync("git", parse, { cwd: folder, encoding: "utf8" });
  return status === 0 ? stdout.trim() : undefined;
}

/** Whether an argument of `git checkout` is `--force`, or has `-f` in it. `-b` and `-B` take the rest as their value. */
function isForce(arg: string): boolean {
  return /^-[^-bB]*f/.test(arg) || (/^--f/.test(arg) && "--force".startsWith(arg));
}

/**
 * Whether `git checkout` writes over files with these arguments, in one of these folders. A lone name of a commit is
 * never a file to git, also when a file has that name (`parse_branchname_arg` in builtin/checkout.c).
 */
function overwritesFiles({ args, getsMore }: GitCall, folders: readonly string[]): boolean {
  const end = args.indexOf("--");
  if (args.slice(0, end === -1 ? args.length : end).some(isForce)) return true;
  const names: string[] = [];
  for (const [index, arg] of args.entries()) {
    // Only files stand after it. `git checkout main --` has none, unless xargs adds them.
    if (arg === "--") return getsMore || names.length === 0 || index + 1 < args.length;
    const long = /^--([^=]+)/.exec(arg)?.[1];
    // Git takes only files with a side, which `-2` and `-3` pick too.
    const takesFiles = ["pathspec-from-file", "ours", "theirs"];
    if (long !== undefined && takesFiles.some((option) => option.startsWith(long))) return true;
    if (/^-q?[23]/.test(arg)) return true;
    // These change to a branch or a commit, and git takes no files with them.
    if (long !== undefined && ["orphan", "track", "detach"].some((option) => option.startsWith(long))) return false;
    if (/^-[a-zA-Z]*[bBdt]/.test(arg)) return false;
    if (!arg.startsWith("-")) names.push(arg);
  }
  return names.some(
    (name, index) =>
      PATTERN_RE.test(name) ||
      // Only the first name can be a branch, so what the shell puts after it is a file.
      (index > 0 && name.includes("$")) ||
      (folders.some((folder) => existsSync(pathOf(folder, name))) &&
        (names.length > 1 || !folders.some((folder) => commitOf(folder, name) !== undefined))),
  );
}

/** What stands for a name, or for more than one, to the shell or to git. */
const NOT_ONE_NAME_RE = /^:|[*?[{$]/;

/** The files that a call names, when all that it does is to pick a side for them: `--ours` or `--theirs`. */
function filesOfSide({ args, isPlain }: GitCall): readonly string[] {
  const end = args.indexOf("--");
  const [before, after] = end === -1 ? [args, []] : [args.slice(0, end), args.slice(end + 1)];
  const options = before.filter((arg) => arg.startsWith("-"));
  if (!isPlain || options.length === 0 || options.some((arg) => arg !== "--ours" && arg !== "--theirs")) return [];
  const names = [...before.filter((arg) => !arg.startsWith("-")), ...after];
  return names.some((name) => NOT_ONE_NAME_RE.test(name)) ? [] : names;
}

/** A side of a conflict: its name in the merge made again, which no other text has, and whether git may write another. */
type Side = { readonly name: string; readonly isCalled: (label: string) => boolean };

/**
 * The open merge, cherry-pick or rebase, made again from its commits: its files as the name of a git tree, and the sides
 * by the character that marks them. The base of a merge isn't there: git gives it the same name again.
 */
type Merge = { readonly tree: string; readonly sides: ReadonlyMap<string, Side> };

function mergeAgain(folder: string): Merge | undefined {
  const head = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REBASE_HEAD"].find((name) => commitOf(folder, name) !== undefined);
  if (head === undefined) return undefined;
  const ours: Side = { name: "HEAD^{commit}", isCalled: (label) => label === "HEAD" };
  const theirs = `${head}^{commit}`;
  const base = `${head}^1`;
  const sides = new Map([["<", ours]]);
  if (head === "MERGE_HEAD") {
    // `git merge` writes the name that it got: a branch, a tag or a commit.
    const commit = commitOf(folder, head);
    sides.set(">", { name: theirs, isCalled: (label) => commitOf(folder, label) === commit });
  } else {
    // The other two bring over what one commit changed. `git rebase --apply` writes the second name of each.
    const show = ["rev-list", "-1", "--no-commit-header", "--format=%h%n%B", head];
    const [id = "", subject = ""] = spawnSync("git", show, { cwd: folder, encoding: "utf8" }).stdout.split("\n");
    const names = [`${id} (${subject})`, subject];
    const baseNames = [`parent of ${id} (${subject})`, "constructed fake ancestor"];
    sides.set(">", { name: theirs, isCalled: (label) => names.includes(label) });
    sides.set("|", { name: base, isCalled: (label) => baseNames.includes(label) });
  }
  const from = head === "MERGE_HEAD" ? [] : [`--merge-base=${base}`];
  const merge = ["merge-tree", "--write-tree", "--no-messages", ...from, ours.name, theirs];
  const tree = /^\w+/.exec(spawnSync("git", merge, { cwd: folder, encoding: "utf8" }).stdout)?.[0];
  return tree === undefined ? undefined : { tree, sides };
}

/** Whether a line is the one that git wrote: the same, or the mark of a conflict with another name of the same side. */
function isSameLine(line: string, again: string, sides: Merge["sides"]): boolean {
  if (line === again) return true;
  const [, mark = "", char = ""] = /^(([<|>])\2{6,} )/.exec(again) ?? [];
  const side = sides.get(char);
  if (side === undefined || !again.startsWith(mark + side.name)) return false;
  // `:a.ts` when one side moved the file, and the `\r` of a CRLF.
  const end = again.slice(mark.length + side.name.length);
  if (!line.startsWith(mark) || !line.endsWith(end)) return false;
  const label = line.slice(mark.length, line.length - end.length);
  return side.isCalled(Buffer.from(label, "latin1").toString("utf8"));
}

/** Reads a regular file without following symlinks, returning undefined if absent, a symlink, or not a regular file. */
function readRegularFile(path: string): Buffer | undefined {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return undefined;
  }
  try {
    return fstatSync(fd).isFile() ? readFileSync(fd) : undefined;
  } finally {
    closeSync(fd);
  }
}

/** Whether a file still is what git wrote in this merge, with the line ends and filters that git gives it on disk. */
function isAsWritten(path: string, { tree, sides }: Merge, folder: string): boolean {
  const bytes = readRegularFile(path);
  if (bytes === undefined) return false;
  const show = ["cat-file", "--filters", `${tree}:./${relative(folder, path)}`];
  const { status, stdout } = spawnSync("git", show, { cwd: folder, maxBuffer: Number.POSITIVE_INFINITY });
  if (status !== 0) return false;
  // Any other encoding makes some different bytes the same.
  const lines = bytes.toString("latin1").split("\n");
  const again = stdout.toString("latin1").split("\n");
  return lines.length === again.length && lines.every((line, at) => isSameLine(line, again[at] ?? "", sides));
}

/**
 * Whether these files are in conflict and nobody worked on them since, in each folder that the call may run in. Where git
 * knows none of them, the call fails and changes nothing.
 */
function areUntouchedConflicts(names: readonly string[], folders: readonly string[]): boolean {
  let isFound = false;
  for (const folder of folders) {
    const wanted = new Set(names.map((name) => pathOf(folder, name)));
    // `-s` lists what `-u` does, and the clean files too: `<mode> <object> <stage>\t<path>`, with stage 0 for those.
    const list = ["--literal-pathspecs", "ls-files", "-s", "-z", "--", ...wanted];
    const { status, stdout } = spawnSync("git", list, { cwd: folder, encoding: "utf8" });
    if (status !== 0) return false;
    const found = new Set<string>();
    for (const entry of stdout.split("\0").filter(Boolean)) {
      const path = resolve(folder, entry.slice(entry.indexOf("\t") + 1));
      if (/^\d+ \w+ 0\t/.test(entry) || !wanted.has(path)) return false;
      found.add(path);
    }
    if (found.size === 0) continue;
    const merge = mergeAgain(folder);
    if (merge === undefined || ![...found].every((path) => isAsWritten(path, merge, folder))) return false;
    isFound ||= found.size === wanted.size;
  }
  return isFound;
}

const RESTORE_LOSES_WORK =
  "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.";
const CHECKOUT_LOSES_WORK =
  "git checkout with a file or --force throws away changes that no commit has: commit them first. To change to a branch, use git switch.";

/** The options of `git config` that take the next word as their value, and what it can do in place of `--get` and the like. */
const CONFIG_TAKES_VALUE = ["--blob", "--comment", "--default", "--file", "--type", "--url", "--value"];
const CONFIG_COMMANDS = new Set(["edit", "get", "list", "remove-section", "rename-section", "set", "unset"]);

/** Whether `git config` changes `core.hooksPath`, `include.path`, or `includeIf.*.path`. */
function changesHookConfig(args: readonly string[]): boolean {
  const options: string[] = [];
  const names: string[] = [];
  const words = args.values();
  for (const word of words) {
    if (word === "--") names.push(...words);
    else if (!word.startsWith("-")) names.push(word);
    else {
      options.push(word);
      if (
        /^-z?[ft]$/.test(word) ||
        (word.startsWith("--") && CONFIG_TAKES_VALUE.some((option) => option.startsWith(word)))
      ) {
        words.next();
      }
    }
  }
  const command = CONFIG_COMMANDS.has(names[0] ?? "") ? names.shift() : undefined;
  if (command === "get" || command === "list" || options.some((option) => /^(?:--get|--lis|-z?l)/.test(option))) {
    return false;
  }
  // `git config --rename-section a include` makes `a.path` an include, and removing `core` drops `core.hooksPath`.
  if (command?.endsWith("-section") === true || options.some((option) => /^--re[mn]/.test(option))) {
    return names.some((name) => HOOK_SECTION_RE.test(name));
  }
  // A key alone asks for its value.
  const changes = names.length > 1 || command === "unset" || options.some((option) => option.startsWith("--uns"));
  return changes && HOOK_CONFIG_KEY_RE.test(names[0] ?? "");
}

/** Whether `git push` forces updates, mirrors all refs, or pushes a `+` refspec. */
function forcePushes(args: readonly string[]): boolean {
  const words = args.values();
  for (const word of words) {
    if (word === "--") {
      for (const rest of words) if (rest.startsWith("+")) return true;
      return false;
    }
    if (!word.startsWith("-")) {
      if (word.startsWith("+")) return true;
      continue;
    }
    // `-o` takes the rest as its value. Git refuses a shorter `--force`, which could be `--force-with-lease`.
    if (/^-[^-o]*f/.test(word) || word === "--force" || isLong(word, "--mirror", "--m")) return true;
    if (/^-[^-o]*o$/.test(word) || isLong(word, "--push-option", "--pu")) words.next();
  }
  return false;
}

/** Whether an option is this one, such as `--hard`, or a start of it that git takes for the whole. */
function isLong(arg: string, option: string, shortest: string): boolean {
  return option.startsWith(arg) && arg.startsWith(shortest);
}

/** What else loses work or commits, for each command: whether it does with these options and arguments, and why it stops. */
const LOSSES: Readonly<
  Record<string, readonly [loses: (options: readonly string[], args: readonly string[]) => boolean, reason: string]>
> = {
  clean: [
    // `-e` takes the rest as its value.
    (options) => options.some((arg) => /^-[^-e]*f/.test(arg) || isLong(arg, "--force", "--f")),
    "git clean with --force deletes files that no commit has: list them with git clean -n, and leave the deletion to a person.",
  ],
  config: [
    (_, args) => changesHookConfig(args),
    "git config with core.hooksPath, include.path or includeIf can turn off the repository's hooks: ask a person to set it. To read it, use git config --get.",
  ],
  push: [
    (_, args) => forcePushes(args),
    "git push with --force, --mirror or a + throws away commits that someone else pushed: use git push --force-with-lease.",
  ],
  reset: [
    (options) => options.some((arg) => isLong(arg, "--hard", "--h")),
    "git reset --hard throws away changes that no commit has: commit them first. To keep them, use git reset --soft or git reset --keep.",
  ],
  stash: [
    (_, [command]) => command === "drop" || command === "clear",
    "git stash drop and git stash clear throw away changes that no commit has: leave the stash, or ask a person to delete it.",
  ],
  switch: [
    // `-c` and `-C` take the rest as their value.
    (options) =>
      options.some((arg) => /^-[^-cC]*f/.test(arg) || arg === "--force" || isLong(arg, "--discard-changes", "--di")),
    "git switch with --force or --discard-changes throws away changes that no commit has: commit them first, and switch without it.",
  ],
};

const PROCESS_KILL_BROAD =
  'pkill and killall can stop unrelated apps on this machine (editors, Docker, agents). Record the PID you started (pid=$!) and stop only that PID with kill "$pid".';

const KILL_ALL_PROCESSES =
  'kill with -1 or 0 signals every process in the session or user account. Stop only a single PID you started with kill "$pid".';

const SHELL_PREFIX_WORDS = new Set([
  "!",
  "{",
  "if",
  "then",
  "else",
  "elif",
  "while",
  "until",
  "do",
  "nohup",
  "noglob",
  "builtin",
]);

type WrapperSpec = {
  readonly takesValue: ReadonlySet<string>;
  readonly shortValue?: string;
  readonly operands?: number;
  readonly assigns?: boolean;
};

const WRAPPERS: ReadonlyMap<string, WrapperSpec> = new Map([
  ["time", { takesValue: new Set(["-f", "-o", "--format", "--output"]), shortValue: "fo" }],
  ["caffeinate", { takesValue: new Set(["-t", "-w"]), shortValue: "tw" }],
  ["stdbuf", { takesValue: new Set(["-i", "-o", "-e", "--input", "--output", "--error"]), shortValue: "ioe" }],
  ["exec", { takesValue: new Set(["-a"]), shortValue: "a" }],
  ["nice", { takesValue: new Set(["-n", "--adjustment"]), shortValue: "n" }],
  [
    "env",
    {
      takesValue: new Set(["-u", "-C", "-S", "--unset", "--chdir", "--split-string"]),
      shortValue: "uCS",
      assigns: true,
    },
  ],
  [
    "timeout",
    {
      takesValue: new Set(["-k", "-s", "--kill-after", "--signal"]),
      shortValue: "ks",
      operands: 1,
    },
  ],
  [
    "xargs",
    {
      takesValue: new Set([
        "-a",
        "-d",
        "-E",
        "-I",
        "-J",
        "-L",
        "-n",
        "-P",
        "-R",
        "-s",
        "--arg-file",
        "--delimiter",
        "--eof",
        "--max-args",
        "--max-chars",
        "--max-lines",
        "--max-procs",
        "--process-slot-var",
        "--replace",
      ]),
      shortValue: "adEIJLnPRs",
    },
  ],
  [
    "sudo",
    {
      takesValue: new Set([
        "-C",
        "-D",
        "-g",
        "-h",
        "-p",
        "-r",
        "-R",
        "-t",
        "-T",
        "-u",
        "-U",
        "--chdir",
        "--chroot",
        "--close-from",
        "--command-timeout",
        "--group",
        "--host",
        "--other-user",
        "--prompt",
        "--role",
        "--type",
        "--user",
      ]),
      shortValue: "CDghprRtTuU",
    },
  ],
]);

const FIND_EXEC_FLAGS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const ENV_ASSIGN_RE = /^[A-Za-z_]\w*=/;
const BROAD_KILL_BIN_RE = /(?:^|[\\/`])(?:pkill|killall)(?:\.exe)?$/;
const KILL_BIN_RE = /(?:^|[\\/`])kill(?:\.exe)?$/;
const KILL_SIGNAL_FLAG_RE = /^-(?:[A-Za-z][A-Za-z0-9_]*|\d+)$/;

function basenameOf(word: string): string {
  const slash = Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\"));
  return (slash === -1 ? word : word.slice(slash + 1)).replace(/\.exe$/i, "");
}

function shortClusterConsumesNext(arg: string, shortValue: string | undefined): boolean {
  if (shortValue === undefined || !arg.startsWith("-") || arg.startsWith("--") || arg.length < 2) return false;
  for (let i = 1; i < arg.length; i += 1) {
    if (shortValue.includes(arg.charAt(i))) return i === arg.length - 1;
  }
  return false;
}

function skipWrapper(words: readonly string[], from: number, spec: WrapperSpec): number {
  let at = from;
  while (at < words.length) {
    const arg = words[at] ?? "";
    if (arg === "--") {
      at += 1;
      break;
    }
    if (spec.assigns === true && ENV_ASSIGN_RE.test(arg)) {
      at += 1;
      continue;
    }
    if (!arg.startsWith("-")) break;
    at += spec.takesValue.has(arg) || shortClusterConsumesNext(arg, spec.shortValue) ? 2 : 1;
  }
  return at + (spec.operands ?? 0);
}

/** Strips leading env assignments, shell keywords, `function <name> {`, and `command` (skipping `command -v`/`-V`). */
function stripShellPrefixes(words: readonly string[]): {
  readonly words: readonly string[];
  readonly hadPrefix: boolean;
} {
  let at = 0;
  while (at < words.length) {
    const word = words[at] ?? "";
    if (ENV_ASSIGN_RE.test(word) || SHELL_PREFIX_WORDS.has(word)) {
      at += 1;
      continue;
    }
    if (word === "function") {
      const brace = words.indexOf("{", at + 1);
      if (brace === -1) break;
      at = brace + 1;
      continue;
    }
    if (basenameOf(word) === "command") {
      at += 1;
      while (words[at]?.startsWith("-") === true) {
        if (words[at] === "-v" || words[at] === "-V") return { words: [], hadPrefix: true };
        at += 1;
        if (words[at - 1] === "--") break;
      }
      continue;
    }
    break;
  }
  return { words: words.slice(at), hadPrefix: at > 0 };
}

/** Extracts EVERY `-exec` / `-execdir` / `-ok` / `-okdir` clause from a `find` command. */
function findExecClauses(words: readonly string[]): readonly (readonly string[])[] {
  const clauses: (readonly string[])[] = [];
  for (let i = 1; i < words.length; i += 1) {
    if (!FIND_EXEC_FLAGS.has(words[i] ?? "")) continue;
    const start = i + 1;
    let end = start;
    while (end < words.length && words[end] !== ";" && words[end] !== "+") end += 1;
    if (end > start) clauses.push(words.slice(start, end));
    i = end;
  }
  return clauses;
}

const FD_EXEC_FLAGS = new Set(["-x", "-X", "--exec", "--exec-batch"]);
const FD_COMBINED_EXEC_RE = /^-[HIuLpai0gs1lFqn]*[xX]$/;

function fdExecClauses(words: readonly string[]): readonly (readonly string[])[] {
  const clauses: (readonly string[])[] = [];
  for (let i = 1; i < words.length; i += 1) {
    const arg = words[i] ?? "";
    if (!FD_EXEC_FLAGS.has(arg) && !FD_COMBINED_EXEC_RE.test(arg)) continue;
    const start = i + 1;
    let end = start;
    while (end < words.length && words[end] !== ";") end += 1;
    if (end > start) clauses.push(words.slice(start, end));
    i = end;
  }
  return clauses;
}

type NormalizedCommand = {
  readonly words: readonly string[];
  readonly hadPrefix: boolean;
};

/** Normalizes shell prefixes, `function f { ... }`, and splits all `find -exec` / `fd -x` clauses into separate commands. */
function expandCommands(rawWords: readonly string[], hadPrefix = false): readonly NormalizedCommand[] {
  const stripped = stripShellPrefixes(rawWords);
  const words = stripped.words;
  const prefixed = hadPrefix || stripped.hadPrefix;
  if (words.length === 0) return [];
  const base = basenameOf(words[0] ?? "");
  if (base === "find") {
    const clauses = findExecClauses(words);
    return clauses.length > 0 ? clauses.flatMap((clause) => expandCommands(clause, true)) : [];
  }
  if (base === "fd" || base === "fdfind") {
    const clauses = fdExecClauses(words);
    return clauses.length > 0 ? clauses.flatMap((clause) => expandCommands(clause, true)) : [];
  }
  return [{ words, hadPrefix: prefixed }];
}

/** Index of the executed program in normalized `words`, past common wrappers (`env`, `nice`, `timeout`, `xargs`, `sudo`, `time`). */
function executedAt(words: readonly string[]): number {
  let at = 0;
  while (at < words.length) {
    const word = words[at] ?? "";
    if (ENV_ASSIGN_RE.test(word) || SHELL_PREFIX_WORDS.has(word)) {
      at += 1;
      continue;
    }
    const base = basenameOf(word);
    if (base === "command") {
      at += 1;
      while (words[at]?.startsWith("-") === true) {
        if (words[at] === "-v" || words[at] === "-V") return words.length;
        at += 1;
        if (words[at - 1] === "--") break;
      }
      continue;
    }
    const spec = WRAPPERS.get(base);
    if (spec === undefined) break;
    at = skipWrapper(words, at + 1, spec);
  }
  return at;
}

/** Whether `kill` targets `-1` (every user process) or `0` (the whole process group), while leaving single-PID kills open. */
function isBroadKill(args: readonly string[]): boolean {
  let at = 0;
  let hasSignal = false;
  while (at < args.length) {
    const arg = args[at] ?? "";
    if (arg === "--") {
      at += 1;
      break;
    }
    if (arg === "-l" || arg === "-L" || arg === "--list" || arg === "--table" || arg === "-h" || arg === "--help") {
      return false;
    }
    if (!hasSignal && (arg === "-s" || arg === "-n" || arg === "--signal")) {
      hasSignal = true;
      at += 2;
      continue;
    }
    if (!hasSignal && arg.startsWith("--signal=")) {
      hasSignal = true;
      at += 1;
      continue;
    }
    // `-1` alone has no PID after it; `-1 12345` is SIGHUP to PID 12345, and `-0 12345` is a liveness check.
    if (!hasSignal && KILL_SIGNAL_FLAG_RE.test(arg)) {
      if (arg === "-1" && at === args.length - 1) return true;
      hasSignal = true;
      at += 1;
      continue;
    }
    break;
  }
  return args.slice(at).some((pid) => pid === "-1" || pid === "0");
}

const GH_BIN_RE = /(?:^|[\\/`])gh(?:\.exe)?$/;
const GH_API_LONG_VALUE = new Set([
  "--cache",
  "--field",
  "--header",
  "--hostname",
  "--input",
  "--jq",
  "--method",
  "--preview",
  "--raw-field",
  "--template",
]);
const GH_API_SHORT_VALUE = "FHqXpft";
const GIT_REFS_ENDPOINT_RE = /(?:^|\/)git\/refs(?:\/|$)/i;
const GH_API_REFS_MUTATION =
  "gh api write requests to git/refs can create or move release tags: use a read-only GET, or leave tag changes to a release workflow.";

type GhApiState = {
  positionals: string[];
  method: string | undefined;
  hasField: boolean;
  hasInput: boolean;
};

function decodeGhEndpoint(raw: string): string {
  let decoded = (raw.split("#", 1)[0] ?? "").split("?", 1)[0] ?? "";
  for (let round = 0; round < 3; round += 1) {
    const next = decoded.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (next === decoded) break;
    decoded = next;
  }
  return decoded.replace(/\/{2,}/g, "/");
}

const SAFE_GH_TOP_RESOURCES = new Set([
  "app",
  "enterprises",
  "gists",
  "graphql",
  "installation",
  "notifications",
  "orgs",
  "search",
  "teams",
  "user",
  "users",
]);
const SAFE_GH_REPO_RESOURCES = new Set([
  "actions",
  "autolinks",
  "branches",
  "check-runs",
  "check-suites",
  "code-scanning",
  "collaborators",
  "comments",
  "commits",
  "compare",
  "contents",
  "dependabot",
  "deployments",
  "environments",
  "events",
  "forks",
  "hooks",
  "invitations",
  "issues",
  "keys",
  "labels",
  "merges",
  "milestones",
  "packages",
  "pages",
  "projects",
  "pulls",
  "releases",
  "reviews",
  "rulesets",
  "secret-scanning",
  "stargazers",
  "statuses",
  "subscribers",
  "tarball",
  "teams",
  "topics",
  "zipball",
]);
const SAFE_GH_GIT_SUBRESOURCES = new Set(["blobs", "commits", "trees"]);

function isFixedNonGitRefsRepoPath(rest: readonly string[]): boolean {
  for (const idx of [1, 2]) {
    const resource = rest[idx];
    if (resource === undefined || resource.includes("$")) continue;
    const lower = resource.toLowerCase();
    if (SAFE_GH_REPO_RESOURCES.has(lower)) return true;
    if (lower === "git") {
      const sub = rest[idx + 1];
      if (sub !== undefined && !sub.includes("$") && SAFE_GH_GIT_SUBRESOURCES.has(sub.toLowerCase())) return true;
    }
  }
  return false;
}

/** Whether a `gh api` endpoint is `/git/refs` or contains shell variables in a position that could still resolve to `/git/refs`. */
function endpointCanReachGitRefs(raw: string): boolean {
  const decoded = decodeGhEndpoint(raw);
  if (GIT_REFS_ENDPOINT_RE.test(decoded)) return true;
  if (!decoded.includes("$")) return false;
  const segments = decoded
    .replace(/^https?:\/\/[^/]+/i, "")
    .split("/")
    .filter(Boolean);
  if (segments.length === 0 || segments.includes("..")) return true;
  const top = segments[0]?.toLowerCase() ?? "";
  if (SAFE_GH_TOP_RESOURCES.has(top)) return false;
  if (top === "repos") return !isFixedNonGitRefsRepoPath(segments.slice(1));
  return true;
}

function ghApiIndices(words: readonly string[]): readonly number[] {
  const first = words[0];
  if (first === undefined || GIT_BIN_RE.test(first)) return [];
  if (GH_BIN_RE.test(first)) return words[1] === "api" ? [0] : [];
  const indices: number[] = [];
  for (let i = 1; i + 1 < words.length; i += 1) {
    if (GH_BIN_RE.test(words[i] ?? "") && words[i + 1] === "api") indices.push(i);
  }
  return indices;
}

function parseGhApiLong(arg: string, next: string | undefined, state: GhApiState): number {
  const eq = arg.indexOf("=");
  const flag = eq === -1 ? arg : arg.slice(0, eq);
  const consumesNext = eq === -1 && GH_API_LONG_VALUE.has(flag);
  const value = eq === -1 ? (consumesNext ? next : undefined) : arg.slice(eq + 1);
  if (flag === "--method") state.method = value?.toUpperCase();
  else if (flag === "--field" || flag === "--raw-field") state.hasField = true;
  else if (flag === "--input") state.hasInput = true;
  return consumesNext ? 1 : 0;
}

function parseGhApiShort(arg: string, next: string | undefined, state: GhApiState): number {
  for (let j = 1; j < arg.length; j += 1) {
    const ch = arg.charAt(j);
    if (!GH_API_SHORT_VALUE.includes(ch)) continue;
    const rest = arg.slice(j + 1);
    const value = rest.length > 0 ? rest : next;
    if (ch === "X") state.method = value?.toUpperCase();
    else if (ch === "f" || ch === "F") state.hasField = true;
    return rest.length > 0 ? 0 : 1;
  }
  return 0;
}

function ghApiLossAt(args: readonly string[]): string | undefined {
  const state: GhApiState = { positionals: [], method: undefined, hasField: false, hasInput: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--") {
      state.positionals.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-h" || arg === "--help") return undefined;
    if (arg.startsWith("--")) i += parseGhApiLong(arg, args[i + 1], state);
    else if (arg.startsWith("-") && arg.length > 1) i += parseGhApiShort(arg, args[i + 1], state);
    else state.positionals.push(arg);
  }
  if (state.positionals.length === 0) return undefined;
  if (!state.positionals.some(endpointCanReachGitRefs)) return undefined;
  const effectiveMethod = state.method ?? (state.hasField || state.hasInput ? "POST" : "GET");
  const isMutating = state.hasInput || (effectiveMethod !== "GET" && effectiveMethod !== "HEAD");
  const hasExtraDynamic = state.positionals.length > 1 && state.positionals.some((arg) => arg.includes("$"));
  return isMutating || hasExtraDynamic ? GH_API_REFS_MUTATION : undefined;
}

/** Stops mutating or dynamic `gh api` calls that can reach `/git/refs` while allowing safe non-refs writes and read-only GETs. */
function ghApiLoss(words: readonly string[]): string | undefined {
  for (const at of ghApiIndices(words)) {
    const loss = ghApiLossAt(words.slice(at + 2));
    if (loss !== undefined) return loss;
  }
  return undefined;
}

function processKillLoss(words: readonly string[]): string | undefined {
  const at = executedAt(words);
  const program = words[at];
  if (program === undefined) return undefined;
  if (BROAD_KILL_BIN_RE.test(program)) return PROCESS_KILL_BROAD;
  if (KILL_BIN_RE.test(program) && isBroadKill(words.slice(at + 1))) return KILL_ALL_PROCESSES;
  return undefined;
}

function checkAliasBody(value: string, cwd: string, depth: number): string | undefined {
  const trimmed = value.trimStart();
  return trimmed.startsWith("!") ? lossOf(trimmed.slice(1), cwd, depth + 1) : lossOf(`git ${value}`, cwd, depth + 1);
}

function checkNestedGitArgs(rest: readonly string[], cwd: string, depth: number): string | undefined {
  if (rest.length === 0) return undefined;
  if (rest.length === 1) return lossOf(rest[0] ?? "", cwd, depth + 1);
  for (const cmd of expandCommands(rest, true)) {
    const loss = checkNormalized(cmd, cwd, new Set([cwd]), true, depth + 1);
    if (loss !== undefined) return loss;
  }
  return undefined;
}

function checkGitSpecials(
  call: GitCall,
  cwd: string,
  depth: number,
  aliasMap: ReadonlyMap<string, string>,
  aliasDepth: number,
): string | undefined {
  if (call.name === "clone") {
    for (const spec of cloneConfigSpecs(call.args)) {
      if (HOOK_CONFIG_KEY_RE.test(configKeyOf(spec))) return HOOK_CONFIG_OVERRIDE;
      const alias = inlineAliasOf(spec);
      if (alias !== undefined) {
        const loss = checkAliasBody(alias.value, cwd, depth);
        if (loss !== undefined) return loss;
      }
    }
    return undefined;
  }
  if (call.name === "rebase") {
    for (const cmd of rebaseExecCommands(call.args)) {
      const loss = lossOf(cmd, cwd, depth + 1);
      if (loss !== undefined) return loss;
    }
    return undefined;
  }
  if (call.name === "submodule") {
    const rest = submoduleForeachArgs(call.args);
    return rest === undefined ? undefined : checkNestedGitArgs(rest, cwd, depth);
  }
  if (call.name === "bisect") {
    const rest = bisectRunArgs(call.args);
    return rest === undefined ? undefined : checkNestedGitArgs(rest, cwd, depth);
  }
  if (call.name === "for-each-repo") {
    const rest = forEachRepoArgs(call.args);
    return rest.length === 0
      ? undefined
      : checkNormalized(
          { words: ["git", ...rest], hadPrefix: true },
          cwd,
          new Set([cwd]),
          true,
          depth + 1,
          aliasMap,
          aliasDepth,
        );
  }
  return undefined;
}

function checkSingleGitCall(
  call: GitCall,
  cwd: string,
  visited: ReadonlySet<string>,
  isLost: boolean,
  depth: number,
  aliasMap: ReadonlyMap<string, string>,
  aliasDepth: number,
): string | undefined {
  if (call.overridesHooks) return HOOK_CONFIG_OVERRIDE;
  const mergedAliases = new Map(aliasMap);
  for (const alias of call.aliases) {
    mergedAliases.set(alias.name, alias.value);
    const bodyLoss = checkAliasBody(alias.value, cwd, depth);
    if (bodyLoss !== undefined) return bodyLoss;
  }
  if (call.name === undefined) return undefined;
  if (aliasDepth < MAX_ALIAS_EXPANSIONS) {
    const target = mergedAliases.get(call.name.toLowerCase());
    if (target !== undefined) {
      const trimmed = target.trimStart();
      if (trimmed.startsWith("!")) return lossOf(trimmed.slice(1), cwd, depth + 1);
      const [expanded] = commandsOf(`git ${target}`);
      if (expanded !== undefined) {
        return checkNormalized(
          { words: [...expanded, ...call.args], hadPrefix: true },
          cwd,
          visited,
          isLost,
          depth + 1,
          mergedAliases,
          aliasDepth + 1,
        );
      }
    }
  }
  const specialLoss = checkGitSpecials(call, cwd, depth, mergedAliases, aliasDepth);
  if (specialLoss !== undefined) return specialLoss;
  if (skipsHooks(call.name, call.args)) return NO_VERIFY_BYPASS;
  const [loses, reason] = LOSSES[call.name] ?? [];
  if (loses !== undefined) {
    const end = call.args.indexOf("--");
    const options = call.args.slice(0, end === -1 ? call.args.length : end).filter((arg) => arg.startsWith("-"));
    return loses(options, call.args) ? reason : undefined;
  }
  if (call.name !== "restore" && call.name !== "checkout") return undefined;
  const isThere = (steps: readonly string[]): boolean =>
    [...visited].some((folder) => realFolder(folder, steps) !== undefined);
  const folders = [
    ...new Set([...visited].map((folder) => realFolder(folder, call.folders) ?? realFolder(folder, []) ?? folder)),
  ];
  const losesWork = call.name === "restore" ? changesFiles(call.args) : overwritesFiles(call, folders);
  if (!losesWork) return undefined;
  const files = filesOfSide(call);
  if (files.length > 0 && !isLost && isThere(call.folders) && areUntouchedConflicts(files, folders)) return undefined;
  return call.name === "restore" ? RESTORE_LOSES_WORK : CHECKOUT_LOSES_WORK;
}

const EMPTY_ALIASES: ReadonlyMap<string, string> = new Map();

function checkNormalized(
  { words, hadPrefix }: NormalizedCommand,
  cwd: string,
  visited: ReadonlySet<string>,
  isLost: boolean,
  depth: number,
  aliasMap: ReadonlyMap<string, string> = EMPTY_ALIASES,
  aliasDepth = 0,
): string | undefined {
  if (depth > MAX_NESTED_DEPTH || words.length === 0) return undefined;
  if (TEXT_COMMANDS.has(basenameOf(words[0] ?? "")) || TEXT_COMMANDS.has(basenameOf(words[executedAt(words)] ?? ""))) {
    return undefined;
  }
  const killLoss = processKillLoss(words);
  if (killLoss !== undefined) return killLoss;
  const apiLoss = ghApiLoss(words);
  if (apiLoss !== undefined) return apiLoss;
  for (const call of gitCalls(words, hadPrefix)) {
    const loss = checkSingleGitCall(call, cwd, visited, isLost, depth, aliasMap, aliasDepth);
    if (loss !== undefined) return loss;
  }
  return undefined;
}

/** Why a command must not run. */
function lossOf(command: string, cwd: string, depth = 0): string | undefined {
  if (depth > MAX_NESTED_DEPTH) return undefined;
  // Each folder that a `cd` may lead to, from any other: it can fail, or end with its `(…)`.
  const visited = new Set([cwd]);
  const isThere = (steps: readonly string[]): boolean =>
    [...visited].some((folder) => realFolder(folder, steps) !== undefined);
  // Whether a `cd` went to a folder that can't be found from here, or a variable may send git to another one.
  let isLost = false;
  for (const words of commandsOf(command)) {
    const target = cdTarget(words);
    isLost ||= words.some((word) => word === "pushd" || word === "popd" || word.startsWith("GIT_"));
    if (target !== undefined) {
      isLost ||= !isThere([target]);
      // `cd link/..` ends beside the link, and `cd -P link/..` beside the folder that it leads to.
      const next = [...visited].flatMap((folder) => [pathOf(folder, target), realFolder(folder, [target])]);
      for (const folder of next) if (folder !== undefined && existsSync(folder)) visited.add(folder);
    }
    for (const cmd of expandCommands(words)) {
      const loss = checkNormalized(cmd, cwd, visited, isLost, depth);
      if (loss !== undefined) return loss;
    }
  }
  return undefined;
}

/** A Bash call's command and folder, as in https://code.claude.com/docs/en/hooks ("PreToolUse input"). Another tool has none. */
function bashCallOf(input: unknown): { readonly command: string; readonly cwd: string } {
  if (typeof input !== "object" || input === null) throw new TypeError("the input is no object");
  const {
    cwd,
    tool_name: tool,
    tool_input: given,
  }: { readonly cwd?: unknown; readonly tool_name?: unknown; readonly tool_input?: unknown } = input;
  const folder = typeof cwd === "string" ? cwd : process.cwd();
  if (tool !== "Bash") return { command: "", cwd: folder };
  if (typeof given === "object" && given !== null && "command" in given && typeof given.command === "string") {
    return { command: given.command, cwd: folder };
  }
  throw new TypeError("the Bash call has no command");
}

/** Only 2 stops the command: after any other code it can run. */
function stop(reason: string): void {
  process.stderr.write(`${reason}\n`);
  process.exitCode = 2;
}

try {
  // `readFileSync(0)` fails when the command isn't there yet, or is longer than a pipe holds.
  const { command, cwd } = bashCallOf(JSON.parse(await text(process.stdin)));
  const loss = lossOf(command, cwd);
  if (loss !== undefined) stop(loss);
} catch (error) {
  stop(`The safety hook can't read this command, so it doesn't run. ${String(error)}`);
}
