import { CLEANUP_QUEUE } from './constants/avatar-cleanup.constants';
import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { PinoLogger } from 'nestjs-pino';
import cleanupConfig from '@/config/avatar-cleanup.config';
import { AvatarCleanupService } from './avatar-cleanup.service';

@Injectable()
export class AvatarCleanupScheduler implements OnApplicationBootstrap {
  constructor(
    private readonly registry: SchedulerRegistry,
    private readonly service: AvatarCleanupService,
    @Inject(cleanupConfig.KEY)
    private readonly config: ConfigType<typeof cleanupConfig>,
    private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap() {
    const job = CronJob.from({
      cronTime: this.config.cron,
      timeZone: this.config.timeZone,
      waitForCompletion: true,
      onTick: async () => {
        try {
          await this.service.enqueue('cron');
        } catch (err) {
          this.logger.error({ err }, 'Could not enqueue avatar cleanup');
        }
      },
    });

    this.registry.addCronJob(CLEANUP_QUEUE, job);
    job.start();
  }
}
