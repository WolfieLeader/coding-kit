import { randomUUID } from "node:crypto";

const SAFE_READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const RETRYABLE_READ_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const SENSITIVE_HEADER_RE = /(?:authorization|cookie|token|secret|api[-_]?key|signature)/i;

export type HttpClientOptions = {
  /** Base timeout per attempt in milliseconds (default: 10_000). */
  readonly timeoutMs?: number;
  /** Maximum attempts including the first call (default: 3). */
  readonly maxAttempts?: number;
  /** Initial backoff delay in milliseconds (default: 250). */
  readonly baseDelayMs?: number;
  /** Maximum backoff delay in milliseconds (default: 5_000). */
  readonly maxDelayMs?: number;
  /** Custom `fetch` implementation for testing. */
  readonly fetchImpl?: typeof fetch;
  /** Custom sleep implementation for deterministic tests. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Custom jitter source in `[0, 1)` for deterministic tests. */
  readonly random?: () => number;
};

export type RedirectMode = NonNullable<RequestInit["redirect"]>;

export type HttpRequestInit = Omit<RequestInit, "redirect"> & {
  /** Override timeout for a single request. */
  readonly timeoutMs?: number;
  /** Caller-supplied request correlation ID; generated as a UUID if omitted. */
  readonly requestId?: string;
  /** Explicit redirect policy; defaults to `"manual"` so upstream redirects cannot leak auth headers. */
  readonly redirect?: RedirectMode;
};

export type HttpAttemptResult = {
  readonly response: Response;
  readonly requestId: string;
  readonly attempts: number;
};

/**
 * Redact sensitive headers before logging or attaching request diagnostics.
 */
export function redactHeaders(headers: RequestInit["headers"] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (headers === undefined) {
    return out;
  }
  const normalized = new Headers(headers);
  normalized.forEach((value, key) => {
    out[key] = SENSITIVE_HEADER_RE.test(key) ? "[REDACTED]" : value;
  });
  return out;
}

/**
 * Parse a `Retry-After` HTTP header (delta-seconds or HTTP-date) into milliseconds,
 * clamped to `[0, maxDelayMs]`. Returns `undefined` if absent or invalid.
 */
export function parseRetryAfterMs(
  headerValue: string | null,
  maxDelayMs: number,
  nowMs: number = Date.now(),
): number | undefined {
  if (headerValue === null) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Math.min(maxDelayMs, Math.max(0, seconds * 1_000));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.min(maxDelayMs, Math.max(0, dateMs - nowMs));
  }
  return undefined;
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function shouldRetryResponse(method: string, status: number): boolean {
  if (SAFE_READ_METHODS.has(method)) {
    return RETRYABLE_READ_STATUSES.has(status);
  }
  // Write methods (POST/PUT/PATCH/DELETE) never auto-retry on 5xx or network errors
  // because the server may already have committed the mutation. Only an explicit
  // rate-limit rejection (429) guarantees the request was not applied.
  return status === 429;
}

/**
 * Production HTTP client enforcing:
 * - Stable `x-client-request-id` UUID across retries for server-side log correlation.
 * - Per-attempt deadline via `AbortSignal.timeout` composed with any caller `AbortSignal`.
 * - Safe retry policy: retries ONLY idempotent reads (`GET`/`HEAD`/`OPTIONS`) on transient
 *   failures and explicit `429 Too Many Requests` (`Retry-After` + full jitter).
 * - Automatic consumption/cancellation of retried response bodies so sockets never leak.
 * - `redirect: "manual"` by default to prevent cross-origin `Authorization` header leakage.
 */
export function createHttpClient(defaults: HttpClientOptions = {}) {
  const defaultTimeoutMs = defaults.timeoutMs ?? 10_000;
  const maxAttempts = Math.max(1, defaults.maxAttempts ?? 3);
  const baseDelayMs = defaults.baseDelayMs ?? 250;
  const maxDelayMs = defaults.maxDelayMs ?? 5_000;
  const fetchImpl = defaults.fetchImpl ?? fetch;
  const sleep = defaults.sleep ?? defaultSleep;
  const random = defaults.random ?? Math.random;

  return {
    async request(url: string | URL, init: HttpRequestInit = {}): Promise<HttpAttemptResult> {
      const method = (init.method ?? "GET").toUpperCase();
      const timeoutMs = init.timeoutMs ?? defaultTimeoutMs;
      const headers = new Headers(init.headers);
      const requestId = headers.get("x-client-request-id") ?? init.requestId ?? randomUUID();
      if (!headers.has("x-client-request-id")) {
        headers.set("x-client-request-id", requestId);
      }
      const hasNonReplayableBody =
        typeof ReadableStream !== "undefined" && init.body instanceof ReadableStream;

      const {
        timeoutMs: _timeoutMs,
        requestId: _requestId,
        signal: callerSignal,
        redirect = "manual",
        ...restInit
      } = init;

      let lastError: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const timeoutSignal = AbortSignal.timeout(timeoutMs);
        const combinedSignal =
          callerSignal === undefined || callerSignal === null
            ? timeoutSignal
            : AbortSignal.any([callerSignal, timeoutSignal]);

        try {
          const response = await fetchImpl(url, {
            ...restInit,
            method,
            headers,
            redirect,
            signal: combinedSignal,
          });

          if (
            attempt < maxAttempts &&
            !hasNonReplayableBody &&
            shouldRetryResponse(method, response.status)
          ) {
            const retryAfter = parseRetryAfterMs(response.headers.get("retry-after"), maxDelayMs);
            // Cancel/drain the discarded response body so the underlying connection returns to the pool.
            await response.body?.cancel().catch(() => undefined);
            const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
            const delayMs = retryAfter ?? Math.floor(random() * expDelay);
            await sleep(delayMs, callerSignal ?? undefined);
            continue;
          }

          return { response, requestId, attempts: attempt };
        } catch (err) {
          lastError = err;
          const canRetryNetworkError = SAFE_READ_METHODS.has(method) && !(callerSignal?.aborted ?? false);
          if (!canRetryNetworkError || attempt >= maxAttempts) {
            throw err;
          }
          const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
          const delayMs = Math.floor(random() * expDelay);
          await sleep(delayMs, callerSignal ?? undefined);
        }
      }

      throw lastError instanceof Error ? lastError : new Error("HTTP request failed");
    },
  };
}
