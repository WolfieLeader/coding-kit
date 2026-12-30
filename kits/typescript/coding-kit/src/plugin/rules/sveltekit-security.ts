import {
  FUNCTION_TYPES,
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  importedName,
  isAstNode,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  returnedValues,
  someNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { beforeCase, pathDecision, pathExemption, turnsAway, type AccessCheck } from "../path-auth.ts";

const CONFIG_FILE = /(?:^|[\\/])(svelte|vite)\.config\.[cm]?[jt]s$/;
const HOOKS_FILE = /(?:^|[\\/])hooks\.server(?:[\\/]index)?\.[jt]s$/;
const SERVER_LOAD_FILE = /(?:^|[\\/])\+(page|layout)(?:@[^\\/]*)?\.server\.[jt]s$/;
/** SvelteKit 3's module, and the two of SvelteKit 2 that it still takes. */
const PRIVATE_MODULES = new Set(["$app/env/private", "$env/dynamic/private", "$env/static/private"]);
const ANSWERS = new Set(["error", "json", "redirect", "text"]);

/** `redirect(…)`, `kit.redirect(…)` and `Response.json(…)`. */
function isAnswer({ callee }: AstNode, context: RuleContext): boolean {
  const target = resolveConstExpr(callee, context);
  if (target?.type === "MemberExpression" && getIdentifierName(unwrapExpression(target.object)) === "Response") {
    return true;
  }
  const { from, name } = importedName(target, context) ?? {};
  // `import { error } from "$lib/logger"` answers nothing.
  const answer = from === undefined ? getIdentifierName(target) : from === "@sveltejs/kit" ? name : undefined;
  return ANSWERS.has(answer ?? "");
}

/** The private variable that a value is: `API_KEY`, `env.API_KEY`, or `keys.API_KEY` of a whole module. */
function privateName(value: AstNode, context: RuleContext): string | undefined {
  const picked = pickedFrom(value, context);
  const { from, name = "" } = importedName(picked?.owner ?? value, context) ?? {};
  if (from === undefined || !PRIVATE_MODULES.has(from)) return undefined;
  // `const { API_KEY } = env`, and `= keys` for a whole module.
  if (picked !== undefined) return name === "env" || name === "default" ? picked.key : undefined;
  const own = name.replace(/^env\./, "");
  // `API_KEY.length` is not the key.
  return own.includes(".") ? undefined : own === "default" ? getIdentifierName(value) : own;
}

/** What can become a part of a value: the fields of an object, both sides of `??`, the text in a template. */
function partsOf(value: AstNode): readonly AstNode[] {
  const parts: (AstNode | null | undefined)[] = [];
  if (value.type === "ObjectExpression") parts.push(...(value.properties ?? []));
  if (value.type === "ArrayExpression") parts.push(...(value.elements ?? []));
  if (value.type === "TemplateLiteral") parts.push(...(value.expressions ?? []));
  if (value.type === "BinaryExpression" && value.operator === "+") parts.push(value.left, value.right);
  if (value.type === "LogicalExpression") parts.push(value.operator === "&&" ? undefined : value.left, value.right);
  if (value.type === "ConditionalExpression") {
    parts.push(isAstNode(value.consequent) ? value.consequent : undefined, value.alternate);
  }
  return parts.map((part) => (part?.type === "SpreadElement" ? part.argument : part)).filter(isAstNode);
}

/** The functions that `handle` runs: itself, or those of `sequence(session, guard)`. */
function hooksOf(value: AstNode | undefined, context: RuleContext): readonly AstNode[] {
  const target = resolveConstExpr(value, context);
  const isSequence = target?.type === "CallExpression" && nameOf(target.callee) === "sequence";
  return (isSequence ? (target.arguments ?? []) : [value]).flatMap((part) => functionOf(part, context) ?? []);
}

/** What a file exports as `name`: `export const load = …`, `export function load() {}` or `export { guard as load }`. */
function exportedAs(name: string, { declaration, specifiers, source }: AstNode): AstNode | undefined {
  const declared = [declaration, ...(declaration?.declarations ?? [])].find(
    (part) => getIdentifierName(part?.id) === name,
  );
  const listed = source == null ? specifiers?.find(({ exported }) => getIdentifierName(exported) === name) : undefined;
  return declared?.id ?? listed?.local ?? undefined;
}

export const sveltekitSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse SvelteKit code that decides access by matching the URL path in `handle`, that guards pages only in `+layout.server`, that returns a private environment variable from `load`, or that turns the CSRF check off.",
    },
    messages: {
      pathAuth:
        "This decides access by matching the path as it was sent, and SvelteKit's docs say why not to: `/%61dmin` opens `/admin` and passes the check. Match `event.route.id`, the route that SvelteKit found.",
      layoutGuard:
        "This guard doesn't protect the pages under the layout: their `load` runs at the same time, and a browser can ask for a page's data without the layout's. Check the user in each `+page.server` `load`, or for a group of routes by `event.route.id` in `handle`.",
      privateInPage:
        "SvelteKit writes what a `load` returns into the page, so every visitor can read `{{name}}`. Use it on the server and return only the result.",
      csrfOff:
        "This turns SvelteKit's CSRF check off: a form on any site can post here with the visitor's cookies. Leave the check on, and list the other sites that may post in `trustedOrigins`.",
    },
    schema: [],
  },
  create(context) {
    const loadFile = SERVER_LOAD_FILE.exec(context.filename)?.[1];
    const isHooks = HOOKS_FILE.test(context.filename);
    const config = CONFIG_FILE.exec(context.filename)?.[1];
    const hooks = new Set<AstNode>();
    const reported = new Set<AstNode>();

    const access: AccessCheck = {
      isPath(node) {
        const path = beforeCase(resolveConstExpr(beforeCase(node), context));
        return (pickedFrom(path, context)?.key ?? getMemberPropertyName(path)) === "pathname";
      },
      isAnswer: (call) => isAnswer(call, context),
      comparesMissing: true,
      denialAnswers: true,
    };

    const isBranch = ({ type }: AstNode): boolean => type === "IfStatement" || type === "ConditionalExpression";

    const checkHook = (hook: AstNode): void => {
      if (hooks.has(hook)) return;
      hooks.add(hook);
      walkAst(hook, (node) => {
        const match = isBranch(node) ? (pathDecision(node, access) ?? pathExemption(node, access)) : undefined;
        if (match !== undefined) context.report({ node: match, messageId: "pathAuth" });
      });
    };

    /** `({ event, resolve }) => …`: only a `handle` hook gets these two. */
    const checkOwnHook = (node: AstNode): void => {
      const given = node.params?.[0];
      const keys = given?.type === "ObjectPattern" ? (given.properties ?? []) : [];
      const has = (name: string): boolean => keys.some(({ key, computed }) => getPropertyName(key, computed) === name);
      if (has("event") && has("resolve")) checkHook(node);
    };

    const checkLayout = (load: AstNode): void => {
      walkAst(load, (node) => {
        if (node !== load && FUNCTION_TYPES.has(node.type)) return false;
        if (!isBranch(node) || !turnsAway(node, access)) return true;
        // `if (!isOpenToAll) { if (!user) redirect(…) }` is one guard, the inner one.
        const holdsGuard = someNode([node], (part) => part !== node && turnsAway(part, access));
        if (!holdsGuard) context.report({ node, messageId: "layoutGuard" });
        return true;
      });
    };

    /** Reports the private variables in a value that a load returns, each at the property that holds it. */
    const checkReturned = (value: AstNode, holder: AstNode, path: readonly AstNode[] = []): void => {
      const target = unwrapExpression(value);
      // `const data = { ...data }` leads back to itself.
      if (target === undefined || path.includes(target)) return;
      const name = privateName(target, context);
      if (name !== undefined) {
        if (!reported.has(holder)) context.report({ node: holder, messageId: "privateInPage", data: { name } });
        reported.add(holder);
        return;
      }
      const made = resolveConstExpr(target, context);
      for (const part of made === undefined || made === target ? partsOf(target) : [made]) {
        const isHolder = part.type === "Property";
        const held = isHolder ? part.value : part;
        if (isAstNode(held)) checkReturned(held, isHolder ? part : holder, [...path, target]);
      }
    };

    return {
      ArrowFunctionExpression: checkOwnHook,
      FunctionDeclaration: checkOwnHook,
      FunctionExpression: checkOwnHook,
      ExportNamedDeclaration(node) {
        const hook = isHooks ? exportedAs("handle", node) : undefined;
        for (const part of hook === undefined ? [] : hooksOf(hook, context)) checkHook(part);
        const load = loadFile === undefined ? undefined : functionOf(exportedAs("load", node), context);
        if (load === undefined) return;
        if (loadFile === "layout") checkLayout(load);
        for (const value of returnedValues(load)) checkReturned(value, value);
      },
      Property(node) {
        if (config === undefined || getPropertyName(node.key, node.computed) !== "csrf" || !isAstNode(node.value))
          return;
        const csrf = resolveConstExpr(node.value, context);
        const trusted = getObjectProperty(csrf, "trustedOrigins");
        const origins = isAstNode(trusted?.value) ? resolveConstExpr(trusted.value, context)?.elements : undefined;
        if (trusted !== undefined && origins?.some((origin) => resolveStaticString(origin, context) === "*")) {
          context.report({ node: trusted, messageId: "csrfOff" });
        }
        // SvelteKit 2 has it. SvelteKit 3 refuses it, and takes its options in the Vite config.
        const check = config === "svelte" ? getObjectProperty(csrf, "checkOrigin") : undefined;
        if (check !== undefined && isAstNode(check.value) && resolveStaticBoolean(check.value, context) === false) {
          context.report({ node: check, messageId: "csrfOff" });
        }
      },
    };
  },
};
