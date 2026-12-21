import { Request, Response } from 'express';
import {
  createRateLimiter,
  readPositiveInt,
  RateLimitRedisClient,
} from '../rate-limit.middleware';
import { TooManyRequestsException } from '../../utils/error.util';

function createMockResponse() {
  return {
    setHeader: jest.fn(),
  } as unknown as Response & { setHeader: jest.Mock };
}

function createMockRequest(ip = '203.0.113.10'): Request {
  return {
    ip,
    socket: { remoteAddress: ip },
  } as unknown as Request;
}

function createFakeRedis(overrides: Partial<RateLimitRedisClient> = {}): RateLimitRedisClient {
  return {
    incr: jest.fn().mockResolvedValue(1),
    pexpire: jest.fn().mockResolvedValue(1),
    pttl: jest.fn().mockResolvedValue(60000),
    ...overrides,
  };
}

describe('rate-limit middleware', () => {
  it('parses positive integers with fallback', () => {
    expect(readPositiveInt('5', 10)).toBe(5);
    expect(readPositiveInt('0', 10)).toBe(10);
    expect(readPositiveInt('abc', 10)).toBe(10);
    expect(readPositiveInt(undefined, 10)).toBe(10);
  });

  it('allows requests up to the limit and rejects the next one with 429 metadata', async () => {
    const middleware = createRateLimiter({
      name: 'unit-memory',
      windowMs: 60000,
      max: 2,
      redisClient: null,
    });

    for (let index = 0; index < 2; index += 1) {
      const res = createMockResponse();
      const next = jest.fn();
      await middleware(createMockRequest(), res, next);

      expect(next).toHaveBeenCalledWith();
      expect(res.setHeader).toHaveBeenCalledWith('RateLimit-Limit', '2');
      expect(res.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', String(2 - index - 1));
    }

    const blockedRes = createMockResponse();
    const blockedNext = jest.fn();
    await middleware(createMockRequest(), blockedRes, blockedNext);

    expect(blockedNext).toHaveBeenCalledWith(expect.any(TooManyRequestsException));
    expect(blockedRes.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', '0');
    expect(blockedRes.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));

    const error = blockedNext.mock.calls[0][0] as TooManyRequestsException;
    expect(error.statusCode).toBe(429);
  });

  it('keeps separate counters per client key and resets after the window', async () => {
    let currentTime = 1_000_000;
    const middleware = createRateLimiter({
      name: 'unit-reset',
      windowMs: 1000,
      max: 1,
      redisClient: null,
      now: () => currentTime,
    });

    const firstNext = jest.fn();
    await middleware(createMockRequest('10.0.0.1'), createMockResponse(), firstNext);
    expect(firstNext).toHaveBeenCalledWith();

    const otherClientNext = jest.fn();
    await middleware(createMockRequest('10.0.0.2'), createMockResponse(), otherClientNext);
    expect(otherClientNext).toHaveBeenCalledWith();

    const blockedNext = jest.fn();
    await middleware(createMockRequest('10.0.0.1'), createMockResponse(), blockedNext);
    expect(blockedNext).toHaveBeenCalledWith(expect.any(TooManyRequestsException));

    currentTime += 1001;
    const resetNext = jest.fn();
    await middleware(createMockRequest('10.0.0.1'), createMockResponse(), resetNext);
    expect(resetNext).toHaveBeenCalledWith();
  });

  it('uses a custom key generator', async () => {
    const keyGenerator = jest.fn((req: Request) => String(req.headers['x-student-id'] ?? req.ip));
    const middleware = createRateLimiter({
      name: 'unit-key',
      windowMs: 60000,
      max: 1,
      keyGenerator,
      redisClient: null,
    });

    const req = createMockRequest();
    req.headers = { 'x-student-id': '20240001' };

    const firstNext = jest.fn();
    await middleware(req, createMockResponse(), firstNext);
    expect(firstNext).toHaveBeenCalledWith();
    expect(keyGenerator).toHaveBeenCalledWith(req);

    const secondNext = jest.fn();
    await middleware(req, createMockResponse(), secondNext);
    expect(secondNext).toHaveBeenCalledWith(expect.any(TooManyRequestsException));
  });

  it('increments a fixed window counter in Redis with TTL on the first hit', async () => {
    const incr = jest
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(3);
    const pttl = jest.fn().mockResolvedValue(45000);
    const pexpire = jest.fn().mockResolvedValue(1);
    const redis = createFakeRedis({ incr, pttl, pexpire });

    const middleware = createRateLimiter({
      name: 'unit-redis',
      windowMs: 60000,
      max: 2,
      redisClient: redis,
    });

    const firstNext = jest.fn();
    await middleware(createMockRequest(), createMockResponse(), firstNext);
    expect(firstNext).toHaveBeenCalledWith();
    expect(incr).toHaveBeenCalledWith('ratelimit:unit-redis:203.0.113.10');
    expect(pexpire).toHaveBeenCalledWith('ratelimit:unit-redis:203.0.113.10', 60000);

    const secondNext = jest.fn();
    await middleware(createMockRequest(), createMockResponse(), secondNext);
    expect(secondNext).toHaveBeenCalledWith();
    expect(pexpire).toHaveBeenCalledTimes(1);

    const blockedRes = createMockResponse();
    const blockedNext = jest.fn();
    await middleware(createMockRequest(), blockedRes, blockedNext);
    expect(blockedNext).toHaveBeenCalledWith(expect.any(TooManyRequestsException));
    expect(blockedRes.setHeader).toHaveBeenCalledWith('Retry-After', '45');
  });

  it('repairs a Redis counter that is missing a TTL', async () => {
    const redis = createFakeRedis({
      incr: jest.fn().mockResolvedValue(5),
      pttl: jest.fn().mockResolvedValue(-1),
      pexpire: jest.fn().mockResolvedValue(1),
    });
    const middleware = createRateLimiter({
      name: 'unit-redis-ttl',
      windowMs: 30000,
      max: 10,
      redisClient: redis,
    });

    const next = jest.fn();
    await middleware(createMockRequest(), createMockResponse(), next);

    expect(redis.pexpire).toHaveBeenCalledWith('ratelimit:unit-redis-ttl:203.0.113.10', 30000);
    expect(next).toHaveBeenCalledWith();
  });

  it('falls back to in-memory counting when Redis throws', async () => {
    const redis = createFakeRedis({
      incr: jest.fn().mockRejectedValue(new Error('redis down')),
    });
    const middleware = createRateLimiter({
      name: 'unit-fallback',
      windowMs: 60000,
      max: 1,
      redisClient: redis,
    });

    const firstNext = jest.fn();
    await middleware(createMockRequest(), createMockResponse(), firstNext);
    expect(firstNext).toHaveBeenCalledWith();

    const secondNext = jest.fn();
    await middleware(createMockRequest(), createMockResponse(), secondNext);
    expect(secondNext).toHaveBeenCalledWith(expect.any(TooManyRequestsException));
  });
});
