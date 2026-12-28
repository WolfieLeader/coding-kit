import {
  calledFunction,
  createModuleImportTracker,
  enclosingFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveAllStaticStringValues,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  nameOf,
  walkAst,
} from "../ast.ts";
import { letsSiteThrough } from "../attack.ts";
import { originOf, REQUEST_NAMES } from "../origin.ts";
import { hostParts, isCheckedUrl, mayRunCode, readsHost } from "../url-host.ts";

const TANSTACK_ROUTER_PACKAGES = new Set(["@tanstack/react-router", "@tanstack/router-core"]);
/** Their `redirect(url)` takes any address, also of another site. */
const URL_FIRST_PACKAGES = new Set([
  "@remix-run/cloudflare",
  "@remix-run/node",
  "@remix-run/react",
  "@remix-run/server-runtime",
  "next/navigation",
  "react-router",
  "react-router-dom",
]);
const URL_FIRST_REDIRECTS = new Set(["permanentRedirect", "redirect", "redirectDocument", "replace"]);
const REDIRECT_RECEIVERS = new Set([
  "Response",
  "NextResponse",
  "Astro",
  "c",
  "ctx",
  "context",
  "res",
  "response",
  "reply",
]);
const HEADER_RECEIVER_NAME =
  /^(?:headers?|hdrs?|resHeaders?|responseHeaders?|replyHeaders?|outHeaders?|initHeaders?)$/i;
const LOCATION_METHODS = new Set(["assign", "replace"]);
const SAFE_HELPER_PATTERN =
  /^(?:(?:safe|validate|sanitize|toSafe|assertSafe)redirect|(?:to|get)?(?:safe|same_?(?:origin|site))_?(?:path|redirect|url)$)/i;
/** `safePath`: what the code checked, as `isSafePath(next)` and `safeRedirect(next)` say it of a function. */
const SAFE_NAME = /^(?:safe|sanitized|validated)(?:[A-Z_]|$)/;
const SAFE_SAME_SITE_PATH = /^\/(?![/\\\t\r\n])/;
const WHATWG_STRIPPED_WS = /[\t\r\n]/;

/** What code calls a target that it stored or was handed: `redirectUrl`, `return_to`, `next`. */
const HANDED_TARGET = /^(?:redirect|return|callback|continue|next)(?:_?(?:to|url|uri|path))?$/i;

/** `(await checkout()).url`, and `data.url` after `const data = await response.json()`: the app's own server picked it. */
function isAwaitedAnswer(node: AstNode, context: RuleContext, depth = 0): boolean {
  let root: AstNode | undefined = node;
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  const variable = root?.type === "Identifier" ? findVariable(root, context) : undefined;
  const defined = variable?.defs?.[0]?.node;
  if (defined?.type !== "VariableDeclarator") return root?.type === "AwaitExpression";
  const init = unwrapExpression(defined.init);
  if (init?.type === "AwaitExpression") return true;
  // `let url = ""`, and then `url = answer.checkoutUrl` in each branch.
  const later = (variable?.references ?? []).filter((ref) => ref.init !== true && ref.isWrite?.() === true);
  return (
    (init === undefined || getStringValue(init) !== undefined) &&
    later.length > 0 &&
    later.every(({ identifier: { parent } }) => {
      const value = parent?.type === "AssignmentExpression" ? unwrapExpression(parent.right) : undefined;
      return value !== undefined && depth < 2 && isAwaitedAnswer(value, context, depth + 1);
    })
  );
}

/**
 * True when someone else may pick the site: it came with a request, or its name says that it was handed on. A link can't
 * change the `Host` header that a visitor's browser sends.
 */
function isHandedTarget(node: AstNode, inBrowser: boolean, context: RuleContext): boolean {
  if (readsHost(node, context)) return false;
  const origin = originOf(node, context, inBrowser ? "page" : "site");
  if (origin === "request" || origin === "fixed") return origin === "request";
  const name = node.type === "MemberExpression" ? getMemberPropertyName(node) : getIdentifierName(node);
  return HANDED_TARGET.test(name ?? "") && !(inBrowser && isAwaitedAnswer(node, context));
}

/** Whether a helper decides anything: `safeUrl` that only parses its text, or decodes it, checks nothing. */
function decides(call: AstNode, context: RuleContext): boolean {
  const fn = calledFunction(call, context);
  if (fn === undefined) return true;
  let found = false;
  walkAst(fn, (node) => {
    found ||= node.type === "IfStatement" || node.type === "ConditionalExpression";
    found ||= node.type === "LogicalExpression" && node.operator !== "??";
    found ||= node.type === "CallExpression" && /^(?:has|includes|replace|startsWith)$/.test(nameOf(node.callee) ?? "");
    return !found;
  });
  return found;
}

function isHelperCall(node: AstNode, allowBuilders: ReadonlySet<string>, context: RuleContext): boolean {
  if (node.type !== "CallExpression") return false;
  const name = nameOf(node.callee) ?? "";
  return allowBuilders.has(name) || (SAFE_HELPER_PATTERN.test(name) && decides(node, context));
}

/** `next` in `safePath(next)`, `safePath("/home", next)` and `safePath({ next, home: "/home" })`. */
function sentPart(call: AstNode, inBrowser: boolean, context: RuleContext): AstNode | undefined {
  const parts = (call.arguments ?? [])
    .flatMap((argument) =>
      argument.type === "ObjectExpression" ? (argument.properties ?? []).map(({ value }) => value) : [argument],
    )
    .filter(isAstNode);
  return (
    parts.find((part) => originOf(part, context, "site") === "request") ??
    parts.find((part) => isHandedTarget(part, inBrowser, context)) ??
    parts.find((part) => resolveStaticString(part, context) === undefined)
  );
}

interface SafeRedirectOptions {
  readonly allow?: readonly string[];
}

function isSafeStaticRelativePath(text: string): boolean {
  return SAFE_SAME_SITE_PATH.test(text) && !WHATWG_STRIPPED_WS.test(text);
}

/** `/teams`, `../authorize`, `?tab=1`, `mailto:…` and `https://docs.example.com:8443`: the code picked the page or the site. */
const FIXED_TARGET = /^(?:\.{1,2}\/|[?#]|mailto:|tel:|https:\/\/[\w.-]+(?::\d+)?(?:[/?#]|$))/;

function isFixedTarget(text: string): boolean {
  return isSafeStaticRelativePath(text) || FIXED_TARGET.test(text);
}

function isHeaderSetterReceiver(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Identifier") {
    const name = getIdentifierName(target);
    return name !== undefined && (HEADER_RECEIVER_NAME.test(name) || REDIRECT_RECEIVERS.has(name));
  }
  if (target.type === "MemberExpression") {
    const prop = getMemberPropertyName(target);
    return prop !== undefined && HEADER_RECEIVER_NAME.test(prop);
  }
  return false;
}

function isSafeRedirectTarget(
  node: AstNode | undefined,
  allowBuilders: ReadonlySet<string>,
  context: RuleContext,
  inBrowser = false,
  seen = new Set<AstNode>(),
): boolean {
  const target = resolveConstExpr(node, context);
  // A parameter, or a `let` that one branch sets. The value of a `const` can be read, so its name proves nothing.
  if (target?.type === "Identifier" && SAFE_NAME.test(getIdentifierName(target) ?? "")) {
    if (originOf(target, context, "site") !== "request") return true;
  }
  // `if (new URL(target, SITE).origin !== SITE) return` names the variable, and not what it was made from.
  if (node === undefined || target === undefined) return true;
  if (isCheckedUrl(node, context)) {
    return !inBrowser || isCheckedUrl(node, context, "page") || !isHandedTarget(node, inBrowser, context);
  }

  const staticValues = resolveAllStaticStringValues(target, context);
  if (staticValues !== undefined && staticValues.length > 0) return staticValues.every(isFixedTarget);

  const head = target.type === "TemplateLiteral" ? (target.quasis?.[0]?.value.cooked ?? "") : "";
  // `/users/${id}` stays on the site, and `//users/${id}` doesn't.
  if (/^\/./s.test(head)) return isSafeStaticRelativePath(head);

  // `sameSitePath(next) ?? "/"`.
  if (target.type === "LogicalExpression" && target.operator !== "&&") {
    // `const next = next ?? "/"` leads back to itself, and adds nothing to what the rest says.
    if (seen.has(target)) return true;
    seen.add(target);
    return [target.left, target.right].every((side) =>
      isSafeRedirectTarget(side ?? undefined, allowBuilders, context, inBrowser, seen),
    );
  }

  if (target.type === "CallExpression") {
    const sent = sentPart(target, inBrowser, context);
    // `safePath(next)` that lets another site through is as safe as `next` is.
    if (letsSiteThrough(target, sent, context, inBrowser) && !seen.has(target)) {
      seen.add(target);
      return isSafeRedirectTarget(sent, allowBuilders, context, inBrowser, seen);
    }
  }

  // Allow explicit redirect sanitization helpers or configured builders.
  if (isHelperCall(target, allowBuilders, context)) {
    // A helper in this file that returns `url.pathname` lets `https://example.com//evil.example` through.
    return !hostParts(target, context).some((part) => getMemberPropertyName(part) === "pathname");
  }
  if (inBrowser && mayRunCode(node, context)) return false;
  // `url.host = next` changes what `new URL(…)` made, and only the name `url` shows it.
  const whole = target.type === "NewExpression" ? node : target;
  return !hostParts(whole, context).some((part) => isHandedTarget(part, inBrowser, context));
}

function isLocationObject(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (getIdentifierName(target) === "location") return true;
  if (target.type === "MemberExpression" && getMemberPropertyName(target) === "location") {
    const owner = getIdentifierName(unwrapExpression(target.object));
    return (
      owner === "window" ||
      owner === "self" ||
      owner === "globalThis" ||
      owner === "document" ||
      owner === "top" ||
      owner === "parent"
    );
  }
  return false;
}

function isLocationHrefTarget(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (isLocationObject(target)) return true;
  if (target.type === "MemberExpression" && getMemberPropertyName(target) === "href") {
    return isLocationObject(target.object);
  }
  return false;
}

/** `new URL(request.url)` and `request.nextUrl`: the address that the router matched. */
function isRequestUrl(node: AstNode | null | undefined, context: RuleContext): boolean {
  const url = resolveConstExpr(node, context);
  const isMade = url?.type === "NewExpression" && getIdentifierName(url.callee) === "URL";
  const read = isMade ? resolveConstExpr(url.arguments?.[0], context) : url;
  return getMemberPropertyName(read) === (isMade ? "url" : "nextUrl") && REQUEST_NAMES.has(nameOf(read?.object) ?? "");
}

/**
 * `url.pathname` in a loader that reads `params.id`: the router matched `/orders/:id` before, and `//evil.example`
 * doesn't match that. It does match the route `*`, whose part has no name.
 */
function isMatchedPath(node: AstNode | undefined, context: RuleContext): boolean {
  let path = unwrapExpression(node);
  while (path?.type === "CallExpression") path = unwrapExpression(unwrapExpression(path.callee)?.object);
  const route = enclosingFunction(node);
  if (getMemberPropertyName(path) !== "pathname" || route === undefined) return false;
  if (!isRequestUrl(path?.object, context)) return false;
  const text = context.sourceCode.getText(route);
  return /\bparams\.\w|\}\s*=\s*(?:\w+\.)?params\b/.test(text) && !/["']\*["']/.test(text);
}

function isHeadersObjectContext(node: AstNode): boolean {
  const parent = node.parent;
  if (parent?.type === "Property") {
    return parent.value === node && getPropertyName(parent.key, Boolean(parent.computed)) === "headers";
  }
  if (parent?.type === "NewExpression" && getIdentifierName(unwrapExpression(parent.callee)) === "Headers") {
    return parent.arguments?.[0] === node;
  }
  if (parent?.type === "CallExpression") {
    const callee = unwrapExpression(parent.callee);
    if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "writeHead") {
      const args = parent.arguments ?? [];
      return args[1] === node || args[2] === node;
    }
  }
  return false;
}

/** Hono's `c.body(null, 302, headers)`, and the others that take a body, a status and headers. */
const HONO_ANSWERS = new Set(["body", "html", "json", "newResponse", "text"]);
const HONO_CONTEXTS = new Set(["c", "context", "ctx"]);

/** `next` in `c.body(null, 302, { Location: next })`. With another status no browser goes there: a 201 names a new record. */
function getAnswerLocation(callee: AstNode, args: readonly AstNode[], context: RuleContext): AstNode | undefined {
  const isAnswer = HONO_ANSWERS.has(getMemberPropertyName(callee) ?? "");
  if (!isAnswer || !HONO_CONTEXTS.has(getIdentifierName(unwrapExpression(callee.object)) ?? "")) return undefined;
  const status = resolveConstExpr(args[1], context)?.value;
  if (typeof status === "number" && (status < 300 || status > 399)) return undefined;
  const headers = resolveConstExpr(args[2], context);
  if (headers?.type !== "ObjectExpression") return undefined;
  const location = headers.properties?.findLast(({ key, computed }) => {
    return getPropertyName(key, computed)?.toLowerCase() === "location";
  });
  return isAstNode(location?.value) ? location.value : undefined;
}

function isLocationHeaderCall(
  propName: string,
  calleeObject: AstNode | null | undefined,
  args: readonly AstNode[],
): boolean {
  if (args.length < 2) return false;
  const isHeaderMethod =
    propName === "header" ||
    propName === "setHeader" ||
    ((propName === "set" || propName === "append") && isHeaderSetterReceiver(calleeObject));
  return isHeaderMethod && getStringValue(args[0])?.toLowerCase() === "location";
}

function getRedirectUrlArg(calleeObject: AstNode | null | undefined, args: readonly AstNode[]): AstNode | undefined {
  const receiver = unwrapExpression(calleeObject);
  const receiverName =
    receiver?.type === "MemberExpression" ? getMemberPropertyName(receiver) : getIdentifierName(receiver);
  if (receiverName === undefined || !REDIRECT_RECEIVERS.has(receiverName)) return undefined;
  const first = unwrapExpression(args[0]);
  return args.length >= 2 && first?.type === "Literal" && typeof first.value === "number" ? args[1] : args[0];
}

export const safeRedirect: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow unvalidated dynamic URLs or protocol-relative paths in redirect calls, `Location` headers, and location assignments.",
    },
    messages: {
      unsafeRedirect:
        "Redirect target is not a static relative path or validated redirect URL; use a fixed same-site path like `/path/<id>` (never `//`), or first check the target against a list of the allowed ones (`if (!ALLOWED.has(next)) return`).",
    },
    schema: [
      {
        type: "object",
        properties: {
          allow: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as SafeRedirectOptions;
    const allowBuilders = new Set<string>(options.allow ?? []);
    const routerTracker = createModuleImportTracker(TANSTACK_ROUTER_PACKAGES);
    const urlTracker = createModuleImportTracker(URL_FIRST_PACKAGES);

    return {
      ImportDeclaration(node) {
        routerTracker.onImportDeclaration(node);
        urlTracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        routerTracker.onImportEqualsDeclaration(node);
        urlTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        routerTracker.onVariableDeclarator(node);
        urlTracker.onVariableDeclarator(node);
      },
      ObjectExpression(node) {
        if (!isHeadersObjectContext(node)) return;
        for (const prop of node.properties ?? []) {
          if (prop.type !== "Property") continue;
          const key = getPropertyName(prop.key, Boolean(prop.computed));
          if (key?.toLowerCase() !== "location") continue;
          const val = isAstNode(prop.value) ? prop.value : undefined;
          if (val !== undefined && !isSafeRedirectTarget(val, allowBuilders, context)) {
            context.report({ node: val, messageId: "unsafeRedirect" });
          }
        }
      },
      ArrayExpression(node) {
        if (!isHeadersObjectContext(node)) return;
        for (const element of node.elements ?? []) {
          if (element?.type !== "ArrayExpression") continue;
          const pair = element.elements ?? [];
          const key = getStringValue(pair[0]);
          const val = pair[1] ?? undefined;
          if (
            key?.toLowerCase() === "location" &&
            val !== undefined &&
            !isSafeRedirectTarget(val, allowBuilders, context)
          ) {
            context.report({ node: val, messageId: "unsafeRedirect" });
          }
        }
      },
      CallExpression(node) {
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        // Check TanStack Router bare `redirect({ href: next })` or `redirect({ to: next })`.
        if (routerTracker.resolveCallName(node.callee, context) === "redirect") {
          const opts = resolveConstExpr(args[0], context);
          if (opts?.type === "ObjectExpression") {
            const hrefProp = getObjectProperty(opts, "href");
            const hrefVal = isAstNode(hrefProp?.value) ? hrefProp.value : undefined;
            if (hrefVal !== undefined && !isSafeRedirectTarget(hrefVal, allowBuilders, context)) {
              context.report({ node: hrefVal, messageId: "unsafeRedirect" });
            }
          }
          return;
        }

        const imported = urlTracker.resolveCallName(node.callee, context);
        if (imported !== undefined) {
          const isSafe = isMatchedPath(args[0], context) || isSafeRedirectTarget(args[0], allowBuilders, context);
          if (URL_FIRST_REDIRECTS.has(imported) && !isSafe) {
            context.report({ node: args[0] ?? node, messageId: "unsafeRedirect" });
          }
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const propName = getMemberPropertyName(callee);
        if (propName === undefined) return;

        let target: AstNode | undefined;
        let inBrowser = false;
        if (isLocationHeaderCall(propName, callee.object, args)) {
          target = args[1];
        } else if (propName === "redirect") {
          target = getRedirectUrlArg(callee.object, args);
        } else if (HONO_ANSWERS.has(propName)) {
          target = getAnswerLocation(callee, args, context);
        } else if (LOCATION_METHODS.has(propName) && isLocationObject(callee.object)) {
          target = args[0];
          inBrowser = true;
        }

        if (target !== undefined && !isSafeRedirectTarget(target, allowBuilders, context, inBrowser)) {
          context.report({ node: target, messageId: "unsafeRedirect" });
        }
      },
      AssignmentExpression(node) {
        if (node.operator !== "=") return;
        if (!isLocationHrefTarget(node.left)) return;
        const rhs = node.right;
        if (rhs !== null && rhs !== undefined && !isSafeRedirectTarget(rhs, allowBuilders, context, true)) {
          context.report({ node: rhs, messageId: "unsafeRedirect" });
        }
      },
    };
  },
};
