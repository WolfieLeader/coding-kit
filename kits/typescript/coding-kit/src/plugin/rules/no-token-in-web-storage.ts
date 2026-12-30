import {
  getIdentifierName,
  getMemberPropertyName,
  isShadowedIdentifier,
  pickedFrom,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { storedToken } from "../stored-token.ts";

const STORES = new Set(["localStorage", "sessionStorage"]);
const PAGES = new Set(["globalThis", "self", "window"]);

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
      const name = storedToken(key, value, context);
      if (name !== undefined) context.report({ node, messageId: "tokenInStorage", data: { name } });
    };
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        // `const { setItem } = localStorage`.
        const picked = callee?.type === "Identifier" ? pickedFrom(callee, context) : undefined;
        const store = picked === undefined ? callee?.object : picked.owner;
        if ((picked?.key ?? getMemberPropertyName(callee)) !== "setItem" || !isStore(store, context)) return;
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
