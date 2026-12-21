import { NextFunction, Request, Response } from 'express';
import { TooManyRequestsException } from '../utils/error.util';
import { getRedisClient } from '../utils/redis.util';

export interface RateLimitRedisClient {
  incr(key: string): Promise<number>;
  pexpire(key: string, milliseconds: number): Promise<number>;
  pttl(key: string): Promise<number>;
}

export interface RateLimitOptions {
  /** 限流器名称，用于隔离不同路由的计数桶与 Redis key */
  name: string;
  windowMs: number;
  max: number;
  keyGenerator?: (req: Request) => string;
  /** 显式注入 Redis 客户端（测试用）；不传时使用全局客户端（未配置 REDIS_URL 则为 null） */
  redisClient?: RateLimitRedisClient | null;
  now?: () => number;
}

interface RateLimitState {
  count: number;
  ttlMs: number;
}

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const MAX_MEMORY_BUCKETS = 10000;

export function readPositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value?.trim() ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function defaultKeyGenerator(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function pruneExpiredBuckets(buckets: Map<string, MemoryBucket>, nowMs: number): void {
  if (buckets.size < MAX_MEMORY_BUCKETS) {
    return;
  }

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= nowMs) {
      buckets.delete(key);
    }
  }
}

function incrementMemoryBucket(
  buckets: Map<string, MemoryBucket>,
  key: string,
  windowMs: number,
  nowMs: number,
): RateLimitState {
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= nowMs) {
    pruneExpiredBuckets(buckets, nowMs);
    buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { count: 1, ttlMs: windowMs };
  }

  existing.count += 1;
  return { count: existing.count, ttlMs: existing.resetAt - nowMs };
}

async function incrementRedisBucket(
  redis: RateLimitRedisClient,
  key: string,
  windowMs: number,
): Promise<RateLimitState> {
  const count = await redis.incr(key);
  let ttlMs = await redis.pttl(key);

  // 首次计数（或 key 意外没有过期时间）时补上窗口 TTL
  if (count === 1 || ttlMs < 0) {
    await redis.pexpire(key, windowMs);
    ttlMs = windowMs;
  }

  return { count, ttlMs };
}

/**
 * 固定窗口限流中间件：优先使用 Redis 实现跨实例共享计数，
 * Redis 未配置或调用失败时自动降级为进程内计数。
 */
export function createRateLimiter(options: RateLimitOptions) {
  const { name, windowMs, max } = options;
  const keyGenerator = options.keyGenerator ?? defaultKeyGenerator;
  const now = options.now ?? Date.now;
  const buckets = new Map<string, MemoryBucket>();

  return async function rateLimitMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const clientKey = `${name}:${keyGenerator(req)}`;
    let state: RateLimitState | null = null;

    const redis =
      options.redisClient !== undefined ? options.redisClient : getRedisClient();

    if (redis) {
      try {
        state = await incrementRedisBucket(redis, `ratelimit:${clientKey}`, windowMs);
      } catch {
        state = null;
      }
    }

    if (!state) {
      state = incrementMemoryBucket(buckets, clientKey, windowMs, now());
    }

    const retryAfterSeconds = Math.max(1, Math.ceil(state.ttlMs / 1000));
    const remaining = Math.max(0, max - state.count);

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));

    if (state.count > max) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(new TooManyRequestsException());
      return;
    }

    next();
  };
}
