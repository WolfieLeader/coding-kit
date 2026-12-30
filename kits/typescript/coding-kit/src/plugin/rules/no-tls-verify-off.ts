import {
  type AstNode,
  closest,
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  importedName,
  isAstNode,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticStringValues,
  returnedValues,
  type RuleContext,
  type RuleModule,
  someNode,
  unwrapExpression,
} from "../ast.ts";

interface NoTlsVerifyOffOptions {
  readonly drizzleExplicitSsl?: boolean;
}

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

// The calls that open a connection, each taking a URL or options; with no `ssl`, the URL's `sslmode` decides
// (postgres/client/dist/url.js), and with none at all the connection is plaintext (connection.js:411).
const DRIZZLE_CONNECTORS = new Set(["drizzle", "connect", "createPool"]);
// `DrizzlePostgresClient.make({ url })` for Effect, also with the whole module under a name of its own.
const DRIZZLE_EFFECT_CONNECTORS = /(?:^|\.)(?:layer|layerConfig|make)$/;
const ENV_HOLDERS = new Set(["process", "Bun"]);

/** A connection string: a string literal, a template, or a `process.env` / `Bun.env` / `import.meta.env` read. */
function isConnectionString(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = unwrapExpression(resolveConstExpr(node, context));
  if (value?.type === "Literal") return typeof value.value === "string";
  if (value?.type === "TemplateLiteral") return true;
  if (value?.type !== "MemberExpression") return false;
  const holder = unwrapExpression(value.object);
  if (holder?.type !== "MemberExpression" || getMemberPropertyName(holder) !== "env") return false;
  const root = unwrapExpression(holder.object);
  return root?.type === "MetaProperty" || ENV_HOLDERS.has(getIdentifierName(root) ?? "");
}

/** True when the options leave TLS to the URL: no `ssl`, and no spread that could carry one. */
function leavesSslToUrl(node: AstNode | null | undefined, context: RuleContext): boolean {
  if (isConnectionString(node, context)) return true;
  const options = resolveConstExpr(node, context);
  return (
    options?.type === "ObjectExpression" &&
    !hasSpreadElement(options) &&
    getObjectProperty(options, "ssl") === undefined
  );
}

/** `drizzle(url)`, `drizzle({ connection })`, `createPool(url | options)` or `connect(url | options)` without `ssl`. */
function isDrizzleSslFromUrl(name: string, options: AstNode | undefined, context: RuleContext): boolean {
  if (name !== "drizzle") return leavesSslToUrl(options, context);
  if (isConnectionString(options, context)) return true;
  const config = resolveConstExpr(options, context);
  const connection = config?.type === "ObjectExpression" ? getObjectProperty(config, "connection")?.value : undefined;
  return isAstNode(connection) && leavesSslToUrl(connection, context);
}

/** `toHaveBeenCalledWith({ rejectUnauthorized: false })` and a row of `test.each([…])`: what a test expects of the code. */
function isExpectation(node: AstNode, context: RuleContext): boolean {
  const expected = closest(node, (part) => {
    const matcher = part.parent?.arguments?.includes(part) === true ? unwrapExpression(part.parent.callee) : undefined;
    return (
      matcher?.type === "MemberExpression" &&
      /^expect\b|^(?:describe|it|test)\b[^]*\.each$/.test(context.sourceCode.getText(matcher))
    );
  });
  return expected !== undefined;
}

/** Off in one of two cases: `isDev ? false : true`, `strict ?? false`, `!isDev` and `NODE_ENV === "production"`. */
function isFalsyRejectUnauthorized(node: AstNode | null | undefined, context: RuleContext, depth = 0): boolean {
  const known = resolveStaticBoolean(node, context);
  if (known !== undefined) return !known;
  const val = resolveConstExpr(node, context);
  // `const strict = strict ?? true` leads back to itself.
  if (val === undefined || depth > 5) return false;
  const isOff = (part: unknown): boolean => isAstNode(part) && isFalsyRejectUnauthorized(part, context, depth + 1);
  if (val.type === "ConditionalExpression") {
    const isTrue = resolveStaticBoolean(val.test, context);
    return (isTrue !== false && isOff(val.consequent)) || (isTrue !== true && isOff(val.alternate));
  }
  if (val.type === "LogicalExpression") return isOff(val.right) || (val.operator !== "||" && isOff(val.left));
  if (val.type === "UnaryExpression" && val.operator === "!") {
    const inner = resolveConstExpr(val.argument, context);
    // `!!strict` says what `strict` does.
    return inner?.type !== "UnaryExpression" || inner.operator !== "!" || isOff(inner.argument);
  }
  if (val.type === "BinaryExpression") return /^[!=]==?$/.test(val.operator ?? "");
  return val.type === "Literal" && val.value === 0;
}

/** Node turns the check off for `"0"` only, and Bun for `"false"` too: with any other text it stays on. */
function isDisablingTlsEnvValue(node: AstNode | null | undefined, context: RuleContext): boolean {
  return (
    isFalsyRejectUnauthorized(node, context) ||
    resolveStaticStringValues(node, context).some((text) => text === "0" || text === "false")
  );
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

const CHECKS = /^(?:assert|check|ensure|match|pin|validate|verify)/i;

/** Whether it neither throws nor returns an error, whatever the certificate says: `(host) => { void host; }`. */
function isNoopServerIdentityCheck(node: AstNode | null | undefined): boolean {
  const fn = unwrapExpression(node);
  if (fn === undefined) return false;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  if (!isAstNode(fn.body)) return false;
  // `assertPinned(cert)` may throw by itself.
  const canRefuse = someNode([fn.body], (part) => {
    const isCheck = part.type === "CallExpression" && CHECKS.test(nameOf(part.callee) ?? "");
    return isCheck || part.type === "ThrowStatement";
  });
  return !canRefuse && returnedValues(fn).every((value) => isFalsyLiteralOrUndefined(value));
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
    if (rootName !== undefined && processNamespaces.has(rootName)) {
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
        "Disallow disabling TLS certificate or hostname verification via rejectUnauthorized: false (also in one branch of a condition), NODE_TLS_REJECT_UNAUTHORIZED='0', a no-op checkServerIdentity, or drizzle-orm/postgres `ssl: true` | `\"require\"`.",
      recommended: true,
    },
    schema: [
      {
        type: "object",
        properties: { drizzleExplicitSsl: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      rejectUnauthorizedFalse:
        "Never disable TLS certificate verification with `rejectUnauthorized: false`. Provide the trusted CA certificate instead.",
      tlsEnvDisabled:
        "Never disable TLS certificate verification via `NODE_TLS_REJECT_UNAUTHORIZED`. Configure `NODE_EXTRA_CA_CERTS` instead.",
      noopServerIdentity:
        "No-op `checkServerIdentity` silently disables TLS hostname verification. Remove it or perform explicit pin/hostname validation.",
      drizzleSslUnverified:
        'In drizzle-orm/postgres on Node and Bun, `ssl: true` and `"require"` encrypt without checking the certificate (`rejectUnauthorized: false`). Use `ssl: "verify-full"`, or `ssl: { ca }` for a provider with its own CA; the same goes for `sslmode=require` in a connection string.',
      drizzleSslFromUrl:
        'This drizzle-orm/postgres connection has no `ssl`, so the connection string decides: no `sslmode` is plaintext and `sslmode=require` skips the certificate check. Set `ssl: "verify-full"` (or `{ ca }`), or `ssl: false` for a local database.',
    },
  },
  create(context) {
    const processTracker = createModuleImportTracker(PROCESS_SPECIFIERS);
    // The global one too: `const env = process.env` and `const { env } = process`.
    processTracker.namespaces.add("process");
    const envBindings = new Set<string>();
    let importsDrizzlePostgres = false;
    const options = (context.options?.[0] ?? {}) as NoTlsVerifyOffOptions;
    const drizzleExplicitSsl = options.drizzleExplicitSsl === true;
    const drizzleTracker = createModuleImportTracker(DRIZZLE_NODE_POSTGRES);

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && DRIZZLE_NODE_POSTGRES.has(source)) importsDrizzlePostgres = true;
        drizzleTracker.onImportDeclaration(node);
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
          if (isExpectation(node, context)) return;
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
      CallExpression(node) {
        if (!drizzleExplicitSsl || !importsDrizzlePostgres) return;
        const { from = "", name: effectName = "" } = importedName(node.callee, context) ?? {};
        const isEffect = /\/effect(?:\/node)?$/.test(from) && DRIZZLE_NODE_POSTGRES.has(from);
        const isEffectClient = isEffect && DRIZZLE_EFFECT_CONNECTORS.test(effectName);
        const name = isEffectClient ? effectName : drizzleTracker.resolveCallName(node.callee, context);
        if (name === undefined || (!isEffectClient && !DRIZZLE_CONNECTORS.has(name))) return;
        if (isDrizzleSslFromUrl(name, node.arguments?.[0], context)) {
          context.report({ node, messageId: "drizzleSslFromUrl" });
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
