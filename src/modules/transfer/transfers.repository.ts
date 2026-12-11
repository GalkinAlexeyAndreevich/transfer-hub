import type { Database } from '@/database/database.types';
import { Injectable } from '@nestjs/common';
import { sql, type Insertable, type Transaction } from 'kysely';

@Injectable()
export class TransfersRepository {
  async lockForKey(idempotencyKey: string, trx: Transaction<Database>) {
    await sql`
      select pg_advisory_xact_lock(
        hashtextextended('transfers:' || ${idempotencyKey}::uuid::text, 0)
      )
    `.execute(trx);
  }

  findByKey(idempotencyKey: string, trx: Transaction<Database>) {
    return trx
      .selectFrom('transfers')
      .select(['from_user_id', 'to_user_id', 'amount', 'sender_balance_after'])
      .where('idempotency_key', '=', idempotencyKey)
      .executeTakeFirst();
  }

  async create(
    transfer: Insertable<Database['transfers']>,
    trx: Transaction<Database>,
  ) {
    await trx.insertInto('transfers').values(transfer).execute();
  }
}
