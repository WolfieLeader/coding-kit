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
  // Empty `new Set()` / `new Map()` at module scope has no static entries and only exists to be mutated.
  const firstArg = init.arguments?.[0];
  if (firstArg === undefined) return false;

  // Exported collections can be mutated by importers outside this file.
  const decl = declarator.parent;
  if (decl?.parent?.type === "ExportNamedDeclaration") return false;

  // If the runtime supports scope analysis, confirm no reference calls add/set/delete/clear.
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

export const noModuleState: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow mutable module-scope state that can leak across requests in serverless, SSR, and service runtimes.",
    },
    messages: {
      topLevelLet:
        "Avoid module-scope '{{kind}}' declaration '{{name}}', which leaks mutable state across requests; pass state via parameters, request context, or an Effect Ref/Layer.",
      mutableCollection:
        "Avoid module-scope mutable {{collection}} '{{name}}', which leaks state across requests; create it per request/instance or manage it via a service/Layer.",
      mutableLiteral:
        "Avoid empty mutable module-scope literal for '{{name}}', which is typically mutated across requests; freeze with Object.freeze(...), mark 'as const', or move state into request scope.",
    },
    schema: [],
  },
  create(context) {
    return {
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
            const ctor = getIdentifierName(unwrapExpression(init.callee));
            if (ctor !== undefined && MUTABLE_COLLECTIONS.has(ctor)) {
              if (!isReadonlyLookupCollection(declarator, init, context)) {
                context.report({
                  node: declarator,
                  messageId: "mutableCollection",
                  data: { collection: ctor, name },
                });
              }
            }
            continue;
          }

          if (init.type === "ArrayExpression" && (init.elements?.length ?? 0) === 0) {
            context.report({
              node: declarator,
              messageId: "mutableLiteral",
              data: { name },
            });
            continue;
          }

          if (init.type === "ObjectExpression" && (init.properties?.length ?? 0) === 0) {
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
