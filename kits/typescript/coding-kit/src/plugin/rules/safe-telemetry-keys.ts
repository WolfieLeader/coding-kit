import {
  type AstNode,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  splitWords,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

// A key is read as words, so `user.email`, `userEmail` and `user_email` are one key. The Go kit's `telemetrykeys` holds
// the same lists, and invariants/telemetry-keys.md the cases that both must agree on.

/** Personal data and secrets, as one word or two in a row. They belong on no metric and no span. */
const PERSONAL = new Set([
  "email",
  "phone",
  "password",
  "passwd",
  "ssn",
  "iban",
  "cookie",
  "secret",
  "cvv",
  "dob",
  "birthdate",
  "ipaddress",
  "clientip",
  "fullurl",
  "rawurl",
  "card number",
  "birth date",
  "ip address",
  "client ip",
  "remote ip",
  "user ip",
  "client address",
  "url full",
  "full url",
  "raw url",
]);

/** Things there is one of for each user, request or event. Their IDs belong on a span, and on no metric. */
const ENTITIES = new Set([
  "user",
  "enduser",
  "request",
  "req",
  "session",
  "trace",
  "span",
  "order",
  "customer",
  "account",
  "device",
  "message",
  "msg",
  "event",
  "transaction",
  "payment",
  "correlation",
  "conversation",
  "visitor",
]);

/** A later word that makes the key a fact about the data: `email.verified`, `password.length`. */
const QUALIFIERS = new Set([
  "type",
  "template",
  "kind",
  "name",
  "version",
  "verified",
  "valid",
  "enabled",
  "status",
  "length",
  "len",
  "count",
]);

/** Span methods where raw PII is forbidden, while correlation IDs (`user_id`, `request_id`) are permitted. */
const SPAN_SINGLE_KEY_OR_OBJECT_METHODS = new Set(["setAttribute", "annotateCurrentSpan", "annotateSpans"]);
const SPAN_OBJECT_ATTR_METHODS = new Set(["setAttributes", "withAttributes", "withSpan"]);

/** Metric-tagging methods (Effect Metric / Prometheus / OTel meters) where unbounded IDs explode cardinality. */
const METRIC_TAG_METHODS = new Set(["tagged", "taggedWithLabels"]);
const METRIC_RECEIVER_PATTERN =
  /(?:^|[_$])(?:metric|counter|gauge|histogram|summary|meter)$|(?:Counter|Gauge|Histogram|Summary|Metric)$/;
const METRIC_LABEL_METHODS = new Set(["labels", "inc", "dec", "observe", "add", "record"]);

function isPersonal(words: readonly string[], at: number): boolean {
  const word = words[at] ?? "";
  if (PERSONAL.has(word) || PERSONAL.has(`${words[at - 1] ?? ""} ${word}`)) return true;
  // `token` counts things as often as it names a secret: only `token` and `access_token` hold one.
  return (word === "token" && at === words.length - 1) || (word === "ip" && words.length === 1);
}

function isUnbounded(words: readonly string[], at: number): boolean {
  const word = words[at] ?? "";
  if (word === "uuid" || ((word === "id" || word === "ids") && ENTITIES.has(words[at - 1] ?? ""))) return true;
  return word.endsWith("id") && ENTITIES.has(word.slice(0, -2));
}

function isDisallowedTelemetryKey(key: string, metricContext: boolean): boolean {
  const words = splitWords(key);
  return words.some(
    (_, at) =>
      (isPersonal(words, at) || (metricContext && isUnbounded(words, at))) &&
      !words.slice(at + 1).some((word) => QUALIFIERS.has(word)),
  );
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
