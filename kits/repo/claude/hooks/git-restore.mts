/**
 * Stops a command that can do harm by mistake, however it is spelled. It denies:
 *
 * - a pushed release tag, a forced `git push` or `git send-pack`, and `--no-verify` or a setting that leads git past the repository's hooks;
 * - what throws work away: `git reset --hard` and `--merge`, `git clean -f`, `git rm -f`, `git stash drop` and `clear`, a forced
 *   `git switch`, and a `git restore` or `git checkout` that writes over files;
 * - a package published to a registry, and a release or a workflow run made with `gh`;
 * - a commit signed off, by a script named `signoff` or a status written with `gh api`, and an extension of `gh` that changes or runs.
 *   Only `pnpm signoff` alone passes, on a branch that leaves the checks as they are;
 * - broad process kills: `pkill`, `killall`, `kill $(pgrep …)`, `kill -1` and `kill 0`.
 *
 * It asks before `git branch -D`, `git worktree remove --force`, and a pull request merged with `gh`.
 *
 * A permission rule sees only text, in which `*` is the one wildcard. It misses `git -c a.b=c push --tags`, and it stops
 * `pnpm test publish` (https://code.claude.com/docs/en/permissions, "What a Bash rule doesn't match"). So this reads a
 * command the way the shell does, and its options the way the program does. Every check works on those words:
 * {@link commandsOf}, then {@link lossesOfWords}, then {@link parse}.
 *
 * `git checkout a.ts` throws away changes and `git checkout main` doesn't. Only the disk and the branches tell them apart,
 * so it looks there, in each folder that a `cd` or `-C` may lead to. It asks git the same about a pushed name: tag or branch?
 *
 * `git checkout --ours a.ts` and `git restore --theirs a.ts` pass for a file in conflict that still is as git wrote it:
 * they pick a side of a merge, rebase or cherry-pick, and both sides are in a commit. Each file must be named. Once it is
 * edited, or when `git checkout -m` or `git stash pop` made the conflict, the file holds work that no commit has.
 *
 * It reads the command as typed, and the code in `sh -c "…"`, `eval`, `trap` and `bash <<'EOF'` too. It can't see a command that
 * comes out of a variable (`$g restore a.ts`), a pipe (`echo "…" | sh`), an alias of the shell or of git, or a script. What
 * `git checkout "$name"` or `xargs git checkout` gets could be a branch as well, so those pass, and `xargs git checkout --`
 * doesn't.
 *
 * The name ends in `.mts` because Node reads `.ts` as CommonJS in a package that is CommonJS, and then `import` fails.
 */

import { spawnSync } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import process from "node:process";
import { text } from "node:stream/consumers";

/** What a word names when it is a program: `git` for `/usr/bin/git` and `git.exe`. */
function programOf(word: string): string {
  return word.slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1).replace(/\.exe$/i, "");
}

const SHELLS = new Set(["ash", "bash", "dash", "ksh", "sh", "zsh"]);

/** Whether a command is a shell that runs what it reads: `bash -s`, and neither `bash a.sh` nor `bash -c "…"`. */
function runsItsInput(words: readonly string[]): boolean {
  const at = words.findLastIndex((word) => SHELLS.has(programOf(word)));
  return at !== -1 && words.slice(at + 1).every((word) => /^-(?!\w*c)/.test(word));
}

/** A heredoc whose text starts on the next line. When its name has quotes, `$(…)` in it is text too. */
type Heredoc = { readonly name: string; readonly quoted: boolean; readonly reader: readonly string[] };

const HEREDOC_RE = /<-?[ \t]*(["'\\]?)([\w.-]+)["']?/y;

/** Far deeper than a real command, and far less than what Node can call. */
const MAX_DEPTH = 200;

/** The commands in a piece of shell, each as the words that it gets: without quotes, comments and redirects. */
export function commandsOf(shell: string): readonly (readonly string[])[] {
  const commands: (readonly string[])[] = [];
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

  /** The commands in a text that a shell runs, in place of a file. */
  const readInput = (reader: readonly string[], code: string): void => {
    if (runsItsInput(reader)) for (const words of commandsOf(code)) commands.push(words);
  };

  function readHeredoc({ name, quoted, reader }: Heredoc): void {
    // It has no end, so it is something else: `$((1<<n))`.
    if ((lastLine.get(name) ?? -1) < at) return;
    let end = at;
    while (lineAt(end) !== name) end = lineEnd(end) + 1;
    readInput(reader, quoted ? shell.slice(at, end) : readText("", end));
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
        // It is text, except in front of these: https://www.gnu.org/software/bash/manual/bash.html#Double-Quotes
        const next = shell.charAt(at);
        text += next === "\n" ? "" : '$`"\\'.includes(next) ? next : char + next;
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
    const text = shell.slice(start, at - 1);
    return opened === "$" ? text.replace(/\\(.)/gs, (_, char: string) => ({ n: "\n", t: "\t" })[char] ?? char) : text;
  }

  function skipComment(ends: string): void {
    while (at < shell.length && !ends.includes(shell.charAt(at))) at += 1;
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
    let isInput = false;
    // The `)` of `case x in a) …;; esac` closes nothing.
    let cases = 0;

    const add = (text: string): void => {
      word = (word ?? "") + text;
    };
    const endWord = (): void => {
      if (word === undefined) return;
      if (words.length === 0) cases += Number(word === "case") - Number(word === "esac");
      if (!isRedirect) words.push(word);
      else if (isInput) readInput(words, word);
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
        heredocs.push({ name, quoted: quote !== "", reader: words });
        at = HEREDOC_RE.lastIndex;
        return;
      }
      if (shell[at] === "(") {
        // `<(…)` is the name of a file, and the command goes on behind it.
        readNested(char);
        add("$");
        return;
      }
      isInput = shell.startsWith("<<", at);
      while (at < shell.length && "<>&|".includes(shell.charAt(at))) at += 1;
      isRedirect = true;
    };

    while (at < shell.length) {
      const char = shell.charAt(at);
      at += 1;
      if (char === close && (char === "`" || cases <= 0)) break;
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
        skipComment(close === "`" ? "\n`" : "\n");
      } else if ("<>".includes(char) || (char === "&" && shell[at] === ">")) {
        readRedirect(char);
      } else if (" \t".includes(char)) {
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

/** Which options of a command have a value. All others have none. */
type Spec = {
  /** The short ones with the rest of the word as their value, or else the next word. */
  readonly takes?: string;
  /** The short ones with only the rest of the word. */
  readonly rest?: string;
  /** The long ones, whose value is the next word unless it stands behind a `=`. */
  readonly longs?: string;
};

type Parsed = {
  /** Each option as it was typed, such as `-f` or `--forc`, with its value. */
  readonly options: readonly (readonly [name: string, value: string])[];
  readonly names: readonly string[];
  /** What stands behind `--`, or nothing when that isn't there. */
  readonly files: readonly string[] | undefined;
};

/** The arguments of a command, read as git and the other programs here read them: options can stand anywhere before `--`. */
function parse(args: readonly string[], { takes = "", rest = "", longs = "" }: Spec): Parsed {
  const options: [name: string, value: string][] = [];
  const names: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? "";
    if (arg === "--") return { options, names, files: args.slice(at + 1) };
    if (arg.startsWith("--")) {
      const end = arg.indexOf("=");
      const name = end === -1 ? arg : arg.slice(0, end);
      const takesNext = end === -1 && longs.split(" ").some((long) => `--${long}`.startsWith(name));
      if (takesNext) at += 1;
      options.push([name, takesNext ? (args[at] ?? "") : arg.slice(name.length + 1)]);
    } else if (arg.startsWith("-") && arg !== "-") {
      const last = arg.split("").findIndex((char, index) => index > 0 && (takes + rest).includes(char));
      for (const char of arg.slice(1, last === -1 ? undefined : last)) options.push([`-${char}`, ""]);
      if (last === -1) continue;
      const takesNext = last === arg.length - 1 && takes.includes(arg.charAt(last));
      if (takesNext) at += 1;
      options.push([`-${arg.charAt(last)}`, takesNext ? (args[at] ?? "") : arg.slice(last + 1)]);
    } else {
      names.push(arg);
    }
  }
  return { options, names, files: undefined };
}

/**
 * Whether an option is on or off, or nothing when it isn't there. The last one counts, and the start of a long name stands
 * for the whole. Git refuses a start that fits two options, so it does no harm to take it for the worse one.
 */
function isOn({ options }: Parsed, short: string, long: string): boolean | undefined {
  const off = long.startsWith("--no-") ? long.replace("no-", "") : long.replace("--", "--no-");
  let isSet: boolean | undefined;
  for (const [name] of options) {
    if (name === short || (name.startsWith("--") && long.startsWith(name))) isSet = true;
    else if (name.startsWith("--") && off.startsWith(name)) isSet = false;
  }
  return isSet;
}

function valuesOf({ options }: Parsed, short: string, long: string): readonly string[] {
  return options.filter(([name]) => name === short || long.startsWith(name)).map(([, value]) => value);
}

/** Where the first word stands that is no option, from `at` on. Those that `takes` has come with the next word. */
function afterOptions(words: readonly string[], from: number, takes: ReadonlySet<string>): number {
  let at = from;
  while (words[at]?.startsWith("-") === true) {
    if (words[at] === "--") return at + 1;
    at += takes.has(words[at] ?? "") ? 2 : 1;
  }
  return Math.min(at, words.length);
}

/** The arguments of the program at a word, up to the `\;` of `find`. */
function argsAt(words: readonly string[], at: number): readonly string[] {
  const end = words.indexOf(";", at);
  return words.slice(at + 1, end === -1 ? undefined : end);
}

/** Why a command must not run, or must not run before a person said so. */
type Loss = { readonly decision: "ask" | "deny"; readonly reason: string };
const deny = (reason: string): Loss => ({ decision: "deny", reason });
const ask = (reason: string): Loss => ({ decision: "ask", reason });

/** What the commands before this one changed. */
type Context = {
  readonly cwd: string;
  /** Each folder that a `cd` may lead to, from any other: it can fail, or end with its `(…)`. */
  readonly visited: Set<string>;
  /** Whether a `cd` went to a folder that can't be found from here, or a variable may send git to another one. */
  isLost: boolean;
  /** The branches and tags that the same command makes, which git doesn't know yet. */
  readonly made: Map<string, "branch" | "tag">;
  /** Whether it runs on another machine, or in a container with processes of its own. */
  readonly isElsewhere: boolean;
  /** The words of the command that ended right before this one: what `$(…)` or `| xargs` gives it. */
  before: readonly string[];
  /** Git's aliases from `git -c alias.<name>=<value>`. */
  readonly aliases: ReadonlyMap<string, string>;
  readonly depth: number;
};

/** One call of git: its arguments, the folders of git's own `-C`, and whether `xargs` adds more. */
type GitCall = Parsed & {
  readonly folders: readonly string[];
  readonly getsMore: boolean;
  /** Whether only `-C` stands between it and a `git` that starts the command, so nothing in front changes what it does. */
  readonly isPlain: boolean;
};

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

/** The folders that a call may run in. */
function foldersOf(call: GitCall, { visited }: Context): readonly string[] {
  return [...new Set([...visited].map((from) => realFolder(from, call.folders) ?? realFolder(from, []) ?? from))];
}

/** Whether `git restore` changes files, and not only what the next commit takes. */
function changesFiles(call: GitCall): boolean {
  const worktree = isOn(call, "-W", "--worktree");
  return worktree === true || (worktree === undefined && isOn(call, "-S", "--staged") !== true);
}

/**
 * Whether `git checkout` writes over files, in one of these folders. A lone name of a commit is never a file to git, also
 * when a file has that name (`parse_branchname_arg` in builtin/checkout.c).
 */
function overwritesFiles(call: GitCall, folders: readonly string[]): boolean {
  if (isOn(call, "-f", "--force") === true) return true;
  const has = (short: string, long: string): boolean => isOn(call, short, long) === true;
  // These change to a branch or a commit, and git takes no files with them.
  if (has("-b", "--orphan") || has("-B", "--orphan") || has("-d", "--detach") || has("-t", "--track")) return false;
  const { names, files } = call;
  // Only files stand after `--`. `git checkout main --` has none, unless xargs adds them.
  if (files !== undefined) return call.getsMore || names.length === 0 || files.length > 0;
  // Git takes only files with a side.
  if (has("-2", "--ours") || has("-3", "--theirs") || has("", "--pathspec-from-file")) return true;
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
function filesOfSide({ isPlain, options, names, files = [] }: GitCall): readonly string[] {
  const picks = options.length > 0 && options.every(([name]) => name === "--ours" || name === "--theirs");
  const given = [...names, ...files];
  return !isPlain || !picks || given.some((name) => NOT_ONE_NAME_RE.test(name)) ? [] : given;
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

/** Whether a call only picks a side of a conflict that nobody worked on yet. */
function picksSide(call: GitCall, context: Context): boolean {
  const files = filesOfSide(call);
  const isThere = [...context.visited].some((from) => realFolder(from, call.folders) !== undefined);
  return files.length > 0 && !context.isLost && isThere && areUntouchedConflicts(files, foldersOf(call, context));
}

const HOOK_SECTION_RE = /^(?:core|include(?:if\..*)?)$/i;
const HOOK_KEY_RE = /^(?:core\.hookspath|include(?:if\..*)?\.path)(?:=|$)/i;
const CONFIG_COMMANDS = new Set(["edit", "get", "list", "remove-section", "rename-section", "set", "unset"]);

/** Whether `git config` changes `core.hooksPath`, `include.path`, or `includeIf.*.path`. */
function changesHookConfig({ options, names, files = [] }: GitCall): boolean {
  const given = [...names, ...files];
  const command = CONFIG_COMMANDS.has(given[0] ?? "") ? given.shift() : undefined;
  const has = (option: RegExp): boolean => options.some(([name]) => option.test(name));
  if (command === "get" || command === "list" || has(/^(?:-l|--get.*|--lis.*)$/)) return false;
  // `git config --rename-section a include` makes `a.path` an include, and removing `core` drops `core.hooksPath`.
  if (command?.endsWith("-section") === true || has(/^--re[mn]/))
    return given.some((name) => HOOK_SECTION_RE.test(name));
  // A key alone asks for its value.
  return (given.length > 1 || command === "unset" || has(/^--uns/)) && HOOK_KEY_RE.test(given[0] ?? "");
}

/** A name that only a release has: `v0.4.0`, `1.2.3-rc.1`, `api/v0.4.0`, `web@1.2.3`, `v2`, `v1.2`, `v$VERSION`. */
const RELEASE_RE = /^(?:.+[/@])?v?\d+\.\d+\.\d+(?:[-+.].*)?$|^v\d+(?:\.\d+)?$|^(?:.+\/)?v\$/;

/** Whether `git push` makes, moves or deletes a tag with one of these names. */
function pushesTag(call: GitCall, context: Context): boolean {
  if (isOn(call, "", "--tags") === true || isOn(call, "", "--follow-tags") === true) return true;
  const [, ...refs] = [...call.names, ...(call.files ?? [])];
  if (
    refs.some((ref, index) => /(?:^|[+:])(?:refs\/)?tags\//.test(ref) || (ref === "tag" && index + 1 < refs.length))
  ) {
    return true;
  }
  // `HEAD:v1.2.3` makes a branch, because HEAD is one. Without a source it deletes what the other side has.
  const names = refs
    .map((ref) => ref.replace(/^\+?:?/, "").split(":", 1)[0] ?? "")
    .filter((name) => !/^refs\/|\*/.test(name));
  if (names.length === 0) return false;
  const list = [
    "for-each-ref",
    "--format=%(refname)",
    ...names.flatMap((name) => [`refs/tags/${name}`, `refs/heads/${name}`]),
  ];
  const known = new Set(
    foldersOf(call, context)
      .filter((folder) => existsSync(folder))
      .flatMap((cwd) => spawnSync("git", list, { cwd, encoding: "utf8" }).stdout.split("\n")),
  );
  for (const [name, kind] of context.made) known.add(kind === "tag" ? `refs/tags/${name}` : `refs/heads/${name}`);
  return names.some(
    (name) => known.has(`refs/tags/${name}`) || (RELEASE_RE.test(name) && !known.has(`refs/heads/${name}`)),
  );
}

const NO_HOOKS =
  "git -c or --config-env with core.hooksPath, include.path or includeIf can turn off the repository's hooks: run git without it.";
const NO_VERIFY =
  "git --no-verify (or -n on commit/am) bypasses the repository's hooks: fix what the hook reports instead of skipping it.";
const PUSH_FORCE =
  "git push with --force, --mirror or a + throws away commits that someone else pushed: use git push --force-with-lease.";
const PUSH_TAG =
  "git push of a tag can start a release, and who has the tag keeps it: push the branch, and leave the tag to the release workflow or a person.";

type GitCommand = Spec & {
  /** The short form of `--no-verify`. */
  readonly noVerify?: string;
  /** What harm it does, if any. */
  readonly check?: (call: GitCall, context: Context) => Loss | false | undefined;
  /** The code that it runs. */
  readonly code?: (call: GitCall) => readonly string[];
  /** Whether the words behind it can be a command of their own. */
  readonly runs?: boolean;
};

/** The code in `git submodule foreach 'git clean -f'`. In more words than one it is a command like any other. */
function codeInOneWord({ names: [, code, ...more] }: GitCall): readonly string[] {
  return code === undefined || more.length > 0 ? [] : [code];
}

function lossOfPush(call: GitCall, context: Context): Loss | false {
  const isForced = isOn(call, "-f", "--force") === true || isOn(call, "", "--mirror") === true;
  if (isForced || [...call.names, ...(call.files ?? [])].some((ref) => ref.startsWith("+"))) return deny(PUSH_FORCE);
  return pushesTag(call, context) && deny(PUSH_TAG);
}

/** Git's commands that can do harm. The options are those of `git <command> --git-completion-helper-all`. */
const GIT: ReadonlyMap<string, GitCommand> = new Map(
  Object.entries<GitCommand>({
    am: {
      noVerify: "-n",
      takes: "Cp",
      rest: "S",
      longs: "quoted-cr whitespace directory exclude include patch-format resolvemsg empty",
    },
    bisect: { runs: true, code: codeInOneWord },
    branch: {
      takes: "u",
      longs: "set-upstream-to sort points-at format",
      check: (call) =>
        (isOn(call, "-D", "-D") === true ||
          ((isOn(call, "-d", "--delete") ?? false) && (isOn(call, "-f", "--force") ?? false))) &&
        ask("git branch -D deletes commits that no other branch may have: git branch -d deletes only a merged branch."),
    },
    checkout: {
      takes: "bBU",
      rest: "t",
      longs: "conflict orphan unified inter-hunk-context pathspec-from-file",
      check: (call, context) => {
        for (const name of [...valuesOf(call, "-b", "-b"), ...valuesOf(call, "-B", "-B")])
          context.made.set(name, "branch");
        return (
          overwritesFiles(call, foldersOf(call, context)) &&
          !picksSide(call, context) &&
          deny(
            "git checkout with a file or --force throws away changes that no commit has: commit them first. To change to a branch, use git switch.",
          )
        );
      },
    },
    clean: {
      takes: "e",
      longs: "exclude",
      check: (call) =>
        isOn(call, "-f", "--force") === true &&
        deny(
          "git clean with --force deletes files that no commit has: list them with git clean -n, and leave the deletion to a person.",
        ),
    },
    clone: {
      takes: "bcjou",
      longs:
        "branch bundle-uri config depth filter jobs origin ref-format reference reference-if-able revision separate-git-dir server-option shallow-exclude shallow-since template upload-pack",
      check: (call) => valuesOf(call, "-c", "--config").some((setting) => HOOK_KEY_RE.test(setting)) && deny(NO_HOOKS),
    },
    commit: {
      noVerify: "-n",
      takes: "FmcCtU",
      rest: "uS",
      longs:
        "file author date message reedit-message reuse-message fixup squash trailer template cleanup unified inter-hunk-context pathspec-from-file",
    },
    config: {
      takes: "ft",
      longs: "blob comment default file type url value",
      check: (call) =>
        changesHookConfig(call) &&
        deny(
          "git config with core.hooksPath, include.path or includeIf can turn off the repository's hooks: ask a person to set it. To read it, use git config --get.",
        ),
    },
    merge: { noVerify: "", takes: "sXmF", rest: "S", longs: "cleanup strategy strategy-option message file into-name" },
    pull: {
      noVerify: "",
      takes: "sXo",
      rest: "Sjr",
      longs:
        "cleanup strategy strategy-option upload-pack depth deepen shallow-since shallow-exclude negotiation-tip server-option refmap",
    },
    push: {
      noVerify: "",
      takes: "o",
      longs: "repo recurse-submodules receive-pack exec push-option",
      check: lossOfPush,
    },
    rebase: {
      noVerify: "",
      takes: "CxsX",
      rest: "Sr",
      longs: "onto trailer whitespace empty exec strategy strategy-option",
      code: (call) => valuesOf(call, "-x", "--exec"),
    },
    reset: {
      takes: "U",
      longs: "unified inter-hunk-context pathspec-from-file",
      check: (call) =>
        (isOn(call, "", "--hard") === true || isOn(call, "", "--merge") === true) &&
        deny(
          "git reset with --hard or --merge throws away changes that no commit has: commit them first. To keep them, use git reset --soft or git reset --keep.",
        ),
    },
    restore: {
      takes: "sU",
      longs: "source conflict unified inter-hunk-context pathspec-from-file",
      check: (call, context) =>
        changesFiles(call) &&
        !picksSide(call, context) &&
        deny(
          "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.",
        ),
    },
    rm: {
      longs: "pathspec-from-file",
      check: (call) =>
        isOn(call, "-f", "--force") === true &&
        isOn(call, "", "--cached") !== true &&
        isOn(call, "-n", "--dry-run") !== true &&
        deny(
          "git rm with --force deletes changes that no commit has: run it without, and git refuses only those files.",
        ),
    },
    // What `git push` runs to send commits, and it runs no hook.
    "send-pack": { longs: "receive-pack exec remote push-option", check: lossOfPush },
    stash: {
      takes: "m",
      longs: "message pathspec-from-file",
      check: ({ names: [command] }) =>
        (command === "drop" || command === "clear") &&
        deny(
          "git stash drop and git stash clear throw away changes that no commit has: leave the stash, or ask a person to delete it.",
        ),
    },
    submodule: { runs: true, code: codeInOneWord },
    switch: {
      takes: "cC",
      rest: "t",
      longs: "create force-create conflict orphan",
      check: (call, context) => {
        for (const name of [...valuesOf(call, "-c", "--create"), ...valuesOf(call, "-C", "--force-create")]) {
          context.made.set(name, "branch");
        }
        return (
          (isOn(call, "-f", "--force") === true || isOn(call, "", "--discard-changes") === true) &&
          deny(
            "git switch with --force or --discard-changes throws away changes that no commit has: commit them first, and switch without it.",
          )
        );
      },
    },
    tag: {
      takes: "mFu",
      longs: "message file local-user cleanup sort format",
      check: ({ names: [name] }, context) => {
        if (name !== undefined) context.made.set(name, "tag");
        return undefined;
      },
    },
    worktree: {
      check: (call) =>
        call.names[0] === "remove" &&
        isOn(call, "-f", "--force") === true &&
        ask("git worktree remove --force deletes changes that no commit has: without it, git refuses such a worktree."),
    },
  }),
);

/** Git's commands that do no harm, and whose arguments are names and text: in `git grep --no-verify pkill` is nothing to find. */
const HARMLESS_GIT = new Set(
  "add apply blame cat-file check-ignore check-ref-format cherry cherry-pick describe diff fetch for-each-ref format-patch grep hash-object help init log ls-files ls-tree merge-base merge-tree mv notes reflog remote rev-list rev-parse revert shortlog show show-ref status symbolic-ref update-index version".split(
    " ",
  ),
);

/** Git's own options, in front of the command (`handle_options` in git.c). */
const GIT_SPEC = { takes: "Cc", longs: "attr-source config-env git-dir namespace shallow-file super-prefix work-tree" };
const GIT_TAKES = new Set(["-C", "-c", ...GIT_SPEC.longs.split(" ").map((long) => `--${long}`)]);

/** What a `git` at `start` does, and then where the words of another command may start. */
function* lossesOfGit(
  words: readonly string[],
  start: number,
  getsMore: boolean,
  context: Context,
): Generator<Loss, number> {
  const at = afterOptions(words, start + 1, GIT_TAKES);
  const before = parse(words.slice(start + 1, at), GIT_SPEC);
  const settings = valuesOf(before, "-c", "-c");
  const fromEnv = valuesOf(before, "", "--config-env");
  if ([...settings, ...fromEnv].some((setting) => HOOK_KEY_RE.test(setting))) yield deny(NO_HOOKS);
  const given = settings.flatMap((setting) => {
    const [, alias, value] = /^alias\.([^=]+)=(.*)$/is.exec(setting) ?? [];
    return alias === undefined || value === undefined ? [] : [[alias.toLowerCase(), value] as const];
  });
  const aliases = new Map([...context.aliases, ...given]);

  const name = words[at] ?? "";
  const args = argsAt(words, at);
  const end = at + 1 + args.length;
  const command = GIT.get(name);
  const alias = aliases.get(name.toLowerCase());
  if (alias !== undefined) {
    // Git runs no alias again inside of itself.
    aliases.delete(name.toLowerCase());
    const inner = { ...context, aliases, depth: context.depth + 1 };
    if (alias.startsWith("!")) yield* lossesOfShell(alias.slice(1), inner);
    else yield* lossesOfWords([...(commandsOf(`git ${alias}`)[0] ?? []), ...args], inner);
  } else if (name === "for-each-repo") {
    yield* lossesOfWords(["git", ...args.slice(afterOptions(args, 0, new Set(["--config"])))], context);
  } else if (command !== undefined) {
    const isPlain = start === 0 && words[0] === "git" && before.options.every(([option]) => option === "-C");
    const call = { ...parse(args, command), folders: valuesOf(before, "-C", "-C"), getsMore, isPlain };
    // Only the whole word: `git reset --h` is `--hard`.
    const isHelp = call.options.some(([option]) => option === "-h" || option === "--help");
    if (isHelp) return end;
    if (command.noVerify !== undefined && isOn(call, command.noVerify, "--no-verify") === true) yield deny(NO_VERIFY);
    const loss = command.check?.(call, context);
    if (loss !== undefined && loss !== false) yield loss;
    for (const code of command.code?.(call) ?? []) yield* lossesOfShell(code, context);
  } else if (!HARMLESS_GIT.has(name)) {
    // An alias of the user, which can be a commit. Or this `git` is the value of an option: `sudo -u git git push`.
    const isCommit = isOn(parse(args, GIT.get("commit") ?? {}), "", "--no-verify") === true;
    if (isCommit && !TEXT.has(name) && programOf(name) !== "git") yield deny(NO_VERIFY);
    return at;
  }
  return command?.runs === true ? at + 1 : end;
}

/** Whether `kill` stops every process of the user (`-1`) or of this session (`0`). */
function isBroadKill(args: readonly string[], getsMore: boolean): boolean {
  if (args.some((arg) => /^-(?:[lLh]|-list|-table|-help)$/.test(arg))) return false;
  const [first = ""] = args;
  // `-1` alone is a process, and in front of another one it is a signal.
  const isSignal = /^-(?:\d+|[A-Za-z]\w*|-signal=.*)$/.test(first) && (args.length > 1 || getsMore);
  const at = /^(?:-s|-n|--signal)$/.test(first) ? 2 : Number(isSignal);
  return args.slice(at).some((process) => process === "-1" || process === "0");
}

/** Programs that publish a package with the word `publish`, and those that start one: `pnpm exec lerna publish`. */
const PACKAGE_TOOLS = new Set(
  "bun bunx cargo changeset corepack deno flit hatch jsr lerna npm npx nx ovsx pnpm pnpx poetry uv uvx vsce yarn yarnpkg".split(
    " ",
  ),
);
/**
 * Words that have names or text behind them, so a `publish` there is no order: `pnpm test publish`, `cargo add publish`,
 * `npx eslint publish`. `dotnet publish` only builds.
 */
const TAKES_NAMES = new Set(
  "add audit ava bench biome black cypress docs dotnet eslint explain help i info init install jest link list ls mocha mypy nextest outdated oxfmt oxlint playwright prettier pyright pytest remove repo rm ruff search show stylelint t test uninstall up update upgrade view vitest why".split(
    " ",
  ),
);
/** They have no `--dry-run`, and one that ignores it would publish. */
const NO_DRY_RUN_RE = /^(?:@changesets\/cli|changeset|lerna|(?:@vscode\/)?vsce)(?:@|$)/;
/**
 * Yarn 1 ignores it too (`allowUnknownOption`), and a command doesn't say which Yarn it gets. Only Yarn 2 and later have
 * `yarn npm publish`, which knows it: https://yarnpkg.com/cli/npm/publish
 */
const YARN_RE = /^yarn(?:pkg)?(?:@|$)/;
/** Words of Yarn that hand over to another command of Yarn: `yarn workspaces run publish`. */
const YARN_RUNS = new Set(["foreach", "run", "workspace", "workspaces"]);
/**
 * Options of package tools with no value. Behind any other, the next word may be its value, so it says nothing about what
 * runs: `npm --loglevel info publish`. With one that is missing here, `pnpm --new-flag test publish` is refused.
 */
const FLAG_RE =
  /^(?:-[bdqsvyAR]|--(?:no-.+|all|bun|debug|dry-run|force|frozen|if-present|ignore-scripts|json|locked|offline|parallel|prefer-offline|quiet|recursive|release|silent|stream|verbose|workspace-root|workspaces|yes))$/;
/** Options whose value is a name of any kind, also that of a program: `pnpm --filter test publish`, `sudo -u git`. */
const NAME_OPTION_RE =
  /^(?:-[uUgCF]|--(?:access|bin|chdir|cwd|dir|directory|filter|group|name|otp|package|prefix|project|registry|tag|user|workdir|workspace))$/;
/** Words that install what stands behind them: `npm i -D nuget push`. */
const INSTALLS = new Set(["add", "i", "install"]);
/** The programs that upload a package with a word of their own. */
const UPLOADS: ReadonlyMap<string, string> = new Map([
  ["nuget", "push"],
  ["twine", "upload"],
]);

const GH_SPEC: Spec = { takes: "R", longs: "repo hostname" };
const GH_API_SPEC: Spec = {
  takes: "FHqXpft",
  longs: "cache field header hostname input jq method preview raw-field template",
};
const GH_RELEASE_COMMANDS = new Set(["create", "delete", "delete-asset", "edit", "new", "upload"]);

/** The parts of an endpoint of GitHub's API, as GitHub reads them: `repos`, `o`, `r`, `git`, `refs`. */
function partsOfEndpoint(raw: string): readonly string[] {
  const [address = ""] = raw.split(/[#?]/, 1);
  return address
    .replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/^https?:\/\/[^/]+(?:\/api\/v3(?=\/))?/i, "")
    .toLowerCase()
    .split("/")
    .filter(Boolean);
}

/** Whether a part of an endpoint can be anything, since a variable holds it. */
const isOpen = (part: string | undefined): boolean => part?.includes("$") === true;

/** What an endpoint names below its repository, such as `git/refs`. With a variable in it there can be two answers. */
function belowRepository([root, ...parts]: readonly string[]): readonly (readonly string[])[] {
  if (root === "repositories") return [parts.slice(1)];
  if (root !== "repos") return [];
  const [owner, name, ...rest] = parts;
  if (!isOpen(owner) || (isOpen(name) && rest.length > 0)) return [rest];
  // `$REPO` is the owner and the name, or the owner alone. What stands behind a word such as `issues` is its number.
  return [[name ?? "", ...rest], ...(isOpen(rest[0]) ? [] : [rest])];
}

/** Whether an endpoint holds tags, releases or the starts of workflows, or can with what a variable holds. */
function isReleaseEndpoint(parts: readonly string[]): boolean {
  if (isOpen(parts[0]) || parts.includes("..")) return true;
  return belowRepository(parts).some(
    ([kind, next, ...more]) =>
      isOpen(kind) ||
      (kind === "git" && (next === "refs" || isOpen(next))) ||
      (kind === "releases" && next !== "generate-notes") ||
      kind === "dispatches" ||
      (kind === "actions" && more.at(-1) === "dispatches"),
  );
}

/** Whether an endpoint holds what says that the checks of a commit passed. */
function isCheckEndpoint(parts: readonly string[]): boolean {
  return belowRepository(parts).some(([kind]) => kind === "statuses" || kind === "check-runs");
}

/** `repos/o/r/pulls/12/merge`, also with `$REPO` for the owner and the name, and with the number of the repository. */
const MERGE_ENDPOINT_RE = /^repos(?:itories)?(?:\/[^/]+){1,2}\/pulls\/[^/]+\/merge$/;
const MERGE = "changes the main branch: a person decides when.";

/** What can stand behind `signoff` in the name of a task or a script: `:e2e`, `-e2e`, `/e2e.sh`, and no `.test.ts`. */
const SIGNOFF_END_RE = /^(?::|(?:[-/][^.]*)?(?:\.(?:[cm]?[jt]s|sh))?$)/;
/**
 * `signoff`, `signoff-e2e`, `web#signoff` and `scripts/signoff.ts`, and neither `--signoff` nor `signoff.test.ts`. Text
 * and a variable, as in `FILE=scripts/signoff.ts`, name nothing that runs.
 */
function isSignoff(word: string): boolean {
  const at = word.lastIndexOf("signoff");
  if (at === -1 || /^-|^\w+=|\s/.test(word)) return false;
  return (
    (at === 0 || "-_./:!#".includes(word.charAt(at - 1))) && SIGNOFF_END_RE.test(word.slice(at + "signoff".length))
  );
}
/** The one signoff that an agent may run, as the whole command: in front of it or behind it, anything could change what it checks. */
const OWN_SIGNOFF = "pnpm signoff";
const SIGNOFF =
  "signoff by an agent is pnpm signoff alone: no option, variable, pipe or other command with it. For any other, push the branch and ask a person.";

/** What decides whether a commit passes. `verify/signoff.ts` has the same list, and a branch could change it there. */
export const GUARDED: readonly RegExp[] = [
  /^scripts\/(?:verify|verify-cli|verify-tla|feature-map|suite-lock|code-shape|ratchet-diff|signoff|install-blood|install-rust|check-[^/.]+)\.[^/]+$/i,
  /^scripts\/file-size-exceptions\.txt$/i,
  /^\.github\/(?:workflows|actions|scripts|rulesets)(?:\/|$)/i,
  /^(?:\.claude|kits\/repo\/claude)\/settings(?:\.local)?\.json$/i,
  /^(?:\.claude\/hooks|kits\/repo\/claude\/hooks|\.githooks|kits\/repo\/githooks|kits\/repo\/verify)(?:\/|$)/i,
  /^kits\/github-actions\/templates\/verify\.yml$/i,
  /^(?:GNU)?Makefile$/i,
];

/** Top-level `nodeOptions` or `scriptShell` settings of `pnpm-workspace.yaml`, which inject code into `pnpm signoff`. */
function workspaceExecSettings(yaml: string): string {
  const kept: string[] = [];
  let capture = false;
  for (const line of yaml.replaceAll("\r\n", "\n").split("\n")) {
    if (/^(?:nodeOptions|scriptShell)\s*:/.test(line)) {
      capture = true;
      kept.push(line.trimEnd());
    } else if (capture && /^[ \t]+/.test(line)) {
      kept.push(line.trimEnd());
    } else {
      capture = false;
    }
  }
  return kept.join("\n");
}

/** The scripts of a `package.json` that start the signoff and the checks. With pnpm, `presignoff` and `postsignoff` run too. */
function guardedScripts(json: string): readonly unknown[] {
  const all: unknown = JSON.parse(json);
  const scripts = typeof all === "object" && all !== null && "scripts" in all ? all.scripts : undefined;
  const entries = new Map<string, unknown>(
    Object.entries(typeof scripts === "object" && scripts !== null ? scripts : {}),
  );
  return ["signoff", "presignoff", "postsignoff", "verify", "preverify", "postverify"].map((name) => entries.get(name));
}

/** What a branch changes in its own checks, in a commit or not. It throws when it can't tell. */
function guardedChanges(cwd: string): readonly string[] {
  const git = (...args: readonly string[]): string => {
    const { status, stdout } = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: Number.POSITIVE_INFINITY });
    if (status !== 0) throw new Error(`git ${args.join(" ")} failed`);
    return stdout;
  };
  const list = (...args: readonly string[]): readonly string[] =>
    git(...args, "-z")
      .split("\0")
      .filter(Boolean);
  // In a folder below, pnpm starts the script of another package.json.
  if (git("rev-parse", "--show-prefix").trim() !== "") throw new Error("this isn't the top folder of the repository");
  const scripts = guardedScripts(readFileSync(resolve(cwd, "package.json"), "utf8"));
  // Without the script, pnpm starts a program of that name.
  if (scripts[0] === undefined) throw new Error("package.json has no script signoff");
  const main = spawnSync("git", ["symbolic-ref", "refs/remotes/origin/HEAD"], { cwd, encoding: "utf8" }).stdout.trim();
  if (main === "") throw new Error("origin/HEAD is missing, and git remote set-head origin --auto sets it");
  const from = git("merge-base", main, "HEAD").trim();
  if (from === git("rev-parse", "HEAD").trim()) throw new Error("this branch has no commit of its own");
  const changed = [
    // With a rename, git would name only the new file.
    ...list("diff", "--name-only", "--no-renames", from, "HEAD"),
    ...list("status", "--porcelain", "--no-renames", "--untracked-files=all").map((entry) => entry.slice(3)),
    // `git update-index --assume-unchanged` or `--skip-worktree` keeps a change out of both.
    ...list("ls-files", "-v")
      .filter((entry) => /^[a-z]/.test(entry) || (/^S/.test(entry) && existsSync(resolve(cwd, entry.slice(2)))))
      .map((entry) => entry.slice(2)),
  ];
  const guarded = changed.filter((file) => GUARDED.some((pattern) => pattern.test(file)));
  const isSame = JSON.stringify(guardedScripts(git("show", `${from}:package.json`))) === JSON.stringify(scripts);
  const fromYaml = spawnSync("git", ["show", `${from}:pnpm-workspace.yaml`], { cwd, encoding: "utf8" });
  const baseWs = fromYaml.status === 0 ? workspaceExecSettings(fromYaml.stdout) : "";
  let currentWs: string;
  try {
    currentWs = workspaceExecSettings(readFileSync(resolve(cwd, "pnpm-workspace.yaml"), "utf8"));
  } catch {
    currentWs = "";
  }
  const extra: string[] = [];
  if (!isSame) extra.push("package.json (signoff or verify)");
  if (baseWs !== currentWs) extra.push("pnpm-workspace.yaml (nodeOptions or scriptShell)");
  return [...new Set([...guarded, ...extra])];
}

/** `pnpm signoff` by an agent: fine, unless the branch changes the checks that it runs, or nothing tells whether it does. */
function lossOfOwnSignoff(cwd: string): Loss | undefined {
  const byPerson = "ask a person to read the change and run pnpm signoff --allow-verifier-change.";
  try {
    const guarded = guardedChanges(cwd);
    if (guarded.length === 0) return undefined;
    return deny(`pnpm signoff can't check its own checks, and this branch changes ${guarded.join(", ")}: ${byPerson}`);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return deny(
      `pnpm signoff has to know what this branch changes in the checks (${why}). Fix that, or ask a person to run it.`,
    );
  }
}
const GH_EXTENSION_COMMANDS = new Set(["exec", "install", "remove", "upgrade"]);

function lossOfGh(args: readonly string[]): Loss | undefined {
  if (args.includes("--help") || args.includes("-h")) return undefined;
  const { names, options } = parse(args, GH_SPEC);
  const [group = "", action = ""] = names;
  if (group === "api") {
    const call = parse(args.slice(args.indexOf("api") + 1), GH_API_SPEC);
    const sends = call.options.some(([name]) => /^(?:-[fF]|--field|--raw-field|--input)$/.test(name));
    const method = valuesOf(call, "-X", "--method").at(-1)?.toUpperCase() ?? (sends ? "POST" : "GET");
    const isOpen = call.names.length > 1 && call.names.some((name) => name.includes("$"));
    const changes = isOpen || (method !== "GET" && method !== "HEAD");
    if (!changes) return undefined;
    const endpoints = call.names.map(partsOfEndpoint);
    if (endpoints.some(isReleaseEndpoint)) {
      return deny(
        "gh api write requests to git/refs, releases or dispatches can make or move a release: use a read-only GET, or leave it to a release workflow.",
      );
    }
    if (endpoints.some(isCheckEndpoint)) {
      return deny(
        "gh api write requests to statuses or check-runs say that a commit passed its checks: leave them to CI or a person. To read the checks, use gh pr checks.",
      );
    }
    return endpoints.some((parts) => MERGE_ENDPOINT_RE.test(parts.join("/")))
      ? ask(`gh api with pulls/<number>/merge ${MERGE}`)
      : undefined;
  }
  if (group === "release" && GH_RELEASE_COMMANDS.has(action)) {
    return deny(`gh release ${action} changes what people download: leave it to the release workflow or a person.`);
  }
  if (group === "workflow" && action === "run") {
    return deny("gh workflow run can release or deploy: ask a person to start the workflow.");
  }
  if (/^ext(?:ensions?)?$/.test(group) && GH_EXTENSION_COMMANDS.has(action)) {
    return deny(
      `gh extension ${action} changes or runs code from outside this repository with your login at GitHub: leave it to a person.`,
    );
  }
  // `gh alias set so 'signoff -f'` gives it another name.
  const isAlias = group === "alias" && action === "set";
  if (isSignoff(group) || (isAlias && names.slice(2).some((name) => name.split(/\s+/).some(isSignoff)))) {
    return deny(SIGNOFF);
  }
  if (group !== "pr" || action !== "merge") return undefined;
  return options.some(([name]) => name === "--admin")
    ? deny("gh pr merge --admin passes over required reviews and checks: merge without it, when they pass.")
    : ask(`gh pr merge ${MERGE}`);
}

/** Whether `--dry-run` is on: npm and pnpm also read `--dry-run false`. The last one counts. */
function isDryRun(args: readonly string[]): boolean {
  const last = args.findLastIndex((arg) => /^--(?:no-)?dry-run(?:=|$)/.test(arg));
  const option = args[last];
  if (option === undefined || option.startsWith("--no-") || option.endsWith("=false")) return false;
  return args[last + 1] !== "false";
}

/** The name of a tool without its version: `vitest` for `vitest@4`. */
function toolOf(word: string): string {
  return programOf(word).split("@", 1)[0] ?? "";
}

/** Whether the next word may be the value of this option: it is no {@link FLAG_RE}, and no `--name=value`. */
function isOpenOption(arg: string, tools: readonly string[]): boolean {
  if (!arg.startsWith("-") || arg === "--" || arg.includes("=") || FLAG_RE.test(arg)) return false;
  // In pnpm, `-w` is the top folder of the workspace. In npm, the name of a package stands behind it.
  const isOfPnpm = tools.map(toolOf).findLast((tool) => PACKAGE_TOOLS.has(tool)) === "pnpm";
  return !(isOfPnpm && /^-[rw]+$/.test(arg));
}

/** Whether `--dry-run` keeps all of these tools from publishing. */
function knowsDryRun(tools: readonly string[]): boolean {
  const last = tools.findLast((tool) => !YARN_RUNS.has(tool)) ?? "";
  return !YARN_RE.test(last) && !tools.some((tool) => NO_DRY_RUN_RE.test(tool));
}

/**
 * The tools that put a package in a registry here, or nothing when none does. Any tool can stand between a package manager
 * and `publish`, and nobody can list those. So the word counts, unless one before it takes names, or it goes to a program
 * of the repository's own.
 */
function publishersOf(program: string, args: readonly string[]): readonly string[] | undefined {
  if (!args.includes("publish")) return undefined;
  const tools = [program];
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? "";
    if (arg === "publish") {
      const end = args.indexOf("--", at);
      const isDry = isDryRun(end === -1 ? args : args.slice(0, end));
      return isDry && knowsDryRun(tools) ? undefined : tools;
    }
    // `npm run build -- publish`, and not `npm exec -- lerna publish`.
    if (arg === "--" && !/^(?:exec|dlx|x)$/.test(tools.at(-1) ?? "") && tools.length > 1) return undefined;
    if (NAME_OPTION_RE.test(arg) || arg === "workspace") at += 1;
    else if (isOpenOption(arg, tools)) {
      const value = args[at + 1] ?? "";
      // `-p` and `-w` always have one: `cargo build -p publish`. After an unknown one, `publish` can be the command.
      if (value.startsWith("-") || (value === "publish" && !/^-[pw]$/.test(arg))) continue;
      // It can still be a tool: `yarn workspaces foreach -p npm publish`.
      if (PACKAGE_TOOLS.has(value) || YARN_RE.test(value) || NO_DRY_RUN_RE.test(value)) tools.push(value);
      at += 1;
    }
    if (arg.startsWith("-")) continue;
    if (TAKES_NAMES.has(toolOf(arg)) || /\.(?:[cm]?[jt]sx?|py)$/.test(arg)) return undefined;
    tools.push(arg);
  }
  return undefined;
}

/** Why a program must not run that puts a package in a registry, if it does. */
function lossOfPublish(words: readonly string[], at: number, program: string): Loss | undefined {
  const args = argsAt(words, at);
  if (args.includes("--help") || args.includes("-h")) return undefined;
  const upload = UPLOADS.get(program);
  const isInstalled = words.some(
    (word, index) => index < at && INSTALLS.has(word) && !NAME_OPTION_RE.test(words[index - 1] ?? ""),
  );
  const tools =
    upload === undefined
      ? publishersOf(program, args)
      : !isInstalled && args.find((arg) => !arg.startsWith("-")) === upload
        ? [program]
        : undefined;
  if (tools === undefined) return undefined;
  const look = upload === undefined && knowsDryRun(tools) ? " To look at it first, use --dry-run." : "";
  return deny(
    `${program} ${upload ?? "publish"} gives a package to everyone, and it can't be taken back: leave it to the release workflow or a person.${look}`,
  );
}

/** Words of package tools in front of the script or the program that they start. */
const STARTS = new Set(["dlx", "exec", "foreach", "recursive", "run", "run-script", "task", "workspaces", "x"]);

/** The same for `mise` and `vp`. For npm, `r` removes a package. */
const TASK_STARTS = new Set(["exec", "r", "run", "t", "tasks", "w", "watch", "x"]);

/** What a package tool starts: `signoff` for `pnpm --filter web run signoff e2e`. */
function startedBy(tool: string, args: readonly string[], starts = STARTS): string | undefined {
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? "";
    const next = args[at + 1] ?? "";
    // `-p` and `-w` always have a value. After an unknown option, `signoff` can be the script.
    const takesNext = isOpenOption(arg, [tool]) && !next.startsWith("-") && (/^-[pw]$/.test(arg) || !isSignoff(next));
    if (NAME_OPTION_RE.test(arg) || arg === "workspace" || takesNext) at += 1;
    else if (!arg.startsWith("-") && !starts.has(arg)) return arg;
  }
  return undefined;
}

/** Programs that run a file of JavaScript. */
const NODES = new Set(["node", "ts-node", "tsx"]);
/** Their options with a value behind them. */
const NODE_TAKES = new Set(
  "-C -P -e -p -r --conditions --cwd --disable-warning --env-file --env-file-if-exists --eval --experimental-loader --ignore --import --include --input-type --loader --print --project --require --run --title --tsconfig --watch-path".split(
    " ",
  ),
);
const MAKE_SPEC: Spec = { takes: "CfIWo", longs: "directory file include-dir makefile new-file old-file" };
/** Programs that run each task they name, and their options with a value. `just --show` and `--list` run none. */
const TASK_TOOLS: ReadonlyMap<string, Spec> = new Map([
  ["gmake", MAKE_SPEC],
  // https://github.com/casey/just/blob/master/src/arguments.rs
  ["just", { takes: "EFdfls", longs: "dotenv-filename dotenv-path justfile list set shell show working-directory" }],
  ["make", MAKE_SPEC],
  // https://taskfile.dev/docs/reference/cli
  ["task", { takes: "CIdot", longs: "concurrency dir interval output sort taskfile" }],
  // https://turborepo.dev/docs/reference/run
  ["turbo", { takes: "F", longs: "cache-dir concurrency cwd env-mode filter log-order output-logs team token" }],
]);
/** Programs that run one task, and give it the words behind it: https://mise.jdx.dev/tasks/running-tasks.html */
const TASK_RUNNERS = new Set(["mise", "vp", "vpr"]);

/** Whether `node` or `tsx` runs a script that signs a commit off. What stands behind the first script is for that one. */
function runsSignoffInNode(program: string, args: readonly string[]): boolean {
  let at = afterOptions(args, 0, NODE_TAKES);
  if (program !== "node" && args[at] === "watch") at = afterOptions(args, at + 1, NODE_TAKES);
  const own = args.slice(0, at);
  const task = own.find((arg, index) => own[index - 1] === "--run" || arg.startsWith("--run="));
  if (task !== undefined) return isSignoff(task.replace(/^--run=/, ""));
  // It only reads the file. With `--run`, Node ignores it.
  const isCheck = program === "node" && own.some((arg) => arg === "--check" || arg === "-c");
  return !isCheck && isSignoff(args[at] ?? "");
}

/** Whether a program runs a script or a target that signs a commit off: `node scripts/signoff.ts`, `make signoff`. */
function runsSignoff(program: string, args: readonly string[]): boolean {
  if (PACKAGE_TOOLS.has(program)) return isSignoff(startedBy(program, args) ?? "");
  if (NODES.has(program)) return runsSignoffInNode(program, args);
  const spec = TASK_TOOLS.get(program);
  if (spec !== undefined) {
    const { names } = parse(args, spec);
    const isLook = program === "turbo" && /^(?:docs|gen|generate|info|ls|prune|query)$/.test(names[0] ?? "");
    return !isLook && names.some(isSignoff);
  }
  if (TASK_RUNNERS.has(program)) {
    // `-w` and `-r` of `vp` are those of pnpm, with no value.
    const task = startedBy(program === "mise" ? program : "pnpm", args, TASK_STARTS) ?? "";
    // `mise run lint ::: signoff` runs two.
    return isSignoff(task) || args.some((arg, at) => args[at - 1] === ":::" && isSignoff(arg));
  }
  if (!SHELLS.has(program)) return false;
  const takesNext = /^(?:[-+]\w*[oO]|--(?:init-file|rcfile))$/;
  const script = args.find((arg, at) => !/^[-+]/.test(arg) && !takesNext.test(args[at - 1] ?? ""));
  return isSignoff(script ?? "");
}

const KILLERS = new Set(["kill", "killall", "pkill"]);

/** Whether `kill` gets every process with a name: `kill $(pgrep node)`, and not `kill -0 …` or the children of one. */
function killsByName(
  args: readonly string[],
  getsMore: boolean,
  [finder = "", ...options]: readonly string[],
): boolean {
  if (!/^(?:pgrep|pidof)$/.test(programOf(finder)) || options.some((option) => /^-\w*P|^--parent/.test(option))) {
    return false;
  }
  return args[0] !== "-0" && (getsMore || args.includes("$"));
}

function lossOfKill(
  program: string,
  args: readonly string[],
  getsMore: boolean,
  before: readonly string[],
): Loss | undefined {
  if (program === "kill" && !killsByName(args, getsMore, before)) {
    if (!isBroadKill(args, getsMore)) return undefined;
    return deny(
      'kill with -1 or 0 signals every process in the session or user account. Stop only a single PID you started with kill "$pid".',
    );
  }
  // With no name to look for it stops nothing: `ls /usr/bin/pkill`.
  if (!getsMore && args.length === 0) return undefined;
  return deny(
    'pkill, killall and kill $(pgrep …) can stop unrelated apps on this machine (editors, Docker, agents). Record the PID you started (pid=$!) and stop only that PID with kill "$pid".',
  );
}

/** The code that `sh -c`, `eval`, `env -S` and `trap` run. */
function codeOf(program: string, args: readonly string[]): string | undefined {
  // For `node`, `-c` is `--check`.
  if (NODES.has(program)) return undefined;
  if (program === "eval") return args.join(" ");
  if (program === "trap") return args.find((arg) => !arg.startsWith("-"));
  const option = program === "env" ? /^(?:-\w*S|--split-string)$/ : /^-[^-]*c/;
  const at = args.findIndex((arg) => option.test(arg));
  return at === -1 ? undefined : args.slice(at + 1).find((arg) => !/^[-+]/.test(arg));
}

/** Programs whose arguments are text or names of files. */
const TEXT = new Set("ack ag awk echo egrep fgrep grep man printf rg sed type whereis which".split(" "));
/** Programs that run their command on another machine, or in a container with processes of its own. */
const ELSEWHERE_RE = /^(?:adb|docker(?:-compose)?|kubectl|nerdctl|podman|ssh)$/;
const FIND_EXEC_RE = /^-(?:exec|ok)(?:dir)?$/;
/** The option of `fd` that runs a command, also at the end of others. What follows `-e`, `-E`, `-t` and `-d` is text. */
const FD_EXEC_RE = /^(?:--exec(?:-batch)?|-[HIuLpai0gs1lFqn]*[xX])$/;

/** Whether a word stands where a program can: no `docs/man`, and no value as in `sudo -u man` and `--filter echo`. */
function canBeProgram(words: readonly string[], at: number): boolean {
  const word = words[at] ?? "";
  return (!word.includes("/") || /(?:^|[/.])s?bin\/[^/]+$/.test(word)) && !NAME_OPTION_RE.test(words[at - 1] ?? "");
}

/** Where the text that starts at a word ends, when that word's program only reads text, or nothing. */
function endOfText(words: readonly string[], at: number, program: string): number | undefined {
  const runs = program === "find" ? FIND_EXEC_RE : /^fd(?:find)?$/.test(program) ? FD_EXEC_RE : undefined;
  const isText = TEXT.has(program) || (program === "command" && /^-[vV]$/.test(words[at + 1] ?? ""));
  if ((runs === undefined && !isText) || !canBeProgram(words, at)) return undefined;
  // `find . -exec echo {} \; -exec …` goes on.
  return runs === undefined ? words.indexOf(";", at) : words.findIndex((word, index) => index > at && runs.test(word));
}

/** Programs, and words of the shell, that run what stands behind them. */
const RUNS_NEXT = new Set(
  "! . caffeinate command do doas else env exec if nice noglob nohup source stdbuf sudo then time timeout until while xargs {".split(
    " ",
  ),
);

/** Far more programs than one command names. Each one can have to read all the words behind it. */
const MAX_PROGRAMS = 50;
const PROGRAMS = new Set([
  "env",
  "eval",
  "gh",
  "git",
  "trap",
  ...KILLERS,
  ...NODES,
  ...PACKAGE_TOOLS,
  ...SHELLS,
  ...TASK_RUNNERS,
  ...TASK_TOOLS.keys(),
  ...UPLOADS.keys(),
]);
/** Whether this reads the arguments of a program. In `deno task test signoff`, `task` is a word of Deno, and no program. */
const isKnown = (program: string, before = ""): boolean =>
  PROGRAMS.has(program) && !(program === "task" && programOf(before) === "deno");

/**
 * What the commands in these words do. It looks at each word that names a program, because the words before it can be any
 * runner (`sudo -u git`, `mise exec --`, `find . -exec`), and nobody can list those.
 */
function* lossesOfWords(words: readonly string[], context: Context): Generator<Loss> {
  let getsMore = false;
  let { isElsewhere } = context;
  let programs = 0;
  let codeAt = -1;
  // Whether a word is what the command runs. `cat scripts/signoff.sh` only reads it.
  let isFirst = true;
  for (let at = 0; at < words.length; at += 1) {
    if (at === codeAt) continue;
    const word = words[at] ?? "";
    const program = programOf(word);
    const isValue = NAME_OPTION_RE.test(words[at - 1] ?? "");
    if (isFirst && !isValue && isSignoff(word)) yield deny(SIGNOFF);
    isFirst &&= isValue || RUNS_NEXT.has(program) || /^(?:-|\d|\w+=)/.test(word);
    getsMore ||= program === "xargs";
    isElsewhere ||= ELSEWHERE_RE.test(program);
    const end = endOfText(words, at, program);
    if (end === -1) return;
    if (end !== undefined) {
      at = end;
      isFirst = true;
    }
    if (end !== undefined || !isKnown(program, words[at - 1])) continue;
    programs += 1;
    if (programs > MAX_PROGRAMS) throw new RangeError("it names too many programs");
    if (program === "git") {
      at = (yield* lossesOfGit(words, at, getsMore, context)) - 1;
      continue;
    }
    const args = argsAt(words, at);
    if (program === "gh") {
      const loss = lossOfGh(args);
      if (loss !== undefined) yield loss;
      return;
    }
    if (runsSignoff(program, args)) yield deny(SIGNOFF);
    if (KILLERS.has(program)) {
      const loss = isElsewhere ? undefined : lossOfKill(program, args, getsMore, context.before);
      if (loss !== undefined) yield loss;
    } else if (!PACKAGE_TOOLS.has(program) && !UPLOADS.has(program)) {
      const code = codeOf(program, args);
      if (code === undefined) continue;
      yield* lossesOfShell(code, { ...context, isElsewhere });
      // That code is no program itself: `trap 'ls /usr/bin/pkill' EXIT`. In `env -S git reset`, it is.
      if (program !== "env") codeAt = words.indexOf(code, at);
    } else {
      const loss = lossOfPublish(words, at, program);
      if (loss !== undefined) yield loss;
    }
  }
}

/** Far more than a real command has: one inside another, as in `sh -c "sh -c '…'"`. */
const MAX_NESTED = 10;

function* lossesOfShell(command: string, from: Context): Generator<Loss> {
  if (from.depth > MAX_NESTED) throw new RangeError("its commands are nested too deep");
  const context = { ...from, visited: new Set(from.visited), depth: from.depth + 1 };
  const isThere = (step: string): boolean =>
    [...context.visited].some((folder) => realFolder(folder, [step]) !== undefined);
  for (const words of commandsOf(command)) {
    if (words.length === 0) continue;
    const target = cdTarget(words);
    context.isLost ||= words.some((word) => word === "pushd" || word === "popd" || word.startsWith("GIT_"));
    if (target !== undefined) {
      context.isLost ||= !isThere(target);
      // `cd link/..` ends beside the link, and `cd -P link/..` beside the folder that it leads to.
      const next = [...context.visited].flatMap((folder) => [pathOf(folder, target), realFolder(folder, [target])]);
      for (const folder of next) if (folder !== undefined && existsSync(folder)) context.visited.add(folder);
    }
    yield* lossesOfWords(words, context);
    context.before = words;
  }
}

/** Why a command must not run, or must not run unasked. What it denies comes before what it asks. */
export function judge(command: string, cwd: string): Loss | undefined {
  if (command === OWN_SIGNOFF) return lossOfOwnSignoff(cwd);
  let first: Loss | undefined;
  const start = {
    cwd,
    visited: new Set([cwd]),
    isLost: false,
    isElsewhere: false,
    made: new Map(),
    before: [],
    aliases: new Map(),
    depth: 0,
  };
  for (const loss of lossesOfShell(command, start)) {
    if (loss.decision === "deny") return loss;
    first ??= loss;
  }
  return first;
}

/** A Bash call's command and folder, as in https://code.claude.com/docs/en/hooks ("PreToolUse input"). Another tool has none. */
function bashCallOf(input: unknown): { readonly command: string; readonly cwd: string } {
  if (typeof input !== "object" || input === null) throw new TypeError("the input is no object");
  const {
    cwd,
    tool_name: tool,
    tool_input: given,
  }: {
    readonly cwd?: unknown;
    readonly tool_name?: unknown;
    readonly tool_input?: unknown;
  } = input;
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

async function main(): Promise<void> {
  try {
    // `readFileSync(0)` fails when the command isn't there yet, or is longer than a pipe holds.
    const { command, cwd } = bashCallOf(JSON.parse(await text(process.stdin)));
    const loss = judge(command, cwd);
    if (loss?.decision === "deny") stop(loss.reason);
    if (loss?.decision === "ask") {
      const answer = { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: loss.reason };
      process.stdout.write(JSON.stringify({ hookSpecificOutput: answer }));
    }
  } catch (error) {
    stop(`The safety hook can't read this command, so it doesn't run. ${String(error)}`);
  }
}

// A test imports it. An older Node has no `import.meta.main`, and there it has to run too, or every command would pass.
if (!("main" in import.meta) || import.meta.main) await main();
