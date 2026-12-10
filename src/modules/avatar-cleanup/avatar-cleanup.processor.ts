import { Process, Processor } from '@nestjs/bull';
import { AvatarCleanupService } from './avatar-cleanup.service';
import {
  CLEANUP_JOB,
  CLEANUP_QUEUE,
} from './constants/avatar-cleanup.constants';

@Processor(CLEANUP_QUEUE)
export class AvatarCleanupProcessor {
  constructor(private readonly service: AvatarCleanupService) {}

  @Process({ name: CLEANUP_JOB, concurrency: 1 })
  process() {
    return this.service.cleanup();
  }
}
