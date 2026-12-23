export type LogLevel = "info" | "warn" | "error";

export type LogFields = Readonly<Record<string, unknown>>;

export type LoggerOptions = {
  readonly service?: string;
  readonly bindings?: LogFields;
  readonly write?: (line: string, level: LogLevel) => void;
  readonly now?: () => Date;
};

export type Logger = {
  readonly info: (message: string, fields?: LogFields) => void;
  readonly warn: (message: string, fields?: LogFields) => void;
  readonly error: (message: string, fields?: LogFields) => void;
  readonly child: (bindings: LogFields) => Logger;
};

export const REDACTED = "[REDACTED]";

/** Deeper values are cut: a request can nest one until the stack is full, and a log line must never throw. */
const MAX_DEPTH = 10;

const SENSITIVE_KEY_PARTS: readonly string[] = [
  "password",
  "passwd",
  "token",
  "secret",
  "authorization",
  "cookie",
  "apikey",
  "privatekey",
  "credential",
  "sessionid",
  "jwt",
];

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

/** One `[key, value]` of a list of pairs, such as `[...headers]`. */
function sanitizeItem(item: unknown, parents: readonly object[]): unknown {
  return Array.isArray(item) && item.length === 2 && typeof item[0] === "string" && isSensitiveKey(item[0])
    ? [item[0], REDACTED]
    : sanitizeValue(item, parents);
}

/** `parents` are the objects around the value. One of them again is a circle. */
function sanitizeValue(value: unknown, parents: readonly object[]): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  }
  if (parents.includes(value)) {
    return "[Circular]";
  }
  if (parents.length >= MAX_DEPTH) {
    return "[Too deep]";
  }
  const inside = [...parents, value];
  if (value instanceof Error) {
    const record: Record<string, unknown> = {
      name: value.name,
      message: value.message,
    };
    if (value.stack !== undefined) {
      record["stack"] = value.stack;
    }
    if ("code" in value && typeof value.code === "string") {
      record["code"] = value.code;
    }
    if (value.cause !== undefined) {
      record["cause"] = sanitizeValue(value.cause, inside);
    }
    return record;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeItem(item, inside));
  }

  return sanitizeFields(value, inside);
}

function sanitizeFields(value: object, parents: readonly object[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? REDACTED : sanitizeValue(v, parents);
  }
  return out;
}

/** Replaces every secret inside a value of any shape. */
export function redactValue(value: unknown): unknown {
  return sanitizeValue(value, []);
}

export function redactFields(fields: LogFields): Record<string, unknown> {
  return sanitizeFields(fields, [fields]);
}

function defaultWrite(line: string, level: LogLevel): void {
  const stream = level === "error" ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
}

/**
 * Creates a structured JSON logger that redacts each field whose key names a secret.
 * It doesn't know personal data, such as an email: leave that out of the fields.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const write = options.write ?? defaultWrite;
  const now = options.now ?? (() => new Date());
  const baseBindings: Record<string, unknown> = {
    ...(options.service !== undefined ? { service: options.service } : {}),
    ...options.bindings,
  };

  const emit = (level: LogLevel, message: string, fields?: LogFields): void => {
    const own = { timestamp: now().toISOString(), level, message };
    // First so that they lead the line, and last so that no field replaces them.
    // Apart, so that a value in both the bindings and the fields is written twice, and not as circular.
    let line: string;
    try {
      line = JSON.stringify({ ...own, ...redactFields(baseBindings), ...redactFields(fields ?? {}), ...own });
    } catch {
      // A getter in the fields threw. The message still goes out.
      line = JSON.stringify({ ...own, fields: "[Unreadable]" });
    }
    write(line, level);
  };

  return {
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
    child: (bindings) =>
      createLogger({
        ...(options.service !== undefined ? { service: options.service } : {}),
        bindings: { ...baseBindings, ...bindings },
        write,
        now,
      }),
  };
}
