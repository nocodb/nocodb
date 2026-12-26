import debug from 'debug';
import { Logger } from '@nestjs/common';
import { getCircularReplacer } from 'nocodb-sdk';
import type { ChainableCommander } from 'ioredis';
import type IORedis from 'ioredis';
import { CacheDelDirection, CacheGetType, CacheScope } from '~/utils/globals';
import { NC_REDIS_GRACE_TTL, NC_REDIS_TTL } from '~/helpers/redisHelpers';
import { compareByKey } from '~/cache/listOrder';

const log = debug('nc:cache');
const logger = new Logger('CacheMgr');

/*
  - keys are stored as following:
    - simple key: nc:<orgs>:<scope>:<model_id_1>
      - value: { value: { ... }, parentKeys: [ "nc:<orgs>:<scope>:<model_id_1>:list" ], timestamp: 1234567890 }
      - stored as stringified JSON
    - list key: nc:<orgs>:<scope>:<model_id_1>:list
      - stored as SET
  - get returns `value` only
  - getRaw returns the whole cache object with metadata
*/

/**
 * Cache scopes that a boot-time flush must leave alone. Everything else cached
 * is re-derivable from the meta DB; these are not.
 */
const DURABLE_SCOPES = [CacheScope.COLLAB_STATE, CacheScope.LICENSE_ACTIVITY];

// A configured NC_CACHE_PREFIX means the Redis may be shared: flush only this instance's keys.
export function bootFlushMatch(
  cachePrefix: string | undefined = process.env.NC_CACHE_PREFIX,
): string {
  if (!cachePrefix?.trim()) return '*';
  return `${cachePrefix.replace(/[*?[\]\\]/g, '\\$&')}:*`;
}

export default abstract class CacheMgr {
  client: IORedis;
  prefix: string;
  context: string;

  /** Resolves once any boot-time flush has finished. Awaited by `NocoCache.init`. */
  ready: Promise<void> = Promise.resolve();

  /**
   * Boot-time flush of everything except {@link DURABLE_SCOPES}. Used instead of
   * FLUSHDB because the collab crash buffer is the only copy of unsaved
   * co-editing content, and a restart is exactly when it has to be read back.
   *
   * Costs a full SCAN rather than an O(1) FLUSHDB. Only deployments that flush
   * on boot pay it — Cloud does not flush at all.
   */
  async flushDisposable(match = '*'): Promise<void> {
    const doomed: string[] = [];

    // Accumulate synchronously: scanStream does not await its `data` handler,
    // so anything async here can lose keys to an early `end`.
    await new Promise<void>((resolve, reject) => {
      const stream = this.client.scanStream({ match, count: 1000 });
      stream.on('data', (keys: string[]) => {
        for (const key of keys) {
          if (!DURABLE_SCOPES.some((scope) => key.includes(`:${scope}:`))) {
            doomed.push(key);
          }
        }
      });
      stream.on('end', () => resolve());
      stream.on('error', reject);
    });

    for (let i = 0; i < doomed.length; i += 1000) {
      await this.client.unlink(...doomed.slice(i, i + 1000));
    }

    log(
      `${this.context}::flushDisposable: dropped ${
        doomed.length
      } keys, kept ${DURABLE_SCOPES.join(', ')}`,
    );
  }

  // @ts-ignore
  async del(key: string[] | string): Promise<any> {
    log(`${this.context}::del: deleting key ${key}`);
    if (Array.isArray(key)) {
      if (key.length) {
        return this.client.del(key);
      }
    } else if (key) {
      return this.client.del(key);
    }
  }

  // @ts-ignore
  private async getRaw(
    key: string,
    type?: string,
    skipTTL = false,
  ): Promise<any> {
    log(`${this.context}::getRaw: getting key ${key} with type ${type}`);
    if (type === CacheGetType.TYPE_ARRAY) {
      return this.client.smembers(key);
    } else {
      const res = await this.client.get(key);
      if (res) {
        try {
          const o = JSON.parse(res);
          if (typeof o === 'object') {
            if (
              o &&
              Object.keys(o).length === 0 &&
              Object.getPrototypeOf(o) === Object.prototype
            ) {
              log(`${this.context}::get: object is empty!`);
            }

            if (!skipTTL && o.timestamp) {
              const diff = Date.now() - o.timestamp;
              if (diff > NC_REDIS_GRACE_TTL * 1000) {
                await this.execRefreshTTL(key);
              }
            }

            return Promise.resolve(o);
          }
        } catch (e) {
          // A plain string read as a string isn't a bad value.
          if (type !== CacheGetType.TYPE_STRING) {
            logger.error(`Bad value stored for key ${key} : ${res}`);
          }
          return Promise.resolve(res);
        }
      }
      return Promise.resolve(res);
    }
  }

  // @ts-ignore
  async get(key: string, type: string): Promise<any> {
    return this.getRaw(key, type).then((res) => {
      if (res && res.value) {
        return res.value;
      }
      return res;
    });
  }

  // @ts-ignore
  async set(
    key: string,
    value: any,
    options: {
      // when we prepare beforehand, we don't need to prepare again
      skipPrepare?: boolean;
      // timestamp for the value, if not provided, it will be set to current time
      timestamp?: number;
    } = {
      skipPrepare: false,
    },
  ): Promise<any> {
    const { skipPrepare, timestamp } = options;

    if (typeof value !== 'undefined' && value) {
      log(
        `${this.context}::set: setting key ${key} with value ${this.stringify(
          value,
        )}`,
      );

      // if provided value is an array store it as a set
      if (Array.isArray(value) && value.length) {
        return new Promise((resolve) => {
          this.client
            .pipeline()
            .sadd(key, value)
            // - 60 seconds to avoid expiring list before any of its children
            .expire(key, NC_REDIS_TTL - 60)
            .exec((err) => {
              if (err) {
                logger.error(
                  `${
                    this.context
                  }::set: error setting key ${key} with value ${this.stringify(
                    value,
                  )}`,
                );
              }
              resolve(true);
            });
        });
      }

      if (!skipPrepare) {
        // try to get old key value
        const keyValue = await this.getRaw(key);
        // prepare new key value
        value = this.prepareValue({
          value,
          parentKeys: this.getParents(keyValue),
          timestamp,
        });
      }

      // Siblings in the key's lists keep their TTL: rewriting them here made
      // each write O(list size). Stale reads realign a list (refreshTTL).
      return this.client
        .set(
          key,
          JSON.stringify(value, getCircularReplacer()),
          'EX',
          NC_REDIS_TTL,
        )
        .then(() => true);
    } else {
      log(`${this.context}::set: value is empty for ${key}. Skipping ...`);
      return Promise.resolve(true);
    }
  }

  // @ts-ignore
  async setExpiring(
    key: string,
    value: any,
    seconds: number,
    options: {
      // when we prepare beforehand, we don't need to prepare again
      skipPrepare?: boolean;
      // timestamp for the value, if not provided, it will be set to current time
      timestamp?: number;
    } = {
      skipPrepare: false,
    },
  ): Promise<any> {
    const { skipPrepare, timestamp } = options;

    if (typeof value !== 'undefined' && value) {
      log(
        `${
          this.context
        }::setExpiring: setting key ${key} with value ${this.stringify(value)}`,
      );

      if (Array.isArray(value) && value.length) {
        return new Promise((resolve) => {
          this.client
            .pipeline()
            .sadd(key, value)
            .expire(key, seconds)
            .exec((err) => {
              if (err) {
                logger.error(
                  `${
                    this.context
                  }::set: error setting key ${key} with value ${this.stringify(
                    value,
                  )}`,
                );
              }
              resolve(true);
            });
        });
      }

      if (!skipPrepare) {
        // try to get old key value
        const keyValue = await this.getRaw(key);
        // prepare new key value
        value = this.prepareValue({
          value,
          parentKeys: this.getParents(keyValue),
          timestamp,
        });
      }

      return this.client.set(
        key,
        JSON.stringify(value, getCircularReplacer()),
        'EX',
        seconds,
      );
    } else {
      log(`${this.context}::set: value is empty for ${key}. Skipping ...`);
      return Promise.resolve(true);
    }
  }

  // values in key order, null for a miss; unlike get, it never refreshes a TTL
  async getMany(keys: string[]): Promise<any[]> {
    if (!keys.length) return [];
    const values = await this.client.mget(keys);
    return values.map((res, i) => {
      if (!res) return null;
      try {
        const o = JSON.parse(res);
        if (o && typeof o === 'object' && o.value) return o.value;
        return o;
      } catch (e) {
        logger.error(`Bad value stored for key ${keys[i]} : ${res}`);
        return res;
      }
    });
  }

  // one round trip, resolving each entry's write error (null when written);
  // keys written here keep no parent keys, so they can't be list members
  async setExpiringMany(
    entries: { key: string; value: any; seconds: number }[],
  ): Promise<(Error | null)[]> {
    if (!entries.length) return [];
    const pipeline = this.client.pipeline();
    for (const { key, value, seconds } of entries) {
      pipeline.set(
        key,
        JSON.stringify(
          this.prepareValue({ value, parentKeys: [] }),
          getCircularReplacer(),
        ),
        'EX',
        seconds,
      );
    }
    const results = await pipeline.exec();
    return results.map(([err]) => err);
  }

  // @ts-ignore
  async incrby(key: string, value = 1): Promise<any> {
    return this.client.incrby(key, value);
  }

  async incrbyExpiring(
    key: string,
    value: number,
    seconds: number,
  ): Promise<number> {
    const results = await this.client
      .pipeline()
      .incrby(key, value)
      .expire(key, seconds)
      .exec();
    if (!results || !results[0]) return value;
    const [err, total] = results[0];
    if (err) throw err;
    return Number(total);
  }

  async setIfNotExist(
    key: string,
    value: string,
    seconds: number,
  ): Promise<boolean> {
    const res = await this.client.set(key, value, 'EX', seconds, 'NX');
    return res === 'OK';
  }

  /** Re-arms `key`'s expiry while it still holds `value`, atomically. */
  async expireIfValue(
    key: string,
    value: string,
    seconds: number,
  ): Promise<boolean> {
    const res = await this.client.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then
         return redis.call('EXPIRE', KEYS[1], ARGV[2])
       end
       return 0`,
      1,
      key,
      value,
      String(seconds),
    );
    return Number(res) === 1;
  }

  /** Deletes `key` only while it still holds `value`, atomically. */
  async delIfValue(key: string, value: string): Promise<boolean> {
    const res = await this.client.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then
         return redis.call('DEL', KEYS[1])
       end
       return 0`,
      1,
      key,
      value,
    );
    return Number(res) === 1;
  }

  /**
   * Atomic take-one-from-a-set.
   *
   * `setIfNotExist` claims ONE known key; this claims one of N interchangeable
   * members without knowing which. Read-then-remove cannot substitute: two
   * nodes would read the same member before either removed it, and both would
   * believe they own it exclusively.
   */
  async spop(key: string): Promise<string | null> {
    const res = await this.client.spop(key);
    return typeof res === 'string' ? res : null;
  }

  async sadd(key: string, members: string[]): Promise<number> {
    if (!members.length) return 0;
    return this.client.sadd(key, ...members);
  }

  async srem(key: string, members: string[]): Promise<number> {
    if (!members.length) return 0;
    return this.client.srem(key, ...members);
  }

  async scard(key: string): Promise<number> {
    return this.client.scard(key);
  }

  async smembers(key: string): Promise<string[]> {
    return this.client.smembers(key);
  }

  async sunion(keys: string[]): Promise<string[]> {
    return this.client.sunion(...keys);
  }

  /**
   * Sorted-set ops, for windows that have to survive a caller dying.
   *
   * A plain counter cannot: a process killed between increment and decrement
   * leaks a count that nothing gives back, and nothing can tell a leak apart
   * from real load. Scoring each entry by timestamp makes the leak age out on
   * its own — dropping the window's tail is the repair.
   */
  async zadd(key: string, score: number, member: string): Promise<number> {
    return this.client.zadd(key, String(score), member);
  }

  async zrem(key: string, member: string): Promise<number> {
    return this.client.zrem(key, member);
  }

  async zcard(key: string): Promise<number> {
    return this.client.zcard(key);
  }

  async zremrangebyscore(
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<number> {
    return this.client.zremrangebyscore(key, min, max);
  }

  async getList(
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
    // remove null from arrays
    subKeys = subKeys.filter((k) => k);
    // e.g. key = nc:<orgs>:<scope>:<project_id_1>:<source_id_1>:list
    const key =
      subKeys.length === 0
        ? `${scope}:list`
        : `${scope}:${subKeys.join(':')}:list`;
    // e.g. arr = ["nc:<orgs>:<scope>:<model_id_1>", "nc:<orgs>:<scope>:<model_id_2>"]
    const arr = (await this.get(key, CacheGetType.TYPE_ARRAY)) || [];
    log(`${this.context}::getList: getting list with key ${key}`);
    const isNoneList = arr.length && arr.includes('NONE');

    if (isNoneList || !arr.length) {
      return Promise.resolve({
        list: [],
        isNoneList,
      });
    }

    log(`${this.context}::getList: getting list with keys ${arr}`);
    const values = await this.client.mget(arr);
    return this.resolveList(key, arr, values, isNoneList, orderBy);
  }

  /** `getList` for several lists in two round trips: their members, then every value. */
  async getLists(
    lists: { scope: string; subKeys: string[] }[],
  ): Promise<{ list: any[]; isNoneList: boolean }[]> {
    if (!lists.length) return [];
    const keys = lists.map(({ scope, subKeys }) => {
      const parts = subKeys.filter((k) => k);
      return parts.length
        ? `${scope}:${parts.join(':')}:list`
        : `${scope}:list`;
    });
    const pipeline = this.client.pipeline();
    for (const key of keys) pipeline.smembers(key);
    const members = (await pipeline.exec()).map(([err, arr]) =>
      err ? [] : (arr as string[]),
    );
    const isNone = members.map((arr) => arr.includes('NONE'));
    const wanted = members.flatMap((arr, i) => (isNone[i] ? [] : arr));
    const values = wanted.length ? await this.client.mget(wanted) : [];
    let at = 0;
    return Promise.all(
      keys.map((key, i) => {
        const arr = members[i];
        if (isNone[i] || !arr.length) {
          return { list: [], isNoneList: isNone[i] };
        }
        const own = values.slice(at, (at += arr.length));
        return this.resolveList(key, arr, own, false);
      }),
    );
  }

  private async resolveList(
    key: string,
    arr: string[],
    values: (string | null)[],
    isNoneList: boolean,
    orderBy?: {
      key: string;
      dir?: 'asc' | 'desc';
      isString?: boolean;
    },
  ): Promise<{ list: any[]; isNoneList: boolean }> {
    if (values.some((v) => v === null)) {
      // FALLBACK: a list references a key that has since expired/been evicted.
      // Detected, handled and recovered from below (the stale list is
      // invalidated — parents and children deep-deleted — and the caller
      // refetches from the DB), so this needs no operator action — log at
      // warn, not error.
      logger.warn(
        `${this.context}::getList: missing value for ${key}, invalidating list (will refetch from DB)`,
      );
      const allParents = [];
      // get all parents from children
      values.forEach((v) => {
        if (v) {
          try {
            const o = JSON.parse(v);
            if (typeof o === 'object') {
              allParents.push(...this.getParents(o));
            }
          } catch (e) {
            logger.error(
              `${this.context}::getList: Bad value stored for key ${
                arr[0]
              } : ${this.stringify(v)}`,
            );
          }
        }
      });
      // remove duplicates
      const uniqueParents = [...new Set(allParents)];
      // delete all parents and children
      await Promise.all(
        uniqueParents.map(async (p) => {
          await this.deepDel(p, CacheDelDirection.PARENT_TO_CHILD);
        }),
      );
      return Promise.resolve({
        list: [],
        isNoneList,
      });
    }

    // Members are written one at a time, so any of them can be the stale one.
    let stale = false;
    const list = values.map((res, i) => {
      try {
        const o = JSON.parse(res);
        if (typeof o === 'object') {
          if (o && Date.now() - o.timestamp > NC_REDIS_GRACE_TTL * 1000) {
            stale = true;
          }
          return o.value;
        }
      } catch (e) {
        logger.error(
          `${this.context}::getList: Bad value stored for key ${arr[i]} : ${res}`,
        );
        return res;
      }
      return res;
    });

    if (stale) {
      await this.execRefreshTTL(key);
    }

    if (orderBy?.key) {
      list.sort(compareByKey(orderBy.key, orderBy));
    }

    return {
      list,
      isNoneList,
    };
  }

  async setList(
    scope: string,
    subListKeys: string[],
    list: any[],
    props: string[] = [],
  ): Promise<boolean> {
    // remove null from arrays
    subListKeys = subListKeys.filter((k) => k);
    // construct key for List
    // e.g. nc:<orgs>:<scope>:<project_id_1>:<source_id_1>:list
    const listKey =
      subListKeys.length === 0
        ? `${scope}:list`
        : `${scope}:${subListKeys.join(':')}:list`;
    if (!list.length) {
      // Set NONE here so that it won't hit the DB on each page load
      return this.set(listKey, ['NONE']);
    }

    // timestamp for list
    const timestamp = Date.now();

    // remove existing list
    await this.deepDel(listKey, CacheDelDirection.PARENT_TO_CHILD);
    const listOfGetKeys = [];

    for (const o of list) {
      // construct key for Get
      let getKey = `${scope}:${o.id}`;
      if (props.length) {
        const propValues = props.map((p) => o[p]);
        // e.g. nc:<orgs>:<scope>:<prop_value_1>:<prop_value_2>
        getKey = `${scope}:${propValues.join(':')}`;
      }
      log(`${this.context}::setList: get key ${getKey}`);
      // get key
      let rawValue = await this.getRaw(getKey, CacheGetType.TYPE_OBJECT);
      if (rawValue) {
        log(`${this.context}::setList: preparing key ${getKey}`);
        // prepare key
        rawValue = this.prepareValue({
          value: o,
          parentKeys: this.getParents(rawValue),
          newKey: listKey,
          timestamp,
        });
      } else {
        rawValue = this.prepareValue({
          value: o,
          parentKeys: [listKey],
          timestamp,
        });
      }
      // set key
      log(`${this.context}::setList: setting key ${getKey}`);
      await this.set(getKey, rawValue, {
        skipPrepare: true,
        timestamp,
      });
      // push key to list
      listOfGetKeys.push(getKey);
    }
    // set list
    log(`${this.context}::setList: setting list with key ${listKey}`);
    return this.set(listKey, listOfGetKeys);
  }

  async deepDel(key: string, direction: string): Promise<boolean> {
    log(`${this.context}::deepDel: choose direction ${direction}`);
    if (direction === CacheDelDirection.CHILD_TO_PARENT) {
      const childKey = await this.getRaw(key, CacheGetType.TYPE_OBJECT);
      // given a child key, delete all keys in corresponding parent lists
      const scopeList = this.getParents(childKey);
      for (const listKey of scopeList) {
        // SREM, not read + delete + re-add: that dropped keys a concurrent
        // append added in between, leaving them pointing at a list without them.
        log(`${this.context}::deepDel: remove ${key} from ${listKey}`);
        await this.client.srem(listKey, key);
      }
      log(`${this.context}::deepDel: remove key ${key}`);
      return await this.del(key);
    } else if (direction === CacheDelDirection.PARENT_TO_CHILD) {
      key = /:list$/.test(key) ? key : `${key}:list`;
      // given a list key, delete all the children
      const listOfChildren = await this.get(key, CacheGetType.TYPE_ARRAY);
      // delete each child key
      await this.del(listOfChildren);
      // delete list key
      return await this.del(key);
    } else {
      log(`Invalid deepDel direction found : ${direction}`);
      return Promise.resolve(false);
    }
  }

  async appendToList(
    scope: string,
    subListKeys: string[],
    key: string,
  ): Promise<boolean> {
    // remove null from arrays
    subListKeys = subListKeys.filter((k) => k);
    // e.g. key = nc:<orgs>:<scope>:<project_id_1>:<source_id_1>:list
    const listKey =
      subListKeys.length === 0
        ? `${scope}:list`
        : `${scope}:${subListKeys.join(':')}:list`;
    log(`${this.context}::appendToList: append key ${key} to ${listKey}`);
    // SCARD, not SMEMBERS: reading the whole list on each append made n
    // appends O(n^2).
    if (!(await this.client.scard(listKey))) {
      return false;
    }

    log(`${this.context}::appendToList: get key ${key}`);
    // get Get Key
    const rawValue = await this.getRaw(key, CacheGetType.TYPE_OBJECT);
    log(`${this.context}::appendToList: preparing key ${key}`);
    if (!rawValue) {
      // FALLBACK: this is to get rid of all keys that would be effected by this (should never happen)
      logger.error(`${this.context}::appendToList: value is empty for ${key}`);
      const allParents = [];
      // get all children
      const listValues = await this.getList(scope, subListKeys);
      // get all parents from children
      listValues.list.forEach((v) => {
        allParents.push(...this.getParents(v));
      });
      // remove duplicates
      const uniqueParents = [...new Set(allParents)];
      // delete all parents and children
      await Promise.all(
        uniqueParents.map(async (p) => {
          await this.deepDel(p, CacheDelDirection.PARENT_TO_CHILD);
        }),
      );
      // The list can't take the key, so drop it (NONE included) for a DB refetch.
      await this.del(listKey);
      return false;
    }
    // prepare Get Key
    const preparedValue = this.prepareValue({
      value: rawValue.value ?? rawValue,
      parentKeys: this.getParents(rawValue),
      newKey: listKey,
    });
    // set Get Key
    log(`${this.context}::appendToList: setting key ${key}`);
    await this.set(key, preparedValue, {
      skipPrepare: true,
    });

    // Add only the new key; re-sending the whole list made n appends O(n^2).
    // Atomic so a list invalidated since the check above isn't recreated
    // holding only this key, which getList would serve as complete.
    try {
      const added = await this.client.eval(
        `if redis.call('SCARD', KEYS[1]) == 0 then
           return 0
         end
         redis.call('SREM', KEYS[1], 'NONE')
         redis.call('SADD', KEYS[1], ARGV[1])
         if redis.call('TTL', KEYS[1]) < 0 then
           redis.call('EXPIRE', KEYS[1], ARGV[2])
         end
         return 1`,
        1,
        listKey,
        key,
        // Only a list re-created by clearing NONE gets a TTL here; an existing
        // list keeps its own, so it never outlives its older members.
        String(NC_REDIS_TTL - 60),
      );
      return Number(added) === 1;
    } catch (e) {
      logger.error(
        `${this.context}::appendToList: error adding ${key} to ${listKey}`,
      );
      return false;
    }
  }

  /**
   * Caches newly created entries and adds them all to their list, guarded like
   * {@link appendToList}: a list that is gone stays gone, and the entries are
   * then not cached either — the next getList miss reloads them. The entries
   * get the list as their only parent, so use it only for keys not cached
   * before.
   *
   * `expectedSize` is how many members the list should hold before the add;
   * a list of any other size is stale or changed concurrently, and is dropped.
   */
  async appendManyToList(
    scope: string,
    subListKeys: string[],
    entries: { key: string; value: any }[],
    expectedSize?: number,
  ): Promise<boolean> {
    if (!entries.length) return false;
    subListKeys = subListKeys.filter((k) => k);
    const listKey =
      subListKeys.length === 0
        ? `${scope}:list`
        : `${scope}:${subListKeys.join(':')}:list`;
    log(
      `${this.context}::appendManyToList: append ${entries.length} keys to ${listKey}`,
    );

    if (!(await this.client.scard(listKey))) {
      return false;
    }

    const timestamp = Date.now();
    for (let i = 0; i < entries.length; i += 1000) {
      const pipeline = this.client.pipeline();
      for (const { key, value } of entries.slice(i, i + 1000)) {
        pipeline.set(
          key,
          JSON.stringify(
            this.prepareValue({ value, parentKeys: [listKey], timestamp }),
            getCircularReplacer(),
          ),
          'EX',
          NC_REDIS_TTL,
        );
      }
      const results = await pipeline.exec();
      if (results?.some(([err]) => err)) {
        logger.error(
          `${this.context}::appendManyToList: error setting keys for ${listKey}`,
        );
      }
    }

    // One script, so the whole batch lands in the list or none of it does;
    // a refused batch deletes its entries in the same step.
    try {
      const added = await this.client.eval(
        `local unpack = unpack or table.unpack
         local function chunk(i)
           return unpack(ARGV, i, math.min(i + 999, #ARGV))
         end
         local size = redis.call('SCARD', KEYS[1])
         local stale = size > 0 and ARGV[2] ~= '' and
           size - redis.call('SISMEMBER', KEYS[1], 'NONE') ~= tonumber(ARGV[2])
         if size == 0 or stale then
           if stale then
             redis.call('DEL', KEYS[1])
           end
           for i = 3, #ARGV, 1000 do
             redis.call('DEL', chunk(i))
           end
           return 0
         end
         redis.call('SREM', KEYS[1], 'NONE')
         for i = 3, #ARGV, 1000 do
           redis.call('SADD', KEYS[1], chunk(i))
         end
         if redis.call('TTL', KEYS[1]) < 0 then
           redis.call('EXPIRE', KEYS[1], ARGV[1])
         end
         return 1`,
        1,
        listKey,
        // Only a list re-created by clearing NONE gets a TTL here; an existing
        // list keeps its own, so it never outlives its older members.
        String(NC_REDIS_TTL - 60),
        expectedSize === undefined ? '' : String(expectedSize),
        ...entries.map(({ key }) => key),
      );
      return Number(added) === 1;
    } catch (e) {
      logger.error(
        `${this.context}::appendManyToList: error adding keys to ${listKey}`,
      );
      for (let i = 0; i < entries.length; i += 1000) {
        await this.del(entries.slice(i, i + 1000).map(({ key }) => key));
      }
      return false;
    }
  }

  async update(key: string, value: any): Promise<boolean> {
    let o = await this.get(key, CacheGetType.TYPE_OBJECT);
    if (o) {
      // update data
      o = { ...o, ...value };
      // set cache
      await this.set(key, o);
    }
    return true;
  }

  // wrap value with metadata
  prepareValue(args: {
    value: any;
    parentKeys: string[];
    newKey?: string;
    timestamp?: number;
  }) {
    const { value, parentKeys, newKey, timestamp } = args;

    if (newKey && !parentKeys.includes(newKey)) {
      parentKeys.push(newKey);
    }

    const cacheObj = {
      value,
      parentKeys,
      timestamp: timestamp || Date.now(),
    };

    return cacheObj;
  }

  getParents(rawValue) {
    if (rawValue && rawValue.parentKeys) {
      return rawValue.parentKeys;
    } else if (!rawValue) {
      return [];
    } else {
      logger.error(
        `${this.context}::getParents: parentKeys not found ${JSON.stringify(
          rawValue,
        )}`,
      );
      return [];
    }
  }

  async execRefreshTTL(keys: string, timestamp?: number): Promise<void> {
    const p = await this.refreshTTL(this.client.pipeline(), keys, timestamp);
    await p.exec();
  }

  async refreshTTL(
    pipeline: ChainableCommander,
    key: string,
    timestamp?: number,
    // members rewritten by the parent lists walked so far
    refreshed = new Set<string>(),
  ): Promise<ChainableCommander> {
    log(`${this.context}::refreshTTL: refreshing TTL for ${key}`);
    const isParent = /:list$/.test(key);
    timestamp = timestamp || Date.now();
    if (isParent) {
      const list =
        (await this.getRaw(key, CacheGetType.TYPE_ARRAY, true)) || [];
      if (list && list.length) {
        const listValues = await this.client.mget(list);
        for (const [i, v] of listValues.entries()) {
          const key = list[i];
          if (v) {
            refreshed.add(key);
            try {
              const o = JSON.parse(v);
              if (typeof o === 'object') {
                if (o.timestamp !== timestamp) {
                  o.timestamp = timestamp;
                  pipeline.set(
                    key,
                    JSON.stringify(o, getCircularReplacer()),
                    'EX',
                    NC_REDIS_TTL,
                  );
                }
              }
            } catch (e) {
              logger.error(
                `${
                  this.context
                }::refreshTTL: Bad value stored for key ${key} : ${this.stringify(
                  v,
                )}`,
              );
            }
          }
        }
        pipeline.expire(key, NC_REDIS_TTL - 60);
      }
    } else {
      const rawValue = await this.getRaw(key, null, true);
      if (rawValue) {
        if (rawValue.parentKeys && rawValue.parentKeys.length) {
          for (const parent of rawValue.parentKeys) {
            pipeline = await this.refreshTTL(
              pipeline,
              parent,
              timestamp,
              refreshed,
            );
          }
        }
        // No parent list holds the key (none named, or a list lost it): left
        // stale, every read of it would rewrite those lists again.
        if (!refreshed.has(key)) {
          if (rawValue.timestamp !== timestamp) {
            rawValue.timestamp = timestamp;
            pipeline.set(
              key,
              JSON.stringify(rawValue, getCircularReplacer()),
              'EX',
              NC_REDIS_TTL,
            );
          }
        }
      }
    }

    return pipeline;
  }

  async setHash(
    key: string,
    hash: Record<string, any>,
    options: {
      ttl?: number;
    } = {},
  ) {
    log(`${this.context}::setHash: setting hash ${key}`);
    const { ttl } = options;
    if (ttl) {
      await this.client.hset(key, hash);
      await this.client.expire(key, ttl);
    }

    return this.client.hset(key, hash);
  }

  async getHash(key: string): Promise<Record<string, string | number> | null> {
    log(`${this.context}::getHash: getting hash ${key}`);
    const hash = await this.client.hgetall(key);
    if (hash && Object.keys(hash).length) {
      return hash;
    }
    return null;
  }

  async getHashField(key: string, field: string): Promise<string> {
    log(`${this.context}::getHashField: getting hash ${key} field ${field}`);
    return await this.client.hget(key, field);
  }

  async setHashField(key: string, field: string, value: string | number) {
    log(`${this.context}::setHashField: setting hash ${key} field ${field}`);
    return await this.client.hset(key, field, value);
  }

  async incrHashField(
    key: string,
    field: string,
    value: number,
  ): Promise<number> {
    log(
      `${this.context}::incrHashField: incrementing hash ${key} field ${field}`,
    );

    return new Promise((resolve) => {
      this.client.hincrby(key, field, value, (err, res) => {
        if (err) {
          resolve(0);
        } else {
          resolve(+Promise.resolve(res));
        }
      });
    });
  }

  async delHashField(key: string, field: string): Promise<boolean> {
    log(`${this.context}::delHashField: deleting hash ${key} field ${field}`);
    return !!(await this.client.hdel(key, field));
  }

  async expireHash(key: string, ttl: number): Promise<boolean> {
    log(`${this.context}::expireHash: setting TTL ${ttl}s on hash ${key}`);
    return !!(await this.client.expire(key, ttl));
  }

  async processPattern(
    pattern: string,
    callback: (key: string) => Promise<void>,
    options?: {
      count?: number;
      type?: string;
      raw?: boolean;
      batch?: false;
    },
  ): Promise<void>;
  async processPattern(
    pattern: string,
    callback: (keys: string[]) => Promise<void>,
    options: {
      count?: number;
      type?: string;
      raw?: boolean;
      batch: true;
    },
  ): Promise<void>;
  async processPattern(
    pattern: string,
    callback: (key: any) => Promise<void>,
    options: {
      count?: number;
      type?: string;
      batch?: boolean;
      raw?: boolean;
    } = {
      batch: false,
      raw: false,
    },
  ): Promise<void> {
    log(`${this.context}::processPattern: processing pattern ${pattern}`);
    const stream = this.client.scanStream({
      match: pattern,
      count: options.count || 10,
      type: options.type,
    });

    return new Promise((resolve, reject) => {
      stream.on('data', async (keys: string[]) => {
        if (options.batch) {
          await callback(
            options.raw
              ? keys
              : keys.map((k) => k.replace(`${this.prefix}:`, '')),
          );
        } else {
          for (const key of keys) {
            logger.log(`Processing key: ${key}`);
            await callback(
              options.raw ? key : key.replace(`${this.prefix}:`, ''),
            );
          }
        }
      });

      stream.on('end', () => {
        resolve();
      });

      stream.on('error', (err) => {
        logger.error(`Error processing pattern ${pattern}: ${err}`);
        reject(err);
      });
    });
  }

  async keyExists(key: string): Promise<boolean> {
    log(`${this.context}::keyExists: checking if key ${key} exists`);
    return this.client.exists(key).then((r) => r === 1);
  }

  async destroy(): Promise<boolean> {
    log('${this.context}::destroy: destroy redis');
    return this.client.flushdb().then((r) => r === 'OK');
  }

  async export(): Promise<any> {
    log('${this.context}::export: export data');
    const data = await this.client.keys('*');
    const res = {};
    return await Promise.all(
      data.map(async (k) => {
        res[k] = await this.get(
          k,
          k.slice(-4) === 'list'
            ? CacheGetType.TYPE_ARRAY
            : CacheGetType.TYPE_OBJECT,
        );
      }),
    ).then(() => {
      return res;
    });
  }

  // function to stringify value if having null prototype
  private stringify(value: any) {
    if (Object.prototype.hasOwnProperty.call(value, 'toString')) {
      return value;
    }
    return JSON.stringify(value, getCircularReplacer());
  }
}
