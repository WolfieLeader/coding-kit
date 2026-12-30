import {
  findVariable,
  functionOf,
  getIdentifierName,
  importedName,
  resolveConstExpr,
  resolveStaticBoolean,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
} from "./ast.ts";

/** Where Nuxt takes what it imports by itself from, for a file that imports it by hand. */
const NUXT_MODULES = new Set([
  "#app",
  "#imports",
  "h3",
  "nitropack/runtime",
  "nuxt/app",
  "nuxt/server",
  "vue",
  "vue-router",
]);

/**
 * Vue's, Nuxt's or h3's name for a function, also in `h3.readBody` and after `const go = navigateTo`. Nuxt imports these
 * by itself, so a file calls `navigateTo()` without an import, and the name stands for nothing else there.
 */
export function nuxtName(callee: AstNode | null | undefined, context: RuleContext): string | undefined {
  const target = resolveConstExpr(callee, context);
  const imported = importedName(target, context);
  if (imported !== undefined) return NUXT_MODULES.has(imported.from) ? imported.name : undefined;
  if (target?.type !== "Identifier") return undefined;
  return findVariable(target, context) === undefined ? getIdentifierName(target) : undefined;
}

/** The functions that h3 runs for a request: the handler itself, or those of `{ onRequest: [auth], handler }`. */
export function handlersOf(given: AstNode | undefined, context: RuleContext): readonly AstNode[] {
  const options = resolveConstExpr(given, context);
  const parts = ["onRequest", "handler"]
    .map((name) => getObjectProperty(options, name)?.value)
    .filter(isAstNode)
    .flatMap((part) => (part.type === "ArrayExpression" ? (part.elements ?? []) : [part]));
  return (options?.type === "ObjectExpression" ? parts : [given]).flatMap((part) => functionOf(part, context) ?? []);
}

/** The keys that a pattern goes through to a name: `context` and `user` for the `user` of `{ context: { user } }`. */
function patternKeys(name: AstNode | undefined, whole: AstNode | null | undefined): readonly string[] | undefined {
  const keys: string[] = [];
  let current: AstNode | null | undefined = name;
  while (current != null && current !== whole) {
    if (current.type === "RestElement" || current.type === "ArrayPattern") return undefined;
    if (current.type === "Property") {
      const key = getPropertyName(current.key, current.computed);
      if (key === undefined) return undefined;
      keys.unshift(key);
    }
    current = current.parent;
  }
  return current == null ? undefined : keys;
}

/** h3's reads of all headers: the same as `event.headers`. */
const ALL_HEADERS = new Set(["getHeaders", "getRequestHeaders"]);

/**
 * What a value is of the first parameter that a handler got: `["context", "user"]` for `event.context.user`, for the
 * `user` of `const { user } = event.context`, and for the one of `({ context: { user } }) => …`.
 */
export function givenPart(
  node: AstNode | null | undefined,
  handlers: ReadonlySet<AstNode>,
  context: RuleContext,
  depth = 0,
): readonly string[] | undefined {
  const target = unwrapExpression(node);
  // `const a = a.b` leads back to itself.
  if (target === undefined || depth > 8) return undefined;
  if (target.type === "CallExpression" && ALL_HEADERS.has(nuxtName(target.callee, context) ?? "")) {
    return givenPart(target.arguments?.[0], handlers, context, depth + 1)?.length === 0 ? ["headers"] : undefined;
  }
  if (target.type === "MemberExpression") {
    const owner = givenPart(target.object, handlers, context, depth + 1);
    const name = getMemberPropertyName(target);
    return owner === undefined || name === undefined ? undefined : [...owner, name];
  }
  const defined = target.type === "Identifier" ? findVariable(target, context)?.defs?.[0] : undefined;
  const definer = defined?.node;
  if (definer === undefined) return undefined;
  if (handlers.has(definer)) return patternKeys(defined?.name, definer.params?.[0]);
  if (definer.type !== "VariableDeclarator") return undefined;
  const keys = patternKeys(defined?.name, definer.id);
  const owner = keys === undefined ? undefined : givenPart(definer.init, handlers, context, depth + 1);
  return owner === undefined || keys === undefined ? undefined : [...owner, ...keys];
}

/** `{ external: true }`, which lets Nuxt's `navigateTo` and SvelteKit's `redirect` go to any site. */
export function goesAnywhere(options: AstNode | undefined, context: RuleContext): boolean {
  const external = getObjectProperty(resolveConstExpr(options, context), "external")?.value;
  return isAstNode(external) && resolveStaticBoolean(external, context) === true;
}
