// 32-character Crockford lowercase alphabet: unambiguous, URL-safe, and divides 256 evenly (no modulo bias).
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const PREFIX_PATTERN = /^[a-z][a-z0-9]{1,15}$/;
const TOKEN_PATTERN = /^[0-9abcdefghjkmnpqrstvwxyz]+$/;

export const DEFAULT_ID_LENGTH = 26;
export const MIN_ID_LENGTH = 16;

export type ParsedId = {
  readonly prefix: string;
  readonly token: string;
};

/**
 * Generates a prefixed opaque external ID using `crypto.getRandomValues` (130 bits at default length).
 */
export function generateId(prefix: string, length: number = DEFAULT_ID_LENGTH): string {
  if (!PREFIX_PATTERN.test(prefix)) {
    throw new RangeError(`Invalid ID prefix: ${JSON.stringify(prefix)}`);
  }
  if (!Number.isInteger(length) || length < MIN_ID_LENGTH || length > 64) {
    throw new RangeError(`ID token length must be an integer between ${String(MIN_ID_LENGTH)} and 64`);
  }

  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  let token = "";
  for (const byte of bytes) {
    const ch = ALPHABET[byte & 31];
    if (ch !== undefined) {
      token += ch;
    }
  }
  return `${prefix}_${token}`;
}

/**
 * Parses a prefixed external ID into its prefix and opaque token, or returns `null` if invalid.
 */
export function parseId(value: string, expectedLength?: number): ParsedId | null {
  const sep = value.indexOf("_");
  if (sep <= 0 || sep !== value.lastIndexOf("_")) {
    return null;
  }
  const prefix = value.slice(0, sep);
  const token = value.slice(sep + 1);
  if (!PREFIX_PATTERN.test(prefix)) {
    return null;
  }
  if (token.length < MIN_ID_LENGTH || token.length > 64) {
    return null;
  }
  if (expectedLength !== undefined) {
    if (!Number.isInteger(expectedLength) || expectedLength < MIN_ID_LENGTH || expectedLength > 64) {
      return null;
    }
    if (token.length !== expectedLength) {
      return null;
    }
  }
  if (!TOKEN_PATTERN.test(token)) {
    return null;
  }
  return { prefix, token };
}

/**
 * Validates that a string is a well-formed prefixed opaque ID, optionally enforcing prefix and token length.
 */
export function isValidId(
  value: string,
  expectedPrefix?: string,
  expectedLength?: number,
): boolean {
  const parsed = parseId(value, expectedLength);
  if (parsed === null) {
    return false;
  }
  if (expectedPrefix !== undefined && parsed.prefix !== expectedPrefix) {
    return false;
  }
  return true;
}
