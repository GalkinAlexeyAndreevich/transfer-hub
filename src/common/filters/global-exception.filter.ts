import {
  CurrentUserNotFoundError,
  ProfileAccessDeniedError,
  UserAlreadyExistsError,
  UserNotFoundError,
} from '@/modules/users/errors/user.errors';
import {
  Catch,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  InvalidCredentialsError,
  RefreshTokenInactiveError,
} from '@/modules/auth/errors/auth.errors';
import { InvalidTokenError } from '@/modules/token/errors/token.errors';
import {
  AvatarLimitExceededError,
  AvatarNotFoundError,
  AvatarUploadFailedError,
} from '@/modules/avatars/errors/avatar.errors';
import {
  TransferError,
  type TransferErrorCode,
} from '@/modules/transfer/errors/transfer.errors';
import { TRANSFER_MESSAGES } from '@/modules/transfer/constants/messages';
import { AvatarCleanupQueueUnavailableError } from '@/modules/avatar-cleanup/errors/avatar-cleanup.errors';

const TRANSFER_HTTP_STATUS = {
  INVALID_TRANSFER: HttpStatus.BAD_REQUEST,
  SELF_TRANSFER: HttpStatus.BAD_REQUEST,
  USER_NOT_FOUND: HttpStatus.NOT_FOUND,
  INSUFFICIENT_FUNDS: HttpStatus.CONFLICT,
  IDEMPOTENCY_KEY_CONFLICT: HttpStatus.CONFLICT,
  BALANCE_LIMIT_EXCEEDED: HttpStatus.CONFLICT,
} as const satisfies Record<TransferErrorCode, HttpStatus>;

function mapApplicationErrorToHttp(error: unknown): unknown {
  if (
    error instanceof UserAlreadyExistsError ||
    error instanceof AvatarLimitExceededError
  ) {
    return new ConflictException(error.message, { cause: error });
  }

  if (
    error instanceof UserNotFoundError ||
    error instanceof AvatarNotFoundError
  ) {
    return new NotFoundException(error.message, { cause: error });
  }

  if (
    error instanceof AvatarUploadFailedError ||
    error instanceof AvatarCleanupQueueUnavailableError
  ) {
    return new ServiceUnavailableException(error.message, { cause: error });
  }

  if (error instanceof ProfileAccessDeniedError) {
    return new ForbiddenException(error.message, { cause: error });
  }

  if (
    error instanceof CurrentUserNotFoundError ||
    error instanceof InvalidCredentialsError ||
    error instanceof InvalidTokenError ||
    error instanceof RefreshTokenInactiveError
  ) {
    return new UnauthorizedException(error.message, { cause: error });
  }

  if (error instanceof TransferError) {
    return new HttpException(
      { code: error.code, message: TRANSFER_MESSAGES[error.code] },
      TRANSFER_HTTP_STATUS[error.code],
      { cause: error },
    );
  }

  return error;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const originalException = exception;
    exception = mapApplicationErrorToHttp(exception);
    const context = host.switchToHttp();
    const request = context.getRequest<FastifyRequest>();
    const response = context.getResponse<FastifyReply>();

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let code = 'INTERNAL_SERVER_ERROR';
    let message = ['Внутренняя ошибка сервера'];

    if (exception instanceof HttpException && statusCode < 500) {
      const body = exception.getResponse();

      code = `HTTP_${statusCode}`;

      const rawMessage: unknown =
        typeof body === 'string'
          ? body
          : 'message' in body
            ? body.message
            : exception.message;

      message =
        typeof rawMessage === 'string'
          ? [rawMessage]
          : Array.isArray(rawMessage)
            ? rawMessage.filter(
                (item: unknown): item is string => typeof item === 'string',
              )
            : ['Ошибка запроса'];

      if (
        typeof body === 'object' &&
        'code' in body &&
        typeof body.code === 'string'
      ) {
        code = body.code;
      }
    }

    if (response.sent || response.raw.headersSent) {
      return;
    }

    if (statusCode >= 500) {
      // pino-http reads this field when it logs the completed response.
      response.raw.err =
        originalException instanceof Error
          ? originalException
          : new Error('Non-Error exception thrown', {
              cause: originalException,
            });
    }

    response.status(statusCode).send({
      statusCode,
      code,
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
