import {
  bindingOf,
  calledFunction,
  closest,
  enclosingFunction,
  createBunTracker,
  createModuleImportTracker,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  isGlobalOrBareIdentifier,
  isTestFile,
  isTransparentWrapper,
  nameOf,
  pickedFrom,
  type ModuleImportTracker,
  resolveBunApi,
  resolveConstExpr,
  resolveStaticString,
  resolveStaticStringValues,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { namesSecret } from "../sensitive-names.ts";

const CRYPTO_MODULES = new Set(["crypto", "node:crypto"]);
/** Bun's hashing classes: `CryptoHasher` takes the algorithm, and `MD5` / `SHA1` are one each. */
const BUN_HASH_CLASSES = new Set(["CryptoHasher", "MD5", "SHA1"]);
const WEAK_HASHES = new Set(["md4", "md5", "sha1", "sha-1", "ripemd160"]);
const WEAK_SIGN_PATTERN = /(?:^|-)(?:md4|md5|sha1|sha-1)$/i;
const WEAK_CIPHER_PATTERN = /(?:^|-)(?:ecb|des[3x]?|rc2|rc4|bf)(?:$|-)/i;
/** What a broken hash gives away or lets someone forge. A cache key, an ETag or an ID made with one loses nothing. */
const GUARDED_WORDS = new Set([
  "auth",
  "authenticate",
  "credential",
  "credentials",
  "csrf",
  "hmac",
  "invite",
  "mac",
  "nonce",
  "otp",
  "passcode",
  "passphrase",
  "passwd",
  "password",
  "pin",
  "pw",
  "pwd",
  "secret",
  "session",
  "sign",
  "signature",
  "signed",
  "token",
]);
/** A code that opens an account: `resetCode`, `user_2fa_code`. A `statusCode` or a `zipCode` opens nothing. */
const OPENING_CODE =
  /(?:^|_)(?:[a-z]*2_?fa|access|activation|authenticat(?:ion|or)|authorization|backup|confirm(?:ation)?|device|email|invitation|login|magic(?:_link)?|mfa|o_?auth|one_time|pairing|recovery|reset|security|sign_?(?:in|up)|sms|tfa|totp|two_(?:fa|factor|step)|verif(?:y|ication))_codes?$/;
/**
 * A bare `code` is source code as often, so a name beside it says what it opens: `login(email, code)`. `reset` and
 * `verify` don't: code resets a cache and verifies a bundle.
 */
const ACCOUNT_WORDS = new Set(["account", "email", "login", "otps", "phone", "sms", "verification"]);
const PASSWORD_WORDS = new Set(["passphrase", "passwd", "password", "pwd"]);
/** Calls that give back the same text in another form. */
const SAME_TEXT = new Set(["String", "concat", "encode", "from", "normalize", "toString", "trim"]);
/** They are slow by themselves. Bcrypt reads 72 bytes, so code hashes a longer password first. */
const SLOW_HASH = /^(?:hash(?:Password|Sync)?|scrypt\w*|argon2\w*|bcrypt\w*|pbkdf2\w*|derive\w*|kdf)$/i;
/** They make a fast hash, or ask Web Crypto for one. */
const FAST_HASH = /(?:^|\.)(?:createHash|createHmac|digest|md5|sha\d*)$/i;
/** gosec v2.30.0 G403 holds Go's RSA keys to the same floor (`rules/rsa.go:51-53`). */
const MIN_MODULUS_BITS = 2048;
/** RFC 8996 deprecates TLS 1.0 and 1.1; Node's default floor is `TLSv1.2` (`tls.DEFAULT_MIN_VERSION`). */
const OLD_TLS_VERSIONS = new Set(["TLSv1", "TLSv1.1"]);
const LEAKED_LIST = /^https:\/\/api\.pwnedpasswords\.com\//;

/** `modulusLength` below 2048 in `generateKeyPair` options or a WebCrypto RSA algorithm. */
function shortModulus(arg: AstNode | undefined, context: RuleContext): number | undefined {
  const options = resolveConstExpr(arg, context);
  if (options?.type !== "ObjectExpression") return undefined;
  const prop = getObjectProperty(options, "modulusLength");
  const bits = isAstNode(prop?.value) ? resolveConstExpr(prop.value, context) : undefined;
  if (bits?.type !== "Literal" || typeof bits.value !== "number") return undefined;
  return bits.value < MIN_MODULUS_BITS ? bits.value : undefined;
}

function reportShortKey(node: AstNode, arg: AstNode | undefined, context: RuleContext): void {
  const bits = shortModulus(arg, context);
  if (bits !== undefined) context.report({ node, messageId: "shortKey", data: { bits: String(bits) } });
}

/**
 * Every name around a hash: in its part of the statement, on the function and class that make it, and where the file
 * uses the variable or the helper that holds it.
 */
function namesAround(node: AstNode, context: RuleContext, isUse = false): string[] {
  const part = closest(node, ({ parent }) => /Statement$|Declaration$|^Program$/.test(parent?.type ?? "Program"));
  const fn = enclosingFunction(part);
  const owner = fn?.type === "FunctionDeclaration" ? fn.id : (fn?.parent?.id ?? fn?.parent?.key);
  const names = [getIdentifierName(owner) ?? ""];
  walkAst(part, (inner) => {
    names.push(getIdentifierName(inner) ?? getStringValue(inner) ?? "");
  });
  if (isUse) return names;
  names.push(getIdentifierName(closest(fn, ({ type }) => type === "ClassDeclaration")?.id) ?? "");
  const holder =
    part?.type === "VariableDeclarator" ? part.id : part?.parent?.type === "ReturnStatement" ? owner : null;
  const uses = isAstNode(holder) ? findVariable(holder, context)?.references : undefined;
  for (const { identifier, init } of uses ?? []) {
    if (init !== true) names.push(...namesAround(identifier, context, true));
  }
  return names;
}

/** `fetch(`https://api.pwnedpasswords.com/range/${start}`)`, also with the address in a const. */
function asksList(within: AstNode, context: RuleContext): boolean {
  let found = false;
  walkAst(within, (node) => {
    if (/^(?:Identifier|Literal|TemplateLiteral)$/.test(node.type)) {
      const text = resolveStaticString(node, context) ?? node.quasis?.[0]?.value.raw ?? "";
      found ||= LEAKED_LIST.test(text);
    }
    return !found;
  });
  return found;
}

/** The public list of leaked passwords is asked by the first letters of a SHA-1, and by nothing else. */
function asksLeakedList(node: AstNode, context: RuleContext): boolean {
  if (!/sha-?1\b/i.test(context.sourceCode.getText(node))) return false;
  const maker = enclosingFunction(node) ?? closest(node, ({ type }) => type === "Program");
  if (maker === undefined) return false;
  const name = bindingOf(maker);
  const callers = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
  const users = [maker, ...callers.map(({ identifier }) => enclosingFunction(identifier))];
  return users.some((fn) => fn !== undefined && asksList(fn, context));
}

/** True when a name around the hash says that it guards something. */
function guardsSecret(node: AstNode, context: RuleContext): boolean {
  if (asksLeakedList(node, context)) return false;
  const names = namesAround(node, context);
  const hasWord = (listed: ReadonlySet<string>): boolean =>
    names.some((name) => splitWords(name).some((word) => listed.has(word)));
  return (
    names.some((name) => namesSecret(name) || OPENING_CODE.test(splitWords(name).join("_"))) ||
    hasWord(GUARDED_WORDS) ||
    (names.includes("code") && hasWord(ACCOUNT_WORDS))
  );
}

/** What goes into a hash: `createHash("sha256").update(a).update(b)`, also with the hash in a const. */
function hashedValues(hash: AstNode, context: RuleContext, seen = new Set<AstNode>()): readonly AstNode[] {
  const values: AstNode[] = [];
  // `var a = b; var b = a;` leads back to itself.
  if (seen.has(hash)) return values;
  seen.add(hash);
  let at = hash;
  while (at.parent?.type === "MemberExpression" && at.parent.parent?.callee === at.parent) {
    const [value] = at.parent.parent.arguments ?? [];
    if (value !== undefined && getMemberPropertyName(at.parent) === "update") values.push(value);
    at = at.parent.parent;
  }
  const holder = at === hash && at.parent?.type === "VariableDeclarator" ? at.parent.id : undefined;
  for (const { identifier, init } of (holder == null ? undefined : findVariable(holder, context))?.references ?? []) {
    if (init !== true) values.push(...hashedValues(identifier, context, seen));
  }
  return values;
}

/** `password`, `salt + user.password` and `encoder.encode(password)`, also in a const, and not `passwordResetToken`. */
function holdsPassword(value: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  let found = false;
  walkAst(value, (part) => {
    if (part.type === "CallExpression" && !SAME_TEXT.has(nameOf(part.callee) ?? "")) return false;
    const name = part.type === "MemberExpression" ? getMemberPropertyName(part) : getIdentifierName(part);
    found ||= PASSWORD_WORDS.has(splitWords(name ?? "").at(-1) ?? "");
    const made = part.type === "Identifier" ? resolveConstExpr(part, context) : undefined;
    if (!found && made !== undefined && made !== part && !seen.has(made)) {
      seen.add(made);
      found = holdsPassword(made, context, seen);
    }
    return !found && (part.type !== "MemberExpression" || part.parent?.callee === part);
  });
  return found;
}

/** `"PBKDF2"` and `{ name: "PBKDF2" }`. HKDF is made for keys, and fast. */
function isPbkdf2(algorithm: AstNode | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(algorithm, context);
  const name = made?.type === "ObjectExpression" ? getObjectProperty(made, "name")?.value : made;
  return isAstNode(name) && resolveStaticString(name, context)?.toUpperCase() === "PBKDF2";
}

/**
 * `const hash = (text) => argon.hash(text, OPTIONS)`: a function of this file that calls a slow hash, by its name, and
 * makes no fast one itself.
 */
function wrapsSlowHash(own: AstNode, context: RuleContext): boolean {
  const found = { fast: false, slow: false };
  walkAst(own, (part) => {
    if (part.type !== "CallExpression") return;
    const callee = unwrapExpression(part.callee);
    const { from = "", name = nameOf(callee) ?? "" } = importedName(callee, context) ?? {};
    const isNodes = /^(?:node:)?crypto$/.test(from);
    found.fast ||= FAST_HASH.test(name) || (isNodes && name === "hash");
    // `Bun.password.hash(text)`.
    found.slow ||= /argon2|bcrypt|Bun\.password\.hash|pbkdf2|scrypt/i.test(context.sourceCode.getText(callee));
    found.slow ||= from !== "" && !isNodes && SLOW_HASH.test(name.split(".").at(-1) ?? "");
  });
  return found.slow && !found.fast;
}

/** `bcrypt.hash(digest, 12)`, and not a function of this file that is called `hash`: what that one does can be read. */
function isSlowHash(call: AstNode, context: RuleContext): boolean {
  const name = nameOf(call.callee) ?? "";
  // `crypto.subtle.importKey("raw", digest, "PBKDF2", …)` is the first half of one.
  if (name === "importKey") return isPbkdf2(call.arguments?.[2], context);
  const own = calledFunction(call, context);
  return own === undefined ? SLOW_HASH.test(name) : /hash|^derive|kdf/i.test(name) && wrapsSlowHash(own, context);
}

/** Whether a slow hash takes what this makes, also through a const or a function of this file. */
function reachesSlowHash(node: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  if (seen.has(node)) return false;
  seen.add(node);
  const end = closest(node.parent, (at) => {
    if (at.type === "CallExpression") return isSlowHash(at, context);
    return /Statement$|^VariableDeclarator$/.test(at.type) || FUNCTION_TYPES.has(at.type);
  });
  if (end?.type === "CallExpression") return true;
  const fn = end?.type === "ReturnStatement" ? enclosingFunction(end) : end;
  const name = fn?.type === "VariableDeclarator" ? (fn.id ?? undefined) : bindingOf(fn);
  const uses = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
  return uses.some(({ identifier, init }) => init !== true && reachesSlowHash(identifier, context, seen));
}

/**
 * A password under a fast hash, unless a slow one takes the result, or the hash only makes two texts equally long for a
 * comparison in constant time.
 */
function reportFastHash(node: AstNode, values: readonly AstNode[], context: RuleContext): void {
  if (!values.some((value) => holdsPassword(value, context)) || reachesSlowHash(node, context)) return;
  if (/timing_?safe_?equal/i.test(context.sourceCode.getText(enclosingFunction(node) ?? node))) return;
  context.report({ node, messageId: "fastHash" });
}

/** The last words of a name that holds a key to sign with: `webhookSecret`, `SIGNING_KEY`. */
const SIGNING_KEY = /(?:^| )(?:secret|(?:hmac|mac|private|secret|signing|webhook) key)$/;
/** What is signed goes by these names, and a hash that is a signature by those. */
const MESSAGES = new Set(["body", "content", "data", "message", "msg", "payload", "raw", "text"]);
const SIGNS = new Set(["hmac", "mac", "sig", "sign", "signature", "signed", "verify"]);
/** Mixed into a hash that is stored: with one of these beside the secret nothing is signed. */
const MIXED_IN = new Set(["nonce", "pepper", "salt"]);

/** Every value in `secret + JSON.stringify(body)`, `` `${secret}${body}` `` and `Buffer.concat([secret, body])`. */
function joinedParts(value: AstNode, context: RuleContext, depth = 0): readonly AstNode[] {
  const made = resolveConstExpr(value, context);
  const split = (parts: readonly (AstNode | null | undefined)[]): readonly AstNode[] =>
    parts.flatMap((part) => (part == null ? [] : joinedParts(part, context, depth + 1)));
  if (made === undefined || depth > 5) return [value];
  if (made.type === "BinaryExpression" && made.operator === "+") return split([made.left, made.right]);
  if (made.type === "TemplateLiteral" && made.expressions?.length) return split(made.expressions);
  if (made.type === "CallExpression") {
    const name = nameOf(made.callee) ?? "";
    const [first] = made.arguments ?? [];
    const list = resolveConstExpr(first, context);
    if (name === "concat" && list?.type === "ArrayExpression") return split(list.elements ?? []);
    if (first !== undefined && (name === "stringify" || SAME_TEXT.has(name))) return split([first]);
  }
  return [value];
}

/** `sha256(secret + body)` as a signature. The hash of a secret alone, or with a salt, is one to store. */
function isKeyedHash(node: AstNode, values: readonly AstNode[], context: RuleContext): boolean {
  const parts = values.flatMap((value) => joinedParts(value, context));
  const wordsOf = (part: AstNode): string[] => {
    const value = unwrapExpression(part);
    const isEither = value?.type === "LogicalExpression";
    return splitWords(nameOf(isEither ? value.left : value) ?? nameOf(resolveConstExpr(part, context)) ?? "");
  };
  if (!parts.some((part) => SIGNING_KEY.test(wordsOf(part).join(" ")))) return false;
  const messages = parts.filter((part) => {
    const words = wordsOf(part);
    const isMixedIn = words.some((word) => MIXED_IN.has(word)) || namesSecret(words.join("_"));
    return !isMixedIn && !SIGNING_KEY.test(words.join(" ")) && resolveStaticString(part, context) === undefined;
  });
  if (messages.length === 0) return false;
  const isIn = (listed: ReadonlySet<string>, words: readonly string[]): boolean => words.some((w) => listed.has(w));
  return (
    messages.some((part) => isIn(MESSAGES, wordsOf(part))) ||
    namesAround(node, context).some((name) => isIn(SIGNS, splitWords(name)))
  );
}

/** SHA-3 keeps part of its state out of the hash, so nobody can add to what it read. */
const KEEPS_STATE = /^(?:sha3-|shake)/i;

/** `algorithms` are the ones that it can be. */
function reportKeyedHash(
  node: AstNode,
  values: readonly AstNode[],
  context: RuleContext,
  algorithms: readonly string[] = [],
): void {
  if (algorithms.length > 0 && algorithms.every((name) => KEEPS_STATE.test(name))) return;
  if (isKeyedHash(node, values, context)) context.report({ node, messageId: "keyedHash" });
}

/** `sha256(text)` of a package, or of this file. */
const SHA2_CALL = /^sha_?(?:256|384|512)(?:_?hex)?$/i;

function inspectSha2Call(node: AstNode, context: RuleContext): void {
  if (!SHA2_CALL.test(nameOf(node.callee) ?? "")) return;
  const own = calledFunction(node, context);
  if (own !== undefined && /hmac/i.test(context.sourceCode.getText(own))) return;
  reportKeyedHash(node, (node.arguments ?? []).slice(0, 1), context);
}

/** `"salt"`, `Buffer.from("salt")` and `new TextEncoder().encode("salt")`. */
function isFixedSalt(node: AstNode, salt: AstNode | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(salt, context);
  const encoded = calledName(made) === "encode" ? made?.arguments?.[0] : undefined;
  return resolveStaticString(encoded ?? salt, context) !== undefined || isStaticZeroOrLiteralIv(node, salt, context);
}

/** `password` in `importKey("raw", encoder.encode(password), "PBKDF2", …)`, where a key stands for it. */
function importedKey(key: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const made = resolveConstExpr(key, context);
  const call = made?.type === "AwaitExpression" ? unwrapExpression(made.argument) : made;
  return calledName(call) === "importKey" ? call?.arguments?.[1] : key;
}

/** `process.env.APP_KEY`, and `APP_KEY` after `const { APP_KEY } = process.env`. */
function isFromEnv(value: AstNode, context: RuleContext): boolean {
  const made = pickedFrom(value, context)?.owner ?? resolveConstExpr(value, context);
  return /\benv\b/.test(context.sourceCode.getText(made));
}

/**
 * A salt that is the same for every password. A key from the environment is long, random and only one, so its salt may
 * be fixed, and so may the one of a code that lives for ten minutes. A test guards nothing.
 */
function reportFixedSalt(
  node: AstNode,
  password: AstNode | undefined,
  salt: AstNode | undefined,
  context: RuleContext,
): void {
  if (salt === undefined || isTestFile(context) || !isFixedSalt(node, salt, context)) return;
  if (password === undefined || isFromEnv(password, context)) return;
  const isPassword = (name: string): boolean => splitWords(name).some((word) => PASSWORD_WORDS.has(word));
  if (!holdsPassword(password, context) && !namesAround(node, context).some(isPassword)) return;
  context.report({ node: salt, messageId: "fixedSalt" });
}

function optionOf(options: AstNode | undefined, name: string, context: RuleContext): AstNode | undefined {
  const value = getObjectProperty(resolveConstExpr(options, context), name)?.value;
  return isAstNode(value) ? value : undefined;
}

const ARGON2_PACKAGES = new Set(["@node-rs/argon2", "argon2"]);

/** NIST SP 800-63B and OWASP ask for tokens that nobody can guess: 128 bits are out of reach, and 64 are not. */
const MIN_TOKEN_BYTES = 16;
/** Calls on random bytes, or around them, that give the same bytes as text. */
const TO_TEXT = new Set([...SAME_TEXT, "replaceAll", "replace", "slice", "toBase64", "toHex", "toUpperCase"]);

/** `lockToken` tells two workers apart, and `syncToken` two states of a list. Neither lets anyone in. */
const TELLS_APART = /(?:^| )(?:fencing|lease|lock|sync) token$/;

/** `token` in `` const token = `t_${randomBytes(8).toString("hex")}` ``, or the function or the property that gives it. */
function heldName(node: AstNode, context: RuleContext): string | undefined {
  let at = node;
  for (let { parent } = at; parent != null; { parent } = at) {
    const isCall = parent.type === "CallExpression" && TO_TEXT.has(nameOf(parent.callee) ?? "");
    const isJoin = parent.type === "TemplateLiteral" || (parent.type === "BinaryExpression" && parent.operator === "+");
    if (isJoin) {
      // Two short parts can make one that is long enough.
      const rest = context.sourceCode.getText(parent).replace(context.sourceCode.getText(at), "");
      if (/random|uuid|nanoid/i.test(rest)) return undefined;
    }
    const isSame = isTransparentWrapper(parent) || (parent.type === "MemberExpression" && parent.object === at);
    if (!isCall && !isJoin && !isSame) break;
    at = parent;
  }
  const { parent } = at;
  if (parent?.type === "VariableDeclarator") return nameOf(parent.id);
  if (parent?.type === "AssignmentExpression") return nameOf(parent.left);
  if (parent?.type === "Property" || parent?.type === "PropertyDefinition") return getPropertyName(parent.key);
  const isReturned =
    parent?.type === "ReturnStatement" || (parent?.type === "ArrowFunctionExpression" && parent.body === at);
  if (!isReturned) return undefined;
  const fn = enclosingFunction(at);
  return nameOf(bindingOf(fn)) ?? getPropertyName(fn?.parent?.key);
}

function reportShortRandom(node: AstNode, context: RuleContext): void {
  const bytes = byteLength(node, context)?.value;
  if (typeof bytes !== "number" || bytes >= MIN_TOKEN_BYTES || isTestFile(context)) return;
  const words = splitWords(heldName(node, context) ?? "");
  // A password goes into a slow hash, and nobody gets to try millions of them.
  const isSecret = namesSecret(words.join("_")) && !words.some((word) => PASSWORD_WORDS.has(word));
  if (TELLS_APART.test(words.join(" "))) return;
  if (!isSecret && !/(?:^| )session id$/.test(words.join(" "))) return;
  // The token of a ping, `{ type: PING, token: randomBytes(8) }`, stays bytes and only comes back.
  if (node.parent?.type === "Property" && words.join(" ") === "token") return;
  context.report({ node, messageId: "shortRandom", data: { bytes: String(bytes) } });
}

function reportOldTls(node: AstNode, value: AstNode | null | undefined, context: RuleContext): void {
  const version = resolveStaticString(value, context);
  if (version !== undefined && OLD_TLS_VERSIONS.has(version)) {
    context.report({ node, messageId: "oldTls", data: { version } });
  }
}

function isWeakHashName(name: string | undefined): boolean {
  return name !== undefined && WEAK_HASHES.has(name.toLowerCase());
}

function getSubtleAlgorithmNames(arg: AstNode | undefined, context: RuleContext): readonly string[] {
  const direct = resolveStaticStringValues(arg, context);
  if (direct.length > 0) return direct;
  const target = resolveConstExpr(arg, context);
  if (target?.type !== "ObjectExpression") return [];
  const nameProp = getObjectProperty(target, "name");
  return isAstNode(nameProp?.value) ? resolveStaticStringValues(nameProp.value, context) : [];
}

function isLiteralByteArray(arg: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(arg, context);
  if (target?.type !== "ArrayExpression") return false;
  const elements = target.elements ?? [];
  return elements.length > 0 && elements.every((el) => el !== null && unwrapExpression(el)?.type === "Literal");
}

/** They write random bytes into the array they get. */
const FILLS = new Set(["getRandomValues", "randomFill", "randomFillSync"]);
const MAKES_RANDOM = new Set(["getRandomValues", "randomBytes"]);

/** `12` in `Buffer.alloc(12)`, `randomBytes(12)` and `getRandomValues(new Uint8Array(12))`. */
function byteLength(node: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const first = (maker: AstNode | undefined): AstNode | undefined =>
    resolveConstExpr(resolveConstExpr(maker, context)?.arguments?.[0], context);
  const size = first(node);
  return size?.type === "NewExpression" || calledName(size) === "alloc" ? first(size) : size;
}

/** `iv.set(randomBytes(12))` over the whole `iv`. With 4 random bytes of 12, two messages soon get the same ones. */
function isCopiedOver(set: AstNode, iv: AstNode, node: AstNode, context: RuleContext): boolean {
  const [copied, at] = getMemberPropertyName(unwrapExpression(set.callee)) === "set" ? (set.arguments ?? []) : [];
  if (!MAKES_RANDOM.has(calledName(resolveConstExpr(copied, context))) || isMadeOnce(node, copied, context))
    return false;
  const [given, whole] = [byteLength(copied, context), byteLength(iv, context)];
  if (given === undefined || whole === undefined) return false;
  if (at !== undefined && resolveConstExpr(at, context)?.value !== 0) return false;
  // `iv.set(randomBytes(iv.length))`
  const isOwnLength = /^(?:byteLength|length)$/.test(getMemberPropertyName(given) ?? "");
  if (isOwnLength && getIdentifierName(given.object) === getIdentifierName(iv)) return true;
  if (typeof given.value === "number" && typeof whole.value === "number") return given.value >= whole.value;
  return context.sourceCode.getText(given) === context.sourceCode.getText(whole);
}

function calledName(node: AstNode | null | undefined): string {
  return (node?.type === "CallExpression" ? nameOf(unwrapExpression(node.callee)) : undefined) ?? "";
}

/**
 * `const iv = new Uint8Array(12); crypto.getRandomValues(iv);`, around the use: a fill elsewhere runs once. For an array
 * that the same function makes, a fill in a callback of that function counts too.
 */
function isFilledLater(node: AstNode, arg: AstNode | undefined, context: RuleContext): boolean {
  const name = unwrapExpression(arg);
  const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
  const maker = enclosingFunction(variable?.defs?.[0]?.name);
  const isMadeHere = maker !== undefined && maker === enclosingFunction(node);
  return (variable?.references ?? []).some(({ identifier: { parent } }) => {
    const fn = enclosingFunction(parent);
    const isAround = fn === undefined ? enclosingFunction(node) === undefined : closest(node, (at) => at === fn) === fn;
    // After the cipher has read the zeros, a fill changes nothing.
    const isBefore = fn !== enclosingFunction(node) || (parent != null && parent.range[0] < node.range[0]);
    const isCopied = parent?.parent != null && name !== undefined && isCopiedOver(parent.parent, name, node, context);
    return (isAround || isMadeHere) && isBefore && (FILLS.has(calledName(parent)) || isCopied);
  });
}

/** Random bytes made once, when the file loads, for a function that runs for every message. */
function isMadeOnce(node: AstNode, arg: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(arg, context);
  return (
    MAKES_RANDOM.has(calledName(target)) &&
    enclosingFunction(target) === undefined &&
    enclosingFunction(node) !== undefined
  );
}

function isStaticZeroOrLiteralIv(node: AstNode, arg: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(arg, context);
  if (target === undefined || isFilledLater(node, arg, context)) return false;
  if (getStringValue(target) !== undefined) return true;
  if (target.type === "NewExpression" && getIdentifierName(unwrapExpression(target.callee)) === "Uint8Array") {
    const first = resolveConstExpr(target.arguments?.[0], context);
    if (first?.type === "Literal" && typeof first.value === "number") return true;
    if (isLiteralByteArray(first, context)) return true;
  }
  return target.type === "CallExpression" && makesFixedBytes(target, context);
}

/** `Buffer.alloc(12)`, `Buffer.from("…")`, `Uint8Array.of(1, 2)` and `new Uint8Array(12).fill(0)`. */
function makesFixedBytes(call: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const [first] = call.arguments ?? [];
  const owner = getIdentifierName(unwrapExpression(callee?.object));
  const method = getMemberPropertyName(callee);
  if (method === "fill" || (owner === "Uint8Array" && method === "of")) {
    return call.arguments?.every((part) => typeof resolveConstExpr(part, context)?.value === "number") === true;
  }
  if (owner === "Buffer" && method === "alloc") return true;
  if (method !== "from" || (owner !== "Buffer" && owner !== "Uint8Array")) return false;
  return (
    isLiteralByteArray(first, context) || (owner === "Buffer" && resolveStaticString(first, context) !== undefined)
  );
}

function isWebCrypto(node: AstNode | null | undefined): boolean {
  return isGlobalOrBareIdentifier(node, "crypto") || isGlobalOrBareIdentifier(node, "webcrypto");
}

function isSubtleCryptoObject(
  node: AstNode | null | undefined,
  subtleNames: ReadonlySet<string>,
  context: RuleContext,
): boolean {
  const target = resolveConstExpr(node, context);
  if (subtleNames.has(getIdentifierName(target) ?? "")) return true;
  return getMemberPropertyName(target) === "subtle" && isWebCrypto(target?.object);
}

export const noWeakCrypto: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow broken cryptographic primitives: MD5/SHA-1 hashes, a fast hash of a password, `sha256(secret + body)` as a signature, a salt written in the code, tokens under 16 random bytes, ECB/DES/RC4 ciphers, deprecated `createCipher`, static literal/zero IVs, RSA and DSA keys under 2048 bits, and TLS 1.0/1.1.",
    },
    messages: {
      weakHash:
        "`{{algorithm}}` is broken: someone can make other input with the same hash, or guess what went in. Use `sha256` or `sha512` for signatures and tokens, and `crypto.argon2` / `scrypt` (`Bun.password` on Bun) for passwords.",
      fastHash:
        "This hash is made to be fast: with a leaked table, one graphics card tries billions of passwords a second. Use a slow one for passwords: `crypto.argon2` or `scrypt` (`Bun.password` on Bun).",
      keyedHash:
        'A hash over a secret and a message is no signature: with SHA-256, who sees one can add to the message and sign that too, without the secret. Use HMAC: `createHmac("sha256", secret).update(body)`.',
      fixedSalt:
        "With a salt that is written in the code, equal passwords get equal hashes, and one table of guesses opens every account. Make one for each password, and store it beside the hash: `randomBytes(16)`.",
      shortRandom:
        "{{bytes}} random bytes are too few for a secret: someone who can try often enough finds one. Use at least 16: `randomBytes(32)`.",
      weakCipher:
        "Cipher `{{algorithm}}` is insecure (ECB leaks patterns; DES/RC4 are broken). Use authenticated encryption such as `aes-256-gcm` or `chacha20-poly1305`.",
      deprecatedCreateCipher:
        "`createCipher()` derives keys unsafely without an IV. Use `createCipheriv('aes-256-gcm', key, randomBytes(12))`.",
      staticIv:
        "Reusing a static or zero-filled IV breaks confidentiality (and destroys authenticity in GCM/CTR). Generate a fresh random IV with `crypto.randomBytes()` per encryption.",
      shortKey:
        "A {{bits}}-bit RSA or DSA key is too short to stay secret. Use `modulusLength: 3072` (2048 at the least).",
      oldTls:
        "`{{version}}` lets clients connect over TLS 1.0 or 1.1, which RFC 8996 deprecates. Remove it: Node's default minimum is `TLSv1.2`.",
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(CRYPTO_MODULES);
    const bunTracker = createBunTracker();
    const subtleNames = new Set<string>();

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
        bunTracker.onImportDeclaration(node);
        const src = getStringValue(node.source);
        if (src !== undefined && CRYPTO_MODULES.has(src)) {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getIdentifierName(spec.imported) === "subtle") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) subtleNames.add(local);
            }
          }
        }
      },
      TSImportEqualsDeclaration(node) {
        tracker.onImportEqualsDeclaration(node);
        bunTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
        bunTracker.onVariableDeclarator(node);
        // `const { subtle } = globalThis.crypto`
        if (node.id?.type !== "ObjectPattern" || !isWebCrypto(node.init)) return;
        for (const { key, value } of node.id.properties ?? []) {
          const local = isAstNode(value) ? getIdentifierName(value) : undefined;
          if (getPropertyName(key) === "subtle" && local !== undefined) subtleNames.add(local);
        }
      },
      // `{ minVersion: "TLSv1" }` in any TLS options: `tls.connect`, `https.Agent`, database clients.
      Property(node) {
        if (getPropertyName(node.key, Boolean(node.computed)) !== "minVersion") return;
        reportOldTls(node, isAstNode(node.value) ? node.value : undefined, context);
      },
      AssignmentExpression(node) {
        const left = unwrapExpression(node.left);
        if (left?.type === "MemberExpression" && getMemberPropertyName(left) === "DEFAULT_MIN_VERSION") {
          reportOldTls(node, node.right, context);
        }
      },
      // `new Bun.CryptoHasher("md5")`, `new Bun.SHA1()`
      NewExpression(node) {
        inspectBunHasher(node, bunHashClass(node.callee, bunTracker, context), node.arguments ?? [], context);
      },
      CallExpression(node) {
        // `Bun.CryptoHasher.hash("sha1", data)`, `Bun.MD5.hash(data)`
        const hashCallee = unwrapExpression(node.callee);
        if (hashCallee?.type === "MemberExpression" && getMemberPropertyName(hashCallee) === "hash") {
          const bunClass = bunHashClass(hashCallee.object, bunTracker, context);
          if (bunClass !== undefined) {
            inspectBunHasher(node, bunClass, node.arguments ?? [], context);
            return;
          }
        }
        const resolved = tracker.resolveCall(node, context);
        if (resolved !== undefined) {
          inspectNodeCryptoCall(node, resolved.name, resolved.args, context);
          return;
        }
        inspectSha2Call(node, context);
        const args = node.arguments ?? [];
        const callee = unwrapExpression(node.callee);
        const { from = "", name = "" } = importedName(callee, context) ?? {};
        if (ARGON2_PACKAGES.has(from) && /(?:^|\.)hash(?:Raw)?(?:Sync)?$/.test(name)) {
          reportFixedSalt(node, args[0], optionOf(args[1], "salt", context), context);
        }
        if (getMemberPropertyName(callee) === "getRandomValues" && isWebCrypto(callee?.object)) {
          reportShortRandom(node, context);
        }
        if (callee?.type === "MemberExpression" && isSubtleCryptoObject(callee.object, subtleNames, context)) {
          inspectSubtleCryptoCall(node, getMemberPropertyName(callee), args, context);
        }
      },
    };
  },
};

function bunHashClass(
  node: AstNode | null | undefined,
  bunTracker: ModuleImportTracker,
  context: RuleContext,
): string | undefined {
  const name = resolveBunApi(node, bunTracker, context);
  return name !== undefined && BUN_HASH_CLASSES.has(name) ? name : undefined;
}

function inspectBunHasher(
  node: AstNode,
  bunClass: string | undefined,
  args: readonly AstNode[],
  context: RuleContext,
): void {
  if (bunClass === undefined) return;
  const algorithms = bunClass === "CryptoHasher" ? resolveStaticStringValues(args[0], context) : [bunClass];
  const algorithm = algorithms.find((a) => isWeakHashName(a));
  if (algorithm === undefined) {
    const values = hashedValues(node, context);
    reportFastHash(node, [...args.slice(1, 2), ...values], context);
    // `new Bun.CryptoHasher("sha256", key)` is an HMAC.
    if (node.type === "CallExpression" || args.length < 2)
      reportKeyedHash(node, [...args.slice(1, 2), ...values], context, algorithms);
  } else if (guardsSecret(node, context)) {
    context.report({ node, messageId: "weakHash", data: { algorithm } });
  }
}

function inspectNodeCryptoCall(node: AstNode, cryptoFn: string, args: readonly AstNode[], context: RuleContext): void {
  if (cryptoFn === "createHash" || cryptoFn === "createHmac" || cryptoFn === "hash") {
    const algorithms = resolveStaticStringValues(args[0], context);
    const weak = algorithms.find((a) => isWeakHashName(a));
    if (weak === undefined) {
      const values = cryptoFn === "hash" ? args.slice(1, 2) : hashedValues(node, context);
      reportFastHash(node, values, context);
      if (cryptoFn !== "createHmac") reportKeyedHash(node, values, context, algorithms);
    } else if (cryptoFn === "createHmac" || guardsSecret(node, context)) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
    return;
  }
  if (cryptoFn === "randomBytes" || cryptoFn === "getRandomValues") {
    reportShortRandom(node, context);
    return;
  }
  if (cryptoFn === "scrypt" || cryptoFn === "scryptSync") {
    reportFixedSalt(node, args[0], args[1], context);
    return;
  }
  if (cryptoFn === "argon2" || cryptoFn === "argon2Sync") {
    reportFixedSalt(node, optionOf(args[1], "message", context), optionOf(args[1], "nonce", context), context);
    return;
  }
  if (cryptoFn === "pbkdf2" || cryptoFn === "pbkdf2Sync") {
    reportFixedSalt(node, args[0], args[1], context);
    const weak = resolveStaticStringValues(args[4], context).find((a) => isWeakHashName(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
    return;
  }
  if (cryptoFn === "createSign" || cryptoFn === "createVerify") {
    const weak = resolveStaticStringValues(args[0], context).find((a) => WEAK_SIGN_PATTERN.test(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
    return;
  }
  if (cryptoFn === "generateKeyPair" || cryptoFn === "generateKeyPairSync") {
    reportShortKey(node, args[1], context);
    return;
  }
  if (cryptoFn === "createCipher" || cryptoFn === "createDecipher") {
    context.report({ node, messageId: "deprecatedCreateCipher" });
    return;
  }
  if (cryptoFn === "createCipheriv") {
    const weak = resolveStaticStringValues(args[0], context).find((a) => WEAK_CIPHER_PATTERN.test(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakCipher", data: { algorithm: weak } });
      return;
    }
    if (isStaticZeroOrLiteralIv(node, args[2], context) || isMadeOnce(node, args[2], context)) {
      context.report({ node: args[2] ?? node, messageId: "staticIv" });
    }
  }
}

/** Where a call of Web Crypto takes the algorithm of a key. */
const KEY_ALGORITHM: ReadonlyMap<string, number> = new Map([
  ["deriveBits", 0],
  ["deriveKey", 0],
  ["generateKey", 0],
  ["importKey", 2],
]);

/** `SHA-1` in `{ name: "HMAC", hash: "SHA-1" }`. In RSA-OAEP the hash guards nothing by itself. */
function weakKeyHash(node: AstNode | undefined, context: RuleContext): string | undefined {
  const algorithm = resolveConstExpr(node, context);
  const [name = ""] = resolveStaticStringValues(optionOf(algorithm, "name", context), context);
  if (/^RSA-OAEP$/i.test(name)) return undefined;
  return getSubtleAlgorithmNames(optionOf(algorithm, "hash", context), context).find((hash) => isWeakHashName(hash));
}

function inspectSubtleCryptoCall(
  node: AstNode,
  method: string | undefined,
  args: readonly AstNode[],
  context: RuleContext,
): void {
  const keyHash = weakKeyHash(args[KEY_ALGORITHM.get(method ?? "") ?? args.length], context);
  if (keyHash !== undefined) context.report({ node, messageId: "weakHash", data: { algorithm: keyHash } });
  if (method === "digest") {
    const algorithms = getSubtleAlgorithmNames(args[0], context);
    const weak = algorithms.find((a) => isWeakHashName(a));
    if (weak === undefined) {
      reportFastHash(node, args.slice(1, 2), context);
      reportKeyedHash(node, args.slice(1, 2), context, algorithms);
    } else if (guardsSecret(node, context)) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
  } else if (method === "generateKey") {
    reportShortKey(node, args[0], context);
  } else if (method === "deriveKey" || method === "deriveBits") {
    if (isPbkdf2(args[0], context)) {
      reportFixedSalt(node, importedKey(args[1], context), optionOf(args[0], "salt", context), context);
    }
  } else if (method === "encrypt") {
    const algoObj = resolveConstExpr(args[0], context);
    if (algoObj?.type === "ObjectExpression") {
      const ivProp = getObjectProperty(algoObj, "iv") ?? getObjectProperty(algoObj, "counter");
      const ivVal = isAstNode(ivProp?.value) ? ivProp.value : undefined;
      if (isStaticZeroOrLiteralIv(node, ivVal, context) || isMadeOnce(node, ivVal, context)) {
        context.report({ node: ivVal ?? node, messageId: "staticIv" });
      }
    }
  }
}
