import { Injectable } from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import { DatabaseService } from '@/database/database.service';
import type { Database } from '@/database/database.types';

@Injectable()
export class AvatarsRepository {
  constructor(private readonly database: DatabaseService) {}

  async countActive(userId: number, db: Kysely<Database> = this.database.db) {
    const { count } = await db
      .selectFrom('avatars')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('user_id', '=', userId)
      .where('deleted_at', 'is', null)
      .executeTakeFirstOrThrow();

    return Number(count);
  }

  async findKeysIncludingDeleted(userId: number, trx: Transaction<Database>) {
    const avatars = await trx
      .selectFrom('avatars')
      .select(['object_key', 'deleted_at'])
      .where('user_id', '=', userId)
      .execute();

    return {
      keys: new Set(avatars.map((avatar) => avatar.object_key)),
      activeCount: avatars.filter((avatar) => avatar.deleted_at === null)
        .length,
    };
  }

  create(userId: number, key: string, trx: Transaction<Database>) {
    return trx
      .insertInto('avatars')
      .values({ user_id: userId, object_key: key })
      .returning(['id', 'object_key as avatarKey', 'uploaded_at as uploadedAt'])
      .executeTakeFirstOrThrow();
  }

  softDelete(userId: number, avatarId: number, trx: Transaction<Database>) {
    return trx
      .updateTable('avatars')
      .set({ deleted_at: new Date() })
      .where('id', '=', avatarId)
      .where('user_id', '=', userId)
      .where('deleted_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
  }

  softDeleteAllForUser(userId: number, trx: Transaction<Database>) {
    return trx
      .updateTable('avatars')
      .set({ deleted_at: new Date() })
      .where('user_id', '=', userId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
  }
}
