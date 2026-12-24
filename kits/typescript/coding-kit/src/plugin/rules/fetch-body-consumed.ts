import {
  asNodeList,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isClientStatement,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  answersRequests,
} from "../ast.ts";

const READS_BODY = new Set(["arrayBuffer", "blob", "body", "bytes", "formData", "json", "text"]);
const HEAD_ONLY = new Set(["headers", "ok", "redirected", "status", "statusText", "type", "url"]);

function hasHeadMethodOption(context: RuleContext, init: AstNode | undefined): boolean {
  const options = resolveConstExpr(init, context);
  if (options === undefined) return false;
  const method = getObjectProperty(options, "method")?.value;
  return isAstNode(method) && getStringValue(resolveConstExpr(method, context))?.toUpperCase() === "HEAD";
}

function isHeadRequest(context: RuleContext, call: AstNode): boolean {
  if (hasHeadMethodOption(context, call.arguments?.[1])) return true;
  const firstArg = resolveConstExpr(call.arguments?.[0], context);
  if (firstArg?.type === "NewExpression" && isGlobalOrBareIdentifier(firstArg.callee, "Request")) {
    return hasHeadMethodOption(context, firstArg.arguments?.[1]);
  }
  return false;
}

function isBodyFetch(context: RuleContext, node: AstNode | null | undefined): boolean {
  const call = unwrapExpression(node);
  if (call?.type !== "CallExpression") return false;
  if (!isGlobalOrBareIdentifier(call.callee, "fetch")) return false;
  const callee = unwrapExpression(call.callee);
  if (callee?.type === "Identifier" && isShadowedIdentifier(context, callee, "fetch")) {
    return false;
  }
  return !isHeadRequest(context, call);
}

function readsOnlyHead(reference: AstNode): boolean {
  const parent = reference.parent;
  return (
    parent?.type === "MemberExpression" &&
    parent.object === reference &&
    HEAD_ONLY.has(getMemberPropertyName(parent) ?? "")
  );
}

export const fetchBodyConsumed: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require consuming or cancelling the body of every awaited `fetch` response so the underlying connection returns to the pool immediately.",
    },
    messages: {
      unread:
        "This `fetch` response body is never consumed or cancelled, holding the connection open until GC. Read it (`await res.json()`), cancel it (`await res.body?.cancel()`), or send a `HEAD` request.",
    },
    schema: [],
  },
  create(context) {
    let inPage = false;
    const needsNoRead = (node: AstNode | null | undefined): boolean => inPage || !isBodyFetch(context, node);
    return {
      // A browser reads the body to its end by itself, and has no pool that runs dry.
      Program(node) {
        inPage = !answersRequests(node) && asNodeList(node.body).some((statement) => isClientStatement(statement));
      },
      ExpressionStatement(node) {
        let expression = unwrapExpression(node.expression);
        if (expression?.type === "UnaryExpression" && expression.operator === "void") {
          expression = unwrapExpression(expression.argument);
        }
        if (expression?.type === "AwaitExpression" && !needsNoRead(expression.argument)) {
          context.report({ node, messageId: "unread" });
        }
      },
      MemberExpression(node) {
        const obj = unwrapExpression(node.object);
        if (obj?.type !== "AwaitExpression" || needsNoRead(obj.argument)) return;
        const prop = getMemberPropertyName(node);
        if (prop !== undefined && HEAD_ONLY.has(prop)) {
          context.report({ node, messageId: "unread" });
        }
      },
      VariableDeclarator(node) {
        const init = unwrapExpression(node.init);
        if (init?.type !== "AwaitExpression" || needsNoRead(init.argument)) return;
        const id = node.id;
        if (id?.type === "ObjectPattern") {
          const takesBody = (id.properties ?? []).some(
            (property) =>
              property.type === "RestElement" ||
              READS_BODY.has(getPropertyName(property.key, Boolean(property.computed)) ?? ""),
          );
          if (!takesBody) context.report({ node, messageId: "unread" });
          return;
        }
        if (id?.type !== "Identifier") return;
        const references = (context.sourceCode.getDeclaredVariables?.(node) ?? []).flatMap(
          (variable) => variable.references,
        );
        if (
          references.filter((reference) => !reference.init).every((reference) => readsOnlyHead(reference.identifier))
        ) {
          context.report({ node, messageId: "unread" });
        }
      },
    };
  },
};
