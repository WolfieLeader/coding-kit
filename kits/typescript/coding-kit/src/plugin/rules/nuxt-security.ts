import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  hasSpreadElement,
  isAstNode,
  pickedFrom,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { givenPart, handlersOf, nuxtName } from "../nuxt.ts";
import { beforeCase, pathDecision, pathExemption, type AccessCheck } from "../path-auth.ts";

/** They run a function for each request, or for each navigation, and hand it the path first. */
const HANDLERS = new Set(["defineEventHandler", "eventHandler", "defineNuxtRouteMiddleware"]);
const CACHED_HANDLERS = new Set(["defineCachedEventHandler", "cachedEventHandler"]);
/** Options with which each caller gets an entry of their own, or none. `varies` has a check of its own. */
const TELLS_APART = ["getKey", "shouldBypassCache"];
const ANSWERS = new Set([
  "abortNavigation",
  "createError",
  "navigateTo",
  "sendError",
  "sendRedirect",
  "setResponseStatus",
]);
/** Parts of an event that are its path, as it was sent. */
const PATHS = new Set(["fullPath", "path", "node.req.url"]);
/** Composables that say who the user is. A name with `auth` or `session` in it counts anyway. */
const USER_COMPOSABLES = new Set(["useCurrentUser", "useUser"]);
/** What middleware keeps about one caller in `event.context`. */
const CALLER = /^(?:current)?(?:account|auth|customer|member|session|tenant|user|viewer)(?:_?id)?$/i;
/** h3's reads of a cookie, and those of `nuxt-auth-utils`, which read one too. */
const COOKIE_READS = new Set(["getCookie", "getUserSession", "parseCookies", "requireUserSession", "useSession"]);
const HEADER_READS = new Set(["getHeader", "getRequestHeader"]);
const CALLER_HEADERS = new Set(["authorization", "cookie"]);
/** Headers that are the same for many callers. The host can name a tenant, and an app's own header anyone. */
const SHARED_HEADERS = /^(?:accept(?:-\w+)?|host|origin|referer|user-agent|x-forwarded-(?:host|proto))$/;
const REACTIVE = new Set(["reactive", "ref", "shallowReactive", "shallowRef"]);
/** State that holds one visitor's data. A `isDialogOpen` at module scope is set by clicks, which no server gets. */
const ONE_VISITOR =
  /^(?:(?:access|auth|current|logged_?in|my|refresh|session|signed_?in|user)_?)?(?:account|auth|cart|customer|member|profile|session|tenant|token|user|viewer)(?:_?(?:data|details|email|id|info|items?|name|profile|roles?|total))?$|^(?:is_?)?(?:logged|signed)_?in$|^is_?authenticated$/i;
/** Each component runs its own `<script setup>`, and a `.client` file never runs on the server. */
const RUNS_PER_VISITOR = /\.vue$|\.client\.[cm]?[jt]sx?$/;

/** What a handler read about its caller: a header, or a part of `event.context` such as `user`. */
interface CallerRead {
  readonly node: AstNode;
  readonly header?: string;
  readonly part?: string;
}

/**
 * Whether `varies` gives each caller an entry of their own. Nitro makes one for each value of the headers in it, and
 * takes every other header out of the request.
 */
function variesByCaller(varies: AstNode, { header, part }: CallerRead, context: RuleContext): boolean {
  const list = resolveConstExpr(varies, context);
  const names = (list?.type === "ArrayExpression" ? (list.elements ?? []) : [undefined]).map((name) =>
    resolveStaticString(name, context)?.toLowerCase(),
  );
  return names.some((name) => {
    // Another file has the list, or a part of it.
    if (name === undefined) return true;
    if (header !== undefined) return name === header;
    return !SHARED_HEADERS.test(name) || (part === "tenant" && name.endsWith("host"));
  });
}

/** Whether options leave one entry for everyone who asks for a URL. Options that another file has can do either. */
function sharesEntries(options: AstNode | undefined, read: CallerRead, context: RuleContext): boolean {
  if (options === undefined) return true;
  const given = resolveConstExpr(options, context);
  if (given?.type !== "ObjectExpression" || hasSpreadElement(given)) return false;
  const varies = getObjectProperty(given, "varies")?.value;
  return (
    TELLS_APART.every((name) => getObjectProperty(given, name) === undefined) &&
    !(isAstNode(varies) && variesByCaller(varies, read, context))
  );
}

/** `getCookie(event, …)`, `getHeader(event, "authorization")` and `event.headers.get("authorization")`. */
function calledForCaller(node: AstNode, cached: ReadonlySet<AstNode>, context: RuleContext): CallerRead | undefined {
  const callee = unwrapExpression(node.callee);
  const name = nuxtName(callee, context) ?? "";
  const [first, second] = node.arguments ?? [];
  const isOfEvent = givenPart(first, cached, context)?.length === 0;
  if (isOfEvent && COOKIE_READS.has(name)) return { node, header: "cookie" };
  const isGet = givenPart(callee, cached, context)?.slice(-2).join(".") === "headers.get";
  const asked = isGet ? first : isOfEvent && HEADER_READS.has(name) ? second : undefined;
  const header = resolveStaticString(asked, context)?.toLowerCase() ?? "";
  return CALLER_HEADERS.has(header) ? { node, header } : undefined;
}

/** The name that a pattern gives a part: `user` in `const { user } = event.context`. */
function pickedName({ type, parent, value }: AstNode): AstNode | null | undefined {
  if (type !== "Property" || parent?.type !== "ObjectPattern" || !isAstNode(value)) return undefined;
  return value.type === "AssignmentPattern" ? value.left : value;
}

/** What this part of a cached handler reads about the caller: `event.context.user`, a cookie, or who signed in. */
function callerRead(node: AstNode, cached: ReadonlySet<AstNode>, context: RuleContext): CallerRead | undefined {
  if (node.type === "CallExpression") return calledForCaller(node, cached, context);
  const path = givenPart(node.type === "MemberExpression" ? node : pickedName(node), cached, context) ?? [];
  const [owner, part = ""] = path.slice(-2);
  const header = part.toLowerCase();
  if (owner === "headers" && CALLER_HEADERS.has(header)) return { node, header };
  return path.length === 2 && owner === "context" && CALLER.test(part) ? { node, part } : undefined;
}

export const nuxtSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse Nuxt code that decides access by matching the path, that caches one caller's answer for everyone, or that keeps one visitor's data in a `ref` or `reactive` at module scope, where all visitors of the server share it.",
    },
    messages: {
      pathAuth:
        'This decides access by matching the path as it was sent, and the router reads that path in another way: `/Admin` opens the page `/admin`, and Nuxt had seven advisories in 2026 about such checks. Check the user in the route itself: `definePageMeta({ middleware: "auth" })` for a page, and a `requireUser(event)` in each server route.',
      cachedCaller:
        "Nitro keeps one answer per URL, so the first caller's answer goes to everyone who asks after them, and a cookie or an `authorization` header isn't there at all. Take the cache off, or give each caller an entry with `getKey`.",
      sharedState:
        "`{{name}}` is made once for the whole server, so one visitor's data can be rendered for the next. Use `useState(key, () => value)`, or make it inside the composable.",
    },
    schema: [],
  },
  create(context) {
    const handlers = new Set<AstNode>();

    const access: AccessCheck = {
      isPath(node) {
        const path = beforeCase(resolveConstExpr(beforeCase(node), context));
        const key = pickedFrom(path, context)?.key ?? getMemberPropertyName(path);
        if (key === "pathname" || PATHS.has(givenPart(path, handlers, context)?.join(".") ?? "")) return true;
        return path?.type === "CallExpression" && nuxtName(path.callee, context) === "getRequestPath";
      },
      // An app may have a `createError` of its own.
      isAnswer: ({ callee }) => ANSWERS.has(nuxtName(callee, context) ?? getIdentifierName(callee) ?? ""),
      userNames: USER_COMPOSABLES,
      comparesMissing: true,
      denialAnswers: true,
    };

    const checkHandler = (handler: AstNode): void => {
      if (handlers.has(handler)) return;
      handlers.add(handler);
      walkAst(handler, (node) => {
        if (node.type !== "IfStatement" && node.type !== "ConditionalExpression") return;
        const match = pathDecision(node, access) ?? pathExemption(node, access);
        if (match !== undefined) context.report({ node: match, messageId: "pathAuth" });
      });
    };

    /** Reports the first thing that a cached handler reads about its caller, and that the cache gives to the next one. */
    const checkCached = (handler: AstNode, options: AstNode | undefined): void => {
      const cached = new Set([handler]);
      let found: CallerRead | undefined;
      walkAst(handler, (node) => {
        const read = found === undefined ? callerRead(node, cached, context) : undefined;
        if (read !== undefined && sharesEntries(options, read, context)) found = read;
        return found === undefined;
      });
      if (found !== undefined) context.report({ node: found.node, messageId: "cachedCaller" });
    };

    return {
      CallExpression(node) {
        const name = nuxtName(node.callee, context) ?? "";
        const [given, options] = node.arguments ?? [];
        if (HANDLERS.has(name)) for (const handler of handlersOf(given, context)) checkHandler(handler);
        if (CACHED_HANDLERS.has(name)) for (const handler of handlersOf(given, context)) checkCached(handler, options);
      },
      VariableDeclaration(node) {
        const owner = node.parent?.type === "ExportNamedDeclaration" ? node.parent.parent : node.parent;
        if (owner?.type !== "Program" || RUNS_PER_VISITOR.test(context.filename)) return;
        for (const declarator of node.declarations ?? []) {
          const init = unwrapExpression(declarator.init);
          const name = getIdentifierName(declarator.id);
          if (init?.type !== "CallExpression" || name === undefined || !ONE_VISITOR.test(name)) continue;
          if (REACTIVE.has(nuxtName(init.callee, context) ?? "")) {
            context.report({ node: declarator, messageId: "sharedState", data: { name } });
          }
        }
      },
    };
  },
};
