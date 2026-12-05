import { UsersRepository } from '@/modules/users/users.repository';
import { Injectable } from '@nestjs/common';
import { TransferError } from './errors/transfer.errors';
import { DatabaseService } from '@/database/database.service';
import { BalancesRepository } from './balance.repository';
import Decimal from 'decimal.js';

const MAX_BALANCE = new Decimal('9999999999.99');

@Injectable()
export class TransfersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly usersRepository: UsersRepository,
    private readonly balancesRepository: BalancesRepository,
  ) {}
  transfer(fromUserId: number, toUserId: number, amount: string) {
    if (fromUserId === toUserId) {
      throw new TransferError('SELF_TRANSFER');
    }

    return this.database.db
      .transaction()
      .setIsolationLevel('read committed')
      .execute(async (trx) => {
        const accounts = await this.usersRepository.lockForTransfer(
          fromUserId,
          toUserId,
          trx,
        );

        const sender = accounts.find((account) => account.id === fromUserId);
        const recipient = accounts.find((account) => account.id === toUserId);

        if (!sender || !recipient) {
          throw new TransferError('USER_NOT_FOUND');
        }

        // Балансы прочитаны под FOR UPDATE.
        if (new Decimal(sender.balance).lt(amount)) {
          throw new TransferError('INSUFFICIENT_FUNDS');
        }

        if (new Decimal(recipient.balance).plus(amount).gt(MAX_BALANCE)) {
          throw new TransferError('BALANCE_LIMIT_EXCEEDED');
        }

        const result = await this.balancesRepository.applyTransfer(
          fromUserId,
          toUserId,
          amount,
          trx,
        );

        return {
          toUserId,
          amount,
          balance: result.balance,
        };
      });
  }
}
