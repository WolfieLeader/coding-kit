#!/usr/bin/env node
// The Docker kit's own checks of Dockerfiles and Compose files, and its filter of image scans.
//
// Copy into your repository (for example scripts/check-docker.ts) and run from its top folder
// with Node 26+ (no dependencies required):
//   node scripts/check-docker.ts [--target <stage>]... [file]...
//   osv-scanner scan image --format=json --config=/dev/stdin --allow-no-lockfiles <image> </dev/null >osv.json || true
//   node scripts/check-docker.ts --vulnerabilities <image> <osv.json
//
// The first form reads the files named, or with none, those of Dockerfile, compose.yaml,
// compose.yml, docker-compose.yaml and docker-compose.yml that exist. A file named like a Compose
// file (compose.yaml, docker-compose.dev.yml) is read as one and any other as a Dockerfile, and
// the Dockerfile a Compose service builds is read too. It prints each finding as
// `file:line: rule: message`, exits 1 when it finds any and 2 on a usage error:
//   pinned-image               Every image a Dockerfile pulls (FROM, COPY --from, RUN --mount
//                              from= and the # syntax= line) names a tag and a digest.
//   final-user                 Every deployed stage runs as USER <uid>[:<gid>], uid a number
//                              other than 0, set in it or in a stage it builds on. The deployed
//                              stages are the last, each --target, and the build.target of each
//                              Compose service that builds the Dockerfile, whose own user is not
//                              root either.
//   utc-timezone               No deployed stage sets ENV TZ to a timezone other than UTC, or lets
//                              the build choose one.
//   dockerignore               Every build reads an ignore file that excludes .git and .env:
//                              <Dockerfile>.dockerignore beside the Dockerfile, or a .dockerignore
//                              in its folder or one above up to the current folder (for a Compose
//                              service, at the top of its build context). A file that many builds
//                              read is reported at the first.
//   inline-suppression         No # check= comment or # hadolint pragma (ignore=, global ignore=,
//                              stage ignore=, shell=) outside heredoc bodies.
//   secret-arg-env             No ARG or ENV with a secret-like name (pass secrets via
//                              RUN --mount=type=secret). An ENV set to nothing and a true or false
//                              hold no secret.
//   compose-schema             `docker compose config` loads the file.
//   compose-privileged         No privileged service or hook, or cap_add granting ALL or
//                              host-escape capabilities (SYS_ADMIN, SYS_MODULE, SYS_PTRACE,
//                              DAC_READ_SEARCH, DAC_OVERRIDE, SYS_RAWIO, BPF).
//   compose-database-port      No database or broker port is published on all interfaces.
//   compose-unconfined         No security_opt turns seccomp, AppArmor, SELinux labels or the
//                              masked system paths off.
//   compose-docker-socket      No service gets docker.sock, podman.sock, containerd.sock or
//                              crio.sock: by a mount of it (a config's or a secret's file too), of a
//                              parent folder (/var, /run, /var/run) or of / with write access, by a
//                              volume with one of those as its device, or by use_api_socket.
//   compose-host-namespace     No network_mode, pid, ipc, uts, cgroup or userns_mode is host.
//   compose-pinned-image       Every service that pulls an image names a tag and a digest.
//   compose-inline-dockerfile  No build sets dockerfile_inline, which no Dockerfile check reads.
//
// The second form reads osv-scanner's JSON on standard input and prints each vulnerability the
// image's own distribution or registry has fixed, as `<image>: <id>: message`, and exits 1 on any:
// moving the image to a release with the fix removes it. One with no fixed version has nothing to
// move to and is left out. osv-scanner exits 1 on every vulnerability, hence `|| true`; when it
// fails, osv.json holds no JSON and this exits 2.
//
// Limits. It reads a Compose file through `docker compose config`, Docker's own loader, so include,
// extends and merges resolve as `docker compose up` resolves them, and every service is read
// whatever its profiles. It interpolates no variable (and so reads no env_file), so a value written
// with a variable is not checked. A finding in a service is on the line of its key in the file
// named, else of the service, else line 1 (a service an included file defines). It reads a
// Dockerfile itself, without BuildKit: it expands the ARG and ENV values the Dockerfile sets, never
// a base image's or a --build-arg's, and a Dockerfile BuildKit refuses is
// `docker buildx build --check`'s to report.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, posix, relative, resolve } from "node:path";
import process from "node:process";
import { json } from "node:stream/consumers";

type Finding = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
};

const MESSAGES = {
  "pinned-image":
    "pin it by tag and digest, as name:tag@sha256:<digest>; `docker buildx imagetools inspect name:tag` prints the digest",
  "final-user": "set a numeric user other than 0, e.g. 65532:65532",
  "utc-timezone": "set ENV TZ=UTC (or omit TZ to inherit the container UTC default)",
  dockerignore: "add a .dockerignore to the build context, or a <Dockerfile>.dockerignore beside the Dockerfile",
  "inline-suppression": "remove the inline suppression comment and fix the finding or configure the tool centrally",
  "secret-arg-env": "pass secrets with RUN --mount=type=secret instead of ARG or ENV",
  "compose-schema": "fix the file so that it loads",
  "compose-privileged": "remove privileged or the listed capability and grant only what the service needs",
  "compose-database-port": "remove the port mapping or bind it to 127.0.0.1 or ::1",
  "compose-unconfined": "remove the security_opt entry",
  "compose-docker-socket": "do not give it the container engine's socket: mount only the paths it needs",
  "compose-host-namespace": "remove the host namespace and publish the ports the service needs",
  "compose-pinned-image":
    "pin it by tag and digest, as name:tag@sha256:<digest>; `docker buildx imagetools inspect name:tag` prints the digest",
  "compose-inline-dockerfile": "move the Dockerfile into a file and name it in build.dockerfile",
} as const;

type Rule = keyof typeof MESSAGES;

const COMPOSE_NAME_RE = /^(?:docker-)?compose(?:[.-][\w.-]+)?\.ya?ml$/;
const DEFAULT_FILES = ["Dockerfile", "compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"];
// distribution/reference's grammar: an optional domain, lowercase path components, a tag and a digest.
const PINNED_RE =
  /^(?:(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*|\[[0-9A-Fa-f:]+\])(?::\d+)?\/)?[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*:\w[\w.-]{0,127}@(?:sha256:[a-f0-9]{64}|sha384:[a-f0-9]{96}|sha512:[a-f0-9]{128})$/;
const DIRECTIVE_RE = /^#\s*([A-Za-z]+)\s*=(.*)$/;
// hadolint's own pragmas (Pragma.hs): a comment that only names hadolint is prose.
const INLINE_SUPPRESSION_RE = /^\s*#\s*(?:check\s*=|hadolint\s+(?:(?:global|stage)\s+)?(?:ignore|shell)\s*=)/i;
// Matches BuildKit's SecretsUsedInArgOrEnv token list plus passphrase, but passes `public` anywhere and
// a name that ends in what it holds about the secret: API_KEY_HEADER, and not EMAIL_HOST_PASSWORD.
const SECRET_KEY_RE =
  /(?:^|_)(?:apikey|auth|credentials?|key|passphrase|passwd|password|psw|pword|secret|token)(?:_|$)/i;
const NON_SECRET_KEY_RE =
  /(?:^|_)public(?:_|$)|(?:^|_)(?:age|alg|algorithm|audience|bits|bytes|days|dir|duration|enabled|endpoint|expires|expires_in|expiry|file|header|host|hours|interval|issuer|len|length|max|min|minutes|mode|ms|name|path|port|prefix|seconds|size|timeout|ttl|type|uri|url|version)$/i;
// BuildKit's own, for one word of an instruction (parser.go, reHeredoc).
const HEREDOC_RE = /^\d*<<(-?)([^<-][^<]*)$/;
const NAME_RE = /^[A-Za-z_]\w*/;
const KEY_RE = /^(\s*)["']?([^"'\s:#]+)["']?:(?:\s|$)/;
const PRIVILEGED_CAP_RE = /^(?:CAP_)?(?:ALL|BPF|DAC_(?:OVERRIDE|READ_SEARCH)|SYS_(?:ADMIN|MODULE|PTRACE|RAWIO))$/i;
const DATABASE_PORTS = [1433, 1521, 2379, 3306, 4222, 5432, 5672, 5984, 6379, 9042, 9092, 9200, 11211, 27017];
// A variable of a Compose file, also with one more in its default.
const VARIABLE_RE = /\$\{(?:[^{}]|\$\{[^{}]*\})*\}/g;
const UNCONFINED_RE = /^(?:(?:seccomp|apparmor)[:=]unconfined|label[:=]disable|systempaths[:=]unconfined)$/;
// The engine's socket (also as the default of a variable) or a parent folder that holds it.
const SOCKET_PATH_RE = /\/(?:docker|podman|containerd|crio)\.sock\}?$/;
const SOCKET_DIR_RE =
  /^(?:\$\{[^}]*[:-])?(?:\/var(?:\/run(?:\/(?:podman|containerd|crio))?)?|\/run(?:\/(?:podman|containerd|crio))?)\/?\}?$/;
const SOCKET_TARGET_RE = /\/(?:docker|podman|containerd|crio)\.sock$/;
const ROOT_USER_RE = /^(?:root|0+)(?::|$)/;
const UTC_ZONES = new Set([
  "UTC",
  "ETC/UTC",
  "UTC0",
  "GMT",
  "GMT0",
  "ETC/GMT",
  "ETC/GMT+0",
  "ETC/GMT-0",
  "ETC/GMT0",
  "Z",
]);
const HOST_KEYS = ["network_mode", "pid", "ipc", "uts", "cgroup", "userns_mode"];

function finding(file: string, line: number, rule: Rule, what: string): Finding {
  return { file, line, rule, message: `${what}: ${MESSAGES[rule]}` };
}

function pinned(ref: string): boolean {
  return PINNED_RE.test(ref);
}

// --- Dockerfiles ---

type Command =
  | { readonly kind: "arg"; readonly line: number; readonly pairs: readonly (readonly [string, string | undefined])[] }
  | { readonly kind: "env"; readonly line: number; readonly pairs: readonly (readonly [string, string])[] }
  | { readonly kind: "user"; readonly line: number; readonly user: string }
  | { readonly kind: "from"; readonly line: number; readonly from: string };

type Stage = { readonly name: string; readonly base: string; readonly line: number; readonly commands: Command[] };

type Suppression = { readonly line: number; readonly text: string };
type GlobalArg = { readonly line: number; readonly key: string };

type Dockerfile = {
  readonly file: string;
  readonly escape: string;
  readonly syntax: { readonly image: string; readonly line: number } | undefined;
  readonly stages: Stage[];
  readonly globals: Map<string, string>;
  readonly globalArgs: GlobalArg[];
  readonly suppressions: Suppression[];
};

type Instruction = { readonly line: number; readonly keyword: string; readonly args: string };

// words splits an instruction's arguments at the blanks outside quotes, keeping the quotes and
// escapes for expand.
function words(args: string, escape: string): string[] {
  const out: string[] = [];
  let word = "";
  let quote = "";
  for (let i = 0; i < args.length; i += 1) {
    const c = args.charAt(i);
    if (c === escape && quote !== "'" && i + 1 < args.length) {
      word += c + args.charAt(i + 1);
      i += 1;
    } else if (quote !== "") {
      quote = c === quote ? "" : quote;
      word += c;
    } else if (c === " " || c === "\t") {
      if (word !== "") {
        out.push(word);
      }
      word = "";
    } else {
      quote = c === '"' || c === "'" ? c : "";
      word += c;
    }
  }
  if (word !== "") {
    out.push(word);
  }
  return out;
}

// braced expands the inside of ${...}: NAME, NAME:-word, NAME-word, NAME:+word or NAME+word.
function braced(inner: string, env: ReadonlyMap<string, string>, escape: string): string {
  const name = NAME_RE.exec(inner)?.[0] ?? "";
  const value = env.get(name);
  const rest = inner.slice(name.length);
  const set = value !== undefined && (value !== "" || !rest.startsWith(":"));
  const op = rest.replace(/^:/, "").charAt(0);
  const word = (): string => expand(rest.slice(rest.startsWith(":") ? 2 : 1), env, escape);
  if (op === "-") {
    return set ? value : word();
  }
  if (op === "+") {
    return set ? word() : "";
  }
  return value ?? "";
}

// expand removes a word's quotes and escapes and expands its variables as BuildKit does. A
// variable env does not hold expands to nothing.
function expand(word: string, env: ReadonlyMap<string, string>, escape: string): string {
  let out = "";
  let quote = "";
  for (let i = 0; i < word.length; i += 1) {
    const c = word.charAt(i);
    if (c === escape && quote !== "'" && i + 1 < word.length) {
      out += word.charAt(i + 1);
      i += 1;
    } else if ((c === '"' || c === "'") && (quote === "" || quote === c)) {
      quote = quote === c ? "" : c;
    } else if (c !== "$" || quote === "'") {
      out += c;
    } else if (word.charAt(i + 1) === "{") {
      let end = i + 2;
      for (let depth = 1; end < word.length && depth > 0; end += 1) {
        depth += word.charAt(end) === "{" ? 1 : word.charAt(end) === "}" ? -1 : 0;
      }
      out += braced(word.slice(i + 2, end - 1), env, escape);
      i = end - 1;
    } else {
      const name = NAME_RE.exec(word.slice(i + 1))?.[0] ?? "";
      out += name === "" ? c : (env.get(name) ?? "");
      i += name.length;
    }
  }
  return out;
}

function pair(word: string): readonly [string, string | undefined] {
  const eq = word.indexOf("=");
  return eq < 0 ? [word, undefined] : [word.slice(0, eq), word.slice(eq + 1)];
}

// unquoteFlag removes the quotes and escapes of a flag. Unlike expand it keeps variables, and an
// escape also works between single quotes (BuildKit's split_command.go, extractBuilderFlags).
function unquoteFlag(word: string, escape: string): string {
  let out = "";
  let quote = "";
  for (let i = 0; i < word.length; i += 1) {
    const c = word.charAt(i);
    if (c === escape) {
      i += 1;
      out += word.charAt(i);
    } else if (quote === "" ? c === '"' || c === "'" : c === quote) {
      quote = quote === "" ? c : "";
    } else {
      out += c;
    }
  }
  return out;
}

// flagValues returns the values of an instruction's leading --name=value flags.
function flagValues(ws: readonly string[], name: string, escape: string): string[] {
  const out: string[] = [];
  for (const w of ws) {
    if (!w.startsWith("--")) {
      break;
    }
    const flag = unquoteFlag(w, escape);
    if (flag.startsWith(`--${name}=`)) {
      out.push(flag.slice(name.length + 3));
    }
  }
  return out;
}

// heredocs returns the line that ends each heredoc an instruction opens, and whether tabs before
// it are cut.
function heredocs(args: string, escape: string): { strip: boolean; end: string }[] {
  return words(args, escape).flatMap((word) => {
    const m = HEREDOC_RE.exec(word);
    return m ? [{ strip: m[1] === "-", end: (m[2] ?? "").replaceAll(/["']/g, "") }] : [];
  });
}

// BuildKit drops an empty line and a comment before it joins lines, so neither continues.
const SKIPPED_RE = /^\s*(?:#|$)/;

// continues reports whether a line goes on in the next one: not when its last escape is itself
// escaped (BuildKit's parser.go, lineContinuationRegex).
function continues(line: string, escape: string): boolean {
  return line.endsWith(escape) && !line.endsWith(escape + escape);
}

// csvFields splits the value of a --mount flag at the commas outside double quotes, as CSV does.
function csvFields(value: string): string[] {
  const fields: string[] = [];
  let current = "";
  let quoted = false;
  for (const c of value) {
    if (c === '"') {
      quoted = !quoted;
    } else if (c === "," && !quoted) {
      fields.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  fields.push(current);
  return fields;
}

const VALID_DIRECTIVES = new Set(["syntax", "escape", "check"]);

function recordSuppression(suppressions: Suppression[], raw: string, line: number): void {
  if (INLINE_SUPPRESSION_RE.test(raw)) {
    suppressions.push({ line, text: raw.trim() });
  }
}

// BuildKit stops reading directives on an unknown keyword or a duplicate keyword (directives.go).
function parseDirectives(
  lines: readonly string[],
  start: number,
  suppressions: Suppression[],
): { directives: Map<string, Instruction>; next: number } {
  const directives = new Map<string, Instruction>();
  let i = start;
  for (let m = DIRECTIVE_RE.exec(lines[i] ?? ""); m; m = DIRECTIVE_RE.exec(lines[i] ?? "")) {
    const keyword = (m[1] ?? "").toLowerCase();
    if (!VALID_DIRECTIVES.has(keyword) || directives.has(keyword)) {
      break;
    }
    recordSuppression(suppressions, lines[i] ?? "", i + 1);
    directives.set(keyword, { line: i + 1, keyword, args: (m[2] ?? "").trim() });
    i += 1;
  }
  return { directives, next: i };
}

function skipHeredocs(lines: readonly string[], start: number, args: string, escape: string): number {
  let i = start;
  for (const { strip, end } of heredocs(args, escape)) {
    for (let body = lines[i]; body !== undefined; body = lines[i]) {
      i += 1;
      if ((strip ? body.replace(/^\t+/, "") : body) === end) {
        break;
      }
    }
  }
  return i;
}

// instructions reads a Dockerfile's parser directives, inline suppression comments and
// instructions: it joins continued lines, skips comments and empty lines, and skips the body of
// each heredoc. After a #! line, BuildKit reads a # syntax= line but no # escape= one.
function instructions(text: string): {
  directives: Map<string, Instruction>;
  list: Instruction[];
  escape: string;
  suppressions: Suppression[];
} {
  // BuildKit discards a leading UTF-8 BOM before reading the shebang and directives.
  const source = text.replace(/^\uFEFF/, "");
  const lines = source.split(/\r?\n/);
  const suppressions: Suppression[] = [];
  const shebang = source.startsWith("#!");
  const { directives, next } = parseDirectives(lines, Number(shebang), suppressions);
  const escape = !shebang && directives.get("escape")?.args === "`" ? "`" : "\\";

  const list: Instruction[] = [];
  let i = next;
  while (i < lines.length) {
    const line = i + 1;
    if (SKIPPED_RE.test(lines[i] ?? "")) {
      recordSuppression(suppressions, lines[i] ?? "", line);
      i += 1;
      continue;
    }
    let joined = "";
    for (let current = (lines[i] ?? "").trimEnd(); ; current = (lines[i] ?? "").trimEnd()) {
      i += 1;
      if (!continues(current, escape) || i >= lines.length) {
        joined = (joined + current).trim();
        break;
      }
      joined += current.slice(0, -1);
      while (i < lines.length && SKIPPED_RE.test(lines[i] ?? "")) {
        recordSuppression(suppressions, lines[i] ?? "", i + 1);
        i += 1;
      }
    }
    if (joined === "") {
      continue;
    }

    const keyword = (/^\S+/.exec(joined)?.[0] ?? "").toUpperCase();
    const args = joined.slice(keyword.length).trim();
    list.push({ line, keyword, args });

    if (keyword === "RUN" || keyword === "COPY" || keyword === "ADD") {
      i = skipHeredocs(lines, i, args, escape);
    }
  }
  return { directives, list, escape, suppressions };
}

// stageCommands reads an instruction of a stage into the commands the checks read.
function stageCommands(ins: Instruction, ws: readonly string[], escape: string): Command[] {
  const { line, keyword, args } = ins;
  if (keyword === "ARG") {
    return [{ kind: "arg", line, pairs: ws.map(pair) }];
  }
  if (keyword === "ENV") {
    const [first = ""] = ws;
    const pairs = first.includes("=")
      ? ws.map((w) => [pair(w)[0], pair(w)[1] ?? ""] as const)
      : [[first, args.slice(first.length).trim()] as const];
    return [{ kind: "env", line, pairs }];
  }
  if (keyword === "USER") {
    return [{ kind: "user", line, user: args }];
  }
  if (keyword === "COPY") {
    return flagValues(ws, "from", escape).map((from) => ({ kind: "from", line, from }));
  }
  if (keyword === "RUN") {
    return flagValues(ws, "mount", escape).flatMap((mount) =>
      csvFields(mount)
        .filter((f) => f.toLowerCase().startsWith("from="))
        .map((f) => ({ kind: "from", line, from: f.slice("from=".length) }) as const),
    );
  }
  return [];
}

// parseDockerfile reads the stages, global ARGs, inline suppressions and # syntax= image of a Dockerfile.
function parseDockerfile(file: string, text: string): Dockerfile {
  const { directives, list, escape, suppressions } = instructions(text);
  const syntax = directives.get("syntax");
  const df: Dockerfile = {
    file,
    escape,
    syntax: syntax && { image: syntax.args, line: syntax.line },
    stages: [],
    globals: new Map(),
    globalArgs: [],
    suppressions,
  };

  for (const ins of list) {
    const ws = words(ins.args, escape);
    const stage = df.stages.at(-1);
    if (ins.keyword === "FROM") {
      const [base = "", as = "", name = ""] = ws.filter((w) => !w.startsWith("--"));
      df.stages.push({ name: as.toLowerCase() === "as" ? name : "", base, line: ins.line, commands: [] });
    } else if (stage) {
      stage.commands.push(...stageCommands(ins, ws, escape));
    } else if (ins.keyword === "ARG") {
      for (const [key, value] of ws.map(pair)) {
        if (key !== "") {
          df.globalArgs.push({ line: ins.line, key });
        }
        if (value !== undefined) {
          df.globals.set(key, expand(value, df.globals, escape));
        }
      }
    }
  }
  return df;
}

// evalStage returns the variables of stage i before its command n, and those that an ENV set, which
// the image keeps. As in BuildKit, the last one set in a stage wins, whether ARG or ENV, but each FROM
// sets the ENVs of the stages it builds on again, over their ARGs. One ENV line expands against the
// values from before it, and an ARG sees the ones before it on its line. An ARG's name is taken as
// written, quotes included.
function evalStage(df: Dockerfile, i: number, n?: number): { vars: Map<string, string>; envs: Map<string, string> } {
  const p = parent(df, i);
  const { vars, envs } =
    p >= 0 ? evalStage(df, p) : { vars: new Map<string, string>(), envs: new Map<string, string>() };
  for (const [key, value] of envs) {
    vars.set(key, value);
  }
  const commands = df.stages[i]?.commands ?? [];
  for (const cmd of n === undefined ? commands : commands.slice(0, n)) {
    if (cmd.kind === "arg") {
      for (const [key, value] of cmd.pairs) {
        const global = df.globals.get(key);
        if (value !== undefined) {
          vars.set(key, expand(value, vars, df.escape));
        } else if (global !== undefined) {
          vars.set(key, global);
        }
      }
    } else if (cmd.kind === "env") {
      const before = new Map(vars);
      for (const [rawKey, rawValue] of cmd.pairs) {
        const [key, value] = [expand(rawKey, before, df.escape), expand(rawValue, before, df.escape)];
        vars.set(key, value);
        envs.set(key, value);
      }
    }
  }
  return { vars, envs };
}

function env(df: Dockerfile, i: number, n: number): Map<string, string> {
  return evalStage(df, i, n).vars;
}

// stageIndex returns the stage a FROM or --from names among the first `before` stages, by its
// name or its index, or -1.
function stageIndex(df: Dockerfile, name: string, before: number): number {
  if (/^\d+$/.test(name)) {
    return Number(name) < before ? Number(name) : -1;
  }
  const lower = name.toLowerCase();
  return df.stages.slice(0, before).findIndex((s) => s.name !== "" && s.name.toLowerCase() === lower);
}

function parent(df: Dockerfile, i: number): number {
  return stageIndex(df, expand(df.stages[i]?.base ?? "", df.globals, df.escape), i);
}

// lastOf returns what pick finds in the last command of a stage, or of the stages it builds on,
// where it finds anything, with the variables set before that command.
function lastOf<T>(
  df: Dockerfile,
  stage: number,
  pick: (cmd: Command, vars: () => ReadonlyMap<string, string>) => T | undefined,
): { found: T; line: number; vars: Map<string, string> } | undefined {
  for (let i = stage; i >= 0; i = parent(df, i)) {
    const commands = df.stages[i]?.commands ?? [];
    for (let n = commands.length - 1; n >= 0; n -= 1) {
      const cmd = commands[n];
      const found = cmd && pick(cmd, () => env(df, i, n));
      if (cmd && found !== undefined) {
        return { found, line: cmd.line, vars: env(df, i, n) };
      }
    }
  }
  return undefined;
}

// nonRoot reports whether a USER value names a numeric user other than root; the group may be any.
function nonRoot(user: string): boolean {
  const uid = user.split(":")[0] ?? "";
  return /^\d+$/.test(uid) && Number(uid) > 0 && Number(uid) <= 0xffffffff;
}

function imageFindings(df: Dockerfile): Finding[] {
  const out: Finding[] = [];
  const check = (ref: string, line: number): void => {
    if (ref !== "" && ref.toLowerCase() !== "scratch" && !pinned(ref)) {
      out.push(finding(df.file, line, "pinned-image", ref));
    }
  };

  if (df.syntax) {
    check(df.syntax.image, df.syntax.line);
  }
  df.stages.forEach((stage, i) => {
    const base = expand(stage.base, df.globals, df.escape);
    if (stageIndex(df, base, i) < 0) {
      check(base, stage.line);
    }
    stage.commands.forEach((cmd, n) => {
      const from = cmd.kind === "from" ? expand(cmd.from, env(df, i, n), df.escape) : "";
      if (from !== "" && from !== "context" && stageIndex(df, from, df.stages.length) < 0) {
        check(from, cmd.line);
      }
    });
  });
  return out;
}

// deployedFindings checks the user and timezone of the stages a build deploys: the last, and
// those targets name.
function deployedFindings(df: Dockerfile, targets: readonly string[]): Finding[] {
  const out: Finding[] = [];
  const last = df.stages.length - 1;
  const deployed = last < 0 ? [] : [last];
  for (const target of targets) {
    const i = df.stages.findIndex((s) => s.name !== "" && s.name.toLowerCase() === target.toLowerCase());
    if (i < 0) {
      out.push(finding(df.file, 1, "final-user", `no stage named ${target} to deploy`));
    } else if (!deployed.includes(i)) {
      deployed.push(i);
    }
  }

  for (const i of deployed) {
    const what = i === last ? "the final stage" : `stage ${df.stages[i]?.name ?? ""}`;

    const user = lastOf(df, i, (cmd) => (cmd.kind === "user" ? cmd.user : undefined));
    if (user === undefined) {
      out.push(finding(df.file, df.stages[i]?.line ?? 1, "final-user", `${what} sets no USER`));
    } else if (!nonRoot(expand(user.found, user.vars, df.escape))) {
      out.push(finding(df.file, user.line, "final-user", `${what} runs as USER ${user.found}`));
    }

    const tz = lastOf(df, i, (cmd, vars) =>
      cmd.kind === "env" ? cmd.pairs.findLast(([key]) => expand(key, vars(), df.escape) === "TZ")?.[1] : undefined,
    );
    const zone = tz && expand(tz.found, tz.vars, df.escape).trim();
    // An empty TZ is UTC. That of a build argument with no default is what each build says.
    const isGiven = zone === "" && tz?.found.includes("$");
    if (tz && (isGiven || (zone && !UTC_ZONES.has(zone.replace(/^:/, "").toUpperCase())))) {
      out.push(finding(df.file, tz.line, "utc-timezone", `${what} sets ENV TZ=${isGiven ? tz.found : zone}`));
    }
  }
  return out;
}

function isSecretKey(key: string): boolean {
  return SECRET_KEY_RE.test(key) && !NON_SECRET_KEY_RE.test(key);
}

function secretFindings(df: Dockerfile): Finding[] {
  const out: Finding[] = [];
  const check = (
    kind: string,
    [raw, value]: readonly [string, string | undefined],
    line: number,
    vars: ReadonlyMap<string, string>,
  ): void => {
    const key = expand(raw, vars, df.escape);
    // What an ENV says is its value. An ARG only says its default: a build can give it a real token.
    const literal = value?.replace(/^(["'])(.*)\1$/, "$2") ?? "?";
    const isHarmless = kind === "ENV" && /^(?:true|false)?$/i.test(literal);
    if (isSecretKey(key) && !isHarmless) {
      out.push(finding(df.file, line, "secret-arg-env", `${kind} ${key}`));
    }
  };
  for (const { line, key } of df.globalArgs) {
    check("ARG", [key, undefined], line, df.globals);
  }
  df.stages.forEach((stage, i) => {
    stage.commands.forEach((cmd, n) => {
      if (cmd.kind === "arg" || cmd.kind === "env") {
        const vars = env(df, i, n);
        for (const entry of cmd.pairs) {
          check(cmd.kind.toUpperCase(), entry, cmd.line, vars);
        }
      }
    });
  });
  return out;
}

function suppressionFindings(df: Dockerfile): Finding[] {
  return df.suppressions.map((s) => finding(df.file, s.line, "inline-suppression", s.text));
}

// matchSegment matches a single path segment against a glob segment with `*` and `?`.
function matchSegment(pat: string, seg: string): boolean {
  let pi = 0;
  let si = 0;
  let starPi = -1;
  let starSi = 0;
  while (si < seg.length) {
    if (pi < pat.length && (pat.charAt(pi) === "?" || pat.charAt(pi) === seg.charAt(si))) {
      pi += 1;
      si += 1;
    } else if (pi < pat.length && pat.charAt(pi) === "*") {
      starPi = pi;
      starSi = si;
      pi += 1;
    } else if (starPi >= 0) {
      pi = starPi + 1;
      starSi += 1;
      si = starSi;
    } else {
      return false;
    }
  }
  while (pi < pat.length && pat.charAt(pi) === "*") {
    pi += 1;
  }
  return pi === pat.length;
}

// matchSegments reports whether a .dockerignore pattern matches target or a parent directory of it.
function matchSegments(pat: readonly string[], target: readonly string[], pi = 0, ti = 0): boolean {
  if (pi === pat.length) {
    return true;
  }
  if (pat[pi] === "**") {
    return matchSegments(pat, target, pi + 1, ti) || (ti < target.length && matchSegments(pat, target, pi, ti + 1));
  }
  if (ti === target.length) {
    return false;
  }
  return matchSegment(pat[pi] ?? "", target[ti] ?? "") && matchSegments(pat, target, pi + 1, ti + 1);
}

// missingDockerignoreEntries checks that a .dockerignore excludes both .git and .env (including via `*` allowlist).
function missingDockerignoreEntries(ignorePath: string): string[] {
  const source = readFileSync(ignorePath, "utf8").replace(/^\uFEFF/, "");
  const rules: { readonly negate: boolean; readonly segments: readonly string[] }[] = [];
  for (const raw of source.split(/\r?\n/)) {
    if (raw.startsWith("#")) {
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed === "") {
      continue;
    }
    const negate = trimmed.startsWith("!");
    const body = (negate ? trimmed.slice(1) : trimmed).trim();
    const segments = body
      .split("/")
      .filter((s) => s !== "" && s !== ".")
      .filter((s, idx, arr) => s !== "**" || arr[idx - 1] !== "**");
    if (segments.length > 0) {
      rules.push({ negate, segments });
    }
  }
  const excluded = (target: readonly string[]): boolean => {
    let ignored = false;
    for (const rule of rules) {
      if (matchSegments(rule.segments, target)) {
        ignored = !rule.negate;
      }
    }
    return ignored;
  };
  const missing: string[] = [];
  if (!excluded([".git", "HEAD"]) || !excluded([".git", "config"])) {
    missing.push(".git");
  }
  if (!excluded([".env"])) {
    missing.push(".env");
  }
  return missing;
}

function isInside(top: string, dir: string): boolean {
  const rel = relative(top, dir);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function displayPath(top: string, path: string): string {
  return isInside(top, path) ? relative(top, path) || basename(path) : path;
}

// What is fixed once is reported once: the ignore file, or the folder that has none.
const reportedIgnores = new Set<string>();

function once(place: string, found: Finding): Finding[] {
  if (reportedIgnores.has(place)) {
    return [];
  }
  reportedIgnores.add(place);
  return [found];
}

// ignoreFileFindings reports a Dockerfile with no <Dockerfile>.dockerignore beside it and no
// .dockerignore in its folder or one above (bounded at the current working directory), or one
// that does not exclude .git and .env.
function ignoreFileFindings(file: string): Finding[] {
  const top = resolve(".");
  let found: string | undefined;
  if (existsSync(`${file}.dockerignore`)) {
    found = resolve(`${file}.dockerignore`);
  } else {
    const start = resolve(dirname(file));
    const bounded = isInside(top, start);
    for (let dir = start; ; dir = dirname(dir)) {
      const candidate = join(dir, ".dockerignore");
      if (existsSync(candidate)) {
        found = candidate;
        break;
      }
      if (!bounded || dir === top || dir === dirname(dir)) {
        break;
      }
    }
  }
  if (found === undefined) {
    return once(resolve(dirname(file)), finding(file, 1, "dockerignore", "no .dockerignore for its build"));
  }
  const missing = missingDockerignoreEntries(found);
  if (missing.length > 0) {
    return once(
      found,
      finding(file, 1, "dockerignore", `${displayPath(top, found)} does not exclude ${missing.join(" and ")}`),
    );
  }
  return [];
}

function checkDockerfile(file: string, targets: readonly string[]): Finding[] {
  const df = parseDockerfile(file, readFileSync(file, "utf8"));
  return [
    ...suppressionFindings(df),
    ...secretFindings(df),
    ...imageFindings(df),
    ...deployedFindings(df, targets),
    ...ignoreFileFindings(file),
  ];
}

// --- Compose files ---

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

// keyLine returns the line of a service's key in a Compose file's text, else of the service,
// else 1.
function keyLine(lines: readonly string[], service: string, key: string): number {
  const top = lines.findIndex((l) => /^services\s*:/.test(l));
  if (top < 0) {
    return 1;
  }
  let serviceIndent = -1;
  let serviceLine = 0;
  let keyIndent = -1;
  for (const [i, l] of lines.entries()) {
    const m = i > top ? KEY_RE.exec(l) : null;
    const indent = m?.[1]?.length ?? -1;
    if (m === null) {
      continue;
    }
    if (indent === 0 || (serviceLine > 0 && indent <= serviceIndent)) {
      break;
    }
    if (serviceLine === 0) {
      serviceIndent = serviceIndent < 0 ? indent : serviceIndent;
      serviceLine = m[2] === service && indent === serviceIndent ? i + 1 : 0;
    } else {
      keyIndent = keyIndent < 0 ? indent : keyIndent;
      if (indent === keyIndent && m[2] === key) {
        return i + 1;
      }
    }
  }
  return serviceLine || 1;
}

// With --no-interpolate, a variable in one mapping can leave the other short
// mappings as strings. Read [host:][published:]target[/protocol] from the right
// so that IPv6 addresses stay intact, with each ${...} masked: its default or
// error text can hold a colon or a slash. Only the container port identifies the service.
function publicDatabasePort(port: unknown): number | undefined {
  let host = text(field(port, "host_ip"));
  let target = String(field(port, "target"));
  if (typeof port === "string") {
    const parts = port.replaceAll(VARIABLE_RE, "$").split("/");
    const fields = (parts[0] ?? "").split(":");
    host = fields.slice(0, -2).join(":");
    target = fields.at(-1) ?? "";
  }
  if (host !== "" && host !== "0.0.0.0" && host !== "::" && host !== "[::]") {
    return undefined;
  }
  const [start, end = start] = target.split("-").map(Number);
  return DATABASE_PORTS.find((p) => start !== undefined && end !== undefined && p >= start && p <= end);
}

// composePath cleans an absolute path of a Compose file, also as the default of a variable, so that
// //var/run and /var/./run read as /var/run.
function composePath(raw: string): string {
  return raw.replace(
    /^(\$\{\w+:?-)?(\/[^}]*)/,
    (_, open: string | undefined, path: string) => `${open ?? ""}${posix.normalize(path)}`,
  );
}

function isSocketMount(source: string, target: string): boolean {
  const path = composePath(source);
  return SOCKET_PATH_RE.test(path) || SOCKET_DIR_RE.test(path) || SOCKET_TARGET_RE.test(composePath(target));
}

// socketMountFindings reports what gives a service the container engine's socket.
function socketMountFindings(
  s: unknown,
  config: unknown,
  at: (key: string, rule: Rule, what: string) => Finding,
): Finding[] {
  const out: Finding[] = [];
  const volumes = field(config, "volumes");
  for (const v of list(field(s, "volumes"))) {
    const [from, target] = [text(field(v, "source")), text(field(v, "target"))];
    // Compose 2.38, which GitHub's runners have, cuts "${VAR:-/path}:/target" at the first colon.
    const source = /\$\{[^}]*$/.test(from) ? `${from}:${target}` : from;
    const path = text(field(field(field(volumes, source), "driver_opts"), "device")) || source;
    // A monitor reads the host's disks through / mounted read-only.
    const writableRoot = composePath(path) === "/" && field(v, "read_only") !== true;
    if (isSocketMount(path, target) || writableRoot) {
      out.push(at("volumes", "compose-docker-socket", `mounts ${path}`));
    }
  }
  for (const kind of ["configs", "secrets"] as const) {
    for (const entry of list(field(s, kind))) {
      const file = text(field(field(field(config, kind), text(field(entry, "source"))), "file"));
      if (isSocketMount(file, text(field(entry, "target")))) {
        out.push(at(kind, "compose-docker-socket", `mounts ${file}`));
      }
    }
  }
  if (field(s, "use_api_socket") === true) {
    out.push(at("use_api_socket", "compose-docker-socket", "use_api_socket: true"));
  }
  return out;
}

// serviceFindings checks what a service's settings give it of the host's powers and isolation,
// where its image comes from, and the user it sets over the one of the Dockerfile it builds.
function serviceFindings(
  s: unknown,
  config: unknown,
  at: (key: string, rule: Rule, what: string) => Finding,
): Finding[] {
  const out: Finding[] = [];
  if (field(s, "privileged") === true) {
    out.push(at("privileged", "compose-privileged", "privileged: true"));
  }
  for (const hook of ["post_start", "pre_stop"]) {
    if (list(field(s, hook)).some((h) => field(h, "privileged") === true)) {
      out.push(at(hook, "compose-privileged", `a privileged ${hook} hook`));
    }
  }
  for (const cap of list(field(s, "cap_add")).map(text)) {
    if (PRIVILEGED_CAP_RE.test(cap)) {
      out.push(at("cap_add", "compose-privileged", `cap_add: ${cap}`));
    }
  }
  for (const port of list(field(s, "ports"))) {
    const target = publicDatabasePort(port);
    if (target !== undefined) {
      out.push(at("ports", "compose-database-port", `publishes port ${String(target)} on all interfaces`));
    }
  }
  for (const opt of list(field(s, "security_opt")).map(text)) {
    if (UNCONFINED_RE.test(opt.toLowerCase())) {
      out.push(at("security_opt", "compose-unconfined", `security_opt: ${opt}`));
    }
  }
  out.push(...socketMountFindings(s, config, at));
  for (const key of HOST_KEYS) {
    if (field(s, key) === "host") {
      out.push(at(key, "compose-host-namespace", `${key}: host`));
    }
  }

  const image = text(field(s, "image"));
  // A variable in the image is the deployer's to pin.
  if (field(s, "build") === undefined && image !== "" && !image.includes("$") && !pinned(image)) {
    out.push(at("image", "compose-pinned-image", `image ${image}`));
  }
  const user = text(field(s, "user"));
  if (field(s, "build") !== undefined && ROOT_USER_RE.test(user)) {
    out.push(at("user", "final-user", `user: ${user}`));
  }
  if (text(field(field(s, "build"), "dockerfile_inline")) !== "") {
    out.push(at("build", "compose-inline-dockerfile", "dockerfile_inline"));
  }
  return out;
}

// checkCompose checks a Compose file as `docker compose config` resolves it, and returns the
// Dockerfiles its services build in the repository, with the stage each deploys.
function checkCompose(file: string): { findings: Finding[]; builds: Map<string, string[]> } {
  const findings: Finding[] = [];
  const builds = new Map<string, string[]>();
  const res = spawnSync(
    "docker",
    ["compose", "-f", file, "config", "--format", "json", "--no-interpolate"],
    // PWD names the folder as process.cwd() does, so the paths docker resolves are under it.
    { encoding: "utf8", env: { ...process.env, PWD: process.cwd() } },
  );
  if (res.error) {
    return usage(`run docker compose: ${res.error.message}`);
  }
  if (res.status !== 0) {
    const what = res.stderr.trim().replaceAll(`${process.cwd()}/`, "").replaceAll("\n", " ");
    return { findings: [finding(file, 1, "compose-schema", what)], builds };
  }

  let config: unknown;
  try {
    config = JSON.parse(res.stdout);
  } catch (error) {
    return usage(`read docker compose config: ${String(error)}`);
  }

  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  const top = process.cwd();
  const services = field(config, "services");
  for (const name of Object.keys(typeof services === "object" && services !== null ? services : {}).toSorted()) {
    const s = field(services, name);
    const at = (key: string, rule: Rule, what: string): Finding =>
      finding(file, keyLine(lines, name, key), rule, `service ${name}: ${what}`);
    findings.push(...serviceFindings(s, config, at));

    // A build from a Git URL or a folder outside the repository has nothing here to read.
    const build = field(s, "build");
    const context = text(field(build, "context"));
    if (!isAbsolute(context) || relative(top, context).startsWith("..")) {
      continue;
    }
    const inDockerfile = text(field(build, "dockerfile")) || "Dockerfile";
    const dockerfile = relative(top, isAbsolute(inDockerfile) ? inDockerfile : join(context, inDockerfile));
    if (text(field(build, "dockerfile_inline")) === "") {
      builds.set(dockerfile, [...(builds.get(dockerfile) ?? []), text(field(build, "target"))]);
    }
    const ignoreFile = existsSync(`${dockerfile}.dockerignore`)
      ? resolve(`${dockerfile}.dockerignore`)
      : existsSync(join(context, ".dockerignore"))
        ? join(context, ".dockerignore")
        : undefined;
    if (ignoreFile === undefined) {
      findings.push(
        ...once(
          resolve(context),
          at("build", "dockerignore", `no .dockerignore in its build context ${relative(top, context) || "."}`),
        ),
      );
    } else {
      const missing = missingDockerignoreEntries(ignoreFile);
      if (missing.length > 0) {
        findings.push(
          ...once(
            resolve(ignoreFile),
            at("build", "dockerignore", `${displayPath(top, ignoreFile)} does not exclude ${missing.join(" and ")}`),
          ),
        );
      }
    }
  }
  return { findings, builds };
}

// --- Image scans ---

// fixedVersions returns the versions that fix a vulnerability for a package in the package's own
// ecosystem, such as Debian:13, never those of another release.
function fixedVersions(vulnerability: unknown, name: string, ecosystem: string): string[] {
  const fixed = list(field(vulnerability, "affected"))
    .filter((a) => text(field(field(a, "package"), "name")) === name)
    .filter((a) => text(field(field(a, "package"), "ecosystem")) === ecosystem)
    .flatMap((a) => list(field(a, "ranges")))
    .flatMap((r) => list(field(r, "events")))
    .map((e) => text(field(e, "fixed")))
    .filter((f) => f !== "");
  return [...new Set(fixed)];
}

async function checkVulnerabilities(image: string): Promise<never> {
  let scan: unknown;
  try {
    scan = await json(process.stdin);
  } catch (error) {
    return usage(`read osv-scanner's JSON on standard input: ${String(error)}`);
  }

  const found = new Set<string>();
  for (const p of list(field(scan, "results")).flatMap((r) => list(field(r, "packages")))) {
    const pkg = field(p, "package");
    const [name = "", version = "", ecosystem = ""] = ["name", "version", "ecosystem"].map((k) => text(field(pkg, k)));
    for (const v of list(field(p, "vulnerabilities"))) {
      const fixed = fixedVersions(v, name, ecosystem);
      if (fixed.length > 0) {
        found.add(
          `${image}: ${text(field(v, "id"))}: ${name} ${version} (${ecosystem}) ` +
            `is fixed in ${fixed.join(", ")}: move the image to a release with the fix`,
        );
      }
    }
  }
  for (const line of found) {
    console.error(line);
  }
  return process.exit(found.size > 0 ? 1 : 0);
}

function usage(message: string): never {
  console.error(
    `error: ${message}\n` +
      "usage: node check-docker.ts [--target <stage>]... [file]...\n" +
      "       node check-docker.ts --vulnerabilities <image> < osv-scanner.json",
  );
  return process.exit(2);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "--vulnerabilities") {
    const image = args[1];
    if (args.length !== 2 || image === undefined) {
      usage("--vulnerabilities takes one image");
    }
    return checkVulnerabilities(image);
  }

  const targets: string[] = [];
  const files: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    const stage = args[i + 1];
    if (arg === "--target" && stage !== undefined) {
      targets.push(stage);
      i += 1;
    } else if (arg.startsWith("-")) {
      usage(`${arg} is no flag this script takes, or takes no value`);
    } else if (!existsSync(arg)) {
      usage(`file not found: ${arg}`);
    } else {
      files.push(normalize(arg));
    }
  }
  if (files.length === 0) {
    files.push(...DEFAULT_FILES.filter((f) => existsSync(f)));
  }
  if (files.length === 0) {
    usage(`no file to check: pass one, or run from the folder that holds ${DEFAULT_FILES.join(", ")}`);
  }

  const findings: Finding[] = [];
  const dockerfiles = new Map<string, string[]>();
  for (const file of files) {
    if (COMPOSE_NAME_RE.test(basename(file))) {
      const compose = checkCompose(file);
      findings.push(...compose.findings);
      for (const [dockerfile, stages] of compose.builds) {
        if (existsSync(dockerfile)) {
          dockerfiles.set(dockerfile, [...(dockerfiles.get(dockerfile) ?? []), ...stages.filter((s) => s !== "")]);
        }
      }
    } else {
      dockerfiles.set(file, [...(dockerfiles.get(file) ?? []), ...targets]);
    }
  }
  for (const [file, stages] of dockerfiles) {
    findings.push(...checkDockerfile(file, [...new Set(stages)]));
  }

  if (findings.length > 0) {
    const sorted = findings.toSorted(
      (a, b) =>
        a.file.localeCompare(b.file) ||
        a.line - b.line ||
        a.rule.localeCompare(b.rule) ||
        a.message.localeCompare(b.message),
    );
    for (const f of sorted) {
      console.error(`${f.file}:${String(f.line)}: ${f.rule}: ${f.message}`);
    }
    process.exit(1);
  }

  console.log(`ok: ${String(new Set([...files, ...dockerfiles.keys()]).size)} files checked`);
}

await main();
