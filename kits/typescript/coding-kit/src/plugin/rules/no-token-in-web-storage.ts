import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  isShadowedIdentifier,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { namesSecret } from "../sensitive-names.ts";

const STORES = new Set(["localStorage", "sessionStorage"]);
const PAGES = new Set(["globalThis", "self", "window"]);

/** Whether a key or a value is a token, by its name. `accept-cookie` says what a visitor clicked. */
const namesToken = (name: string | undefined): boolean =>
  name !== undefined && namesSecret(name) && !/cookies?$/i.test(name);

/** `localStorage` or `window.localStorage`, also in a const, and not a variable of that name. */
function isStore(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  const name = getIdentifierName(target);
  if (target !== undefined && name !== undefined)
    return STORES.has(name) && !isShadowedIdentifier(context, target, name);
  return (
    STORES.has(getMemberPropertyName(target) ?? "") &&
    PAGES.has(getIdentifierName(unwrapExpression(target?.object)) ?? "")
  );
}

/** The name of a token in what is stored: `accessToken`, or a part of `JSON.stringify({ user, accessToken })`. */
function tokenIn(value: AstNode, context: RuleContext): string | undefined {
  let found: string | undefined;
  walkAst(value, (part) => {
    // `hash(token)` and `token.length` hold no token. `String(token)` and `JSON.stringify({ token })` do.
    if (part.type === "CallExpression") {
      return /^(?:JSON\.stringify|String)$/.test(context.sourceCode.getText(part.callee ?? part));
    }
    // In `{ selectedToken: token.symbol }`, what is read says more than the key.
    const value = part.type === "Property" && isAstNode(part.value) ? unwrapExpression(part.value) : part;
    const name = value?.type === "MemberExpression" ? getMemberPropertyName(value) : getIdentifierName(part);
    if (found === undefined && namesToken(name)) found = name;
    return found === undefined && value?.type !== "MemberExpression";
  });
  return found;
}

export const noTokenInWebStorage: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a sign-in token in `localStorage` or `sessionStorage`, where every script on the page can read it; keep it in a cookie with `HttpOnly`.",
    },
    messages: {
      tokenInStorage:
        "Every script on the page can read `{{name}}` from here, also one that an attacker gets in, and use it elsewhere. Let the server set it in a cookie with `HttpOnly`, `Secure` and `SameSite`.",
    },
    schema: [],
  },
  create(context) {
    const check = (node: AstNode, key: string | undefined, value: AstNode | null | undefined): void => {
      if (value == null || getStringValue(resolveConstExpr(value, context)) !== undefined) return;
      const name = namesToken(key) ? key : tokenIn(value, context);
      if (name !== undefined) context.report({ node, messageId: "tokenInStorage", data: { name } });
    };
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (getMemberPropertyName(callee) !== "setItem" || !isStore(callee?.object, context)) return;
        const [key, value] = node.arguments ?? [];
        check(node, resolveStaticString(key, context), value);
      },
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        if (target?.type !== "MemberExpression" || !isStore(target.object, context)) return;
        check(node, getMemberPropertyName(target), node.right);
      },
    };
  },
};
