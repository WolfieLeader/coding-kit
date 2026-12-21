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

/**
 * Builds a JSON HTTP `Response`, setting `Cache-Control: no-store` when `sensitive` is true.
 */
export function jsonResponse<T>(data: T, options: JsonResponseOptions = {}): Response {
  const status = options.status ?? 200;
  const headers = buildHeaders(options.headers, options.sensitive === true);
  return new Response(JSON.stringify(data), { status, headers });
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
    const body = options.requestId !== undefined
      ? { error: { ...error.toPublicPayload().error, requestId: options.requestId } }
      : error.toPublicPayload();
    return new Response(JSON.stringify(body), { status: error.status, headers });
  }

  const body = options.requestId !== undefined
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

  return new Response(JSON.stringify(body), { status: 500, headers });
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
