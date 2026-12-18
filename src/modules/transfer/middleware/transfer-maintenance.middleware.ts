import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import appConfig from '@/config/app.config';

type MiddlewareRequest = IncomingMessage & { id: string; originalUrl: string };

@Injectable()
export class TransferMaintenanceMiddleware implements NestMiddleware {
  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  use(request: MiddlewareRequest, response: ServerResponse, next: () => void) {
    if (!this.config.transfersPaused) {
      next();
      return;
    }

    const statusCode = HttpStatus.SERVICE_UNAVAILABLE;
    response.statusCode = statusCode;
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('x-request-id', request.id);
    response.end(
      JSON.stringify({
        statusCode,
        code: 'TRANSFERS_PAUSED',
        message: ['Переводы временно приостановлены'],
        path: request.originalUrl,
        timestamp: new Date().toISOString(),
      }),
    );
  }
}
