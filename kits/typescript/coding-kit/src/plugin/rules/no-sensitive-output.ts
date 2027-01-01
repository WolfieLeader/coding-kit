import {
  splitWords,
  closest,
  createBunTracker,
  enclosingFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  importedName,
  isConstantLiteral,
  isAstNode,
  isGlobalOrBareIdentifier,
  isTransparentWrapper,
  nameOf,
  resolveBunApi,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from "../ast.ts";
import { isGuarded } from "../origin.ts";
import { hidesSecret, namesSecret, OPENS_NOTHING } from "../sensitive-names.ts";
import { mutates } from "./no-module-state.ts";
import { namesLoginCode } from "./no-plain-secret-compare.ts";

const LOG_OBJECTS = new Set(["console", "Console", "logger", "log", "pino", "Sentry"]);

const LOG_METHODS = new Set([
  "log",
  "info",
  "warn",
  "error",
  "debug",
  "trace",
  "fatal",
  "captureException",
  "captureMessage",
  // `logger.child({ token })` writes its fields on every line.
  "child",
]);

const EFFECT_LOG_METHODS = new Set(["log", "logInfo", "logWarning", "logError", "logDebug", "logFatal", "logTrace"]);
const DEFAULT_CONTEXT_NAMES = new Set(["c", "ctx", "context", "res", "response", "reply", "HttpServerResponse"]);
const RESPONSE_METHODS = new Set(["json", "text", "html", "body", "send", "unsafeJson", "raw", "end", "write"]);

/** Hashes of what a person picks or types. Whoever has one tries a list of guesses against it. */
const GUESSED_HASHES = [
  "argon2hash",
  "bcrypthash",
  "otphash",
  "passhash",
  "passphrasehash",
  "passwdhash",
  "passwordhash",
  "pinhash",
  "pwdhash",
  "recoverycodehash",
  "scrypthash",
];
/** The stored hash of a secret is one too: a password or a PIN is guessed from it, and `file_hash` opens nothing. */
const SECRET_HASHES = [...GUESSED_HASHES, "apikeyhash", "jwthash", "secrethash", "tokenhash"];

export const DEFAULT_SENSITIVE_WORDS: ReadonlySet<string> = new Set([
  ...SECRET_HASHES,
  "password",
  "passwd",
  "passphrase",
  "secret",
  "apikey",
  "token",
  "privatekey",
  "clientsecret",
  "authorization",
  "cookie",
  "jwt",
  "credential",
  "credentials",
]);

const SAFE_METADATA_WORDS = new Set([
  "id",
  "ids",
  "count",
  "length",
  "size",
  "type",
  "kind",
  "name",
  "names",
  "status",
  "state",
  "at",
  "ms",
  "sec",
  "seconds",
  "ttl",
  "max",
  "min",
  "limit",
  "total",
  "attempts",
  "days",
  "hours",
  "minutes",
  "consent",
  "policy",
  "prefix",
  "suffix",
  "hash",
  "algo",
  "algorithm",
  "version",
  "provider",
  "header",
  "headers",
  "scheme",
  "mode",
  "format",
  "scope",
  "scopes",
  "expiry",
  "expires",
  "expired",
  "valid",
  "invalid",
  "present",
  "missing",
  "enabled",
  "disabled",
  "required",
  "verified",
  "configured",
  "error",
  "code",
  "reason",
  "url",
  "uri",
  "endpoint",
  "path",
  "route",
  "email",
  "username",
  // What a language model spent: `tokenUsage`, `tokenBudget`.
  "usage",
  "budget",
  "cost",
]);

/** Metadata words that hold the secret itself in a longer name: `token.magicUrl`, `credentials.authCode`. */
const VALUE_WORDS = new Set([
  "code",
  "endpoint",
  "hash",
  "header",
  "headers",
  "path",
  "prefix",
  "route",
  "state",
  "suffix",
  "uri",
  "url",
]);

const SAFE_FLAG_PREFIXES = new Set([
  "is",
  "has",
  "can",
  "should",
  "did",
  "was",
  "will",
  "allow",
  "require",
  "use",
  "max",
  "min",
  "num",
]);

/** The word before `token` in the token of a page or of a language model: `nextPageToken`, `timeToFirstToken`. */
const SAFE_TOKEN_PREFIXES = new Set([...OPENS_NOTHING, "sync", "resume", "pagination", "scroll"]);

const ENV_SECRET_SUFFIX = /(?:_SECRET|_TOKEN|_PASSWORD|_(?:API|ENCRYPTION|PRIVATE|SECRET|SECRET_ACCESS|SIGNING)_KEY)$/;
const ERROR_NAME_PATTERN = /(?:^err$|^error$|^cause$|^ex$|^exception$|Error$|Err$)/;

interface NoSensitiveOutputOptions {
  readonly sensitiveWords?: readonly string[];
  readonly contextNames?: readonly string[];
  readonly forbidErrorInResponses?: boolean;
  readonly forbidErrorMessageInLogs?: boolean;
  /** More words that a log may not hold, such as `phone`. They come on top of `sensitiveWords`. */
  readonly extraSensitiveWords?: readonly string[];
  /** More functions that write a log or send telemetry: `track`, `telemetry.capture`. */
  readonly extraLogCallees?: readonly string[];
  /** Report a whole `error` or `error.cause` in a log: it can carry headers, tokens and the values of a query. */
  readonly checkErrors?: boolean;
}

/** Everyone may have these, so their PEM opens nothing. */
const OPEN_PEMS = new Set(["ca", "cert", "certificate", "chain", "crt", "csr", "public", "root"]);

/** `signingKeyPem` and `JWT_PRIVATE_PEM`. A plain `pem` doesn't say what it holds. */
function namesKeyPem(name: string): boolean {
  const words = splitWords(name);
  return words.length > 1 && words.at(-1) === "pem" && !words.some((word) => OPEN_PEMS.has(word));
}

/** `secret.secret_name`, `token.expiresAt`: the field describes the secret it belongs to and does not hold it. */
function describesValue(name: string): boolean {
  const words = splitWords(name);
  const last = words.at(-1) ?? "";
  return SAFE_METADATA_WORDS.has(last) && (words.length === 1 || !VALUE_WORDS.has(last));
}

const lastTwo = (words: readonly string[]): string => words.slice(-2).join("");

/** The hash that a name ends in: `user.passwordHash`, `reset_token_hash` and `api_key_hash`. */
function secretHash(name: string): string | undefined {
  const words = splitWords(name);
  return SECRET_HASHES.find((hash) => hash === lastTwo(words) || hash === words.slice(-3).join(""));
}

function isSensitiveName(name: string, sensitiveWords: ReadonlySet<string>): boolean {
  const words = splitWords(name);
  if (words.length === 0) return false;
  const first = words[0];
  if (first !== undefined && SAFE_FLAG_PREFIXES.has(first)) return false;
  if (sensitiveWords.has(secretHash(name) ?? "")) return true;
  if (SAFE_METADATA_WORDS.has(words.at(-1) ?? "")) return false;
  if (words.at(-1) === "token" && SAFE_TOKEN_PREFIXES.has(words.at(-2) ?? "")) return false;

  const joined = words.join("");
  if (sensitiveWords.has(joined)) return true;
  return words.some((w) => sensitiveWords.has(w));
}

/**
 * An endpoint may hand a new token or key to its owner. No one gets a password or another request's cookie back, and a
 * reset token goes by email: in the answer, it lets anyone take over the account.
 */
const NEVER_ANSWERED = new Set([
  "authorization",
  "cookie",
  "jwtsecret",
  "passphrase",
  "passwd",
  "password",
  "privatekey",
  "resettoken",
  "totpsecret",
]);

function isAnswerable(name: string): boolean {
  const words = splitWords(name);
  if (secretHash(name) !== undefined || NEVER_ANSWERED.has(lastTwo(words))) return false;
  return !words.some((word) => NEVER_ANSWERED.has(word));
}

function isWholeEnvNode(node: AstNode): boolean {
  const name = getIdentifierName(node);
  if (name === "env") return true;
  if (node.type === "MemberExpression") {
    const prop = getMemberPropertyName(node);
    const objName = getIdentifierName(unwrapExpression(node.object));
    return prop === "env" && (objName === "process" || objName === "c" || objName === "ctx" || objName === "context");
  }
  return false;
}

/** `NODE_ENV`, `SENTRY_ENVIRONMENT`, and what a bundler gives to every visitor. A `DATABASE_URL` holds a password. */
const NAMES_ENVIRONMENT =
  /^(?:\w+_)?(?:ENV|ENVIRONMENT|MODE|STAGE)(?:_NAME)?$|^(?:NEXT_PUBLIC|VITE|PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY)_/;

/** `const env = process.env.NODE_ENV ?? "development"`: the name says env, and it holds the name of one. */
function isOneVariable(node: AstNode | null | undefined): boolean {
  const value = unwrapExpression(node);
  if (value?.type === "LogicalExpression") return isOneVariable(value.left) && isOneVariable(value.right);
  if (value?.type !== "MemberExpression") return value?.type === "Literal";
  const owner = unwrapExpression(value.object);
  const isName = NAMES_ENVIRONMENT.test(getMemberPropertyName(value) ?? "") && !isEnvSecretMember(value);
  return isName && owner !== undefined && isWholeEnvNode(owner);
}

function isWholeRequestNode(node: AstNode): boolean {
  const name = getIdentifierName(node);
  if (name === "req" || name === "request") return true;
  if (node.type === "MemberExpression") {
    const prop = getMemberPropertyName(node);
    const obj = unwrapExpression(node.object);
    const objName = getIdentifierName(obj);
    if (prop === "req" && (objName === "c" || objName === "ctx" || objName === "context")) return true;
    if (prop === "raw") return obj !== undefined && isWholeRequestNode(obj);
  }
  return node.type === "CallExpression" && isWholeHeadersCall(node);
}

/** `c.req.header()` with no name, and `Object.fromEntries(request.headers)`, `authorization` and `cookie` included. */
function isWholeHeadersCall(node: AstNode): boolean {
  const callee = unwrapExpression(node.callee);
  const method = getMemberPropertyName(callee);
  const owner = callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : undefined;
  const args = node.arguments ?? [];
  if (method === "header") return args.length === 0 && owner !== undefined && isWholeRequestNode(owner);
  if (method !== "fromEntries") return false;
  const list = unwrapExpression(args[0]);
  const entries = list?.type === "CallExpression" ? unwrapExpression(list.callee) : undefined;
  const headers = getMemberPropertyName(entries) === "entries" ? unwrapExpression(entries?.object) : list;
  const from = getMemberPropertyName(headers) === "headers" ? unwrapExpression(headers?.object) : undefined;
  return from !== undefined && isWholeRequestNode(from);
}

function isEnvSecretMember(node: AstNode): boolean {
  if (node.type !== "MemberExpression") return false;
  const prop = getMemberPropertyName(node);
  if (prop === undefined || !(ENV_SECRET_SUFFIX.test(prop) || namesKeyPem(prop))) return false;
  const obj = unwrapExpression(node.object);
  return obj !== undefined && isWholeEnvNode(obj);
}

const BODY_READS = new Set(["arrayBuffer", "blob", "formData", "json", "parseBody", "text"]);
/** The parts of a request that `c.req.valid(part)` gives whole. */
const SENT_PARTS = new Set(["cookie", "form", "header", "json"]);

/** `await c.req.json()`, `c.req.valid("json")` and Express's `req.body`, with a password or whatever else was sent. */
function isWholeBody(node: AstNode): boolean {
  const read = node.type === "CallExpression" ? unwrapExpression(node.callee) : node;
  const owner = read?.type === "MemberExpression" ? unwrapExpression(read.object) : undefined;
  if (owner === undefined || !isWholeRequestNode(owner)) return false;
  const name = getMemberPropertyName(read) ?? "";
  if (node.type !== "CallExpression") return name === "body";
  return name === "valid" ? SENT_PARTS.has(getStringValue(node.arguments?.[0]) ?? "") : BODY_READS.has(name);
}

/** `authorization` in `c.req.header("authorization")` and `request.headers.get("authorization")`. */
function sentSecret(node: AstNode): string | undefined {
  const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
  if (callee?.type !== "MemberExpression" || node.arguments?.length !== 1) return undefined;
  const owner = unwrapExpression(callee.object);
  const isRequest = owner !== undefined && isWholeRequestNode(owner);
  const method = getMemberPropertyName(callee);
  if (!(isRequest && method === "header") && !((isRequest || nameOf(owner) === "headers") && method === "get")) {
    return undefined;
  }
  const header = getStringValue(node.arguments[0]);
  return header !== undefined && namesSecret(header) ? header : undefined;
}

/** `Error` and the like: anything can throw one, so nobody chose its message for a visitor. */
const BUILT_IN_ERROR = /^(?:Aggregate|Eval|Range|Reference|Syntax|Type|URI)?Error$/;
/** A driver writes these for the developer: they quote the query, its values and the names of columns. */
const DATABASE_ERROR = /^(?:Database|Drizzle|Mongo|Neon|Postgres|Prisma|Query|Sql)/i;

function isOwnErrorType(name: string): boolean {
  return !BUILT_IN_ERROR.test(name) && !DATABASE_ERROR.test(name);
}

/** `err instanceof AppError` for this very `err`, with a class that the project wrote to be shown. */
function isOwnErrorTest(node: AstNode, name: string): boolean {
  if (node.type !== "BinaryExpression" || node.operator !== "instanceof") return false;
  return getIdentifierName(unwrapExpression(node.left)) === name && isOwnErrorType(nameOf(node.right) ?? "Error");
}

/** What the calls in this file pass for the parameter `name`. */
function passed(name: AstNode, context: RuleContext): readonly AstNode[] {
  const { node: fn, name: param } = findVariable(name, context)?.defs?.[0] ?? {};
  const index = param === undefined ? -1 : (fn?.params?.indexOf(param) ?? -1);
  const called = fn?.id ?? (fn?.parent?.type === "VariableDeclarator" ? fn.parent.id : undefined);
  if (index < 0 || !isAstNode(called)) return [];
  return (findVariable(called, context)?.references ?? []).flatMap(({ identifier: { parent } }) => {
    const argument = parent?.type === "CallExpression" ? parent.arguments?.[index] : undefined;
    return argument === undefined ? [] : [argument];
  });
}

/** `String(err)`, `err.message`, `` `Failed: ${err}` `` and `err.toString()`, also through a const. */
function tellsError(text: AstNode, context: RuleContext): boolean {
  let tells = false;
  walkAst(resolveConstExpr(text, context), (node) => {
    tells ||= /^(?:message|stack)$/.test(getMemberPropertyName(node) ?? "");
    tells ||= node.type === "CallExpression" && getIdentifierName(node.callee) === "String";
    // The error itself, where a text is made of it.
    const isCaught = node.type === "Identifier" && findVariable(node, context)?.defs?.[0]?.node?.type === "CatchClause";
    tells ||=
      isCaught && (node.parent?.type === "TemplateLiteral" || getMemberPropertyName(node.parent) === "toString");
    return !tells;
  });
  return tells;
}

/**
 * `err.message = e.message`, `err.cause = e` and `Object.assign(err, e)`, also by another name of the same error. Only what
 * goes into the `part` that is sent counts, or into any part of a whole error.
 */
function isFilledLater(
  name: AstNode | undefined,
  part: string | undefined,
  context: RuleContext,
  seen = new Set<ScopeVariable>(),
): boolean {
  const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
  if (variable === undefined || seen.has(variable)) return false;
  seen.add(variable);
  const source = variable.defs?.[0]?.node;
  if (source?.type === "VariableDeclarator" && isFilledLater(unwrapExpression(source.init), part, context, seen))
    return true;
  return variable.references.some(({ identifier }) => {
    const use = closest(identifier, ({ parent }) => parent == null || !isTransparentWrapper(parent));
    const { parent } = use ?? {};
    if (parent?.type === "VariableDeclarator") return isFilledLater(parent.id ?? undefined, part, context, seen);
    if (parent?.type === "CallExpression") {
      const isGiven = parent.arguments?.[0] === use;
      return isGiven && /^(?:Object|Reflect)$/.test(getRootIdentifierName(parent.callee) ?? "");
    }
    const field = getMemberPropertyName(parent);
    return (part === undefined || field === undefined || field === part) && mutates(identifier, false, context);
  });
}

/** An error of the project's own class: made here of fixed texts, by its declared type or by the `instanceof` around the read. */
function isOwnError(node: AstNode, name: string, context: RuleContext): boolean {
  const made = resolveConstExpr(node, context);
  const texts = made?.type === "NewExpression" ? (made.arguments ?? []) : [];
  if (texts.length > 0 && texts.every(isConstantLiteral) && isOwnErrorType(nameOf(made?.callee) ?? "Error"))
    return true;
  const type = findVariable(node, context)?.defs?.[0]?.name?.typeAnnotation?.typeAnnotation;
  // `error: "expired" | "used"`, and `error: string` when no caller in this file passes on what it caught.
  const choices = type?.type === "TSUnionType" ? (type.types ?? []) : [type];
  if (choices.every((choice) => choice?.type === "TSLiteralType")) return true;
  if (type?.type === "TSStringKeyword") return !passed(node, context).some((text) => tellsError(text, context));
  if (type?.type === "TSTypeReference") return isOwnErrorType(getIdentifierName(type.typeName) ?? "Error");
  return isGuarded(node, context, (part, negated) => !negated && isOwnErrorTest(part, name));
}

/** What hands an error to its callback: `load().catch((e) => ...)`, and Hono's `app.onError((e, c) => ...)`. */
const ERROR_CALLBACKS = new Set(["catch", "onError"]);

/** The errors that the callbacks around this node got. */
function callbackErrors(node: AstNode): string[] {
  const names: string[] = [];
  for (let fn = enclosingFunction(node); fn !== undefined; fn = enclosingFunction(fn)) {
    const call = fn.parent;
    if (call?.type !== "CallExpression" || !ERROR_CALLBACKS.has(nameOf(unwrapExpression(call.callee)) ?? "")) continue;
    if (call.arguments?.[0] === fn) names.push(getIdentifierName(fn.params?.[0]) ?? "");
  }
  return names;
}

/** `const error = isOwn ? e.code : "FAILED"`: the name says error, and it holds a code or a text of the program. */
function isFixedCode(node: AstNode | null | undefined): boolean {
  const value = unwrapExpression(node);
  if (value?.type === "ConditionalExpression") {
    return isAstNode(value.consequent) && isFixedCode(value.consequent) && isFixedCode(value.alternate);
  }
  return value?.type === "Literal" || getMemberPropertyName(value) === "code";
}

/** `error`, or the variable of a `catch`. A visitor may read the message of the project's own error, never its stack. */
function isErrorValue(node: AstNode | null | undefined, cfg: InspectConfig, part?: string): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  const name = getIdentifierName(target);
  if (name === undefined || !(ERROR_NAME_PATTERN.test(name) || cfg.catchParams.has(name))) return false;
  if (!cfg.catchParams.has(name) && isFixedCode(resolveConstExpr(target, cfg.context))) return false;
  if (cfg.sink === "log" || part === "stack" || isFilledLater(target, part, cfg.context)) return true;
  return !isOwnError(target, name, cfg.context);
}

/** `message` and `trace` in `catch ({ message, stack: trace })`. */
function isCaughtText(name: AstNode, context: RuleContext): boolean {
  const defined = findVariable(name, context)?.defs?.[0];
  if (defined?.node?.type !== "CatchClause") return false;
  const holder = defined.name?.parent;
  // `{ message = "none" }` has the default between the name and its key.
  const property = holder?.type === "AssignmentPattern" ? holder.parent : holder;
  return /^(?:message|stack)$/.test(getPropertyName(property?.key, property?.computed === true) ?? "");
}

function isRedactedMakeCall(node: AstNode): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  return (
    callee?.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(callee.object)) === "Redacted" &&
    getMemberPropertyName(callee) === "make"
  );
}

const FLUENT_RESPONSE_CHAIN = new Set(["status", "code", "header", "type", "setHeader"]);

const TRANSPARENT_STRING_METHODS = new Set([
  "toString",
  "slice",
  "substring",
  "trim",
  "concat",
  "replace",
  "toLowerCase",
  "toUpperCase",
]);

function unwrapFluentReceiverName(rawObj: AstNode | null | undefined): string | undefined {
  let cur = unwrapExpression(rawObj);
  for (let depth = 0; depth < 5 && cur !== undefined; depth += 1) {
    const id = getIdentifierName(cur);
    if (id !== undefined) return id;
    if (cur.type === "MemberExpression") {
      return getMemberPropertyName(cur);
    }
    if (cur.type === "CallExpression") {
      const innerCallee = unwrapExpression(cur.callee);
      if (
        innerCallee?.type === "MemberExpression" &&
        FLUENT_RESPONSE_CHAIN.has(getMemberPropertyName(innerCallee) ?? "")
      ) {
        cur = unwrapExpression(innerCallee.object);
        continue;
      }
    }
    break;
  }
  return undefined;
}

const TYPE_ONLY_DECLS = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration", "TSTypeParameter"]);

function isTypeOnlyDef(defNode: AstNode | undefined): boolean {
  if (defNode === undefined) return false;
  if (TYPE_ONLY_DECLS.has(defNode.type)) return true;
  return defNode.importKind === "type" || defNode.parent?.importKind === "type";
}

/**
 * Next.js's `NextResponse`, or the platform's own `Response`, and no value of that name that the file has or imports
 * (type-only declarations don't shadow it).
 */
function isResponseClass(node: AstNode | undefined, context: RuleContext): boolean {
  const imported = importedName(node, context);
  if (imported?.from === "next/server") return imported.name === "NextResponse";
  if (!isGlobalOrBareIdentifier(node, "Response")) return false;
  if (node?.type !== "Identifier") return true;
  const defs = findVariable(node, context)?.defs ?? [];
  return !defs.some((def) => !isTypeOnlyDef(def.node));
}

/** `this.telemetry.capture`, and `getTelemetry.capture` for `getTelemetry().capture`. */
function calleePath(node: AstNode | null | undefined): string {
  const target = unwrapExpression(node);
  if (target?.type === "CallExpression") return calleePath(target.callee);
  const name = nameOf(target) ?? "";
  return target?.type === "MemberExpression" ? `${calleePath(target.object)}.${name}` : name;
}

function classifySink(
  node: AstNode,
  contextNames: ReadonlySet<string>,
  extraLogCallees: readonly string[],
  context: RuleContext,
): "log" | "response" | undefined {
  if (node.type === "NewExpression" && isResponseClass(unwrapExpression(node.callee), context)) return "response";
  if (node.type !== "CallExpression") return undefined;
  if (extraLogCallees.length > 0) {
    const path = `.${calleePath(node.callee)}`;
    if (extraLogCallees.some((name) => path.endsWith(`.${name}`))) return "log";
  }
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return undefined;

  const prop = getMemberPropertyName(callee);
  if (prop === undefined) return undefined;
  const obj = unwrapExpression(callee.object);
  const objName = getIdentifierName(obj);

  if (prop === "json" && isResponseClass(obj, context)) return "response";
  if (RESPONSE_METHODS.has(prop)) {
    const rootName = unwrapFluentReceiverName(obj);
    if (rootName !== undefined && contextNames.has(rootName)) return "response";
  }
  if (objName === "Effect" && EFFECT_LOG_METHODS.has(prop)) return "log";
  if (LOG_METHODS.has(prop)) {
    // `logger`, `c.var.logger` or `c.get("logger")`.
    const isGetter = obj?.type === "CallExpression" && getMemberPropertyName(unwrapExpression(obj.callee)) === "get";
    const logOwner = objName ?? (isGetter ? getStringValue(obj.arguments?.[0]) : getMemberPropertyName(obj));
    if (logOwner !== undefined && LOG_OBJECTS.has(logOwner)) return "log";
  }
  if (
    prop === "write" &&
    obj?.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(obj.object)) === "process" &&
    (getMemberPropertyName(obj) === "stdout" || getMemberPropertyName(obj) === "stderr")
  ) {
    return "log";
  }
  return undefined;
}

interface InspectConfig {
  readonly context: RuleContext;
  readonly sink: "log" | "response";
  /** The value is the whole text of an answer, as in `new Response(token)`: no key says that it is handed over. */
  readonly isBody?: boolean;
  readonly sensitiveWords: ReadonlySet<string>;
  readonly catchParams: ReadonlySet<string>;
  readonly forbidErrorInResponses: boolean;
  readonly forbidErrorMessageInLogs: boolean;
  /** On for a log only: an answer has checks of its own for an error. */
  readonly checkErrors: boolean;
  /** Each of the `extraSensitiveWords`, cut into words: ` phone number `. */
  readonly extraWords: readonly string[];
  /** Only a field of the value is written, as in `order.itemId`: what the whole of it holds doesn't matter. */
  readonly isOwner?: boolean;
  /** That field: `message` in `error.message`. */
  readonly part?: string | undefined;
  readonly report: (node: AstNode, messageId: string, data?: Record<string, string>) => void;
  /** The values that were read on the way through one const. `const fields = { ...fields }` leads back to itself. */
  readonly seen?: Set<AstNode>;
}

/** Made to be sent to the page: a CSRF token goes back in the next request, and a public key is for everyone. */
const FOR_THE_PAGE = new Set(["csrf", "public", "publishable", "xsrf"]);

/** `userPhone` and `phoneNumber` for `phone`, and neither `phoneVerified` nor `hasPhone`. */
function hasExtraWord(name: string, extraWords: readonly string[]): boolean {
  const words = splitWords(name);
  if (extraWords.length === 0 || SAFE_FLAG_PREFIXES.has(words[0] ?? "")) return false;
  const spaced = ` ${words.join(" ")} `;
  const isMetadata = SAFE_METADATA_WORDS.has(words.at(-1) ?? "");
  return extraWords.some((extra) => (isMetadata ? spaced.endsWith(extra) : spaced.includes(extra)));
}

function emitsSecret(name: string, cfg: InspectConfig): boolean {
  if (cfg.sink === "log" && (namesLoginCode(name) || namesKeyPem(name) || hasExtraWord(name, cfg.extraWords)))
    return true;
  if (!isSensitiveName(name, cfg.sensitiveWords)) return false;
  if (cfg.sink === "log" || !isAnswerable(name)) return true;
  // `tokenResponse.body` is what another server answered.
  return cfg.isBody === true && namesSecret(name) && !splitWords(name).some((word) => FOR_THE_PAGE.has(word));
}

/** They take a text. In `c.json(apiKey)` and `res.send(apiKey)`, the name can be a row's, with the columns it may show. */
const TAKES_TEXT = new Set(["body", "html", "text"]);

/** `new Response(token)` and `c.text(token)`. A `cache.put(key, new Response(token))` keeps it on the server. */
function isTextAnswer(sink: AstNode): boolean {
  if (sink.type !== "NewExpression") return TAKES_TEXT.has(nameOf(sink.callee) ?? "");
  return sink.parent?.type !== "CallExpression" || nameOf(sink.parent.callee) !== "put";
}

const VALUELESS_BINARY_OPS = new Set(["===", "!==", "==", "!=", "<", "<=", ">", ">=", "in", "instanceof"]);

function isRawUrlLogAccess(prop: string | undefined, obj: AstNode | undefined): boolean {
  if (prop === "searchParams") return true;
  if (prop === "url") return obj !== undefined && isWholeRequestNode(obj);
  if (prop === "href" || prop === "search") {
    const isNewUrl = obj?.type === "NewExpression" && getIdentifierName(unwrapExpression(obj.callee)) === "URL";
    const objName = getIdentifierName(obj)?.toLowerCase() ?? "";
    return isNewUrl || objName.includes("url") || objName.includes("req") || objName === "location";
  }
  return false;
}

function inspectMemberOutput(node: AstNode, cfg: InspectConfig): void {
  const prop = getMemberPropertyName(node);
  const obj = unwrapExpression(node.object);
  if (prop === "headers" && obj !== undefined && isWholeRequestNode(obj)) {
    cfg.report(node, "wholeRequest");
    return;
  }
  if (cfg.sink === "log" && isRawUrlLogAccess(prop, obj)) {
    cfg.report(node, "rawUrlInLog");
    return;
  }
  if ((prop === "message" || prop === "stack") && isErrorValue(node.object, cfg, prop)) {
    if (cfg.sink === "response" && cfg.forbidErrorInResponses) {
      cfg.report(node, "errorResponse");
      return;
    }
    if (cfg.sink === "log" && cfg.forbidErrorMessageInLogs) {
      cfg.report(node, "errorTextInLog");
      return;
    }
  }
  if (cfg.checkErrors && prop === "cause" && isErrorOrCause(obj, cfg)) {
    cfg.report(node, "errorObjectInLog");
    return;
  }
  if (prop !== undefined && emitsSecret(prop, cfg)) {
    cfg.report(node, "sensitiveValue", { name: prop });
    return;
  }
  // Recurse into receiver (for example `user.credentials.raw`) unless accessing safe metadata (`.length`, `.store_id`).
  if (prop !== undefined && !describesValue(prop)) {
    if (obj !== undefined && !isWholeEnvNode(obj) && !isWholeRequestNode(obj)) {
      inspectOutputExpr(obj, { ...cfg, isOwner: true, part: obj.type === "Identifier" ? prop : undefined });
    }
  }
}

/** `error`, `error.cause` and `error.cause.cause`. */
function isErrorOrCause(node: AstNode | undefined, cfg: InspectConfig): boolean {
  if (getMemberPropertyName(node) === "cause") return isErrorOrCause(unwrapExpression(node?.object), cfg);
  return isErrorValue(node, cfg);
}

/** The helpers that make a hash: `hashToken`, `sha256`, `crypto.hash`, `computeHash`, and the `digest` of `createHash`. */
const MAKES_HASH = /^(?:hash|hmac|digest|sha\d|(?:compute|create|derive|make)\w*(?:hash|hmac|digest))/i;

/** `hashToken(token)`, also behind an `await` or in a const. */
function makesHash(node: AstNode | undefined, context: RuleContext): boolean {
  let value = resolveConstExpr(node, context);
  if (value?.type === "AwaitExpression") value = unwrapExpression(value.argument);
  return value?.type === "CallExpression" && MAKES_HASH.test(nameOf(value.callee) ?? "");
}

/**
 * `const tokenHash = hashToken(token)`: a log line may name a token by a hash that this code makes, because nobody
 * guesses a random token. What a person picks is guessed, so `const pinHash = sha256(pin)` stays out of the log.
 */
function isHashMadeHere(names: readonly string[], node: AstNode | undefined, cfg: InspectConfig): boolean {
  if (cfg.sink !== "log" || names.some((name) => GUESSED_HASHES.includes(secretHash(name) ?? ""))) return false;
  return makesHash(node, cfg.context);
}

/** `{ pinHash: sha256(pin) }` and `{ password: hashPassword(password) }`: the key says that a person picked it. */
function isGuessedHash(key: string, value: AstNode | undefined, cfg: InspectConfig): boolean {
  const hash = secretHash(`${key}_hash`) ?? secretHash(key) ?? "";
  return GUESSED_HASHES.includes(hash) && makesHash(value, cfg.context);
}

/** `{ passwordHash: user.passwordHash }` and `{ passwordHash: hash }`. */
function isStoredHash(key: string, value: AstNode | undefined, cfg: InspectConfig): boolean {
  const name = getIdentifierName(value) ?? getMemberPropertyName(value) ?? "";
  const holdsHash =
    secretHash(name) !== undefined || (secretHash(key) !== undefined && splitWords(name).at(-1) === "hash");
  return holdsHash && !isHashMadeHere([key, name], value, cfg);
}

function inspectObjectOutput(node: AstNode, cfg: InspectConfig): void {
  for (const prop of node.properties ?? []) {
    if (prop.type === "SpreadElement") {
      inspectOutputExpr(prop.argument, cfg);
      continue;
    }
    if (prop.type !== "Property") continue;
    const unwrappedVal = isAstNode(prop.value) ? unwrapExpression(prop.value) : undefined;
    if (unwrappedVal !== undefined && isRedactedMakeCall(unwrappedVal)) continue;
    const key = getPropertyName(prop.key, Boolean(prop.computed));
    if (key !== undefined && emitsSecret(key, cfg)) {
      // A fixed text, such as "is too short", tells a visitor what to fix, and the hash of a token that the line makes
      // is for the server's own log.
      const isHidden =
        cfg.sink === "log"
          ? hidesSecret(unwrappedVal) && !isStoredHash(key, unwrappedVal, cfg) && !isGuessedHash(key, unwrappedVal, cfg)
          : unwrappedVal?.type === "Literal";
      if (isHidden) continue;
      cfg.report(prop, "sensitiveValue", { name: key });
      continue;
    }
    if (unwrappedVal !== undefined) inspectOutputExpr(unwrappedVal, cfg);
  }
}

/** `String(error)`, `JSON.stringify(body)`, `token.slice(0, 4)` and `c.req.header("authorization")`. */
function inspectCallOutput(node: AstNode, cfg: InspectConfig): void {
  const callee = unwrapExpression(node.callee);
  const calleeId = getIdentifierName(callee);
  if (calleeId === "String") {
    const firstArg = node.arguments?.[0];
    if (isErrorValue(firstArg, cfg)) {
      if (cfg.sink === "response" && cfg.forbidErrorInResponses) {
        cfg.report(node, "errorResponse");
        return;
      }
      if (cfg.sink === "log" && cfg.forbidErrorMessageInLogs) {
        cfg.report(node, "errorTextInLog");
        return;
      }
    }
    inspectOutputExpr(firstArg, cfg);
    return;
  }
  if (callee?.type === "MemberExpression") {
    const method = getMemberPropertyName(callee);
    const header = cfg.sink === "log" && cfg.isOwner !== true ? sentSecret(node) : undefined;
    if (header !== undefined) {
      cfg.report(node, "sensitiveValue", { name: header });
      return;
    }
    if (getIdentifierName(unwrapExpression(callee.object)) === "JSON" && /^(?:parse|stringify)$/.test(method ?? "")) {
      inspectOutputExpr(node.arguments?.[0], { ...cfg, isBody: false });
      return;
    }
    if (method !== undefined && TRANSPARENT_STRING_METHODS.has(method)) {
      inspectOutputExpr(callee.object, cfg);
    }
  }
}

function inspectCompoundOutput(node: AstNode, cfg: InspectConfig): void {
  if (node.type === "ObjectExpression") {
    inspectObjectOutput(node, { ...cfg, isBody: false });
    return;
  }
  if (node.type === "ArrayExpression") {
    for (const el of node.elements ?? []) {
      inspectOutputExpr(el?.type === "SpreadElement" ? el.argument : el, cfg);
    }
    return;
  }
  if (node.type === "TemplateLiteral") {
    for (const expr of node.expressions ?? []) inspectOutputExpr(expr, cfg);
    return;
  }
  if (node.type === "ConditionalExpression") {
    if (isAstNode(node.consequent)) inspectOutputExpr(node.consequent, cfg);
    inspectOutputExpr(node.alternate, cfg);
    return;
  }
  if (node.type === "LogicalExpression" || node.type === "BinaryExpression") {
    // `request && { path: request.path }` is the right side, or nothing.
    if (node.operator !== "&&") inspectOutputExpr(node.left, cfg);
    inspectOutputExpr(node.right, cfg);
    return;
  }
  if (node.type === "CallExpression") inspectCallOutput(node, cfg);
}

/** `token` in `const { token: text } = session`. */
function renamedFrom(node: AstNode, context: RuleContext): string | undefined {
  const holder = findVariable(node, context)?.defs?.[0]?.name?.parent;
  const property = holder?.type === "AssignmentPattern" ? holder.parent : holder;
  return property?.type === "Property" ? getPropertyName(property.key, property.computed === true) : undefined;
}

/**
 * Reports `node` when it is another name for a secret or for the body of a request: `const text = password`,
 * `const from = c.req.header("authorization") ?? ""`. What a call makes of a secret is something else.
 */
function inspectAlias(node: AstNode, value: AstNode, cfg: InspectConfig): void {
  const { seen = new Set() } = cfg;
  if (value.type === "LogicalExpression" && value.operator !== "&&") {
    for (const side of [value.left, value.right]) {
      const part = resolveConstExpr(side, cfg.context);
      if (part === undefined || seen.has(part)) continue;
      seen.add(part);
      inspectAlias(node, part, { ...cfg, seen });
    }
    return;
  }
  const read = value.type === "AwaitExpression" ? unwrapExpression(value.argument) : value;
  if (read === undefined) return;
  if (isWholeBody(read)) {
    cfg.report(node, "wholeBody");
    return;
  }
  if (isEnvSecretMember(read)) {
    cfg.report(node, "envSecret");
    return;
  }
  const isName = value.type === "Identifier" || value.type === "MemberExpression";
  const name = isName ? (renamedFrom(value, cfg.context) ?? nameOf(value)) : sentSecret(read);
  if (name === undefined || (isName && !emitsSecret(name, cfg))) return;
  cfg.report(node, "sensitiveValue", { name });
}

/** `const message = error.message` in an answer, and `const fields = { password }` in a log. */
function inspectConst(node: AstNode, cfg: InspectConfig): void {
  const value = resolveConstExpr(node, cfg.context);
  const { seen = new Set() } = cfg;
  if (value === undefined || seen.has(value)) return;
  seen.add(value);
  if (cfg.sink === "log") {
    if (value.type === "ObjectExpression") inspectObjectOutput(value, { ...cfg, seen });
    else if (cfg.isOwner !== true) inspectAlias(node, value, { ...cfg, seen });
    return;
  }
  if (value === node) return;
  // The name of any other const is what its author says about it. The text of an error stays one under each name.
  let isReported = false;
  inspectOutputExpr(value, {
    ...cfg,
    seen,
    report: (_, messageId) => {
      if (messageId !== "errorResponse" || isReported) return;
      isReported = true;
      cfg.report(node, messageId);
    },
  });
}

function inspectNameOutput(node: AstNode, cfg: InspectConfig): void {
  if (cfg.checkErrors && cfg.isOwner !== true && isErrorValue(node, cfg)) {
    cfg.report(node, "errorObjectInLog");
    return;
  }
  const isCaught = isCaughtText(node, cfg.context);
  if (cfg.sink === "response" && cfg.forbidErrorInResponses && (isCaught || isErrorValue(node, cfg, cfg.part))) {
    cfg.report(node, "errorResponse");
    return;
  }
  if (cfg.sink === "log" && cfg.forbidErrorMessageInLogs && isCaught) {
    cfg.report(node, "errorTextInLog");
    return;
  }
  const name = getIdentifierName(node);
  if (name !== undefined && emitsSecret(name, cfg)) {
    if (secretHash(name) === undefined || !isHashMadeHere([name], node, cfg)) {
      cfg.report(node, "sensitiveValue", { name });
    }
    return;
  }
  inspectConst(node, { ...cfg, part: undefined });
}

function inspectOutputExpr(rawNode: AstNode | null | undefined, cfg: InspectConfig): void {
  const whole = unwrapExpression(rawNode);
  const node = whole?.type === "AwaitExpression" ? unwrapExpression(whole.argument) : whole;
  if (node === undefined || isRedactedMakeCall(node)) return;
  if (node.type === "UnaryExpression" && (node.operator === "typeof" || node.operator === "!")) return;
  if (node.type === "BinaryExpression" && VALUELESS_BINARY_OPS.has(node.operator ?? "")) return;

  if (isWholeEnvNode(node)) {
    if (isOneVariable(resolveConstExpr(node, cfg.context))) return;
    cfg.report(node, "wholeEnv");
    return;
  }
  if (isEnvSecretMember(node)) {
    cfg.report(node, "envSecret");
    return;
  }
  if (isWholeRequestNode(node)) {
    cfg.report(node, "wholeRequest");
    return;
  }
  if (cfg.sink === "log" && cfg.isOwner !== true && isWholeBody(node)) {
    cfg.report(node, "wholeBody");
    return;
  }
  if (node.type === "MemberExpression") {
    inspectMemberOutput(node, cfg);
    return;
  }
  if (node.type === "Identifier") {
    inspectNameOutput(node, cfg);
    return;
  }
  inspectCompoundOutput(node, cfg);
}

export const noSensitiveOutput: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow leaking whole `env`, whole `req`, environment secrets, raw error internals in HTTP responses, or sensitive credentials into logs, telemetry, or responses.",
    },
    messages: {
      wholeEnv:
        "Do not pass the entire `env` object to logs or HTTP responses; it contains secrets and runtime credentials.",
      envSecret:
        "Do not emit an environment secret (`*_SECRET`, `*_TOKEN`, `*_KEY`, `*_PASSWORD`) into logs or HTTP responses.",
      wholeRequest:
        "Do not pass the entire request object (`req`/`request`) to logs or HTTP responses; it includes `Authorization` and `Cookie` headers. Pick explicit safe fields (`method`, `path`).",
      wholeBody:
        "Do not log the whole body of a request: it holds whatever was sent, a password included. Log the fields you need by name.",
      errorObjectInLog:
        "Do not log a whole error or its `cause` when `checkErrors` is on: it can carry headers, tokens and the values of a query. Log its name and a code.",
      rawUrlInLog:
        "Do not log full request URLs or query strings (`req.url`, `.search`, `.searchParams`, `url.href`), which often carry OAuth codes, magic-link tokens, or signed credentials. Log `.pathname` or `c.req.path` instead.",
      errorResponse:
        "Do not send internal `error.message` or `error.stack` directly in HTTP responses; map errors to a safe public code and message.",
      bunDevelopmentServer:
        "`development` turns on Bun's development error page, which sends the error message, stack trace, source code and file paths to whoever made the request. Run `bun --hot` locally instead, which turns development mode on for that run only, or set an `error` handler, whose response replaces the page.",
      errorTextInLog:
        "Do not log raw `error.message` or `error.stack` directly when `forbidErrorMessageInLogs` is enabled; log a structured error code instead.",
      sensitiveValue:
        "Avoid emitting sensitive field or value `{{name}}` to logs or HTTP responses. Redact or omit it before output.",
    },
    schema: [
      {
        type: "object",
        properties: {
          sensitiveWords: { type: "array", items: { type: "string" } },
          contextNames: { type: "array", items: { type: "string" } },
          forbidErrorInResponses: { type: "boolean" },
          forbidErrorMessageInLogs: { type: "boolean" },
          extraSensitiveWords: { type: "array", items: { type: "string", minLength: 1 } },
          extraLogCallees: { type: "array", items: { type: "string", minLength: 1 } },
          checkErrors: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoSensitiveOutputOptions;
    const sensitiveWords = new Set<string>(
      options.sensitiveWords !== undefined
        ? options.sensitiveWords.map((w) => w.toLowerCase())
        : DEFAULT_SENSITIVE_WORDS,
    );
    const contextNames = new Set<string>(options.contextNames ?? DEFAULT_CONTEXT_NAMES);
    const forbidErrorInResponses = options.forbidErrorInResponses !== false;
    const forbidErrorMessageInLogs = options.forbidErrorMessageInLogs === true;
    const { extraLogCallees = [], checkErrors = false } = options;
    const extraWords = (options.extraSensitiveWords ?? []).map((word) => ` ${splitWords(word).join(" ")} `);
    const catchParamStack: (string | undefined)[] = [];

    const visitSink = (node: AstNode): void => {
      const sink = classifySink(node, contextNames, extraLogCallees, context);
      if (sink === undefined) return;
      const args = node.arguments ?? [];
      // For `new Response(body, init)` and `c.json(body, status)`, inspect the body arg(s).
      const inspectedArgs = sink === "response" ? args.slice(0, 1) : args;
      const catchParams = new Set(callbackErrors(node));
      for (const name of catchParamStack) {
        if (name !== undefined) catchParams.add(name);
      }
      const cfg: InspectConfig = {
        context,
        sink,
        isBody: sink === "response" && isTextAnswer(node),
        sensitiveWords,
        catchParams,
        forbidErrorInResponses,
        forbidErrorMessageInLogs,
        // `Sentry.captureException(error)`: a crash reporter has nothing to group without the error itself.
        checkErrors: checkErrors && sink === "log" && nameOf(node.callee) !== "captureException",
        extraWords,
        report: (target, messageId, data) => {
          if (data !== undefined) {
            context.report({ node: target, messageId, data });
          } else {
            context.report({ node: target, messageId });
          }
        },
      };
      for (const arg of inspectedArgs) {
        inspectOutputExpr(arg.type === "SpreadElement" ? arg.argument : arg, cfg);
      }
    };

    // `Bun.serve({ development: true })` with no `error` handler answers a thrown error with source code and paths.
    const bunTracker = createBunTracker();
    const checkBunServer = (optionsNode: AstNode | null | undefined): void => {
      const serverOptions = resolveConstExpr(optionsNode, context);
      if (serverOptions?.type !== "ObjectExpression" || getObjectProperty(serverOptions, "error") !== undefined) return;
      // A spread may bring an `error` handler or turn `development` off.
      if ((serverOptions.properties ?? []).some((property) => property.type === "SpreadElement")) return;
      const development = getObjectProperty(serverOptions, "development");
      if (!isAstNode(development?.value)) return;
      const value = resolveConstExpr(development.value, context);
      if (value?.type === "ObjectExpression" || resolveStaticBoolean(value, context) === true) {
        context.report({ node: development, messageId: "bunDevelopmentServer" });
      }
    };

    return {
      ImportDeclaration(node) {
        bunTracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        bunTracker.onVariableDeclarator(node);
      },
      // `export default { fetch, development: true }` is a Bun server when the file is the entry point.
      ExportDefaultDeclaration(node) {
        const declaration = resolveConstExpr(node.declaration, context);
        if (
          forbidErrorInResponses &&
          declaration?.type === "ObjectExpression" &&
          (getObjectProperty(declaration, "fetch") !== undefined ||
            getObjectProperty(declaration, "routes") !== undefined)
        ) {
          checkBunServer(declaration);
        }
      },
      CallExpression(node) {
        if (forbidErrorInResponses && resolveBunApi(node.callee, bunTracker, context) === "serve") {
          checkBunServer(node.arguments?.[0]);
        }
        visitSink(node);
      },
      CatchClause(node) {
        catchParamStack.push(getIdentifierName(node.param));
      },
      "CatchClause:exit"() {
        catchParamStack.pop();
      },
      NewExpression: visitSink,
    };
  },
};
