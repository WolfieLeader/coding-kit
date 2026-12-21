import {
  asNodeList,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAsConstExpression,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const MUTABLE_COLLECTIONS = new Set(["Map", "Set", "WeakMap", "WeakSet"]);
const COLLECTION_MUTATORS = new Set(["add", "set", "delete", "clear"]);
const GLOBAL_OBJECTS = new Set(["globalThis", "global", "window", "self"]);

const DEFAULT_ALLOWED_CLASSES = [
  // Keeps state per request, and only one shared instance can do that.
  "AsyncLocalStorage",
  "Hono",
  "OpenAPIHono",
  "TextEncoder",
  "TextDecoder",
  "RegExp",
  "URL",
  "URLSearchParams",
  "Error",
  "TypeError",
  "RangeError",
  "Intl.DateTimeFormat",
  "Intl.NumberFormat",
  "Intl.Collator",
  "Intl.PluralRules",
  "Intl.RelativeTimeFormat",
  "Intl.Segmenter",
  "Intl.ListFormat",
] as const;

const TYPED_ARRAY = /^(?:Big)?(?:Uint|Int|Float)\d+(?:Clamped)?Array$/;

/** `new Date("2026-01-01")` and `new Uint8Array([1, 2])` hold a fixed value; `new Date()` and a buffer do not. */
function isFixedValue(className: string, init: AstNode): boolean {
  const firstArg = unwrapExpression(init.arguments?.[0]);
  if (firstArg === undefined) return false;
  return className === "Date" || (TYPED_ARRAY.test(className) && firstArg.type === "ArrayExpression");
}

const POSTGRES_POOL = ["createPool", "connect"];
const REDIS_FACTORIES = new Set([
  "createClient",
  "createClientPool",
  "createCluster",
  "createSentinel",
  "createMultiDbClient",
  "createMultiDbClientPool",
  "createMultiDbCluster",
  "createMultiDbSentinel",
]);

/**
 * Factories that open a TCP socket or a WebSocket, by module, from each package's exports (drizzle-orm 1.0.0-rc.6,
 * postgres 4.3.0, mysql2 3.27.0, redis 6.4.0). `default` is a default import called directly. On Workers, a socket
 * belongs to the request that opened it: "TCP sockets cannot be created in global scope and shared across requests".
 * On workerd a module-scope Drizzle `neon-ws` pool fails the 2nd request with "Cannot perform I/O on behalf of a
 * different request". Neon's own `new Pool()` and `new Client()` are class instances, reported as such.
 */
const SOCKET_FACTORIES: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ["drizzle-orm/postgres", new Set(["drizzle", ...POSTGRES_POOL])],
  ["drizzle-orm/postgres/cf", new Set(["drizzle", ...POSTGRES_POOL])],
  ["drizzle-orm/postgres/client", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/cf", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/core", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/node", new Set(POSTGRES_POOL)],
  ["drizzle-orm/postgres/client/neon-ws", new Set(POSTGRES_POOL)],
  ["drizzle-orm/node-postgres", new Set(["drizzle"])],
  ["drizzle-orm/postgres-js", new Set(["drizzle"])],
  ["drizzle-orm/mysql2", new Set(["drizzle"])],
  ["postgres", new Set(["default"])],
  ["mysql2", new Set(["createConnection", "connect", "createPool", "createPoolCluster"])],
  ["mysql2/promise", new Set(["createConnection", "createPool", "createPoolCluster"])],
  ["redis", REDIS_FACTORIES],
  ["@redis/client", REDIS_FACTORIES],
]);

const NESTED_SCOPES = new Set(["ArrowFunctionExpression", "FunctionExpression", "ClassExpression"]);

interface NoModuleStateOptions {
  readonly allowedClasses?: readonly string[];
  readonly flagClassInstances?: boolean;
  readonly socketClients?: boolean;
}

interface SocketImports {
  // Local callee name -> the name to report.
  readonly direct: Map<string, string>;
  // Namespace import -> its socket factories.
  readonly namespaces: Map<string, ReadonlySet<string>>;
}

function collectSocketImports(program: AstNode, out: SocketImports): void {
  for (const statement of asNodeList(program.body)) {
    if (statement.type !== "ImportDeclaration") continue;
    const src = getStringValue(statement.source);
    const factories = src === undefined ? undefined : SOCKET_FACTORIES.get(src);
    if (src === undefined || factories === undefined) continue;
    for (const spec of statement.specifiers ?? []) {
      const local = getIdentifierName(spec.local);
      if (local === undefined) continue;
      // A default import of a CommonJS module (`import mysql from "mysql2/promise"`) is its namespace.
      const callableDefault = spec.type === "ImportDefaultSpecifier" && factories.has("default");
      if (spec.type === "ImportNamespaceSpecifier" || (spec.type === "ImportDefaultSpecifier" && !callableDefault)) {
        out.namespaces.set(local, factories);
        continue;
      }
      const imported = callableDefault ? "default" : getPropertyName(spec.imported);
      if (imported !== undefined && factories.has(imported)) {
        out.direct.set(local, imported === "default" ? src : imported);
      }
    }
  }
}

function socketFactoryName(call: AstNode, imports: SocketImports): string | undefined {
  const callee = unwrapExpression(call.callee);
  if (callee?.type === "Identifier") return imports.direct.get(getIdentifierName(callee) ?? "");
  if (callee?.type !== "MemberExpression") return undefined;
  const factories = imports.namespaces.get(getIdentifierName(unwrapExpression(callee.object)) ?? "");
  const name = getMemberPropertyName(callee);
  return name !== undefined && factories?.has(name) === true ? name : undefined;
}

const READONLY_TYPE_NAMES = new Set(["ReadonlySet", "ReadonlyMap", "ReadonlyArray", "Readonly"]);

function hasReadonlyTypeAnnotation(id: AstNode | null | undefined): boolean {
  if (id === null || id === undefined) return false;
  const ann = (id as AstNode & { readonly typeAnnotation?: AstNode | null }).typeAnnotation;
  if (ann?.type !== "TSTypeAnnotation") return false;
  const inner = (ann as AstNode & { readonly typeAnnotation?: AstNode | null }).typeAnnotation;
  if (inner === null || inner === undefined) return false;
  if (inner.type === "TSTypeOperator" && (inner as AstNode & { readonly operator?: string }).operator === "readonly") {
    return true;
  }
  if (inner.type === "TSTypeReference") {
    const name = getIdentifierName((inner as AstNode & { readonly typeName?: AstNode | null }).typeName);
    if (name !== undefined && READONLY_TYPE_NAMES.has(name)) {
      return true;
    }
  }
  return false;
}

function isReadonlyLookupCollection(
  declarator: AstNode,
  init: AstNode,
  context: {
    readonly sourceCode: {
      getDeclaredVariables?: (
        node: AstNode,
      ) => readonly { readonly references: readonly { readonly identifier: AstNode; readonly init?: boolean }[] }[];
    };
  },
): boolean {
  const firstArg = init.arguments?.[0];
  if (firstArg === undefined) return false;

  if (hasReadonlyTypeAnnotation(declarator.id)) {
    return true;
  }

  const decl = declarator.parent;
  if (decl?.parent?.type === "ExportNamedDeclaration") return false;

  if (typeof context.sourceCode.getDeclaredVariables === "function") {
    const vars = context.sourceCode.getDeclaredVariables(declarator);
    for (const v of vars) {
      for (const ref of v.references) {
        if (ref.init) continue;
        const parent = ref.identifier.parent;
        if (parent?.type === "MemberExpression" && parent.object === ref.identifier) {
          const prop = getMemberPropertyName(parent);
          if (prop !== undefined && COLLECTION_MUTATORS.has(prop)) {
            return false;
          }
        }
      }
    }
    return true;
  }

  return false;
}

function isModuleScopeDeclaration(node: AstNode): boolean {
  const parent = node.parent;
  if (parent === null || parent === undefined) return false;
  if (parent.type === "Program") return true;
  return parent.type === "ExportNamedDeclaration" && parent.parent?.type === "Program";
}

function isObjectFreezeCall(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  return (
    callee?.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(callee.object)) === "Object" &&
    getMemberPropertyName(callee) === "freeze"
  );
}

function isExplicitlyImmutable(node: AstNode | null | undefined): boolean {
  let current = node ?? undefined;
  while (current !== undefined) {
    if (isAsConstExpression(current) || isObjectFreezeCall(current)) {
      return true;
    }
    if (
      current.type === "TSSatisfiesExpression" ||
      current.type === "TSAsExpression" ||
      current.type === "TSNonNullExpression" ||
      current.type === "ParenthesizedExpression"
    ) {
      current = current.expression ?? undefined;
      continue;
    }
    break;
  }
  return false;
}

function declaratorLabel(
  id: AstNode | null | undefined,
  sourceCode: { readonly getText: (n?: AstNode) => string },
): string {
  const name = getIdentifierName(id);
  if (name !== undefined) return name;
  return id !== null && id !== undefined ? sourceCode.getText(id) : "<binding>";
}

function writesGlobalObject(left: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(left);
  if (target?.type !== "MemberExpression") return undefined;
  let obj = unwrapExpression(target.object);
  while (obj?.type === "MemberExpression") {
    obj = unwrapExpression(obj.object);
  }
  const root = getIdentifierName(obj);
  return root !== undefined && GLOBAL_OBJECTS.has(root) ? root : undefined;
}

export const noModuleState: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow mutable module-scope state, globalThis writes, and stateful top-level class instances that can leak across requests, and (with `socketClients`, on Workers) socket-backed database and Redis clients made at module scope.",
    },
    messages: {
      topLevelLet:
        "Avoid module-scope '{{kind}}' declaration '{{name}}', which leaks mutable state across requests; pass state via parameters, request context, or an Effect Ref/Layer.",
      mutableCollection:
        "Avoid module-scope mutable {{collection}} '{{name}}', which leaks state across requests; create it per request or in a service/Layer, or type a fixed lookup as `ReadonlySet` or `ReadonlyMap`.",
      mutableLiteral:
        "Avoid empty mutable module-scope literal for '{{name}}', which is typically mutated across requests; freeze with Object.freeze(...), mark 'as const', or move state into request scope.",
      mutableInstance:
        "Avoid top-level mutable class instance `new {{className}}(...)` for '{{name}}'; build stateful clients/services inside a Layer or request handler.",
      globalWrite:
        "Avoid mutating `{{global}}` at runtime, which leaks state across requests and tests; pass dependencies via parameters or an Effect Layer.",
      socketClient:
        '`{{name}}(...)` at module scope opens a socket that Cloudflare Workers ties to the first request; the next request fails with "Cannot perform I/O on behalf of a different request". Create the client inside the handler (or a Durable Object) and close it with `ctx.waitUntil(...)`.',
    },
    schema: [
      {
        type: "object",
        properties: {
          allowedClasses: {
            type: "array",
            items: { type: "string" },
          },
          flagClassInstances: {
            type: "boolean",
          },
          socketClients: {
            type: "boolean",
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    // A tla-ts model declares its state as top-level `let`s; `tla` checks it and no program runs it.
    if (context.filename?.endsWith(".tla.ts") === true) return {};
    const options = (context.options?.[0] ?? {}) as NoModuleStateOptions;
    const allowedClasses = new Set<string>([...DEFAULT_ALLOWED_CLASSES, ...(options.allowedClasses ?? [])]);
    const flagClassInstances = options.flagClassInstances !== false;
    const sockets: SocketImports = { direct: new Map(), namespaces: new Map() };

    const checkInstance = (declarator: AstNode, init: AstNode, name: string): void => {
      const callee = unwrapExpression(init.callee);
      if (!flagClassInstances || callee === undefined) return;
      const className = context.sourceCode.getText(callee);
      if (allowedClasses.has(className) || isFixedValue(className, init)) return;
      context.report({ node: declarator, messageId: "mutableInstance", data: { className, name } });
    };

    const reportSocketClients = (declaration: AstNode): void => {
      if (sockets.direct.size === 0 && sockets.namespaces.size === 0) return;
      walkAst(declaration, (node) => {
        if (NESTED_SCOPES.has(node.type)) return false;
        const name = node.type === "CallExpression" ? socketFactoryName(node, sockets) : undefined;
        if (name !== undefined) {
          context.report({ node, messageId: "socketClient", data: { name } });
        }
        return undefined;
      });
    };

    return {
      Program(node) {
        if (options.socketClients === true) collectSocketImports(node, sockets);
      },
      AssignmentExpression(node) {
        const globalName = writesGlobalObject(node.left);
        if (globalName !== undefined) {
          context.report({ node, messageId: "globalWrite", data: { global: globalName } });
        }
      },
      VariableDeclaration(node) {
        if (!isModuleScopeDeclaration(node)) return;
        reportSocketClients(node);

        if (node.kind === "let" || node.kind === "var") {
          for (const declarator of node.declarations ?? []) {
            context.report({
              node: declarator,
              messageId: "topLevelLet",
              data: {
                kind: node.kind,
                name: declaratorLabel(declarator.id, context.sourceCode),
              },
            });
          }
          return;
        }

        if (node.kind !== "const") return;

        for (const declarator of node.declarations ?? []) {
          const rawInit = declarator.init;
          if (rawInit === null || rawInit === undefined) continue;
          if (isExplicitlyImmutable(rawInit)) continue;

          const init = unwrapExpression(rawInit);
          if (init === undefined) continue;

          const name = declaratorLabel(declarator.id, context.sourceCode);

          if (init.type === "NewExpression") {
            const callee = unwrapExpression(init.callee);
            const ctor = getIdentifierName(callee);
            if (ctor !== undefined && MUTABLE_COLLECTIONS.has(ctor)) {
              if (!isReadonlyLookupCollection(declarator, init, context)) {
                context.report({
                  node: declarator,
                  messageId: "mutableCollection",
                  data: { collection: ctor, name },
                });
              }
              continue;
            }
            checkInstance(declarator, init, name);
            continue;
          }

          if (init.type === "ArrayExpression" && (init.elements?.length ?? 0) === 0) {
            if (hasReadonlyTypeAnnotation(declarator.id)) continue;
            context.report({
              node: declarator,
              messageId: "mutableLiteral",
              data: { name },
            });
            continue;
          }

          if (init.type === "ObjectExpression" && (init.properties?.length ?? 0) === 0) {
            if (hasReadonlyTypeAnnotation(declarator.id)) continue;
            context.report({
              node: declarator,
              messageId: "mutableLiteral",
              data: { name },
            });
          }
        }
      },
    };
  },
};
