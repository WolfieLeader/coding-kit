import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const COOKIE_SETTERS = new Set(["setCookie", "setSignedCookie", "cookie"]);
const HEADER_SETTERS = new Set(["set", "append", "header", "setHeader"]);

function isInvalidSameSite(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Literal" && target.value === false) return true;
  if (target.type === "Literal" && typeof target.value === "string") {
    const lower = target.value.trim().toLowerCase();
    return lower !== "lax" && lower !== "strict" && lower !== "none";
  }
  return false;
}

function missingCookieFlagsFromObject(optionsNode: AstNode | undefined, context: RuleContext): string[] {
  const obj = resolveConstExpr(optionsNode, context);
  if (obj?.type !== "ObjectExpression") return [];
  const hasSpread = (obj.properties ?? []).some((p) => p.type === "SpreadElement");

  const missing: string[] = [];
  const httpOnly = getObjectProperty(obj, "httpOnly");
  const secure = getObjectProperty(obj, "secure");
  const sameSite = getObjectProperty(obj, "sameSite");

  const explicitHttpOnlyFalse =
    httpOnly !== undefined && isAstNode(httpOnly.value) && isLiteralBooleanFalse(httpOnly.value);
  const explicitSecureTrue = secure !== undefined && isAstNode(secure.value) && isLiteralBooleanTrue(secure.value);
  const explicitSecureFalse = secure !== undefined && isAstNode(secure.value) && isLiteralBooleanFalse(secure.value);
  const explicitSameSiteInvalid =
    sameSite !== undefined && isAstNode(sameSite.value) && isInvalidSameSite(sameSite.value);
  const explicitSameSiteSafe =
    sameSite !== undefined && isAstNode(sameSite.value) && isExplicitSameSiteSafe(sameSite.value);

  // Double-submit CSRF cookies intentionally set `httpOnly: false` while enforcing both
  // `secure: true` and `sameSite: "Lax" | "Strict"`.
  const isCsrfDoubleSubmit = explicitHttpOnlyFalse && explicitSecureTrue && explicitSameSiteSafe;

  if (!isCsrfDoubleSubmit && (explicitHttpOnlyFalse || (!hasSpread && httpOnly === undefined))) {
    missing.push("httpOnly: true");
  }
  if (explicitSecureFalse || (!hasSpread && secure === undefined)) {
    missing.push("secure: true");
  }
  if (explicitSameSiteInvalid || (!hasSpread && sameSite === undefined)) {
    missing.push('sameSite: "Lax" | "Strict"');
  }
  return missing;
}

function isLiteralBooleanTrue(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  return target?.type === "Literal" && target.value === true;
}

function isExplicitSameSiteSafe(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "Literal" || typeof target.value !== "string") return false;
  const lower = target.value.trim().toLowerCase();
  return lower === "lax" || lower === "strict";
}

function missingCookieFlagsFromHeaderValue(headerValue: string): string[] {
  const lower = headerValue.toLowerCase();
  // Cookie deletion (`Max-Age=0`) does not mint a session cookie.
  if (/\bmax-age\s*=\s*0\b/.test(lower)) return [];

  const missing: string[] = [];
  if (!/;\s*httponly(?:\s*;|\s*$)/.test(lower)) missing.push("HttpOnly");
  if (!/;\s*secure(?:\s*;|\s*$)/.test(lower)) missing.push("Secure");
  if (!/;\s*samesite\s*=\s*(?:lax|strict|none)(?:\s*;|\s*$)/.test(lower)) missing.push("SameSite");
  return missing;
}

function isLiteralBooleanFalse(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  return target?.type === "Literal" && target.value === false;
}

function getHeaderStaticParts(node: AstNode | null | undefined): string | undefined {
  const direct = getStringValue(node);
  if (direct !== undefined) return direct;
  const target = unwrapExpression(node);
  if (target?.type === "TemplateLiteral") {
    return (target.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join("VALUE");
  }
  if (target?.type === "BinaryExpression" && target.operator === "+") {
    const left = getHeaderStaticParts(target.left) ?? "VALUE";
    const right = getHeaderStaticParts(target.right) ?? "VALUE";
    return `${left}${right}`;
  }
  return undefined;
}

function isCookieDeletionOptions(optionsNode: AstNode | undefined, context: RuleContext): boolean {
  const obj = resolveConstExpr(optionsNode, context);
  if (obj?.type !== "ObjectExpression") return false;
  const maxAge = getObjectProperty(obj, "maxAge");
  const val = isAstNode(maxAge?.value) ? resolveConstExpr(maxAge.value, context) : undefined;
  return val?.type === "Literal" && val.value === 0;
}

function resolveCookieOptionsArg(fnName: string, args: readonly AstNode[], context: RuleContext): AstNode | undefined {
  if (fnName === "setSignedCookie") {
    return args[4] ?? (resolveConstExpr(args[3], context)?.type === "ObjectExpression" ? args[3] : undefined);
  }
  if (fnName === "cookie") {
    return args[2];
  }
  // Support both 4-arg Hono `setCookie(c, name, val, opts)` and 3-arg `setCookie(name, val, opts)`.
  if (args[3] !== undefined) return args[3];
  if (resolveConstExpr(args[2], context)?.type === "ObjectExpression") return args[2];
  return undefined;
}

function isCookiesStoreSetCall(callee: AstNode): boolean {
  if (callee.type !== "MemberExpression" || getMemberPropertyName(callee) !== "set") return false;
  const obj = unwrapExpression(callee.object);
  if (obj?.type === "Identifier" && getIdentifierName(obj) === "cookieStore") return true;
  if (obj?.type === "CallExpression") {
    const inner = unwrapExpression(obj.callee);
    const name = inner?.type === "MemberExpression" ? getMemberPropertyName(inner) : getIdentifierName(inner);
    return name === "cookies";
  }
  return false;
}

export const requireSecureCookieFlags: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require `HttpOnly`, `Secure`, and `SameSite` flags on `Set-Cookie` headers and `setCookie()` calls.",
    },
    messages: {
      missingFlags:
        "Cookie is missing required security flags ({{missing}}). Set `HttpOnly`, `Secure`, and `SameSite` (`Lax` or `Strict`) so cookies cannot be stolen over HTTP, XSS, or CSRF.",
    },
    schema: [],
  },
  create(context) {
    return {
      Property(node) {
        const key = getPropertyName(node.key, Boolean(node.computed));
        if (key?.toLowerCase() !== "set-cookie") return;
        const val = isAstNode(node.value) ? resolveConstExpr(node.value, context) : undefined;
        if (val === undefined) return;
        const headerNodes: readonly (AstNode | null | undefined)[] =
          val.type === "ArrayExpression" ? (val.elements ?? []) : [val];
        for (const item of headerNodes) {
          if (item === null || item === undefined) continue;
          const text = getHeaderStaticParts(resolveConstExpr(item, context));
          if (text === undefined) continue;
          const missing = missingCookieFlagsFromHeaderValue(text);
          if (missing.length > 0) {
            context.report({ node: item, messageId: "missingFlags", data: { missing: missing.join(", ") } });
          }
        }
      },
      CallExpression(node) {
        const checkOptsObject = (optsNode: AstNode | undefined): void => {
          if (optsNode === undefined) {
            context.report({
              node,
              messageId: "missingFlags",
              data: { missing: 'httpOnly: true, secure: true, sameSite: "Lax" | "Strict"' },
            });
            return;
          }
          if (isCookieDeletionOptions(optsNode, context)) return;
          const missing = missingCookieFlagsFromObject(optsNode, context);
          if (missing.length > 0) {
            context.report({ node: optsNode, messageId: "missingFlags", data: { missing: missing.join(", ") } });
          }
        };

        const callee = unwrapExpression(node.callee);
        const args = node.arguments ?? [];

        if (callee !== undefined && isCookiesStoreSetCall(callee)) {
          const optsNode =
            args[2] ?? (resolveConstExpr(args[0], context)?.type === "ObjectExpression" ? args[0] : undefined);
          checkOptsObject(optsNode);
          return;
        }

        const fnName = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
        if (fnName !== undefined && COOKIE_SETTERS.has(fnName)) {
          checkOptsObject(resolveCookieOptionsArg(fnName, args, context));
          return;
        }

        if (
          callee?.type === "MemberExpression" &&
          fnName !== undefined &&
          HEADER_SETTERS.has(fnName) &&
          args.length >= 2 &&
          getStringValue(resolveConstExpr(args[0], context))?.toLowerCase() === "set-cookie"
        ) {
          const rawHeaderArg = resolveConstExpr(args[1], context);
          const headerNodes: readonly (AstNode | null | undefined)[] =
            rawHeaderArg?.type === "ArrayExpression" ? (rawHeaderArg.elements ?? []) : [args[1]];
          for (const item of headerNodes) {
            if (item === null || item === undefined) continue;
            const text = getHeaderStaticParts(resolveConstExpr(item, context));
            if (text === undefined) continue;
            const missing = missingCookieFlagsFromHeaderValue(text);
            if (missing.length > 0) {
              context.report({ node: item, messageId: "missingFlags", data: { missing: missing.join(", ") } });
            }
          }
        }
      },
    };
  },
};
