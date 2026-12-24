export class EnvError extends Error {
  readonly variable: string;

  /** `reason` never holds the value: it may be a secret, and Node prints the error when startup fails. */
  constructor(variable: string, reason: string) {
    super(`Invalid environment variable ${variable}: ${reason}`);
    this.name = "EnvError";
    this.variable = variable;
  }
}

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type IntOptions = {
  readonly min?: number;
  readonly max?: number;
};

export type UrlOptions = {
  readonly protocols?: readonly string[];
};

const INT_PATTERN = /^-?\d+$/;
const DEFAULT_URL_PROTOCOLS: readonly string[] = ["https:", "http:"];

function readRaw(name: string, source: EnvSource): string | undefined {
  return source[name];
}

/**
 * Reads a required, non-blank environment variable and returns its trimmed value.
 * This module is the single boundary allowed to read `process.env`.
 */
export function requireString(name: string, source: EnvSource = process.env): string {
  const raw = readRaw(name, source);
  if (raw === undefined) {
    throw new EnvError(name, "missing required value");
  }
  const value = raw.trim();
  if (value.length === 0) {
    throw new EnvError(name, "must not be empty");
  }
  return value;
}

/**
 * Reads an optional environment variable, returning `fallback` when unset or blank.
 */
export function optionalString(
  name: string,
  fallback: string,
  source: EnvSource = process.env,
): string {
  const raw = readRaw(name, source);
  if (raw === undefined) {
    return fallback;
  }
  const value = raw.trim();
  return value.length === 0 ? fallback : value;
}

/**
 * Reads a required base-10 safe integer with optional inclusive bounds.
 */
export function requireInt(
  name: string,
  options: IntOptions = {},
  source: EnvSource = process.env,
): number {
  const raw = requireString(name, source);
  if (!INT_PATTERN.test(raw)) {
    throw new EnvError(name, "must be an integer");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new EnvError(name, "integer exceeds safe range");
  }
  if (options.min !== undefined && value < options.min) {
    throw new EnvError(name, `must be >= ${String(options.min)}`);
  }
  if (options.max !== undefined && value > options.max) {
    throw new EnvError(name, `must be <= ${String(options.max)}`);
  }
  return value;
}

/**
 * Reads a required URL and verifies that its protocol is in the allowlist.
 */
export function requireUrl(
  name: string,
  options: UrlOptions = {},
  source: EnvSource = process.env,
): URL {
  // Not `new URL()`: the error it throws holds the whole value.
  const parsed = URL.parse(requireString(name, source));
  if (parsed === null) {
    throw new EnvError(name, "invalid URL");
  }
  const allowed = options.protocols ?? DEFAULT_URL_PROTOCOLS;
  if (!allowed.includes(parsed.protocol)) {
    throw new EnvError(name, `disallowed protocol ${parsed.protocol}`);
  }
  return parsed;
}

/** Whether a CI job runs this process. */
export function isCi(source: EnvSource = process.env): boolean {
  return !["", "0", "false"].includes(source["CI"] ?? "");
}
