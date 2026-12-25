/**
 * Stops a `git restore` that throws away changes to files, and lets one pass that only takes a file out of the next
 * commit. A permission rule can't tell the two apart: `*` is its one wildcard, so what matches `git restore a.ts` also
 * matches `git restore a.ts --staged`, and an allow rule can't make an exception to a deny rule
 * (https://code.claude.com/docs/en/permissions).
 *
 * It reads the command as typed. It can't see a `git restore` that only the shell puts together: one inside a string
 * (`sh -c "…"`, `eval "…"`), a heredoc that a shell runs (`bash <<'EOF'`), a variable (`$g restore a.ts`), an alias of
 * the shell or of git, or a script that runs it.
 *
 * The name ends in `.mts` because Node reads `.ts` as CommonJS in a package that is CommonJS, and then `import` fails.
 */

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

/** What follows `git restore`, wherever `git` stands: so `do`, `{`, `time`, `xargs` or `find -exec` may come first. */
function restoreArgs(words: readonly string[]): readonly string[] | undefined {
  let at = 0;
  while (at < words.length) {
    const isGit = /(?:^|[\\/`])git(?:\.exe)?$/.test(words[at] ?? "");
    at += 1;
    if (!isGit) continue;
    while (words[at]?.startsWith("-") === true) at += TAKES_VALUE.has(words[at] ?? "") ? 2 : 1;
    if (words[at] === "restore") return words.slice(at + 1);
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

/** The command of a Bash call, as in https://code.claude.com/docs/en/hooks ("PreToolUse input"). Another tool has none. */
function commandOf(input: unknown): string {
  if (typeof input !== "object" || input === null) throw new TypeError("the input is no object");
  const { tool_name: tool, tool_input: given }: { readonly tool_name?: unknown; readonly tool_input?: unknown } = input;
  if (tool !== "Bash") return "";
  if (typeof given === "object" && given !== null && "command" in given && typeof given.command === "string") {
    return given.command;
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
  const command = commandOf(JSON.parse(await text(process.stdin)));
  const losesWork = commandsOf(command).some((words) => {
    const args = restoreArgs(words);
    return args !== undefined && changesFiles(args);
  });
  if (losesWork) {
    stop(
      "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.",
    );
  }
} catch (error) {
  stop(`The hook that looks for git restore can't read this command, so it doesn't run. ${String(error)}`);
}
