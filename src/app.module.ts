import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from '@/database/database.module';
import { UsersModule } from '@/modules/users/users.module';
import { AvatarsModule } from '@/modules/avatars/avatars.module';
import { AuthModule } from '@/modules/auth/auth.module';
import { TransfersModule } from '@/modules/transfer/transfers.module';
import appConfig from '@/config/app.config';
import databaseConfig from '@/config/database.config';
import jwtConfig from '@/config/jwt.config';
import { APP_FILTER } from '@nestjs/core';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import { GlobalExceptionFilter } from '@/common/filters/global-exception.filter';
import { loggerConfig } from '@/common/logging/logger';
import { AvatarCleanupModule } from './modules/avatar-cleanup/avatar-cleanup.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig, databaseConfig, jwtConfig],
    }),
    ClsModule.forRoot({ global: true }),
    LoggerModule.forRoot(loggerConfig),
    DatabaseModule,
    UsersModule,
    AvatarsModule,
    AuthModule,
    TransfersModule,
    AvatarCleanupModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
