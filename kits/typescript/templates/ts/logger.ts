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
];

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

function sanitizeValue(value: unknown, seen: WeakSet<object>): unknown {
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
    return value.toISOString();
  }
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
    return record;
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, seen));
  }

  return sanitizeFields(value, seen);
}

function sanitizeFields(value: object, seen: WeakSet<object>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? REDACTED : sanitizeValue(v, seen);
  }
  return out;
}

/** Replaces every secret inside a value of any shape. */
export function redactValue(value: unknown): unknown {
  return sanitizeValue(value, new WeakSet());
}

export function redactFields(fields: LogFields): Record<string, unknown> {
  return sanitizeFields(fields, new WeakSet([fields]));
}

function defaultWrite(line: string, level: LogLevel): void {
  const stream = level === "error" ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
}

/**
 * Creates a structured JSON logger that automatically redacts secret and PII keys.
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
    const merged = { ...own, ...redactFields(baseBindings), ...redactFields(fields ?? {}), ...own };
    write(JSON.stringify(merged), level);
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
