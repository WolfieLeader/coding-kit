import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Copy-and-adapt authentication primitives for Node 26+.
 *
 * - Passwords: use Node 26 native `crypto.argon2` when running on OpenSSL 3.2+ or `scrypt`
 *   as shown below with explicit OWASP cost parameters (`N=16384, r=8, p=5`) and constant-time
 *   digest comparison.
 * - JWT / JWS: use `jose` v6 (`jwtVerify` with explicit `algorithms`, `issuer`, `audience` and a
 *   required `exp`: without it, a token that never expires passes).
 * - Never use `bcrypt`/`bcryptjs` (72-byte silent truncation) or `jsonwebtoken`.
 */

const DEFAULT_SCRYPT_N = 16_384;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 5;
const MIN_SCRYPT_MEM = 64 * 1024 * 1024;
const MAX_SCRYPT_MEM = 256 * 1024 * 1024;
const MIN_OWASP_WORK_FACTOR = 16_384 * 8 * 5;
const KEY_BYTES = 64;
const SALT_BYTES = 16;

function deriveScrypt(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, options, (err, derivedKey) => {
      if (err !== null) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

/**
 * Compute required OpenSSL scrypt `maxmem` dynamically (`256 * N * r`, floored at 64 MiB and
 * capped at 256 MiB) so legitimate high-cost hashes (e.g. `N=131072, r=8`) succeed while
 * tampered parameters cannot exhaust process memory.
 */
export function scryptMaxMemFor(n: number, r: number): number {
  const needed = 256 * n * r;
  return Math.min(MAX_SCRYPT_MEM, Math.max(MIN_SCRYPT_MEM, needed));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await deriveScrypt(password, salt, {
    N: DEFAULT_SCRYPT_N,
    r: DEFAULT_SCRYPT_R,
    p: DEFAULT_SCRYPT_P,
    maxmem: scryptMaxMemFor(DEFAULT_SCRYPT_N, DEFAULT_SCRYPT_R),
  });
  return `scrypt$${String(DEFAULT_SCRYPT_N)}$${String(DEFAULT_SCRYPT_R)}$${String(DEFAULT_SCRYPT_P)}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

/** Pass `undefined` when there is no such user: the same work is done, so the time doesn't tell. */
export async function verifyPassword(password: string, storedHash: string | undefined): Promise<boolean> {
  if (storedHash === undefined) {
    await hashPassword(password);
    return false;
  }
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  // Bound stored scrypt cost parameters so tampered hashes cannot weaken verification below
  // the OWASP work factor or trigger OOM DoS.
  if (
    !isPowerOfTwo(n) ||
    n < 16_384 ||
    n > 131_072 ||
    !Number.isInteger(r) ||
    r < 8 ||
    r > 16 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 16 ||
    n * r * p < MIN_OWASP_WORK_FACTOR ||
    128 * n * r >= MAX_SCRYPT_MEM
  ) {
    return false;
  }
  const saltRaw = parts[4];
  const digestRaw = parts[5];
  if (saltRaw === undefined || digestRaw === undefined) {
    return false;
  }
  const salt = Buffer.from(saltRaw, "base64url");
  const expected = Buffer.from(digestRaw, "base64url");
  if (salt.length < SALT_BYTES || expected.length !== KEY_BYTES) {
    return false;
  }
  try {
    const derived = await deriveScrypt(password, salt, {
      N: n,
      r,
      p,
      maxmem: scryptMaxMemFor(n, r),
    });
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Constant-time string comparison for bearer tokens, webhook HMAC digests, and API keys. Digests are
 * compared, so the time doesn't tell the length either. An empty string equals nothing: a secret that
 * was never set must not let an empty token in.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const digest = (text: string): Buffer => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(a), digest(b)) && a !== "";
}

/**
 * Minimal `jose` v6 verification contract — wire `jwtVerify` from `"jose"` at the app boundary:
 *
 * ```ts
 * import { createRemoteJWKSet, jwtVerify } from "jose";
 * const jwks = createRemoteJWKSet(new URL(config.jwksUrl));
 * const { payload } = await jwtVerify(token, jwks, {
 *   algorithms: ["EdDSA", "ES256"],
 *   issuer: config.jwtIssuer,
 *   audience: config.jwtAudience,
 *   requiredClaims: ["exp"],
 * });
 * ```
 */
export interface JwtVerifyConfig {
  readonly issuer: string;
  readonly audience: string;
  readonly algorithms: readonly ("EdDSA" | "ES256" | "RS256")[];
}
