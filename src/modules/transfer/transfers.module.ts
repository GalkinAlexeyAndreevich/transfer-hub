import { Module, RequestMethod } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';
import { TokenModule } from '@/modules/token/token.module';
import { UsersModule } from '@/modules/users/users.module';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';
import { TransferMaintenanceMiddleware } from './middleware/transfer-maintenance.middleware';

@Module({
  imports: [UsersModule, TokenModule, UnitOfWorkModule],
  controllers: [TransfersController],
  providers: [TransfersService],
})
export class TransfersModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TransferMaintenanceMiddleware)
      .forRoutes({ path: 'transfers', method: RequestMethod.POST });
  }
}
