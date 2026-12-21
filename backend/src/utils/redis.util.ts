import Redis from 'ioredis';

let redisClient: Redis | null = null;
let lastErrorMessage = '';

/**
 * 读取 Redis 连接串；未配置时后端自动降级为进程内存储（适用于单实例/本地开发）。
 */
export function getRedisUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const url = env.REDIS_URL?.trim();
  return url || null;
}

/**
 * 获取全局 Redis 客户端单例。
 * 配置了 REDIS_URL 才创建连接；命令在未连接时立即失败（enableOfflineQueue=false），
 * 由调用方捕获后降级为内存实现，避免 Redis 故障拖垮请求。
 */
export function getRedisClient(env: NodeJS.ProcessEnv = process.env): Redis | null {
  const url = getRedisUrl(env);
  if (!url) {
    return null;
  }

  if (!redisClient) {
    redisClient = new Redis(url, {
      connectTimeout: 2000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });

    redisClient.on('error', (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastErrorMessage) {
        lastErrorMessage = message;
        console.warn(`[redis] unavailable, falling back to in-memory store: ${message}`);
      }
    });

    redisClient.on('ready', () => {
      lastErrorMessage = '';
    });
  }

  return redisClient;
}

/**
 * 关闭并重置连接（优雅停机 / 测试用）。
 */
export async function closeRedisClient(): Promise<void> {
  if (!redisClient) {
    return;
  }

  const client = redisClient;
  redisClient = null;

  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
