import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveAllStaticStringValues,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const TANSTACK_ROUTER_PACKAGES = new Set(["@tanstack/react-router", "@tanstack/router-core"]);
// next/navigation's `redirect` and `permanentRedirect` take the target URL first, and accept absolute URLs.
const NEXT_NAVIGATION_PACKAGES = new Set(["next/navigation"]);
const NEXT_REDIRECTS = new Set(["redirect", "permanentRedirect"]);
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
const SAFE_HELPER_PATTERN = /^(?:safe|validate|sanitize|toSafe|assertSafe)Redirect/i;
const SAFE_SAME_SITE_PATH = /^\/(?![/\\\t\r\n])/;
const WHATWG_STRIPPED_WS = /[\t\r\n]/;
const TRUSTED_URL_BASE_OWNERS = new Set(["req", "request", "location"]);
const TRUSTED_URL_BASE_PROPS = new Set(["url", "origin"]);

interface SafeRedirectOptions {
  readonly allow?: readonly string[];
}

function isSafeStaticRelativePath(text: string): boolean {
  return SAFE_SAME_SITE_PATH.test(text) && !WHATWG_STRIPPED_WS.test(text);
}

function isTrustedUrlBase(node: AstNode | undefined): boolean {
  const base = unwrapExpression(node);
  if (base === undefined) return true;
  if (getStringValue(base) !== undefined) return true;
  if (base.type === "MemberExpression") {
    const prop = getMemberPropertyName(base);
    if (prop === undefined || !TRUSTED_URL_BASE_PROPS.has(prop)) return false;
    const obj = unwrapExpression(base.object);
    const ownerName = obj?.type === "MemberExpression" ? getMemberPropertyName(obj) : getIdentifierName(obj);
    return ownerName !== undefined && TRUSTED_URL_BASE_OWNERS.has(ownerName);
  }
  return false;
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
  context?: RuleContext,
): boolean {
  const target = context !== undefined ? resolveConstExpr(node, context) : unwrapExpression(node);
  if (target === undefined) return true;

  const staticValues = context !== undefined ? resolveAllStaticStringValues(target, context) : undefined;
  if (staticValues !== undefined && staticValues.length > 0) {
    return staticValues.every((text) => isSafeStaticRelativePath(text));
  }
  const staticText = getStringValue(target);
  if (staticText !== undefined) {
    return isSafeStaticRelativePath(staticText);
  }

  // Allow template literal with fixed first segment like `/users/${id}` (head length > 1 prevents `/${evil}`).
  if (target.type === "TemplateLiteral") {
    const head = target.quasis?.[0]?.value.cooked ?? target.quasis?.[0]?.value.raw ?? "";
    return head.length > 1 && isSafeStaticRelativePath(head);
  }

  // Allow `new URL("/static-path", request.url)` when both path and base are safe/trusted.
  if (target.type === "NewExpression" && getIdentifierName(unwrapExpression(target.callee)) === "URL") {
    const firstArg = getStringValue(target.arguments?.[0]);
    return firstArg !== undefined && isSafeStaticRelativePath(firstArg) && isTrustedUrlBase(target.arguments?.[1]);
  }

  // Allow explicit redirect sanitization helpers or configured builders.
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    const calleeName = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
    if (calleeName !== undefined && (SAFE_HELPER_PATTERN.test(calleeName) || allowBuilders.has(calleeName))) {
      return true;
    }
  }

  return false;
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
        "Redirect target is not a static relative path or validated redirect URL; use a fixed same-site path like `/path/<id>` (never `//`) or validate with a safe redirect builder.",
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
    const nextTracker = createModuleImportTracker(NEXT_NAVIGATION_PACKAGES);

    return {
      ImportDeclaration(node) {
        routerTracker.onImportDeclaration(node);
        nextTracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        routerTracker.onImportEqualsDeclaration(node);
        nextTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        routerTracker.onVariableDeclarator(node);
        nextTracker.onVariableDeclarator(node);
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

        const nextName = nextTracker.resolveCallName(node.callee, context);
        if (nextName !== undefined) {
          if (NEXT_REDIRECTS.has(nextName) && !isSafeRedirectTarget(args[0], allowBuilders, context)) {
            context.report({ node: args[0] ?? node, messageId: "unsafeRedirect" });
          }
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const propName = getMemberPropertyName(callee);
        if (propName === undefined) return;

        let target: AstNode | undefined;
        if (isLocationHeaderCall(propName, callee.object, args)) {
          target = args[1];
        } else if (propName === "redirect") {
          target = getRedirectUrlArg(callee.object, args);
        } else if (LOCATION_METHODS.has(propName) && isLocationObject(callee.object)) {
          target = args[0];
        }

        if (target !== undefined && !isSafeRedirectTarget(target, allowBuilders, context)) {
          context.report({ node: target, messageId: "unsafeRedirect" });
        }
      },
      AssignmentExpression(node) {
        if (node.operator !== "=") return;
        if (!isLocationHrefTarget(node.left)) return;
        const rhs = node.right;
        if (rhs !== null && rhs !== undefined && !isSafeRedirectTarget(rhs, allowBuilders, context)) {
          context.report({ node: rhs, messageId: "unsafeRedirect" });
        }
      },
    };
  },
};
