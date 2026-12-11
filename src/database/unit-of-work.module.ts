import { Module } from '@nestjs/common';
import { AvatarCleanupRepository } from '@/modules/avatar-cleanup/avatar-cleanup.repository';
import { AvatarsRepository } from '@/modules/avatars/avatars.repository';
import { RefreshTokensRepository } from '@/modules/sessions/refresh-tokens.repository';
import { BalancesRepository } from '@/modules/transfer/balance.repository';
import { TransfersRepository } from '@/modules/transfer/transfers.repository';
import { UsersRepository } from '@/modules/users/users.repository';
import { DatabaseModule } from './database.module';
import { UnitOfWork } from './unit-of-work.service';

const repositories = [
  UsersRepository,
  BalancesRepository,
  TransfersRepository,
  AvatarsRepository,
  RefreshTokensRepository,
  AvatarCleanupRepository,
];

@Module({
  imports: [DatabaseModule],
  providers: [UnitOfWork, ...repositories],
  exports: [UnitOfWork, ...repositories],
})
export class UnitOfWorkModule {}
