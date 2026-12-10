import { AVATAR_CLEANUP_MESSAGES } from '../constants/messages';

export class AvatarCleanupQueueUnavailableError extends Error {
  override name = 'AvatarCleanupQueueUnavailableError';

  constructor(
    message: string = AVATAR_CLEANUP_MESSAGES.QUEUE_UNAVAILABLE,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export class AvatarCleanupFailedError extends Error {
  override name = 'AvatarCleanupFailedError';

  constructor(failed: number, options?: ErrorOptions) {
    super(AVATAR_CLEANUP_MESSAGES.CLEANUP_FAILED(failed), options);
  }
}
