import {
  getIdentifierName,
  getMemberPropertyName,
  isAsConstExpression,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const MUTABLE_COLLECTIONS = new Set(["Map", "Set", "WeakMap", "WeakSet"]);
const COLLECTION_MUTATORS = new Set(["add", "set", "delete", "clear"]);
const GLOBAL_OBJECTS = new Set(["globalThis", "global", "window", "self"]);

const DEFAULT_ALLOWED_CLASSES = [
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

interface NoModuleStateOptions {
  readonly allowedClasses?: readonly string[];
  readonly flagClassInstances?: boolean;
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
        "Disallow mutable module-scope state, globalThis writes, and stateful top-level class instances that can leak across requests.",
    },
    messages: {
      topLevelLet:
        "Avoid module-scope '{{kind}}' declaration '{{name}}', which leaks mutable state across requests; pass state via parameters, request context, or an Effect Ref/Layer.",
      mutableCollection:
        "Avoid module-scope mutable {{collection}} '{{name}}', which leaks state across requests; create it per request/instance or manage it via a service/Layer.",
      mutableLiteral:
        "Avoid empty mutable module-scope literal for '{{name}}', which is typically mutated across requests; freeze with Object.freeze(...), mark 'as const', or move state into request scope.",
      mutableInstance:
        "Avoid top-level mutable class instance `new {{className}}(...)` for '{{name}}'; build stateful clients/services inside a Layer or request handler.",
      globalWrite:
        "Avoid mutating `{{global}}` at runtime, which leaks state across requests and tests; pass dependencies via parameters or an Effect Layer.",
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
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoModuleStateOptions;
    const allowedClasses = new Set<string>([...DEFAULT_ALLOWED_CLASSES, ...(options.allowedClasses ?? [])]);
    const flagClassInstances = options.flagClassInstances !== false;

    return {
      AssignmentExpression(node) {
        const globalName = writesGlobalObject(node.left);
        if (globalName !== undefined) {
          context.report({ node, messageId: "globalWrite", data: { global: globalName } });
        }
      },
      VariableDeclaration(node) {
        if (!isModuleScopeDeclaration(node)) return;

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
            if (flagClassInstances && callee !== undefined) {
              const className = context.sourceCode.getText(callee);
              if (!allowedClasses.has(className)) {
                context.report({
                  node: declarator,
                  messageId: "mutableInstance",
                  data: { className, name },
                });
              }
            }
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
