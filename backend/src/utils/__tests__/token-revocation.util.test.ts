import {
  clearTokenRevocationState,
  isAccessTokenRevoked,
  revokeAccessToken,
  TokenRevocationRedisClient,
} from '../token-revocation.util';
import { getRedisClient, getRedisUrl } from '../redis.util';

function createFakeRedis(
  overrides: Partial<TokenRevocationRedisClient> = {},
): TokenRevocationRedisClient {
  return {
    set: jest.fn().mockResolvedValue('OK'),
    get: jest.fn().mockResolvedValue(null),
    ...overrides,
  };
}

describe('token revocation util', () => {
  const now = 1_700_000_000_000;
  const futureExp = Math.floor(now / 1000) + 900;

  beforeEach(() => {
    clearTokenRevocationState();
    jest.clearAllMocks();
  });

  it('reads and normalizes REDIS_URL', () => {
    expect(getRedisUrl({} as NodeJS.ProcessEnv)).toBeNull();
    expect(getRedisUrl({ REDIS_URL: '   ' } as NodeJS.ProcessEnv)).toBeNull();
    expect(getRedisUrl({ REDIS_URL: ' redis://redis:6379 ' } as NodeJS.ProcessEnv)).toBe(
      'redis://redis:6379',
    );
    expect(getRedisClient({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it('revokes a token in memory when Redis is not configured', async () => {
    const payload = { jti: 'jti-1', exp: futureExp };

    await expect(isAccessTokenRevoked(payload, now, null)).resolves.toBe(false);

    await revokeAccessToken(payload, now, null);

    await expect(isAccessTokenRevoked(payload, now, null)).resolves.toBe(true);
  });

  it('writes the denylist entry to Redis with TTL equal to remaining lifetime', async () => {
    const redis = createFakeRedis();
    const payload = { jti: 'jti-2', exp: futureExp };

    await revokeAccessToken(payload, now, redis);

    expect(redis.set).toHaveBeenCalledWith('auth:denylist:jti-2', '1', 'EX', 900);
    await expect(isAccessTokenRevoked(payload, now, redis)).resolves.toBe(true);
  });

  it('ignores tokens without jti or already expired', async () => {
    const redis = createFakeRedis();

    await revokeAccessToken({ exp: futureExp }, now, redis);
    await revokeAccessToken({ jti: 'jti-expired', exp: Math.floor(now / 1000) - 10 }, now, redis);
    await revokeAccessToken(null, now, redis);

    expect(redis.set).not.toHaveBeenCalled();
    await expect(isAccessTokenRevoked({ jti: 'missing' }, now, redis)).resolves.toBe(false);
    await expect(isAccessTokenRevoked(undefined, now, redis)).resolves.toBe(false);
  });

  it('detects a token revoked on another instance via Redis', async () => {
    const redis = createFakeRedis({
      get: jest.fn().mockResolvedValue('1'),
    });

    await expect(
      isAccessTokenRevoked({ jti: 'jti-remote', exp: futureExp }, now, redis),
    ).resolves.toBe(true);
    expect(redis.get).toHaveBeenCalledWith('auth:denylist:jti-remote');
  });

  it('treats an expired local entry as no longer revoked', async () => {
    const payload = { jti: 'jti-short', exp: Math.floor(now / 1000) + 1 };
    await revokeAccessToken(payload, now, null);

    await expect(isAccessTokenRevoked(payload, now + 2000, null)).resolves.toBe(false);
  });

  it('degrades to in-memory checks when Redis fails', async () => {
    const redis = createFakeRedis({
      set: jest.fn().mockRejectedValue(new Error('down')),
      get: jest.fn().mockRejectedValue(new Error('down')),
    });
    const payload = { jti: 'jti-resilient', exp: futureExp };

    await expect(revokeAccessToken(payload, now, redis)).resolves.toBeUndefined();
    await expect(isAccessTokenRevoked(payload, now, redis)).resolves.toBe(true);

    // 未在本地记录的 jti，Redis 故障时按未吊销处理（可用性优先）
    await expect(
      isAccessTokenRevoked({ jti: 'jti-unknown', exp: futureExp }, now, redis),
    ).resolves.toBe(false);
  });

  it('does not query Redis for payloads without jti', async () => {
    const redis = createFakeRedis();
    await expect(isAccessTokenRevoked({ exp: futureExp }, now, redis)).resolves.toBe(false);
    expect(redis.get).not.toHaveBeenCalled();
  });
});
