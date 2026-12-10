import { Module } from '@nestjs/common';
import { TokenModule } from '@/modules/token/token.module';
import { UsersModule } from '@/modules/users/users.module';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';

@Module({
  imports: [UsersModule, TokenModule, UnitOfWorkModule],
  controllers: [TransfersController],
  providers: [TransfersService],
})
export class TransfersModule {}
