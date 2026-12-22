import type { Logger } from "../ts/logger.ts";

/**
 * Copy-and-adapt Valkey cache boundary for Node 26.
 *
 * Recommended client: `@valkey/valkey-glide` (official Valkey client, Apache-2.0, RESP3).
 * Fallback when Redis Sentinel is required: `redis` v6 (`node-redis`, MIT).
 * On Cloudflare Workers: use Cloudflare KV / Durable Objects or `@upstash/redis/cloudflare`.
 * Legacy `ioredis` is banned in new projects by `coding-kit`.
 */

export interface ValkeyClientLike {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string, options: { readonly ttlSeconds: number }) => Promise<void>;
  del: (key: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface CacheReadThroughOptions {
  readonly prefix: string;
  readonly ttlSeconds: number;
  readonly logger: Logger;
}

export function createKeyedCache(client: ValkeyClientLike, options: CacheReadThroughOptions) {
  if (options.ttlSeconds <= 0 || !Number.isInteger(options.ttlSeconds)) {
    throw new Error("Cache ttlSeconds must be a positive integer.");
  }

  const qualify = (key: string): string => `${options.prefix}:${key}`;

  return {
    /**
     * Fail-open read-through cache: cache outages log and fall back to `load()`
     * instead of taking down the primary request path.
     */
    async getOrLoad<T>(key: string, load: () => Promise<T>, parse: (raw: unknown) => T): Promise<T> {
      const fullKey = qualify(key);
      try {
        const cached = await client.get(fullKey);
        if (cached !== null) {
          return parse(JSON.parse(cached) as unknown);
        }
      } catch (err: unknown) {
        options.logger.warn("valkey_read_failed", {
          keyPrefix: options.prefix,
          errorName: err instanceof Error ? err.name : "UnknownError",
        });
      }

      const value = await load();

      try {
        await client.set(fullKey, JSON.stringify(value), { ttlSeconds: options.ttlSeconds });
      } catch (err: unknown) {
        options.logger.warn("valkey_write_failed", {
          keyPrefix: options.prefix,
          errorName: err instanceof Error ? err.name : "UnknownError",
        });
      }

      return value;
    },

    async invalidate(key: string): Promise<void> {
      await client.del(qualify(key));
    },

    async close(): Promise<void> {
      await client.close();
    },
  };
}
