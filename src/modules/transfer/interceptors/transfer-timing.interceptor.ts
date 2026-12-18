import { Injectable } from '@nestjs/common';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PinoLogger } from 'nestjs-pino';
import { finalize } from 'rxjs';

const SLOW_TRANSFER_THRESHOLD_MS = 500;

@Injectable()
export class TransferTimingInterceptor implements NestInterceptor {
  constructor(private readonly logger: PinoLogger) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const startedAt = performance.now();

    return next.handle().pipe(
      finalize(() => {
        const durationMs = performance.now() - startedAt;
        if (durationMs > SLOW_TRANSFER_THRESHOLD_MS) {
          this.logger.warn(
            { requestId: request.id, durationMs },
            'Slow transfer request',
          );
        }
      }),
    );
  }
}
