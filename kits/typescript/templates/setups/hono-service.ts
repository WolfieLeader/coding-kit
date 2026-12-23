import { AppError, isAppError } from "../ts/errors.ts";
import type { Logger } from "../ts/logger.ts";
import { errorResponse, jsonResponse } from "../ts/respond.ts";

/**
 * Copy-and-adapt Hono 5 service starter (+ optional Effect bridge).
 *
 * Wire into `new Hono()` in your service entrypoint:
 * - Register `bodyLimit` (from `hono/body-limit`) and `secureHeaders` (from `hono/secure-headers`) on all routes.
 * - Register `createErrorHandler(logger)` via `app.onError(...)`.
 * - Expose `/healthz` (process alive) and `/readyz` (dependencies reachable).
 * - Use `runEffectHandler` (or `ManagedRuntime` in full-Effect services) to run Effect 4 inside Hono routes.
 */

export interface ServiceHealthDeps {
  readonly logger: Logger;
  readonly checkDatabase: (signal: AbortSignal) => Promise<void>;
  readonly checkCache?: (signal: AbortSignal) => Promise<void>;
}

export function applySecurityHeaders(response: Response, options: { readonly sensitive?: boolean } = {}): Response {
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("strict-transport-security", "max-age=31536000");
  if (!headers.has("content-security-policy")) {
    headers.set("content-security-policy", "frame-ancestors 'none'");
  }
  if (options.sensitive === true) {
    headers.set("cache-control", "no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Hono's `HTTPException`: its middleware throws one for 401, 403 and 413, with the answer inside. */
function isHttpException(err: unknown): err is { readonly status: number; readonly getResponse: () => Response } {
  return err instanceof Error && "getResponse" in err && "status" in err;
}

export function createErrorHandler(logger: Logger): (err: unknown, requestId?: string) => Response {
  return (err: unknown, requestId?: string): Response => {
    const opts = requestId !== undefined ? { requestId } : {};
    if (isAppError(err)) {
      if (err.status >= 500) {
        logger.error("request_failed", { code: err.code, status: err.status, requestId });
      }
      return errorResponse(err, opts);
    }

    if (isHttpException(err) && err.status < 500) return err.getResponse();

    logger.error("unhandled_request_error", {
      requestId,
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return errorResponse(new AppError({ code: "INTERNAL", message: "Internal server error." }), opts);
  };
}

export async function handleReadiness(deps: ServiceHealthDeps, timeoutMs = 2_000): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    await deps.checkDatabase(signal);
    if (deps.checkCache !== undefined) {
      await deps.checkCache(signal);
    }
    return jsonResponse({ status: "ready" });
  } catch (err: unknown) {
    deps.logger.warn("readiness_failed", { errorName: err instanceof Error ? err.name : "UnknownError" });
    return jsonResponse(
      { error: { code: "UNAVAILABLE", message: "Dependency readiness check failed." } },
      { status: 503, sensitive: true },
    );
  }
}

/**
 * Minimal adapter for running an Effect 4 computation inside a Hono route handler
 * without forcing every route in the service to switch at once.
 */
export async function runEffectHandler<T>(
  run: (signal: AbortSignal) => Promise<T>,
  logger: Logger,
  timeoutMs = 15_000,
): Promise<Response> {
  const onError = createErrorHandler(logger);
  try {
    const data = await run(AbortSignal.timeout(timeoutMs));
    return applySecurityHeaders(jsonResponse(data, { sensitive: true }), { sensitive: true });
  } catch (err: unknown) {
    return applySecurityHeaders(onError(err), { sensitive: true });
  }
}
