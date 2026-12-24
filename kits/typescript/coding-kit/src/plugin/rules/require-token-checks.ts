import {
  answersRequests,
  asNodeList,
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
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { leaves, originOf } from "../origin.ts";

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

/** The names of the calls after `new SignJWT(claims)`: `setIssuedAt`, `setExpirationTime`, `sign`. */
function stepsAfter(made: AstNode): readonly string[] {
  const names: string[] = [];
  for (let at = made; at.parent?.type === "MemberExpression" && at.parent.parent?.callee === at.parent;) {
    names.push(getMemberPropertyName(at.parent) ?? "");
    at = at.parent.parent;
  }
  return names;
}

export const requireTokenChecks: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a token to be checked before it is believed: its signature (`jwtVerify`, not `decodeJwt`), an end when it is signed (`setExpirationTime`, `expiresIn`), and on a sign-in callback the `state` or PKCE that ties the code to this visitor.",
    },
    messages: {
      unverified:
        "`{{name}}` reads the token and checks nothing, so anyone can write one that says they are an admin. Use `{{verify}}` with the issuer's key.",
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
      if (/\b(?:code_?verifier|nonce|state)\b/i.test(context.sourceCode.getText())) return;
      context.report({ node, messageId: "openCallback" });
    };
    return {
      // A page has no key to check with, and the server that it asks checks the token again.
      Program(node) {
        const isPage =
          asNodeList(node.body).some((statement) => isClientStatement(statement)) ||
          /\b(?:localStorage|sessionStorage|window)\./.test(context.sourceCode.getText());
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
        const options = node.arguments?.[2];
        const hasNoOptions =
          options === undefined || FUNCTION_TYPES.has(options.type) || leavesOut(options, "expiresIn", context);
        const isEndless = (from === "jsonwebtoken" && hasNoOptions) || from === "hono/jwt";
        if (name === "sign" && isEndless && leavesOut(token, "exp", context)) {
          context.report({ node, messageId: "endless" });
        }
        // `body.set("grant_type", "authorization_code")`.
        const isSet = /^(?:append|set)$/.test(getMemberPropertyName(unwrapExpression(node.callee)) ?? "");
        if (isSet && getStringValue(token) === "grant_type" && getStringValue(value) === "authorization_code") {
          checkGrant(node);
        }
      },
      NewExpression(node) {
        const { from, name } = importedName(node.callee, context) ?? {};
        const steps = from === "jose" && name === "SignJWT" ? stepsAfter(node) : [];
        if (!steps.includes("sign") || steps.includes("setExpirationTime")) return;
        const [claims] = node.arguments ?? [];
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
