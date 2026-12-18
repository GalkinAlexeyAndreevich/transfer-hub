import type { Database } from '@/database/database.types';
import { Injectable } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';

@Injectable()
export class BalancesRepository {
  async applyTransfer(
    fromUserId: number,
    toUserId: number,
    amount: string,
    trx: Transaction<Database>,
  ): Promise<{ balance: string }> {
    const updated = await trx
      .updateTable('users')
      .set({
        balance: sql<string>`
            CASE
                WHEN id=${fromUserId}
                    THEN balance - ${amount}::numeric
                ELSE balance + ${amount}::numeric
            END
        `,
      })
      .where('id', 'in', [fromUserId, toUserId])
      .where('deleted_at', 'is', null)
      .returning(['id', sql<string>`balance::text`.as('balance')])
      .execute();

    const sender = updated.find((user) => user.id === fromUserId);
    const recipient = updated.find((user) => user.id === toUserId);

    if (updated.length !== 2 || !sender || !recipient) {
      throw new Error('Transfer must update exactly two users');
    }

    return { balance: sender.balance };
  }
}
