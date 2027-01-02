import {
  calledFunction,
  enclosingFunction,
  createModuleImportTracker,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  isUndefinedNode,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  returnedValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { namesSecret } from "../sensitive-names.ts";
import { letsPickHost } from "../url-host.ts";

interface RequireFetchDeadlineOptions {
  readonly requireManualRedirect?: boolean;
}

// `@upstash/redis` 1.41.1 entry points that export the `Redis` client, each with the argument of `Redis.fromEnv` that
// holds the client options: `fromEnv(env, opts)` on Workers, `fromEnv(opts)` elsewhere (fastly has no `fromEnv`).
const UPSTASH_MODULES = new Map([
  ["@upstash/redis", 0],
  ["@upstash/redis/cloudflare", 1],
  ["@upstash/redis/fastly", 0],
  ["@upstash/redis/node", 0],
]);
// Connect transports wait forever unless `defaultTimeoutMs` is set; a call passes `timeoutMs` to change
// it, or `timeoutMs: 0` for a stream that must stay open (@connectrpc/connect 2.4.2,
// dist/esm/call-options.d.ts:7-12 and dist/esm/protocol/signals.js:52-57).
const CONNECT_TRANSPORT_MODULES = new Set(["@connectrpc/connect-node", "@connectrpc/connect-web"]);
const CONNECT_TRANSPORTS = new Set(["createConnectTransport", "createGrpcTransport", "createGrpcWebTransport"]);
const SCOPE_BOUNDARIES = new Set([
  "ArrowFunctionExpression",
  "FunctionDeclaration",
  "FunctionExpression",
  "PropertyDefinition",
  "StaticBlock",
]);

function isModuleScope(node: AstNode): boolean {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (SCOPE_BOUNDARIES.has(current.type)) return false;
  }
  return true;
}

/**
 * What is wrong with an Upstash client's `signal`, if anything. @upstash/redis 1.41.1 sets no deadline of its own, so
 * without a `signal` a stalled command waits as long as the runtime lets it. It calls `signal()` per request only when
 * `signal` is a function: a plain one (`AbortSignal.timeout(ms)`, `controller.signal`) on a module-scope client, once
 * aborted, turns every later command into an error or a `null` result. Options it cannot see are left alone.
 */
function upstashSignalProblem(
  context: RuleContext,
  node: AstNode,
  config: AstNode | null | undefined,
): "upstashNoDeadline" | "upstashSignalOnce" | undefined {
  const options = config === undefined ? undefined : resolveConstExpr(config, context);
  if (config !== undefined && options?.type !== "ObjectExpression") return undefined;
  const signal = options === undefined ? undefined : getObjectProperty(options, "signal");
  if (signal === undefined) {
    return options !== undefined && hasSpreadElement(options) ? undefined : "upstashNoDeadline";
  }
  if (!isModuleScope(node)) return undefined;
  const value = isAstNode(signal.value) ? resolveConstExpr(signal.value, context) : undefined;
  if (value?.type === "MemberExpression")
    return getMemberPropertyName(value) === "signal" ? "upstashSignalOnce" : undefined;
  if (value?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(value.callee);
  return callee?.type === "MemberExpression" && isGlobalOrBareIdentifier(callee.object, "AbortSignal")
    ? "upstashSignalOnce"
    : undefined;
}

function isNullishNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isUndefinedNode(target)) return true;
  return target.type === "Literal" && target.value === null;
}

/** Options of unknown shape, or a spread after the last `defaultTimeoutMs`, may carry a deadline. */
function hasConnectDeadline(context: RuleContext, node: AstNode | undefined): boolean {
  const options = resolveConstExpr(node, context);
  if (options === undefined) return false;
  if (options.type !== "ObjectExpression") return true;
  let deadlineAt = -1;
  let deadlineSet = false;
  let lastSpreadAt = -1;
  for (const [index, prop] of (options.properties ?? []).entries()) {
    if (prop.type === "SpreadElement") {
      lastSpreadAt = index;
    } else if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "defaultTimeoutMs") {
      const value = isAstNode(prop.value) ? resolveConstExpr(prop.value, context) : undefined;
      deadlineAt = index;
      deadlineSet =
        !isNullishNode(value) && !(value?.type === "Literal" && typeof value.value === "number" && value.value <= 0);
    }
  }
  return deadlineSet || lastSpreadAt > deadlineAt;
}

type OptionsProblem = "missingSignal" | "redirectNotManual" | "spreadAfter" | undefined;

function inspectInitObject(
  context: RuleContext,
  node: AstNode | undefined,
  requireManualRedirect: boolean,
): OptionsProblem {
  const target = resolveConstExpr(node, context);
  if (target === undefined || isNullishNode(target)) return "missingSignal";
  if (target.type !== "ObjectExpression") {
    return requireManualRedirect ? "missingSignal" : undefined;
  }

  let signalAt = -1;
  let signalValid = false;
  let redirectAt = -1;
  let redirectManual = false;
  let lastSpreadAt = -1;

  for (const [index, prop] of (target.properties ?? []).entries()) {
    if (prop.type === "SpreadElement") {
      lastSpreadAt = index;
      continue;
    }
    if (prop.type !== "Property") continue;
    const key = getPropertyName(prop.key, Boolean(prop.computed));
    const value = isAstNode(prop.value) ? resolveConstExpr(prop.value, context) : undefined;

    if (key === "signal") {
      signalAt = index;
      signalValid = !isNullishNode(value);
    } else if (key === "redirect") {
      redirectAt = index;
      // "manual" hands the 3xx to the caller; "error" rejects it. Either way nothing is followed.
      const mode = getStringValue(value);
      redirectManual = mode === "manual" || mode === "error";
    }
  }

  // Without `requireManualRedirect`, an earlier spread like `{ ...opts }` supplies an unknown signal
  // unless an explicit `signal: null`/`undefined` comes after it.
  if (!requireManualRedirect) {
    if (signalAt === -1) {
      return lastSpreadAt >= 0 ? undefined : "missingSignal";
    }
    if (!signalValid && lastSpreadAt < signalAt) {
      return "missingSignal";
    }
    return undefined;
  }

  if (signalAt === -1 || !signalValid) {
    return "missingSignal";
  }
  if (redirectAt === -1 || !redirectManual) {
    return "redirectNotManual";
  }
  if (lastSpreadAt > Math.min(signalAt, redirectAt)) {
    return "spreadAfter";
  }
  return undefined;
}

function requestInitProblem(
  context: RuleContext,
  node: AstNode | undefined,
  requireManualRedirect: boolean,
): OptionsProblem {
  const target = resolveConstExpr(node, context);
  if (target?.type !== "NewExpression") return "missingSignal";
  if (getIdentifierName(unwrapExpression(target.callee)) !== "Request") return "missingSignal";
  return inspectInitObject(context, target.arguments?.[1], requireManualRedirect);
}

function isFetchCallee(context: RuleContext, rawCallee: AstNode | null | undefined): boolean {
  const callee = unwrapExpression(rawCallee);
  if (callee === undefined) return false;
  if (isGlobalOrBareIdentifier(callee, "fetch")) {
    return !(callee.type === "Identifier" && isShadowedIdentifier(context, callee, "fetch"));
  }
  const resolved = resolveConstExpr(callee, context);
  if (resolved !== undefined && resolved !== callee && isGlobalOrBareIdentifier(resolved, "fetch")) {
    return !(resolved.type === "Identifier" && isShadowedIdentifier(context, resolved, "fetch"));
  }
  return false;
}

/** `Authorization` and `Cookie` are dropped when a redirect leaves the host; `x-api-key` goes along. */
const DROPPED_HEADERS = new Set(["authorization", "cookie"]);

/** The names in `{ "x-api-key": key }`, `[["x-api-key", key]]` or `new Headers(…)`, and those that later lines add. */
function headerNames(context: RuleContext, headers: AstNode): readonly (string | undefined)[] {
  const sent = resolveConstExpr(headers, context);
  const start = sent?.type === "NewExpression" ? resolveConstExpr(sent.arguments?.[0], context) : sent;
  const added = (findVariable(headers, context)?.references ?? []).map(({ identifier }) => {
    const member = identifier.parent?.type === "MemberExpression" ? identifier.parent : undefined;
    const use = member?.parent;
    if (use?.type === "AssignmentExpression" && use.left === member) return getMemberPropertyName(member);
    return use?.type === "CallExpression" && use.callee === member ? getStringValue(use.arguments?.[0]) : undefined;
  });
  return [
    ...added,
    ...(start?.properties ?? []).map(({ key, computed }) => getPropertyName(key, Boolean(computed))),
    ...(start?.elements ?? []).map((pair) => getStringValue(unwrapExpression(pair)?.elements?.[0])),
  ];
}

function sendsKeptSecret(context: RuleContext, init: AstNode | undefined): boolean {
  const options = resolveConstExpr(init, context);
  const headers = options?.type === "ObjectExpression" ? getObjectProperty(options, "headers")?.value : undefined;
  if (!isAstNode(headers)) return false;
  return headerNames(context, headers).some(
    (name = "") => namesSecret(name) && !DROPPED_HEADERS.has(name.toLowerCase()),
  );
}

/**
 * Whether `self` in `self.location.href` is the one of the browser. A parameter can be named `document`, and a
 * `const self = this` is an object of this file. `declare const self: ServiceWorkerGlobalScope` only gives it a type.
 */
function startsGlobal(context: RuleContext, node: AstNode): boolean {
  let root = unwrapExpression(node);
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  const defs = root?.type === "Identifier" ? (findVariable(root, context)?.defs ?? []) : undefined;
  return defs?.every((def) => def.node?.parent?.declare === true) === true;
}

const OWN_BASE = /(?:^|\.)(?:location(?:\.(?:href|origin))?|baseURI|(?:req|request)\.url)$|^import\.meta\.url$/;
/** What a page and its service worker say about themselves. */
const OWN_START =
  /^(?:(?:document|globalThis|self|window)\.)?location\.(?:href|origin|pathname)$|^self\.registration\.scope$/;

/** `/api/users`, `./logo.svg`, `i18n/en.json` and `data:…`: none of them names another site. */
function areOwn(starts: readonly string[]): boolean {
  return starts.length > 0 && starts.every((start) => /^(?:\/(?!\/)|\.{1,2}\/|[\w-]+[./]|data:)/.test(start));
}

/** Each start that the address can have: `/api/` for `/api/${id}`. An empty one is a start that the code doesn't show. */
function addressStarts(
  context: RuleContext,
  node: AstNode | null | undefined,
  known = new Map<AstNode, readonly string[]>(),
): readonly string[] {
  const target = resolveConstExpr(node, context);
  if (target === undefined) return [""];
  const found = known.get(target);
  if (found !== undefined) return found;
  // `const url = new URL(url)` leads back to itself, and adds no other start.
  known.set(target, []);
  const starts = [...new Set(startsOf(context, target, (part) => addressStarts(context, part, known)))];
  known.set(target, starts);
  return starts;
}

function startsOf(
  context: RuleContext,
  target: AstNode,
  starts: (part: AstNode | null | undefined) => readonly string[],
): readonly string[] {
  const text = getStringValue(target);
  if (text !== undefined) return [text];
  const { getText } = context.sourceCode;
  switch (target.type) {
    case "TemplateLiteral": {
      const head = target.quasis?.[0]?.value.cooked ?? "";
      return head === "" ? starts(target.expressions?.[0]) : [head];
    }
    case "BinaryExpression":
      return starts(target.left);
    case "ConditionalExpression":
      return [...starts(isAstNode(target.consequent) ? target.consequent : undefined), ...starts(target.alternate)];
    case "NewExpression": {
      const [path, base] = target.arguments ?? [];
      if (nameOf(target.callee) !== "URL") return [""];
      // The base picks the host: `new URL("/users", API_URL)`.
      const isOwn = base === undefined || OWN_BASE.test(getText(base)) || areOwn(starts(base));
      return isOwn ? starts(path) : [""];
    }
    case "CallExpression": {
      const made = calledFunction(target, context);
      return made === undefined ? [""] : returnedValues(made).flatMap(starts);
    }
    default:
      return [OWN_START.test(getText(target)) && startsGlobal(context, target) ? "/" : ""];
  }
}

/** `fetch("/logo.svg")` is a page asking its own site, where the visitor sees the wait and can leave. */
function asksOwnSite(context: RuleContext, node: AstNode | undefined): boolean {
  return (
    areOwn(addressStarts(context, node)) ||
    // A browser extension reads its own package.
    /^(?:browser|chrome)\.runtime\.getURL\(/.test(context.sourceCode.getText(resolveConstExpr(node, context) ?? node))
  );
}

/** `event.request` in a service worker's `fetch` event: the page asks for it, and stops when the visitor leaves. */
function isPageRequest(context: RuleContext, arg: AstNode | undefined): boolean {
  const value = resolveConstExpr(arg, context);
  const picked = pickedFrom(arg, context);
  const event = picked?.key === "request" ? picked.owner : getMemberPropertyName(value) === "request" && value?.object;
  const handler = isAstNode(event) ? findVariable(event, context)?.defs?.[0]?.node : undefined;
  const { callee, arguments: given } = handler?.parent ?? {};
  const listen = unwrapExpression(callee);
  if (listen === undefined || getStringValue(given?.[0]) !== "fetch" || given?.[1] !== handler) return false;
  // `const worker = self as unknown as ServiceWorkerGlobalScope`. Another object's `fetch` event is none of a page.
  const on = listen.type === "MemberExpression" ? resolveConstExpr(listen.object, context) : undefined;
  const isOnWorker = on === undefined || /^(?:globalThis|self)$/.test(getIdentifierName(on) ?? "");
  return isOnWorker && nameOf(listen) === "addEventListener" && startsGlobal(context, on ?? listen);
}

/**
 * `fetch(request)` in a Worker's own `fetch(request)` handler passes the visitor's request on to the origin: it already
 * carries `redirect: "manual"`, and it ends when the visitor leaves.
 */
function isWorkerPassthrough(arg: AstNode | undefined, call: AstNode): boolean {
  const fn = enclosingFunction(call);
  const owner = fn?.parent;
  const name = getIdentifierName(unwrapExpression(arg));
  return (
    name !== undefined &&
    getIdentifierName(fn?.params?.[0]) === name &&
    owner?.type === "Property" &&
    getPropertyName(owner.key, Boolean(owner.computed)) === "fetch"
  );
}

export const requireFetchDeadline: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an AbortSignal deadline (and optionally `redirect: 'manual'` on servers) on outbound fetch() calls, a per-command deadline on Upstash Redis clients, and `defaultTimeoutMs` on Connect transports.",
    },
    messages: {
      missingSignal:
        "Outbound fetch() call has no abort signal and can hang indefinitely; pass { signal: AbortSignal.timeout(ms) } or forward a caller AbortSignal.",
      redirectNotManual:
        'Server fetch() must set `redirect: "error"`, or `redirect: "manual"` and check each 3xx: a followed redirect keeps headers such as `x-api-key` on another host, and can reach internal addresses.',
      spreadAfter:
        'A spread after `signal` or `redirect` can overwrite them; put `...init` before `signal` and `redirect: "manual"`.',
      upstashNoDeadline:
        "This Upstash client has no `signal`, and @upstash/redis sets no deadline of its own: a stalled command holds its request as long as the runtime lets it. Pass `signal: () => AbortSignal.timeout(ms)` so each command gets a fresh deadline.",
      connectTransportNoDeadline:
        "This Connect transport has no `defaultTimeoutMs`, so every call through it can wait forever. Set `defaultTimeoutMs`, and pass `timeoutMs: 0` only on a stream that must stay open.",
      upstashSignalOnce:
        "This Upstash client outlives its `signal`: once that one AbortSignal fires, every later command fails or returns `null`. Pass a function so each request gets a fresh deadline: `signal: () => AbortSignal.timeout(ms)`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          requireManualRedirect: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as RequireFetchDeadlineOptions;
    const requireManualRedirect = options.requireManualRedirect === true;

    // Local names bound to Upstash's `Redis` class, each with its `fromEnv` options argument.
    const upstashRedis = new Map<string, number>();
    const connect = createModuleImportTracker(CONNECT_TRANSPORT_MODULES);

    return {
      TSImportEqualsDeclaration(node) {
        connect.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        connect.onVariableDeclarator(node);
      },
      ImportDeclaration(node) {
        connect.onImportDeclaration(node);
        const src = getStringValue(node.source);
        const fromEnvOptions = src === undefined ? undefined : UPSTASH_MODULES.get(src);
        if (fromEnvOptions === undefined) return;
        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          if (spec.type === "ImportSpecifier" && local !== undefined && getPropertyName(spec.imported) === "Redis") {
            upstashRedis.set(local, fromEnvOptions);
          }
        }
      },
      NewExpression(node) {
        const name = getIdentifierName(unwrapExpression(node.callee));
        if (name === undefined || !upstashRedis.has(name)) return;
        const problem = upstashSignalProblem(context, node, node.arguments?.[0]);
        if (problem !== undefined) context.report({ node, messageId: problem });
      },
      CallExpression(node) {
        const connectCall = connect.resolveCall(node, context);
        if (connectCall !== undefined) {
          if (CONNECT_TRANSPORTS.has(connectCall.name) && !hasConnectDeadline(context, connectCall.args[0])) {
            context.report({ node, messageId: "connectTransportNoDeadline" });
          }
          return;
        }
        const callee = unwrapExpression(node.callee);
        if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "fromEnv") {
          const host = getIdentifierName(unwrapExpression(callee.object));
          const fromEnvOptions = host === undefined ? undefined : upstashRedis.get(host);
          if (fromEnvOptions === undefined) return;
          const problem = upstashSignalProblem(context, node, node.arguments?.[fromEnvOptions]);
          if (problem !== undefined) context.report({ node, messageId: problem });
          return;
        }
        if (!isFetchCallee(context, node.callee)) return;
        const args = node.arguments ?? [];
        if (args.length === 0) return;
        if (args.length === 1 && isWorkerPassthrough(args[0], node)) return;
        if (isPageRequest(context, args[0]) || asksOwnSite(context, args[0])) return;

        const problem =
          args.length === 1
            ? requestInitProblem(context, args[0], requireManualRedirect)
            : inspectInitObject(context, args[1], requireManualRedirect);

        // A fixed address with no key to carry along: a redirect leads where its owner says.
        const canFollow = !letsPickHost(args[0], context) && !sendsKeptSecret(context, args[1]);
        if (problem !== undefined && !(problem !== "missingSignal" && canFollow)) {
          context.report({ node, messageId: problem });
        }
      },
    };
  },
};
