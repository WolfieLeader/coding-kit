import {
  createModuleImportTracker,
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { pathDecision, type AccessCheck } from "../path-auth.ts";

const ASTRO_CONFIG_FILE = /(?:^|[\\/])astro\.config\.[cm]?[jt]s$/;

/** `context.url.pathname`, also under another name: `const path = url.pathname`, `const { pathname: path } = url`. */
function isPathname(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target?.type === "MemberExpression") return getMemberPropertyName(target) === "pathname";
  return getIdentifierName(target) === "pathname" || pickedFrom(target, context)?.key === "pathname";
}

/**
 * Whether an entry of `allowedDomains` names no host. Astro then lets every host match
 * (`@astrojs/internal-helpers/dist/remote.js:59-61`), also with a `protocol` or a `port` in it.
 */
function allowsAnyHost(entry: AstNode | null, context: RuleContext): boolean {
  const pattern = resolveConstExpr(entry, context);
  if (pattern?.type !== "ObjectExpression" || hasSpreadElement(pattern)) return false;
  const host = getObjectProperty(pattern, "hostname")?.value;
  return !isAstNode(host) || isUndefinedNode(host) || resolveStaticString(host, context) === "";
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
        'An entry of `allowedDomains` with no `hostname`, such as `{}` or `{ protocol: "https" }`, trusts any `X-Forwarded-Host`, so a client can set the host `Astro.url` reports (and every link built from it). List the hosts your proxy forwards instead.',
    },
    schema: [],
  },
  create(context) {
    const middlewareModule = createModuleImportTracker(new Set(["astro:middleware"]));
    const middleware = new Set<AstNode>();
    let astroConfig = ASTRO_CONFIG_FILE.test(context.filename);

    // `const guard = …; export const onRequest = guard`: the function comes before what makes it middleware.
    const branches: AstNode[] = [];
    const access: AccessCheck = {
      isPath: (node) => isPathname(node, context),
      isAnswer: ({ callee }) => nameOf(callee) === "redirect",
    };

    const addMiddleware = (fn: AstNode | null | undefined): void => {
      const target = functionOf(fn, context);
      if (target !== undefined) middleware.add(target);
    };

    const inMiddleware = (node: AstNode): boolean => {
      for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
        if (middleware.has(current)) return true;
      }
      return false;
    };

    // A path match whose branch turns away a missing user, or checks the user and sends to sign-in or answers 401 or 403.
    const checkBranch = (node: AstNode): void => {
      const match = inMiddleware(node) ? pathDecision(node, access) : undefined;
      if (match !== undefined) context.report({ node: match, messageId: "pathnameAuth" });
    };

    const checkSecurity = (options: AstNode): void => {
      for (const option of resolveConstExpr(options, context)?.properties ?? []) {
        const name = getPropertyName(option.key, Boolean(option.computed));
        if (!isAstNode(option.value)) continue;
        if (name === "checkOrigin" && resolveStaticBoolean(option.value, context) === false) {
          context.report({ node: option, messageId: "checkOriginOff" });
        }
        const domains = name === "allowedDomains" ? resolveConstExpr(option.value, context) : undefined;
        if (domains?.type === "ArrayExpression" && domains.elements?.some((entry) => allowsAnyHost(entry, context))) {
          context.report({ node: option, messageId: "anyForwardedHost" });
        }
      }
    };

    return {
      ImportDeclaration(node) {
        middlewareModule.onImportDeclaration(node);
        if (getStringValue(node.source) === "astro/config") astroConfig = true;
      },
      ExportNamedDeclaration(node) {
        for (const { exported, local } of node.source == null ? (node.specifiers ?? []) : []) {
          if (getIdentifierName(exported) === "onRequest") addMiddleware(local);
        }
        const declaration = node.declaration;
        if (declaration?.type === "FunctionDeclaration" && getIdentifierName(declaration.id) === "onRequest") {
          middleware.add(declaration);
        }
        if (declaration?.type !== "VariableDeclaration") return;
        for (const declarator of declaration.declarations ?? []) {
          if (getIdentifierName(declarator.id) === "onRequest") addMiddleware(declarator.init);
        }
      },
      CallExpression(node) {
        const name = middlewareModule.resolveCallName(node.callee, context);
        if (name === "defineMiddleware") addMiddleware(node.arguments?.[0]);
        if (name === "sequence") for (const part of node.arguments ?? []) addMiddleware(part);
      },
      IfStatement(node) {
        branches.push(node);
      },
      ConditionalExpression(node) {
        branches.push(node);
      },
      "Program:exit"() {
        for (const branch of branches) checkBranch(branch);
      },
      Property(node) {
        if (!astroConfig || !isAstNode(node.value)) return;
        if (getPropertyName(node.key, Boolean(node.computed)) === "security") checkSecurity(node.value);
      },
    };
  },
};
