/**
 * Stops a `git restore` or `git checkout` that throws away changes to files, and lets a `git restore` pass that only
 * takes a file out of the next commit. A permission rule can't tell the two apart: `*` is its one wildcard, so what
 * matches `git restore a.ts` also matches `git restore a.ts --staged`, and an allow rule can't make an exception to a
 * deny rule (https://code.claude.com/docs/en/permissions).
 *
 * `git checkout a.ts` and `git checkout HEAD a.ts` throw away the same changes. Only the disk and the branches tell
 * them from `git checkout main`, so it looks there.
 *
 * It reads the command as typed. It can't see a git command that only the shell puts together: one inside a string
 * (`sh -c "…"`, `eval "…"`), a heredoc that a shell runs (`bash <<'EOF'`), a variable (`$g restore a.ts`), an alias of
 * the shell or of git, or a script that runs it. The files of a `git checkout "$file"` or `xargs git checkout` could
 * be branches as well, so those pass.
 *
 * The name ends in `.mts` because Node reads `.ts` as CommonJS in a package that is CommonJS, and then `import` fails.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
        if (shell[at] !== "\n") add(shell.charAt(at));
        at += 1;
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

/** A `git restore` or `git checkout`: what follows it, and the folders of git's own `-C`. */
type GitCall = { readonly name: string; readonly args: readonly string[]; readonly folders: readonly string[] };

/** The call in a command, wherever `git` stands: so `do`, `{`, `time`, `xargs` or `find -exec` may come first. */
function gitCall(words: readonly string[]): GitCall | undefined {
  let at = 0;
  while (at < words.length) {
    const isGit = /(?:^|[\\/`])git(?:\.exe)?$/.test(words[at] ?? "");
    at += 1;
    if (!isGit) continue;
    const folders: string[] = [];
    while (words[at]?.startsWith("-") === true) {
      if (words[at] === "-C") folders.push(words[at + 1] ?? "");
      at += TAKES_VALUE.has(words[at] ?? "") ? 2 : 1;
    }
    const name = words[at];
    if (name === "restore" || name === "checkout") return { name, args: words.slice(at + 1), folders };
  }
  return undefined;
}

/** Whether `git restore` changes files with these arguments. Git takes the start of an option, such as `--work`, for the whole. */
function changesFiles(args: readonly string[]): boolean {
  let isStaged = false;
  for (const arg of args) {
    if (arg === "--") break;
    const long = /^--([^=]+)/.exec(arg)?.[1];
    // `-s` takes the rest as its value.
    const short = /^-([^-s][^s]*)/.exec(arg)?.[1] ?? "";
    if (long === "help" || short.includes("h")) return false;
    if (short.includes("W") || (long !== undefined && "worktree".startsWith(long))) return true;
    if (short.includes("S") || (long !== undefined && "staged".startsWith(long))) isStaged = true;
  }
  return !isStaged;
}

/** Names of files that the shell or git looks up. No branch can have one: https://git-scm.com/docs/git-check-ref-format */
const PATTERN_RE = /^:|[*?[]|\{.*,/;

function isCommit(folder: string, name: string): boolean {
  return spawnSync("git", ["rev-parse", "--verify", "--quiet", `${name}^{commit}`], { cwd: folder }).status === 0;
}

/**
 * Whether `git checkout` writes over files with these arguments, in one of these folders. A lone name of a commit is
 * never a file to git, also when a file has that name (`parse_branchname_arg` in builtin/checkout.c).
 */
function overwritesFiles(args: readonly string[], folders: readonly string[]): boolean {
  const names: string[] = [];
  for (const [index, arg] of args.entries()) {
    if (arg === "--") return index + 1 < args.length;
    const long = /^--([^=]+)/.exec(arg)?.[1];
    if (long !== undefined && "pathspec-from-file".startsWith(long)) return true;
    // These change to a branch or a commit, and git takes no files with them.
    if (long !== undefined && ["orphan", "track", "detach"].some((option) => option.startsWith(long))) return false;
    if (/^-[a-zA-Z]*[bBdt]/.test(arg)) return false;
    if (!arg.startsWith("-")) names.push(arg);
  }
  return names.some(
    (name) =>
      PATTERN_RE.test(name) ||
      folders.some((folder) => existsSync(resolve(folder, name)) && (names.length > 1 || !isCommit(folder, name))),
  );
}

const RESTORE_LOSES_WORK =
  "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.";
const CHECKOUT_LOSES_WORK =
  "git checkout with a file throws away its changes that no commit has: commit them first. To change to a branch, use git switch.";

/** Why a command must not run. */
function lossOf(command: string, cwd: string): string | undefined {
  // A folder that only the shell knows, such as `$dir`, isn't there: then it looks in the one before it.
  const enter = (from: string, ...to: readonly string[]): string => {
    const folder = resolve(from, ...to);
    return existsSync(folder) ? folder : from;
  };
  // Each folder that a `cd` may lead to: it can fail, or end with its `(…)`.
  const visited = [cwd];
  for (const words of commandsOf(command)) {
    if (words[0] === "cd") visited.push(enter(visited.at(-1) ?? cwd, words[1] ?? ""));
    const call = gitCall(words);
    if (call?.name === "restore" && changesFiles(call.args)) return RESTORE_LOSES_WORK;
    if (call?.name !== "checkout") continue;
    const folders = visited.map((folder) => enter(folder, ...call.folders));
    if (overwritesFiles(call.args, folders)) return CHECKOUT_LOSES_WORK;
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
  console.error(reason);
  process.exitCode = 2;
}

try {
  // `readFileSync(0)` fails when the command isn't there yet, or is longer than a pipe holds.
  const { command, cwd } = bashCallOf(JSON.parse(await text(process.stdin)));
  const loss = lossOf(command, cwd);
  if (loss !== undefined) stop(loss);
} catch (error) {
  stop(
    `The hook that looks for git restore and git checkout can't read this command, so it doesn't run. ${String(error)}`,
  );
}
