import { randomBytes } from "node:crypto";

/**
 * Copy-and-adapt zero-Docker local OTLP HTTP/JSON trace emitter.
 *
 * Designed to talk to a local OTLP collector (`OTEL_EXPORTER_OTLP_ENDPOINT`, e.g. `motel`
 * storing spans into local SQLite) with bounded timeouts, non-blocking failure, and automatic
 * redaction of high-cardinality or secret attribute keys.
 */

const BLOCKED_ATTRIBUTE_KEY = /(?:password|secret|token|cookie|authorization|email|phone|ssn|user_id|request_id)/i;

export interface LocalSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly name: string;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly statusCode: 1 | 2;
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
}

export function sanitizeSpanAttributes(
  attrs: Readonly<Record<string, string | number | boolean>>,
): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (BLOCKED_ATTRIBUTE_KEY.test(key)) continue;
    safe[key] = value;
  }
  return safe;
}

export function buildOtlpTracePayload(serviceName: string, spans: readonly LocalSpan[]): Record<string, unknown> {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [{ key: "service.name", value: { stringValue: serviceName } }],
        },
        scopeSpans: [
          {
            scope: { name: serviceName },
            spans: spans.map((span) => ({
              traceId: span.traceId,
              spanId: span.spanId,
              name: span.name,
              kind: 1,
              startTimeUnixNano: span.startTimeUnixNano,
              endTimeUnixNano: span.endTimeUnixNano,
              status: { code: span.statusCode },
              attributes: Object.entries(sanitizeSpanAttributes(span.attributes)).map(([key, val]) => ({
                key,
                value:
                  typeof val === "string"
                    ? { stringValue: val }
                    : typeof val === "boolean"
                      ? { boolValue: val }
                      : { doubleValue: val },
              })),
            })),
          },
        ],
      },
    ],
  };
}

export async function exportLocalSpans(
  endpoint: string,
  serviceName: string,
  spans: readonly LocalSpan[],
  timeoutMs = 1500,
): Promise<boolean> {
  if (spans.length === 0) return true;
  const url = `${endpoint.replace(/\/+$/, "")}/v1/traces`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildOtlpTracePayload(serviceName, spans)),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "manual",
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

export function newTraceIds(): { readonly traceId: string; readonly spanId: string } {
  return {
    traceId: randomBytes(16).toString("hex"),
    spanId: randomBytes(8).toString("hex"),
  };
}
