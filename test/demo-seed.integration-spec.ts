import 'dotenv/config';
import databaseConfig from '@/config/database.config';
import type { DatabaseService } from '@/database/database.service';
import { seed } from '../scripts/seed';
import { createTestDatabase, type TestDatabase } from './support/test-database';

describe('Demo seed (PostgreSQL)', () => {
  const password = 'test-password';
  const files = {
    upload: jest
      .fn<Promise<void>, [string, Buffer, string]>()
      .mockResolvedValue(undefined),
    remove: jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined),
  };
  let context: TestDatabase | undefined;
  let database: DatabaseService;

  beforeEach(async () => {
    jest.clearAllMocks();
    context = await createTestDatabase(databaseConfig().url);
    database = { db: context.database, onApplicationShutdown: context.close };
  });

  afterEach(async () => {
    await context?.close();
  });

  it('восстанавливает баланс без дублей и пропускает удалённые аватары', async () => {
    const first = await seed(database, files, password);
    expect(first).toMatchObject({ createdUsers: 10, createdAvatars: 19 });
    const { id } = first.summary[0];
    await database.db
      .updateTable('users')
      .set({ balance: '1.00' })
      .where('id', '=', id)
      .execute();
    await database.db
      .updateTable('avatars')
      .set({ deleted_at: new Date() })
      .where('object_key', '=', `avatars/${id}/seed-1.png`)
      .execute();

    const second = await seed(database, files, password);
    expect(second).toMatchObject({ createdUsers: 0, createdAvatars: 0 });
    expect(second.summary[0]).toMatchObject({
      id,
      balance: '1000.00',
      avatars: 2,
    });
    expect(files.upload).toHaveBeenCalledTimes(19);
  });

  it('игнорирует удалённого пользователя и откатывает весь запуск при конфликте email', async () => {
    const user = { age: 25, password_hash: 'unused' };
    await database.db
      .insertInto('users')
      .values([
        {
          ...user,
          login: 'demo_alexey',
          email: 'old@example.com',
          deleted_at: new Date(),
        },
        { ...user, login: 'other', email: 'demo_anna@example.com' },
      ])
      .execute();

    await expect(seed(database, files, password)).rejects.toThrow(
      'Demo account conflicts with an existing user: demo_anna',
    );
    expect(
      await database.db.selectFrom('users').select('id').execute(),
    ).toHaveLength(2);
    expect(
      await database.db.selectFrom('avatars').select('id').execute(),
    ).toEqual([]);
    expect(files.upload).toHaveBeenCalledTimes(3);
    expect(files.remove.mock.calls).toEqual(
      files.upload.mock.calls.map(([key]) => [key]),
    );
  });
});
