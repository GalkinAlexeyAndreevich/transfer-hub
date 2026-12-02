import { registerAs } from '@nestjs/config';
import { z } from 'zod';
import { validateEnv } from './validate-env';

const schema = z.object({
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
});

export default registerAs('redis', () => {
  const env = validateEnv(schema, process.env);

  return { url: env.REDIS_URL, namespace: 'transfer-hub:users' };
});
