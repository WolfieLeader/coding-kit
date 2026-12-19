import { type AstNode, getIdentifierName, getMemberPropertyName, type RuleModule, unwrapExpression } from "../ast.ts";

const COLLECTION_CONSTRUCTORS = new Set(["Set", "Map", "WeakSet", "WeakMap"]);

const WRITE_ONLY_METHODS = new Set([
  "push",
  "unshift",
  "add",
  "set",
  "delete",
  "clear",
  "splice",
  "sort",
  "reverse",
  "fill",
]);

function isLocalCollectionInit(node: AstNode | null | undefined): boolean {
  const init = unwrapExpression(node);
  if (init === undefined) return false;
  if (init.type === "ArrayExpression") return true;
  if (init.type === "NewExpression") {
    const name = getIdentifierName(unwrapExpression(init.callee));
    return name !== undefined && COLLECTION_CONSTRUCTORS.has(name);
  }
  return false;
}

function isPureMutatorStatement(identifier: AstNode): boolean {
  const member = identifier.parent;
  if (member?.type !== "MemberExpression" || member.object !== identifier) return false;
  const method = getMemberPropertyName(member);
  if (method === undefined || !WRITE_ONLY_METHODS.has(method)) return false;
  const call = member.parent;
  if (call?.type !== "CallExpression" || call.callee !== member) return false;
  return call.parent?.type === "ExpressionStatement";
}

function isModuleScopedDeclarator(declarator: AstNode): boolean {
  const decl = declarator.parent;
  if (decl?.parent?.type === "Program") return true;
  return decl?.parent?.type === "ExportNamedDeclaration";
}

export const noWriteOnlyCollection: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow local arrays, Sets, or Maps that are populated with mutating calls but never read, returned, or passed anywhere.",
      recommended: true,
    },
    schema: [],
    messages: {
      writeOnlyCollection:
        "Local collection `{{name}}` is mutated but never read, returned, or passed anywhere. Return it, inspect it, or remove dead writes.",
    },
  },
  create(context) {
    return {
      VariableDeclarator(node) {
        if (isModuleScopedDeclarator(node)) return;
        if (node.id?.type !== "Identifier") return;
        const name = getIdentifierName(node.id);
        if (name === undefined || name.startsWith("_")) return;
        if (!isLocalCollectionInit(node.init)) return;
        if (typeof context.sourceCode.getDeclaredVariables !== "function") return;

        const vars = context.sourceCode.getDeclaredVariables(node);
        const variable = vars.find((v) => v.name === name);
        if (variable === undefined) return;

        const usages = variable.references.filter((ref) => !ref.init);
        if (usages.length === 0) return;

        if (usages.every((ref) => isPureMutatorStatement(ref.identifier))) {
          context.report({
            node: node.id,
            messageId: "writeOnlyCollection",
            data: { name },
          });
        }
      },
    };
  },
};
