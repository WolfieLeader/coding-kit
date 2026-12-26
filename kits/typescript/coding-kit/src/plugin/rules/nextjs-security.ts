import {
  FUNCTION_TYPES,
  createModuleImportTracker,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  resolveStaticStringValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from "../ast.ts";

// Facts below are checked against next@16.5.3 (`dist/` and `dist/docs/` in the package).

// Every `"use cache"` kind (`dist/server/request/cookies.js:41-47` throws in each) except `private`, which
// may read cookies, headers and searchParams (`dist/docs/app/api-reference/directives/use-cache-private.md:14`).
const REQUEST_APIS = new Set(["cookies", "headers"]);
// `connection()` throws in every cache, private included (`dist/server/request/connection.js:38-55`).
const CONNECTION = "connection";
const USE_CACHE = /^use cache(?:\s*:\s*([\w-]+))?$/;
const USE_SERVER = "use server";
// A cached page segment function gets a `searchParams` that throws when read, unless the cache is private
// (`dist/server/use-cache/use-cache-wrapper.js:1570-1600`).
const PAGE_FILE = /(?:^|[\\/])page\.[cm]?[jt]sx?$/;
const PAGE_SEGMENT_EXPORTS = new Set(["generateMetadata", "generateViewport"]);
// `dist/shared/lib/constants.js:377-388`.
const NEXT_CONFIG_FILE = /(?:^|[\\/])next\.config\.m?[jt]s$/;
// `dist/lib/is-edge-runtime.js:13`.
const EDGE_RUNTIMES = new Set(["edge", "experimental-edge"]);

/** The directive opening a function body or program: a `"use cache…"` kind, `"use server"`, or none. */
function directiveOf(statements: readonly AstNode[]): string | undefined {
  for (const statement of statements) {
    const expression = statement.type === "ExpressionStatement" ? statement.expression : undefined;
    if (expression?.type !== "Literal" || typeof expression.value !== "string") return undefined;
    if (expression.value === USE_SERVER || USE_CACHE.test(expression.value)) return expression.value;
  }
  return undefined;
}

/** A CSP that sandboxes the document or sets `script-src 'none'`, as the default does. */
function blocksScripts(policy: string): boolean {
  return policy.includes("sandbox") || policy.includes("script-src 'none'");
}

function isPrivateCache(directive: string): boolean {
  return USE_CACHE.exec(directive)?.[1] === "private";
}

/** The default export, or an exported `generateMetadata`/`generateViewport`, which Next renders with page props. */
function isPageSegmentFunction(fn: AstNode): boolean {
  const parent = fn.parent;
  if (parent?.type === "ExportDefaultDeclaration") return true;
  if (fn.type === "FunctionDeclaration") {
    const name = getIdentifierName(fn.id);
    return parent?.type === "ExportNamedDeclaration" && name !== undefined && PAGE_SEGMENT_EXPORTS.has(name);
  }
  const name = parent?.type === "VariableDeclarator" ? getIdentifierName(parent.id) : undefined;
  return (
    name !== undefined && PAGE_SEGMENT_EXPORTS.has(name) && parent?.parent?.parent?.type === "ExportNamedDeclaration"
  );
}

/** Whether nothing writes to the object that a const holds, by this name or by another: `const other = headers`. */
function isNeverWritten(name: AstNode, context: RuleContext, seen = new Set<ScopeVariable>()): boolean {
  const variable = findVariable(name, context);
  if (variable === undefined || seen.has(variable)) return true;
  seen.add(variable);
  return variable.references.every(({ identifier: { parent } }) => {
    if (parent?.type !== "VariableDeclarator") return parent?.type === "Property";
    return [parent.id, parent.init].every((side) => {
      const other = unwrapExpression(side);
      return other?.type !== "Identifier" || isNeverWritten(other, context, seen);
    });
  });
}

/**
 * `{ "x-robots-tag": "noindex" }`, in place or in a const that nothing writes to: no header of a request can be in it.
 * Next sets the `Content-Type` itself.
 */
function areWrittenOut(headers: AstNode, context: RuleContext): boolean {
  const name = unwrapExpression(headers);
  const isKept = name?.type !== "Identifier" || isNeverWritten(name, context);
  const given = resolveConstExpr(headers, context);
  if (!isKept || given?.type !== "ObjectExpression") return false;
  return (given.properties ?? []).every((property) => {
    const header = getPropertyName(property.key, Boolean(property.computed))?.toLowerCase();
    const value = isAstNode(property.value) ? resolveStaticString(property.value, context) : undefined;
    return header !== undefined && header !== "content-type" && value !== undefined;
  });
}

/** True when the property sits in the object under a `serverActions` key. */
function isServerActionsKey(prop: AstNode): boolean {
  const owner = prop.parent?.parent;
  return owner?.type === "Property" && getPropertyName(owner.key, Boolean(owner.computed)) === "serverActions";
}

export const nextjsSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Flag Next.js 16 code that passes `next build` and then fails or leaks: request APIs or `searchParams` inside `"use cache"`, `NextResponse.next({ headers })`, the deprecated Edge Runtime, and unsafe `next.config` literals (`"null"` in `serverActions.allowedOrigins`, inline SVG pass-through, the testing API in production).',
    },
    messages: {
      requestApiInCache:
        '`{{name}}()` throws inside a `"{{directive}}"` function, and in any helper it calls: a cached scope cannot read the request. On a dynamic route this passes `next build` and fails under `next start`. Call it outside the cached function and pass the values you need in as arguments.',
      searchParamsInCache:
        'A `"use cache"` page gets a `searchParams` that throws when read, since search params are left out of the cache key. Read `searchParams` in an uncached page and pass the values to a cached function, or use `"use cache: private"`.',
      responseHeaders:
        "`NextResponse.next({ headers })` sends these headers to the client, not to your route, and can override the ones Next sets (such as Server Actions' `Content-Type`); copying request headers here leaks cookies and auth. Forward headers upstream with `NextResponse.next({ request: { headers } })`, or set chosen response headers on the returned response.",
      edgeRuntime:
        "The Edge Runtime is deprecated, and Next only warns about it once per build without naming the file. Remove the `runtime` export: Node.js is the default.",
      nullOrigin:
        '`"null"` in `serverActions.allowedOrigins` matches the `Origin: null` that sandboxed iframes and `data:` pages send, so any site can call your Server Actions from one, past the CSRF check and with whatever cookies the browser attaches. Remove it and list real hosts only.',
      inlineSvg:
        '`dangerouslyAllowSVG` with `contentDispositionType: "inline"` and a `contentSecurityPolicy` that neither sandboxes nor sets `script-src \'none\'` lets a remote SVG run its scripts as a page on your origin. Keep the default disposition `"attachment"` and the default policy, or set `unoptimized` on SVG images instead.',
      testingApiInProduction:
        "`exposeTestingApiInProductionBuild: true` ships Next's test-only Instant Navigation API in every production build, user-facing ones included. Set it from an environment variable that only the end-to-end test build sets.",
    },
    schema: [],
  },
  create(context) {
    const nextHeaders = createModuleImportTracker(new Set(["next/headers"]));
    const nextServer = createModuleImportTracker(new Set(["next/server"]));
    const filename = context.filename;
    const isNextConfig = NEXT_CONFIG_FILE.test(filename);
    const isPage = PAGE_FILE.test(filename);
    let fileDirective: string | undefined;
    const directives = new Map<AstNode, string | undefined>();
    // Cached page segment functions whose props object is a plain parameter, by its name.
    const cachedPageProps = new Map<AstNode, string>();

    const functionDirective = (fn: AstNode): string | undefined => {
      if (directives.has(fn)) return directives.get(fn);
      const body = isAstNode(fn.body) && fn.body.type === "BlockStatement" ? fn.body : undefined;
      const directive = body === undefined ? undefined : directiveOf(getBlockStatements(body));
      directives.set(fn, directive);
      return directive;
    };

    /** The nearest enclosing directive, falling back to the file's; `undefined` outside any cached scope. */
    const cacheDirective = (node: AstNode): string | undefined => {
      for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
        if (!FUNCTION_TYPES.has(current.type)) continue;
        const directive = functionDirective(current);
        if (directive !== undefined) return directive === USE_SERVER ? undefined : directive;
      }
      return fileDirective === USE_SERVER ? undefined : fileDirective;
    };

    const checkPageProps = (fn: AstNode): void => {
      if (!isPage || !isPageSegmentFunction(fn)) return;
      const directive = functionDirective(fn) ?? fileDirective;
      if (directive === undefined || directive === USE_SERVER || isPrivateCache(directive)) return;
      const props = fn.params?.[0];
      if (props?.type === "ObjectPattern") {
        for (const prop of props.properties ?? []) {
          if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "searchParams") {
            context.report({ node: prop, messageId: "searchParamsInCache" });
          }
        }
        return;
      }
      const name = getIdentifierName(props);
      if (name !== undefined) cachedPageProps.set(fn, name);
    };

    /** `props.searchParams` where `props` is a cached page segment function's first parameter. */
    const checkPropsRead = (node: AstNode): void => {
      if (cachedPageProps.size === 0 || getMemberPropertyName(node) !== "searchParams") return;
      const name = getIdentifierName(unwrapExpression(node.object));
      if (name === undefined) return;
      for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
        if (!FUNCTION_TYPES.has(current.type)) continue;
        if (cachedPageProps.get(current) === name) {
          context.report({ node, messageId: "searchParamsInCache" });
          return;
        }
        // An inner function that rebinds the name reads its own value.
        if ((current.params ?? []).some((param) => getIdentifierName(param) === name)) return;
      }
    };

    const checkConfigProperty = (node: AstNode): void => {
      const key = getPropertyName(node.key, Boolean(node.computed));
      const value = isAstNode(node.value) ? node.value : undefined;
      if (key === "allowedOrigins" && isServerActionsKey(node)) {
        // An opaque origin becomes the host "null" (dist/server/app-render/action-handler.js:472-475), which the
        // list then matches verbatim (dist/server/app-render/csrf-protection.js:75-82).
        const list = resolveConstExpr(value, context);
        for (const element of list?.type === "ArrayExpression" ? (list.elements ?? []) : []) {
          if (element !== null && resolveStaticStringValues(element, context).includes("null")) {
            context.report({ node: element, messageId: "nullOrigin" });
          }
        }
      } else if (key === "exposeTestingApiInProductionBuild") {
        // dist/docs/app/api-reference/config/next-config-js/exposeTestingApiInProductionBuild.md:16-21,67.
        if (resolveStaticBoolean(value, context) === true)
          context.report({ node, messageId: "testingApiInProduction" });
      } else if (key === "dangerouslyAllowSVG" && resolveStaticBoolean(value, context) === true) {
        // dist/docs/app/api-reference/components/image.md:950,984: SVGs are safe while either default holds.
        const images = node.parent;
        const disposition =
          images === null || images === undefined ? undefined : getObjectProperty(images, "contentDispositionType");
        const csp =
          images === null || images === undefined ? undefined : getObjectProperty(images, "contentSecurityPolicy");
        if (
          isAstNode(disposition?.value) &&
          resolveStaticStringValues(disposition.value, context).includes("inline") &&
          isAstNode(csp?.value) &&
          resolveStaticStringValues(csp.value, context).some((policy) => !blocksScripts(policy))
        ) {
          context.report({ node, messageId: "inlineSvg" });
        }
      }
    };

    return {
      Program(node) {
        fileDirective = directiveOf(getBlockStatements(node));
      },
      ImportDeclaration(node) {
        nextHeaders.onImportDeclaration(node);
        nextServer.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        nextHeaders.onVariableDeclarator(node);
        nextServer.onVariableDeclarator(node);
      },
      FunctionDeclaration: checkPageProps,
      FunctionExpression: checkPageProps,
      ArrowFunctionExpression: checkPageProps,
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        // `NextResponse.next({ headers })`: dist/docs/app/api-reference/functions/next-response.md:161-171.
        if (
          callee?.type === "MemberExpression" &&
          getMemberPropertyName(callee) === "next" &&
          nextServer.resolveCallName(callee.object, context) === "NextResponse"
        ) {
          const options = resolveConstExpr(node.arguments?.[0], context);
          const headers = options === undefined ? undefined : getObjectProperty(options, "headers");
          // Options in a const can get other headers after it.
          const isInPlace = options === unwrapExpression(node.arguments?.[0]);
          const isFixed = isInPlace && isAstNode(headers?.value) && areWrittenOut(headers.value, context);
          if (headers !== undefined && !isFixed) context.report({ node: headers, messageId: "responseHeaders" });
          return;
        }
        const api = nextHeaders.resolveCallName(callee, context) ?? nextServer.resolveCallName(callee, context);
        if (api === undefined || (!REQUEST_APIS.has(api) && api !== CONNECTION)) return;
        // dist/docs/app/api-reference/directives/use-cache.md:252 and dist/docs/messages/next-request-in-use-cache.md.
        const directive = cacheDirective(node);
        if (directive === undefined || (api !== CONNECTION && isPrivateCache(directive))) return;
        context.report({ node, messageId: "requestApiInCache", data: { name: api, directive } });
      },
      ExportNamedDeclaration(node) {
        // dist/docs/app/api-reference/file-conventions/route-segment-config/runtime.md:19-23.
        const declaration = node.declaration;
        if (declaration?.type !== "VariableDeclaration") return;
        for (const declarator of declaration.declarations ?? []) {
          if (getIdentifierName(declarator.id) !== "runtime") continue;
          if (resolveStaticStringValues(declarator.init, context).some((value) => EDGE_RUNTIMES.has(value))) {
            context.report({ node: declarator, messageId: "edgeRuntime" });
          }
        }
      },
      MemberExpression: checkPropsRead,
      Property(node) {
        if (isNextConfig && node.parent?.type === "ObjectExpression") checkConfigProperty(node);
      },
    };
  },
};
