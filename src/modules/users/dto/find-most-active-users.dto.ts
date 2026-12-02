import { z } from 'zod';

const ageQuerySchema = z
  .string()
  .trim()
  .min(1)
  .pipe(z.coerce.number<string>().int().min(0).max(150));

export const findMostActiveUsersQuerySchema = z
  .strictObject({
    minAge: ageQuerySchema.meta({
      description: 'Минимальный возраст (включительно)',
      example: '20',
    }),
    maxAge: ageQuerySchema.meta({
      description: 'Максимальный возраст (включительно)',
      example: '40',
    }),
    limit: z.coerce.number().int().min(1).max(100).default(20).meta({
      description: 'Максимальное количество пользователей',
      example: 20,
    }),
  })
  .refine(({ minAge, maxAge }) => minAge <= maxAge, {
    message: 'Максимальный возраст должен быть не меньше минимального',
    path: ['maxAge'],
  });

export type FindMostActiveUsersQueryDto = z.infer<
  typeof findMostActiveUsersQuerySchema
>;
