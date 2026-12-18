import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';
import { UsersController } from './users.controller';
import { TokenModule } from '@/modules/token/token.module';
import { SessionsModule } from '@/modules/sessions/sessions.module';
import { RedisCacheModule } from '@/providers/cache/cache.module';
import { UsersCacheService } from './users-cache.service';

@Module({
  imports: [TokenModule, SessionsModule, RedisCacheModule, UnitOfWorkModule],
  controllers: [UsersController],
  providers: [UsersService, UsersCacheService],
  exports: [UsersService, UsersCacheService, UnitOfWorkModule],
})
export class UsersModule {}
