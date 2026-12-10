export const AVATAR_CLEANUP_MESSAGES = {
  QUEUE_UNAVAILABLE: 'Cleanup queue unavailable',
  CLEANUP_FAILED: (failed: number) =>
    `Avatar cleanup failed for ${failed} avatar(s)`,
} as const;
