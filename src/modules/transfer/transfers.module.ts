import { Module } from '@nestjs/common';
import { TokenModule } from '@/modules/token/token.module';
import { UsersModule } from '@/modules/users/users.module';
import { BalancesRepository } from './balance.repository';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';

@Module({
  imports: [UsersModule, TokenModule],
  controllers: [TransfersController],
  providers: [TransfersService, BalancesRepository],
})
export class TransfersModule {}
