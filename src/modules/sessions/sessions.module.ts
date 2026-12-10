import { Module } from '@nestjs/common';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';

@Module({
  imports: [UnitOfWorkModule],
  exports: [UnitOfWorkModule],
})
export class SessionsModule {}
