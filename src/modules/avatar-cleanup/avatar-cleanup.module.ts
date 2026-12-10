import { Module } from '@nestjs/common';
import { AvatarCleanupService } from './avatar-cleanup.service';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';
import { AvatarCleanupController } from './avatar-cleanup.controller';
import { FilesModule } from '@/providers/files/files.module';
import { UsersModule } from '../users/users.module';
import { TokenModule } from '../token/token.module';
import { AvatarCleanupScheduler } from './avatar-cleanup.scheduler';
import { AvatarCleanupProcessor } from './avatar-cleanup.processor';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { BullModule } from '@nestjs/bull';
import { CLEANUP_QUEUE } from './constants/avatar-cleanup.constants';
import redisConfig from '@/config/redis.config';
import avatarCleanupConfig from '@/config/avatar-cleanup.config';

@Module({
  imports: [
    ConfigModule.forFeature(avatarCleanupConfig),
    BullModule.registerQueueAsync({
      name: CLEANUP_QUEUE,
      imports: [ConfigModule.forFeature(redisConfig)],
      inject: [redisConfig.KEY],
      useFactory: (config: ConfigType<typeof redisConfig>) => ({
        url: config.url,
        prefix: 'transfer-hub:bull',
      }),
    }),
    TokenModule,
    UsersModule,
    FilesModule,
    UnitOfWorkModule,
  ],
  controllers: [AvatarCleanupController],
  providers: [
    AvatarCleanupService,
    AvatarCleanupProcessor,
    AvatarCleanupScheduler,
  ],
})
export class AvatarCleanupModule {}
