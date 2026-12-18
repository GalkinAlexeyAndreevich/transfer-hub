import {
  BadRequestException,
  createParamDecorator,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

const idempotencyKeySchema = z.uuid();
const idempotencyKeyPipe = new StandardSchemaValidationPipe({
  validateCustomDecorators: true,
  exceptionFactory: () =>
    new BadRequestException('Idempotency-Key: ожидается UUID'),
});

const IdempotencyKeyHeader = createParamDecorator<undefined>(
  (_data, context) => {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    return request.headers['idempotency-key'];
  },
);

export function IdempotencyKey(): ParameterDecorator {
  return IdempotencyKeyHeader({
    schema: idempotencyKeySchema,
    pipes: [idempotencyKeyPipe],
  });
}
