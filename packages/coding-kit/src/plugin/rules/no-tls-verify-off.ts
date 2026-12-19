import {
  type AstNode,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

function isDisablingTlsEnvValue(node: AstNode | null | undefined): boolean {
  const val = unwrapExpression(node);
  if (val === undefined) return false;
  if (val.type === "Literal") {
    if (val.value === 0 || val.value === false || val.value === null) return true;
    if (typeof val.value === "string") {
      // Only "1" enables TLS verification in Node; "0" or empty disables it.
      return val.value === "0" || val.value === "";
    }
    return false;
  }
  const str = getStringValue(val);
  if (str !== undefined) {
    return str === "0" || str === "";
  }
  return isUndefinedNode(val);
}

function isNoopServerIdentityCheck(node: AstNode | null | undefined): boolean {
  const fn = unwrapExpression(node);
  if (fn === undefined) return false;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  const body = fn.body;
  if (body === null || body === undefined) return false;

  // Arrow expression body: `() => undefined` or `() => null`
  if ("type" in body && body.type !== "BlockStatement") {
    return isUndefinedNode(body) || (body.type === "Literal" && body.value === null);
  }

  // Block body: `() => {}`, `() => { return; }`, `() => { return undefined; }`, `() => { return null; }`
  if ("type" in body && body.type === "BlockStatement") {
    const stmts = getBlockStatements(body);
    if (stmts.length === 0) return true;
    if (stmts.length === 1 && stmts[0]?.type === "ReturnStatement") {
      const arg = stmts[0].argument;
      if (arg === null || arg === undefined) return true;
      return (
        isUndefinedNode(arg) || (unwrapExpression(arg)?.type === "Literal" && unwrapExpression(arg)?.value === null)
      );
    }
  }

  return false;
}

export const noTlsVerifyOff: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow disabling TLS certificate or hostname verification via rejectUnauthorized: false, NODE_TLS_REJECT_UNAUTHORIZED='0', or no-op checkServerIdentity.",
      recommended: true,
    },
    schema: [],
    messages: {
      rejectUnauthorizedFalse:
        "Never disable TLS certificate verification with `rejectUnauthorized: false`. Provide the trusted CA certificate instead.",
      tlsEnvDisabled:
        "Never disable TLS certificate verification via `process.env.NODE_TLS_REJECT_UNAUTHORIZED`. Configure `NODE_EXTRA_CA_CERTS` instead.",
      noopServerIdentity:
        "No-op `checkServerIdentity` silently disables TLS hostname verification. Remove it or perform explicit pin/hostname validation.",
    },
  },
  create(context) {
    return {
      Property(node) {
        const keyName = getPropertyName(node.key, Boolean(node.computed));
        const val = isAstNode(node.value) ? unwrapExpression(node.value) : undefined;
        if (keyName === "rejectUnauthorized" && val?.type === "Literal" && val.value === false) {
          context.report({ node, messageId: "rejectUnauthorizedFalse" });
          return;
        }
        if (keyName === "checkServerIdentity" && isNoopServerIdentityCheck(val)) {
          context.report({ node, messageId: "noopServerIdentity" });
        }
      },
      AssignmentExpression(node) {
        const left = unwrapExpression(node.left);
        if (left?.type !== "MemberExpression") return;
        if (getMemberPropertyName(left) !== "NODE_TLS_REJECT_UNAUTHORIZED") return;
        const obj = unwrapExpression(left.object);
        if (obj?.type !== "MemberExpression") return;
        if (getIdentifierName(unwrapExpression(obj.object)) !== "process") return;
        if (getMemberPropertyName(obj) !== "env") return;

        if (isDisablingTlsEnvValue(node.right)) {
          context.report({ node, messageId: "tlsEnvDisabled" });
        }
      },
    };
  },
};
