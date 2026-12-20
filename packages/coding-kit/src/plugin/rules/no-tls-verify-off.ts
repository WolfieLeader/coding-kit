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
  resolveStaticStringValues,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const PROCESS_SPECIFIERS = new Set(["node:process", "process"]);

// drizzle-orm 1.0.0-rc.6 entry points that dial with node:tls on Node and Bun, where `ssl: true` and `"require"` become
// `rejectUnauthorized: false` (postgres/client/dist/transport-node.js). The Workers entries use `startTls`, which checks.
const DRIZZLE_NODE_POSTGRES = new Set([
  "drizzle-orm/postgres",
  "drizzle-orm/postgres/client",
  "drizzle-orm/postgres/client/node",
  "drizzle-orm/postgres/client/effect",
  "drizzle-orm/postgres/client/effect/node",
]);

function isUnverifiedDrizzleSsl(node: AstNode | null | undefined, context: RuleContext): boolean {
  return resolveStaticBoolean(node, context) === true || resolveStaticStringValues(node, context).includes("require");
}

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
      return val.value === "0" || val.value === "";
    }
    return false;
  }
  const strs = resolveStaticStringValues(val, context);
  if (strs.length > 0) {
    return strs.some((s) => s === "0" || s === "");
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
        "Disallow disabling TLS certificate or hostname verification via rejectUnauthorized: false, NODE_TLS_REJECT_UNAUTHORIZED='0', a no-op checkServerIdentity, or drizzle-orm/postgres `ssl: true` | `\"require\"`.",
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
      drizzleSslUnverified:
        'In drizzle-orm/postgres on Node and Bun, `ssl: true` and `"require"` encrypt without checking the certificate (`rejectUnauthorized: false`). Use `ssl: "verify-full"`, or `ssl: { ca }` for a provider with its own CA; the same goes for `sslmode=require` in a connection string.',
    },
  },
  create(context) {
    const processTracker = createModuleImportTracker(PROCESS_SPECIFIERS);
    const envBindings = new Set<string>();
    let importsDrizzlePostgres = false;

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && DRIZZLE_NODE_POSTGRES.has(source)) importsDrizzlePostgres = true;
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
          return;
        }
        if (keyName === "ssl" && importsDrizzlePostgres && isUnverifiedDrizzleSsl(val, context)) {
          context.report({ node, messageId: "drizzleSslUnverified" });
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
