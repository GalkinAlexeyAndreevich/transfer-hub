import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';
import { UsersController } from './users.controller';
import { TokenModule } from '@/modules/token/token.module';
import { SessionsModule } from '@/modules/sessions/sessions.module';
import { RedisCacheModule } from '@/providers/cache/cache.module';
import { UsersCacheService } from './users-cache.service';

@Module({
  imports: [TokenModule, SessionsModule, RedisCacheModule],
  controllers: [UsersController],
  providers: [UsersService, UsersRepository, UsersCacheService],
  exports: [UsersService, UsersRepository, UsersCacheService],
})
export class UsersModule {}
