export type AvatarCleanupJob = {
  source: 'cron' | 'http';
  requestId: string;
};
