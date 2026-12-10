import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { AvatarCleanupService } from './avatar-cleanup.service';

@Controller('avatar-cleanup')
export class AvatarCleanupController {
  constructor(private readonly avatarCleanupService: AvatarCleanupService) {}

  @Post('run')
  @HttpCode(HttpStatus.ACCEPTED)
  run() {
    return this.avatarCleanupService.enqueue('http');
  }
}
