import { AppError, type ErrorCode, isAppError } from "../ts/errors.ts";
import type { Logger } from "../ts/logger.ts";
import { errorResponse, jsonResponse } from "../ts/respond.ts";

/**
 * Copy-and-adapt Hono 5 service starter (+ optional Effect bridge).
 *
 * Wire into `new Hono()` in your service entrypoint:
 * - Register `bodyLimit` (from `hono/body-limit`) and `secureHeaders` (from `hono/secure-headers`) on all routes.
 * - Register `createErrorHandler(logger)` via `app.onError(...)`.
 * - Expose `/healthz` (process alive) and `/readyz` (dependencies reachable).
 * - On Node, set `server.keepAliveTimeout = 75_000` on what `serve()` returns. Its default of 5 s is shorter than
 *   the 60 s of a load balancer (AWS ALB, nginx), which then answers 502 (`atlases/runtimes/dependencies.md`).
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
  const defaults = {
    "strict-transport-security": "max-age=31536000",
    "content-security-policy": "frame-ancestors 'none'",
  };
  for (const [name, value] of Object.entries(defaults)) {
    if (!headers.has(name)) headers.set(name, value);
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
function isHttpException(
  err: unknown,
): err is Error & { readonly status: number; readonly getResponse: () => Response } {
  return (
    err instanceof Error &&
    "status" in err &&
    Number.isInteger(err.status) &&
    "getResponse" in err &&
    typeof err.getResponse === "function"
  );
}

const REFUSAL_CODES: ReadonlyMap<number, ErrorCode> = new Map([
  [401, "UNAUTHORIZED"],
  [403, "FORBIDDEN"],
  [404, "NOT_FOUND"],
  [409, "CONFLICT"],
  [429, "RATE_LIMITED"],
]);

/** Keeps its status and its headers, such as `www-authenticate`. Its message is for the log. */
function refusal(err: { readonly status: number; readonly getResponse: () => Response }, requestId?: string): Response {
  const code = REFUSAL_CODES.get(err.status) ?? "BAD_REQUEST";
  const headers = new Headers(err.getResponse().headers);
  headers.delete("content-length");
  const options = requestId === undefined ? { headers } : { headers, requestId };
  const answer = errorResponse(new AppError({ code, message: code }), options);
  return new Response(answer.body, { status: err.status, headers: answer.headers });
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

    // Middleware can also throw an answer that refuses nothing, such as a redirect.
    if (isHttpException(err) && err.status >= 200 && err.status < 400) return err.getResponse();
    if (isHttpException(err) && err.status >= 400 && err.status < 500) {
      logger.info("request_refused", { status: err.status, reason: err.message, requestId });
      return refusal(err, requestId);
    }

    logger.error("unhandled_request_error", {
      requestId,
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return errorResponse(new AppError({ code: "INTERNAL", message: "Internal server error." }), opts);
  };
}

export async function handleReadiness(deps: ServiceHealthDeps, timeoutMs = 2_000): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  // Raced, because a check may ignore the signal: `pg` takes none.
  const timedOut = Promise.withResolvers<never>();
  const onAbort = (): void => timedOut.reject(new DOMException("Readiness timed out", "TimeoutError"));
  signal.addEventListener("abort", onAbort, { once: true });
  const check = async (): Promise<void> => {
    // Each in an async function: one that throws at once would leave the other's failure to end the process.
    await Promise.all([deps.checkDatabase, deps.checkCache].map(async (ask) => ask?.(signal)));
  };
  try {
    await Promise.race([check(), timedOut.promise]);
    return jsonResponse({ status: "ready" });
  } catch (err: unknown) {
    deps.logger.warn("readiness_failed", { errorName: err instanceof Error ? err.name : "UnknownError" });
    return jsonResponse(
      { error: { code: "UNAVAILABLE", message: "Dependency readiness check failed." } },
      { status: 503, sensitive: true },
    );
  } finally {
    signal.removeEventListener("abort", onAbort);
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
