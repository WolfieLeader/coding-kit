import {
  answersRequests,
  asNodeList,
  calledFunction,
  closest,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  importedName,
  isAstNode,
  isClientStatement,
  isDecidedOn,
  mentionsInCode,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { leaves, originOf, PARSES } from "../origin.ts";

/** They read a token, and don't look at its signature. */
const DECODERS = new Set([
  "@tsndr/cloudflare-worker-jwt decode",
  "@tsndr/cloudflare-worker-jwt default.decode",
  "hono/jwt decode",
  "jose UnsecuredJWT.decode",
  "jose decodeJwt",
  "jsonwebtoken decode",
  "jwt-decode default",
  "jwt-decode jwtDecode",
]);
/** When a token ends, and which key to check it with. A wrong one opens nothing: the token is checked again after it. */
const HARMLESS = new Set(["exp", "header", "iat", "nbf"]);
/** `jwtVerify(token, key)` and `verifyIdToken(token)`, and not `verifyCsrfToken(token)`. */
const VERIFIES = /^(?:jwt_?)?verify(?!\w*(?:captcha|csrf))(?:\w*(?:jw[st]|session|signature|token))?$/i;
/** What to use instead of a decoder, where the package has it. */
const VERIFIERS: Readonly<Record<string, string>> = {
  "hono/jwt": "verify",
  jose: "jwtVerify",
  jsonwebtoken: "jwt.verify",
};

/** What is read of a value: the names in `const { exp } = decodeJwt(token)`, and in `decoded.exp` for a const. */
function readNames(value: AstNode, context: RuleContext): readonly string[] | undefined {
  let whole = value;
  while (whole.parent?.expression === whole || whole.parent?.type === "ChainExpression") whole = whole.parent;
  const { parent } = whole;
  if (parent?.type === "MemberExpression" && parent.object === whole) return [getMemberPropertyName(parent) ?? ""];
  // `if (!decoded) return` and `decoded ? decoded.exp : 0` ask whether it is there.
  const isAsked = parent?.test === whole || (parent?.operator === "&&" && parent.left === whole);
  if (parent?.type === "UnaryExpression" || isAsked) return [];
  if (parent?.type !== "VariableDeclarator") return undefined;
  if (parent.id?.type === "ObjectPattern") {
    return (parent.id.properties ?? []).map(({ key, computed }) => getPropertyName(key, computed) ?? "");
  }
  const uses = parent.id == null ? [] : (findVariable(parent.id, context)?.references ?? []);
  const names = uses.filter((use) => use.init !== true).map(({ identifier }) => readNames(identifier, context));
  return names.length > 0 && names.every((name) => name !== undefined) ? names.flat() : undefined;
}

/** Whether the function that reads the token also checks this very one: `jwtVerify(token, keyOf(issuer))`. */
function isVerifiedToo(token: AstNode, context: RuleContext): boolean {
  const { getText } = context.sourceCode;
  const text = getText(token);
  let found = false;
  walkAst(enclosingFunction(token) ?? closest(token, ({ type }) => type === "Program"), (node) => {
    // `try { await jwtVerify(token, key); } catch {}` goes on with a token that isn't right.
    const isSwallowed = node.type === "TryStatement" && node.handler != null && !leaves(node.handler.body, context);
    if (isSwallowed && closest(token, (at) => at === node.block) === undefined) return false;
    found ||=
      node.type === "CallExpression" &&
      VERIFIES.test(nameOf(node.callee) ?? "") &&
      node.arguments?.some((argument) => getText(argument) === text) === true;
    return !found;
  });
  return found;
}

/** `const token = jwt.sign(…)`: the code made this token itself. */
function isMadeHere(token: AstNode, context: RuleContext): boolean {
  return /^sign/i.test(nameOf(resolveConstExpr(token, context)?.callee) ?? "");
}

/** `readBody(event)` and `getForm(request)` read what a visitor sent. */
const READS_INPUT = /^(?:get|parse|read)\w*(?:body|form|input|json|params?|payload|query)$/i;
/** `exchangeCode(c, code)` takes the request along, and asks the provider. `getTokens(req)` may read the request. */
const ASKS_PROVIDER = /^(?:exchange|redeem)|grant/i;

/**
 * `await answer.json()` and `await client.exchange(code)`, also in `Tokens.parse(…)` and as the `data` of either, and not
 * `await readBody(event)`.
 */
function isAnswer(node: AstNode | null | undefined, context: RuleContext, seen = new Set<AstNode>()): boolean {
  const target = resolveConstExpr(node, context);
  // `const tokens = parse(tokens)` leads back to itself.
  if (target === undefined || seen.has(target)) return false;
  seen.add(target);
  if (getMemberPropertyName(target) === "data") return isAnswer(target.object, context, seen);
  const call = target.type === "AwaitExpression" ? unwrapExpression(target.argument) : target;
  if (call?.type !== "CallExpression") {
    const { node: declared, name } = findVariable(target, context)?.defs?.[0] ?? {};
    const isData = declared?.id?.type === "ObjectPattern" && getPropertyName(name?.parent?.key) === "data";
    return /^(?:account|tokens?)$/.test(nameOf(call) ?? "") || (isData && isAnswer(declared.init, context, seen));
  }
  const parts = call.arguments ?? [];
  const name = nameOf(call.callee) ?? "";
  if (/parse$/i.test(name)) return parts.some((part) => isAnswer(part, context, seen));
  const getsRequest = parts.some((part) => /^(?:c|context|ctx|event|req|request)$/.test(nameOf(part) ?? ""));
  return call !== target && !READS_INPUT.test(name) && (!getsRequest || ASKS_PROVIDER.test(name));
}

/**
 * An ID token that the code just got from the provider itself, over TLS, needs no other proof (OpenID Connect 3.1.3.7):
 * `const { id_token } = await answer.json()`, or `account.id_token` in a callback of Auth.js.
 */
function isFromProvider(token: AstNode, context: RuleContext): boolean {
  if (originOf(token, context) === "request") return false;
  // `const idToken = tokens.id_token`.
  const value = resolveConstExpr(token, context);
  // `tokens.idToken()`.
  const made = value?.type === "CallExpression" ? unwrapExpression(value.callee) : value;
  if (made === undefined || ![token, made].some((part) => /^id_?token$/i.test(nameOf(part) ?? ""))) return false;
  if (made.type === "MemberExpression") return isAnswer(made.object, context);
  return isAnswer(findVariable(made, context)?.defs?.[0]?.node?.init, context);
}

/** `options.expiresIn = "7d"`, on a line of its own. */
function isFilledLater(name: AstNode, key: string, context: RuleContext): boolean {
  return (findVariable(name, context)?.references ?? []).some(({ identifier: { parent } }) => {
    return parent?.type === "MemberExpression" && getMemberPropertyName(parent) === key;
  });
}

/** Whether an object that is written here leaves out `key`. What another file or a spread adds, nobody sees here. */
function leavesOut(node: AstNode | undefined, key: string, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target?.type !== "ObjectExpression" || hasSpreadElement(target)) return false;
  if (node !== undefined && isFilledLater(node, key, context)) return false;
  return getObjectProperty(target, key) === undefined;
}

/** The calls after `new SignJWT(claims)`, by name: `setIssuedAt`, `setExpirationTime`, `sign`. */
function stepsAfter(made: AstNode): ReadonlyMap<string, AstNode> {
  const steps = new Map<string, AstNode>();
  for (let at = made; at.parent?.type === "MemberExpression" && at.parent.parent?.callee === at.parent;) {
    steps.set(getMemberPropertyName(at.parent) ?? "", at.parent.parent);
    at = at.parent.parent;
  }
  return steps;
}

/** What says whose tokens these are. `jose` looks at none of them unless it is told to. */
const BINDINGS = ["issuer", "audience", "algorithms"];
const OWNER_CLAIMS = new Set(["aud", "iss"]);
/** What a token is for. Two kinds with one key are apart when the code compares it: a reset link opens no session. */
const KIND_CLAIMS = new Set(["kind", "purpose", "token_type", "token_use", "tokenType", "tokenUse", "typ", "type"]);
/** What the claims go by. An `event.type` says nothing about a token. */
const CLAIMS = /^(?:claims?|decoded|jwt|payload|token|verified)$|(?:Claims|Payload|Token)$/;
const HAS_CLAIMS = /claims|decoded|jwtVerify|payload|verified/i;

/** `payload.type`, and `type` after `const { type } = payload`. */
function isKind(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  const { key, ownerName } =
    value?.type === "MemberExpression"
      ? { key: getMemberPropertyName(value), ownerName: nameOf(value.object) }
      : (pickedFrom(value, context) ?? {});
  return KIND_CLAIMS.has(key ?? "") && CLAIMS.test(ownerName ?? "");
}

/** Whether `test` is true of a part of this code. */
function hasPart(node: unknown, test: (part: AstNode) => boolean): boolean {
  let found = false;
  walkAst(isAstNode(node) ? node : undefined, (part) => {
    found ||= test(part);
    return !found;
  });
  return found;
}

/**
 * Whether the code compares by itself whose token it is: `payload.iss !== ISSUER`, `const { aud } = payload`, or
 * `iss: z.literal(ISSUER)` in the schema that reads the claims. For a key of its own, what the token is for will do.
 */
function comparesByHand(verify: AstNode, isProviders: boolean, context: RuleContext): boolean {
  const { getText } = context.sourceCode;
  /** `z.literal(ISSUER)` takes one text, and `z.string()` every one. */
  const takesOne = (schema: unknown): boolean =>
    isAstNode(schema) && /\.(?:enum|literal|Literals?|picklist)\(/.test(getText(schema));
  const isSchema = (value: unknown): boolean => isAstNode(value) && /^(?:Schema|v|z)\./.test(getText(value));
  const isClaim = (name = ""): boolean => OWNER_CLAIMS.has(name) || (!isProviders && KIND_CLAIMS.has(name));
  const comparesInSchema = (parse: AstNode): boolean =>
    [unwrapExpression(parse.callee)?.object, ...(parse.arguments ?? [])].some((schema) =>
      hasPart(
        resolveConstExpr(schema, context),
        ({ type, key, computed, value }) =>
          type === "Property" && isClaim(getPropertyName(key, computed)) && takesOne(value),
      ),
    );
  const scope = enclosingFunction(verify) ?? closest(verify, ({ type }) => type === "Program");
  return hasPart(scope, (node) => {
    switch (node.type) {
      case "MemberExpression":
        return OWNER_CLAIMS.has(getMemberPropertyName(node) ?? "") && isDecidedOn(node, context);
      case "Property": {
        const isOwner = OWNER_CLAIMS.has(getPropertyName(node.key, node.computed) ?? "");
        // `const { iss } = payload`.
        if (node.parent?.type === "ObjectPattern") {
          return isOwner && isAstNode(node.value) && isDecidedOn(node.value, context);
        }
        const isGiven = isAstNode(node.value) && isDecidedOn(node.value, context);
        return isOwner && isGiven && (!isSchema(node.value) || takesOne(node.value));
      }
      case "BinaryExpression": {
        const isEquality = /^[!=]==?$/.test(node.operator ?? "");
        return !isProviders && isEquality && [node.left, node.right].some((side) => isKind(side, context));
      }
      case "CallExpression":
        return PARSES.test(nameOf(node.callee) ?? "") && HAS_CLAIMS.test(getText(node)) && comparesInSchema(node);
      default:
        return false;
    }
  });
}

/**
 * Whether a key is the key set of a provider: `createRemoteJWKSet(url)`, also from a function that makes it, and from a
 * field, a getter or a method: `this.jwks`, `keys.jwks`, `this.getKeys()`.
 */
function isProvidersKey(key: AstNode | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(key, context);
  const target = made?.type === "AwaitExpression" ? unwrapExpression(made.argument) : made;
  const isMaker = (part: AstNode): boolean =>
    part.type === "CallExpression" && nameOf(part.callee) === "createRemoteJWKSet";
  if (target === undefined || isMaker(target)) return target !== undefined;
  const isCall = target.type === "CallExpression";
  if (isCall && hasPart(calledFunction(target, context), isMaker)) return true;
  const read = isCall ? unwrapExpression(target.callee) : target;
  const name = getMemberPropertyName(read);
  if (read === undefined || name === undefined) return false;
  const owner = unwrapExpression(read.object);
  if (owner?.type !== "ThisExpression") {
    return hasPart(getObjectProperty(resolveConstExpr(owner, context), name), isMaker);
  }
  return hasPart(
    closest(read, ({ type }) => type === "ClassBody"),
    (part) => {
      const field = part.type === "AssignmentExpression" ? unwrapExpression(part.left) : undefined;
      const isSet = getMemberPropertyName(field) === name && field?.object?.type === "ThisExpression";
      const isField = /^(?:MethodDefinition|PropertyDefinition)$/.test(part.type) && getPropertyName(part.key) === name;
      return (isSet || isField) && hasPart(part, isMaker);
    },
  );
}

/**
 * Whether this `jwtVerify` takes every token that the key ever signed. With the key set of a provider, which signs for other
 * apps too, `algorithms` alone still lets their tokens in.
 */
function takesAnyones(verify: AstNode, context: RuleContext, bindings: readonly string[] = BINDINGS): boolean {
  const [, key, options] = verify.arguments ?? [];
  // `verify(token, key, "HS256")` of `hono/jwt` names the algorithm alone.
  const isText = resolveStaticString(options, context) !== undefined;
  const isLeftOut = (name: string): boolean => options === undefined || isText || leavesOut(options, name, context);
  const isProviders = isProvidersKey(key, context);
  if (!(isProviders ? bindings.slice(0, 2) : bindings).every(isLeftOut)) return false;
  // The file makes these tokens itself, and only this kind.
  let made = 0;
  walkAst(
    closest(verify, ({ type }) => type === "Program"),
    ({ type, callee }) => {
      const { from, name } = type === "CallExpression" ? (importedName(callee, context) ?? {}) : {};
      if ((type === "NewExpression" && nameOf(callee) === "SignJWT") || (from === "hono/jwt" && name === "sign"))
        made += 1;
    },
  );
  return (isProviders || made !== 1) && !comparesByHand(verify, isProviders, context);
}

type Parts = ReadonlyMap<string, unknown>;

/** Every part of an object that is written here, or undefined when the file may not show all of them. */
function partsOf(node: AstNode | undefined, context: RuleContext): Parts | undefined {
  if (node === undefined) return new Map();
  const target = resolveConstExpr(node, context);
  // A second use of its name can add a part: `claims.sub = user.id`.
  const uses = findVariable(node, context)?.references.filter(({ init }) => init !== true) ?? [];
  if (target?.type !== "ObjectExpression" || uses.length > 1) return undefined;
  const parts = new Map<string, unknown>();
  for (const { key, computed, value } of target.properties ?? []) {
    const name = getPropertyName(key, computed);
    if (name === undefined) return undefined;
    parts.set(name, value);
  }
  return parts;
}

const PROVIDER_CLAIMS = new Set(["iat", "iss"]);
const PROVIDER_HEADERS = new Set(["alg", "kid", "typ"]);

/**
 * A provider token for Apple's push service: `iss` and `iat`, signed with `ES256` and a `kid`. Apple takes no `exp`, and
 * refuses the token an hour after its `iat`. One more claim, and the token says something about someone, and needs an
 * end: https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns
 */
function isForApplePush(claims: Parts, header: Parts, context: RuleContext): boolean {
  const textOf = (name: string): string | undefined => {
    const value = header.get(name);
    return isAstNode(value) ? resolveStaticString(value, context) : undefined;
  };
  return (
    claims.size === PROVIDER_CLAIMS.size &&
    [...claims.keys()].every((name) => PROVIDER_CLAIMS.has(name)) &&
    [...header.keys()].every((name) => PROVIDER_HEADERS.has(name)) &&
    textOf("alg") === "ES256" &&
    header.has("kid") &&
    (!header.has("typ") || textOf("typ") === "JWT")
  );
}

/** What each step of `jose` adds to the claims, or to nothing in them. */
const JOSE_STEPS = new Map([
  ["setIssuedAt", "iat"],
  ["setIssuer", "iss"],
  ["setProtectedHeader", undefined],
  ["sign", undefined],
]);

/** `new SignJWT({ iss, iat }).setProtectedHeader({ alg: "ES256", kid }).sign(key)`. */
function isJoseForApplePush(claims: AstNode | undefined, steps: Parts, context: RuleContext): boolean {
  const written = partsOf(claims, context);
  const made = steps.get("setProtectedHeader");
  const header = isAstNode(made) ? partsOf(made.arguments?.[0], context) : undefined;
  if (written === undefined || header === undefined) return false;
  if (![...steps.keys()].every((step) => JOSE_STEPS.has(step))) return false;
  const added = [...steps].flatMap(([step, call]): [string, unknown][] => {
    const claim = JOSE_STEPS.get(step);
    return claim === undefined ? [] : [[claim, call]];
  });
  return isForApplePush(new Map([...written, ...added]), header, context);
}

const PROVIDER_OPTIONS = new Set(["algorithm", "header", "issuer", "keyid"]);

/** `jwt.sign({ iss }, key, { algorithm: "ES256", keyid })`, which writes `iat` by itself. */
function isJsonwebtokenForApplePush(claims: AstNode, options: AstNode | undefined, context: RuleContext): boolean {
  const written = partsOf(claims, context);
  const given = partsOf(options, context);
  const own = given?.get("header");
  const header = isAstNode(own) ? partsOf(own, context) : new Map<string, unknown>();
  if (written === undefined || given === undefined || header === undefined) return false;
  if (![...given.keys()].every((name) => PROVIDER_OPTIONS.has(name))) return false;
  const rename = (from: string, to: string): [string, unknown][] => (given.has(from) ? [[to, given.get(from)]] : []);
  return isForApplePush(
    new Map([["iat", undefined], ...written, ...rename("issuer", "iss")]),
    new Map([...header, ...rename("algorithm", "alg"), ...rename("keyid", "kid")]),
    context,
  );
}

/** Whether `sign(claims, key, options)` of `jsonwebtoken` or `hono/jwt` makes a token with no end. */
function signsEndless(sign: AstNode, from: string, context: RuleContext): boolean {
  const [claims, , options] = sign.arguments ?? [];
  if (claims === undefined || !leavesOut(claims, "exp", context)) return false;
  if (from !== "jsonwebtoken") return from === "hono/jwt";
  const hasNoOptions =
    options === undefined || FUNCTION_TYPES.has(options.type) || leavesOut(options, "expiresIn", context);
  return hasNoOptions && !isJsonwebtokenForApplePush(claims, options, context);
}

/** What `verify` of `hono/jwt` can compare. It always asks for the algorithm. */
const HONO_BINDINGS = ["iss", "aud"];

/**
 * `jwt.verify(token, publicKey, { issuer })`: which algorithms pass then depends on what the key looks like. A name
 * such as `JWT_SECRET` says that it is a secret, and with one only the HMAC ones pass.
 */
function leavesAlgorithmOpen(verify: AstNode, context: RuleContext): boolean {
  const [, key, options] = verify.arguments ?? [];
  const isSecret = [key, resolveConstExpr(key, context)].some((part) => /secret/i.test(nameOf(part) ?? ""));
  if (key === undefined || isSecret) return false;
  return options === undefined || FUNCTION_TYPES.has(options.type) || leavesOut(options, "algorithms", context);
}

/** What a verifier leaves out, as the message that says so. */
function looseVerify(call: AstNode, verifier: string, context: RuleContext): string | undefined {
  switch (verifier) {
    case "jose jwtVerify":
      return takesAnyones(call, context) ? "unbound" : undefined;
    case "hono/jwt verify":
      return takesAnyones(call, context, HONO_BINDINGS) ? "unbound" : undefined;
    case "jsonwebtoken verify":
      return leavesAlgorithmOpen(call, context) ? "openAlgorithm" : undefined;
    default:
      return undefined;
  }
}

export const requireTokenChecks: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a token to be checked before it is believed: its signature (`jwtVerify`, not `decodeJwt`), whose it is (`issuer`, `audience`), an end when it is signed (`setExpirationTime`, `expiresIn`), and on a sign-in callback the `state` or PKCE that ties the code to this visitor.",
    },
    messages: {
      unverified:
        "`{{name}}` reads the token and checks nothing, so anyone can write one that says they are an admin. Use `{{verify}}` with the issuer's key.",
      unbound:
        "This takes every token that the key signed, also one that was made for another app or for another use. Say whose tokens you take: `jwtVerify(token, key, { issuer, audience, algorithms })`.",
      openAlgorithm:
        'Without `algorithms`, the token and the look of the key decide how the signature is checked, and older versions then take one that was made with your public key as an HMAC secret. Name what you sign with: `{ algorithms: ["RS256"] }`.',
      endless:
        'This token has no end, so a stolen one works forever. Give it one: `.setExpirationTime("15m")` with `jose`, `expiresIn` with `jsonwebtoken`, `exp` in the payload with `hono/jwt`.',
      openCallback:
        "Nothing in this file ties this code to the visitor who began to sign in, so an attacker can send them a link with a code of their own. Send a `code_verifier` (PKCE), and compare `state` with the cookie that you set.",
    },
    schema: [],
  },
  create(context) {
    let inPage = false;
    const checkGrant = (node: AstNode): void => {
      if (mentionsInCode(/\b(?:code_?verifier|nonce|state)\b/i, context)) return;
      context.report({ node, messageId: "openCallback" });
    };
    return {
      // A page has no key to check with, and the server that it asks checks the token again.
      Program(node) {
        const isPage =
          asNodeList(node.body).some((statement) => isClientStatement(statement)) ||
          mentionsInCode(/\b(?:localStorage|sessionStorage|window)\./, context);
        inPage = isPage && !answersRequests(node);
      },
      CallExpression(node) {
        const [token, value] = node.arguments ?? [];
        if (token === undefined) return;
        const { from = "", name = "" } = importedName(node.callee, context) ?? {};
        if (DECODERS.has(`${from} ${name}`) && !inPage) {
          // Whether it is there says nothing about it: anyone can write a token.
          const reads = readNames(node, context) ?? [];
          if (reads.length > 0 && reads.every((read) => HARMLESS.has(read))) return;
          if (isMadeHere(token, context)) return;
          if (isVerifiedToo(token, context) || isFromProvider(token, context)) return;
          const verify = VERIFIERS[from] ?? "jwtVerify";
          context.report({ node, messageId: "unverified", data: { name: nameOf(node.callee) ?? name, verify } });
        }
        const issue = looseVerify(node, `${from} ${name}`, context);
        if (issue !== undefined) context.report({ node, messageId: issue });
        if (name === "sign" && signsEndless(node, from, context)) context.report({ node, messageId: "endless" });
        // `body.set("grant_type", "authorization_code")`.
        const isSet = /^(?:append|set)$/.test(getMemberPropertyName(unwrapExpression(node.callee)) ?? "");
        if (isSet && getStringValue(token) === "grant_type" && getStringValue(value) === "authorization_code") {
          checkGrant(node);
        }
      },
      NewExpression(node) {
        const { from, name } = importedName(node.callee, context) ?? {};
        const steps = from === "jose" && name === "SignJWT" ? stepsAfter(node) : new Map<string, AstNode>();
        if (!steps.has("sign") || steps.has("setExpirationTime")) return;
        const [claims] = node.arguments ?? [];
        if (isJoseForApplePush(claims, steps, context)) return;
        if (claims === undefined || leavesOut(claims, "exp", context)) context.report({ node, messageId: "endless" });
      },
      ObjectExpression(node) {
        const grant = getObjectProperty(node, "grant_type")?.value;
        if (!isAstNode(grant) || getStringValue(unwrapExpression(grant)) !== "authorization_code") return;
        if (getObjectProperty(node, "code") !== undefined) checkGrant(node);
      },
    };
  },
};
