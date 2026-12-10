import { InjectQueue } from '@nestjs/bull';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CLEANUP_JOB,
  CLEANUP_JOB_ID,
  CLEANUP_QUEUE,
  DAY_MS,
} from './constants/avatar-cleanup.constants';
import type { Queue } from 'bull';
import { UnitOfWork } from '@/database/unit-of-work.service';
import { FilesService } from '@/providers/files/files.service';
import avatarCleanupConfig from '@/config/avatar-cleanup.config';
import type { ConfigType } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { ClsService } from 'nestjs-cls';
import type { AvatarCleanupJob } from './types/avatar-cleanup-job';
import { AvatarCleanupRepository } from './avatar-cleanup.repository';
import {
  AvatarCleanupFailedError,
  AvatarCleanupQueueUnavailableError,
} from './errors/avatar-cleanup.errors';

@Injectable()
export class AvatarCleanupService {
  constructor(
    @InjectQueue(CLEANUP_QUEUE)
    private readonly queue: Queue<AvatarCleanupJob>,
    private readonly unitOfWork: UnitOfWork,
    private readonly avatarCleanupRepository: AvatarCleanupRepository,
    private readonly files: FilesService,
    @Inject(avatarCleanupConfig.KEY)
    private readonly config: ConfigType<typeof avatarCleanupConfig>,
    private readonly logger: PinoLogger,
    private readonly cls: ClsService,
  ) {}

  async enqueue(source: AvatarCleanupJob['source']) {
    try {
      const job = await this.queue.add(
        CLEANUP_JOB,
        {
          source,
          requestId: (source === 'http' && this.cls.getId()) || randomUUID(),
        },
        {
          jobId: CLEANUP_JOB_ID,
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: true,
          removeOnFail: true,
        },
      );

      return { jobId: job.id };
    } catch (error) {
      throw new AvatarCleanupQueueUnavailableError(undefined, {
        cause: error,
      });
    }
  }

  async cleanup(now = new Date()) {
    const cutoff = new Date(now.getTime() - this.config.retentionDays * DAY_MS);

    let afterId = 0;
    let deleted = 0;
    let failed = 0;

    try {
      while (true) {
        const batch = await this.avatarCleanupRepository.findExpiredBatch(
          afterId,
          cutoff,
        );

        if (batch.length === 0) break;

        for (const { id } of batch) {
          afterId = id;

          try {
            deleted += await this.cleanupOne(id, cutoff);
          } catch (err) {
            failed++;
            this.logger.warn(
              { err, avatarId: id, requestId: this.cls.getId() },
              'Avatar cleanup failed',
            );
          }
        }
      }

      if (failed > 0) {
        // Ошибка запускает повторную попытку Bull.
        throw new AvatarCleanupFailedError(failed);
      }

      return { deleted, failed };
    } finally {
      this.logger.info(
        {
          event: 'avatar.cleanup.finished',
          requestId: this.cls.getId(),
          deleted,
          failed,
        },
        'Avatar cleanup finished',
      );
    }
  }

  private cleanupOne(id: number, cutoff: Date) {
    return this.unitOfWork.run(async ({ avatarCleanup }) => {
      const avatar = await avatarCleanup.findExpiredForUpdate(id, cutoff);

      if (!avatar) return 0;

      await this.files.remove(avatar.object_key);

      await avatarCleanup.delete(avatar.id);

      return 1;
    });
  }
}
