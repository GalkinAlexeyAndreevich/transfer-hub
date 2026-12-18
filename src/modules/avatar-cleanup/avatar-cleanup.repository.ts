import { Injectable } from '@nestjs/common';
import type { Transaction } from 'kysely';
import { DatabaseService } from '@/database/database.service';
import type { Database } from '@/database/database.types';

@Injectable()
export class AvatarCleanupRepository {
  constructor(private readonly database: DatabaseService) {}

  findExpiredBatch(afterId: number, cutoff: Date) {
    return this.database.db
      .selectFrom('avatars')
      .select('id')
      .where('id', '>', afterId)
      .where('deleted_at', 'is not', null)
      .where('deleted_at', '<', cutoff)
      .orderBy('id', 'asc')
      .limit(100)
      .execute();
  }

  findExpiredForUpdate(id: number, cutoff: Date, trx: Transaction<Database>) {
    return trx
      .selectFrom('avatars')
      .select(['id', 'object_key'])
      .where('id', '=', id)
      .where('deleted_at', 'is not', null)
      .where('deleted_at', '<', cutoff)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();
  }

  delete(id: number, trx: Transaction<Database>) {
    return trx.deleteFrom('avatars').where('id', '=', id).execute();
  }
}
