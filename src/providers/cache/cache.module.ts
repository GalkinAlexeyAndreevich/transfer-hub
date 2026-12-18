import { createKeyv } from '@keyv/redis';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { logger } from '@/common/logging/logger';
import redisConfig from '@/config/redis.config';
import {
  USERS_CACHE_COMMAND_TIMEOUT_MS,
  USERS_CACHE_TTL_MS,
} from './cache.constants';

@Module({
  imports: [
    CacheModule.registerAsync({
      imports: [ConfigModule.forFeature(redisConfig)],
      inject: [redisConfig.KEY],
      useFactory: (config: ConfigType<typeof redisConfig>) => {
        const store = createKeyv(
          {
            url: config.url,
            commandOptions: {
              timeout: USERS_CACHE_COMMAND_TIMEOUT_MS,
              rejectInFlight: true,
            },
          },
          {
            namespace: config.namespace,
            throwOnErrors: true,
            connectionTimeout: 1_000,
          },
        );
        store.on('error', (error: Error) =>
          logger.error(
            { event: 'redis.error', context: RedisCacheModule.name },
            error.message,
          ),
        );

        return { stores: [store], ttl: USERS_CACHE_TTL_MS };
      },
    }),
  ],
  exports: [CacheModule],
})
export class RedisCacheModule {}
