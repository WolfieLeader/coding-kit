import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const ASTRO_CONFIG_FILE = /(?:^|[\\/])astro\.config\.[cm]?[jt]s$/;
const FUNCTION_TYPES = new Set(["ArrowFunctionExpression", "FunctionDeclaration", "FunctionExpression"]);
const EQUALITY = new Set(["===", "!==", "==", "!="]);
// `pathname.startsWith("/admin")`, and `pattern.test(pathname)` or `paths.includes(pathname)` the other way round.
const PATHNAME_METHODS = new Set(["startsWith", "endsWith", "includes", "match"]);
const PATHNAME_ARG_METHODS = new Set(["test", "includes", "has"]);
// Names and strings that mark an access decision: who the user is, or a sign-in page to send them to.
const ACCESS_SIGNAL =
  /auth|session|token|jwt|login|logged|signin|sign-in|permission|credential|^(?:current)?user$|^roles?$|^isAdmin$/i;
const DENIED_STATUSES = new Set([401, 403]);

function isPathname(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type === "MemberExpression") return getMemberPropertyName(target) === "pathname";
  return getIdentifierName(target) === "pathname";
}

function isPathnameMatch(node: AstNode): boolean {
  if (node.type === "BinaryExpression") {
    return EQUALITY.has(String(node.operator)) && (isPathname(node.left) || isPathname(node.right));
  }
  if (node.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee) ?? "";
  if (PATHNAME_METHODS.has(method) && isPathname(callee.object)) return true;
  return PATHNAME_ARG_METHODS.has(method) && isPathname(node.arguments?.[0]);
}

function findPathnameMatch(test: AstNode | null | undefined): AstNode | undefined {
  let found: AstNode | undefined;
  walkAst(test, (child) => {
    if (found !== undefined) return false;
    if (isPathnameMatch(child)) found = child;
    return found === undefined;
  });
  return found;
}

/** True when `nodes` name a user, session or token, send to a sign-in page, or answer 401 or 403. */
function decidesAccess(nodes: readonly (AstNode | null | undefined)[]): boolean {
  let signal = false;
  for (const root of nodes) {
    walkAst(root, (child) => {
      if (signal) return false;
      const name = child.type === "Identifier" ? getIdentifierName(child) : getStringValue(child);
      if (name !== undefined && ACCESS_SIGNAL.test(name)) signal = true;
      if (child.type === "Literal" && typeof child.value === "number" && DENIED_STATUSES.has(child.value)) {
        signal = true;
      }
      return !signal;
    });
  }
  return signal;
}

/** `security.<key>` in an Astro config object. */
function securityOption(node: AstNode): string | undefined {
  const owner = node.parent;
  const security = owner?.type === "ObjectExpression" ? owner.parent : undefined;
  if (security?.type !== "Property" || getPropertyName(security.key, Boolean(security.computed)) !== "security") {
    return undefined;
  }
  return getPropertyName(node.key, Boolean(node.computed));
}

export const astroSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse Astro middleware that decides access by matching the URL path, and Astro configs that turn off the CSRF origin check or trust any `X-Forwarded-Host`.",
    },
    messages: {
      pathnameAuth:
        "This middleware decides access by matching the URL path. Astro's docs say not to: four Astro advisories bypassed such checks with encoded or rewritten paths. Check the user where the route is handled (the page, endpoint or Action), or restrict access in a router that matches routes for you, such as `astro/hono` in `src/fetch.ts`.",
      checkOriginOff:
        "`security.checkOrigin: false` turns off Astro's CSRF check on every on-demand page: a form on any site can post here with the visitor's cookies. Keep it on. It rejects only cross-site browser form posts; server-to-server calls (no `Origin`) and JSON requests pass.",
      anyForwardedHost:
        "`allowedDomains: [{}]` trusts any `X-Forwarded-Host`, so a client can set the host `Astro.url` reports (and every link built from it). List the hosts your proxy forwards instead.",
    },
    schema: [],
  },
  create(context) {
    const middlewareModule = createModuleImportTracker(new Set(["astro:middleware"]));
    const middleware = new Set<AstNode>();
    let astroConfig = ASTRO_CONFIG_FILE.test(context.filename ?? "");

    const addMiddleware = (fn: AstNode | null | undefined): void => {
      const target = unwrapExpression(fn);
      if (target !== undefined && FUNCTION_TYPES.has(target.type)) middleware.add(target);
    };

    const inMiddleware = (node: AstNode): boolean => {
      for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
        if (middleware.has(current)) return true;
      }
      return false;
    };

    const checkBranch = (node: AstNode): void => {
      const match = findPathnameMatch(node.test);
      if (
        match !== undefined &&
        inMiddleware(node) &&
        decidesAccess([node.test, isAstNode(node.consequent) ? node.consequent : undefined])
      ) {
        context.report({ node: match, messageId: "pathnameAuth" });
      }
    };

    return {
      ImportDeclaration(node) {
        middlewareModule.onImportDeclaration(node);
        if (getStringValue(node.source) === "astro/config") astroConfig = true;
      },
      ExportNamedDeclaration(node) {
        const declaration = node.declaration;
        if (declaration?.type === "FunctionDeclaration" && getIdentifierName(declaration.id) === "onRequest") {
          addMiddleware(declaration);
        }
        if (declaration?.type !== "VariableDeclaration") return;
        for (const declarator of declaration.declarations ?? []) {
          if (getIdentifierName(declarator.id) === "onRequest") addMiddleware(declarator.init);
        }
      },
      CallExpression(node) {
        if (middlewareModule.resolveCallName(node.callee, context) === "defineMiddleware") {
          addMiddleware(node.arguments?.[0]);
        }
      },
      IfStatement: checkBranch,
      ConditionalExpression: checkBranch,
      Property(node) {
        if (!astroConfig || !isAstNode(node.value)) return;
        const option = securityOption(node);
        if (option === "checkOrigin" && resolveStaticBoolean(node.value, context) === false) {
          context.report({ node, messageId: "checkOriginOff" });
        }
        if (option !== "allowedDomains") return;
        const domains = resolveConstExpr(node.value, context);
        const anyHost = (domains?.type === "ArrayExpression" ? (domains.elements ?? []) : []).some((element) => {
          const pattern = isAstNode(element) ? resolveConstExpr(element, context) : undefined;
          return pattern?.type === "ObjectExpression" && (pattern.properties ?? []).length === 0;
        });
        if (anyHost) context.report({ node, messageId: "anyForwardedHost" });
      },
    };
  },
};
