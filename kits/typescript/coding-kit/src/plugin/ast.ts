import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, posix, relative, resolve } from "node:path";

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
  readonly importKind?: "type" | "value" | null;
  readonly exportKind?: "type" | "value" | null;
  readonly computed?: boolean;
  readonly accessibility?: string;
  readonly optional?: boolean;
  readonly shorthand?: boolean;
  readonly async?: boolean;
  /** Of `for await (…)`. */
  readonly await?: boolean;
  readonly generator?: boolean;
  readonly declare?: boolean;
  readonly delegate?: boolean;
  readonly object?: AstNode | null;
  readonly property?: AstNode | null;
  readonly callee?: AstNode | null;
  readonly arguments?: readonly AstNode[];
  readonly expression?: AstNode | null;
  readonly expressions?: readonly AstNode[];
  readonly quasis?: readonly AstTemplateElement[];
  /** Of a literal such as `/^a$/i`. */
  readonly regex?: { readonly pattern: string; readonly flags: string };
  readonly members?: readonly AstNode[];
  readonly left?: AstNode | null;
  readonly right?: AstNode | null;
  readonly argument?: AstNode | null;
  readonly id?: AstNode | null;
  readonly superClass?: AstNode | null;
  readonly init?: AstNode | null;
  readonly declarations?: readonly AstNode[];
  readonly properties?: readonly AstNode[];
  readonly elements?: readonly (AstNode | null)[];
  readonly key?: AstNode | null;
  readonly params?: readonly AstNode[];
  readonly param?: AstNode | null;
  readonly parameter?: AstNode | null;
  readonly body?: AstNode | readonly AstNode[] | null;
  readonly specifiers?: readonly AstNode[];
  readonly imported?: AstNode | null;
  readonly local?: AstNode | null;
  readonly exported?: AstNode | null;
  readonly source?: AstNode | null;
  readonly meta?: AstNode | null;
  readonly tag?: AstNode | null;
  readonly quasi?: AstNode | null;
  readonly typeAnnotation?: AstNode | null;
  readonly parameterName?: AstNode | null;
  readonly asserts?: boolean;
  readonly elementTypes?: readonly AstNode[];
  readonly typeName?: AstNode | null;
  readonly typeArguments?: AstNode | null;
  readonly returnType?: AstNode | null;
  readonly types?: readonly AstNode[];
  readonly elementType?: AstNode | null;
  /** The `"small"` of a `TSLiteralType`. */
  readonly literal?: AstNode | null;
  readonly attributes?: readonly AstNode[];
  readonly openingElement?: AstNode | null;
  readonly children?: readonly AstNode[];
  readonly test?: AstNode | null;
  readonly update?: AstNode | null;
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
  readonly isRead?: () => boolean;
  readonly isWrite?: () => boolean;
}

export interface ScopeVariable {
  readonly name: string;
  readonly defs?: readonly { readonly node?: AstNode; readonly name?: AstNode }[];
  readonly references: readonly ScopeReference[];
}

export interface AstScope {
  readonly upper?: AstScope | null;
  readonly variables: readonly ScopeVariable[];
}

export interface RuleSourceCode {
  readonly text: string;
  readonly getText: (node?: AstNode) => string;
  readonly getAllComments: () => readonly AstComment[];
  readonly getLocFromIndex: (offset: number) => AstPosition;
  readonly getDeclaredVariables: (node: AstNode) => readonly ScopeVariable[];
  readonly getScope: (node: AstNode) => AstScope | null | undefined;
}

export interface RuleFixer {
  readonly replaceText: (node: AstNode, text: string) => unknown;
  readonly insertTextBeforeRange: (range: [number, number], text: string) => unknown;
}

export interface RuleReportDescriptor {
  readonly node?: AstNode | AstComment;
  readonly loc?: AstSourceLocation;
  readonly messageId: string;
  readonly data?: Record<string, string>;
  readonly fix?: (fixer: RuleFixer) => unknown;
}

export interface RuleContext {
  readonly filename: string;
  readonly cwd: string;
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

export type RuleVisitorWithHooks = RuleVisitor & {
  readonly before?: () => boolean | undefined;
  readonly after?: () => void;
};

export interface RuleModule {
  readonly meta: RuleMeta;
  readonly create: (context: RuleContext) => RuleVisitor;
  readonly createOnce?: (context: RuleContext) => RuleVisitorWithHooks;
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
 * The path without symbolic links. A file that isn't on disk yet (an unsaved editor buffer), or that nobody may read,
 * goes by its folder. The root has none: a drive that isn't there.
 */
function realPath(target: string): string {
  const folder = dirname(target);
  if (folder === target) return target;
  try {
    return realpathSync(target);
  } catch {
    return join(realPath(folder), basename(target));
  }
}

/** The names Oxlint looks for beside a file and in each folder above it. */
const OXLINT_CONFIGS = [".oxlintrc.json", ".oxlintrc.jsonc", "oxlint.config.ts", "oxlint.config.mts"];

const nearestFolders = new Map<string, string | undefined>();

/** The closest folder, `folder` itself included, that holds one of `names`. */
function nearestFolderWith(names: readonly string[], folder: string): string | undefined {
  const key = [folder, ...names].join("\0");
  if (!nearestFolders.has(key)) {
    const parent = dirname(folder);
    const above = (): string | undefined => (parent === folder ? undefined : nearestFolderWith(names, parent));
    nearestFolders.set(key, names.some((name) => existsSync(join(folder, name))) ? folder : above());
  }
  return nearestFolders.get(key);
}

/** Each entry is a file, a folder (`src/core/schemas`) or a glob of either (`src/core/schemas/**`, `src/*\/schemas`). */
export function matchesAllowPath(relPath: string, allowPaths: readonly string[]): boolean {
  return allowPaths.some((entry) => {
    const clean = entry
      .replaceAll("\\", "/")
      .replace(/^\.\//, "")
      .replace(/^\/+|(?<!\/)\/+$/g, "");
    if (clean.length === 0) return false;
    // Brackets are part of a route folder's name (`[slug]`). Node's matcher has no backslash escape, so `[[]` stands for `[`.
    const glob = clean.replace(/[[\]]/g, "[$&]");
    return posix.matchesGlob(relPath, glob) || posix.matchesGlob(relPath, `${glob}/**`);
  });
}

/**
 * The linted file's path in each way a config may write it: from the folder the linter runs in, from the workspace
 * root, and from the folder of its Oxlint config. A monorepo runs one config from several folders, so a rule that read
 * only one of the three would say nothing from the others. A folder that doesn't hold the file adds no path.
 */
export function configRelativePaths(context: Pick<RuleContext, "cwd" | "filename">): readonly string[] {
  const cwd = realPath(context.cwd);
  const file = realPath(resolve(context.cwd, context.filename));
  const workspace = nearestFolderWith(["pnpm-workspace.yaml"], cwd) ?? nearestFolderWith([".git"], cwd);
  const folders = new Set([cwd, workspace, nearestFolderWith(OXLINT_CONFIGS, dirname(file))]);
  return [...folders].flatMap((folder) => (folder === undefined ? [] : pathInside(folder, file)));
}

function pathInside(folder: string, file: string): readonly string[] {
  const path = relative(folder, file).replaceAll("\\", "/");
  const isOutside = path === "" || path === ".." || path.startsWith("../") || isAbsolute(path);
  return isOutside ? [] : [path];
}

/**
 * The paths that a boundary holds for: `configRelativePaths`, and the one that a linked folder gives the file.
 * `isAllowedRelativePath` leaves that one out, so that no link can lift a rule.
 */
export function boundaryPaths(context: Pick<RuleContext, "cwd" | "filename">): readonly string[] {
  const linked = pathInside(context.cwd, resolve(context.cwd, context.filename));
  return [...new Set([...configRelativePaths(context), ...linked])];
}

/** True when `allowPaths` names the linted file or a folder that holds it. */
export function isAllowedRelativePath(
  context: Pick<RuleContext, "cwd" | "filename">,
  allowPaths: readonly string[],
): boolean {
  return configRelativePaths(context).some((path) => matchesAllowPath(path, allowPaths));
}

/** Whether an import is of this module: `core/bidi` names `../core/bidi.ts` and `~/core/bidi.js`, and not `../score/bidi.ts`. */
export function isModuleNamed(source: string, wanted: string): boolean {
  const [path, end] = [source, wanted].map((name) => name.replace(/\.[cm]?[jt]sx?$/, ""));
  return path === end || path?.endsWith(`/${end}`) === true;
}

/** Whether a module is a package of TanStack with this word in its name: `@tanstack/react-query` for `query`. */
export function isTanstackPackage(source: string, word: string): boolean {
  const [scope, name = "", ...rest] = source.split("/");
  // One pattern for both, with the word in the middle, takes the square of the time that a long name should.
  return scope === "@tanstack" && rest.length === 0 && name.includes(word) && /^[\w-]+$/.test(name);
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
 * Return the single static initializer expression of a local `const` or never-reassigned `let`
 * binding (including `let x; x = expr;` with a single assignment in scope).
 */
function getSingleAssignedInit(
  variable: { readonly defs?: readonly { readonly node?: AstNode }[]; readonly references: readonly ScopeReference[] },
  visitedDefs: Set<AstNode>,
): AstNode | undefined {
  const defNode = variable.defs?.[0]?.node;
  const declParent = defNode?.parent;
  if (
    defNode?.type !== "VariableDeclarator" ||
    visitedDefs.has(defNode) ||
    declParent?.type !== "VariableDeclaration" ||
    defNode.id?.type !== "Identifier"
  ) {
    return undefined;
  }

  if (declParent.kind === "const") {
    if (defNode.init === null || defNode.init === undefined) return undefined;
    visitedDefs.add(defNode);
    return unwrapExpression(defNode.init);
  }

  if (declParent.kind !== "let") return undefined;

  const extraWrites = variable.references.filter(
    (ref) => ref.init !== true && typeof ref.isWrite === "function" && ref.isWrite(),
  );

  if (defNode.init !== null && defNode.init !== undefined) {
    // Effectively const `let x = expr` with zero subsequent writes.
    if (extraWrites.length !== 0) return undefined;
    visitedDefs.add(defNode);
    return unwrapExpression(defNode.init);
  }

  // Deferred single-assignment `let x; x = expr;` with exactly one `=` write.
  if (extraWrites.length === 1) {
    const writeIdent = extraWrites[0]?.identifier;
    const assign = writeIdent?.parent;
    if (
      assign?.type === "AssignmentExpression" &&
      assign.operator === "=" &&
      assign.left === writeIdent &&
      assign.right !== null &&
      assign.right !== undefined
    ) {
      visitedDefs.add(defNode);
      return unwrapExpression(assign.right);
    }
  }
  return undefined;
}

/** The variable an identifier refers to, looked up through its enclosing scopes. */
export function findVariable(node: AstNode, context: RuleContext): ScopeVariable | undefined {
  const name = getIdentifierName(node);
  if (name === undefined) return undefined;
  let scope = context.sourceCode.getScope(node);
  // Inside a class its name is a second variable, which only the class body uses.
  if (node.parent?.type === "ClassDeclaration" && node.parent.id === node) scope = scope?.upper;
  while (scope !== null && scope !== undefined) {
    const variable = scope.variables.find((candidate) => candidate.name === name && (candidate.defs?.length ?? 0) > 0);
    if (variable !== undefined) return variable;
    scope = scope.upper;
  }
  return undefined;
}

/** The function that a value is: written in place, or one of this file by its name, unless the name gets another. */
export function functionOf(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const found = resolveConstExpr(node, context);
  const variable = found?.type === "Identifier" ? findVariable(found, context) : undefined;
  if (variable?.references.some((ref) => ref.init !== true && ref.isWrite?.() === true) === true) return undefined;
  const defined = variable?.defs?.[0];
  // A parameter is defined by its function too, and stands for something else.
  const fn = defined !== undefined && defined.name === defined.node?.id ? defined.node : found;
  return fn !== undefined && FUNCTION_TYPES.has(fn.type) ? fn : undefined;
}

/** The name that the rest of the file calls a function by: `load` in `const load = function loadUsers() {}`. */
export function bindingOf(fn: AstNode | undefined): AstNode | undefined {
  if (fn?.type === "FunctionDeclaration") return fn.id ?? undefined;
  return fn?.parent?.type === "VariableDeclarator" ? (fn.parent.id ?? undefined) : undefined;
}

/** The function of this file that a call runs, or undefined for one that another file has, or that a value stands for. */
export function calledFunction(call: AstNode, context: RuleContext): AstNode | undefined {
  return functionOf(call.callee, context);
}

/**
 * Resolve a local `const` or single-assigned `let` identifier (via lexical scope analysis) to its
 * initializer AST node. Returns the original unwrapped node otherwise.
 */
export function resolveConstExpr(
  node: AstNode | null | undefined,
  context: RuleContext,
  maxDepth = 4,
): AstNode | undefined {
  let current = unwrapExpression(node);
  if (current === undefined) return undefined;

  const visitedDefs = new Set<AstNode>();
  for (let depth = 0; depth < maxDepth && current.type === "Identifier"; depth += 1) {
    const variable = findVariable(current, context);
    const foundInit = variable === undefined ? undefined : getSingleAssignedInit(variable, visitedDefs);
    if (foundInit === undefined) break;
    current = foundInit;
  }

  return current;
}

function resolveStaticStringInner(
  node: AstNode | null | undefined,
  context: RuleContext,
  depth: number,
): string | undefined {
  if (depth <= 0) return undefined;
  const resolved = resolveConstExpr(node, context);
  if (resolved === undefined) return undefined;
  const direct = getStringValue(resolved);
  if (direct !== undefined) return direct;

  if (resolved.type === "BinaryExpression" && resolved.operator === "+") {
    const left = resolveStaticStringInner(resolved.left, context, depth - 1);
    const right = resolveStaticStringInner(resolved.right, context, depth - 1);
    if (left !== undefined && right !== undefined) return left + right;
    return undefined;
  }

  if (resolved.type === "TemplateLiteral") {
    const quasis = resolved.quasis ?? [];
    const exprs = resolved.expressions ?? [];
    let out = "";
    for (let i = 0; i < quasis.length; i += 1) {
      const quasi = quasis[i];
      out += quasi?.value.cooked ?? quasi?.value.raw ?? "";
      if (i < exprs.length) {
        const part = resolveStaticStringInner(exprs[i], context, depth - 1);
        if (part === undefined) return undefined;
        out += part;
      }
    }
    return out;
  }

  if (resolved.type === "ConditionalExpression") {
    const consequent = isAstNode(resolved.consequent) ? resolved.consequent : undefined;
    const cond = resolveStaticBoolean(resolved.test, context);
    if (cond === true) return resolveStaticStringInner(consequent, context, depth - 1);
    if (cond === false) return resolveStaticStringInner(resolved.alternate, context, depth - 1);
    const c = resolveStaticStringInner(consequent, context, depth - 1);
    const a = resolveStaticStringInner(resolved.alternate, context, depth - 1);
    if (c !== undefined && c === a) return c;
    return undefined;
  }

  return undefined;
}

/** Return the string value of a static string, `+` concat, template literal, or `const`/single-assigned `let`. */
export function resolveStaticString(node: AstNode | null | undefined, context: RuleContext): string | undefined {
  return resolveStaticStringInner(node, context, 6);
}

/**
 * Return all statically reachable string values of an expression (including branches of
 * `ConditionalExpression` / `LogicalExpression`) so security rules catch `cond ? "md5" : "sha256"`.
 */
export function resolveStaticStringValues(
  node: AstNode | null | undefined,
  context: RuleContext,
  depth = 5,
): readonly string[] {
  if (depth <= 0) return [];
  const resolved = resolveConstExpr(node, context);
  if (resolved === undefined) return [];
  const exact = resolveStaticStringInner(resolved, context, depth);
  if (exact !== undefined) return [exact];

  if (resolved.type === "ConditionalExpression") {
    const consequent = isAstNode(resolved.consequent) ? resolved.consequent : undefined;
    const c = resolveStaticStringValues(consequent, context, depth - 1);
    const a = resolveStaticStringValues(resolved.alternate, context, depth - 1);
    return [...new Set([...c, ...a])];
  }
  if (resolved.type === "LogicalExpression" && (resolved.operator === "||" || resolved.operator === "??")) {
    const l = resolveStaticStringValues(resolved.left, context, depth - 1);
    const r = resolveStaticStringValues(resolved.right, context, depth - 1);
    return [...new Set([...l, ...r])];
  }
  return [];
}

/**
 * Strict variant for allowlists (such as `safe-redirect`): returns all static string branches
 * ONLY when EVERY branch of a `ConditionalExpression` / `LogicalExpression` is statically known.
 * Returns `undefined` if any branch is dynamic (e.g. `req.query.next || "/dashboard"`).
 */
export function resolveAllStaticStringValues(
  node: AstNode | null | undefined,
  context: RuleContext,
  depth = 5,
): readonly string[] | undefined {
  if (depth <= 0) return undefined;
  const resolved = resolveConstExpr(node, context);
  if (resolved === undefined) return undefined;
  const exact = resolveStaticStringInner(resolved, context, depth);
  if (exact !== undefined) return [exact];

  if (resolved.type === "ConditionalExpression") {
    const consequent = isAstNode(resolved.consequent) ? resolved.consequent : undefined;
    const c = resolveAllStaticStringValues(consequent, context, depth - 1);
    const a = resolveAllStaticStringValues(resolved.alternate, context, depth - 1);
    if (c === undefined || a === undefined) return undefined;
    return [...new Set([...c, ...a])];
  }
  if (resolved.type === "LogicalExpression" && (resolved.operator === "||" || resolved.operator === "??")) {
    const l = resolveAllStaticStringValues(resolved.left, context, depth - 1);
    const r = resolveAllStaticStringValues(resolved.right, context, depth - 1);
    if (l === undefined || r === undefined) return undefined;
    return [...new Set([...l, ...r])];
  }
  return undefined;
}

/** Resolve boolean/falsy literal including `!0`, `!1`, conditionals, logical ops, and `const`/single-`let` bindings. */
export function resolveStaticBoolean(
  node: AstNode | null | undefined,
  context: RuleContext,
  depth = 5,
): boolean | undefined {
  if (depth <= 0) return undefined;
  const target = resolveConstExpr(node, context);
  if (target === undefined) return undefined;
  if (target.type === "Literal" && typeof target.value === "boolean") return target.value;
  if (target.type === "UnaryExpression" && target.operator === "!") {
    const innerBool = resolveStaticBoolean(target.argument, context, depth - 1);
    if (innerBool !== undefined) return !innerBool;
    const arg = resolveConstExpr(target.argument, context);
    if (arg?.type === "Literal") {
      return !arg.value;
    }
  }
  if (target.type === "ConditionalExpression") {
    const consequent = isAstNode(target.consequent) ? target.consequent : undefined;
    const cond = resolveStaticBoolean(target.test, context, depth - 1);
    if (cond === true) return resolveStaticBoolean(consequent, context, depth - 1);
    if (cond === false) return resolveStaticBoolean(target.alternate, context, depth - 1);
    const c = resolveStaticBoolean(consequent, context, depth - 1);
    const a = resolveStaticBoolean(target.alternate, context, depth - 1);
    if (c !== undefined && c === a) return c;
  }
  if (target.type === "LogicalExpression") {
    const l = resolveStaticBoolean(target.left, context, depth - 1);
    const r = resolveStaticBoolean(target.right, context, depth - 1);
    if (target.operator === "&&") {
      if (l === false || r === false) return false;
      if (l === true && r === true) return true;
    } else if (target.operator === "||") {
      if (l === true || r === true) return true;
      if (l === false && r === false) return false;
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

/** Extract static key/property name from an Identifier, a private `#name`, Literal, or static TemplateLiteral. */
export function getPropertyName(node: AstNode | null | undefined, computed = false): string | undefined {
  if (node === null || node === undefined) return undefined;
  const isName = node.type === "Identifier" || node.type === "PrivateIdentifier";
  if (!computed && isName && typeof node.name === "string") {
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

export function isDrizzleSource(source: string): boolean {
  return source === "drizzle-orm" || source.startsWith("drizzle-orm/");
}

/** `"use client"`, or an import of a hook from React: the file runs in a page. */
export function isClientStatement(node: AstNode): boolean {
  if (node.type === "ExpressionStatement") return getStringValue(node.expression) === "use client";
  return (
    node.type === "ImportDeclaration" &&
    getStringValue(node.source) === "react" &&
    (node.specifiers ?? []).some(({ imported }) => /^use[A-Z]/.test(getIdentifierName(imported) ?? ""))
  );
}

/** What a framework calls for a request, in a file that can hold a page too: Remix, Next.js, Astro and SvelteKit. */
const REQUEST_HANDLERS = /^(?:action|getServerSideProps|loader|DELETE|GET|PATCH|POST|PUT)$/;

/** Whether a file exports a function that a server runs for each request. */
export function answersRequests(program: AstNode): boolean {
  return asNodeList(program.body).some((statement) => {
    if (statement.type !== "ExportNamedDeclaration") return false;
    const names = [
      statement.declaration?.id,
      ...(statement.declaration?.declarations ?? []).map(({ id }) => id),
      ...(statement.specifiers ?? []).map(({ exported }) => exported),
    ];
    return names.some((name) => REQUEST_HANDLERS.test(getIdentifierName(name) ?? ""));
  });
}

export function isTestFile(context: RuleContext): boolean {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(context.filename);
}

/** `parse` in `Query.parse`, and `parse` itself: the last name of an expression. */
export function nameOf(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  return getMemberPropertyName(target) ?? getIdentifierName(target);
}

/** Walk a MemberExpression chain to the leftmost Identifier name. */
export function getRootIdentifierName(node: AstNode | null | undefined): string | undefined {
  let current = unwrapExpression(node);
  while (current?.type === "MemberExpression") {
    current = unwrapExpression(current.object);
  }
  return getIdentifierName(current);
}

/**
 * Where a name that a pattern takes out of an object comes from: `origin` and `headers` for the `site` in
 * `const { origin: site } = req.headers`, and in `({ headers: { origin: site } }) => …`. No name that is written again.
 */
export function pickedFrom(
  node: AstNode | null | undefined,
  context: RuleContext,
): { readonly key: string; readonly ownerName?: string | undefined; readonly owner?: AstNode | undefined } | undefined {
  const target = unwrapExpression(node);
  const variable = target?.type === "Identifier" ? findVariable(target, context) : undefined;
  const name = variable?.defs?.[0]?.name;
  // `{ origin = "*" }`.
  const property = name?.parent?.type === "AssignmentPattern" ? name.parent.parent : name?.parent;
  const pattern = property?.type === "Property" ? property.parent : undefined;
  const key = pattern?.type === "ObjectPattern" ? getPropertyName(property?.key, property?.computed) : undefined;
  if (key === undefined || variable?.references.some((ref) => ref.init !== true && ref.isWrite?.() === true) === true) {
    return undefined;
  }
  const holder = pattern?.parent;
  if (holder?.type === "Property") return { key, ownerName: getPropertyName(holder.key, holder.computed) };
  const owner = holder?.type === "VariableDeclarator" ? resolveConstExpr(holder.init, context) : undefined;
  return { key, ownerName: nameOf(owner), owner };
}

/** Whether a node in one of these trees is what `predicate` asks for. */
export function someNode(
  roots: readonly (AstNode | null | undefined)[],
  predicate: (node: AstNode) => boolean,
): boolean {
  let found = false;
  for (const root of roots) {
    walkAst(root, (child) => {
      if (!found && predicate(child)) found = true;
      return !found;
    });
  }
  return found;
}

/** `b` in `a.b` and in `{ b: 1 }`: the name of a part, and not the variable `b`. */
export function isPartName(node: AstNode): boolean {
  const { parent } = node;
  return parent != null && parent.computed !== true && (parent.property === node || parent.key === node);
}

/** Whether the code of a file has this text, and not only a comment in it. */
export function mentionsInCode(pattern: RegExp, context: RuleContext): boolean {
  const { text } = context.sourceCode;
  if (!pattern.test(text)) return false;
  let code = "";
  let at = 0;
  for (const { range } of context.sourceCode.getAllComments()) {
    code += `${text.slice(at, range[0])} `;
    [, at] = range;
  }
  return pattern.test(code + text.slice(at));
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

/**
 * True when an identifier name is lexically declared in an enclosing scope (parameter, local
 * variable, function/class declaration, or import) rather than referring to a global binding.
 */
export function isShadowedIdentifier(context: RuleContext, node: AstNode, name: string): boolean {
  let scope = context.sourceCode.getScope(node);
  while (scope !== null && scope !== undefined) {
    if (scope.variables.some((v) => v.name === name && (v.defs?.length ?? 0) > 0)) {
      return true;
    }
    scope = scope.upper;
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

/**
 * Tracks the "bun" module and the `Bun` global as one namespace, so `import { spawn } from "bun"`,
 * `const { spawn } = Bun` and `const run = Bun.spawn` all resolve to `spawn`.
 */
export function createBunTracker(): ModuleImportTracker {
  const tracker = createModuleImportTracker(new Set(["bun"]));
  tracker.namespaces.add("Bun");
  return tracker;
}

/**
 * The Bun API an expression names: `Bun.<name>` (also through `globalThis`) when `Bun` is not a local binding, or a
 * binding from "bun" or the `Bun` global, tracked by `createBunTracker()`.
 */
export function resolveBunApi(
  node: AstNode | null | undefined,
  bunTracker: ModuleImportTracker,
  context: RuleContext,
): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type === "MemberExpression" && isGlobalOrBareIdentifier(target.object, "Bun")) {
    const host = unwrapExpression(target.object);
    if (host?.type === "Identifier" && isShadowedIdentifier(context, host, "Bun")) return undefined;
    return getMemberPropertyName(target);
  }
  return bunTracker.resolveCallName(target, context);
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
export function getObjectProperty(obj: AstNode | null | undefined, propName: string): AstNode | undefined {
  if (obj?.type !== "ObjectExpression" || obj.properties === undefined) return undefined;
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

export function asNodeList(value: AstNode | readonly AstNode[] | null | undefined): readonly AstNode[] {
  if (!Array.isArray(value)) return [];
  const out: AstNode[] = [];
  for (const item of value) {
    if (isAstNode(item)) out.push(item);
  }
  return out;
}

const SKIP_WALK_KEYS = new Set(["parent", "loc", "range", "start", "end", "tokens", "comments"]);

/** Walk AST descendants of `root`. Return `false` from `visit` to prune a subtree. */
export function walkAst(root: AstNode | null | undefined, visit: (node: AstNode) => boolean | void): void {
  if (root === null || root === undefined) return;
  if (visit(root) === false) return;

  // `Object.entries` would make a pair of each field, and rules walk millions of nodes.
  for (const key of Object.keys(root)) {
    if (SKIP_WALK_KEYS.has(key)) continue;
    const value: unknown = Reflect.get(root, key);
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isAstNode(item)) walkAst(item, visit);
      }
    } else if (isAstNode(value)) {
      walkAst(value, visit);
    }
  }
}

/** The lower-case words of a name: `user.email`, `userEmail` and `user_email` are all `user`, `email`. */
export function splitWords(raw: string): string[] {
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/(?<![A-Z])([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  if (spaced.length === 0) return [];
  return spaced.toLowerCase().split(/\s+/);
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
  /** Resolve a CallExpression (direct, `.call`, `.apply`, `.bind`, or `Reflect.apply`) to `{ name, args }`. */
  readonly resolveCall: (
    callNode: AstNode,
    context?: RuleContext,
  ) => { readonly name: string; readonly args: readonly AstNode[] } | undefined;
  /** True when `callee` is a promisified wrapper of a tracked module function. */
  readonly isPromisifiedCall: (callee: AstNode | null | undefined) => boolean;
}

export function getDynamicImportOrRequireSource(
  node: AstNode | null | undefined,
  customRequireNames?: ReadonlySet<string>,
  context?: RuleContext,
): string | undefined {
  let target = unwrapExpression(node);
  if (target?.type === "AwaitExpression") {
    target = unwrapExpression(target.argument);
  }
  if (target === undefined) return undefined;
  const readStr = (expr: AstNode | null | undefined): string | undefined =>
    context !== undefined ? resolveStaticString(expr, context) : getStringValue(expr);

  if (target.type === "ImportExpression") {
    return readStr(target.source);
  }
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    const calleeName = getIdentifierName(callee);
    if (
      calleeName === "require" ||
      (calleeName !== undefined && customRequireNames?.has(calleeName) === true) ||
      isCreateRequireCall(callee)
    ) {
      return readStr(target.arguments?.[0]);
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
    if (prop === "call" || prop === "apply") {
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

/** What `const { runInNewContext } = vm` and `const run = vm.runInNewContext` read, when nothing writes the name again. */
function sourceBehind(
  variable: ScopeVariable | undefined,
  context: RuleContext,
  depth: number,
): { readonly from: string; readonly name: string } | undefined {
  const { node: declared, name } = variable?.defs?.[0] ?? {};
  if (declared?.type !== "VariableDeclarator") return undefined;
  const isNamed = declared.id?.type === "Identifier" || name?.parent?.parent === declared.id;
  const isWritten = variable?.references.some((ref) => ref.init !== true && ref.isWrite?.() === true) === true;
  return isNamed && !isWritten ? importedName(declared.init, context, depth + 1) : undefined;
}

/**
 * Where a name comes from, and what it is called there: `jose` and `decodeJwt` for `decodeJwt`, `import * as jose` with
 * `jose.decodeJwt`, and `const { decodeJwt } = require("jose")`. A member of a named import keeps both names:
 * `UnsecuredJWT.decode`.
 */
export function importedName(
  node: AstNode | null | undefined,
  context: RuleContext,
  depth = 0,
): { readonly from: string; readonly name: string } | undefined {
  const target = unwrapExpression(node);
  const member = target?.type === "MemberExpression" ? getMemberPropertyName(target) : undefined;
  const root = member === undefined ? target : unwrapExpression(target?.object);
  const variable = root?.type === "Identifier" ? findVariable(root, context) : undefined;
  const defined = variable?.defs?.[0];
  const declared = defined?.node;
  const isImport = declared?.type.startsWith("Import") === true;
  // `const vm = require("node:vm")`, or `require("node:vm").runInNewContext` in place.
  const made = declared === undefined ? root : declared.init;
  const from = isImport ? getStringValue(declared.parent?.source) : getDynamicImportOrRequireSource(made);
  const key = declared?.id?.type === "ObjectPattern" ? (defined?.name?.parent?.key ?? undefined) : undefined;
  if (from === undefined) {
    const behind = depth > 3 ? undefined : sourceBehind(variable, context, depth);
    if (behind === undefined) return undefined;
    const parts = [behind.name === "default" ? undefined : behind.name, getPropertyName(key), member];
    return { from: behind.from, name: parts.filter((part) => part !== undefined).join(".") || "default" };
  }
  const imported = isImport ? declared.imported : key;
  const own = getIdentifierName(imported) ?? getStringValue(imported);
  const name = [own, member].filter((part) => part !== undefined).join(".");
  return { from, name: name === "" ? "default" : name };
}

/**
 * What a call or a `new` runs, and with which arguments, also through `run.call(null, text)`, `run.apply(null, [text])`,
 * `Reflect.apply(run, null, [text])` and `Reflect.construct(Run, [text])`.
 */
export function invocationOf(
  node: AstNode,
  context: RuleContext,
): { readonly callee: AstNode | undefined; readonly args: readonly AstNode[] } {
  const callee = unwrapExpression(node.callee);
  const args = node.arguments ?? [];
  const listed = (list: AstNode | undefined): readonly AstNode[] =>
    (resolveConstExpr(list, context)?.elements ?? []).filter((item) => item !== null);
  if (node.type !== "CallExpression" || callee?.type !== "MemberExpression") return { callee, args };
  const method = getMemberPropertyName(callee);
  if (isGlobalOrBareIdentifier(callee.object, "Reflect")) {
    if (method === "apply") return { callee: unwrapExpression(args[0]), args: listed(args[2]) };
    if (method === "construct") return { callee: unwrapExpression(args[0]), args: listed(args[1]) };
  }
  if (method === "call") return { callee: unwrapExpression(callee.object), args: args.slice(1) };
  if (method === "apply") return { callee: unwrapExpression(callee.object), args: listed(args[1]) };
  return { callee, args };
}

/** They write a value down or pass it on, and decide nothing: `console.log(origin)`. */
const WRITES_DOWN = /^(?:append|debug|error|header|info|json|log|print|push|send|set|setHeader|trace|warn|write)$/;
const ASKS_TEXT = /^(?:endsWith|equals|includes|indexOf|match|startsWith|test)$/;
const EQUALITY = new Set(["!=", "!==", "==", "==="]);

/**
 * Whether the code compares this value, or asks something about it: `origin === SITE`, `ORIGINS.has(origin)` and
 * `isAllowed(origin)`, also through a variable, but for a question that `isLoose` finds. Whether it is there (`if (!origin)`) is no such question.
 */
export function isDecidedOn(
  value: AstNode,
  context: RuleContext,
  seen = new Set<AstNode>(),
  isLoose: (call: AstNode, value: AstNode) => boolean = () => false,
): boolean {
  if (seen.has(value)) return false;
  seen.add(value);
  const nameIn = (target: AstNode | null | undefined): AstNode | null | undefined =>
    target?.type === "AssignmentPattern" ? target.left : target;
  const isUsed = (name: AstNode | null | undefined): boolean => {
    // `const { hostname } = new URL(origin)`.
    if (name?.type === "ObjectPattern") {
      return (name.properties ?? []).some(({ value: part }) => isAstNode(part) && isUsed(nameIn(part)));
    }
    const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
    const uses = (variable?.references ?? []).filter(({ init, identifier }) => init !== true && identifier !== name);
    return uses.some(({ identifier }) => isDecidedOn(identifier, context, seen, isLoose));
  };
  for (let at = value, { parent } = value; parent != null; at = parent, { parent } = parent) {
    switch (parent.type) {
      case "BinaryExpression":
        if (EQUALITY.has(parent.operator ?? "") || parent.operator === "in") return true;
        break;
      case "CallExpression": {
        if (parent.callee === at) {
          if (ASKS_TEXT.test(getMemberPropertyName(at) ?? "")) return !isLoose(parent, value);
          break;
        }
        const name = nameOf(parent.callee) ?? "";
        // `String(origin)` is the same text.
        if (name === "String") break;
        return !WRITES_DOWN.test(name) && !isLoose(parent, value);
      }
      case "Property":
        // `const { origin } = req.headers`.
        if (parent.parent?.type === "ObjectPattern") return isAstNode(parent.value) && isUsed(nameIn(parent.value));
        break;
      case "VariableDeclarator":
        return at === parent.init && isUsed(parent.id);
      case "AssignmentExpression":
        return at === parent.right && isUsed(unwrapExpression(parent.left));
      case "ReturnStatement":
      case "SwitchStatement":
      case "ArrowFunctionExpression":
        return true;
      default:
        if (/Statement$|^Program$|Function/.test(parent.type)) return false;
    }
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

      const inlineSrc = getDynamicImportOrRequireSource(obj, customRequireNames, context);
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

  const trackIdentifierAlias = (node: AstNode, localName: string, exported: string, isPromisified = false): void => {
    imported = true;
    named.set(localName, exported);
    if (isPromisified) promisified.add(localName);
    trackedDefNodes.add(node);
    if (node.id !== null && node.id !== undefined) trackedDefNodes.add(node.id);
  };

  const trackWrapperInitializer = (node: AstNode, init: AstNode, localName: string): boolean => {
    // Track `const exec = cp.exec`, `const exec = require("node:child_process").exec`, or `(await import(...)).exec`
    if (init.type === "MemberExpression") {
      const member = getMemberPropertyName(init);
      if (member !== undefined) {
        const objSrc = getDynamicImportOrRequireSource(init.object, customRequireNames);
        const objName = getIdentifierName(unwrapExpression(init.object));
        if ((objSrc !== undefined && matchesSource(objSrc)) || (objName !== undefined && namespaces.has(objName))) {
          trackIdentifierAlias(node, localName, member);
          return true;
        }
      }
    }

    // Track `const bound = cp.exec.bind(null)` / `const bound = exec.bind(undefined)`
    if (init.type === "CallExpression") {
      const bindCallee = unwrapExpression(init.callee);
      if (bindCallee?.type === "MemberExpression" && getMemberPropertyName(bindCallee) === "bind") {
        const resolved = resolveExprToExport(bindCallee.object);
        if (resolved !== undefined) {
          trackIdentifierAlias(node, localName, resolved);
          return true;
        }
      }
    }

    // Track `const execAsync = promisify(exec)` / `const gunzipAsync = util.promisify(zlib.gunzip)`
    const promisifiedTarget = unwrapPromisifyArg(init);
    if (promisifiedTarget !== undefined) {
      const resolved = resolveExprToExport(promisifiedTarget);
      if (resolved !== undefined) {
        trackIdentifierAlias(node, localName, resolved, true);
        return true;
      }
    }
    return false;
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
      const localName = node.id?.type === "Identifier" ? getIdentifierName(node.id) : undefined;
      if (existingNamed !== undefined && localName !== undefined) {
        trackIdentifierAlias(node, localName, existingNamed, promisified.has(initIdent));
        return;
      }
    }

    const localName = node.id?.type === "Identifier" ? getIdentifierName(node.id) : undefined;
    if (localName !== undefined) {
      trackWrapperInitializer(node, init, localName);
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

  const extractArrayArgs = (arrNode: AstNode | undefined, context?: RuleContext): readonly AstNode[] => {
    const resolved = context !== undefined ? resolveConstExpr(arrNode, context) : unwrapExpression(arrNode);
    if (resolved?.type !== "ArrayExpression") return [];
    const out: AstNode[] = [];
    for (const el of resolved.elements ?? []) {
      if (el !== null) out.push(el);
    }
    return out;
  };

  const resolveCall = (
    callNode: AstNode,
    context?: RuleContext,
  ): { readonly name: string; readonly args: readonly AstNode[] } | undefined => {
    const rawArgs = callNode.arguments ?? [];
    const callee = unwrapExpression(callNode.callee);
    if (callee === undefined) return undefined;

    // Handle `Reflect.apply(fn, thisArg, argsArray)`
    if (
      callee.type === "MemberExpression" &&
      isGlobalOrBareIdentifier(callee.object, "Reflect") &&
      getMemberPropertyName(callee) === "apply"
    ) {
      const targetName = resolveCallName(rawArgs[0], context);
      if (targetName === undefined) return undefined;
      return { name: targetName, args: extractArrayArgs(rawArgs[2], context) };
    }

    // Handle `fn.call(thisArg, ...args)` and `fn.apply(thisArg, argsArray)`
    if (callee.type === "MemberExpression") {
      const method = getMemberPropertyName(callee);
      if (method === "call") {
        const targetName = resolveCallName(callee.object, context);
        if (targetName !== undefined) {
          return { name: targetName, args: rawArgs.slice(1) };
        }
      } else if (method === "apply") {
        const targetName = resolveCallName(callee.object, context);
        if (targetName !== undefined) {
          return { name: targetName, args: extractArrayArgs(rawArgs[1], context) };
        }
      }
    }

    // Handle immediately invoked `fn.bind(thisArg, ...boundArgs)(...args)`
    if (callee.type === "CallExpression") {
      const innerCallee = unwrapExpression(callee.callee);
      if (innerCallee?.type === "MemberExpression" && getMemberPropertyName(innerCallee) === "bind") {
        const targetName = resolveCallName(innerCallee.object, context);
        if (targetName !== undefined) {
          const boundArgs = (callee.arguments ?? []).slice(1);
          return { name: targetName, args: [...boundArgs, ...rawArgs] };
        }
      }
    }

    const directName = resolveCallName(callee, context);
    if (directName === undefined) return undefined;
    return { name: directName, args: rawArgs };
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
    resolveCall,
    isPromisifiedCall,
  };
}

/** `https://app.example.com/` and `http://localhost:` end the name of the host. Without that, `….com.evil.com` starts so too. */
const WHOLE_START = /^https?:\/\/[^/:]+[/:]/;
/** `.example.com` and `://example.com`. `evil-example.com` ends in `example.com`. */
const WHOLE_END = /^(?:\.|.*:\/\/).+/;

/** `o.toLowerCase()` and `new URL(o).hostname` say as much about a site as `o`. */
const SAME_TEXT = /^(?:normalize|toLowerCase|toString|toUpperCase|trim|valueOf)$/;
const URL_PART = /^(?:host|hostname|href|origin)$/;

/** `o` for `o.trim()` and `new URL(o).hostname`, and for a `const` that holds one of them. */
function textInside(text: AstNode, context: RuleContext): AstNode | undefined {
  const variable = text.type === "Identifier" ? findVariable(text, context) : undefined;
  const { name, node: declared } = variable?.defs?.[0] ?? {};
  // `const { hostname } = new URL(o)`.
  const picked = declared?.id?.type === "ObjectPattern" ? (getPropertyName(name?.parent?.key) ?? "") : undefined;
  const made = picked === undefined ? resolveConstExpr(text, context) : undefined;
  const callee = made?.type === "CallExpression" ? unwrapExpression(made.callee) : undefined;
  if (SAME_TEXT.test(getMemberPropertyName(callee) ?? "")) return unwrapExpression(callee?.object);
  if (!URL_PART.test(picked ?? getMemberPropertyName(made) ?? "")) return undefined;
  const url = resolveConstExpr(picked === undefined ? made?.object : declared?.init, context);
  const isUrl = url?.type === "NewExpression" && getIdentifierName(url.callee) === "URL";
  return isUrl ? unwrapExpression(url.arguments?.[0]) : undefined;
}

/** A text, and what it is made of: `host`, and then `o`, for `const host = new URL(o).hostname`. `url` is in `url.host` too. */
function textsBehind(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const found = new Set<AstNode>();
  let text = unwrapExpression(node);
  // `const a = a.trim()` holds itself.
  while (text !== undefined && !found.has(text)) {
    found.add(text);
    const whole: AstNode | undefined = text.type === "MemberExpression" ? unwrapExpression(text.object) : undefined;
    text = textInside(text, context);
    if (text !== undefined && whole !== undefined) found.add(whole);
  }
  return [...found];
}

/** The origin that a text is made of: `o` for `new URL(o).hostname` and `o.trim().toLowerCase()`. */
export function originBehind(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  return textsBehind(node, context).at(-1);
}

/** Whether each way through a pattern starts at `^` and ends at `$`: the first one of `^https://a\.com|b\.com$` doesn't. */
function isWholePattern(pattern: string): boolean {
  const ways = [""];
  let depth = 0;
  let isInClass = false;
  for (const [part] of pattern.matchAll(/\\.|[^]/g)) {
    if (part === "[" || part === "]") isInClass = part === "[";
    if (!isInClass && (part === "(" || part === ")")) depth += part === "(" ? 1 : -1;
    if (part === "|" && depth === 0 && !isInClass) ways.push("");
    else ways.push(`${ways.pop() ?? ""}${part}`);
  }
  return ways.every((way) => /^\^[^]*(?<!\\)\$$/.test(way));
}

/**
 * Whether a question about an origin also has a yes for a site of someone else: `origin.includes("example.com")`,
 * `origin.startsWith("https://")` and a pattern with an open end. `ALLOWED.includes(origin)` asks a list.
 */
export function asksOriginLoosely(
  call: AstNode,
  isOrigin: (node: AstNode | null | undefined) => boolean,
  context: RuleContext,
): boolean {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee) ?? "";
  const [given] = call.arguments ?? [];
  if (given === undefined) return false;
  const pattern = method === "test" ? callee?.object : method === "match" ? given : undefined;
  const regex = resolveConstExpr(pattern, context)?.regex;
  if (regex !== undefined) return !isWholePattern(regex.pattern);
  if (!isOrigin(callee?.object)) return false;
  if (method === "includes" || method === "indexOf") return true;
  const text = resolveStaticString(given, context);
  if (text === undefined) return false;
  return (method === "startsWith" && !WHOLE_START.test(text)) || (method === "endsWith" && !WHOLE_END.test(text));
}

/** The value a one-expression function returns: `(o) => o`, or a body that is a single `return`. */
export function onlyReturnedValue(fn: AstNode): AstNode | undefined {
  const body = isAstNode(fn.body) ? unwrapExpression(fn.body) : undefined;
  if (body?.type !== "BlockStatement") return body;
  const statements = getBlockStatements(body);
  const only = statements.length === 1 ? statements[0] : undefined;
  return only?.type === "ReturnStatement" ? unwrapExpression(only.argument) : undefined;
}

/** Each value that a function returns, and not what a function inside it returns. */
export function returnedValues(fn: AstNode): readonly AstNode[] {
  if (!isAstNode(fn.body)) return [];
  if (fn.body.type !== "BlockStatement") return [fn.body];
  const returned: AstNode[] = [];
  walkAst(fn.body, (inner) => {
    if (inner.type === "ReturnStatement" && isAstNode(inner.argument)) returned.push(inner.argument);
    return !FUNCTION_TYPES.has(inner.type);
  });
  return returned;
}

/**
 * True for a CORS origin option that names no site: `"*"`, a list with `"*"`, a function that returns `true` or `"*"`,
 * or one that returns the origin it was given (`(o) => o`, `(o) => o || "*"`). A loose question on the way,
 * `if (o.endsWith("example.com")) return true`, names none either.
 */
export function allowsAnyOrigin(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  if (value?.type === "ArrayExpression") return (value.elements ?? []).some((el) => getStringValue(el) === "*");
  const fn = functionOf(node, context);
  if (fn === undefined) return getStringValue(value) === "*";
  const returned = returnedValues(fn).flatMap(eitherValue);
  const isOpen = (part: AstNode): boolean => part.type === "Literal" && (part.value === true || part.value === "*");
  if (returned.length > 0 && returned.every(isOpen)) return true;
  const [given] = fn.params ?? [];
  const uses = given === undefined ? [] : (findVariable(given, context)?.references ?? []);
  // Effect's `allowedOrigins: (o) => o.endsWith("example.com")` answers yes or no.
  const returnedLoosely = returnedValues(fn).flatMap(looseParts);
  if (returnedLoosely.length > 0 && !uses.some(({ identifier }) => isAskedBeside(identifier, returnedLoosely)))
    return true;
  const name = getIdentifierName(given);
  const isEchoed = name !== undefined && returned.some((part) => getIdentifierName(part) === name);
  // `(o) => { log(o); return o; }` sends back whatever comes in, and `ALLOWED.has(o) ? o : null` doesn't.
  const isAnswered = isEchoed || (returned.some(isOpen) && asksLoosely(fn));
  return isAnswered && !uses.some(({ identifier }) => isAsked(identifier));

  function asksLoosely(around: AstNode): boolean {
    let isFound = false;
    walkAst(around, (inner) => {
      isFound ||= inner.type === "CallExpression" && uses.some(({ identifier }) => isLoose(inner, identifier));
      return !isFound;
    });
    return isFound;
  }

  /** Whether a call asks about `value` in a way that another site passes too. */
  function isLoose(call: AstNode, value: AstNode): boolean {
    return asksOriginLoosely(call, (part) => textsBehind(part, context).includes(value), context);
  }

  function isAskedBeside(use: AstNode, parts: readonly AstNode[]): boolean {
    return !parts.some((part) => isInside(use, part)) && isAsked(use);
  }

  /**
   * The loose questions of an answer. With `a || b` one loose side opens it all, and with `a && b` a strict side beside
   * it closes it again.
   */
  function looseParts(node: AstNode | null | undefined): readonly AstNode[] {
    const part = resolveConstExpr(node, context);
    if (part?.type === "LogicalExpression") {
      const sides = [part.left, part.right].map((side) => ({ side, loose: looseParts(side) }));
      if (part.operator === "&&") return sides.flatMap(({ loose }) => loose);
      const isOpen = sides.some(
        ({ side, loose }) =>
          loose.length > 0 &&
          !uses.some(({ identifier }) => isInside(identifier, side) && isAskedBeside(identifier, loose)),
      );
      return isOpen ? [part] : [];
    }
    // `o.indexOf("example.com") !== -1`.
    const call = part?.type === "BinaryExpression" ? unwrapExpression(part.left) : part;
    const isAsking = call?.type === "CallExpression" && uses.some(({ identifier }) => isLoose(call, identifier));
    return part !== undefined && isAsking ? [part] : [];
  }

  /** `o ? o : "*"` and `if (!o)` say only that there is one, and `o.endsWith("example.com")` lets `evil-example.com` in. */
  function isAsked(use: AstNode): boolean {
    let place = use;
    while (place.parent != null && /^(?:Conditional|Logical|Unary)Expression$/.test(place.parent.type)) {
      place = place.parent;
    }
    const isPlain = /^(?:ArrowFunctionExpression|IfStatement|ReturnStatement)$/.test(place.parent?.type ?? "");
    return !isPlain && isDecidedOn(use, context, new Set(), isLoose);
  }
}

function isInside({ range: [at] }: AstNode, part: AstNode | null | undefined): boolean {
  return part != null && at >= part.range[0] && at < part.range[1];
}

/** What `a ? b : c`, `a || b` and `a ?? b` can be, each by itself. */
function eitherValue(node: AstNode | null | undefined): readonly AstNode[] {
  const value = unwrapExpression(node);
  if (value?.type === "ConditionalExpression") {
    return [isAstNode(value.consequent) ? value.consequent : undefined, value.alternate].flatMap(eitherValue);
  }
  if (value?.type === "LogicalExpression" && value.operator !== "&&") return eitherValue(value.left);
  return value === undefined ? [] : [value];
}

/** The call of Hono 5's `defineHandler` that a handler is given to, and the schemas in it: `defineHandler({ json })(run)`. */
export function definedHandler(
  fn: AstNode | null | undefined,
  context: RuleContext,
): { readonly options: AstNode | undefined } | undefined {
  const call = fn?.parent;
  if (fn == null || call?.type !== "CallExpression" || call.arguments?.includes(fn) !== true) return undefined;
  const callee = unwrapExpression(call.callee);
  const maker = callee?.type === "CallExpression" ? callee : call;
  const { from, name } = importedName(maker.callee, context) ?? {};
  if (from !== "hono/handler" || name !== "defineHandler") return undefined;
  return { options: maker === call ? undefined : resolveConstExpr(maker.arguments?.[0], context) };
}

export const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  "ArrowFunctionExpression",
  "FunctionDeclaration",
  "FunctionExpression",
]);

/** True when the statements open with a `"use server"` directive (a directive prologue holds only string statements). */
export function hasUseServerDirective(statements: readonly AstNode[]): boolean {
  for (const statement of statements) {
    const expression = statement.type === "ExpressionStatement" ? statement.expression : undefined;
    if (expression?.type !== "Literal" || typeof expression.value !== "string") return false;
    if (expression.value === "use server") return true;
  }
  return false;
}

/** The nearest node around this one, itself included, that `matches`. */
export function closest(node: AstNode | null | undefined, matches: (node: AstNode) => boolean): AstNode | undefined {
  let current = node;
  while (current !== null && current !== undefined && !matches(current)) current = current.parent;
  return current ?? undefined;
}

/** The function around a node, or undefined at module scope. */
export function enclosingFunction(node: AstNode | null | undefined): AstNode | undefined {
  let current = node?.parent;
  while (current !== null && current !== undefined && !FUNCTION_TYPES.has(current.type)) current = current.parent;
  return current ?? undefined;
}

/**
 * True when the type claims nothing that a check has yet to show: `unknown`, `{ version?: unknown }`,
 * `Record<string, unknown>` and `unknown[]`. The compiler makes the code check before it reads. An optional field and
 * `Partial<Settings>` admit that a field may be gone, which is enough for the program's own old file (`isSent` false).
 */
export function claimsNothing(type: AstNode | null | undefined, isSent: boolean): boolean {
  switch (type?.type) {
    case "TSNullKeyword":
    case "TSUndefinedKeyword":
    case "TSUnknownKeyword":
      return true;
    case "TSArrayType":
      return claimsNothing(type.elementType, isSent);
    case "TSTypeOperator":
      return claimsNothing(type.typeAnnotation, isSent);
    case "TSUnionType":
      return (type.types ?? []).every((part) => claimsNothing(part, isSent));
    case "TSTypeLiteral":
      return (type.members ?? []).every(
        (member) =>
          (member.optional === true && !isSent) || claimsNothing(member.typeAnnotation?.typeAnnotation, isSent),
      );
    case "TSTypeReference": {
      const name = getIdentifierName(type.typeName);
      const args = type.typeArguments?.params ?? [];
      return (name === "Partial" && !isSent) || (name === "Record" && claimsNothing(args[1], isSent));
    }
    default:
      return false;
  }
}

/** A file that `tsc` and the type-aware rules read. They read no JavaScript and no script in a component or a page. */
export function isTypeChecked(filename: string): boolean {
  return /\.[cm]?tsx?$/.test(filename);
}

/**
 * Handlers that hand each module name of a file to `check`, in every way to write an import: `import`, `export … from`,
 * `import()`, `require()`, `import x = require()` and the type `import("pg").Pool`.
 */
export function onModuleNames(
  context: RuleContext,
  check: (node: AstNode, specifier: string | undefined) => void,
): RuleVisitor {
  const fromSource = (node: AstNode): void => check(node, resolveStaticString(node.source, context));
  return {
    ImportDeclaration: fromSource,
    ExportNamedDeclaration: fromSource,
    ExportAllDeclaration: fromSource,
    ImportExpression: fromSource,
    TSImportType: fromSource,
    TSExternalModuleReference(node) {
      check(node, getStringValue(node.expression));
    },
    CallExpression(node) {
      if (getIdentifierName(unwrapExpression(node.callee)) !== "require") return;
      check(node, resolveStaticString(node.arguments?.[0], context));
    },
  };
}
