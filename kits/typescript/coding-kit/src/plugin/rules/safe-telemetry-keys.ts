import {
  type AstNode,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  splitWords,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";
import { namesPersonalData } from "../sensitive-names.ts";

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
/** A last word that leaves one value for each ID: `user_id_hash`. Any other says something about it: `user_id_type`. */
const SAME_ID = new Set(["value", "raw", "hash"]);

/** They take one key and its value. */
const PAIR_METHODS = new Set(["setAttribute", "annotateCurrentSpan", "annotateSpans", "tagged"]);
/** They take an object of keys. A span may carry the ID of a user or a request, and no personal data. */
const OBJECT_METHODS = new Set([
  "annotateCurrentSpan",
  "annotateSpans",
  "setAttributes",
  "tagged",
  "taggedWithLabels",
  "withAttributes",
]);

/** They take a new span's keys as `{ attributes }`: Effect's, and OpenTelemetry's two. */
const STARTS_SPAN = new Set(["startActiveSpan", "startSpan", "withSpan"]);

/** Metric-tagging methods (Effect Metric / Prometheus / OTel meters) where unbounded IDs explode cardinality. */
const METRIC_TAG_METHODS = new Set(["tagged", "taggedWithLabels"]);
const METRIC_RECEIVER_PATTERN =
  /(?:^|[_$])(?:metric|counter|gauge|histogram|summary|meter)$|(?:Counter|Gauge|Histogram|Summary|Metric)$/;
const METRIC_LABEL_METHODS = new Set(["labels", "inc", "dec", "observe", "add", "record"]);

/** Whether a metric label with this name takes a new value for each user, request or event. */
function isUnbounded(key: string): boolean {
  const words = splitWords(key);
  while (SAME_ID.has(words.at(-1) ?? "")) words.pop();
  const word = words.at(-1) ?? "";
  if (word === "uuid" || ((word === "id" || word === "ids") && ENTITIES.has(words.at(-2) ?? ""))) return true;
  return word.endsWith("id") && ENTITIES.has(word.slice(0, -2));
}

function isDisallowedTelemetryKey(key: string, metricContext: boolean): boolean {
  return namesPersonalData(key) || (metricContext && isUnbounded(key));
}

function reportKey(
  context: RuleContext,
  node: AstNode | null | undefined,
  key: string | undefined,
  metricContext: boolean,
): void {
  if (node == null || key === undefined || !isDisallowedTelemetryKey(key, metricContext)) return;
  context.report({ node, messageId: "highCardinalityKey", data: { key } });
}

function reportObjectKeys(context: RuleContext, objNode: AstNode | undefined, metricContext: boolean): void {
  const obj = unwrapExpression(objNode);
  if (obj?.type !== "ObjectExpression") return;
  for (const prop of obj.properties ?? []) {
    if (prop.type !== "Property") continue;
    reportKey(context, prop.key, getPropertyName(prop.key, Boolean(prop.computed)), metricContext);
  }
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
        const method = getMemberPropertyName(callee) ?? "";
        const args = node.arguments ?? [];
        const isMetric = METRIC_RECEIVER_PATTERN.test(nameOf(callee?.object) ?? "");

        if (PAIR_METHODS.has(method)) {
          // Before the value: `annotateSpans("email", to)` and `annotateSpans(effect, "email", to)`.
          const key = args.at(-2);
          reportKey(context, key, getStringValue(key), METRIC_TAG_METHODS.has(method));
        }
        // `span.addEvent("sent", { … })` and `trace.getActiveSpan()?.addEvent(…)`. A calendar has an `addEvent` too.
        const owner = unwrapExpression(callee?.object);
        if (method === "addEvent" && /span$/i.test(nameOf(owner) ?? nameOf(owner?.callee) ?? "")) {
          reportObjectKeys(context, args[1], false);
          return;
        }
        if (STARTS_SPAN.has(method)) {
          for (const arg of args) {
            const attributes = getObjectProperty(unwrapExpression(arg), "attributes")?.value;
            if (isAstNode(attributes)) reportObjectKeys(context, attributes, false);
          }
          return;
        }
        if (OBJECT_METHODS.has(method) || (isMetric && METRIC_LABEL_METHODS.has(method))) {
          for (const arg of args) reportObjectKeys(context, arg, isMetric || METRIC_TAG_METHODS.has(method));
        }
      },
    };
  },
};
