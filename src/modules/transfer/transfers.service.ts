import { Injectable } from '@nestjs/common';
import { TransferError } from './errors/transfer.errors';
import { UnitOfWork } from '@/database/unit-of-work.service';
import Decimal from 'decimal.js';
import { PinoLogger } from 'nestjs-pino';

const MAX_BALANCE = new Decimal('9999999999.99');

@Injectable()
export class TransfersService {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: PinoLogger,
  ) {}

  async transfer(
    fromUserId: number,
    toUserId: number,
    amount: string,
    idempotencyKey: string,
  ) {
    const result = await this.unitOfWork.run(
      async ({ users, balances, transfers }) => {
        await transfers.lockForKey(idempotencyKey);
        // Отдельный SELECT видит перевод, зафиксированный во время ожидания.
        const previous = await transfers.findByKey(idempotencyKey);
        if (previous) {
          if (
            previous.from_user_id !== fromUserId ||
            previous.to_user_id !== toUserId ||
            previous.amount !== amount
          ) {
            throw new TransferError('IDEMPOTENCY_KEY_CONFLICT');
          }
          return { balance: previous.sender_balance_after, created: false };
        }

        if (fromUserId === toUserId) {
          throw new TransferError('SELF_TRANSFER');
        }

        const accounts = await users.lockForTransfer(fromUserId, toUserId);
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

        const { balance } = await balances.applyTransfer(
          fromUserId,
          toUserId,
          amount,
        );
        await transfers.create({
          idempotency_key: idempotencyKey,
          from_user_id: fromUserId,
          to_user_id: toUserId,
          amount,
          sender_balance_after: balance,
        });
        return { balance, created: true };
      },
    );

    if (result.created) {
      this.logger.info(
        `Transfer success from ${fromUserId} to ${toUserId} on ${amount}`,
      );
    }

    return { toUserId, amount, balance: result.balance };
  }
}
