import { getQueueToken } from '@nestjs/bull';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Job, Queue } from 'bull';
import { CLS_ID, ClsService } from 'nestjs-cls';
import { PinoLogger } from 'nestjs-pino';
import { AvatarCleanupProcessor } from '@/modules/avatar-cleanup/avatar-cleanup.processor';
import { AvatarCleanupRepository } from '@/modules/avatar-cleanup/avatar-cleanup.repository';
import { AvatarCleanupService } from '@/modules/avatar-cleanup/avatar-cleanup.service';
import {
  CLEANUP_JOB,
  CLEANUP_JOB_ID,
  CLEANUP_QUEUE,
} from '@/modules/avatar-cleanup/constants/avatar-cleanup.constants';
import type { AvatarCleanupJob } from '@/modules/avatar-cleanup/types/avatar-cleanup-job';
import { register } from './support/auth.helpers';
import { createTestApp, type TestApp } from './support/test-app';

describe('Avatar cleanup authorization and correlation', () => {
  let context: TestApp | undefined;
  let app: NestFastifyApplication;
  let queue: Queue<AvatarCleanupJob>;
  let add: jest.SpiedFunction<Queue<AvatarCleanupJob>['add']>;

  beforeAll(async () => {
    context = await createTestApp();
    app = context.app;
    queue = app.get<Queue<AvatarCleanupJob>>(getQueueToken(CLEANUP_QUEUE));
  });

  beforeEach(() => {
    add = jest
      .spyOn(queue, 'add')
      .mockResolvedValue({ id: CLEANUP_JOB_ID } as Job<AvatarCleanupJob>);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await context?.close();
  });

  function queuedJob(index = 0) {
    const data = add.mock.calls[index][1];
    return { id: CLEANUP_JOB_ID, data } as Job<AvatarCleanupJob>;
  }

  it.each([undefined, 'Bearer invalid-token'])(
    'returns 401 without a valid token (%p) and never adds a job',
    async (authorization) => {
      const response = await app.inject({
        method: 'POST',
        url: '/avatar-cleanup/run',
        headers: authorization ? { authorization } : {},
      });

      expect(response.statusCode).toBe(401);
      expect(add).not.toHaveBeenCalled();
    },
  );

  it('accepts a regular user and carries the request ID through the job, retries and cleanup logs', async () => {
    const user = await register(app);
    const response = await app.inject({
      method: 'POST',
      url: '/avatar-cleanup/run',
      headers: {
        authorization: `Bearer ${user.tokens.access_token}`,
        'x-request-id': 'cleanup-http-request',
      },
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ jobId: CLEANUP_JOB_ID });
    expect(response.headers['x-request-id']).toBe('cleanup-http-request');
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith(
      CLEANUP_JOB,
      { source: 'http', requestId: 'cleanup-http-request' },
      expect.objectContaining({ jobId: CLEANUP_JOB_ID, attempts: 3 }),
    );

    const info = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation();
    const cls = app.get(ClsService);
    const processor = app.get(AvatarCleanupProcessor);
    await cls.runWith({ [CLS_ID]: 'unrelated-context' }, async () => {
      await processor.process(queuedJob());
      await processor.process(queuedJob());
      expect(cls.getId()).toBe('unrelated-context');
    });

    expect(info).toHaveBeenCalledTimes(4);
    for (const startCall of [1, 3]) {
      expect(info).toHaveBeenNthCalledWith(
        startCall,
        expect.objectContaining({
          event: 'avatar.cleanup.started',
          requestId: 'cleanup-http-request',
          jobId: CLEANUP_JOB_ID,
        }),
        'Avatar cleanup started',
      );
      expect(info).toHaveBeenNthCalledWith(
        startCall + 1,
        expect.objectContaining({
          event: 'avatar.cleanup.finished',
          requestId: 'cleanup-http-request',
        }),
        'Avatar cleanup finished',
      );
    }
  });

  it('uses the generated HTTP request ID when the client omits the header', async () => {
    const user = await register(app);
    const response = await app.inject({
      method: 'POST',
      url: '/avatar-cleanup/run',
      headers: { authorization: `Bearer ${user.tokens.access_token}` },
    });

    expect(response.statusCode).toBe(202);
    expect(response.headers['x-request-id']).toEqual(expect.any(String));
    expect(queuedJob().data.requestId).toBe(response.headers['x-request-id']);
  });

  it('generates independent cron IDs and restores them in concurrent workers', async () => {
    const service = app.get(AvatarCleanupService);
    const cls = app.get(ClsService);
    await cls.runWith({ [CLS_ID]: 'unrelated-http-request' }, async () => {
      await service.enqueue('cron');
      await service.enqueue('cron');
    });
    const first = queuedJob();
    const second = queuedJob(1);
    expect(first.data.source).toBe('cron');
    expect(first.data.requestId).toEqual(expect.any(String));
    expect(first.data.requestId).not.toBe('unrelated-http-request');
    expect(first.data.requestId).not.toBe(second.data.requestId);

    const info = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation();
    const processor = app.get(AvatarCleanupProcessor);
    await Promise.all([processor.process(first), processor.process(second)]);
    for (const job of [first, second]) {
      expect(info).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'avatar.cleanup.started',
          requestId: job.data.requestId,
          jobId: job.id,
        }),
        'Avatar cleanup started',
      );
      expect(info).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'avatar.cleanup.finished',
          requestId: job.data.requestId,
        }),
        'Avatar cleanup finished',
      );
    }
    expect(cls.getId()).toBeUndefined();
  });

  it('keeps the job ID in completion logs when cleanup fails', async () => {
    const error = new Error('Database unavailable');
    jest
      .spyOn(app.get(AvatarCleanupRepository), 'findExpiredBatch')
      .mockRejectedValueOnce(error);
    const info = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation();

    await expect(
      app.get(AvatarCleanupProcessor).process({
        data: { source: 'cron', requestId: 'failed-cleanup' },
      } as Job<AvatarCleanupJob>),
    ).rejects.toThrow(error);
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'failed-cleanup' }),
      'Avatar cleanup finished',
    );
    expect(app.get(ClsService).getId()).toBeUndefined();
  });
});
