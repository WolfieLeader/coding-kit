#!/usr/bin/env node
// The Terraform kit's own checks of a repository's Terraform or OpenTofu code.
//
// Copy into your repository (for example scripts/check-terraform.ts) and run it from the
// repository's root with Node 26+ (no dependencies required):
//   node scripts/check-terraform.ts --engine=tofu
//   node scripts/check-terraform.ts --engine=terraform --platforms=linux_amd64,darwin_arm64
//
// --engine names the project's one engine, tofu or terraform: its lock files hold providers from
// that engine's registry. --platforms lists the platforms whose h1: checksum each provider of a lock
// file holds (default linux_amd64,linux_arm64,darwin_arm64).
//
// It reads the files git tracks (git ls-files), leaving out those under a testdata folder, prints
// each finding as `file:line: check: message`, and exits 1 when it finds any (2 on a usage error).
// A root module is a directory whose configuration has a backend or cloud block.
//   lock-file           A root module that uses a provider or a module has a tracked
//                       .terraform.lock.hcl, whose providers come from the engine's registry and
//                       hold an h1: checksum for each platform.
//   state-locking       A directory with a provider block has a backend or cloud block, unless a module
//                       call names it or it is under an examples or test folder. No local or inmem
//                       backend; s3 sets use_lockfile = true (or, for OpenTofu, dynamodb_table, which
//                       Terraform deprecated), http lock_address, oss tablestore_table (a partial
//                       backend block passes when every *.tfbackend file beside it does); consul
//                       does not set lock = false.
//   module-source-pin   A git or Mercurial module source pins ?ref= (or ?rev=) to a full commit ID,
//                       and an oci:// one ?digest= to a sha256 digest. An https://….git address has
//                       git:: in front of it, without which no engine reads its ref.
//   literal-pins        Module source and version, provider requirements and required_version
//                       are literals: no variable, local or function call.
//   secret-variables    A sensitive or ephemeral variable has no default, and a variable named
//                       like a secret (password, token, api_key, ...) is sensitive or ephemeral.
//                       A bool holds no secret, and null and an empty default give none away.
//   state-in-git        No state file, state backup, or file under .terraform/ is tracked.
//   inline-suppression  No tflint-ignore, trivy:ignore, tfsec:ignore, checkov:skip,
//                       bridgecrew:skip, cortex:skip or kics-scan comment.
//   tofu-files          No .tofu, .tofu.json, .tofutest.hcl or .tofutest.json file: TFLint does
//                       not read them.
// To turn a check off, remove it from CHECKS in your copy and say why beside it.
//
// It reads HCL with its own small reader: comments, quoted strings with their escapes and ${...}
// interpolation, and heredocs are read as such, so text in a comment or a string never reads as
// code, and a suppression in a string or a heredoc is not a comment. It does not check syntax:
// fmt and validate report a file the engine cannot read. A value is a literal when it is a
// string with no interpolation, a number, true, false, null, or a list or object of them; it
// evaluates nothing. Archive module sources (HTTP, S3, GCS) are not checked for pins, and the h1:
// count shows how many platforms a lock file covers, not which. It reads only tracked files, so
// git add a new one first. It does not run the engine's validate, which needs init's providers:
// the kit's quick start runs it beside this script.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path/posix";
import process from "node:process";

type Check =
  | "lock-file"
  | "state-locking"
  | "module-source-pin"
  | "literal-pins"
  | "secret-variables"
  | "state-in-git"
  | "inline-suppression"
  | "tofu-files";

const CHECKS: readonly Check[] = [
  "lock-file",
  "state-locking",
  "module-source-pin",
  "literal-pins",
  "secret-variables",
  "state-in-git",
  "inline-suppression",
  "tofu-files",
];

// The registry each engine installs providers from, by its binary.
const REGISTRIES: Readonly<Record<string, string>> = {
  tofu: "registry.opentofu.org",
  terraform: "registry.terraform.io",
};

const DEFAULT_PLATFORMS = ["linux_amd64", "linux_arm64", "darwin_arm64"];

const LOCK_FILE = ".terraform.lock.hcl";
const COMMIT_ID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
// The folders that hold a module's examples and tests, which keep no state.
const TRIAL_DIR_RE = /(?:^|\/)(?:examples?|tests?)(?:\/|$)/;
const PLATFORM_RE = /^[a-z0-9]+_[a-z0-9]+$/;
const SECRET_NAME_RE =
  /(?:^|_)(?:password|passwd|secret|token|api_key|apikey|private_key|access_key|secret_key|client_secret)$/;
// The comments that turn a scanner's finding off in place: TFLint's, Trivy's (and tfsec's before
// it), Checkov's (checkov:, bridgecrew: and cortex:skip) and KICS's.
const SUPPRESSION_RE =
  /tflint-ignore(?:-file)?\b|trivy:ignore|tfsec:ignore|checkov:skip|bridgecrew:skip|cortex:skip|kics-scan\b/i;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_-]*/y;
const NUMBER_RE = /[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const HEREDOC_RE = /<<-?([A-Za-z_][A-Za-z0-9_-]*)\r?\n/y;
const INTERPOLATION_RE = /(?:^|[^$])\$\{|(?:^|[^%])%\{/;
const OPERATORS = ["==", "!=", "<=", ">=", "=>", "&&", "||", "..."];
const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\" };
// The source prefixes go-getter reads as a git or Mercurial repository: a forced getter, the
// GitHub and Bitbucket shorthands, and an SSH address.
const VCS_PREFIXES = ["git::", "hg::", "github.com/", "bitbucket.org/", "git@"];
// A repository's web address, with its subdirectory and query. The engines get it over HTTP, and not
// with git, so they read no ref in it (go-getter v1.8.10: detect.go:52-56, get_http.go).
const BARE_GIT_RE = /^https?:\/\/[^?]+\.git\/?(?:\/\/|\?|$)/i;
// The backends that lock state only when one setting says so, and that setting.
const LOCK_SETTINGS: Readonly<Record<string, string>> = {
  s3: "use_lockfile",
  http: "lock_address",
  oss: "tablestore_table",
};
// The labels of each block type the checks read; a JSON configuration needs them to tell a block
// from an attribute.
const BLOCK_LABELS: Readonly<Record<string, number>> = {
  terraform: 0,
  required_providers: 0,
  backend: 1,
  cloud: 0,
  module: 1,
  variable: 1,
  provider: 1,
  resource: 2,
  data: 2,
  ephemeral: 2,
};

type Finding = {
  readonly file: string;
  readonly line: number;
  readonly check: Check;
  readonly message: string;
};

type Token = {
  readonly kind: "comment" | "newline" | "string" | "ident" | "number" | "punct";
  readonly line: number;
  // A string's value with its escapes read, a comment's text, or the token itself.
  readonly text: string;
  // A string that interpolates: its value is not known.
  readonly template: boolean;
};

// What a literal holds: a string, a bool, null, or a list's strings; undefined for anything else.
type Value = string | boolean | null | readonly string[] | undefined;

type Expr = {
  readonly line: number;
  readonly literal: boolean;
  readonly value: Value;
  // Its tokens as written, less the blanks and the quotes: bool, or {}.
  readonly text: string;
};

type Body = {
  readonly attrs: Map<string, Expr>;
  readonly blocks: Block[];
};

type Block = {
  readonly type: string;
  readonly labels: readonly string[];
  readonly line: number;
  readonly body: Body;
};

type Dir = {
  backend: string;
  backendFile: string;
  backendLine: number;
  backendAttrs: Map<string, Expr>;
  needsProviders: boolean;
  // The first provider block, as the file and the line it is on.
  provider: readonly [string, number] | undefined;
  // The local directories its module calls name.
  readonly calls: string[];
};

// lex splits HCL's native syntax into tokens.
function lex(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const push = (kind: Token["kind"], text: string, at = line, template = false): void => {
    tokens.push({ kind, line: at, text, template });
  };

  // readQuoted reads a quoted string from just past its opening quote to just past its closing
  // one, and returns its value, or undefined when it interpolates.
  const readQuoted = (): string | undefined => {
    let value = "";
    let template = false;
    while (i < src.length) {
      const c = src[i] ?? "";
      const next = src[i + 1] ?? "";
      if (c === '"') {
        i += 1;
        break;
      }
      // A quoted string ends at its line; the engine reports one left open.
      if (c === "\n") {
        break;
      }
      if (c === "\\") {
        value += ESCAPES[next] ?? c + next;
        i += 2;
      } else if ((c === "$" || c === "%") && next === c && src[i + 2] === "{") {
        value += `${c}{`;
        i += 3;
      } else if ((c === "$" || c === "%") && next === "{") {
        template = true;
        i += 2;
        skipInterpolation();
      } else {
        value += c;
        i += 1;
      }
    }
    return template ? undefined : value;
  };

  // skipInterpolation moves past the } that closes an interpolation, past the strings in it.
  const skipInterpolation = (): void => {
    let depth = 1;
    while (i < src.length && depth > 0) {
      const c = src[i];
      i += 1;
      if (c === '"') {
        readQuoted();
      } else if (c === "{") {
        depth += 1;
      } else if (c === "}") {
        depth -= 1;
      } else if (c === "\n") {
        line += 1;
      }
    }
  };

  while (i < src.length) {
    const c = src[i] ?? "";
    if (c === "\n") {
      push("newline", "");
      line += 1;
      i += 1;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      i += 1;
      continue;
    }
    if (c === "#" || src.startsWith("//", i)) {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      push("comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (src.startsWith("/*", i)) {
      const close = src.indexOf("*/", i + 2);
      const stop = close < 0 ? src.length : close + 2;
      const text = src.slice(i, stop);
      push("comment", text);
      line += text.split("\n").length - 1;
      i = stop;
      continue;
    }
    if (c === '"') {
      const at = line;
      i += 1;
      const value = readQuoted();
      push("string", value ?? "", at, value === undefined);
      continue;
    }
    HEREDOC_RE.lastIndex = i;
    const heredoc = HEREDOC_RE.exec(src);
    if (heredoc) {
      const at = line;
      const marker = heredoc[1] ?? "";
      let content = "";
      i = HEREDOC_RE.lastIndex;
      line += 1;
      // The line that closes the heredoc keeps its newline: it ends the attribute.
      while (i < src.length) {
        const end = src.indexOf("\n", i);
        const stop = end < 0 ? src.length : end;
        const text = src.slice(i, stop);
        if (text.trim() === marker) {
          i = stop;
          break;
        }
        content += `${text}\n`;
        i = stop + 1;
        line += 1;
      }
      const template = INTERPOLATION_RE.test(content);
      push("string", template ? "" : content, at, template);
      continue;
    }
    IDENT_RE.lastIndex = i;
    const ident = IDENT_RE.exec(src);
    if (ident) {
      push("ident", ident[0]);
      i = IDENT_RE.lastIndex;
      continue;
    }
    NUMBER_RE.lastIndex = i;
    const number = NUMBER_RE.exec(src);
    if (number) {
      push("number", number[0]);
      i = NUMBER_RE.lastIndex;
      continue;
    }
    const operator = OPERATORS.find((op) => src.startsWith(op, i)) ?? c;
    push("punct", operator);
    i += operator.length;
  }
  return tokens;
}

function isPunct(token: Token | undefined, text: string): boolean {
  return token?.kind === "punct" && token.text === text;
}

// readExpr reads the expression that starts at tokens[start], up to the end of its line or the }
// that closes the block it is in, and returns it with the index past it.
function readExpr(tokens: readonly Token[], start: number, line: number): [Expr, number] {
  let depth = 0;
  let end = start;
  for (; end < tokens.length; end += 1) {
    const t = tokens[end];
    if (t === undefined || (depth === 0 && (t.kind === "newline" || isPunct(t, "}")))) {
      break;
    }
    if (t.kind === "punct" && "([{".includes(t.text)) {
      depth += 1;
    } else if (t.kind === "punct" && ")]}".includes(t.text)) {
      depth -= 1;
    }
  }
  const range = tokens.slice(start, end).filter((t) => t.kind !== "newline");
  // A name is a reference or a function call, unless it is a keyword or an object's key.
  const literal = range.every(
    (t, k) =>
      !t.template &&
      (t.kind !== "ident" ||
        ["true", "false", "null"].includes(t.text) ||
        isPunct(range[k + 1], "=") ||
        isPunct(range[k + 1], ":")),
  );
  const text = range.map((t) => t.text).join("");
  return [{ line: range[0]?.line ?? line, literal, value: literal ? valueOf(range) : undefined, text }, end];
}

// valueOf reads a string, a bool, null, or a list of strings from a literal's tokens.
function valueOf(range: readonly Token[]): Value {
  const [first] = range;
  if (range.length === 1 && first !== undefined) {
    switch (first.kind) {
      case "string":
        return first.text;
      case "ident":
        return first.text === "null" ? null : first.text === "true";
      default:
        return undefined;
    }
  }
  if (isPunct(first, "[") && isPunct(range.at(-1), "]")) {
    return range.filter((t) => t.kind === "string").map((t) => t.text);
  }
  return undefined;
}

// parseBody reads the attributes and blocks of a body from tokens[start], up to the } that closes
// it, and returns it with the index past that }.
function parseBody(tokens: readonly Token[], start: number): [Body, number] {
  const body: Body = { attrs: new Map(), blocks: [] };
  let p = start;
  while (p < tokens.length) {
    const t = tokens[p];
    if (t === undefined || isPunct(t, "}")) {
      return [body, p + 1];
    }
    if (t.kind === "newline") {
      p += 1;
      continue;
    }
    if (t.kind === "ident" && isPunct(tokens[p + 1], "=")) {
      const [expr, end] = readExpr(tokens, p + 2, t.line);
      body.attrs.set(t.text, expr);
      p = end;
      continue;
    }
    let q = p + 1;
    const labels: string[] = [];
    for (let label = tokens[q]; label?.kind === "string" || label?.kind === "ident"; label = tokens[q]) {
      labels.push(label.text);
      q += 1;
    }
    if (t.kind === "ident" && isPunct(tokens[q], "{")) {
      const [inner, end] = parseBody(tokens, q + 1);
      body.blocks.push({ type: t.text, labels, line: t.line, body: inner });
      p = end;
      continue;
    }
    // What the checks do not read: move on to the next line.
    p += 1;
    while (p < tokens.length && tokens[p]?.kind !== "newline") {
      p += 1;
    }
  }
  return [body, p];
}

function parseHCL(tokens: readonly Token[]): Body {
  const code = tokens.filter((t) => t.kind !== "comment");
  const body: Body = { attrs: new Map(), blocks: [] };
  // A } with no block open ends nothing: read on past it.
  for (let p = 0; p < code.length;) {
    const [part, end] = parseBody(code, p);
    for (const [name, expr] of part.attrs) {
      body.attrs.set(name, expr);
    }
    body.blocks.push(...part.blocks);
    p = end;
  }
  return body;
}

type JSONNode =
  | { readonly line: number; readonly kind: "object"; readonly entries: readonly (readonly [string, JSONNode])[] }
  | { readonly line: number; readonly kind: "array"; readonly items: readonly JSONNode[] }
  | { readonly line: number; readonly kind: "scalar"; readonly token: Token };

// parseJSON reads one JSON value from tokens[start] and returns it with the index past it.
function parseJSON(tokens: readonly Token[], start: number): [JSONNode, number] {
  const first = tokens[start];
  const line = first?.line ?? 1;
  if (first === undefined || !(isPunct(first, "{") || isPunct(first, "["))) {
    return [{ line, kind: "scalar", token: first ?? { kind: "punct", line, text: "", template: false } }, start + 1];
  }
  const object = isPunct(first, "{");
  const entries: [string, JSONNode][] = [];
  const items: JSONNode[] = [];
  let p = start + 1;
  while (p < tokens.length && !isPunct(tokens[p], object ? "}" : "]")) {
    if (isPunct(tokens[p], ",")) {
      p += 1;
    } else if (object) {
      const key = tokens[p]?.text ?? "";
      const [node, end] = parseJSON(tokens, p + 2);
      entries.push([key, node]);
      p = end;
    } else {
      const [node, end] = parseJSON(tokens, p);
      items.push(node);
      p = end;
    }
  }
  return [object ? { line, kind: "object", entries } : { line, kind: "array", items }, p + 1];
}

function jsonExpr(node: JSONNode): Expr {
  switch (node.kind) {
    case "scalar":
      return {
        line: node.line,
        literal: !node.token.template,
        value: node.token.template ? undefined : valueOf([node.token]),
        text: node.token.text,
      };
    case "array": {
      const items = node.items.map(jsonExpr);
      const strings = items.flatMap((e) => (typeof e.value === "string" ? [e.value] : []));
      return {
        line: node.line,
        literal: items.every((e) => e.literal),
        value: strings,
        text: items.length === 0 ? "[]" : "[...]",
      };
    }
    case "object": {
      const literal = node.entries.every(([, n]) => jsonExpr(n).literal);
      return { line: node.line, literal, value: undefined, text: node.entries.length === 0 ? "{}" : "{...}" };
    }
  }
}

// jsonBody reads an object of a JSON configuration as a body: a key that names a block type holds
// an object per label, then the block's body. Each of these may be a list of them.
function jsonBody(node: JSONNode): Body {
  const body: Body = { attrs: new Map(), blocks: [] };
  if (node.kind === "array") {
    for (const part of node.items.map(jsonBody)) {
      part.attrs.forEach((expr, name) => body.attrs.set(name, expr));
      body.blocks.push(...part.blocks);
    }
    return body;
  }
  for (const [key, value] of node.kind === "object" ? node.entries : []) {
    const labels = BLOCK_LABELS[key];
    if (labels === undefined || value.kind === "scalar") {
      body.attrs.set(key, jsonExpr(value));
      continue;
    }
    const descend = (n: JSONNode, found: readonly string[]): void => {
      if (n.kind === "array") {
        for (const item of n.items) {
          descend(item, found);
        }
      } else if (found.length < labels && n.kind === "object") {
        for (const [label, inner] of n.entries) {
          descend(inner, [...found, label]);
        }
      } else {
        body.blocks.push({ type: key, labels: found, line: n.line, body: jsonBody(n) });
      }
    };
    descend(value, []);
  }
  return body;
}

function parseJSONConfig(src: string): Body {
  const tokens = lex(src).filter((t) => t.kind !== "newline" && t.kind !== "comment");
  return jsonBody(parseJSON(tokens, 0)[0]);
}

type Add = (check: Check, file: string, line: number, message: string) => void;

// literal reports an expression that is not a literal, and whether it is one.
function literal(add: Add, file: string, expr: Expr, what: string): boolean {
  if (!expr.literal) {
    add(
      "literal-pins",
      file,
      expr.line,
      `${what} is not a literal: write the value itself, so the pin is in the code a review reads`,
    );
  }
  return expr.literal;
}

function moduleCall(add: Add, file: string, block: Block, dir: Dir): void {
  const name = block.labels[0] ?? "";
  const version = block.body.attrs.get("version");
  if (version) {
    literal(add, file, version, `the version of module ${name}`);
  }
  const source = block.body.attrs.get("source");
  if (!source || !literal(add, file, source, `the source of module ${name}`) || typeof source.value !== "string") {
    return;
  }
  const address = source.value;
  if (address.startsWith(".")) {
    dir.calls.push(join(dirname(file), address, "."));
    return;
  }
  const [where = "", query = ""] = address.split("?", 2);
  const params = new URLSearchParams(query);
  if (address.startsWith("oci://") && !DIGEST_RE.test(params.get("digest") ?? "")) {
    add(
      "module-source-pin",
      file,
      source.line,
      `module ${name} takes ${where} at tag ${params.get("tag") || "latest"}, which can move: ` +
        "pin the digest with ?digest=sha256:<64 hex characters>, and name the tag in a comment",
    );
  }
  if (BARE_GIT_RE.test(address)) {
    add(
      "module-source-pin",
      file,
      source.line,
      `module ${name} takes ${where} over HTTP, where a ref pins nothing: ` +
        "write git:: in front of it, and pin the full commit ID with ?ref=<40 hex characters>",
    );
  }
  if (!VCS_PREFIXES.some((prefix) => address.startsWith(prefix))) {
    return;
  }
  // Each getter reads its own parameter, and not the other's (go-getter v1.8.10: get_hg.go:59, get_git.go:71).
  const parameter = address.startsWith("hg::") ? "rev" : "ref";
  const ref = params.get(parameter) ?? "";
  if (!COMMIT_ID_RE.test(ref)) {
    add(
      "module-source-pin",
      file,
      source.line,
      `module ${name} takes ${where} at ${ref || "its default branch"}, which can move: ` +
        `pin the full commit ID with ?${parameter}=<40 hex characters>, and name the tag in a comment`,
    );
  }
}

function variable(add: Add, file: string, block: Block): void {
  const name = block.labels[0] ?? "";
  const { attrs } = block.body;
  const marked = attrs.get("sensitive")?.value === true || attrs.get("ephemeral")?.value === true;
  const def = attrs.get("default");
  if (attrs.get("type")?.text === "bool" || typeof def?.value === "boolean") {
    return;
  }
  if (marked && def && !(def.literal && ["null", "", "[]", "{}"].includes(def.text))) {
    add(
      "secret-variables",
      file,
      def.line,
      `variable ${name} holds a secret and has a default, which puts the secret in the code: remove the default and pass the value at plan time`,
    );
  }
  if (!marked && SECRET_NAME_RE.test(name.toLowerCase())) {
    add(
      "secret-variables",
      file,
      block.line,
      `variable ${name} is named like a secret and the plan prints its value: set sensitive = true, or ephemeral = true when no resource stores it`,
    );
  }
}

function backend(add: Add, file: string, block: Block, dir: Dir): void {
  const kind = block.labels[0] ?? "";
  dir.backend = kind;
  dir.backendFile = file;
  dir.backendLine = block.line;
  dir.backendAttrs = block.body.attrs;
  if (kind === "local" || kind === "inmem") {
    add(
      "state-locking",
      file,
      block.line,
      `backend ${kind} keeps state on one machine, where nobody else sees it or its lock: use a remote backend that locks`,
    );
  }
  const lock = block.body.attrs.get("lock");
  if (kind === "consul" && lock?.value === false) {
    add("state-locking", file, lock.line, "lock = false lets two applies write the same state: remove it");
  }
}

function terraformBlock(add: Add, file: string, body: Body, dir: Dir): void {
  const requiredVersion = body.attrs.get("required_version");
  if (requiredVersion) {
    literal(add, file, requiredVersion, "required_version");
  }
  for (const block of body.blocks) {
    if (block.type === "required_providers") {
      for (const [name, expr] of block.body.attrs) {
        dir.needsProviders = true;
        literal(add, file, expr, `the requirement of provider ${name}`);
      }
    } else if (block.type === "backend") {
      backend(add, file, block, dir);
    } else if (block.type === "cloud") {
      dir.backend = "cloud";
    }
  }
}

// configuration runs the checks of one configuration file's blocks, and adds what it finds about
// its directory to dir.
function configuration(add: Add, file: string, body: Body, dir: Dir): void {
  for (const block of body.blocks) {
    switch (block.type) {
      case "terraform":
        terraformBlock(add, file, block.body, dir);
        break;
      case "module":
        dir.needsProviders = true;
        moduleCall(add, file, block, dir);
        break;
      case "variable":
        variable(add, file, block);
        break;
      case "provider":
        dir.needsProviders = true;
        dir.provider ??= [file, block.line];
        break;
      case "resource":
      case "data":
      case "ephemeral":
        dir.needsProviders ||= !(block.labels[0] ?? "").startsWith("terraform_");
        break;
      default:
        break;
    }
  }
}

// pathChecks runs the checks a file's path alone decides.
function pathChecks(add: Add, file: string): void {
  const base = basename(file);
  if (dirname(file).split("/").includes(".terraform")) {
    add(
      "state-in-git",
      file,
      1,
      "a file of the engine's working folder .terraform is tracked: remove it from git and ignore .terraform/",
    );
  } else if (base.endsWith(".tfstate") || (base.includes(".tfstate.") && base.endsWith(".backup"))) {
    add(
      "state-in-git",
      file,
      1,
      "state is tracked, with every secret it holds: remove it from git and its history, rotate what it held, and keep state in a backend",
    );
  }
  if ([".tofu", ".tofu.json", ".tofutest.hcl", ".tofutest.json"].some((ext) => base.endsWith(ext))) {
    const renamed = base.replace(".tofutest.", ".tftest.").replace(".tofu", ".tf");
    add("tofu-files", file, 1, `OpenTofu reads this file and TFLint does not: rename it to ${renamed}`);
  }
}

function suppressions(add: Add, file: string, tokens: readonly Token[]): void {
  for (const t of tokens) {
    const m = t.kind === "comment" ? SUPPRESSION_RE.exec(t.text) : null;
    if (m) {
      add(
        "inline-suppression",
        file,
        t.line,
        `inline ${m[0]} comment hides a finding in the code: fix it, or turn the rule off in the project's configuration and say why there`,
      );
    }
  }
}

// A tracked file deleted from the working tree reads as empty.
function read(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

// lockFile checks a lock file's providers: from the engine's registry, with an h1: checksum for
// each platform.
function lockFile(add: Add, lock: string, engine: string, platforms: readonly string[]): void {
  for (const block of parseHCL(lex(read(lock))).blocks) {
    if (block.type !== "provider") {
      continue;
    }
    const address = block.labels[0] ?? "";
    const host = address.split("/")[0] ?? "";
    const other = Object.entries(REGISTRIES).find(([binary, r]) => binary !== engine && r === host);
    if (other) {
      add(
        "lock-file",
        lock,
        block.line,
        `${address} comes from ${other[0]}'s registry, and the project's engine is ${engine}: run ${engine} init -upgrade and commit the lock file it writes`,
      );
    }
    const hashes = block.body.attrs.get("hashes")?.value;
    const h1 = typeof hashes === "object" && hashes !== null ? hashes.filter((h) => h.startsWith("h1:")).length : 0;
    if (h1 < platforms.length) {
      add(
        "lock-file",
        lock,
        block.line,
        `${address} has ${String(h1)} h1: checksums and the project runs on ${String(platforms.length)} platforms, so init on another one fails: ` +
          `run ${engine} providers lock ${platforms.map((p) => `-platform=${p}`).join(" ")}`,
      );
    }
  }
}

// lockSettings checks that a backend that locks only when told to is told so in its block, or
// else in every *.tfbackend file beside it: init takes the rest of a partial block from one.
function lockSettings(add: Add, name: string, dir: Dir, files: readonly string[], engine: string): void {
  const setting = LOCK_SETTINGS[dir.backend];
  if (setting === undefined) {
    return;
  }
  const names = (expr: Expr | undefined): boolean => typeof expr?.value === "string" && expr.value !== "";
  const isS3 = dir.backend === "s3";
  const takesTable = isS3 && engine === "tofu";
  const locks = (attrs: ReadonlyMap<string, Expr>): boolean =>
    isS3
      ? attrs.get(setting)?.value === true || (takesTable && names(attrs.get("dynamodb_table")))
      : names(attrs.get(setting));
  if (locks(dir.backendAttrs)) {
    return;
  }
  const report = (file: string, line: number, attrs: ReadonlyMap<string, Expr>): void => {
    const hasTable = isS3 && [dir.backendAttrs, attrs].some((some) => names(some.get("dynamodb_table")));
    const problem = hasTable
      ? "locks state with dynamodb_table, which is deprecated in Terraform"
      : `locks state only when ${setting}${takesTable ? " or dynamodb_table" : ""} is set`;
    add("state-locking", file, line, `backend ${dir.backend} ${problem}: set ${isS3 ? "use_lockfile = true" : "it"}`);
  };
  const partials = files.filter((f) => dirname(f) === name && f.endsWith(".tfbackend"));
  for (const file of partials) {
    const { attrs } = parseHCL(lex(read(file)));
    if (!locks(attrs)) {
      report(file, 1, attrs);
    }
  }
  if (partials.length === 0) {
    report(dir.backendFile, dir.backendLine, dir.backendAttrs);
  }
}

function usage(message: string): never {
  console.error(`check-terraform: ${message}`);
  console.error("usage: node check-terraform.ts --engine=tofu|terraform [--platforms=os_arch,...]");
  process.exit(2);
}

function parseArgs(args: readonly string[]): { engine: string; platforms: readonly string[] } {
  let engine = "";
  let platforms = DEFAULT_PLATFORMS;
  for (const arg of args) {
    if (arg.startsWith("--engine=")) {
      engine = arg.slice("--engine=".length);
    } else if (arg.startsWith("--platforms=")) {
      platforms = arg.slice("--platforms=".length).split(",");
    } else {
      usage(`unknown argument ${arg}`);
    }
  }
  if (REGISTRIES[engine] === undefined) {
    usage(`--engine is ${JSON.stringify(engine)}, not tofu or terraform`);
  }
  const bad = platforms.find((p) => !PLATFORM_RE.test(p));
  if (bad !== undefined) {
    usage(`--platforms: ${JSON.stringify(bad)} is not an os_arch pair such as linux_amd64`);
  }
  return { engine, platforms };
}

function main(): void {
  const { engine, platforms } = parseArgs(process.argv.slice(2));
  const listed = spawnSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (listed.status !== 0) {
    usage(`git ls-files failed, so this is no git repository: ${listed.stderr.trim()}`);
  }
  const files = listed.stdout.split("\0").filter((f) => f !== "" && !dirname(f).split("/").includes("testdata"));

  const findings: Finding[] = [];
  const add: Add = (check, file, line, message) => {
    findings.push({ file, line, check, message });
  };
  const dirs = new Map<string, Dir>();
  let checked = 0;

  for (const file of files) {
    pathChecks(add, file);
    const json = file.endsWith(".tf.json");
    const config = json || file.endsWith(".tf");
    if (!config && !file.endsWith(".tfvars") && !file.endsWith(".tftest.hcl")) {
      continue;
    }
    checked += 1;
    const src = read(file);
    const tokens = json ? [] : lex(src);
    suppressions(add, file, tokens);
    if (config) {
      const dir = dirs.get(dirname(file)) ?? {
        backend: "",
        backendFile: "",
        backendLine: 0,
        backendAttrs: new Map<string, Expr>(),
        needsProviders: false,
        provider: undefined,
        calls: [],
      };
      dirs.set(dirname(file), dir);
      configuration(add, file, json ? parseJSONConfig(src) : parseHCL(tokens), dir);
    }
  }

  const called = new Set([...dirs.values()].flatMap((dir) => dir.calls));
  for (const [name, dir] of dirs) {
    if (dir.backend === "") {
      if (dir.provider !== undefined && !called.has(name) && !TRIAL_DIR_RE.test(name)) {
        add(
          "state-locking",
          ...dir.provider,
          `${name} configures a provider and no backend, so its state is a file on one machine, where nobody else sees it or its lock: ` +
            "add a remote backend that locks, or a cloud block",
        );
      }
      continue;
    }
    const lock = join(name, LOCK_FILE);
    if (files.includes(lock)) {
      lockFile(add, lock, engine, platforms);
    } else if (dir.needsProviders) {
      add(
        "lock-file",
        lock,
        1,
        `the root module ${name} has no tracked lock file: run init, then providers lock for each platform, and commit ${LOCK_FILE}`,
      );
    }
    lockSettings(add, name, dir, files, engine);
  }

  const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const reported = findings
    .filter((f) => CHECKS.includes(f.check))
    .toSorted((a, b) => order(a.file, b.file) || a.line - b.line || order(a.check, b.check));
  for (const f of reported) {
    console.error(`${f.file}:${String(f.line)}: ${f.check}: ${f.message}`);
  }
  if (reported.length > 0) {
    process.exit(1);
  }
  if (checked === 0) {
    console.error(".:1: no-input: no tracked Terraform files outside testdata");
    process.exit(1);
  }
  console.log(`ok: ${String(checked)} tracked Terraform files checked`);
}

main();
