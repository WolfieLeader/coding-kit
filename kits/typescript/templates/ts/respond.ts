import { isAppError, type AppError, type Result } from "./errors.ts";

export type ResponseHeadersInit = ConstructorParameters<typeof Headers>[0];

export type JsonResponseOptions = {
  readonly status?: number;
  readonly headers?: ResponseHeadersInit;
  readonly sensitive?: boolean;
};

export type ErrorResponseOptions = {
  readonly requestId?: string;
  readonly headers?: ResponseHeadersInit;
};

function buildHeaders(extra: ResponseHeadersInit | undefined, noStore: boolean): Headers {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("x-content-type-options", "nosniff");
  if (noStore) {
    headers.set("cache-control", "no-store");
  }
  return headers;
}

/** The statuses that `Response` refuses a body for. */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/**
 * Builds a JSON HTTP `Response`, setting `Cache-Control: no-store` when `sensitive` is true.
 * `undefined` has no JSON, so it is answered without a body, with a 204 unless you set a status.
 */
export function jsonResponse(data: unknown, options: JsonResponseOptions = {}): Response {
  const status = options.status ?? (data === undefined ? 204 : 200);
  const headers = buildHeaders(options.headers, options.sensitive === true);
  if (data === undefined || NULL_BODY_STATUSES.has(status)) {
    headers.delete("content-type");
    return new Response(null, { status, headers });
  }
  return Response.json(data, { status, headers });
}

/**
 * Maps an `AppError` or unknown error to a safe, non-cacheable JSON error response
 * that never leaks internal error messages, details, or stack traces.
 */
export function errorResponse(error: unknown, options: ErrorResponseOptions = {}): Response {
  const headers = buildHeaders(options.headers, true);
  if (options.requestId !== undefined) {
    headers.set("x-request-id", options.requestId);
  }

  if (isAppError(error)) {
    const body =
      options.requestId !== undefined
        ? { error: { ...error.toPublicPayload().error, requestId: options.requestId } }
        : error.toPublicPayload();
    return Response.json(body, { status: error.status, headers });
  }

  const body =
    options.requestId !== undefined
      ? {
          error: {
            code: "INTERNAL" as const,
            message: "Internal server error",
            requestId: options.requestId,
          },
        }
      : {
          error: {
            code: "INTERNAL" as const,
            message: "Internal server error",
          },
        };

  return Response.json(body, { status: 500, headers });
}

/**
 * Converts a `Result<T, AppError>` into a JSON HTTP `Response`.
 */
export function resultResponse<T>(
  result: Result<T, AppError>,
  options: JsonResponseOptions & ErrorResponseOptions = {},
): Response {
  if (result.ok) {
    return jsonResponse(result.value, options);
  }
  return errorResponse(result.error, options);
}
