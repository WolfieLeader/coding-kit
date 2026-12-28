import {
  closest,
  enclosingFunction,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { REQUEST_NAMES } from "../origin.ts";

/** A cache between the server and the visitor may keep it, and give it to the next one. */
const SHARED = /\bpublic\b|\bs-maxage=(?!0\b)/i;
/** Only a shared cache reads these, so any time to keep the answer is one to share it. */
const SHARED_CACHE_HEADERS = new Set(["cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control"]);
const KEPT = /\b(?:public\b|(?:max-age|s-maxage)=(?!0\b))/i;
const NOT_KEPT = /\b(?:no-store|private)\b/i;
/** A cache looks at the address alone, unless `Vary` says more. */
const VARYING_HEADERS = new Set([
  "authorization",
  "cookie",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-scheme",
]);
const HEADER_READS = new Set(["get", "header"]);
const COOKIE_READ = /^(?:cookies|getCookie|getSignedCookie|parseCookies?)$/;

/** What the answer depends on besides its address: `cookies()`, `req.cookies`, `c.req.header("authorization")`. */
function readsVisitor(node: AstNode): boolean {
  if (node.type === "MemberExpression") {
    const owner = unwrapExpression(node.object);
    const name = getMemberPropertyName(node) ?? "";
    const isHeader = getMemberPropertyName(owner) === "headers" && VARYING_HEADERS.has(name.toLowerCase());
    return isHeader || (name === "cookies" && REQUEST_NAMES.has(nameOf(owner) ?? ""));
  }
  if (node.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  if (callee?.type === "Identifier") return COOKIE_READ.test(nameOf(callee) ?? "");
  const header = getStringValue(unwrapExpression(node.arguments?.[0]))?.toLowerCase() ?? "";
  return HEADER_READS.has(nameOf(callee) ?? "") && VARYING_HEADERS.has(header);
}

/** `Vary: Cookie`, as a header or in `res.vary("Cookie")`. `Vary: Accept-Encoding` doesn't tell visitors apart. */
function variesByVisitor(fn: AstNode, context: RuleContext): boolean {
  let found = false;
  const check = (name: string | undefined, value: AstNode | null | undefined): void => {
    // A value that isn't written here may be right.
    const names = resolveStaticString(value, context) ?? "*";
    found ||= name?.toLowerCase() === "vary" && /\*|authorization|cookie|x-forwarded/i.test(names);
  };
  walkAst(fn, (node) => {
    if (node.type === "Property" && isAstNode(node.value)) check(getPropertyName(node.key), node.value);
    if (node.type !== "CallExpression") return;
    const [name, value] = node.arguments ?? [];
    check(getStringValue(name), value);
    // `res.vary("Cookie")`, and `vary(res, "Cookie")` of the package `vary`.
    check(nameOf(node.callee), node.arguments?.at(-1));
  });
  return found;
}

/** Whether the function that sets this header answers from what one visitor sent, for every visitor alike. */
function isForOneVisitor(header: AstNode, context: RuleContext): boolean {
  const fn = enclosingFunction(header);
  // Set in one branch: the code tells its visitors apart.
  const branch = closest(header.parent, (at) => at === fn || /^(?:If|Switch)Statement$|^ConditionalE/.test(at.type));
  if (fn === undefined || branch !== fn || variesByVisitor(fn, context)) return false;
  let found = false;
  walkAst(fn, (node) => {
    found ||= readsVisitor(node);
    return !found;
  });
  return found;
}

export const noPublicCacheWithCookie: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse `Cache-Control: public` (or `s-maxage`) on an answer that is made from a cookie, a sign-in or a forwarded host: a shared cache gives it to the next visitor.",
    },
    messages: {
      sharedAnswer:
        "This answer is made from what one visitor sent, and a shared cache may give it to the next one. Send `private, no-store`, or leave the cookie and the header out of a page that everyone may see.",
    },
    schema: [],
  },
  create(context) {
    const check = (node: AstNode, name: string | undefined, value: AstNode | null | undefined): void => {
      const header = name?.toLowerCase() ?? "";
      const isShared = SHARED_CACHE_HEADERS.has(header);
      if (header !== "cache-control" && !isShared) return;
      // `public, max-age=${TTL}`.
      const fixed = resolveConstExpr(value, context)?.quasis?.map((part) => part.value.raw);
      const text = resolveStaticString(value, context) ?? fixed?.join("1") ?? "";
      if (!(isShared ? KEPT : SHARED).test(text) || NOT_KEPT.test(text) || !isForOneVisitor(node, context)) return;
      context.report({ node, messageId: "sharedAnswer" });
    };
    return {
      CallExpression(node) {
        const [name, value] = node.arguments ?? [];
        check(node, getStringValue(unwrapExpression(name)), value);
      },
      Property(node) {
        check(node, getPropertyName(node.key, Boolean(node.computed)), isAstNode(node.value) ? node.value : undefined);
      },
    };
  },
};
