import {
  type AstNode,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

/**
 * High-cardinality label/attribute keys that cause metric cardinality explosions and leak PII
 * into observability backends (ported from the Go `telemetrykeys` analyzer).
 */
const HIGH_CARDINALITY_KEYS = new Set([
  "user_id",
  "userid",
  "account_id",
  "accountid",
  "customer_id",
  "customerid",
  "session_id",
  "sessionid",
  "request_id",
  "requestid",
  "trace_id",
  "traceid",
  "order_id",
  "orderid",
  "email",
  "ip",
  "ip_address",
  "ipaddress",
  "client_ip",
  "clientip",
  "full_url",
  "fullurl",
  "raw_url",
  "rawurl",
  "uuid",
  "token",
]);

/** Telemetry methods whose first string arg is a key (`fn(key, val)`) or object of keys (`fn({ key: val })`). */
const SINGLE_KEY_OR_OBJECT_METHODS = new Set(["setAttribute", "annotateCurrentSpan", "annotateSpans", "tagged"]);

/** Telemetry methods that take an attributes/labels object directly (`fn({ key: val })` or `fn(name, { attributes: ... })`). */
const OBJECT_ATTR_METHODS = new Set(["setAttributes", "taggedWithLabels", "withAttributes", "withSpan"]);

const METRIC_RECEIVER_PATTERN =
  /(?:^|[_$])(?:metric|counter|gauge|histogram|summary|meter)$|(?:Counter|Gauge|Histogram|Summary|Metric)$/;
const METRIC_LABEL_METHODS = new Set(["labels", "inc", "dec", "observe", "add", "record"]);

function isHighCardinalityKey(key: string): boolean {
  const normalized = key.toLowerCase();
  if (HIGH_CARDINALITY_KEYS.has(normalized)) return true;
  // Also catch dot-separated OpenTelemetry keys like `user.id`, `user.email`, `client.address`, `url.full`
  return (
    normalized === "user.id" ||
    normalized === "user.email" ||
    normalized === "enduser.id" ||
    normalized === "session.id" ||
    normalized === "http.request.id" ||
    normalized === "url.full"
  );
}

function reportObjectKeys(context: RuleContext, objNode: AstNode | undefined): void {
  const obj = unwrapExpression(objNode);
  if (obj?.type !== "ObjectExpression") return;
  for (const prop of obj.properties ?? []) {
    if (prop.type !== "Property") continue;
    const keyName = getPropertyName(prop.key, Boolean(prop.computed));
    if (keyName !== undefined && isHighCardinalityKey(keyName)) {
      context.report({
        node: prop.key ?? prop,
        messageId: "highCardinalityKey",
        data: { key: keyName },
      });
    }
  }
}

function extractReceiverName(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Identifier") return getIdentifierName(target);
  if (target.type === "MemberExpression") return getMemberPropertyName(target);
  return undefined;
}

export const safeTelemetryKeys: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow unbounded high-cardinality or PII keys (user_id, email, ip, request_id, url.full) in telemetry metric labels and span attributes.",
      recommended: true,
    },
    schema: [],
    messages: {
      highCardinalityKey:
        "Telemetry key `{{key}}` has unbounded cardinality or PII. Use low-cardinality buckets/routes on metrics and keep IDs in structured logs or sampled traces.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        if (SINGLE_KEY_OR_OBJECT_METHODS.has(method)) {
          const firstStr = getStringValue(args[0]);
          if (firstStr !== undefined && isHighCardinalityKey(firstStr) && args[0] !== undefined) {
            context.report({ node: args[0], messageId: "highCardinalityKey", data: { key: firstStr } });
            return;
          }
          reportObjectKeys(context, args[0]);
          return;
        }

        if (OBJECT_ATTR_METHODS.has(method)) {
          if (method === "withSpan") {
            // `Effect.withSpan("name", { attributes: { ... } })`
            const opts = unwrapExpression(args[1]);
            if (opts?.type === "ObjectExpression") {
              for (const prop of opts.properties ?? []) {
                if (
                  prop.type === "Property" &&
                  getPropertyName(prop.key, Boolean(prop.computed)) === "attributes" &&
                  isAstNode(prop.value)
                ) {
                  reportObjectKeys(context, prop.value);
                }
              }
            }
            return;
          }
          reportObjectKeys(context, args[0]);
          return;
        }

        if (METRIC_LABEL_METHODS.has(method)) {
          const receiver = extractReceiverName(callee.object);
          if (receiver === undefined || !METRIC_RECEIVER_PATTERN.test(receiver)) return;
          for (const arg of args) {
            reportObjectKeys(context, arg);
          }
        }
      },
    };
  },
};
