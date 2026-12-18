import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { createCache } from 'cache-manager';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '@/app.module';
import databaseConfig from '@/config/database.config';
import redisConfig from '@/config/redis.config';
import { USERS_CACHE_TTL_MS } from '@/providers/cache/cache.constants';
import { DatabaseService } from '@/database/database.service';
import { createLoggingAdapter } from '@/common/logging/logging.adapter';
import { createTestDatabase, type TestDatabase } from './test-database';

export async function createTestApp({ redis = false } = {}) {
  let testDatabase: TestDatabase | undefined;
  let module: TestingModule | undefined;
  let app: NestFastifyApplication | undefined;

  async function close() {
    try {
      if (app) {
        await app.close();
      } else {
        await module?.close();
      }
    } finally {
      await testDatabase?.close();
    }
  }

  try {
    const builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useFactory({
        inject: [databaseConfig.KEY],
        factory: async (config: ConfigType<typeof databaseConfig>) => {
          testDatabase = await createTestDatabase(config.url);
          return { db: testDatabase.database };
        },
      });

    if (redis) {
      const config = {
        ...redisConfig(),
        namespace: `test:users:${randomUUID()}`,
      };
      builder.overrideProvider(redisConfig.KEY).useValue(config);
    } else {
      builder.overrideProvider(CACHE_MANAGER).useFactory({
        factory: () => createCache({ ttl: USERS_CACHE_TTL_MS }),
      });
    }

    module = await builder.compile();

    const adapter = createLoggingAdapter();
    app = module.createNestApplication<NestFastifyApplication>(adapter, {
      logger: false,
    });
    await app.register(cookie);
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();
    await adapter.getInstance().ready();

    return {
      app,
      database: app.get<DatabaseService>(DatabaseService).db,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
