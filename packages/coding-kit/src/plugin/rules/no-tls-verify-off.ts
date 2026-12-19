import {
  type AstNode,
  createModuleImportTracker,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  resolveConstExpr,
  resolveStaticBoolean,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const PROCESS_SPECIFIERS = new Set(["node:process", "process"]);

function isFalsyRejectUnauthorized(node: AstNode | null | undefined, context: RuleContext): boolean {
  if (resolveStaticBoolean(node, context) === false) return true;
  const val = resolveConstExpr(node, context);
  return val?.type === "Literal" && val.value === 0;
}

function isDisablingTlsEnvValue(node: AstNode | null | undefined, context: RuleContext): boolean {
  const val = resolveConstExpr(node, context);
  if (val === undefined) return false;
  if (resolveStaticBoolean(val, context) === false) return true;
  if (val.type === "Literal") {
    if (val.value === 0 || val.value === false || val.value === null) return true;
    if (typeof val.value === "string") {
      // Any static string other than "0" and "" (e.g. "1") keeps TLS verification enabled.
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

function isFalsyLiteralOrUndefined(node: AstNode | null | undefined): boolean {
  const val = unwrapExpression(node);
  if (val === undefined) return false;
  if (isUndefinedNode(val)) return true;
  if (val.type === "Literal") {
    return val.value === null || val.value === false || val.value === 0 || val.value === "";
  }
  return false;
}

function isNoopServerIdentityCheck(node: AstNode | null | undefined): boolean {
  const fn = unwrapExpression(node);
  if (fn === undefined) return false;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  const body = fn.body;
  if (body === null || body === undefined) return false;

  if ("type" in body && body.type !== "BlockStatement") {
    return isFalsyLiteralOrUndefined(body);
  }

  if ("type" in body && body.type === "BlockStatement") {
    const stmts = getBlockStatements(body);
    if (stmts.length === 0) return true;
    if (stmts.length === 1 && stmts[0]?.type === "ReturnStatement") {
      const arg = stmts[0].argument;
      if (arg === null || arg === undefined) return true;
      return isFalsyLiteralOrUndefined(arg);
    }
  }

  return false;
}

function isProcessEnvObject(
  node: AstNode | null | undefined,
  envNames: ReadonlySet<string>,
  processNamespaces: ReadonlySet<string>,
): boolean {
  const obj = unwrapExpression(node);
  if (obj === undefined) return false;

  const ident = getIdentifierName(obj);
  if (ident !== undefined && envNames.has(ident)) return true;

  if (obj.type === "MemberExpression" && getMemberPropertyName(obj) === "env") {
    const root = unwrapExpression(obj.object);
    const rootName = getIdentifierName(root);
    if (rootName === "process" || (rootName !== undefined && processNamespaces.has(rootName))) {
      return true;
    }
    if (
      root?.type === "MemberExpression" &&
      getIdentifierName(unwrapExpression(root.object)) === "globalThis" &&
      getMemberPropertyName(root) === "process"
    ) {
      return true;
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
        "Never disable TLS certificate verification via `NODE_TLS_REJECT_UNAUTHORIZED`. Configure `NODE_EXTRA_CA_CERTS` instead.",
      noopServerIdentity:
        "No-op `checkServerIdentity` silently disables TLS hostname verification. Remove it or perform explicit pin/hostname validation.",
    },
  },
  create(context) {
    const processTracker = createModuleImportTracker(PROCESS_SPECIFIERS);
    const envBindings = new Set<string>();

    return {
      ImportDeclaration(node) {
        processTracker.onImportDeclaration(node);
        for (const [local, exported] of processTracker.named) {
          if (exported === "env") envBindings.add(local);
        }
      },
      VariableDeclarator(node) {
        processTracker.onVariableDeclarator(node);
        for (const [local, exported] of processTracker.named) {
          if (exported === "env") envBindings.add(local);
        }
      },
      Property(node) {
        const keyName = getPropertyName(node.key, Boolean(node.computed));
        const val = isAstNode(node.value) ? resolveConstExpr(node.value, context) : undefined;
        if (keyName === "rejectUnauthorized" && isFalsyRejectUnauthorized(val, context)) {
          context.report({ node, messageId: "rejectUnauthorizedFalse" });
          return;
        }
        if (keyName === "NODE_TLS_REJECT_UNAUTHORIZED" && isDisablingTlsEnvValue(val, context)) {
          context.report({ node, messageId: "tlsEnvDisabled" });
          return;
        }
        if (keyName === "checkServerIdentity" && isNoopServerIdentityCheck(val)) {
          context.report({ node, messageId: "noopServerIdentity" });
        }
      },
      AssignmentExpression(node) {
        const left = unwrapExpression(node.left);
        if (left?.type !== "MemberExpression") return;
        const propName = getMemberPropertyName(left);

        if (propName === "rejectUnauthorized") {
          if (isFalsyRejectUnauthorized(node.right, context)) {
            context.report({ node, messageId: "rejectUnauthorizedFalse" });
          }
          return;
        }

        if (propName === "NODE_TLS_REJECT_UNAUTHORIZED") {
          if (!isProcessEnvObject(left.object, envBindings, processTracker.namespaces)) return;
          if (isDisablingTlsEnvValue(node.right, context)) {
            context.report({ node, messageId: "tlsEnvDisabled" });
          }
        }
      },
    };
  },
};
