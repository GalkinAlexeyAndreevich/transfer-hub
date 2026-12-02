import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Kysely } from 'kysely';
import type { Database } from '@/database/database.types';
import type { Avatar, PublicUser } from './support/api.types';
import { register } from './support/auth.helpers';
import { createTestApp, type TestApp } from './support/test-app';

type ActiveUser = Omit<PublicUser, 'avatars'> & {
  activeAvatarCount: number;
  latestAvatar: Avatar;
};

describe('Most active users (PostgreSQL)', () => {
  let context: TestApp | undefined;
  let app: NestFastifyApplication;
  let database: Kysely<Database>;
  let requesterId: number;
  let headers: { authorization: string };

  beforeAll(async () => {
    context = await createTestApp();
    ({ app, database } = context);
    const { user, tokens } = await register(app);
    const requester = await database
      .selectFrom('users')
      .select('id')
      .where('login', '=', user.login)
      .executeTakeFirstOrThrow();
    requesterId = requester.id;
    headers = { authorization: `Bearer ${tokens.access_token}` };
  });

  beforeEach(async () => {
    await database.deleteFrom('users').where('id', '!=', requesterId).execute();
  });

  afterAll(async () => {
    await context?.close();
  });

  async function createUser({
    age = 25,
    description = 'About me',
    avatarCount = 3,
    uploadedAt = new Date('2026-01-03T00:00:00.000Z'),
    deletedAt = null,
  }: {
    age?: number;
    description?: string | null;
    avatarCount?: number;
    uploadedAt?: Date;
    deletedAt?: Date | null;
  } = {}) {
    const login = `u-${randomUUID()}`;
    const user = await database
      .insertInto('users')
      .values({
        login,
        email: `${login}@example.com`,
        password_hash: 'unused-test-hash',
        age,
        description,
        deleted_at: deletedAt,
      })
      .returning(['id', 'login', 'age', 'description'])
      .executeTakeFirstOrThrow();
    const avatars = avatarCount
      ? await database
          .insertInto('avatars')
          .values(
            Array.from({ length: avatarCount }, (_, index) => ({
              user_id: user.id,
              object_key: `avatars/${user.id}/${randomUUID()}.png`,
              uploaded_at: new Date(
                uploadedAt.getTime() - (avatarCount - index - 1) * 1000,
              ),
            })),
          )
          .returning(['id', 'object_key', 'uploaded_at'])
          .execute()
      : [];

    return { ...user, avatars };
  }

  function findMostActive(
    query: Record<string, string> = { minAge: '20', maxAge: '40' },
    path = 'most-active',
  ) {
    return app.inject({
      method: 'GET',
      url: `/users/${path}`,
      headers,
      query,
    });
  }

  it('фильтрует пользователей по возрасту, описанию, удалению и числу аватаров', async () => {
    const eligible = await Promise.all(
      [20, 30, 40].map((age) => createUser({ age })),
    );
    await Promise.all([
      createUser({ age: 19 }),
      createUser({ age: 41 }),
      createUser({ description: null }),
      ...[0, 1, 2].map((avatarCount) => createUser({ avatarCount })),
      createUser({ deletedAt: new Date() }),
    ]);

    const response = await findMostActive();
    expect(response.statusCode).toBe(200);
    expect(response.json<{ items: ActiveUser[] }>().items).toEqual(
      eligible
        .sort((a, b) => a.id - b.id)
        .map(({ avatars, ...user }) => {
          const latest = avatars[avatars.length - 1];
          return {
            ...user,
            activeAvatarCount: 3,
            latestAvatar: {
              id: latest.id,
              avatarKey: latest.object_key,
              uploadedAt: latest.uploaded_at.toISOString(),
            },
          };
        }),
    );
  });

  it('сортирует по числу аватаров, последней загрузке и ID и применяет limit', async () => {
    const five = await createUser({
      avatarCount: 5,
      uploadedAt: new Date('2020-01-01T00:00:00.000Z'),
    });
    const olderFour = await createUser({
      avatarCount: 4,
      uploadedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const recentFour = await createUser({ avatarCount: 4 });
    const firstThree = await createUser();
    const secondThree = await createUser();

    const response = await findMostActive();
    expect(response.statusCode).toBe(200);
    expect(
      response
        .json<{ items: ActiveUser[] }>()
        .items.map(({ id, activeAvatarCount }) => [id, activeAvatarCount]),
    ).toEqual([
      [five.id, 5],
      [recentFour.id, 4],
      [olderFour.id, 4],
      [firstThree.id, 3],
      [secondThree.id, 3],
    ]);

    const limited = await findMostActive({
      minAge: '20',
      maxAge: '40',
      limit: '2',
    });
    expect(limited.statusCode).toBe(200);
    expect(
      limited.json<{ items: ActiveUser[] }>().items.map(({ id }) => id),
    ).toEqual([five.id, recentFour.id]);
  });

  it('выбирает последний активный аватар по дате и ID, исключая удалённые из подсчёта', async () => {
    const user = await createUser();
    const uploadedAt = new Date('2026-01-03T00:00:00.000Z');
    const [latest] = await database
      .insertInto('avatars')
      .values([
        {
          user_id: user.id,
          object_key: 'latest.png',
          uploaded_at: uploadedAt,
        },
        {
          user_id: user.id,
          object_key: 'older.png',
          uploaded_at: new Date('2020-01-01T00:00:00.000Z'),
        },
        {
          user_id: user.id,
          object_key: 'deleted.png',
          uploaded_at: new Date('2030-01-01T00:00:00.000Z'),
          deleted_at: new Date(),
        },
      ])
      .returning('id')
      .execute();

    const response = await findMostActive();
    expect(response.statusCode).toBe(200);
    expect(response.json<{ items: ActiveUser[] }>().items).toEqual([
      {
        id: user.id,
        login: user.login,
        age: user.age,
        description: user.description,
        activeAvatarCount: 5,
        latestAvatar: {
          id: latest.id,
          avatarKey: 'latest.png',
          uploadedAt: uploadedAt.toISOString(),
        },
      },
    ]);
  });

  it('по умолчанию возвращает не больше 20 пользователей', async () => {
    await Promise.all(Array.from({ length: 21 }, () => createUser()));

    const response = await findMostActive();
    expect(response.statusCode).toBe(200);
    expect(response.json<{ items: ActiveUser[] }>().items).toHaveLength(20);
  });

  it.each([0, 150])('принимает диапазон одного возраста %i', async (age) => {
    const user = await createUser({ age });

    const response = await findMostActive({
      minAge: String(age),
      maxAge: String(age),
    });
    expect(response.statusCode).toBe(200);
    expect(
      response.json<{ items: ActiveUser[] }>().items.map(({ id }) => id),
    ).toEqual([user.id]);
  });

  it('возвращает пустой массив при отсутствии подходящих пользователей', async () => {
    const response = await findMostActive();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
  });

  it.each([
    [20, 40, 2, 2],
    [30, 30, 20, 1],
    [41, 50, 20, 0],
  ])(
    'возвращает фактический план для возраста %i–%i и limit=%i',
    async (minAge, maxAge, limit, expectedRows) => {
      await Promise.all([20, 30, 40].map((age) => createUser({ age })));

      const response = await findMostActive(
        {
          minAge: String(minAge),
          maxAge: String(maxAge),
          limit: String(limit),
        },
        'most-active/explain',
      );

      expect(response.statusCode).toBe(200);
      const { plan } = response.json<{
        plan: {
          Plan: Record<string, unknown>;
          'Planning Time': number;
          'Execution Time': number;
        };
      }>();
      expect(plan.Plan).toMatchObject({
        'Node Type': 'Limit',
        'Actual Rows': expectedRows,
        'Actual Loops': 1,
      });
      expect(plan.Plan['Shared Hit Blocks']).toBeGreaterThanOrEqual(0);
      expect(plan['Planning Time']).toBeGreaterThanOrEqual(0);
      expect(plan['Execution Time']).toBeGreaterThanOrEqual(0);
    },
  );

  describe.each(['most-active', 'most-active/explain'])('%s', (path) => {
    it('требует авторизацию', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/users/${path}`,
        query: { minAge: '20', maxAge: '40' },
      });

      expect(response.statusCode).toBe(401);
    });

    it.each<Record<string, string>>([
      {},
      { minAge: '20' },
      { maxAge: '40' },
      { minAge: '', maxAge: '40' },
      { minAge: '20', maxAge: ' ' },
      { minAge: '-1', maxAge: '40' },
      { minAge: '20', maxAge: '151' },
      { minAge: '20.5', maxAge: '40' },
      { minAge: '20', maxAge: '40.5' },
      { minAge: 'abc', maxAge: '40' },
      { minAge: '20', maxAge: 'NaN' },
      { minAge: 'Infinity', maxAge: '40' },
      { minAge: '40', maxAge: '20' },
      { minAge: '20', maxAge: '40', limit: '0' },
      { minAge: '20', maxAge: '40', limit: '101' },
      { minAge: '20', maxAge: '40', limit: '1.5' },
      { minAge: '20', maxAge: '40', limit: 'abc' },
      { minAge: '20', maxAge: '40', unexpected: 'value' },
    ])('отклоняет некорректные параметры %j', async (query) => {
      const response = await findMostActive(query, path);

      expect(response.statusCode).toBe(400);
    });
  });
});
