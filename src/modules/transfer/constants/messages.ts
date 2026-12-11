import type { TransferErrorCode } from '../errors/transfer.errors';

export const TRANSFER_MESSAGES = {
  INVALID_TRANSFER: 'Некорректные параметры перевода',
  SELF_TRANSFER: 'Нельзя переводить самому себе',
  USER_NOT_FOUND: 'Пользователь не найден',
  INSUFFICIENT_FUNDS: 'Недостаточно средств',
  IDEMPOTENCY_KEY_CONFLICT:
    'Idempotency-Key уже использован для другого перевода',
  BALANCE_LIMIT_EXCEEDED: 'Превышен лимит баланса',
} as const satisfies Record<TransferErrorCode, string>;
