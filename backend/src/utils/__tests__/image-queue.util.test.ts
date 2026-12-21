import {
  DEFAULT_IMAGE_OPTIMIZE_STREAM,
  enqueueImageOptimization,
  getImageOptimizeStream,
  ImageQueueRedisClient,
} from '../image-queue.util';
import { getRedisClient } from '../redis.util';

jest.mock('../redis.util', () => ({
  getRedisClient: jest.fn(),
}));

describe('image queue util', () => {
  const job = {
    path: 'products/1700000000-abc.jpg',
    kind: 'products' as const,
    filename: '1700000000-abc.jpg',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the default stream name unless IMAGE_OPTIMIZE_STREAM is configured', () => {
    expect(getImageOptimizeStream({} as NodeJS.ProcessEnv)).toBe(DEFAULT_IMAGE_OPTIMIZE_STREAM);
    expect(
      getImageOptimizeStream({ IMAGE_OPTIMIZE_STREAM: ' custom:stream ' } as NodeJS.ProcessEnv),
    ).toBe('custom:stream');
  });

  it('returns false when Redis is not configured', async () => {
    (getRedisClient as jest.Mock).mockReturnValue(null);
    await expect(enqueueImageOptimization(job)).resolves.toBe(false);
  });

  it('adds the job to the stream with a capped length', async () => {
    const xadd = jest.fn().mockResolvedValue('1700000000-0');
    (getRedisClient as jest.Mock).mockReturnValue({ xadd } as unknown as ImageQueueRedisClient);

    await expect(enqueueImageOptimization(job)).resolves.toBe(true);

    expect(xadd).toHaveBeenCalledWith(
      DEFAULT_IMAGE_OPTIMIZE_STREAM,
      'MAXLEN',
      '~',
      10000,
      '*',
      'version',
      1,
      'path',
      'products/1700000000-abc.jpg',
      'kind',
      'products',
      'filename',
      '1700000000-abc.jpg',
    );
  });

  it('rejects jobs that violate the event contract before calling Redis', async () => {
    const xadd = jest.fn().mockResolvedValue('1700000000-0');
    (getRedisClient as jest.Mock).mockReturnValue({ xadd } as unknown as ImageQueueRedisClient);

    await expect(
      enqueueImageOptimization({ ...job, path: '../secret.jpg' }),
    ).resolves.toBe(false);

    expect(xadd).not.toHaveBeenCalled();
  });

  it('returns false instead of failing the upload when Redis rejects', async () => {
    const xadd = jest.fn().mockRejectedValue(new Error('redis down'));
    const redis = { xadd } as unknown as ImageQueueRedisClient;

    await expect(enqueueImageOptimization(job, redis)).resolves.toBe(false);
  });
});
