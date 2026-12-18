import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import databaseConfig from '@/config/database.config';
import { DatabaseService } from '@/database/database.service';
import { UnitOfWorkModule } from '@/database/unit-of-work.module';
import { UnitOfWork } from '@/database/unit-of-work.service';
import { AvatarsRepository } from '@/modules/avatars/avatars.repository';
import { gate } from './support/gate';
import { createTestDatabase, type TestDatabase } from './support/test-database';

describe('UnitOfWork (PostgreSQL)', () => {
  let context: TestDatabase | undefined;
  let module: TestingModule | undefined;
  let unitOfWork: UnitOfWork;
  let avatarsRepository: AvatarsRepository;
  let userId: number;

  beforeAll(async () => {
    context = await createTestDatabase(databaseConfig().url);
    module = await Test.createTestingModule({ imports: [UnitOfWorkModule] })
      .overrideProvider(DatabaseService)
      .useValue({ db: context.database })
      .compile();
    unitOfWork = module.get(UnitOfWork);
    avatarsRepository = module.get(AvatarsRepository);
  });

  beforeEach(async () => {
    const login = randomUUID();
    const user = await context!.database
      .insertInto('users')
      .values({
        login,
        email: `${login}@example.com`,
        password_hash: 'unused-test-hash',
        age: 25,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    userId = user.id;
  });

  afterAll(async () => {
    try {
      await module?.close();
    } finally {
      await context?.close();
    }
  });

  it('читает свои изменения и возвращает результат после commit', async () => {
    const key = `avatars/${userId}/committed.png`;

    const result = await unitOfWork.run(async ({ users, avatars }) => {
      await users.findOneForUpdate(userId);
      const avatar = await avatars.create(userId, key);
      const count = await avatars.countActive(userId);
      return { avatar, count };
    });

    expect(result).toMatchObject({ avatar: { avatarKey: key }, count: 1 });
    expect(await avatarsRepository.countActive(userId)).toBe(1);
  });

  it('откатывает изменения нескольких репозиториев и сохраняет исходную ошибку', async () => {
    const error = new Error('Failure after writes');
    const sessionId = randomUUID();

    await expect(
      unitOfWork.run(async ({ avatars, refreshTokens }) => {
        await avatars.create(userId, `avatars/${userId}/rolled-back.png`);
        await refreshTokens.create({
          userId,
          sessionId,
          tokenHash: randomUUID(),
          expiresAt: new Date(Date.now() + 60_000),
        });
        throw error;
      }),
    ).rejects.toBe(error);

    expect(await avatarsRepository.countActive(userId)).toBe(0);
    expect(
      await context!.database
        .selectFrom('refresh_tokens')
        .select('session_id')
        .where('session_id', '=', sessionId)
        .execute(),
    ).toEqual([]);
  });

  it('изолирует репозитории параллельных транзакций', async () => {
    const started = gate();
    const release = gate();
    const error = new Error('Rollback only the first transaction');
    const key = `avatars/${userId}/parallel-commit.png`;

    const rolledBack = unitOfWork
      .run(async ({ avatars }) => {
        await avatars.create(userId, `avatars/${userId}/parallel-rollback.png`);
        started.resolve();
        await release.promise;
        throw error;
      })
      .catch((cause: unknown) => cause);

    try {
      await Promise.race([
        started.promise,
        rolledBack.then(() => {
          throw new Error('Transaction finished before the checkpoint');
        }),
      ]);
      expect(await avatarsRepository.countActive(userId)).toBe(0);
      await unitOfWork.run(async ({ avatars }) => {
        expect(await avatars.countActive(userId)).toBe(0);
        await avatars.create(userId, key);
      });
    } finally {
      release.resolve();
      await expect(rolledBack).resolves.toBe(error);
    }

    const stored = await context!.database
      .selectFrom('avatars')
      .select('object_key')
      .where('user_id', '=', userId)
      .execute();
    expect(stored).toEqual([{ object_key: key }]);
  });
});
