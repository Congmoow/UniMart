import type { AuthTokenPayload } from '@unimart/shared';
import { getRedisClient } from './redis.util';

const DENYLIST_KEY_PREFIX = 'auth:denylist:';
const MAX_MEMORY_ENTRIES = 10000;

export interface TokenRevocationRedisClient {
  set(key: string, value: string, expiryMode: 'EX', seconds: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

type RevocableTokenPayload = Pick<AuthTokenPayload, 'jti' | 'exp'>;

// jti -> 过期时间戳（毫秒）。Redis 不可用时作为本地缓存/降级存储。
const memoryDenylist = new Map<string, number>();

function pruneExpired(now: number): void {
  if (memoryDenylist.size < MAX_MEMORY_ENTRIES) {
    return;
  }

  for (const [jti, expiresAt] of memoryDenylist) {
    if (expiresAt <= now) {
      memoryDenylist.delete(jti);
    }
  }
}

/**
 * 吊销单个 access token（登出时调用）。
 * 以 jti 为键写入 Redis 黑名单，TTL 等于令牌剩余有效期；过期令牌无需记录。
 */
export async function revokeAccessToken(
  payload: RevocableTokenPayload | null | undefined,
  now: number = Date.now(),
  redis: TokenRevocationRedisClient | null = getRedisClient(),
): Promise<void> {
  const jti = payload?.jti?.trim();
  const exp = payload?.exp;

  if (!jti || typeof exp !== 'number') {
    return;
  }

  const ttlMs = exp * 1000 - now;
  if (ttlMs <= 0) {
    return;
  }

  pruneExpired(now);
  memoryDenylist.set(jti, exp * 1000);

  if (!redis) {
    return;
  }

  try {
    await redis.set(`${DENYLIST_KEY_PREFIX}${jti}`, '1', 'EX', Math.max(1, Math.ceil(ttlMs / 1000)));
  } catch {
    // Redis 写入失败时保留本地黑名单（单实例仍生效）
  }
}

/**
 * 判断 access token 是否已被吊销。
 * 先查本地黑名单（快速命中），再查 Redis（跨实例共享）；Redis 故障时按未吊销处理，保证可用性。
 */
export async function isAccessTokenRevoked(
  payload: RevocableTokenPayload | null | undefined,
  now: number = Date.now(),
  redis: TokenRevocationRedisClient | null = getRedisClient(),
): Promise<boolean> {
  const jti = payload?.jti?.trim();
  if (!jti) {
    return false;
  }

  const localExpiresAt = memoryDenylist.get(jti);
  if (localExpiresAt !== undefined) {
    if (localExpiresAt > now) {
      return true;
    }
    memoryDenylist.delete(jti);
  }

  if (!redis) {
    return false;
  }

  try {
    const revoked = await redis.get(`${DENYLIST_KEY_PREFIX}${jti}`);
    return revoked !== null;
  } catch {
    return false;
  }
}

/**
 * 清空进程内黑名单（测试用）。
 */
export function clearTokenRevocationState(): void {
  memoryDenylist.clear();
}
