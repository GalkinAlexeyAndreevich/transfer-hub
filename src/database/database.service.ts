import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import type { Database } from './database.types';
import databaseConfig from '@/config/database.config';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly db: Kysely<Database>;

  constructor(
    @Inject(databaseConfig.KEY)
    config: ConfigType<typeof databaseConfig> & {
      connectionTimeoutMillis?: number;
    },
  ) {
    this.db = new Kysely<Database>({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: config.url,
          connectionTimeoutMillis: config.connectionTimeoutMillis,
        }),
      }),
    });
  }

  async onApplicationShutdown() {
    await this.db.destroy();
  }
}
