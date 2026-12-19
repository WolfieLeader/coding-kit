import {
  getIdentifierName,
  getMemberPropertyName,
  isGlobalOrBareIdentifier,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

function isRegExpEscapeCall(node: AstNode): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  return (
    callee?.type === "MemberExpression" &&
    isGlobalOrBareIdentifier(callee.object, "RegExp") &&
    getMemberPropertyName(callee) === "escape"
  );
}

function isStaticRegExpSource(node: AstNode | undefined, staticConsts: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isStaticString(target)) return true;
  if (target.type === "Literal" && target.value instanceof RegExp) return true;
  if (isRegExpEscapeCall(target)) return true;
  if (target.type === "Identifier") {
    const name = getIdentifierName(target);
    return name !== undefined && staticConsts.has(name);
  }
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return (
      isStaticRegExpSource(target.left ?? undefined, staticConsts) &&
      isStaticRegExpSource(target.right ?? undefined, staticConsts)
    );
  }
  if (target.type === "TemplateLiteral") {
    return (target.expressions ?? []).every((expr) => isStaticRegExpSource(expr, staticConsts));
  }
  return false;
}

export const noDynamicRegexp: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow constructing RegExp from non-static expressions to prevent ReDoS and regex injection.",
    },
    messages: {
      dynamic:
        "Dynamic RegExp construction can trigger ReDoS or regex injection; use a static regex literal (/.../), `RegExp.escape(...)`, a static const pattern, or an exact string check instead.",
    },
    schema: [],
  },
  create(context) {
    const staticConsts = new Set<string>();

    const check = (node: AstNode): void => {
      if (!isGlobalOrBareIdentifier(node.callee, "RegExp")) return;
      const firstArg = node.arguments?.[0];
      if (firstArg === undefined) return;
      if (!isStaticRegExpSource(firstArg, staticConsts)) {
        context.report({ node, messageId: "dynamic" });
      }
    };

    return {
      VariableDeclarator(node) {
        const decl = node.parent;
        if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") return;
        const name = getIdentifierName(node.id);
        if (
          name !== undefined &&
          node.init !== null &&
          node.init !== undefined &&
          isStaticRegExpSource(node.init, staticConsts)
        ) {
          staticConsts.add(name);
        }
      },
      NewExpression: check,
      CallExpression: check,
    };
  },
};
