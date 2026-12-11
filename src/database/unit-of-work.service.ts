import { Injectable } from '@nestjs/common';
import type { Transaction } from 'kysely';
import { AvatarCleanupRepository } from '@/modules/avatar-cleanup/avatar-cleanup.repository';
import { AvatarsRepository } from '@/modules/avatars/avatars.repository';
import { RefreshTokensRepository } from '@/modules/sessions/refresh-tokens.repository';
import { BalancesRepository } from '@/modules/transfer/balance.repository';
import { TransfersRepository } from '@/modules/transfer/transfers.repository';
import { UsersRepository } from '@/modules/users/users.repository';
import { DatabaseService } from './database.service';
import type { Database } from './database.types';

type Repositories = {
  users: UsersRepository;
  balances: BalancesRepository;
  transfers: TransfersRepository;
  avatars: AvatarsRepository;
  refreshTokens: RefreshTokensRepository;
  avatarCleanup: AvatarCleanupRepository;
};

function bindRepositories(
  repositories: Repositories,
  trx: Transaction<Database>,
) {
  return {
    users: {
      findOneForUpdate: (userId: number) =>
        repositories.users.findOneForUpdate(userId, trx),
      lockForTransfer: (fromUserId: number, toUserId: number) =>
        repositories.users.lockForTransfer(fromUserId, toUserId, trx),
      remove: (userId: number) => repositories.users.remove(userId, trx),
    },
    balances: {
      applyTransfer: (fromUserId: number, toUserId: number, amount: string) =>
        repositories.balances.applyTransfer(fromUserId, toUserId, amount, trx),
    },
    transfers: {
      lockForKey: (idempotencyKey: string) =>
        repositories.transfers.lockForKey(idempotencyKey, trx),
      findByKey: (idempotencyKey: string) =>
        repositories.transfers.findByKey(idempotencyKey, trx),
      create: (transfer: Parameters<TransfersRepository['create']>[0]) =>
        repositories.transfers.create(transfer, trx),
    },
    avatars: {
      countActive: (userId: number) =>
        repositories.avatars.countActive(userId, trx),
      create: (userId: number, key: string) =>
        repositories.avatars.create(userId, key, trx),
      softDelete: (userId: number, avatarId: number) =>
        repositories.avatars.softDelete(userId, avatarId, trx),
      softDeleteAllForUser: (userId: number) =>
        repositories.avatars.softDeleteAllForUser(userId, trx),
    },
    refreshTokens: {
      create: (session: Parameters<RefreshTokensRepository['create']>[0]) =>
        repositories.refreshTokens.create(session, trx),
      removeAllForUser: (userId: number) =>
        repositories.refreshTokens.removeAllForUser(userId, trx),
    },
    avatarCleanup: {
      findExpiredForUpdate: (avatarId: number, cutoff: Date) =>
        repositories.avatarCleanup.findExpiredForUpdate(avatarId, cutoff, trx),
      delete: (avatarId: number) =>
        repositories.avatarCleanup.delete(avatarId, trx),
    },
  };
}

export type TransactionRepositories = ReturnType<typeof bindRepositories>;

@Injectable()
export class UnitOfWork {
  constructor(
    private readonly database: DatabaseService,
    private readonly usersRepository: UsersRepository,
    private readonly balancesRepository: BalancesRepository,
    private readonly transfersRepository: TransfersRepository,
    private readonly avatarsRepository: AvatarsRepository,
    private readonly refreshTokensRepository: RefreshTokensRepository,
    private readonly avatarCleanupRepository: AvatarCleanupRepository,
  ) {}

  run<T>(
    work: (repositories: TransactionRepositories) => Promise<T>,
  ): Promise<T> {
    return this.database.db
      .transaction()
      .setIsolationLevel('read committed')
      .execute((trx) =>
        work(
          bindRepositories(
            {
              users: this.usersRepository,
              balances: this.balancesRepository,
              transfers: this.transfersRepository,
              avatars: this.avatarsRepository,
              refreshTokens: this.refreshTokensRepository,
              avatarCleanup: this.avatarCleanupRepository,
            },
            trx,
          ),
        ),
      );
  }
}
