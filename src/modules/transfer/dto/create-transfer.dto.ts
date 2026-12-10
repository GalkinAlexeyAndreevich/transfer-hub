import Decimal from 'decimal.js';
import { z } from 'zod';
import { ID_LIMITS } from '@/common/constants/id.constants';

const amountSchema = z
  .string()
  .trim()
  .max(14)
  .regex(
    /^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
    'Сумма должна содержать не больше двух знаков после точки',
  )
  .transform((value) => new Decimal(value))
  .refine((value) => value.gt('0'), 'Сумма должна быть положительной')
  .transform((value) => value.toFixed(2));

export const createTransferSchema = z.strictObject({
  toUserId: z.number().int().min(1).max(ID_LIMITS.MAX),
  amount: amountSchema,
});

export type CreateTransferDto = z.infer<typeof createTransferSchema>;
