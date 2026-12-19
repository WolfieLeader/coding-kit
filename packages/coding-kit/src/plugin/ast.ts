export interface AstPosition {
  readonly line: number;
  readonly column: number;
}

export interface AstSourceLocation {
  readonly start: AstPosition;
  readonly end: AstPosition;
}

export interface AstTemplateElement {
  readonly type: "TemplateElement";
  readonly value: {
    readonly raw: string;
    readonly cooked?: string | null;
  };
  readonly tail?: boolean;
}

export interface AstNode {
  readonly type: string;
  readonly range: [number, number];
  readonly loc?: AstSourceLocation | null;
  readonly parent?: AstNode | null;
  readonly name?: unknown;
  readonly value?: unknown;
  readonly raw?: string;
  readonly operator?: string;
  readonly kind?: string;
  readonly computed?: boolean;
  readonly shorthand?: boolean;
  readonly async?: boolean;
  readonly generator?: boolean;
  readonly object?: AstNode | null;
  readonly property?: AstNode | null;
  readonly callee?: AstNode | null;
  readonly arguments?: readonly AstNode[];
  readonly expression?: AstNode | null;
  readonly expressions?: readonly AstNode[];
  readonly quasis?: readonly AstTemplateElement[];
  readonly left?: AstNode | null;
  readonly right?: AstNode | null;
  readonly argument?: AstNode | null;
  readonly id?: AstNode | null;
  readonly init?: AstNode | null;
  readonly declarations?: readonly AstNode[];
  readonly properties?: readonly AstNode[];
  readonly elements?: readonly (AstNode | null)[];
  readonly key?: AstNode | null;
  readonly params?: readonly AstNode[];
  readonly param?: AstNode | null;
  readonly body?: AstNode | readonly AstNode[] | null;
  readonly specifiers?: readonly AstNode[];
  readonly imported?: AstNode | null;
  readonly local?: AstNode | null;
  readonly source?: AstNode | null;
  readonly meta?: AstNode | null;
  readonly tag?: AstNode | null;
  readonly quasi?: AstNode | null;
  readonly typeAnnotation?: AstNode | null;
  readonly typeName?: AstNode | null;
  readonly attributes?: readonly AstNode[];
  readonly openingElement?: AstNode | null;
  readonly test?: AstNode | null;
  readonly consequent?: AstNode | readonly AstNode[] | null;
  readonly alternate?: AstNode | null;
  readonly block?: AstNode | null;
  readonly handler?: AstNode | null;
  readonly finalizer?: AstNode | null;
  readonly cases?: readonly AstNode[];
  readonly discriminant?: AstNode | null;
  readonly declaration?: AstNode | null;
  readonly label?: AstNode | null;
  readonly moduleReference?: AstNode | null;
}

export interface AstComment {
  readonly type: "Line" | "Block" | "Shebang";
  readonly value: string;
  readonly range: [number, number];
  readonly loc?: AstSourceLocation | null;
}

export interface ScopeReference {
  readonly identifier: AstNode;
  readonly init?: boolean;
  readonly isWrite?: () => boolean;
}

export interface ScopeVariable {
  readonly name: string;
  readonly defs?: readonly { readonly node?: AstNode }[];
  readonly references: readonly ScopeReference[];
}

export interface AstScope {
  readonly upper?: AstScope | null;
  readonly variables: readonly ScopeVariable[];
}

export interface RuleSourceCode {
  readonly text?: string;
  readonly getText: (node?: AstNode) => string;
  readonly getAllComments?: () => readonly AstComment[];
  readonly getDeclaredVariables?: (node: AstNode) => readonly ScopeVariable[];
  readonly getScope?: (node: AstNode) => AstScope | null | undefined;
}

export interface RuleFixer {
  readonly replaceText: (node: AstNode, text: string) => unknown;
}

export interface RuleReportDescriptor {
  readonly node?: AstNode | AstComment;
  readonly loc?: AstSourceLocation;
  readonly messageId: string;
  readonly data?: Record<string, string>;
  readonly fix?: (fixer: RuleFixer) => unknown;
}

export interface RuleContext {
  readonly filename?: string;
  readonly cwd?: string;
  readonly options?: readonly unknown[];
  readonly sourceCode: RuleSourceCode;
  readonly report: (descriptor: RuleReportDescriptor) => void;
}

export interface RuleDocs {
  readonly description: string;
  readonly recommended?: boolean;
  readonly url?: string;
}

export interface RuleMeta {
  readonly type: "problem" | "suggestion" | "layout";
  readonly fixable?: "code" | "whitespace";
  readonly docs: RuleDocs;
  readonly messages: Readonly<Record<string, string>>;
  readonly schema: readonly Record<string, unknown>[];
}

export type RuleVisitor = Record<string, ((node: AstNode) => void) | undefined>;

export interface RuleModule {
  readonly meta: RuleMeta;
  readonly create: (context: RuleContext) => RuleVisitor;
}

export interface CodingKitPlugin {
  readonly meta: {
    readonly name: "coding-kit";
  };
  readonly rules: Readonly<Record<string, RuleModule>>;
}

const TRANSPARENT_WRAPPERS = new Set([
  "ChainExpression",
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/** True when a node is a transparent TS/grouping/optional-chain wrapper. */
export function isTransparentWrapper(node: AstNode): boolean {
  return TRANSPARENT_WRAPPERS.has(node.type);
}

/**
 * Match `context.filename` relative to `context.cwd` against configured directory or file prefixes.
 * Rejects ancestor directory matches outside the project root and supports single-file allowlists.
 */
export function isAllowedRelativePath(context: RuleContext, allowPaths: readonly string[]): boolean {
  const rawFilename = context.filename ?? "";
  if (rawFilename.length === 0) return false;
  let rel = rawFilename.replaceAll("\\", "/");
  const rawCwd = context.cwd?.replaceAll("\\", "/").replace(/\/+$/, "");
  if (rawCwd !== undefined && rawCwd.length > 0 && rel.startsWith(`${rawCwd}/`)) {
    rel = rel.slice(rawCwd.length + 1);
  }
  rel = rel.replace(/^\.\//, "").replace(/^\/+/, "");
  return allowPaths.some((prefix) => {
    const clean = prefix
      .replaceAll("\\", "/")
      .replace(/^\.\//, "")
      .replace(/^\/+|\/+$/g, "");
    if (clean.length === 0) return false;
    return rel === clean || rel.startsWith(`${clean}/`);
  });
}

/** Unwrap TypeScript type assertions, non-null assertions, and optional chain wrappers. */
export function unwrapExpression(node: AstNode | null | undefined): AstNode | undefined {
  let current = node ?? undefined;
  while (current !== undefined && TRANSPARENT_WRAPPERS.has(current.type)) {
    current = current.expression ?? undefined;
  }
  return current;
}

/**
 * Resolve a local `const` identifier (via lexical scope analysis) to its initializer AST node.
 * Returns the original unwrapped node when `node` is not a single-assigned local `const` binding.
 */
export function resolveConstExpr(
  node: AstNode | null | undefined,
  context: RuleContext,
  maxDepth = 4,
): AstNode | undefined {
  let current = unwrapExpression(node);
  if (current === undefined || typeof context.sourceCode.getScope !== "function") {
    return current;
  }

  const visitedDefs = new Set<AstNode>();
  for (let depth = 0; depth < maxDepth && current.type === "Identifier"; depth += 1) {
    const name = getIdentifierName(current);
    if (name === undefined) break;

    let scope = context.sourceCode.getScope(current);
    let foundInit: AstNode | undefined;
    while (scope !== null && scope !== undefined) {
      const variable = scope.variables.find((v) => v.name === name && (v.defs?.length ?? 0) > 0);
      if (variable !== undefined) {
        const defNode = variable.defs?.[0]?.node;
        const declParent = defNode?.parent;
        if (
          defNode?.type === "VariableDeclarator" &&
          !visitedDefs.has(defNode) &&
          declParent?.type === "VariableDeclaration" &&
          declParent.kind === "const" &&
          defNode.id?.type === "Identifier" &&
          defNode.init !== null &&
          defNode.init !== undefined
        ) {
          visitedDefs.add(defNode);
          foundInit = unwrapExpression(defNode.init);
        }
        break;
      }
      scope = scope.upper;
    }

    if (foundInit === undefined) break;
    current = foundInit;
  }

  return current;
}

/** Return the string value of a string literal, zero-expression template literal, or `const`-resolved string. */
export function resolveStaticString(node: AstNode | null | undefined, context: RuleContext): string | undefined {
  const resolved = resolveConstExpr(node, context);
  return getStringValue(resolved);
}

/** Resolve boolean/falsy literal including `!0`, `!1`, and `const`-bound literals. */
export function resolveStaticBoolean(node: AstNode | null | undefined, context: RuleContext): boolean | undefined {
  const target = resolveConstExpr(node, context);
  if (target === undefined) return undefined;
  if (target.type === "Literal" && typeof target.value === "boolean") return target.value;
  if (target.type === "UnaryExpression" && target.operator === "!") {
    const arg = resolveConstExpr(target.argument, context);
    if (arg?.type === "Literal") {
      return !arg.value;
    }
  }
  return undefined;
}

/** Return the string value of a string literal or zero-expression template literal. */
export function getStringValue(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Literal" && typeof target.value === "string") {
    return target.value;
  }
  if (target.type === "TemplateLiteral" && (target.expressions?.length ?? 0) === 0) {
    const first = target.quasis?.[0];
    return first?.value.cooked ?? first?.value.raw;
  }
  return undefined;
}

/** True when a node evaluates statically to a string without runtime interpolation. */
export function isStaticString(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (getStringValue(target) !== undefined) return true;
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return isStaticString(target.left) && isStaticString(target.right);
  }
  return false;
}

/** True for any literal or zero-expression template literal. */
export function isConstantLiteral(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Literal") return true;
  if (target.type === "TemplateLiteral" && (target.expressions?.length ?? 0) === 0) return true;
  return false;
}

/** Extract identifier name when node is an Identifier. */
export function getIdentifierName(node: AstNode | null | undefined): string | undefined {
  if (node?.type === "Identifier" && typeof node.name === "string") {
    return node.name;
  }
  return undefined;
}

/** Extract static key/property name from an Identifier, Literal, or static TemplateLiteral. */
export function getPropertyName(node: AstNode | null | undefined, computed = false): string | undefined {
  if (node === null || node === undefined) return undefined;
  if (!computed && node.type === "Identifier" && typeof node.name === "string") {
    return node.name;
  }
  const str = getStringValue(node);
  if (str !== undefined) return str;
  if (node.type === "Literal" && typeof node.value === "number") {
    return String(node.value);
  }
  return undefined;
}

/** Extract static property name from a MemberExpression. */
export function getMemberPropertyName(node: AstNode | null | undefined): string | undefined {
  if (node?.type !== "MemberExpression") return undefined;
  return getPropertyName(node.property, Boolean(node.computed));
}

/** Walk a MemberExpression chain to the leftmost Identifier name. */
export function getRootIdentifierName(node: AstNode | null | undefined): string | undefined {
  let current = unwrapExpression(node);
  while (current?.type === "MemberExpression") {
    current = unwrapExpression(current.object);
  }
  return getIdentifierName(current);
}

const GLOBAL_RECEIVERS = new Set(["globalThis", "window", "self"]);

/** Walk a Pattern (Identifier, AssignmentPattern, RestElement, Object/ArrayPattern) for bound names. */
export function patternContainsName(pattern: AstNode | null | undefined, target: string): boolean {
  if (pattern === null || pattern === undefined) return false;
  if (pattern.type === "Identifier") return pattern.name === target;
  if (pattern.type === "AssignmentPattern") return patternContainsName(pattern.left, target);
  if (pattern.type === "RestElement") return patternContainsName(pattern.argument, target);
  if (pattern.type === "ArrayPattern") {
    return (pattern.elements ?? []).some((el) => patternContainsName(el, target));
  }
  if (pattern.type === "ObjectPattern") {
    return (pattern.properties ?? []).some((prop) =>
      prop.type === "RestElement"
        ? patternContainsName(prop.argument, target)
        : isAstNode(prop.value) && patternContainsName(prop.value, target),
    );
  }
  return false;
}

function statementDeclaresName(stmt: AstNode, name: string): boolean {
  if (stmt.type === "VariableDeclaration") {
    return (stmt.declarations ?? []).some((decl) => patternContainsName(decl.id, name));
  }
  if (stmt.type === "FunctionDeclaration" || stmt.type === "ClassDeclaration") {
    return getIdentifierName(stmt.id) === name;
  }
  if (stmt.type === "ImportDeclaration") {
    return (stmt.specifiers ?? []).some((spec) => getIdentifierName(spec.local) === name);
  }
  return false;
}

/**
 * True when an identifier name is lexically declared in an enclosing scope (parameter, local
 * variable, function/class declaration, or import) rather than referring to a global binding.
 */
export function isShadowedIdentifier(context: RuleContext, node: AstNode, name: string): boolean {
  if (typeof context.sourceCode.getScope === "function") {
    let scope = context.sourceCode.getScope(node);
    while (scope !== null && scope !== undefined) {
      if (scope.variables.some((v) => v.name === name && (v.defs?.length ?? 0) > 0)) {
        return true;
      }
      scope = scope.upper;
    }
    return false;
  }

  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (
      cur.type === "FunctionDeclaration" ||
      cur.type === "FunctionExpression" ||
      cur.type === "ArrowFunctionExpression"
    ) {
      if (getIdentifierName(cur.id) === name) return true;
      if ((cur.params ?? []).some((param) => patternContainsName(param, name))) return true;
    } else if (cur.type === "CatchClause") {
      if (patternContainsName(cur.param, name)) return true;
    } else if (cur.type === "BlockStatement" || cur.type === "Program") {
      if (getBlockStatements(cur).some((stmt) => statementDeclaresName(stmt, name))) return true;
    }
  }
  return false;
}

/** True when node is `<name>` or `globalThis.<name>` / `window.<name>` / `self.<name>`. */
export function isGlobalOrBareIdentifier(node: AstNode | null | undefined, expected: string): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (getIdentifierName(target) === expected) return true;
  if (target.type === "MemberExpression") {
    const objName = getIdentifierName(unwrapExpression(target.object));
    const propName = getMemberPropertyName(target);
    return objName !== undefined && GLOBAL_RECEIVERS.has(objName) && propName === expected;
  }
  return false;
}

/** True when node is `undefined` identifier or `void <expr>`. */
export function isUndefinedNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (getIdentifierName(target) === "undefined") return true;
  return target.type === "UnaryExpression" && target.operator === "void";
}

/** True when node is `null`, `undefined`, `void ...`, or empty string literal. */
export function isNullishOrEmpty(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (isUndefinedNode(target)) return true;
  if (target.type === "Literal" && target.value === null) return true;
  const str = getStringValue(target);
  return str === "";
}

/** Find the last (effective) named property on an ObjectExpression. */
export function getObjectProperty(obj: AstNode, propName: string): AstNode | undefined {
  if (obj.type !== "ObjectExpression" || obj.properties === undefined) return undefined;
  let found: AstNode | undefined;
  for (const prop of obj.properties) {
    if (prop.type !== "Property") continue;
    if (getPropertyName(prop.key, Boolean(prop.computed)) === propName) {
      found = prop;
    }
  }
  return found;
}

/** True when an ObjectExpression contains a SpreadElement (`...rest`). */
export function hasSpreadElement(obj: AstNode): boolean {
  if (obj.type !== "ObjectExpression" || obj.properties === undefined) return false;
  return obj.properties.some((prop) => prop.type === "SpreadElement");
}

/** True when a node is `... as const`. */
export function isAsConstExpression(node: AstNode | null | undefined): boolean {
  if (node?.type !== "TSAsExpression") return false;
  const annotation = node.typeAnnotation;
  if (annotation?.type !== "TSTypeReference") return false;
  return getIdentifierName(annotation.typeName) === "const";
}

/** Collect all bound identifier names from a destructuring or identifier pattern. */
export function collectPatternIdentifiers(pattern: AstNode | null | undefined, out: Set<string>): void {
  if (pattern === null || pattern === undefined) return;
  switch (pattern.type) {
    case "Identifier": {
      if (typeof pattern.name === "string") out.add(pattern.name);
      break;
    }
    case "AssignmentPattern": {
      collectPatternIdentifiers(pattern.left, out);
      break;
    }
    case "RestElement": {
      collectPatternIdentifiers(pattern.argument, out);
      break;
    }
    case "ArrayPattern": {
      for (const el of pattern.elements ?? []) {
        collectPatternIdentifiers(el, out);
      }
      break;
    }
    case "ObjectPattern": {
      for (const prop of pattern.properties ?? []) {
        if (prop.type === "RestElement") {
          collectPatternIdentifiers(prop.argument, out);
        } else if (prop.type === "Property" && isAstNode(prop.value)) {
          collectPatternIdentifiers(prop.value, out);
        }
      }
      break;
    }
    default:
      break;
  }
}

export function isAstNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

const SKIP_WALK_KEYS = new Set(["parent", "loc", "range", "start", "end", "tokens", "comments"]);

/** Walk AST descendants of `root`. Return `false` from `visit` to prune a subtree. */
export function walkAst(root: AstNode | null | undefined, visit: (node: AstNode) => boolean | void): void {
  if (root === null || root === undefined) return;
  if (visit(root) === false) return;

  for (const [key, value] of Object.entries(root)) {
    if (SKIP_WALK_KEYS.has(key) || value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isAstNode(item)) {
          walkAst(item, visit);
        }
      }
    } else if (isAstNode(value)) {
      walkAst(value, visit);
    }
  }
}

/** Return the statement array of a BlockStatement or Program. */
export function getBlockStatements(node: AstNode | null | undefined): readonly AstNode[] {
  if (node === null || node === undefined) return [];
  const body = node.body;
  if (body !== null && body !== undefined && !("type" in body)) {
    return body;
  }
  return [];
}

export interface ModuleImportTracker {
  /** Local namespace/default bindings pointing to a matching module (e.g. `fs`, `cp`, `zlib`). */
  readonly namespaces: Set<string>;
  /** Local identifier -> exported member name (e.g. `runExec` -> `exec`). */
  readonly named: Map<string, string>;
  /** Local identifiers created by wrapping a tracked function with `promisify(...)`. */
  readonly promisified: Set<string>;
  /** True when the file imported or required at least one matching module. */
  readonly hasImport: () => boolean;
  /** Feed an ImportDeclaration into the tracker. */
  readonly onImportDeclaration: (node: AstNode) => void;
  /** Feed a TypeScript `import x = require("mod")` declaration into the tracker. */
  readonly onImportEqualsDeclaration: (node: AstNode) => void;
  /** Feed a VariableDeclarator (`const x = require(...)`, `await import(...)`, `promisify(...)`, aliases). */
  readonly onVariableDeclarator: (node: AstNode) => void;
  /** Resolve a CallExpression callee to the exported function name if it targets a tracked module. */
  readonly resolveCallName: (callee: AstNode | null | undefined, context?: RuleContext) => string | undefined;
  /** True when `callee` is a promisified wrapper of a tracked module function. */
  readonly isPromisifiedCall: (callee: AstNode | null | undefined) => boolean;
}

function getDynamicImportOrRequireSource(
  node: AstNode | null | undefined,
  customRequireNames?: ReadonlySet<string>,
): string | undefined {
  let target = unwrapExpression(node);
  if (target?.type === "AwaitExpression") {
    target = unwrapExpression(target.argument);
  }
  if (target === undefined) return undefined;
  if (target.type === "ImportExpression") {
    return getStringValue(target.source);
  }
  if (target.type === "CallExpression") {
    const calleeName = getIdentifierName(unwrapExpression(target.callee));
    if (calleeName === "require" || (calleeName !== undefined && customRequireNames?.has(calleeName) === true)) {
      return getStringValue(target.arguments?.[0]);
    }
  }
  return undefined;
}

function isCreateRequireCall(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  if (getIdentifierName(callee) === "createRequire") return true;
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "createRequire";
}

function unwrapCalleeWrappers(callee: AstNode | null | undefined): AstNode | undefined {
  let target = unwrapExpression(callee);
  if (target?.type === "SequenceExpression") {
    const exprs = target.expressions ?? [];
    target = unwrapExpression(exprs[exprs.length - 1]);
  }
  if (target?.type === "MemberExpression") {
    const prop = getMemberPropertyName(target);
    if (prop === "call" || prop === "apply" || prop === "bind") {
      target = unwrapExpression(target.object);
    }
  }
  return target;
}

function unwrapPromisifyArg(node: AstNode | null | undefined): AstNode | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  if (getIdentifierName(callee) === "promisify") {
    return target.arguments?.[0];
  }
  if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "promisify") {
    return target.arguments?.[0];
  }
  return undefined;
}

function extractPatternIdentifier(node: AstNode | null | undefined): AstNode | undefined {
  if (node === null || node === undefined) return undefined;
  if (node.type === "Identifier") return node;
  if (node.type === "AssignmentPattern") return extractPatternIdentifier(node.left);
  return undefined;
}

/**
 * Resolve `name` at `node` via scope analysis and check whether the resolved variable's
 * declaration matches one of our tracked defining AST nodes. Returns `true` if `name` is
 * shadowed by a DIFFERENT local binding. Works identically in ESM and CJS at any nesting depth.
 */
function isShadowedByUntrackedBinding(
  context: RuleContext,
  node: AstNode,
  name: string,
  trackedDefNodes: ReadonlySet<AstNode>,
): boolean {
  if (typeof context.sourceCode.getScope !== "function") return false;
  let scope = context.sourceCode.getScope(node);
  while (scope !== null && scope !== undefined) {
    const variable = scope.variables.find((v) => v.name === name && (v.defs?.length ?? 0) > 0);
    if (variable !== undefined) {
      const defs = variable.defs ?? [];
      return !defs.some((d) => d.node !== undefined && trackedDefNodes.has(d.node));
    }
    scope = scope.upper;
  }
  return false;
}

/** Track ESM imports, dynamic `await import()`, CJS `require()`, and `promisify()` bindings. */
export function createModuleImportTracker(
  specifiers: ReadonlySet<string> | ((source: string) => boolean),
): ModuleImportTracker {
  const matchesSource = typeof specifiers === "function" ? specifiers : (src: string) => specifiers.has(src);
  const namespaces = new Set<string>();
  const named = new Map<string, string>();
  const promisified = new Set<string>();
  const customRequireNames = new Set<string>();
  const trackedDefNodes = new Set<AstNode>();
  let imported = false;

  const bindPattern = (id: AstNode | null | undefined, defNode: AstNode): void => {
    if (id?.type === "Identifier") {
      const name = getIdentifierName(id);
      if (name !== undefined) {
        namespaces.add(name);
        trackedDefNodes.add(defNode);
        trackedDefNodes.add(id);
      }
      return;
    }
    if (id?.type === "ObjectPattern") {
      for (const prop of id.properties ?? []) {
        if (prop.type !== "Property") continue;
        const exported = getPropertyName(prop.key, Boolean(prop.computed));
        const localNode = isAstNode(prop.value) ? extractPatternIdentifier(prop.value) : undefined;
        const local = getIdentifierName(localNode);
        if (exported !== undefined && local !== undefined && localNode !== undefined) {
          named.set(local, exported);
          trackedDefNodes.add(defNode);
          trackedDefNodes.add(localNode);
        }
      }
    }
  };

  const resolveExprToExport = (expr: AstNode | null | undefined, context?: RuleContext): string | undefined => {
    const target = unwrapExpression(expr);
    if (target === undefined) return undefined;
    if (target.type === "Identifier") {
      const name = getIdentifierName(target);
      if (name === undefined || !named.has(name)) return undefined;
      if (context !== undefined && isShadowedByUntrackedBinding(context, target, name, trackedDefNodes)) {
        return undefined;
      }
      return named.get(name);
    }
    if (target.type === "MemberExpression") {
      const obj = unwrapExpression(target.object);
      const prop = getMemberPropertyName(target);
      if (prop === undefined) return undefined;

      const inlineSrc = getDynamicImportOrRequireSource(obj, customRequireNames);
      if (inlineSrc !== undefined && matchesSource(inlineSrc)) {
        return prop;
      }

      const objName = getIdentifierName(obj);
      if (objName !== undefined && namespaces.has(objName)) {
        if (
          context !== undefined &&
          obj !== undefined &&
          isShadowedByUntrackedBinding(context, obj, objName, trackedDefNodes)
        ) {
          return undefined;
        }
        return prop;
      }

      if (obj?.type === "MemberExpression") {
        const rootNode = unwrapExpression(obj.object);
        const root = getIdentifierName(rootNode);
        const mid = getMemberPropertyName(obj);
        if (root !== undefined && namespaces.has(root) && mid === "promises") {
          if (
            context !== undefined &&
            rootNode !== undefined &&
            isShadowedByUntrackedBinding(context, rootNode, root, trackedDefNodes)
          ) {
            return undefined;
          }
          return prop;
        }
      }
    }
    return undefined;
  };

  const onImportDeclaration = (node: AstNode): void => {
    const src = getStringValue(node.source);
    if (src === undefined || !matchesSource(src)) return;
    imported = true;
    for (const spec of node.specifiers ?? []) {
      const localName = getIdentifierName(spec.local);
      if (localName === undefined) continue;
      trackedDefNodes.add(spec);
      if (spec.local !== null && spec.local !== undefined) {
        trackedDefNodes.add(spec.local);
      }
      if (spec.type === "ImportNamespaceSpecifier" || spec.type === "ImportDefaultSpecifier") {
        namespaces.add(localName);
      } else if (spec.type === "ImportSpecifier") {
        const exported = getPropertyName(spec.imported) ?? localName;
        named.set(localName, exported);
      }
    }
  };

  const onImportEqualsDeclaration = (node: AstNode): void => {
    const ref = node.moduleReference;
    if (ref?.type !== "TSExternalModuleReference") return;
    const src = getStringValue(ref.expression);
    if (src === undefined || !matchesSource(src)) return;
    const localName = getIdentifierName(node.id);
    if (localName === undefined) return;
    imported = true;
    namespaces.add(localName);
    trackedDefNodes.add(node);
    if (node.id !== null && node.id !== undefined) {
      trackedDefNodes.add(node.id);
    }
  };

  const onVariableDeclarator = (node: AstNode): void => {
    const init = unwrapExpression(node.init);
    if (init === undefined) return;

    // Track `const req = createRequire(import.meta.url)`
    if (isCreateRequireCall(init) && node.id?.type === "Identifier") {
      const reqName = getIdentifierName(node.id);
      if (reqName !== undefined) customRequireNames.add(reqName);
      return;
    }

    const src = getDynamicImportOrRequireSource(init, customRequireNames);
    if (src !== undefined && matchesSource(src)) {
      imported = true;
      bindPattern(node.id, node);
      return;
    }

    // Track `const { exec } = cp` or `const cp2 = cp` or `const fn = exec`
    const initIdent = getIdentifierName(init);
    if (initIdent !== undefined) {
      if (namespaces.has(initIdent)) {
        bindPattern(node.id, node);
        return;
      }
      const existingNamed = named.get(initIdent);
      if (existingNamed !== undefined && node.id?.type === "Identifier") {
        const localName = getIdentifierName(node.id);
        if (localName !== undefined) {
          named.set(localName, existingNamed);
          if (promisified.has(initIdent)) promisified.add(localName);
          trackedDefNodes.add(node);
          trackedDefNodes.add(node.id);
          return;
        }
      }
    }

    // Track `const exec = cp.exec`, `const exec = require("node:child_process").exec`, or `(await import(...)).exec`
    if (init.type === "MemberExpression" && node.id?.type === "Identifier") {
      const member = getMemberPropertyName(init);
      const localName = getIdentifierName(node.id);
      if (member !== undefined && localName !== undefined) {
        const objSrc = getDynamicImportOrRequireSource(init.object, customRequireNames);
        const objName = getIdentifierName(unwrapExpression(init.object));
        if ((objSrc !== undefined && matchesSource(objSrc)) || (objName !== undefined && namespaces.has(objName))) {
          imported = true;
          named.set(localName, member);
          trackedDefNodes.add(node);
          trackedDefNodes.add(node.id);
          return;
        }
      }
    }

    // Track `const execAsync = promisify(exec)` / `const gunzipAsync = util.promisify(zlib.gunzip)`
    const promisifiedTarget = unwrapPromisifyArg(init);
    if (promisifiedTarget !== undefined && node.id?.type === "Identifier") {
      const resolved = resolveExprToExport(promisifiedTarget);
      const localName = getIdentifierName(node.id);
      if (resolved !== undefined && localName !== undefined) {
        imported = true;
        named.set(localName, resolved);
        promisified.add(localName);
        trackedDefNodes.add(node);
        trackedDefNodes.add(node.id);
      }
    }
  };

  const resolveCallName = (callee: AstNode | null | undefined, context?: RuleContext): string | undefined => {
    const target = unwrapCalleeWrappers(callee);
    if (target === undefined) return undefined;
    const promisifiedArg = unwrapPromisifyArg(target);
    if (promisifiedArg !== undefined) {
      return resolveExprToExport(promisifiedArg, context);
    }
    return resolveExprToExport(target, context);
  };

  const isPromisifiedCall = (callee: AstNode | null | undefined): boolean => {
    const target = unwrapCalleeWrappers(callee);
    if (target === undefined) return false;
    if (unwrapPromisifyArg(target) !== undefined) return true;
    const name = getIdentifierName(target);
    return name !== undefined && promisified.has(name);
  };

  return {
    namespaces,
    named,
    promisified,
    hasImport: () => imported,
    onImportDeclaration,
    onImportEqualsDeclaration,
    onVariableDeclarator,
    resolveCallName,
    isPromisifiedCall,
  };
}
