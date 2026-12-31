import RedisCacheMgr from './RedisCacheMgr';
import RedisMockCacheMgr from './RedisMockCacheMgr';
import { isCacheBypassed } from './cacheBypassScope';
import type { NcContext } from 'nocodb-sdk';
import type CacheMgr from './CacheMgr';
import type { Redis } from 'ioredis';
import { CACHE_PREFIX, CacheGetType } from '~/utils/globals';
import { getRedisURL } from '~/helpers/redisHelpers';

type CacheContext = NcContext | 'root';

function cacheContext(context: CacheContext) {
  if (context === 'root') {
    return `root`;
  }
  return `${context.workspace_id || 'nc'}:${context.base_id || 'nc'}`;
}

export default class NocoCache {
  private static client: CacheMgr;
  private static cacheDisabled: boolean;
  private static prefix: string;

  public static get isCacheDisabled(): boolean {
    return this.cacheDisabled;
  }

  /** For what needs more than get and set. Undefined while the cache is off. */
  public static get redis(): Redis | undefined {
    return this.cacheDisabled ? undefined : this.client?.client;
  }

  /** False until `init()`: the meta DB is opened before the cache exists. */
  public static get isReady(): boolean {
    return this.cacheDisabled !== undefined;
  }

  public static async init() {
    this.cacheDisabled = (process.env.NC_DISABLE_CACHE || false) === 'true';
    if (this.cacheDisabled) {
      return;
    }
    if (getRedisURL()) {
      this.client = new RedisCacheMgr(getRedisURL());
    } else {
      this.client = new RedisMockCacheMgr();
    }

    // TODO(cache): fetch orgs once it's implemented
    const orgs = 'noco';
    this.prefix = `${CACHE_PREFIX}:${orgs}`;

    // The boot flush must finish before anything reads the cache.
    await this.client.ready;
  }

  public static disableCache() {
    this.cacheDisabled = true;
  }

  public static enableCache() {
    // return to default value
    this.cacheDisabled = (process.env.NC_DISABLE_CACHE || false) === 'true';
  }

  public static async set(context: CacheContext, key, value): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    return this.client.set(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
    );
  }

  public static async setExpiring(
    context: CacheContext,
    key,
    value,
    expireSeconds,
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    return this.client.setExpiring(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
      expireSeconds,
    );
  }

  public static async setIfNotExist(
    context: CacheContext,
    key: string,
    value: string,
    expireSeconds: number,
  ): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    return this.client.setIfNotExist(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
      expireSeconds,
    );
  }

  /**
   * Re-arms a {@link setIfNotExist} claim while `value` still holds it. Like
   * that claim, resolves `true` with the cache off.
   */
  public static async expireIfValue(
    context: CacheContext,
    key: string,
    value: string,
    expireSeconds: number,
  ): Promise<boolean> {
    if (this.cacheDisabled) return true;
    return this.client.expireIfValue(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
      expireSeconds,
    );
  }

  /** Releases a {@link setIfNotExist} claim only while `value` still holds it. */
  public static async delIfValue(
    context: CacheContext,
    key: string,
    value: string,
  ): Promise<boolean> {
    if (this.cacheDisabled) return true;
    return this.client.delIfValue(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
    );
  }

  /**
   * Atomic take-one-from-a-set. Returns null when nothing is available.
   *
   * Deliberately unlike {@link setIfNotExist}, which resolves `true` with the
   * cache off: a claim that succeeds for everyone would hand every caller the
   * same member. There is no safe stand-in for an atomic pop, so with no cache
   * the honest answer is "nothing available" and the caller falls back.
   */
  public static async spop(
    context: CacheContext,
    key: string,
  ): Promise<string | null> {
    if (this.cacheDisabled) return null;
    return this.client.spop(`${this.prefix}:${cacheContext(context)}:${key}`);
  }

  public static async sadd(
    context: CacheContext,
    key: string,
    members: string[],
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.sadd(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      members,
    );
  }

  public static async srem(
    context: CacheContext,
    key: string,
    members: string[],
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.srem(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      members,
    );
  }

  public static async scard(
    context: CacheContext,
    key: string,
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.scard(`${this.prefix}:${cacheContext(context)}:${key}`);
  }

  public static async smembers(
    context: CacheContext,
    key: string,
  ): Promise<string[]> {
    if (this.cacheDisabled) return [];
    return this.client.smembers(
      `${this.prefix}:${cacheContext(context)}:${key}`,
    );
  }

  public static async sunion(
    context: CacheContext,
    keys: string[],
  ): Promise<string[]> {
    if (this.cacheDisabled || !keys.length) return [];
    return this.client.sunion(
      keys.map((key) => `${this.prefix}:${cacheContext(context)}:${key}`),
    );
  }

  public static async zadd(
    context: CacheContext,
    key: string,
    score: number,
    member: string,
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.zadd(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      score,
      member,
    );
  }

  public static async zrem(
    context: CacheContext,
    key: string,
    member: string,
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.zrem(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      member,
    );
  }

  public static async zcard(
    context: CacheContext,
    key: string,
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.zcard(`${this.prefix}:${cacheContext(context)}:${key}`);
  }

  public static async zremrangebyscore(
    context: CacheContext,
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<number> {
    if (this.cacheDisabled) return 0;
    return this.client.zremrangebyscore(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      min,
      max,
    );
  }

  public static async incrby(
    context: CacheContext,
    key,
    value,
  ): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    return this.client.incrby(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
    );
  }

  // cache-disabled fallback returns the caller's own delta — for counters
  // where callers expect a numeric running total, not a boolean success flag.
  public static async incrbyExpiring(
    context: CacheContext,
    key: string,
    value: number,
    expireSeconds: number,
  ): Promise<number> {
    if (this.cacheDisabled) return Promise.resolve(value);
    return this.client.incrbyExpiring(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      value,
      expireSeconds,
    );
  }

  public static async get(context: CacheContext, key, type): Promise<any> {
    if (this.cacheDisabled || isCacheBypassed()) {
      if (type === CacheGetType.TYPE_ARRAY) return Promise.resolve([]);
      else if (type === CacheGetType.TYPE_OBJECT) return Promise.resolve(null);
      return Promise.resolve(null);
    }
    return this.client.get(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      type,
    );
  }

  public static async getMany(
    context: CacheContext,
    keys: string[],
  ): Promise<any[]> {
    if (this.cacheDisabled || isCacheBypassed()) return keys.map(() => null);
    return this.client.getMany(
      keys.map((key) => `${this.prefix}:${cacheContext(context)}:${key}`),
    );
  }

  public static async setExpiringMany(
    context: CacheContext,
    entries: { key: string; value: any; seconds: number }[],
  ): Promise<(Error | null)[]> {
    if (this.cacheDisabled || isCacheBypassed()) return entries.map(() => null);
    return this.client.setExpiringMany(
      entries.map((entry) => ({
        ...entry,
        key: `${this.prefix}:${cacheContext(context)}:${entry.key}`,
      })),
    );
  }

  public static async del(context: CacheContext, key): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    if (Array.isArray(key))
      return this.client.del(
        key.map((k) => `${this.prefix}:${cacheContext(context)}:${k}`),
      );
    return this.client.del(`${this.prefix}:${cacheContext(context)}:${key}`);
  }

  public static async getList(
    context: CacheContext,
    scope: string,
    subKeys: string[],
    orderBy?: {
      key: string;
      dir?: 'asc' | 'desc';
      isString?: boolean;
    },
  ): Promise<{
    list: any[];
    isNoneList: boolean;
  }> {
    if (this.cacheDisabled || isCacheBypassed())
      return Promise.resolve({
        list: [],
        isNoneList: false,
      });
    return this.client.getList(
      `${this.prefix}:${cacheContext(context)}:${scope}`,
      subKeys,
      orderBy,
    );
  }

  /** `getList` of each `subKeys` in `scope`, in two round trips. */
  public static async getLists(
    context: CacheContext,
    scope: string,
    subKeysList: string[][],
  ): Promise<{ list: any[]; isNoneList: boolean }[]> {
    if (this.cacheDisabled || isCacheBypassed())
      return subKeysList.map(() => ({ list: [], isNoneList: false }));
    const prefixed = `${this.prefix}:${cacheContext(context)}:${scope}`;
    return this.client.getLists(
      subKeysList.map((subKeys) => ({ scope: prefixed, subKeys })),
    );
  }

  public static async setList(
    context: CacheContext,
    scope: string,
    subListKeys: string[],
    list: any[],
    props: string[] = [],
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    return this.client.setList(
      `${this.prefix}:${cacheContext(context)}:${scope}`,
      subListKeys,
      list,
      props,
    );
  }

  public static async deepDel(
    context: CacheContext,
    key: string,
    direction: string,
  ): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    return this.client.deepDel(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      direction,
    );
  }

  public static async appendToList(
    context: CacheContext,
    scope: string,
    subListKeys: string[],

    key: string,
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    return this.client.appendToList(
      `${this.prefix}:${cacheContext(context)}:${scope}`,
      subListKeys,
      `${this.prefix}:${cacheContext(context)}:${key}`,
    );
  }

  /** Caches new entries and adds them to their list in one atomic step. */
  public static async appendManyToList(
    context: CacheContext,
    scope: string,
    subListKeys: string[],
    entries: { key: string; value: any }[],
    expectedSize?: number,
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    return this.client.appendManyToList(
      `${this.prefix}:${cacheContext(context)}:${scope}`,
      subListKeys,
      entries.map(({ key, value }) => ({
        key: `${this.prefix}:${cacheContext(context)}:${key}`,
        value,
      })),
      expectedSize,
    );
  }

  public static async update(
    context: CacheContext,
    key: string,
    updateObj: Record<string, any>,
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    return this.client.update(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      updateObj,
    );
  }

  public static async setHash(
    context: CacheContext,
    key: string,
    hash: Record<string, any>,
    options: {
      ttl?: number;
    } = {},
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    if (Object.keys(hash).length === 0) {
      return;
    }
    return !!this.client.setHash(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      hash,
      options,
    );
  }

  public static async getHash(
    context: CacheContext,
    key: string,
  ): Promise<Record<string, string | number>> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve({});
    return this.client.getHash(
      `${this.prefix}:${cacheContext(context)}:${key}`,
    );
  }

  public static async getHashField(
    context: CacheContext,
    key: string,
    field: string,
  ): Promise<string> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(null);
    return this.client.getHashField(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      field,
    );
  }

  public static async setHashField(
    context: CacheContext,
    key: string,
    field: string,
    value: string | number,
  ): Promise<boolean> {
    if (this.cacheDisabled || isCacheBypassed()) return Promise.resolve(true);
    // Await so write errors surface to callers instead of becoming a detached
    // unhandled rejection. Return `true` on success — hset returns the count of
    // *newly added* fields (0 on overwrite), so `!!(await …)` would wrongly
    // report a successful overwrite as `false`.
    await this.client.setHashField(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      field,
      value,
    );
    return true;
  }

  public static async incrHashField(
    context: CacheContext,
    key: string,
    field: string,
    value: number,
  ): Promise<number> {
    if (this.cacheDisabled) return Promise.resolve(0);
    return this.client.incrHashField(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      field,
      value,
    );
  }

  public static async delHashField(
    context: CacheContext,
    key: string,
    field: string,
  ): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    return this.client.delHashField(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      field,
    );
  }

  public static async expireHash(
    context: CacheContext,
    key: string,
    ttl: number,
  ): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    return this.client.expireHash(
      `${this.prefix}:${cacheContext(context)}:${key}`,
      ttl,
    );
  }

  public static async keyExists(
    context: CacheContext,
    key: string,
  ): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(false);
    return this.client.keyExists(
      `${this.prefix}:${cacheContext(context)}:${key}`,
    );
  }

  public static async processPattern(
    context: CacheContext,
    pattern: string,
    callback: (key: string) => Promise<void>,
    options: { count?: number; type?: string } = {},
  ): Promise<void> {
    if (this.cacheDisabled) return Promise.resolve();
    return this.client.processPattern(
      `${this.prefix}:${cacheContext(context)}:${pattern}`,
      callback,
      options,
    );
  }

  public static async clear(context: CacheContext): Promise<void> {
    if (this.cacheDisabled) return Promise.resolve();
    // Delete only after the scan: ioredis-mock's cursor is an array index, so
    // deleting mid-scan shifts later keys past it and they survive.
    const doomed: string[] = [];
    await this.client.processPattern(
      `${this.prefix}:${cacheContext(context)}:*`,
      async (keys: string[]) => {
        doomed.push(...keys);
      },
      { count: 100, batch: true, raw: true },
    );
    for (let i = 0; i < doomed.length; i += 1000) {
      await this.client.del(doomed.slice(i, i + 1000));
    }
  }

  public static async destroy(): Promise<boolean> {
    if (this.cacheDisabled) return Promise.resolve(true);
    return this.client.destroy();
  }

  public static async export(): Promise<any> {
    if (this.cacheDisabled) return Promise.resolve({});
    return this.client.export();
  }
}
