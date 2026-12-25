import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';

/** One entry per call, scored by when it was made, so old ones just fall off. */
const TAKE_SLOT = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local taken = redis.call('ZCARD', KEYS[1])
if taken < limit then
  redis.call('ZADD', KEYS[1], now, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], window)
  return 0
end
local blocking = redis.call('ZRANGE', KEYS[1], taken - limit, taken - limit, 'WITHSCORES')
return math.max(1, blocking[2] + window - now)
`;

const RELEASE_LOCK = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

@Injectable()
export class RedisService {
  private readonly client: Redis;
  private readonly duplicates: Redis[] = [];

  constructor(private configService: ConfigService) {
    this.client = new Redis(
      this.configService.get<string>('REDIS_URL') || 'redis://localhost:6379',
    );
  }

  /**
   * Called by AppModule once nothing is left that could need Redis. Not a
   * destroy hook: Nest runs those while requests are still being served.
   */
  async close(): Promise<void> {
    await Promise.all(
      [this.client, ...this.duplicates].map(async (client) => {
        // QUIT waits for a connection, which during an outage never comes.
        if (client.status === 'ready') {
          await client.quit().catch(() => undefined);
        }
        client.disconnect();
      }),
    );
  }

  /** A second connection, for work that takes one over. Closed with the rest. */
  duplicate(): Redis {
    const client = this.client.duplicate();
    this.duplicates.push(client);
    return client;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.setex(key, ttlSeconds, value);
    } else {
      await this.client.set(key, value);
    }
  }

  /** Deletes every key matching a glob, a page at a time rather than with KEYS. */
  async delMatching(pattern: string): Promise<void> {
    const stream = this.client.scanStream({ match: pattern, count: 200 });
    for await (const keys of stream as AsyncIterable<string[]>) {
      if (keys.length > 0) {
        await this.client.del(...keys);
      }
    }
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(key);
    return result === 1;
  }

  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  /**
   * Push onto a capped list, newest first, in one round trip. The trim is what
   * makes it a ring buffer: without it the key grows for as long as it lives.
   */
  async pushCapped(
    key: string,
    value: string,
    size: number,
    ttlSeconds: number,
  ): Promise<void> {
    await this.client
      .multi()
      .lpush(key, value)
      .ltrim(key, 0, size - 1)
      .expire(key, ttlSeconds)
      .exec();
  }

  /** Returns the value after the increment, so a caller can act on the count. */
  async increment(key: string, ttlSeconds: number): Promise<number> {
    const [count] = (await this.client
      .multi()
      .incr(key)
      .expire(key, ttlSeconds)
      .exec()) as [[Error | null, number], ...unknown[]];
    return count[1];
  }

  /** The whole list, oldest first, which is the order a reader wants it in. */
  async listOldestFirst(key: string): Promise<string[]> {
    const values = await this.client.lrange(key, 0, -1);
    return values.reverse();
  }

  /**
   * Takes one of `limit` places in any window of `windowMs`, counted across
   * every instance. Returns 0 when a place was taken, else how many
   * milliseconds until one is free. The clock is Redis's, so instances whose
   * own clocks disagree still count alike.
   */
  async takeSlot(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<number> {
    return (await this.client.eval(
      TAKE_SLOT,
      1,
      key,
      limit,
      windowMs,
      randomUUID(),
    )) as number;
  }

  /**
   * Takes a lock that lapses after `ttlMs`, or returns null when somebody has
   * it. The function returned lets it go, unless it had already lapsed and is
   * now somebody else's.
   */
  async tryLock(
    key: string,
    ttlMs: number,
  ): Promise<(() => Promise<void>) | null> {
    const token = randomUUID();
    const taken = await this.client.set(key, token, 'PX', ttlMs, 'NX');
    if (!taken) {
      return null;
    }
    return async () => {
      await this.client.eval(RELEASE_LOCK, 1, key, token);
    };
  }

  /** Expose the underlying ioredis client (used by throttler storage adapter) */
  getClient(): Redis {
    return this.client;
  }
}
