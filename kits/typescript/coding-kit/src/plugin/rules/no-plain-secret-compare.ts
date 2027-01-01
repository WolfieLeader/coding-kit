import {
  closest,
  enclosingFunction,
  getIdentifierName,
  findVariable,
  getBlockStatements,
  getMemberPropertyName,
  getObjectProperty,
  getRootIdentifierName,
  getStringValue,
  importedName,
  isAstNode,
  isNullishOrEmpty,
  isTestFile,
  resolveConstExpr,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
  answersRequests,
  nameOf,
} from "../ast.ts";
import { leaves, letsAnyTextIn, originOf } from "../origin.ts";
import { namesSecret } from "../sensitive-names.ts";

const EQUALITY_OPERATORS = new Set(["===", "!==", "==", "!="]);

/** What a name ends in when it holds something to prove who sent a request, next to the names every rule calls secret. */
const PROOFS = new Set(["accesskey", "authheader", "hmac", "signature"]);

const NON_SECRET_TOKEN_QUALIFIERS = new Set([
  "page",
  "continuation",
  "cursor",
  "sync",
  "resume",
  "scroll",
  "cancel",
  "cancellation",
  "abort",
  "ast",
  "lex",
  "lexer",
  "syntax",
  "design",
  "color",
  "theme",
  "css",
  "prompt",
  "completion",
]);

/** What proves that someone is who they say, once: `otpCode`, `resetCode`. A `statusCode` and a `countryCode` prove nothing. */
const LOGIN_CODE =
  /(?:^| )(?:[ht]?otp|passcode|pin|(?:[ht]?otp|auth|backup|email|login|mfa|one time|pin|recovery|reset|security|sms|tfa|two factor|verification) code)$/;
/** A password is guessed from its hash. A `tokenHash` is how a random token is looked up. */
const PASSWORD_HASH =
  /(?:^| )(?:(?:otp|passphrase|passwd|password|pin) hash|hashed (?:passphrase|passwd|password|pin))$/;

/** `token` for `token2`: the second of two secrets is one too. */
const withoutNumber = (name: string): string => name.replace(/(?<!\d)_?\d+$/, "");

/** `Step.Otp` is the name of a step, and `hasOtp` says yes or no. `EXPECTED_OTP` holds a code. */
export function namesLoginCode(name: string): boolean {
  return (
    !/^(?:[A-Z][A-Z_\d]*[a-z]|(?:has|is)(?![a-z]))/.test(name) &&
    LOGIN_CODE.test(splitWords(withoutNumber(name)).join(" "))
  );
}

function isExplicitlyNonSecretToken(name: string): boolean {
  const words = splitWords(withoutNumber(name));
  const wordSet = new Set(words);
  if (!wordSet.has("token")) return false;
  return words.some((word) => NON_SECRET_TOKEN_QUALIFIERS.has(word));
}

/** The end of a list's name: `tokens`, `hashes`. */
const PLURAL = /(?<=[cs]h)es$|s$/i;

/** The words of a name for `extraSecretNames`, the same for one and for a list: `code hash` for `codeHashes`. */
const plainWords = (name: string): string => splitWords(withoutNumber(name).replace(PLURAL, "")).join(" ");

function isSecretLikeName(name: string): boolean {
  const words = splitWords(withoutNumber(name));
  if (PROOFS.has(words.at(-1) ?? "") || PROOFS.has(words.slice(-2).join(""))) return true;
  return namesLoginCode(name) || namesSecret(withoutNumber(name)) || PASSWORD_HASH.test(words.join(" "));
}

/** `text.split(" ")` and `lexer.tokenize(text)`: the tokens of a text are its words. */
const CUTS_TEXT = /^(?:lex|match|matchAll|parse|scan|split|tokeni[sz]e)/;

function isCutFromText(list: AstNode | null | undefined, context: RuleContext): boolean {
  let isCut = false;
  walkAst(resolveConstExpr(list, context), (node) => {
    isCut ||= node.type === "CallExpression" && CUTS_TEXT.test(nameOf(node.callee) ?? "");
    return !isCut;
  });
  return isCut;
}

/** `API_TOKENS` in `process.env.API_TOKENS`, `env["API_TOKENS"]` and `Deno.env.get("API_TOKENS")`. */
const ENV_NAME = /\benv(?:\.get\(\s*["'`]|\[\s*["'`]|\.)([A-Z]\w*)/;

/** `token` for `tokens`, when a list with this name holds secrets. */
function secretInList(list: AstNode | null | undefined, known: Names, context: RuleContext): string | undefined {
  const secretOf = (name: string): string | undefined => {
    const one = name.replace(PLURAL, "");
    return one !== name && known.isSecret(one) && !isExplicitlyNonSecretToken(one) ? one : undefined;
  };
  const named = secretOf(nameOf(list) ?? "");
  if (!isCutFromText(list, context)) return named;
  // The words of a text are no secrets, and `process.env.API_TOKENS.split(",")` is a list of them by any name.
  const source = resolveConstExpr(list, context);
  const held = secretOf(ENV_NAME.exec(source === undefined ? "" : context.sourceCode.getText(source))?.[1] ?? "");
  return held === undefined ? undefined : (named ?? held);
}

/** `["if", "else"]`, and `[...KEYWORDS, "=>"]`: a list of texts that the code writes out. An empty one gets its items later. */
function isFixedList(list: AstNode | undefined, context: RuleContext, depth = 0): boolean {
  // `const tokens = [...tokens]` leads back to itself.
  if (list?.type !== "ArrayExpression" || depth > 4) return false;
  const items = list.elements ?? [];
  return (
    items.length > 0 &&
    items.every((item) =>
      item?.type === "SpreadElement"
        ? isFixedList(resolveConstExpr(item.argument, context), context, depth + 1)
        : getStringValue(resolveConstExpr(item, context)) !== undefined,
    )
  );
}

/** `new Set(["if", "else"])`. */
function isFixedSet(set: AstNode | null | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(set, context);
  return made?.type === "NewExpression" && isFixedList(resolveConstExpr(made.arguments?.[0], context), context);
}

/** What a name ends in when it says which secret is meant, and holds none: `secretName`, `row.id`. */
const LABEL_WORDS = new Set(["name", "type", "kind", "id"]);

/** The value that `Buffer.from(x)` or a `TextEncoder`'s `encode(x)` turns into bytes, so the secret's name shows. */
function bytesSource(node: AstNode | undefined, context: RuleContext): AstNode | undefined {
  if (node?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const method = getMemberPropertyName(callee);
  if (method === "from" && getIdentifierName(unwrapExpression(callee.object)) === "Buffer") return node.arguments?.[0];
  if (method !== "encode") return undefined;
  const encoder = resolveConstExpr(callee.object, context);
  return encoder?.type === "NewExpression" && getIdentifierName(unwrapExpression(encoder.callee)) === "TextEncoder"
    ? node.arguments?.[0]
    : undefined;
}

/** A command-line argument: read from `process.argv`, or tested for a leading dash. Whoever runs the command typed it. */
function isCommandLineArgument(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target === undefined || getIdentifierName(target) === undefined) return false;
  const variable = findVariable(target, context);
  const init = variable?.defs?.[0]?.node?.init;
  if (isAstNode(init) && /^(?:globalThis\.)?process\.argv\b/.test(context.sourceCode.getText(init))) return true;
  return (variable?.references ?? []).some(({ identifier }) => {
    const member = identifier.parent;
    if (member?.type !== "MemberExpression" || member.object !== identifier) return false;
    const call = member.parent;
    return (
      getMemberPropertyName(member) === "startsWith" &&
      call?.type === "CallExpression" &&
      getStringValue(call.arguments?.[0])?.startsWith("-") === true
    );
  });
}

/** The value behind bytes from `Buffer.from(x)` or `encode(x)`, inline or held in a const. */
function heldBytesSource(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = unwrapExpression(node);
  return bytesSource(getIdentifierName(target) === undefined ? target : resolveConstExpr(target, context), context);
}

/** The value behind `bytes.toString(...)` when the bytes come from `Buffer.from(x)` or `encode(x)`. */
function stringifiedBytesSource(call: AstNode, context: RuleContext): AstNode | undefined {
  const callee = unwrapExpression(call.callee);
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "toString"
    ? heldBytesSource(callee.object, context)
    : undefined;
}

/** `apiKey` for `config.apiKey`, and nothing for a label. */
function memberName(target: AstNode): string | undefined {
  const prop = getMemberPropertyName(target);
  // `METHODS.OTP` is the name of a method, and `env.OTP` holds a code.
  const isConstant = /^[A-Z][A-Z_\d]*$/.test(prop ?? "") && nameOf(target.object) !== "env";
  if (prop === undefined || (isConstant && namesLoginCode(prop))) return undefined;
  // `resume.token` and `page.token` say with their owner what kind of token it is.
  const owner = splitWords(nameOf(target.object) ?? "").at(-1) ?? "";
  return prop === "token" && NON_SECRET_TOKEN_QUALIFIERS.has(owner) ? `${owner}Token` : prop;
}

/** What a variable was made from: `process.env.API_SECRET` for `want`, and itself for a parameter. */
function madeFrom(name: AstNode, context: RuleContext, throughBytes: boolean): AstNode | undefined {
  const init = resolveConstExpr(name, context);
  return (throughBytes && init !== name ? bytesSource(init, context) : undefined) ?? init;
}

/**
 * Collect the names that say what an operand holds. With `throughBytes` (byte comparisons such as `.equals()`), look
 * through `Buffer.from(x)` and `encode(x)`, also when a const holds them: `const a = Buffer.from(token); a.equals(b)`.
 * Either way, `.toString()` of such bytes names `x`: `Buffer.from(token).toString("hex") === expected`.
 */
function extractComparableNames(
  node: AstNode | null | undefined,
  out: string[],
  context: RuleContext,
  throughBytes = false,
  depth = 0,
): void {
  if (depth > 4) return;
  const target = unwrapExpression(node);
  if (target === undefined) return;
  const ident = getIdentifierName(target);
  if (ident !== undefined) {
    out.push(ident);
    const source = madeFrom(target, context, throughBytes);
    if (source !== target) extractComparableNames(source, out, context, throughBytes, depth + 1);
    return;
  }
  const source = throughBytes ? bytesSource(target, context) : undefined;
  if (source !== undefined) {
    extractComparableNames(source, out, context, throughBytes, depth + 1);
    return;
  }
  if (target.type === "MemberExpression") {
    const prop = memberName(target);
    if (prop !== undefined) out.push(prop);
    return;
  }
  if (target.type === "TemplateLiteral") {
    for (const q of target.quasis ?? []) {
      const raw = (q.value.cooked ?? q.value.raw).trim();
      if (/\bbearer\b/i.test(raw)) out.push("bearer");
    }
    for (const expr of target.expressions ?? []) {
      extractComparableNames(expr, out, context, throughBytes, depth + 1);
    }
    return;
  }
  if (target.type === "BinaryExpression" && target.operator === "+") {
    extractComparableNames(target.left, out, context, throughBytes, depth + 1);
    extractComparableNames(target.right, out, context, throughBytes, depth + 1);
    return;
  }
  if (target.type === "CallExpression") {
    const bytes = stringifiedBytesSource(target, context);
    if (bytes !== undefined) {
      extractComparableNames(bytes, out, context, true, depth + 1);
      return;
    }
    // e.g. `req.header("Authorization")` or `headers.get("authorization")`
    const firstArgStr = getStringValue(target.arguments?.[0]);
    if (firstArgStr !== undefined && /authorization|api[-_]?key|signature|secret|token/i.test(firstArgStr)) {
      out.push(firstArgStr);
    }
    return;
  }
  const str = getStringValue(target);
  if (str !== undefined && /\bbearer\s/i.test(str)) {
    out.push("bearer");
  }
}

const NON_SECRET_STATUS_LITERALS = new Set([
  "error",
  "failed",
  "success",
  "matched",
  "mismatched",
  "valid",
  "invalid",
  "expired",
  "missing",
  "absent",
  "present",
  "pending",
  "active",
  "inactive",
  "revoked",
  "used",
  "unused",
  "consumed",
  "redeemed",
  "verified",
  "unverified",
  "accepted",
  "rejected",
  "denied",
  "allowed",
  "blocked",
  "unknown",
  "disabled",
  "enabled",
  "skipped",
  "ready",
  "not_found",
  "not-found",
  "rate_limited",
  "rate-limited",
  "unauthorized",
  "forbidden",
]);

/** Words that make a literal a credential. A token or signature equal to a literal is often a lexer's, or a file's magic bytes. */
const CREDENTIAL_WORDS = new Set(["password", "passwd", "secret", "key", "authorization", "header", "bearer"]);
/** Eight or more characters with a digit among the letters: nobody writes that for a lexer. */
const KEY_SHAPED = /^(?=.*\d)(?=.*[a-z])[\w.+/=-]{8,}$/i;
const PICKING_METHODS = new Set(["filter", "find", "findIndex", "findLast", "map", "some"]);
const PASSWORD_WORDS = new Set(["password", "passwd"]);
const CONFIRMING_WORDS = new Set(["confirm", "confirmation", "repeat", "repeated", "again", "retype"]);
const EXPECTING_WORDS = new Set(["expected", "stored", "actual", "computed", "valid", "correct", "configured"]);
/** Words of a value the program holds, not one the caller sent. */
const STORED_WORDS = new Set([
  "previous",
  "prev",
  "prior",
  "row",
  "record",
  "stored",
  "existing",
  "current",
  "saved",
  "persisted",
]);
/** Words of a value the program kept to see whether something changed: `cached.apiKey === apiKey`. */
const KEPT_WORDS = new Set(["cache", "cached", "current", "last", "next", "prev", "previous", "shown", "state"]);
/** Words of a value read from a request. */
const REQUEST_WORDS = new Set(["req", "request", "headers", "query", "cookies", "body", "params"]);
const ENUM_NAME = /^[A-Z]\w*(?:Type|Kind|Level|Status|State|Mode|Action|Enum)$/;

/** The words of a name, or of every part of `a.b.c` and `a.b(...)`. */
function wordsOf(node: AstNode | null | undefined): string[] {
  const target = unwrapExpression(node);
  if (target?.type === "CallExpression") return wordsOf(target.callee);
  if (target?.type === "MemberExpression") {
    return [...wordsOf(target.object), ...splitWords(getMemberPropertyName(target) ?? "")];
  }
  return splitWords(getIdentifierName(target) ?? "");
}

function hasWord(words: readonly string[], set: ReadonlySet<string>): boolean {
  return words.some((word) => set.has(word));
}

/** `FieldType.SIGNATURE` or `ts.SyntaxKind.PlusToken`. */
function isEnumMember(node: AstNode | undefined): boolean {
  if (node?.type !== "MemberExpression" || node.computed === true) return false;
  const owner = unwrapExpression(node.object);
  return (
    ENUM_NAME.test(getIdentifierName(owner) ?? getMemberPropertyName(owner) ?? "") &&
    /^[A-Z]/.test(getMemberPropertyName(node) ?? "")
  );
}

/**
 * `view.getUint32(at) === LOCAL_FILE_SIGNATURE`: a file format's mark, compared with what a file holds. The proof of one
 * message comes as text, or with a request, and its secret from the environment.
 */
function isFileMark(node: AstNode | undefined, other: AstNode | undefined, context: RuleContext): boolean {
  if (!/^[A-Z][A-Z\d_]*_SIGNATURE$/.test(getIdentifierName(unwrapExpression(node)) ?? "")) return false;
  // `0x06054b50`: no signature of a message is a number.
  if (typeof resolveConstExpr(node, context)?.value === "number") return true;
  return !letsAnyTextIn(other, context) && !readsEnv(node, context);
}

/** `process.env.ADMIN_TOKEN`, also through a const: a server's own. */
function readsEnv(node: AstNode | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  return value !== undefined && /\bprocess\.env\b/.test(context.sourceCode.getText(value));
}

/**
 * An object or symbol made to be compared by identity, such as TanStack Query's `skipToken`, a count (`++latest`), or
 * bytes written out as numbers (`Buffer.from([0x89, 0x50])`).
 */
function isIdentityOrFixedBytes(node: AstNode | undefined, context: RuleContext): boolean {
  if (nameOf(node) === "skipToken" && importedName(node, context)?.from.startsWith("@tanstack/") === true) return true;
  const value = resolveConstExpr(node, context);
  if (value?.type === "ObjectExpression" || value?.type === "UpdateExpression") return true;
  if (value?.type !== "CallExpression" && value?.type !== "NewExpression") return false;
  const callee = unwrapExpression(value.callee);
  const maker = getIdentifierName(callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : callee);
  if (maker === "Symbol") return true;
  const bytes = unwrapExpression(value.arguments?.[0]);
  return (
    (maker === "Buffer" || maker === "Uint8Array") &&
    bytes?.type === "ArrayExpression" &&
    (bytes.elements ?? []).every((byte) => typeof byte?.value === "number")
  );
}

/** True when an operand is, or is built from, the result of `createHmac(...)`, `subtle.sign("HMAC", ...)` or an `hmac` helper. */
function isHmac(node: AstNode | null | undefined, context: RuleContext, depth = 0): boolean {
  if (depth > 6) return false;
  const value = resolveConstExpr(node, context);
  const isPartHmac = (part: AstNode | null | undefined): boolean => isHmac(part, context, depth + 1);
  if (value?.type === "AwaitExpression") return isPartHmac(value.argument);
  if (value?.type === "TemplateLiteral") return (value.expressions ?? []).some(isPartHmac);
  if (value?.type === "BinaryExpression") {
    return value.operator === "+" && (isPartHmac(value.left) || isPartHmac(value.right));
  }
  if (value?.type !== "CallExpression" && value?.type !== "NewExpression") return false;
  const callee = unwrapExpression(value.callee);
  const name = getIdentifierName(callee) ?? getMemberPropertyName(callee);
  const args = value.arguments ?? [];
  if (splitWords(name ?? "").includes("hmac")) return true;
  if (name === "sign") {
    const algorithm = unwrapExpression(args[0]);
    const named = algorithm?.type === "ObjectExpression" ? getObjectProperty(algorithm, "name")?.value : algorithm;
    if (isAstNode(named) && getStringValue(named) === "HMAC") return true;
  }
  // `mac.digest("hex")`, or an encoder's `toHex(mac)` and `new Uint8Array(mac)`.
  return (callee?.type === "MemberExpression" && isPartHmac(callee.object)) || isPartHmac(args[0]);
}

/** The words of an operand and of what its variable was set from: `req.query.token`, or `const { token } = req.query`. */
function originWords(node: AstNode | undefined, context: RuleContext): string[] {
  const target = unwrapExpression(node);
  const definition = target === undefined ? undefined : findVariable(target, context)?.defs?.[0]?.node;
  return [...wordsOf(target), ...(definition?.type === "VariableDeclarator" ? wordsOf(definition.init) : [])];
}

/** `recipient.token` in `recipients.find((recipient) => recipient.token === token)`: it picks a row already loaded. */
function picksItem(node: AstNode | undefined): boolean {
  const item = getRootIdentifierName(node);
  const fn = enclosingFunction(node);
  const callee = fn?.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  return (
    node?.type === "MemberExpression" &&
    item !== undefined &&
    getIdentifierName(fn?.params?.[0]) === item &&
    PICKING_METHODS.has(getMemberPropertyName(callee) ?? "")
  );
}

/** Whether a value came with a request. One that a schema took in is still a guess: `const { token } = c.req.valid("json")`. */
function isSent(node: AstNode | undefined, context: RuleContext): boolean {
  return originOf(node, context) === "request" || hasWord(originWords(node, context), REQUEST_WORDS);
}

/** `readCscSessionFromRequest(request)`, a helper around the read of a cookie. `getUserFromRequest(req).token` is a user's. */
const READ_FROM_REQUEST = /^(?:get|read)\w*FromRequest$/;

function isReadFromRequest(value: AstNode | undefined, isWhole: boolean, context: RuleContext): boolean {
  const awaited = value?.type === "AwaitExpression" ? unwrapExpression(value.argument) : value;
  const name = awaited?.type === "CallExpression" ? (nameOf(awaited.callee) ?? "") : "";
  if (!READ_FROM_REQUEST.test(name) || (!isWhole && !name.startsWith("read"))) return false;
  return (awaited?.arguments ?? []).some((part) => REQUEST_WORDS.has(nameOf(resolveConstExpr(part, context)) ?? ""));
}

/** Whether the caller wrote this very value: read from the request, or by a schema, `c.req.valid("json").token`. */
function isSentAsIs(node: AstNode | undefined, context: RuleContext): boolean {
  if (originOf(node, context) === "request") return true;
  let root = node;
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  const init = root === undefined ? undefined : findVariable(root, context)?.defs?.[0]?.node?.init;
  if (isReadFromRequest(unwrapExpression(isAstNode(init) ? init : root), root === node, context)) return true;
  return /^\w+\.req\.valid\([^()]*\)$/.test(context.sourceCode.getText(isAstNode(init) ? init : root));
}

/** `next[address]` for `tokens[address]`: the entry of a copy. */
function hasSameKey(one: AstNode | null | undefined, other: AstNode | undefined, context: RuleContext): boolean {
  const [first, second] = [unwrapExpression(one), unwrapExpression(other)];
  if (first?.type !== "MemberExpression" || second?.type !== "MemberExpression") return false;
  if (first.computed !== true || second.computed !== true || first.property == null || second.property == null) {
    return false;
  }
  const { getText } = context.sourceCode;
  return getStringValue(first.property) === undefined && getText(first.property) === getText(second.property);
}

/**
 * `if (this.#token === token) return this.#client`, and `this.#token = token` below it: whoever sends another value
 * replaces the one that was kept, so there is nothing to guess. In the branch for the same value it says nothing.
 */
function isReplaced(comparison: AstNode, sides: readonly (AstNode | undefined)[], context: RuleContext): boolean {
  const { getText } = context.sourceCode;
  const [left, right] = sides.map((side) => (side === undefined ? "" : getText(side)));
  let branch = comparison;
  while (branch.parent?.type === "LogicalExpression") branch = branch.parent;
  const test = branch.parent?.type === "IfStatement" && branch.parent.test === branch ? branch.parent : undefined;
  const block = test?.parent;
  if (test === undefined || block?.type !== "BlockStatement" || !leaves(test.consequent)) return false;
  // `===` with `&&` leaves when both match, so what follows runs for any other value.
  const isSame = comparison.operator === "===" && (branch === comparison || branch.operator === "&&");
  const statements = getBlockStatements(block);
  return (
    isSame &&
    statements.slice(statements.indexOf(test) + 1).some(({ type, expression }) => {
      if (type !== "ExpressionStatement" || expression?.type !== "AssignmentExpression") return false;
      if (expression.operator !== "=" || expression.left == null || expression.right == null) return false;
      const pair = [getText(expression.left), getText(expression.right)];
      const isKept = (kept: AstNode | undefined, given = ""): boolean =>
        pair[1] === given && (pair[0] === (kept && getText(kept)) || hasSameKey(expression.left, kept, context));
      return isKept(sides[0], right) || isKept(sides[1], left);
    })
  );
}

/** Whether a value was read out of a file on this machine: `JSON.parse(await readFile(path, "utf8")).token`. */
function isFromFile(node: AstNode | undefined, context: RuleContext): boolean {
  let isRead = false;
  const seen = new Set<AstNode>();
  const look = (part: AstNode | null | undefined): void => {
    walkAst(part, (inner) => {
      isRead ||= inner.type === "CallExpression" && /^readFile/.test(nameOf(inner.callee) ?? "");
      const init = inner.type === "Identifier" ? findVariable(inner, context)?.defs?.[0]?.node?.init : undefined;
      if (!isRead && isAstNode(init) && !seen.has(init)) {
        seen.add(init);
        look(init);
      }
      return !isRead;
    });
  };
  let root = unwrapExpression(node);
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  look(root);
  return isRead;
}

/** `found.id === info.id && found.pid === info.pid && …`: whether two records are the same one, field by field. */
const SAME_RECORD_FIELDS = 4;

function comparesRecords(left: AstNode, right: AstNode, context: RuleContext): boolean {
  let whole = left.parent;
  while (whole?.parent?.type === "LogicalExpression" && whole.parent.operator === "&&") whole = whole.parent;
  const { getText } = context.sourceCode;
  const owners = new Set([left, right].map(({ object }) => (object == null ? "" : getText(object))));
  let fields = 0;
  walkAst(whole, (part) => {
    if (part.type === "LogicalExpression") return true;
    const sides = [unwrapExpression(part.left), unwrapExpression(part.right)];
    const isField =
      part.type === "BinaryExpression" && part.operator === "===" && nameOf(sides[0]) === nameOf(sides[1]);
    if (isField && sides.every((side) => side?.object != null && owners.has(getText(side.object)))) fields += 1;
    return false;
  });
  return fields >= SAME_RECORD_FIELDS;
}

/**
 * ``saved.find((key) => authorization === `Bearer ${key}`)`` and `event.request.headers.delete("authorization")`: the
 * program looks up which of its own keys a request that it sends has, and takes it out there.
 */
function isOwnRequest(left: AstNode | undefined, right: AstNode | undefined, context: RuleContext): boolean {
  const { getText } = context.sourceCode;
  return [left, right].some((side) => {
    const read = resolveConstExpr(side, context);
    const callee = read?.type === "CallExpression" ? unwrapExpression(read.callee) : undefined;
    const header = getStringValue(read?.arguments?.[0]);
    if (getMemberPropertyName(callee) !== "get" || header === undefined || callee?.object == null) return false;
    const picker = enclosingFunction(side);
    const isPicker =
      picker?.parent?.type === "CallExpression" && /^find(?:Last)?$/.test(nameOf(picker.parent.callee) ?? "");
    const around = isPicker ? enclosingFunction(picker) : undefined;
    const headers = getText(callee.object);
    let isTaken = false;
    walkAst(around, (part) => {
      const method = part.type === "CallExpression" ? unwrapExpression(part.callee) : undefined;
      isTaken ||=
        getMemberPropertyName(method) === "delete" &&
        method?.object != null &&
        getText(method.object) === headers &&
        getStringValue(part.arguments?.[0]) === header;
      return !isTaken;
    });
    return isTaken;
  });
}

/** ``name === `${token}._domainkey.${domain}` ``: everyone can read this token in DNS. */
function isDnsName(node: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  return target?.quasis?.some(({ value }) => value.raw.includes("._domainkey.")) === true;
}

/** `password1 === password2`: a form asks for it twice. */
function isTypedTwice(left: AstNode | undefined, right: AstNode | undefined): boolean {
  const [one = "", two = ""] = [nameOf(left), nameOf(right)];
  return (
    one !== two && withoutNumber(one) === withoutNumber(two) && hasWord(splitWords(withoutNumber(one)), PASSWORD_WORDS)
  );
}

/** Two values of this machine: the token in a lock file and the one of its owner, or two records field by field. */
function comparesOwnState(left: AstNode, right: AstNode, isSecretItself: boolean, context: RuleContext): boolean {
  if (isSent(left, context) || isSent(right, context)) return false;
  const isSameField = getMemberPropertyName(left) === getMemberPropertyName(right);
  const isKept = isSameField && !isSecretItself && [left, right].some((side) => isFromFile(side, context));
  return isKept || comparesRecords(left, right, context);
}

/** True when nobody guesses: one caller sent both operands, or both are stored. */
function isNoGuess(leftNode: AstNode | undefined, rightNode: AstNode | undefined, context: RuleContext): boolean {
  const left = unwrapExpression(leftNode);
  const right = unwrapExpression(rightNode);
  const names = [...wordsOf(left), ...wordsOf(right)];
  const isSecretItself = hasWord(names, REQUEST_WORDS) || hasWord(names, PASSWORD_WORDS);
  const sides = [left, right];
  if (sides.every((side) => isSentAsIs(side, context)) || sides.some((side) => isDnsName(side, context))) return true;
  if (isOwnRequest(left, right, context)) return true;
  if (!isSent(left, context) && !isSent(right, context)) {
    const isKept = sides.some((side) => side?.type === "MemberExpression" && hasWord(wordsOf(side.object), KEPT_WORDS));
    if ((isKept && !isSecretItself) || sides.some(picksItem)) return true;
  }
  const confirms = (hasWord(names, PASSWORD_WORDS) && hasWord(names, CONFIRMING_WORDS)) || isTypedTwice(left, right);
  if (left?.type !== "MemberExpression" || right?.type !== "MemberExpression") {
    return confirms && left?.type === "Identifier" && right?.type === "Identifier";
  }
  if (!isAstNode(left.object) || !isAstNode(right.object)) return false;
  if (comparesOwnState(left, right, isSecretItself, context)) return true;
  const { getText } = context.sourceCode;
  if (getText(left.object) === getText(right.object)) {
    return confirms || (left.object.type !== "ThisExpression" && !hasWord(names, EXPECTING_WORDS));
  }
  return (
    getMemberPropertyName(left) === getMemberPropertyName(right) &&
    !hasWord(names, PASSWORD_WORDS) &&
    !hasWord(names, REQUEST_WORDS) &&
    hasWord(wordsOf(left.object), STORED_WORDS) &&
    hasWord(wordsOf(right.object), STORED_WORDS)
  );
}

interface NoPlainSecretCompareOptions {
  readonly allowLiterals?: readonly string[];
  /** Names of your own secrets, whatever comes before them: `codeHash` for `storedCodeHash` too. */
  readonly extraSecretNames?: readonly string[];
  /** Also report `apiKeys.has(given)`, a lookup by hash. */
  readonly checkSetHas?: boolean;
}

/** What the options say about names and texts. */
interface Names {
  readonly allowLiterals: ReadonlySet<string>;
  readonly isSecret: (name: string) => boolean;
}

function isBenignComparisonOperand(node: AstNode | null | undefined, allowLiterals: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isNullishOrEmpty(target)) return true;
  if (target.type === "Literal" && (typeof target.value === "boolean" || typeof target.value === "number")) {
    return true;
  }
  if (target.type === "UnaryExpression" && target.operator === "typeof") {
    return true;
  }
  const str = getStringValue(target);
  if (str !== undefined) {
    if (NON_SECRET_STATUS_LITERALS.has(str.toLowerCase()) || allowLiterals.has(str)) {
      return true;
    }
  }
  return false;
}

/** How two operands are compared: as text, byte for byte, or the second one with each item of the first. */
type Comparison = "bytes" | "list" | "text";

/** `tokens` in `tokens[0]`. */
function listOf(item: AstNode | undefined): AstNode | undefined {
  const target = unwrapExpression(item);
  return target?.type === "MemberExpression" && target.computed === true ? (target.object ?? undefined) : undefined;
}

/** The secret that one of the operands is called after, if either is. */
function namedSecret(
  operands: readonly (AstNode | undefined)[],
  context: RuleContext,
  known: Names,
  how: Comparison,
): string | undefined {
  const names: string[] = [];
  for (const node of operands) extractComparableNames(node, names, context, how === "bytes");
  for (const list of [how === "list" ? operands[0] : undefined, ...operands.map(listOf)]) {
    const secret = secretInList(list, known, context);
    if (secret !== undefined) names.push(secret);
  }
  if (names.some((name) => isExplicitlyNonSecretToken(name))) return undefined;
  const secrets = names.filter((name) => known.isSecret(name));
  if (secrets.length === 0) return undefined;
  const literal = operands
    .map((node) => getStringValue(resolveConstExpr(node, context)))
    .find((value) => value !== undefined);
  const mustBeKnown =
    literal === undefined ||
    KEY_SHAPED.test(literal) ||
    (isSecretLikeName(literal) && splitWords(literal).length > 2) ||
    operands.some((node) => hasWord(originWords(node, context), REQUEST_WORDS));
  return mustBeKnown ? secrets[0] : secrets.find((name) => hasWord(splitWords(name), CREDENTIAL_WORDS));
}

/** What only a page or an extension has. Nobody but its own visitor can time what runs there. */
const PAGE_GLOBALS = new Set(["chrome", "document", "localStorage", "sessionStorage", "window"]);

/** The answer for each file: every comparison asks, and to find out takes a walk over the whole file. */
const pages = new WeakMap<AstNode, boolean>();

function runsInPage(compared: AstNode | undefined, context: RuleContext): boolean {
  const file = closest(compared, ({ type }) => type === "Program");
  if (file === undefined) return false;
  let isPage = pages.get(file);
  if (isPage === undefined) {
    isPage = !answersRequests(file) && usesPageGlobals(file, context);
    pages.set(file, isPage);
  }
  return isPage;
}

function usesPageGlobals(file: AstNode, context: RuleContext): boolean {
  let found = false;
  walkAst(file, (node) => {
    // `page.evaluate(() => document.title)`: a program that drives a page.
    if (node.type === "CallExpression" && /^(?:evaluate|\$\$?eval)/.test(nameOf(node.callee) ?? "")) return false;
    const owner = node.type === "MemberExpression" ? unwrapExpression(node.object) : undefined;
    found ||=
      owner !== undefined &&
      PAGE_GLOBALS.has(getIdentifierName(owner) ?? "") &&
      findVariable(owner, context) === undefined;
    return !found;
  });
  return found;
}

/** The name of the secret that comparing the two operands leaks, if either is one. */
function comparedSecret(
  left: AstNode | undefined,
  right: AstNode | undefined,
  context: RuleContext,
  known: Names,
  how: Comparison,
): string | undefined {
  const operands = [left, right];
  if (operands.some((node) => isBenignComparisonOperand(node, known.allowLiterals))) return undefined;
  if (operands.some((node) => isHmac(node, context))) return "createHmac";
  // Most comparisons name no secret. Where their values come from takes far longer to find out.
  const secret = namedSecret(operands, context, known, how);
  if (secret === undefined) return undefined;
  const isKnown = operands.some(
    (node) =>
      isCommandLineArgument(node, context) ||
      isEnumMember(unwrapExpression(node)) ||
      isIdentityOrFixedBytes(node, context) ||
      isFileMark(node, node === left ? right : left, context),
  );
  if (isKnown || isNoGuess(left, right, context)) return undefined;
  // A file that a page and a server share gets a request all the same: `getCookie(c, "session_token")`.
  const isServers = operands.some((node) => originOf(node, context, "caller") === "request" || readsEnv(node, context));
  if (!isServers && runsInPage(left, context)) return undefined;
  // Timing tells a secret only to someone who sends guesses. Two values of our own have no such someone.
  return operands.some((node) => letsAnyTextIn(node, context) || isSent(node, context)) ? secret : undefined;
}

const SEARCHES = new Set(["includes", "indexOf", "startsWith"]);

/**
 * `signatures.includes(expected)` and `authHeader.includes(apiKey)`: each comes down to `===`. `token.includes(".")` asks
 * what a text looks like, and `message.includes(token)` keeps a secret out of a message. `Set.has()` compares hashes.
 */
function isSecretAmongSecrets(
  among: AstNode | null | undefined,
  sought: AstNode | undefined,
  known: Names,
  context: RuleContext,
): boolean {
  if (getStringValue(resolveConstExpr(sought, context)) !== undefined || isFixedSet(among, context)) return false;
  const holdsSecret = (node: AstNode | null | undefined): boolean => {
    const names: string[] = [];
    extractComparableNames(node, names, context);
    return names.some((name) => known.isSecret(name.replace(PLURAL, "")));
  };
  if (secretInList(among, known, context) !== undefined && !LABEL_WORDS.has(wordsOf(sought).at(-1) ?? "")) return true;
  return holdsSecret(among) && (holdsSecret(sought) || isHmac(sought, context));
}

/** `a.localeCompare(b) < 0`, and the same in the function that a `sort` gets: which comes first, and not whether they match. */
function isOrdering(call: AstNode): boolean {
  const { operator } = call.parent ?? {};
  if (call.parent?.type === "BinaryExpression" && /^[<>]=?$/.test(operator ?? "")) return true;
  const sorter = enclosingFunction(call)?.parent;
  return sorter?.type === "CallExpression" && /^(?:sort|toSorted)$/.test(nameOf(sorter.callee) ?? "");
}

export const noPlainSecretCompare: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow plain equality operators when comparing secrets, tokens, passwords, or signatures.",
    },
    messages: {
      plainCompare:
        "Do not compare secret value '{{name}}' with '{{operator}}', which leaks timing information; compare equal-length buffers with crypto.timingSafeEqual.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowLiterals: {
            type: "array",
            items: { type: "string" },
          },
          extraSecretNames: { type: "array", items: { type: "string", minLength: 1 } },
          checkSetHas: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    // A tla-ts model's tokens are counters, and no program runs it. A test compares what it made itself.
    if (context.filename.endsWith(".tla.ts") || isTestFile(context)) return {};
    const options = (context.options?.[0] ?? {}) as NoPlainSecretCompareOptions;
    const extraNames = (options.extraSecretNames ?? []).map((name) => ` ${plainWords(name)}`);
    const known: Names = {
      allowLiterals: new Set(options.allowLiterals),
      isSecret: (name) => isSecretLikeName(name) || extraNames.some((extra) => ` ${plainWords(name)}`.endsWith(extra)),
    };
    const searches = new Set(options.checkSetHas === true ? [...SEARCHES, "has"] : SEARCHES);

    /** The secret that one item of a list is, or that a list in it holds: `[token]` and `[...tokens]`. */
    const secretOfItem = (item: AstNode | null, sought: AstNode | undefined): string | undefined => {
      if (item?.type !== "SpreadElement") return comparedSecret(item ?? undefined, sought, context, known, "text");
      const list = item.argument ?? undefined;
      if (!isSecretAmongSecrets(list, sought, known, context)) return undefined;
      return comparedSecret(list, sought, context, known, "list");
    };

    return {
      SwitchStatement(node) {
        for (const { test } of node.cases ?? []) {
          if (test === null || test === undefined) continue;
          const name = comparedSecret(node.discriminant ?? undefined, test, context, known, "text");
          if (name !== undefined) {
            context.report({ node: test, messageId: "plainCompare", data: { name, operator: "switch" } });
          }
        }
      },
      BinaryExpression(node) {
        if (node.operator === undefined || !EQUALITY_OPERATORS.has(node.operator)) return;
        const secretName = comparedSecret(node.left ?? undefined, node.right ?? undefined, context, known, "text");
        if (secretName !== undefined && !isReplaced(node, [node.left ?? undefined, node.right ?? undefined], context)) {
          context.report({
            node,
            messageId: "plainCompare",
            data: { name: secretName, operator: node.operator },
          });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;
        const args = node.arguments ?? [];

        let leftNode: AstNode | undefined;
        let rightNode: AstNode | undefined;
        let operatorLabel: string | undefined;
        let how: Comparison = "bytes";

        // `[token].includes(given)`.
        const list = SEARCHES.has(method) ? resolveConstExpr(callee.object, context) : undefined;
        if (list?.type === "ArrayExpression") {
          const name = (list.elements ?? [])
            .map((item) => secretOfItem(item, args[0]))
            .find((secret) => secret !== undefined);
          if (name !== undefined) {
            context.report({ node, messageId: "plainCompare", data: { name, operator: `.${method}()` } });
            return;
          }
          if (isFixedList(list, context)) return;
        }
        if (/^(?:compare|localeCompare)$/.test(method) && isOrdering(node)) return;

        if ((method === "equals" || method === "localeCompare") && args.length >= 1) {
          leftNode = callee.object ?? undefined;
          rightNode = args[0];
          operatorLabel = `.${method}()`;
        } else if (
          method === "compare" &&
          getIdentifierName(unwrapExpression(callee.object)) === "Buffer" &&
          args.length >= 2
        ) {
          leftNode = args[0];
          rightNode = args[1];
          operatorLabel = "Buffer.compare()";
        } else if (method === "compare" && args.length === 1 && heldBytesSource(callee.object, context) !== undefined) {
          // `buf.compare(other)`, on bytes whose source shows, since other APIs have a `compare` method too.
          leftNode = callee.object ?? undefined;
          rightNode = args[0];
          operatorLabel = ".compare()";
        } else if (searches.has(method) && isSecretAmongSecrets(callee.object, args[0], known, context)) {
          leftNode = callee.object ?? undefined;
          rightNode = args[0];
          operatorLabel = `.${method}()`;
          how = "list";
        } else if (method === "is" && getIdentifierName(unwrapExpression(callee.object)) === "Object") {
          leftNode = args[0];
          rightNode = args[1];
          operatorLabel = "Object.is()";
          // Two buffers are never the same object, so their bytes are not what it compares.
          how = "text";
        } else {
          return;
        }

        const secretName = comparedSecret(leftNode, rightNode, context, known, how);
        if (secretName !== undefined) {
          context.report({
            node,
            messageId: "plainCompare",
            data: { name: secretName, operator: operatorLabel },
          });
        }
      },
    };
  },
};
