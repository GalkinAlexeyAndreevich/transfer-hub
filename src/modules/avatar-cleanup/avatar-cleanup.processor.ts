import { Process, Processor } from '@nestjs/bull';
import { randomUUID } from 'node:crypto';
import type { Job } from 'bull';
import { CLS_ID, ClsService } from 'nestjs-cls';
import { PinoLogger } from 'nestjs-pino';
import type { AvatarCleanupJob } from './types/avatar-cleanup-job';
import { AvatarCleanupService } from './avatar-cleanup.service';
import {
  CLEANUP_JOB,
  CLEANUP_QUEUE,
} from './constants/avatar-cleanup.constants';

@Processor(CLEANUP_QUEUE)
export class AvatarCleanupProcessor {
  constructor(
    private readonly service: AvatarCleanupService,
    private readonly cls: ClsService,
    private readonly logger: PinoLogger,
  ) {}

  @Process({ name: CLEANUP_JOB, concurrency: 1 })
  process(job: Job<AvatarCleanupJob>) {
    return this.cls.runWith(
      { [CLS_ID]: job.data.requestId || randomUUID() },
      () => {
        this.logger.info(
          {
            event: 'avatar.cleanup.started',
            requestId: this.cls.getId(),
            jobId: job.id,
          },
          'Avatar cleanup started',
        );

        return this.service.cleanup();
      },
    );
  }
}
