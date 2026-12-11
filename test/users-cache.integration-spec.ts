import { randomUUID } from 'node:crypto';
import { createClient } from '@keyv/redis';
import { CACHE_MANAGER, type Cache } from '@nestjs/cache-manager';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import redisConfig from '@/config/redis.config';
import { DatabaseService } from '@/database/database.service';
import { RefreshTokensRepository } from '@/modules/sessions/refresh-tokens.repository';
import { UsersCacheService } from '@/modules/users/users-cache.service';
import { UsersRepository } from '@/modules/users/users.repository';
import { UsersService } from '@/modules/users/users.service';
import { FilesService } from '@/providers/files/files.service';
import type { Avatar, PublicUser, UserProfile } from './support/api.types';
import { register, type RegisteredUser } from './support/auth.helpers';
import { gate } from './support/gate';
import { createTestApp, type TestApp } from './support/test-app';

type UsersPage = {
  items: PublicUser[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

describe('Users cache (PostgreSQL + Redis)', () => {
  let context: TestApp | undefined;
  let app: NestFastifyApplication;
  let cache: Cache;
  let inspector: ReturnType<typeof createClient>;
  let namespace: string;
  let owner: RegisteredUser;
  let observer: RegisteredUser;
  let ownerId: number;
  let observerId: number;

  beforeAll(async () => {
    context = await createTestApp({ redis: true });
    app = context.app;
    cache = app.get<Cache>(CACHE_MANAGER);
    const config = app.get<ReturnType<typeof redisConfig>>(redisConfig.KEY);
    namespace = config.namespace;
    inspector = createClient({ url: config.url });
    await inspector.connect();
  });

  beforeEach(async () => {
    await cache.clear();
    owner = await register(app);
    observer = await register(app);
    const users = await context!.database
      .selectFrom('users')
      .select(['id', 'login'])
      .where('login', 'in', [owner.user.login, observer.user.login])
      .execute();
    ownerId = users.find(({ login }) => login === owner.user.login)!.id;
    observerId = users.find(({ login }) => login === observer.user.login)!.id;
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    try {
      await cache?.clear();
    } finally {
      await context?.close();
      if (inspector?.isOpen) {
        await inspector.close();
      }
    }
  });

  function get(url: string, user = owner, query?: Record<string, string>) {
    return app.inject({
      method: 'GET',
      url,
      query,
      headers: { authorization: `Bearer ${user.tokens.access_token}` },
    });
  }

  function list(query: Record<string, string> = {}, user = owner) {
    return get('/users', user, { login: owner.user.login, ...query });
  }

  function update(payload: Record<string, unknown>) {
    return app.inject({
      method: 'PATCH',
      url: `/users/${ownerId}`,
      headers: { authorization: `Bearer ${owner.tokens.access_token}` },
      payload,
    });
  }

  function remove() {
    return app.inject({
      method: 'DELETE',
      url: `/users/${ownerId}`,
      headers: { authorization: `Bearer ${owner.tokens.access_token}` },
    });
  }

  it('distinguishes page, limit and login search and reuses equivalent queries', async () => {
    const findAll = jest.spyOn(app.get(UsersRepository), 'findAll');
    const queries = [
      { page: '1', limit: '1', login: owner.user.login },
      { page: '2', limit: '1', login: owner.user.login },
      { page: '1', limit: '2', login: owner.user.login },
      { page: '1', limit: '1', login: observer.user.login },
      { page: '1', limit: '1', login: '%_\\' },
    ];
    for (const query of queries) {
      const first = await list(query);
      const repeated = await list(query, observer);
      expect(first.statusCode).toBe(200);
      expect(repeated.json<UsersPage>()).toEqual(first.json<UsersPage>());
      expect(first.json<UsersPage>().meta).toMatchObject({
        page: Number(query.page),
        limit: Number(query.limit),
      });
    }
    expect(findAll).toHaveBeenCalledTimes(queries.length);

    await list();
    await list({ page: '1', limit: '20' });
    expect(findAll).toHaveBeenCalledTimes(queries.length + 1);
  });

  it.each(['revision', 'response'])(
    'returns the PostgreSQL page when the Redis %s write fails',
    async (failedWrite) => {
      if (failedWrite === 'revision') {
        await cache.del('revision');
      }
      const findAll = jest.spyOn(app.get(UsersRepository), 'findAll');
      const write = jest
        .spyOn(cache.stores[0], 'set')
        .mockRejectedValue(new Error('Redis unavailable'));

      const response = await list();

      expect(response.statusCode).toBe(200);
      expect(response.json<UsersPage>()).toMatchObject({
        items: [{ id: ownerId, login: owner.user.login }],
        meta: { total: 1 },
      });
      expect(findAll).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalled();
    },
  );

  it('separates personal profiles by authenticated user and from public responses', async () => {
    const findProfile = jest.spyOn(app.get(UsersRepository), 'findProfile');
    for (let attempt = 0; attempt < 2; attempt++) {
      const alice = await get('/users/me');
      const bob = await get('/users/me', observer);
      expect(alice.json<UserProfile>()).toMatchObject({
        id: ownerId,
        email: owner.user.email,
      });
      expect(bob.json<UserProfile>()).toMatchObject({
        id: observerId,
        email: observer.user.email,
      });
      const publicProfile = await get(`/users/${ownerId}`, observer);
      expect(publicProfile.json<PublicUser>().id).toBe(ownerId);
      expect(publicProfile.json<PublicUser>()).not.toHaveProperty('email');
      const page = await list();
      expect(page.json<UsersPage>().items[0]).not.toHaveProperty('email');
    }
    expect(findProfile).toHaveBeenCalledTimes(2);
  });

  it('sets Redis TTL to 30000 milliseconds and reloads an expired profile', async () => {
    const findProfile = jest.spyOn(app.get(UsersRepository), 'findProfile');
    await get('/users/me');
    await list();
    const keys = await inspector.keys(`${namespace}::*`);
    const responses = keys.filter((key) => !key.endsWith('::revision'));
    expect(responses).toHaveLength(3); // Публичный профиль (guard), свой профиль и список.
    for (const key of responses) {
      const ttl = await inspector.pTTL(key);
      expect(ttl).toBeGreaterThan(28_000);
      expect(ttl).toBeLessThanOrEqual(30_000);
    }

    const profileKey = responses.find((key) =>
      key.endsWith(`:profile:${ownerId}`),
    );
    expect(profileKey).toBeDefined();
    await inspector.pExpire(profileKey!, 1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await get('/users/me');
    expect(findProfile).toHaveBeenCalledTimes(2);
  });

  it('invalidates all warmed list variants, public and personal profiles after update', async () => {
    const queries: Record<string, string>[] = [
      {},
      { page: '2', limit: '1' },
      { limit: '1' },
    ];
    for (const query of queries) {
      await list(query);
    }
    await get('/users/me');
    await get(`/users/${ownerId}`, observer);
    const changes = {
      login: `renamed-${randomUUID()}`,
      email: `${randomUUID()}@example.com`,
      age: 38,
      description: 'Updated profile',
    };
    expect((await update(changes)).statusCode).toBe(200);

    for (const query of queries) {
      expect((await list(query)).json<UsersPage>()).toMatchObject({
        items: [],
        meta: { total: 0 },
      });
    }
    expect((await get('/users/me')).json<UserProfile>()).toMatchObject(changes);
    expect(
      (await get(`/users/${ownerId}`, observer)).json<PublicUser>(),
    ).toMatchObject({ login: changes.login, age: 38 });
    expect(
      (await list({ login: changes.login })).json<UsersPage>().items,
    ).toHaveLength(1);
  });

  it('hides a deleted user from warmed caches and rejects their cached identity', async () => {
    await get('/users/me');
    await get(`/users/${ownerId}`, observer);
    await list();
    await list({ limit: '1' });
    expect((await remove()).statusCode).toBe(200);

    expect((await get('/users/me')).statusCode).toBe(401);
    expect((await get(`/users/${ownerId}`, observer)).statusCode).toBe(404);
    const queries: Record<string, string>[] = [{}, { limit: '1' }];
    for (const query of queries) {
      expect((await list(query, observer)).json<UsersPage>()).toMatchObject({
        items: [],
        meta: { total: 0 },
      });
    }
  });

  it.each([1, 2])(
    'returns the saved update after %i failed Redis writes',
    async (failures) => {
      await get('/users/me');
      const revision = await cache.get('revision');
      const save = jest.spyOn(app.get(UsersRepository), 'update');
      const write = jest.spyOn(cache.stores[0].store, 'set');
      for (let attempt = 0; attempt < failures; attempt++) {
        write.mockRejectedValueOnce(
          new Error('Redis unavailable after commit'),
        );
      }

      const changes = { age: 39, description: 'Committed during Redis outage' };
      const response = await update(changes);
      expect(response.statusCode).toBe(200);
      expect(response.json<PublicUser>()).toMatchObject(changes);
      expect(save).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalledTimes(2);
      expect((await cache.get('revision')) !== revision).toBe(failures === 1);
    },
  );

  it('invalidates cached list totals after registration', async () => {
    const query = { login: 'u-', limit: '100' };
    const before = (await list(query)).json<UsersPage>();
    const created = await register(app);
    const after = (await list(query)).json<UsersPage>();

    expect(after.meta.total).toBe(before.meta.total + 1);
    expect(after.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ login: created.user.login }),
      ]),
    );
  });

  it('keeps the active revision when a deletion transaction rolls back', async () => {
    const before = (await get('/users/me')).json<UserProfile>();
    const invalidate = jest.spyOn(app.get(UsersCacheService), 'invalidate');
    jest
      .spyOn(app.get(RefreshTokensRepository), 'removeAllForUser')
      .mockRejectedValueOnce(new Error('Rollback'));

    expect((await remove()).statusCode).toBe(500);
    expect(invalidate).not.toHaveBeenCalled();
    expect((await get('/users/me')).json<UserProfile>()).toEqual(before);
    const row = await context!.database
      .selectFrom('users')
      .select('deleted_at')
      .where('id', '=', ownerId)
      .executeTakeFirstOrThrow();
    expect(row.deleted_at).toBeNull();
  });

  it('does not refill active Redis entries with a list read started before an update', async () => {
    const repository = app.get<UsersRepository>(UsersRepository);
    const databaseRepository = new UsersRepository(
      app.get<DatabaseService>(DatabaseService),
    );
    const paused = gate();
    const release = gate();
    jest.spyOn(repository, 'findAll').mockImplementationOnce(async (query) => {
      const snapshot = await databaseRepository.findAll(query);
      paused.resolve();
      await release.promise;
      return snapshot;
    });
    const pending = list().then((response) => response);

    try {
      await paused.promise;
      expect(
        (await update({ login: `renamed-${randomUUID()}` })).statusCode,
      ).toBe(200);
    } finally {
      release.resolve();
    }
    await pending;

    expect((await list()).json<UsersPage>()).toMatchObject({
      items: [],
      meta: { total: 0 },
    });
  });

  it('invalidates embedded avatars after upload and deletion and preserves ISO strings in cache', async () => {
    await get('/users/me');
    await list();
    await get(`/users/${ownerId}`, observer);
    jest.spyOn(app.get(FilesService), 'upload').mockResolvedValue();
    const boundary = `avatar-${randomUUID()}`;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7p8AAAAASUVORK5CYII=',
      'base64',
    );
    const upload = await app.inject({
      method: 'POST',
      url: '/users/me/avatar',
      headers: {
        authorization: `Bearer ${owner.tokens.access_token}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        png,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(upload.statusCode).toBe(201);
    const avatar = upload.json<Avatar>();
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await get('/users/me')).json<UserProfile>().avatars).toEqual([
        avatar,
      ]);
      expect((await list()).json<UsersPage>().items[0].avatars).toEqual([
        avatar,
      ]);
      const usersService = app.get<UsersService>(UsersService);
      const profile = await usersService.findOneOrThrow(ownerId);
      const me = await usersService.me(ownerId);
      const page = await usersService.findAll({
        page: 1,
        limit: 20,
        login: owner.user.login,
      });
      for (const user of [profile, me, page.items[0]]) {
        expect(typeof user.avatars[0].uploadedAt).toBe('string');
        expect(user.avatars[0].uploadedAt).toBe(avatar.uploadedAt);
      }
    }

    const removed = await app.inject({
      method: 'DELETE',
      url: `/users/me/avatars/${avatar.id}`,
      headers: { authorization: `Bearer ${owner.tokens.access_token}` },
    });
    expect(removed.statusCode).toBe(204);
    expect((await get('/users/me')).json<UserProfile>().avatars).toEqual([]);
    expect((await list()).json<UsersPage>().items[0].avatars).toEqual([]);
    expect(
      (await get(`/users/${ownerId}`, observer)).json<PublicUser>().avatars,
    ).toEqual([]);
  });

  it('writes only allowed response fields to Redis even if a repository returns credentials', async () => {
    const repository = app.get(UsersRepository);
    const profile = await repository.findProfile(ownerId);
    const credentials = {
      ...profile!,
      password: owner.user.password,
      password_hash: 'secret-password-hash',
      access_token: owner.tokens.access_token,
      refresh_token: owner.tokens.refresh_token,
      tokens: observer.tokens,
      avatars: [
        {
          id: 1,
          avatarKey: 'avatars/example.png',
          uploadedAt: new Date().toISOString(),
          token: 'secret-avatar-token',
        },
      ],
    };
    jest.spyOn(repository, 'findOne').mockResolvedValueOnce(credentials);
    jest.spyOn(repository, 'findProfile').mockResolvedValueOnce(credentials);
    jest.spyOn(repository, 'findAll').mockResolvedValueOnce({
      items: [credentials],
      total: 1,
    });
    await get('/users/me');
    await list();
    await get(`/users/${ownerId}`);

    const keys = await inspector.keys(`${namespace}::*`);
    const stored = (await inspector.mGet(keys)).join('\n');
    expect(stored).toContain(owner.user.email);
    for (const secret of [
      'password',
      'token',
      owner.user.password,
      'secret-password-hash',
      owner.tokens.access_token,
      owner.tokens.refresh_token,
      observer.tokens.access_token,
      observer.tokens.refresh_token,
      'secret-avatar-token',
    ]) {
      expect(stored).not.toContain(secret);
    }
  });
});
