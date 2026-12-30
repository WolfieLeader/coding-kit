import { describe, expect, it, vi } from "vitest";

import { createKeyedCache, type ValkeyClientLike } from "../../setups/valkey.ts";
import { createLogger } from "../logger.ts";

const never = (): Promise<never> => new Promise(() => undefined);
const down = async (): Promise<never> => {
  throw new Error("down");
};

function cacheOver(client: Partial<ValkeyClientLike>) {
  const lines: string[] = [];
  const none = vi.fn<ValkeyClientLike["get"]>(async () => null);
  const done = vi.fn<() => Promise<void>>(async () => undefined);
  const cache = createKeyedCache(
    { get: none, set: done, del: done, close: done, ...client },
    { prefix: "user", ttlSeconds: 60, timeoutMs: 20, logger: createLogger({ write: (line) => lines.push(line) }) },
  );
  return { cache, lines };
}

describe("createKeyedCache", () => {
  it("reads through, and keeps what it loaded", async () => {
    const set = vi.fn<ValkeyClientLike["set"]>(async () => undefined);
    const { cache, lines } = cacheOver({ set });

    expect(await cache.getOrLoad("1", async () => "Ada", String)).toBe("Ada");
    expect(set).toHaveBeenCalledWith("user:1", '"Ada"', { ttlSeconds: 60 });
    expect(lines).toStrictEqual([]);
  });

  it.each<[string, Partial<ValkeyClientLike>, string]>([
    ["a read that never ends", { get: never }, "valkey_read_failed"],
    ["a write that never ends", { set: never }, "valkey_write_failed"],
    ["a read that fails", { get: down }, "valkey_read_failed"],
  ])("answers from the source past %s", async (_name, client, message) => {
    const { cache, lines } = cacheOver(client);

    expect(await cache.getOrLoad("1", async () => "Ada", String)).toBe("Ada");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(message);
  });

  it("fails, and doesn't hang, when an invalidation never ends", async () => {
    await expect(cacheOver({ del: never }).cache.invalidate("1")).rejects.toThrow("Valkey took too long");
    const del = vi.fn<ValkeyClientLike["del"]>(async () => undefined);
    await cacheOver({ del }).cache.invalidate("1");
    expect(del).toHaveBeenCalledWith("user:1");
  });
});
