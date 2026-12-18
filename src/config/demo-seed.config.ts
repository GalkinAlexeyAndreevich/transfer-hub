import { registerAs } from '@nestjs/config';
import { z } from 'zod';
import { validateEnv } from './validate-env';

const schema = z.object({
  DEMO_SEED_PASSWORD: z.string().min(12),
});

export default registerAs('demoSeed', () => {
  const env = validateEnv(schema, process.env);

  return { password: env.DEMO_SEED_PASSWORD };
});
