import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AccessTokenGuard } from '@/modules/auth/guards/access-token.guard';
import { AvatarCleanupService } from './avatar-cleanup.service';

@Controller('avatar-cleanup')
@UseGuards(AccessTokenGuard)
@ApiBearerAuth()
export class AvatarCleanupController {
  constructor(private readonly avatarCleanupService: AvatarCleanupService) {}

  @Post('run')
  @HttpCode(HttpStatus.ACCEPTED)
  run() {
    return this.avatarCleanupService.enqueue('http');
  }
}
