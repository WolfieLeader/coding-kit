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
 * Raw PII / secret keys that must never appear on either metrics OR trace spans.
 */
const PII_OR_SECRET_KEYS = new Set([
  "email",
  "user.email",
  "ip",
  "ip_address",
  "ipaddress",
  "client_ip",
  "clientip",
  "client.address",
  "full_url",
  "fullurl",
  "raw_url",
  "rawurl",
  "url.full",
  "token",
]);

/**
 * High-cardinality ID keys that explode metric time-series cardinality (allowed on sampled trace spans
 * per OpenTelemetry guidance, but disallowed on metric labels).
 */
const METRIC_HIGH_CARDINALITY_KEYS = new Set([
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
  "uuid",
  "user.id",
  "enduser.id",
  "session.id",
  "http.request.id",
]);

/** Span methods where raw PII is forbidden, while correlation IDs (`user_id`, `request_id`) are permitted. */
const SPAN_SINGLE_KEY_OR_OBJECT_METHODS = new Set(["setAttribute", "annotateCurrentSpan", "annotateSpans"]);
const SPAN_OBJECT_ATTR_METHODS = new Set(["setAttributes", "withAttributes", "withSpan"]);

/** Metric-tagging methods (Effect Metric / Prometheus / OTel meters) where unbounded IDs explode cardinality. */
const METRIC_TAG_METHODS = new Set(["tagged", "taggedWithLabels"]);
const METRIC_RECEIVER_PATTERN =
  /(?:^|[_$])(?:metric|counter|gauge|histogram|summary|meter)$|(?:Counter|Gauge|Histogram|Summary|Metric)$/;
const METRIC_LABEL_METHODS = new Set(["labels", "inc", "dec", "observe", "add", "record"]);

function isDisallowedTelemetryKey(key: string, metricContext: boolean): boolean {
  const normalized = key.toLowerCase();
  if (PII_OR_SECRET_KEYS.has(normalized)) return true;
  if (metricContext && METRIC_HIGH_CARDINALITY_KEYS.has(normalized)) return true;
  return false;
}

function reportObjectKeys(context: RuleContext, objNode: AstNode | undefined, metricContext: boolean): void {
  const obj = unwrapExpression(objNode);
  if (obj?.type !== "ObjectExpression") return;
  for (const prop of obj.properties ?? []) {
    if (prop.type !== "Property") continue;
    const keyName = getPropertyName(prop.key, Boolean(prop.computed));
    if (keyName !== undefined && isDisallowedTelemetryKey(keyName, metricContext)) {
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
        "Disallow unbounded high-cardinality IDs on metric labels and raw PII/secret keys (email, ip, token, url.full) on both metrics and trace spans.",
      recommended: true,
    },
    schema: [],
    messages: {
      highCardinalityKey:
        "Telemetry key `{{key}}` has unbounded cardinality or PII. Use low-cardinality buckets/routes on metrics and never emit raw PII/tokens on spans or metrics.",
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

        if (METRIC_TAG_METHODS.has(method)) {
          if (method === "tagged") {
            const firstStr = getStringValue(args[0]);
            if (firstStr !== undefined && isDisallowedTelemetryKey(firstStr, true) && args[0] !== undefined) {
              context.report({ node: args[0], messageId: "highCardinalityKey", data: { key: firstStr } });
              return;
            }
          }
          reportObjectKeys(context, args[0], true);
          return;
        }

        if (SPAN_SINGLE_KEY_OR_OBJECT_METHODS.has(method)) {
          const firstStr = getStringValue(args[0]);
          if (firstStr !== undefined && isDisallowedTelemetryKey(firstStr, false) && args[0] !== undefined) {
            context.report({ node: args[0], messageId: "highCardinalityKey", data: { key: firstStr } });
            return;
          }
          reportObjectKeys(context, args[0], false);
          return;
        }

        if (SPAN_OBJECT_ATTR_METHODS.has(method)) {
          if (method === "withSpan") {
            const opts = unwrapExpression(args[1]);
            if (opts?.type === "ObjectExpression") {
              for (const prop of opts.properties ?? []) {
                if (
                  prop.type === "Property" &&
                  getPropertyName(prop.key, Boolean(prop.computed)) === "attributes" &&
                  isAstNode(prop.value)
                ) {
                  reportObjectKeys(context, prop.value, false);
                }
              }
            }
            return;
          }
          const receiver = extractReceiverName(callee.object);
          const isMetricReceiver =
            receiver !== undefined && (receiver === "Metric" || METRIC_RECEIVER_PATTERN.test(receiver));
          reportObjectKeys(context, args[0], isMetricReceiver);
          return;
        }

        if (METRIC_LABEL_METHODS.has(method)) {
          const receiver = extractReceiverName(callee.object);
          if (receiver === undefined || !METRIC_RECEIVER_PATTERN.test(receiver)) return;
          for (const arg of args) {
            reportObjectKeys(context, arg, true);
          }
        }
      },
    };
  },
};
