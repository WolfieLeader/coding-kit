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
//                       bridgecrew:skip, cortex:skip or kics-scan comment. Checkov's three may stay
//                       with a reason of two words or more: checkov:skip=CKV_AWS_18:Holds the logs.
//   tofu-files          No .tofu, .tofu.json, .tofutest.hcl or .tofutest.json file: TFLint does
//                       not read them.
//   oidc-wildcard-sub   A role that trusts GitHub Actions (token.actions.githubusercontent.com), on
//                       AWS, Google Cloud or Azure, names the repository in the token's sub, or in its
//                       repository, repository_id or job_workflow_ref: no sub at all, repo:acme/* and
//                       repo:acme/api* let another repository in. So does a condition on Google Cloud
//                       with one side of an || that names no repository or owner.
//   public-database-port  No firewall rule of AWS, Google Cloud or Azure opens the port of a database
//                       or a message broker to every address, by itself or in a range, nor does the
//                       firewall of a managed database on Google Cloud or Azure let in half of the
//                       internet or more, or on Azure the services of every other customer.
//   public-bucket       No bucket is open to everyone: by a public ACL, by a public access block that
//                       leaves one of its settings off, by allUsers on Google Cloud, or by a public
//                       container on Azure. One passes when the same directory makes it
//                       a website.
// To turn a check off, remove it from CHECKS in your copy and say why beside it.
//
// It reads HCL with its own small reader: comments, quoted strings with their escapes and ${...}
// interpolation, and heredocs are read as such, so text in a comment or a string never reads as
// code, and a suppression in a string or a heredoc is not a comment. It does not check syntax:
// fmt and validate report a file the engine cannot read. A value is a literal when it is a
// string with no interpolation, a number, true, false, null, or a list or object of them; it
// evaluates nothing, so the last three checks pass over what a variable or a local holds. Archive module sources (HTTP, S3, GCS) are not checked for pins, and the h1:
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
  | "tofu-files"
  | "oidc-wildcard-sub"
  | "public-database-port"
  | "public-bucket";

const CHECKS: readonly Check[] = [
  "lock-file",
  "state-locking",
  "module-source-pin",
  "literal-pins",
  "secret-variables",
  "state-in-git",
  "inline-suppression",
  "tofu-files",
  "oidc-wildcard-sub",
  "public-database-port",
  "public-bucket",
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
// Checkov has a place for the reason (checkov/common/comment/enum.py). The other tools have none.
const CHECKOV_SKIP_RE = /(?:checkov|bridgecrew|cortex):skip= *[\w,-]+ *:([^\n]*)/gi;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_-]*/y;
const NUMBER_RE = /[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const HEREDOC_RE = /<<-?([A-Za-z_][A-Za-z0-9_-]*)\r?\n/y;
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
  dynamic: 1,
  content: 0,
  statement: 0,
  principals: 0,
  condition: 0,
  ingress: 0,
  allow: 0,
  security_rule: 0,
  oidc: 0,
  website: 0,
  static_website: 0,
  binding: 0,
  access_control_policy: 0,
  grant: 0,
  grantee: 0,
};
// What stands for a value the script cannot know: an interpolation, a reference or a function call.
const UNKNOWN = "$";

const GITHUB_ISSUER = "token.actions.githubusercontent.com";
const OIDC_PROVIDER_MARKER = ":oidc-provider/";

function isGitHubIssuerUrl(text: string): boolean {
  try {
    return new URL(text).hostname.toLowerCase() === GITHUB_ISSUER;
  } catch {
    return false;
  }
}

function isGitHubIssuerRef(text: string): boolean {
  if (isGitHubIssuerUrl(text)) {
    return true;
  }
  const lower = text.toLowerCase();
  const providerIndex = lower.indexOf(OIDC_PROVIDER_MARKER);
  if (providerIndex !== -1) {
    let host = lower.slice(providerIndex + OIDC_PROVIDER_MARKER.length);
    while (host.endsWith("/")) {
      host = host.slice(0, -1);
    }
    return host === GITHUB_ISSUER;
  }
  return lower.split(":")[0] === GITHUB_ISSUER;
}
// The claims of GitHub's token that name one repository or one workflow. Google's mapping calls the first subject.
const IDENTITY_CLAIMS = ["sub", "subject", "repository", "repository_id", "job_workflow_ref", "workflow_ref"];
// The operators that a value has to match, and not the ones it must not (StringNotEquals).
const POSITIVE_TEST_RE = /^(?:for(?:any|all)values?:)?string(?:equals|like)/i;
const WEB_IDENTITY_RE = /^(?:sts:(?:assumerolewithwebidentity|\*)|\*)$/i;
const OWNER_CLAIMS = ["repository_owner", "repository_owner_id"];
// A subject that an organization made its own is claim:value:claim:value. One of an owner names no
// repository, unless another claim in it does.
const OWNER_SUBJECT_RE = /(?:^|:)repository_owner(?:_id)?:[^:]*/;
const NAMED_SUBJECT_RE =
  /(?:^|:)(?:\$|repository_id:[^:*?]+|(?:repo|repository|job_workflow_ref|workflow_ref):(?:\$|[^:/*?]+\/[^:/*?]+))(?=[:/@]|$)/;
const CEL_STRING_RE = /r?(["'])((?:\\.|(?!\1)[^\\])*)\1/g;
const AZURE_CLAIM_RE = /claims\['(\w+)'\]\s+(?:eq|matches)\s+'([^']*)'/g;
const AZURE_CREDENTIALS = [
  "azurerm_federated_identity_credential",
  "azuread_application_federated_identity_credential",
  "azuread_application_flexible_federated_identity_credential",
];

// The ports only a database or a broker listens on. 8080, 8123 and 9000 have too many other uses.
const DATABASE_PORTS: readonly (readonly [number, string])[] = [
  [5432, "PostgreSQL"],
  [3306, "MySQL"],
  [6379, "Redis or Valkey"],
  [27017, "MongoDB"],
  [1433, "SQL Server"],
  [1521, "Oracle"],
  [5439, "Redshift"],
  [5984, "CouchDB"],
  [9042, "Cassandra"],
  [2379, "etcd"],
  [9092, "Kafka"],
  [4222, "NATS"],
  [5672, "RabbitMQ"],
  [9200, "OpenSearch or Elasticsearch"],
  [11211, "Memcached"],
];
// The firewall rules of Azure's databases: azurerm_mssql_firewall_rule, azurerm_redis_firewall_rule. From 0.0.0.0 to
// 0.0.0.0 is how Azure writes its own services.
const AZURE_DATABASE_RE = /^azurerm_\w+_firewall_rule$/;
// Two /1 ranges are the whole internet, and one is half of it.
const PUBLIC_SOURCE_RE = /^(?:.*\/[01]|\*|any|internet)$/i;

const BLOCK_SETTINGS = ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"];
// Anyone on the internet, and anyone with a Google account, also as READER:allUsers.
const EVERYONE_RE = /(?:^|:)all(?:Authenticated)?Users$/;
const OPEN_POLICY = "has a policy that lets in everyone: name who reads it, or sign a URL for each file";
// S3's own names for anyone on the internet, and anyone with an AWS account.
const EVERYONE_URI_RE = /\/global\/(?:AllUsers|AuthenticatedUsers)$/;
// Whoever asks decides these, so a policy with no other condition still lets in everyone.
const LOOSE_KEYS = ["aws:securetransport", "aws:referer", "aws:useragent", "s3:tlsversion"];

type Finding = {
  readonly file: string;
  readonly line: number;
  readonly check: Check;
  readonly message: string;
};

type Token = {
  readonly kind: "comment" | "newline" | "string" | "ident" | "number" | "punct";
  readonly line: number;
  // A string's value with its escapes read and UNKNOWN for each interpolation, a comment's text, or
  // the token itself.
  readonly text: string;
  // A string that interpolates: its value is not known.
  readonly template: boolean;
  // Such a string as it is written: ${var.name}-files.
  readonly source?: string;
};

// What a literal holds: a string, a bool, null, or a list's strings; undefined for anything else.
type Value = string | boolean | null | readonly string[] | undefined;

type Expr = {
  readonly line: number;
  readonly literal: boolean;
  readonly value: Value;
  // Its tokens as written, less the blanks and the quotes: bool, or {}.
  readonly text: string;
  // The same with its interpolations as written, so two that are alike are the same value.
  readonly source: string;
  readonly node: JSONNode;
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
  // The buckets that are public on purpose and the databases with no public address, and what opens one of them.
  readonly exempt: Set<string>;
  readonly opened: { readonly targets: readonly string[]; readonly policy: string; readonly report: () => void }[];
  // The policies written as data that let in everyone, by their address.
  readonly publicPolicies: Set<string>;
};

// lex splits HCL's native syntax into tokens, counting lines from the one given.
function lex(src: string, firstLine = 1): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = firstLine;
  const push = (kind: Token["kind"], text: string, at = line, template = false, source = text): void => {
    tokens.push({ kind, line: at, text, template, source });
  };

  // readText reads a quoted string from just past its opening quote to just past its closing one,
  // or a heredoc's lines up to the index given. It returns the value, with UNKNOWN for each
  // interpolation, and whether there is one.
  const readText = (heredocEnd?: number): readonly [string, boolean] => {
    let value = "";
    let template = false;
    while (i < (heredocEnd ?? src.length)) {
      const c = src[i] ?? "";
      const next = src[i + 1] ?? "";
      const quoted = heredocEnd === undefined;
      if (quoted && c === '"') {
        i += 1;
        break;
      }
      // A quoted string ends at its line; the engine reports one left open.
      if (quoted && c === "\n") {
        break;
      }
      if (quoted && c === "\\") {
        value += ESCAPES[next] ?? c + next;
        i += 2;
      } else if ((c === "$" || c === "%") && next === c && src[i + 2] === "{") {
        value += `${c}{`;
        i += 3;
      } else if ((c === "$" || c === "%") && next === "{") {
        template = true;
        value += UNKNOWN;
        i += 2;
        skipInterpolation();
      } else {
        value += c;
        i += 1;
      }
    }
    return [value, template];
  };

  // skipInterpolation moves past the } that closes an interpolation, past the strings in it.
  const skipInterpolation = (): void => {
    let depth = 1;
    while (i < src.length && depth > 0) {
      const c = src[i];
      i += 1;
      if (c === '"') {
        readText();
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
      const start = i;
      const [value, template] = readText();
      push("string", value, at, template, template ? src.slice(start, i - 1) : value);
      continue;
    }
    HEREDOC_RE.lastIndex = i;
    const heredoc = HEREDOC_RE.exec(src);
    if (heredoc) {
      const at = line;
      const marker = heredoc[1] ?? "";
      i = HEREDOC_RE.lastIndex;
      const start = i;
      let end = src.length;
      line += 1;
      // The line that closes the heredoc keeps its newline: it ends the attribute.
      while (i < src.length) {
        const newline = src.indexOf("\n", i);
        const stop = newline < 0 ? src.length : newline;
        if (src.slice(i, stop).trim() === marker) {
          end = i;
          i = stop;
          break;
        }
        i = stop + 1;
        line += 1;
      }
      const [past, lineThere] = [i, line];
      i = start;
      const [content, template] = readText(end);
      [i, line] = [past, lineThere];
      push("string", content, at, template);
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
  const source = range
    .map((t) => (t.kind === "string" && range.length > 1 ? `"${t.source ?? t.text}"` : (t.source ?? t.text)))
    .join("");
  const value = literal ? valueOf(range) : undefined;
  const [node] = parseJSON(tokens.slice(start, end), 0);
  return [{ line: range[0]?.line ?? line, literal, value, text, source, node }, end];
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

// partEnd returns the index of the comma, newline or closing bracket that ends the part of a list or
// an object at tokens[start], or of one of the marks given, whichever is first.
function partEnd(tokens: readonly Token[], start: number, marks: readonly string[] = []): number {
  let depth = 0;
  for (let p = start; p < tokens.length; p += 1) {
    const t = tokens[p];
    const text = t?.kind === "punct" ? t.text : "";
    const closes = text !== "" && ")]}".includes(text);
    if (depth === 0 && (t?.kind === "newline" || text === "," || closes || marks.includes(text))) {
      return p;
    }
    depth += text !== "" && "([{".includes(text) ? 1 : closes ? -1 : 0;
  }
  return tokens.length;
}

// scalar makes one token of a value: a number's sign goes with it, and an expression is UNKNOWN.
function scalar(range: readonly Token[], line: number): Token {
  const [first, second] = range;
  if (first === undefined) {
    return { kind: "punct", line, text: "", template: false };
  }
  if (range.length === 1) {
    return first;
  }
  return isPunct(first, "-") && range.length === 2 && second?.kind === "number"
    ? { ...second, text: `-${second.text}` }
    : { kind: "string", line, text: UNKNOWN, template: true };
}

// parseJSON reads one value from tokens[start] and returns it with the index past it: a JSON value,
// or an HCL one, whose objects write = for : and need no comma at the end of a line. It reads through
// jsonencode, so a policy looks the same however it is written.
function parseJSON(tokens: readonly Token[], start: number): [JSONNode, number] {
  let p = start;
  while (tokens[p]?.kind === "newline") {
    p += 1;
  }
  const first = tokens[p];
  const line = first?.line ?? 1;
  if (first?.kind === "ident" && first.text === "jsonencode" && isPunct(tokens[p + 1], "(")) {
    return [parseJSON(tokens, p + 2)[0], partEnd(tokens, p)];
  }
  const object = isPunct(first, "{");
  if (!object && !isPunct(first, "[")) {
    const end = partEnd(tokens, p);
    return [{ line, kind: "scalar", token: scalar(tokens.slice(p, end), line) }, Math.max(end, p + 1)];
  }
  const entries: [string, JSONNode][] = [];
  const items: JSONNode[] = [];
  p += 1;
  while (p < tokens.length && !isPunct(tokens[p], object ? "}" : "]")) {
    if (tokens[p]?.kind === "newline" || isPunct(tokens[p], ",")) {
      p += 1;
    } else if (object) {
      const colon = partEnd(tokens, p, ["=", ":"]);
      const key = scalar(tokens.slice(p, colon), line).text;
      if (!isPunct(tokens[colon], "=") && !isPunct(tokens[colon], ":")) {
        p = Math.max(colon, p + 1);
        continue;
      }
      const [node, end] = parseJSON(tokens, colon + 1);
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
        source: node.token.source ?? node.token.text,
        node,
      };
    case "array": {
      const items = node.items.map(jsonExpr);
      const strings = items.flatMap((e) => (typeof e.value === "string" ? [e.value] : []));
      return {
        line: node.line,
        literal: items.every((e) => e.literal),
        value: strings,
        text: items.length === 0 ? "[]" : "[...]",
        source: "",
        node,
      };
    }
    case "object": {
      const literal = node.entries.every(([, n]) => jsonExpr(n).literal);
      const text = node.entries.length === 0 ? "{}" : "{...}";
      return { line: node.line, literal, value: undefined, text, source: "", node };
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
        // Beside the pin, configuration_aliases names the providers that a module is handed.
        const pins = ["source", "version"].flatMap((key) =>
          parts(block.body, name).flatMap(({ body }) => body.attrs.get(key) ?? []),
        );
        for (const pin of pins.length > 0 ? pins : [expr]) {
          literal(add, file, pin, `the requirement of provider ${name}`);
        }
      }
    } else if (block.type === "backend") {
      backend(add, file, block, dir);
    } else if (block.type === "cloud") {
      dir.backend = "cloud";
    }
  }
}

// texts lists the strings and numbers of a value, in its lists too, with UNKNOWN for an expression.
function texts(node: JSONNode | undefined): readonly string[] {
  switch (node?.kind) {
    case "scalar":
      return [node.token.text];
    case "array":
      return node.items.flatMap(texts);
    default:
      return [];
  }
}

// setting returns what an attribute holds, or "" when it is not there.
function setting(body: Body, name: string): string {
  return texts(body.attrs.get(name)?.node)[0] ?? "";
}

function settings(body: Body, ...names: readonly string[]): readonly string[] {
  return names.flatMap((name) => texts(body.attrs.get(name)?.node));
}

type Part = { readonly line: number; readonly body: Body };

// parts lists the blocks of a type in a body, however they are written: as blocks, as the content of
// a dynamic one, or as a list of objects.
function parts(body: Body, type: string): readonly Part[] {
  const node = body.attrs.get(type)?.node;
  const items = node?.kind === "array" ? node.items : node === undefined ? [] : [node];
  return [
    ...body.blocks.flatMap((block): readonly Part[] => {
      if (block.type === "dynamic" && block.labels[0] === type) {
        return block.body.blocks.filter((inner) => inner.type === "content");
      }
      return block.type === type ? [block] : [];
    }),
    ...items.filter((item) => item.kind === "object").map((item) => ({ line: item.line, body: jsonBody(item) })),
  ];
}

// What a trust policy asks of a claim of the token: one of these values.
type Claim = { readonly name: string; readonly values: readonly string[]; readonly line: number };

// matchesOthers says whether a claim's value has a wildcard where the repository's name is, so that
// another repository matches it too.
function matchesOthers(name: string, value: string): boolean {
  if (name !== "sub" && name !== "subject") {
    return /[*?]/.test(value.split("/").slice(0, 2).join("/"));
  }
  // repo:acme@*/api@* names the repository, and leaves its immutable IDs open.
  const subject = value.replaceAll("@*", "");
  if (OWNER_SUBJECT_RE.test(subject)) {
    return !NAMED_SUBJECT_RE.test(subject.replace(OWNER_SUBJECT_RE, ""));
  }
  const [kind = "", repository = ""] = subject.split(":", 2);
  // Any other subject is one that a repository made its own, so it has to name one: environment:production is anyone's.
  return kind === "repo" ? /[*?]/.test(repository) : !kind.startsWith(UNKNOWN) && !NAMED_SUBJECT_RE.test(subject);
}

function everyRepository(add: Add, file: string, line: number, what: string, lack: string): void {
  add(
    "oidc-wildcard-sub",
    file,
    line,
    `${what} takes GitHub's token with ${lack}, so every repository on GitHub gets in: ` +
      "name yours, such as repo:acme/api:ref:refs/heads/main",
  );
}

function someRepositories(add: Add, file: string, line: number, what: string, wide: readonly string[]): void {
  add(
    "oidc-wildcard-sub",
    file,
    line,
    `${what} takes GitHub's token from ${wide.join(" and ")}, which more than one repository matches: ` +
      "name one, such as repo:acme/api:ref:refs/heads/main",
  );
}

// trust reports claims that let a repository in which nobody named. All of them have to hold, so one
// that names the repository is enough. It says whether it reported any.
function trust(add: Add, file: string, line: number, what: string, claims: readonly Claim[]): boolean {
  if (claims.some((claim) => claim.name === UNKNOWN)) {
    return false;
  }
  const named = claims.filter((claim) => IDENTITY_CLAIMS.includes(claim.name));
  const wide = named.map((claim) => claim.values.find((value) => matchesOthers(claim.name, value)));
  if (named.length === 0) {
    everyRepository(add, file, line, what, "no condition on its sub");
    return true;
  }
  if (wide.every((value) => value !== undefined)) {
    someRepositories(add, file, named[0]?.line ?? line, what, wide);
    return true;
  }
  return false;
}

function field(node: JSONNode | undefined, name: string): JSONNode | undefined {
  return node?.kind === "object" ? node.entries.find(([key]) => key.toLowerCase() === name)?.[1] : undefined;
}

// everyText lists every key and value in a node.
function everyText(node: JSONNode): readonly string[] {
  return node.kind === "object"
    ? node.entries.flatMap(([key, value]) => [key, ...everyText(value)])
    : node.kind === "array"
      ? node.items.flatMap(everyText)
      : texts(node);
}

// claimName takes the claim off a condition key, which has the provider's address in front of it.
function claimName(key: string): string {
  return key.slice(key.lastIndexOf(":") + 1);
}

type Statement = {
  readonly line: number;
  readonly effect: string;
  readonly actions: readonly string[];
  // Everything written in it, which says whose tokens it is about.
  readonly texts: readonly string[];
  readonly claims: readonly Claim[];
  // It allows something to everyone, whoever they are and wherever they ask from.
  readonly isPublic: boolean;
};

// policyClaims reads the Condition of a policy's statement: an operator, then a key, then its values.
function policyClaims(condition: JSONNode | undefined): readonly Claim[] {
  if (condition === undefined) {
    return [];
  }
  const unknown: Claim = { name: UNKNOWN, values: [], line: condition.line };
  if (condition.kind !== "object") {
    return [unknown];
  }
  return condition.entries.flatMap(([test, keys]): readonly Claim[] => {
    if (test === UNKNOWN || keys.kind !== "object") {
      return [unknown];
    }
    return POSITIVE_TEST_RE.test(test)
      ? keys.entries.map(([key, value]) => ({ name: claimName(key), values: texts(value), line: value.line }))
      : [];
  });
}

// isLoose says whether the keys of a statement's conditions keep nobody out.
function isLoose(keys: readonly string[]): boolean {
  return keys.every((key) => LOOSE_KEYS.includes(key.toLowerCase()));
}

// conditionKeys lists the keys in the Condition of a policy's statement, and UNKNOWN for what can't be read.
function conditionKeys(condition: JSONNode | undefined): readonly string[] {
  if (condition === undefined) {
    return [];
  }
  return condition.kind === "object"
    ? condition.entries.flatMap(([, keys]) => (keys.kind === "object" ? keys.entries.map(([key]) => key) : [UNKNOWN]))
    : [UNKNOWN];
}

function policyStatements(expr: Expr | undefined): readonly Statement[] {
  let policy = expr?.node;
  // A heredoc's text starts on the line after its marker.
  if (policy?.kind === "scalar" && policy.token.text.trimStart().startsWith("{")) {
    const { text, line } = policy.token;
    [policy] = parseJSON(lex(text, text.includes("\n") ? line + 1 : line), 0);
  }
  const statements = field(policy, "statement");
  return (statements?.kind === "array" ? statements.items : statements === undefined ? [] : [statements]).map(
    (node) => {
      const effect = texts(field(node, "effect"))[0] ?? "";
      const principal = field(node, "principal");
      const condition = field(node, "condition");
      return {
        line: node.line,
        effect,
        actions: texts(field(node, "action")),
        texts: everyText(node),
        claims: policyClaims(condition),
        isPublic:
          effect === "Allow" &&
          [...texts(principal), ...texts(field(principal, "aws"))].includes("*") &&
          isLoose(conditionKeys(condition)),
      };
    },
  );
}

function documentStatements(document: Body): readonly Statement[] {
  return parts(document, "statement").map(({ line, body }) => {
    const conditions = parts(body, "condition");
    return {
      line,
      effect: setting(body, "effect"),
      actions: settings(body, "actions"),
      texts: [
        ...conditions.map((condition) => setting(condition.body, "variable")),
        ...parts(body, "principals").flatMap((principals) => settings(principals.body, "identifiers")),
      ],
      claims: conditions.flatMap((condition): readonly Claim[] => {
        const test = setting(condition.body, "test");
        const values = condition.body.attrs.get("values");
        const name = claimName(setting(condition.body, "variable"));
        return test === UNKNOWN || POSITIVE_TEST_RE.test(test)
          ? [{ name: test === UNKNOWN ? UNKNOWN : name, values: texts(values?.node), line: values?.line ?? line }]
          : [];
      }),
      isPublic:
        ["", "Allow"].includes(setting(body, "effect")) &&
        parts(body, "principals").some(
          (principals) =>
            ["*", "AWS"].includes(setting(principals.body, "type")) &&
            settings(principals.body, "identifiers").includes("*"),
        ) &&
        isLoose(conditions.map((condition) => setting(condition.body, "variable"))),
    };
  });
}

function awsTrust(add: Add, file: string, what: string, statements: readonly Statement[]): void {
  for (const statement of statements) {
    const isGitHub =
      statement.texts.some((text) => isGitHubIssuerRef(text)) ||
      statement.claims.some(({ name, values }) => name === "sub" && values.some((value) => value.startsWith("repo:")));
    if (isGitHub && statement.effect !== "Deny" && statement.actions.some((action) => WEB_IDENTITY_RE.test(action))) {
      trust(add, file, statement.line, what, statement.claims);
    }
  }
}

// dotted writes a claim in brackets with a dot: assertion['repository'] is assertion.repository.
function dotted(text: string): string {
  return text.replaceAll(/\b(assertion|attribute)\[\s*(["'])(\w+)\2\s*\]/g, "$1.$3");
}

// splitTop splits an expression at a sticky mark that is in no string and no brackets.
function splitTop(text: string, mark: RegExp): readonly string[] {
  const found: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] ?? "";
    if (c === "\\") {
      i += 1;
    } else if (quote !== "") {
      quote = c === quote ? "" : quote;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if ("([{".includes(c)) {
      depth += 1;
    } else if (")]}".includes(c)) {
      depth -= 1;
    } else if (depth === 0) {
      mark.lastIndex = i;
      if (mark.test(text)) {
        found.push(text.slice(start, i));
        start = mark.lastIndex;
        i = start - 1;
      }
    }
  }
  return [...found, text.slice(start)];
}

// patternValues writes a regular expression the way the other values are, with a * for what is open.
// Google's matches() looks anywhere in the text, so each side needs its anchor.
function patternValues(pattern: string): readonly string[] {
  return splitTop(pattern, /\|/y).map((side) =>
    side.startsWith("^") && side.endsWith("$")
      ? side
          .slice(1, -1)
          .replaceAll("(?:", "(")
          .replaceAll(/(?:\\[dwDWS]|\[[^\]]+\]|(?<!\\)\.)(?:[*+]|\{[\d,]+\})/g, "*")
          .replaceAll("?", "")
      : `*${side}*`,
  );
}

// googleWide returns undefined for a condition that holds the token to a repository or an owner, or
// that nobody can read here. For any other it returns the values that are too wide, or none when it
// asks for no claim that says who.
function googleWide(text: string): readonly string[] | undefined {
  const condition = text.trim();
  const branches = splitTop(condition, /\|\|/y);
  if (branches.length > 1) {
    return branches.map(googleWide).find((wide) => wide !== undefined);
  }
  const terms = splitTop(condition, /&&/y);
  if (terms.length > 1) {
    const wide = terms.map(googleWide);
    return wide.includes(undefined) ? undefined : wide.flatMap((values) => values ?? []);
  }
  if (condition.startsWith("(") && condition.endsWith(")")) {
    return googleWide(condition.slice(1, -1));
  }
  const strings = [...condition.matchAll(CEL_STRING_RE)].map(([, , value = ""]) => value.replaceAll("\\\\", "\\"));
  const code = condition.replaceAll(CEL_STRING_RE, "''");
  if (code.includes(UNKNOWN)) {
    return undefined;
  }
  // A condition on the owner alone leaves the repository to the bindings of the service account.
  const name = [...code.matchAll(/\b(?:assertion|attribute|google)\.(\w+)/g)]
    .map(([, claim = ""]) => claim)
    .find((claim) => IDENTITY_CLAIMS.includes(claim) || OWNER_CLAIMS.includes(claim));
  if (name === undefined || /^!|^has\(|!=|\.(?:endsWith|contains|size)\(/.test(code)) {
    return [];
  }
  const values = /\bmatches\(/.test(code)
    ? strings.flatMap(patternValues)
    : strings.map((value) => (code.includes(".startsWith(") ? `${value}*` : value));
  const wide = values.filter((value) =>
    OWNER_CLAIMS.includes(name) ? value.includes("*") : matchesOthers(name, value),
  );
  return wide.length > 0 ? wide : undefined;
}

function googleTrust(add: Add, file: string, what: string, block: Block): void {
  if (!parts(block.body, "oidc").some(({ body }) => isGitHubIssuerUrl(setting(body, "issuer_uri")))) {
    return;
  }
  // The provider maps the token's claims to names of its own, such as attribute.repo.
  const mapping = block.body.attrs.get("attribute_mapping")?.node;
  const mapped = new Map(
    (mapping?.kind === "object" ? mapping.entries : [])
      .map(([name, node]) => [name, dotted(texts(node)[0] ?? "")] as const)
      .filter(([, claim]) => /^assertion\.\w+$/.test(claim)),
  );
  const condition = dotted(setting(block.body, "attribute_condition")).replaceAll(
    /\b(?:attribute|google)\.\w+/g,
    (name) => mapped.get(name) ?? name,
  );
  const line = block.body.attrs.get("attribute_condition")?.line ?? block.line;
  const wide = googleWide(condition);
  if (wide?.length === 0) {
    everyRepository(
      add,
      file,
      line,
      what,
      condition === "" ? "no condition on its sub" : "a condition that some other repository passes too",
    );
  } else if (wide) {
    someRepositories(add, file, line, what, wide);
  }
}

// azureBranches lists what each way through an expression asks for: one list of claims for each side of an or.
function azureBranches(text: string, line: number): readonly (readonly Claim[])[] {
  const expression = text.trim();
  const sides = splitTop(expression, /\bor\b/y);
  if (sides.length > 1) {
    return sides.flatMap((side) => azureBranches(side, line));
  }
  const terms = splitTop(expression, /\band\b/y);
  if (terms.length > 1) {
    return terms
      .map((term) => azureBranches(term, line))
      .reduce((all, branches) => all.flatMap((claims) => branches.map((more) => [...claims, ...more])));
  }
  if (expression.startsWith("(") && expression.endsWith(")")) {
    return azureBranches(expression.slice(1, -1), line);
  }
  if (expression.startsWith(UNKNOWN)) {
    return [[{ name: UNKNOWN, values: [], line }]];
  }
  return [
    [...expression.matchAll(AZURE_CLAIM_RE)].map(([, name = "", value = ""]) => ({ name, values: [value], line })),
  ];
}

function azureTrust(add: Add, file: string, what: string, { body, line }: Block): void {
  const expression = body.attrs.get("claims_matching_expression");
  const subject = body.attrs.get("subject");
  if (!isGitHubIssuerUrl(setting(body, "issuer"))) {
    return;
  }
  const whole = subject ? [{ name: "sub", values: texts(subject.node), line: subject.line }] : [];
  // One finding for a credential, at the first branch that is too wide.
  azureBranches(texts(expression?.node)[0] ?? "", expression?.line ?? line).some((claims) =>
    trust(add, file, line, what, [...claims, ...whole]),
  );
}

// addressNumber reads an IPv4 address as a number, and is NaN for anything else.
function addressNumber(text: string): number {
  return /^\d+(?:\.\d+){3}$/.test(text)
    ? text.split(".").reduce((sum, part) => sum * 256 + Number(part), 0)
    : Number.NaN;
}

// portRange reads 5432, 8000-9000, and * or nothing for every port. It is undefined for anything else.
function portRange(text: string): readonly [number, number] | undefined {
  if (text === "" || text === "*") {
    return [0, 65_535];
  }
  const [, from, to = from] = /^(\d+)(?:-(\d+))?$/.exec(text) ?? [];
  return from === undefined ? undefined : [Number(from), Number(to)];
}

// openPorts reports a rule that opens a database's port to every address.
function openPorts(
  add: Add,
  file: string,
  line: number,
  what: string,
  rule: { readonly protocol: string; readonly ports: readonly string[]; readonly sources: readonly string[] },
): void {
  if (!rule.sources.some((source) => PUBLIC_SOURCE_RE.test(source))) {
    return;
  }
  const protocol = rule.protocol.toLowerCase();
  const isEvery = ["-1", "all", "*"].includes(protocol);
  const ranges = (isEvery && rule.ports.length === 0 ? ["*"] : rule.ports).flatMap((text) => {
    const range = portRange(text);
    return range === undefined ? [] : [range];
  });
  const open = DATABASE_PORTS.filter(([port, name]) => {
    // Media servers open wide UDP ranges, and of these only Memcached answers there.
    if (protocol === "udp" || protocol === "17") {
      return name === "Memcached" && ranges.some(([from, to]) => from === port && to === port);
    }
    return (
      (isEvery || protocol === "tcp" || protocol === "6") && ranges.some(([from, to]) => from <= port && port <= to)
    );
  });
  const [first] = open;
  if (first) {
    add(
      "public-database-port",
      file,
      line,
      `${what} opens port ${String(first[0])} (${first[1]})${open.length > 1 ? ` and ${String(open.length - 1)} more of databases and brokers` : ""} ` +
        "to every address: allow the security group or the network range of what connects to it",
    );
  }
}

function awsPorts(add: Add, file: string, what: string, { line, body }: Part): void {
  const protocol = (setting(body, "protocol") || setting(body, "ip_protocol")).toLowerCase();
  // AWS reads no port when a rule has every protocol.
  const ports = ["-1", "all"].includes(protocol) ? [] : [`${setting(body, "from_port")}-${setting(body, "to_port")}`];
  const sources = settings(body, "cidr_blocks", "ipv6_cidr_blocks", "cidr_ipv4", "cidr_ipv6");
  openPorts(add, file, line, what, { protocol, ports, sources });
}

function azurePorts(add: Add, file: string, what: string, { line, body }: Part): void {
  if (setting(body, "direction").toLowerCase() === "inbound" && setting(body, "access").toLowerCase() === "allow") {
    openPorts(add, file, line, what, {
      protocol: setting(body, "protocol"),
      ports: settings(body, "destination_port_range", "destination_port_ranges"),
      sources: settings(body, "source_address_prefix", "source_address_prefixes"),
    });
  }
}

function openDatabase(add: Add, file: string, line: number, what: string, who = "every address"): void {
  add(
    "public-database-port",
    file,
    line,
    `${what} lets ${who} reach the database: allow the network range of what connects to it, or give it a private address`,
  );
}

// cloudSQL reports a database with a public address, which it has by default, that every address may reach. With a
// client certificate asked for, a stranger doesn't get as far as the password. A variable can say that it has none.
function cloudSQL(add: Add, file: string, what: string, body: Body): void {
  for (const { body: ip } of parts(body, "settings").flatMap((part) => parts(part.body, "ip_configuration"))) {
    if (
      !["false", UNKNOWN].includes(setting(ip, "ipv4_enabled")) &&
      setting(ip, "ssl_mode") !== "TRUSTED_CLIENT_CERTIFICATE_REQUIRED"
    ) {
      for (const network of parts(ip, "authorized_networks")) {
        if (PUBLIC_SOURCE_RE.test(setting(network.body, "value"))) {
          openDatabase(add, file, network.line, what);
        }
      }
    }
  }
}

// azureDatabase reports a firewall rule of a database on Azure that lets in half of the internet or more, like the /1
// of PUBLIC_SOURCE_RE. Azure reads 0.0.0.0 as every service on Azure, also of other customers
// (https://learn.microsoft.com/azure/azure-sql/database/firewall-configure#connections-from-inside-azure). Its Redis,
// whose setting is start_ip, doesn't.
function azureDatabase(add: Add, file: string, what: string, { line, body }: Block, dir: Dir): void {
  const [from = "", to = ""] = ["start_ip", "end_ip"].map(
    (name) => setting(body, `${name}_address`) || setting(body, name),
  );
  const isAzure = setting(body, "start_ip_address") === "0.0.0.0" && to === "0.0.0.0";
  if (isAzure || addressNumber(to) - addressNumber(from) + 1 >= 2 ** 31) {
    // The server can stand in a file that comes later.
    dir.opened.push({
      targets: ["server_id", "server_name", "redis_cache_name"].map((name) => resourceRef(body, name)),
      policy: "",
      report: () =>
        openDatabase(add, file, line, what, isAzure ? "every service on Azure, also of other customers," : undefined),
    });
  }
}

// exposure runs the checks of what a resource or a data source lets in.
function exposure(add: Add, file: string, block: Block, dir: Dir): void {
  const [type = "", name = ""] = block.labels;
  const what = `${type}.${name}`;
  const { body } = block;
  if (type.startsWith("azurerm_") && setting(body, "public_network_access_enabled") === "false") {
    dir.exempt.add(what);
  }
  switch (type) {
    case "aws_iam_role":
      awsTrust(add, file, what, policyStatements(body.attrs.get("assume_role_policy")));
      break;
    case "aws_iam_policy_document":
      awsTrust(add, file, what, documentStatements(body));
      break;
    case "google_iam_workload_identity_pool_provider":
      googleTrust(add, file, what, block);
      break;
    case "aws_security_group_rule":
      if (setting(body, "type") === "ingress") {
        awsPorts(add, file, what, block);
      }
      break;
    case "aws_vpc_security_group_ingress_rule":
      awsPorts(add, file, what, block);
      break;
    case "aws_security_group":
    case "aws_default_security_group":
      for (const ingress of parts(body, "ingress")) {
        awsPorts(add, file, what, ingress);
      }
      break;
    case "google_compute_firewall":
      if (setting(body, "direction") !== "EGRESS" && setting(body, "disabled") !== "true") {
        for (const allow of parts(body, "allow")) {
          const ports = settings(allow.body, "ports");
          // With none of the three, Google Cloud takes every address.
          const hasSource = ["source_ranges", "source_tags", "source_service_accounts"].some((name) =>
            body.attrs.has(name),
          );
          openPorts(add, file, allow.line, what, {
            protocol: setting(allow.body, "protocol"),
            ports: ports.length === 0 ? ["*"] : ports,
            sources: hasSource ? settings(body, "source_ranges") : ["0.0.0.0/0"],
          });
        }
      }
      break;
    case "azurerm_network_security_rule":
      azurePorts(add, file, what, block);
      break;
    case "azurerm_network_security_group":
      for (const rule of parts(body, "security_rule")) {
        azurePorts(add, file, what, rule);
      }
      break;
    case "google_sql_database_instance":
      cloudSQL(add, file, what, body);
      break;
    default:
      if (AZURE_CREDENTIALS.includes(type)) {
        azureTrust(add, file, what, block);
      } else if (AZURE_DATABASE_RE.test(type)) {
        azureDatabase(add, file, what, block, dir);
      }
  }
}

// reference returns what an attribute takes, also of "${aws_s3_bucket.site.id}".
function reference(body: Body, name: string): string {
  const text = body.attrs.get(name)?.source ?? "";
  return /^\$\{([^{}]*)\}$/.exec(text)?.[1]?.trim() ?? text;
}

// resourceRef returns the resource that an attribute names, or "".
function resourceRef(body: Body, name: string): string {
  return /^(?:data\.)?[a-z]+_\w+\.[\w-]+(?:\[(?:\d+|"[^"$%]*")\])?/.exec(reference(body, name))?.[0] ?? "";
}

// bucketRef returns the bucket that an attribute names: aws_s3_bucket.site for aws_s3_bucket.site.id, with the key of
// this["site"], and what comes from elsewhere without its last word: module.s3.site_bucket for module.s3.site_bucket_id.
// each.key is another name in each block, so it needs what the block goes through, and is "" without it.
function bucketRef(body: Body, name: string): string {
  const text = reference(body, name);
  const resource = resourceRef(body, name);
  if (resource !== "") {
    return resource;
  }
  const bucket = text.replace(/[._](?:arn|id|name)$/, "");
  const [, repeats] = /\b(each|count)\./.exec(text) ?? [];
  if (repeats === undefined) {
    return bucket;
  }
  const through = reference(body, repeats === "each" ? "for_each" : "count");
  return through === "" ? "" : `${bucket} of ${through}`;
}

// isSame compares two of these. this[each.key], which has lost its key, and this can be any of the set.
function isSame(one: string, other: string): boolean {
  return one === other || one.startsWith(`${other}[`) || other.startsWith(`${one}[`);
}

// policyRef returns the policy written as data that an attribute takes, or "".
function policyRef(body: Body): string {
  const text = reference(body, "policy") || reference(body, "policy_data");
  return /^data\.(?:aws_iam_policy_document|google_iam_policy)\.[\w-]+/.exec(text)?.[0] ?? "";
}

// openTo says how a resource opens a bucket to everyone, or "" when it doesn't.
function openTo(type: string, body: Body): string {
  if (/^aws_s3_(?:bucket|account)_public_access_block$/.test(type)) {
    const off = BLOCK_SETTINGS.filter((name) => ["", "false"].includes(setting(body, name)));
    return off.length > 0 ? `leaves ${off.join(", ")} off, which S3 has on by default: set all four to true` : "";
  }
  if (/^aws_s3_(?:bucket|bucket_acl|bucket_policy|object|bucket_object|object_copy)$/.test(type)) {
    const acl = setting(body, "acl");
    const grants = [body, ...parts(body, "access_control_policy").map((policy) => policy.body)].flatMap((owner) =>
      parts(owner, "grant").flatMap((grant) => [grant, ...parts(grant.body, "grantee")]),
    );
    if (/^(?:public-|authenticated-read$)/.test(acl)) {
      return `has the ACL ${acl}: remove it, and sign a URL for each file`;
    }
    if (grants.some((grant) => EVERYONE_URI_RE.test(setting(grant.body, "uri")))) {
      return "grants everyone access: remove the grant, and sign a URL for each file";
    }
    return policyStatements(body.attrs.get("policy")).some((statement) => statement.isPublic) ? OPEN_POLICY : "";
  }
  if (type.startsWith("google_storage_")) {
    const named = settings(body, "member", "members", "entity", "role_entity").find((text) => EVERYONE_RE.test(text));
    const everyone =
      named ?? settings(body, "predefined_acl").find((text) => /^(?:public|authenticatedRead$)/.test(text));
    return everyone === undefined
      ? ""
      : `lets in ${everyone}: name the service account that reads it, or sign a URL for each file`;
  }
  if (type === "azurerm_storage_account" && setting(body, "allow_nested_items_to_be_public") === "true") {
    return "lets a container be public: set allow_nested_items_to_be_public = false";
  }
  const access = type === "azurerm_storage_container" ? setting(body, "container_access_type") : "";
  return /^(?:blob|container)$/.test(access)
    ? `has ${access} access: make it private, and sign a URL for each file`
    : "";
}

// publicBucket notes what opens a bucket, which bucket is a website, and which policy lets in everyone. All of them
// can be in any file of the directory.
function publicBucket(add: Add, file: string, { type: kind, labels, line, body }: Block, dir: Dir): void {
  const [type = "", name = ""] = labels;
  const own = `${type}.${name}`;
  if (kind === "data") {
    const members = parts(body, "binding").flatMap((binding) => settings(binding.body, "members"));
    if (
      type === "aws_iam_policy_document"
        ? documentStatements(body).some((statement) => statement.isPublic)
        : type === "google_iam_policy" && members.some((member) => EVERYONE_RE.test(member))
    ) {
      dir.publicPolicies.add(`data.${own}`);
    }
    return;
  }
  const isSite = parts(body, "website").length > 0;
  // Others can ask for it by its name: local.site_name.
  const sites = isSite ? [own, bucketRef(body, type === "aws_s3_bucket" ? "bucket" : "name")] : [];
  if (type === "aws_s3_bucket_website_configuration") {
    sites.push(bucketRef(body, "bucket"));
  } else if (type === "google_compute_backend_bucket") {
    sites.push(bucketRef(body, "bucket_name"));
  }
  for (const site of sites.filter((name) => name !== "")) {
    dir.exempt.add(site);
  }
  // A policy written as data can stand in a file that comes later.
  const policy = /^(?:aws_s3_bucket|aws_s3_bucket_policy|google_storage_bucket_iam_policy)$/.test(type)
    ? policyRef(body)
    : "";
  const how = openTo(type, body);
  // A website on Azure needs no public container: its own one, $web, is public with
  // allow_nested_items_to_be_public = false too.
  if (how !== "" || policy !== "") {
    dir.opened.push({
      targets: [own, bucketRef(body, "bucket")],
      policy: how === "" ? policy : "",
      report: () => add("public-bucket", file, line, `${own} ${how || OPEN_POLICY}`),
    });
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
        exposure(add, file, block, dir);
        publicBucket(add, file, block, dir);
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

// isReason wants two words, and none that still promises them: x, skip and n/a say nothing. Some scripts write no
// space between words.
function isReason(text: string): boolean {
  return (
    !/^\s*(?:todo|fixme|tbd)\b/i.test(text) &&
    ((text.match(/\p{L}{2,}/gu) ?? []).length > 1 || /[^\P{L}\p{Script=Latin}]{2}/u.test(text))
  );
}

function suppressions(add: Add, file: string, tokens: readonly Token[]): void {
  for (const t of tokens) {
    // What stands in a reason is read on: it can hold the comment of another tool.
    const text = t.text.replaceAll(CHECKOV_SKIP_RE, (skip, reason: string) => (isReason(reason) ? reason : skip));
    const m = t.kind === "comment" ? SUPPRESSION_RE.exec(text) : null;
    if (m) {
      add(
        "inline-suppression",
        file,
        t.line,
        `inline ${m[0]} comment hides a finding in the code: fix it, or turn the rule off in the project's configuration and say why there${/skip$/i.test(m[0]) ? `, or give the reason here: ${m[0]}=<ID>:<reason>` : ""}`,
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
        exempt: new Set<string>(),
        opened: [],
        publicPolicies: new Set<string>(),
      };
      dirs.set(dirname(file), dir);
      configuration(add, file, json ? parseJSONConfig(src) : parseHCL(tokens), dir);
    }
  }

  const called = new Set([...dirs.values()].flatMap((dir) => dir.calls));
  for (const [name, dir] of dirs) {
    for (const { targets, policy, report } of dir.opened) {
      if (
        !targets.some((target) => [...dir.exempt].some((one) => target !== "" && isSame(target, one))) &&
        (policy === "" || dir.publicPolicies.has(policy))
      ) {
        report();
      }
    }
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
