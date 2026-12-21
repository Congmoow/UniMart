import type { ImageOptimizeEventV1 } from '@unimart/shared';
import {
  IMAGE_OPTIMIZE_EVENT_VERSION,
  validateImageOptimizeEvent,
} from '@unimart/shared';
import { getRedisClient } from './redis.util';

export const DEFAULT_IMAGE_OPTIMIZE_STREAM = 'unimart:image:optimize';
const MAX_STREAM_LENGTH = 10000;

export type ImageUploadKind = ImageOptimizeEventV1['kind'];

export type ImageOptimizationJob = Omit<ImageOptimizeEventV1, 'version'>;

export interface ImageQueueRedisClient {
  xadd(
    key: string,
    ...args: (string | number)[]
  ): Promise<string | null>;
}

export function getImageOptimizeStream(env: NodeJS.ProcessEnv = process.env): string {
  return env.IMAGE_OPTIMIZE_STREAM?.trim() || DEFAULT_IMAGE_OPTIMIZE_STREAM;
}

/**
 * 上传成功后投递图片压缩任务到 Redis Stream（由 Go Worker 消费）。
 * 队列不可用时静默返回 false：上传本身仍然成功，后续可由离线任务补压。
 */
export async function enqueueImageOptimization(
  job: ImageOptimizationJob,
  redis: ImageQueueRedisClient | null = getRedisClient(),
): Promise<boolean> {
  const event = { ...job, version: IMAGE_OPTIMIZE_EVENT_VERSION };
  if (!redis || !validateImageOptimizeEvent(event)) {
    return false;
  }

  try {
    await redis.xadd(
      getImageOptimizeStream(),
      'MAXLEN',
      '~',
      MAX_STREAM_LENGTH,
      '*',
      'version',
      IMAGE_OPTIMIZE_EVENT_VERSION,
      'path',
      job.path,
      'kind',
      job.kind,
      'filename',
      job.filename,
    );
    return true;
  } catch {
    return false;
  }
}
