import { randomUUID } from "node:crypto";

const SAFE_READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const RETRYABLE_READ_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const SENSITIVE_HEADER_RE = /(?:authorization|cookie|token|secret|session|jwt|api[-_]?key|signature|(?:^|-)auth(?:-|$))/i;

export type HttpClientOptions = {
  /** Base timeout per attempt in milliseconds (default: 10_000). */
  readonly timeoutMs?: number;
  /** Maximum attempts including the first call (default: 3). */
  readonly maxAttempts?: number;
  /** Initial backoff delay in milliseconds (default: 250). */
  readonly baseDelayMs?: number;
  /** Maximum exponential backoff delay in milliseconds (default: 5_000). */
  readonly maxDelayMs?: number;
  /**
   * Maximum `Retry-After` header duration the client will sleep for (default: `maxDelayMs`).
   * If a server returns `429` with a `Retry-After` longer than this ceiling, the client
   * returns the `429` response immediately instead of clamping and hammering the upstream early.
   */
  readonly maxRetryAfterMs?: number;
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
 * Parse a raw `Retry-After` HTTP header (delta-seconds or HTTP-date) into non-negative
 * milliseconds without clamping. Returns `undefined` if absent or invalid. Every HTTP-date starts
 * with a weekday, and `Date.parse` also takes `-1` or `1.5` for a date.
 */
export function parseRawRetryAfterMs(
  headerValue: string | null,
  nowMs: number = Date.now(),
): number | undefined {
  if (headerValue === null) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.max(0, Number(trimmed) * 1_000);
  }
  const dateMs = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(trimmed) ? Date.parse(trimmed) : Number.NaN;
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }
  return undefined;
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
  const raw = parseRawRetryAfterMs(headerValue, nowMs);
  return raw === undefined ? undefined : Math.min(maxDelayMs, raw);
}

/**
 * Allowlist check for request bodies that can safely be sent more than once.
 * Excludes WHATWG `ReadableStream`, Node `Readable`, async iterables, and custom stream objects.
 */
export function isReplayableBody(body: unknown): boolean {
  if (body === undefined || body === null) return true;
  if (typeof body === "string") return true;
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return true;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return true;
  if (typeof Blob !== "undefined" && body instanceof Blob) return true;
  if (typeof FormData !== "undefined" && body instanceof FormData) return true;
  return false;
}

/** Spreads retries out. From `crypto`, because the kit bans `Math.random` everywhere. */
function randomFraction(): number {
  const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
  return value / 2 ** 32;
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError");
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return;
  }
  if (signal?.aborted === true) {
    throw abortError(signal);
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      if (signal !== undefined) {
        reject(abortError(signal));
      }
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
 * - Safe retry policy: retries ONLY replayable bodies on idempotent reads (`GET`/`HEAD`/`OPTIONS`)
 *   and explicit `429 Too Many Requests` whose `Retry-After` fits within `maxRetryAfterMs`.
 * - Automatic consumption/cancellation of retried response bodies so sockets never leak.
 * - `redirect: "manual"` by default to prevent cross-origin `Authorization` header leakage.
 */
export function createHttpClient(defaults: HttpClientOptions = {}) {
  const defaultTimeoutMs = defaults.timeoutMs ?? 10_000;
  const maxAttempts = Math.max(1, defaults.maxAttempts ?? 3);
  const baseDelayMs = defaults.baseDelayMs ?? 250;
  const maxDelayMs = defaults.maxDelayMs ?? 5_000;
  const maxRetryAfterMs = defaults.maxRetryAfterMs ?? maxDelayMs;
  const fetchImpl = defaults.fetchImpl ?? fetch;
  const sleep = defaults.sleep ?? defaultSleep;
  const random = defaults.random ?? randomFraction;

  return {
    async request(url: string | URL, init: HttpRequestInit = {}): Promise<HttpAttemptResult> {
      const method = (init.method ?? "GET").toUpperCase();
      const timeoutMs = init.timeoutMs ?? defaultTimeoutMs;
      const headers = new Headers(init.headers);
      const requestId = headers.get("x-client-request-id") ?? init.requestId ?? randomUUID();
      if (!headers.has("x-client-request-id")) {
        headers.set("x-client-request-id", requestId);
      }
      const canReplayBody = isReplayableBody(init.body);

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

          if (attempt < maxAttempts && canReplayBody && shouldRetryResponse(method, response.status)) {
            const rawRetryAfter = parseRawRetryAfterMs(response.headers.get("retry-after"));
            if (rawRetryAfter !== undefined && rawRetryAfter > maxRetryAfterMs) {
              // Respect upstream rate-limit window: return the 429 immediately rather than
              // clamping the delay and retrying before the server's Retry-After window expires.
              return { response, requestId, attempts: attempt };
            }
            // Cancel/drain the discarded response body so the underlying connection returns to the pool.
            await response.body?.cancel().catch(() => undefined);
            const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
            const delayMs = Math.max(rawRetryAfter ?? 0, random() * expDelay);
            await sleep(delayMs, callerSignal ?? undefined);
            continue;
          }

          return { response, requestId, attempts: attempt };
        } catch (err) {
          lastError = err;
          const canRetryNetworkError =
            SAFE_READ_METHODS.has(method) && canReplayBody && !(callerSignal?.aborted ?? false);
          if (!canRetryNetworkError || attempt >= maxAttempts) {
            throw err;
          }
          const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
          const delayMs = random() * expDelay;
          await sleep(delayMs, callerSignal ?? undefined);
        }
      }

      throw lastError instanceof Error ? lastError : new Error("HTTP request failed");
    },
  };
}
