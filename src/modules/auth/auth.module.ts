import { Module } from '@nestjs/common';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UsersModule } from '@/modules/users/users.module';
import { SessionsModule } from '@/modules/sessions/sessions.module';
import { TokenModule } from '../token/token.module';

@Module({
  imports: [UsersModule, TokenModule, SessionsModule, UnitOfWorkModule],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
