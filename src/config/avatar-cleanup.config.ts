import { registerAs } from '@nestjs/config';
import { z } from 'zod';
import { validateEnv } from './validate-env';

const schema = z.object({
  AVATAR_CLEANUP_CRON: z.string().min(1).default('0 0 3 * * *'),
  AVATAR_CLEANUP_TIME_ZONE: z.string().min(1).default('Europe/Moscow'),
  AVATAR_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
});

export default registerAs('avatarCleanup', () => {
  const env = validateEnv(schema, process.env);

  return {
    cron: env.AVATAR_CLEANUP_CRON,
    timeZone: env.AVATAR_CLEANUP_TIME_ZONE,
    retentionDays: env.AVATAR_RETENTION_DAYS,
  };
});
