export type TransferErrorCode =
  | 'INVALID_TRANSFER'
  | 'SELF_TRANSFER'
  | 'USER_NOT_FOUND'
  | 'INSUFFICIENT_FUNDS'
  | 'IDEMPOTENCY_KEY_CONFLICT'
  | 'BALANCE_LIMIT_EXCEEDED';

export class TransferError extends Error {
  constructor(readonly code: TransferErrorCode) {
    super(code);
    this.name = 'TransferError';
  }
}
