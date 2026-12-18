import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { sql, type Kysely } from 'kysely';
import { randomUUID } from 'node:crypto';
import type { Database } from '@/database/database.types';
import { TransfersRepository } from '@/modules/transfer/transfers.repository';
import { register, type RegisteredUser } from './support/auth.helpers';
import { gate } from './support/gate';
import { createTestApp, type TestApp } from './support/test-app';

type Account = RegisteredUser & { id: number };

describe('Transfers maintenance', () => {
  it('returns 503 before authentication only for POST /transfers', async () => {
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      TRANSFERS_PAUSED: 'true',
    });
    let maintenance: TestApp;
    try {
      maintenance = await createTestApp();
    } finally {
      env.restore();
    }

    try {
      const { app } = maintenance;
      const response = await app.inject({
        method: 'POST',
        url: '/transfers',
        headers: { 'x-request-id': 'paused-transfer' },
      });

      expect(response.statusCode).toBe(503);
      expect(response.headers['x-request-id']).toBe('paused-transfer');
      expect(response.json()).toMatchObject({
        statusCode: 503,
        code: 'TRANSFERS_PAUSED',
        path: '/transfers',
      });

      expect((await app.inject({ method: 'GET', url: '/' })).statusCode).toBe(
        200,
      );
      expect(
        (await app.inject({ method: 'GET', url: '/transfers' })).statusCode,
      ).toBe(404);
      expect(
        (await app.inject({ method: 'POST', url: '/transfers/other' }))
          .statusCode,
      ).toBe(404);
    } finally {
      await maintenance.close();
    }
  });
});

describe('Transfers (PostgreSQL)', () => {
  let context: TestApp | undefined;
  let app: NestFastifyApplication;
  let database: Kysely<Database>;
  let sender: Account;
  let recipient: Account;
  let other: Account;

  beforeAll(async () => {
    context = await createTestApp();
    ({ app, database } = context);
  });

  beforeEach(async () => {
    sender = await createAccount('100.00');
    recipient = await createAccount('25.00');
    other = await createAccount('5.00');
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await context?.close();
  });

  async function createAccount(balance: string): Promise<Account> {
    const user = await register(app);
    const { id } = await database
      .updateTable('users')
      .set({ balance })
      .where('login', '=', user.user.login)
      .returning('id')
      .executeTakeFirstOrThrow();
    return { ...user, id };
  }

  function setBalance(account: Account, balance: string) {
    return database
      .updateTable('users')
      .set({ balance })
      .where('id', '=', account.id)
      .execute();
  }

  async function balances() {
    const accounts = [sender, recipient, other];
    const rows = await database
      .selectFrom('users')
      .select(['id', sql<string>`balance::text`.as('balance')])
      .where(
        'id',
        'in',
        accounts.map(({ id }) => id),
      )
      .execute();
    return accounts.map(({ id }) => rows.find((row) => row.id === id)?.balance);
  }

  function transfer(
    payload: Record<string, unknown>,
    token: string | null = sender.tokens.access_token,
    idempotencyKey: string | null = randomUUID(),
  ) {
    return app.inject({
      method: 'POST',
      url: '/transfers',
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(idempotencyKey === null
          ? {}
          : { 'idempotency-key': idempotencyKey }),
      },
      payload,
    });
  }

  function storedTransfers(idempotencyKey: string) {
    return database
      .selectFrom('transfers')
      .selectAll()
      .where('idempotency_key', '=', idempotencyKey)
      .execute();
  }

  it.each([
    [' 0.1 ', '100.00', '25.00', '0.10', '99.90', '25.10'],
    ['100', '100.00', '25.00', '100.00', '0.00', '125.00'],
    ['0.01', '9999999999.99', '0.00', '0.01', '9999999999.98', '0.01'],
    [
      '9999999999.99',
      '9999999999.99',
      '0.00',
      '9999999999.99',
      '0.00',
      '9999999999.99',
    ],
    ['0.01', '100.00', '9999999999.98', '0.01', '99.99', '9999999999.99'],
  ])(
    'переводит %p, сохраняет точные балансы обоих участников и не меняет чужой счёт',
    async (amount, fromBalance, toBalance, normalized, fromAfter, toAfter) => {
      await setBalance(sender, fromBalance);
      await setBalance(recipient, toBalance);

      const response = await transfer({ toUserId: recipient.id, amount });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual({
        toUserId: recipient.id,
        amount: normalized,
        balance: fromAfter,
      });
      expect(await balances()).toEqual([fromAfter, toAfter, '5.00']);
    },
  );

  it('возвращает 400 при переводе самому себе и сохраняет балансы', async () => {
    const before = await balances();

    const response = await transfer({ toUserId: sender.id, amount: '1.00' });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      statusCode: 400,
      code: 'SELF_TRANSFER',
      message: ['Нельзя переводить самому себе'],
      path: '/transfers',
    });
    expect(await balances()).toEqual(before);
  });

  it('возвращает 409 при недостатке средств и сохраняет балансы', async () => {
    const before = await balances();

    const response = await transfer({
      toUserId: recipient.id,
      amount: '100.01',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
      message: ['Недостаточно средств'],
    });
    expect(await balances()).toEqual(before);
  });

  it('возвращает 409 при переполнении баланса получателя и сохраняет балансы', async () => {
    await setBalance(recipient, '9999999999.99');
    const before = await balances();

    const response = await transfer({ toUserId: recipient.id, amount: '0.01' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'BALANCE_LIMIT_EXCEEDED',
      message: ['Превышен лимит баланса'],
    });
    expect(await balances()).toEqual(before);
  });

  it.each(['отсутствующий', 'удалённый'] as const)(
    'возвращает 404, если получатель %s, и сохраняет балансы',
    async (state) => {
      let toUserId = 2147483647;
      if (state === 'удалённый') {
        await database
          .updateTable('users')
          .set({ deleted_at: new Date() })
          .where('id', '=', recipient.id)
          .execute();
        toUserId = recipient.id;
      }
      const before = await balances();

      const response = await transfer({ toUserId, amount: '1.00' });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        code: 'USER_NOT_FOUND',
        message: ['Пользователь не найден'],
      });
      expect(await balances()).toEqual(before);
    },
  );

  it.each(['-100', '-0.01', '-9999999999.99', '0', '0.00', '-0.00'])(
    'возвращает ошибку положительности для суммы %p и сохраняет балансы',
    async (amount) => {
      const before = await balances();

      const response = await transfer({ toUserId: recipient.id, amount });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        code: 'HTTP_400',
        message: ['amount: Сумма должна быть положительной'],
      });
      expect(await balances()).toEqual(before);
    },
  );

  it.each([
    '1.234',
    '-1.234',
    'abc',
    '',
    'NaN',
    'Infinity',
    '1e2',
    '10000000000',
    '01',
  ])(
    'отклоняет сумму с некорректным форматом %p и сохраняет балансы',
    async (amount) => {
      const before = await balances();

      const response = await transfer({ toUserId: recipient.id, amount });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        code: 'HTTP_400',
        message: [
          'amount: Сумма должна содержать не больше двух знаков после точки',
        ],
      });
      expect(await balances()).toEqual(before);
    },
  );

  it.each([1, null, undefined])(
    'отклоняет сумму, которая не является строкой: %p',
    async (amount) => {
      const before = await balances();

      const response = await transfer({ toUserId: recipient.id, amount });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        code: 'HTTP_400',
        message: [expect.stringContaining('amount:')],
      });
      expect(await balances()).toEqual(before);
    },
  );

  it.each([0, -1, 1.5, 2_147_483_648, '18', null, undefined])(
    'отклоняет некорректный toUserId %p и сохраняет балансы',
    async (toUserId) => {
      const before = await balances();

      const response = await transfer({ toUserId, amount: '1.00' });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        code: 'HTTP_400',
        message: [expect.stringContaining('toUserId:')],
      });
      expect(await balances()).toEqual(before);
    },
  );

  it.each(['fromUserId', 'balance'])(
    'отклоняет переданное клиентом поле %s и сохраняет балансы',
    async (field) => {
      const before = await balances();

      const response = await transfer({
        toUserId: recipient.id,
        amount: '1.00',
        [field]: other.id,
      });

      expect(response.statusCode).toBe(400);
      expect(await balances()).toEqual(before);
    },
  );

  it.each(['без токена', 'невалидный токен', 'refresh вместо access'] as const)(
    'отклоняет запрос: %s, и сохраняет балансы',
    async (authorization) => {
      const tokens = {
        'без токена': null,
        'невалидный токен': 'invalid',
        'refresh вместо access': sender.tokens.refresh_token,
      };
      const before = await balances();

      const response = await transfer(
        { toUserId: recipient.id, amount: '1.00' },
        tokens[authorization],
      );

      expect(response.statusCode).toBe(401);
      expect(await balances()).toEqual(before);
    },
  );

  it('отклоняет перевод удалённого отправителя и сохраняет балансы', async () => {
    await database
      .updateTable('users')
      .set({ deleted_at: new Date() })
      .where('id', '=', sender.id)
      .execute();
    const before = await balances();

    const response = await transfer({ toUserId: recipient.id, amount: '1.00' });

    expect(response.statusCode).toBe(401);
    expect(await balances()).toEqual(before);
  });

  it.each([null, 'not-a-uuid'])(
    'отклоняет отсутствующий или некорректный Idempotency-Key (%p)',
    async (key) => {
      const before = await balances();
      const response = await transfer(
        { toUserId: recipient.id, amount: '10.00' },
        undefined,
        key,
      );

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        message: ['Idempotency-Key: ожидается UUID'],
      });
      expect(await balances()).toEqual(before);
    },
  );

  it('возвращает ошибку тела запроса, если Idempotency-Key тоже некорректен', async () => {
    const response = await transfer(
      { toUserId: recipient.id, amount: '0' },
      undefined,
      'not-a-uuid',
    );

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      message: ['amount: Сумма должна быть положительной'],
    });
  });

  it('после потери ответа возвращает исходный результат, даже если баланс уже изменился', async () => {
    const key = randomUUID();
    const original = await transfer(
      { toUserId: recipient.id, amount: '10' },
      undefined,
      key,
    );
    expect(original.statusCode).toBe(201);

    const intervening = await transfer({ toUserId: other.id, amount: '5.00' });
    expect(intervening.statusCode).toBe(201);
    const replay = await transfer(
      { toUserId: recipient.id, amount: '10.00' },
      undefined,
      key.toUpperCase(),
    );

    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual({
      toUserId: recipient.id,
      amount: '10.00',
      balance: '90.00',
    });
    const stored = await storedTransfers(key);
    expect(stored).toMatchObject([
      {
        idempotency_key: key,
        from_user_id: sender.id,
        to_user_id: recipient.id,
        amount: '10.00',
        sender_balance_after: '90.00',
      },
    ]);
    expect(stored[0]?.created_at).toBeInstanceOf(Date);
    expect(await balances()).toEqual(['85.00', '35.00', '10.00']);
  });

  it('выполняет два одновременных запроса с одним ключом как один перевод', async () => {
    const key = randomUUID();
    const payload = { toUserId: recipient.id, amount: '80.00' };
    const inserted = gate();
    const allowCommit = gate();
    const retryStarted = gate();
    const repository = app.get<TransfersRepository>(TransfersRepository);
    const realRepository = new TransfersRepository();
    jest.spyOn(repository, 'create').mockImplementationOnce(async (...args) => {
      await realRepository.create(...args);
      inserted.resolve();
      await allowCommit.promise;
    });
    const lock = jest
      .spyOn(repository, 'lockForKey')
      .mockImplementationOnce((...args) => realRepository.lockForKey(...args))
      .mockImplementationOnce((...args) => {
        const acquired = realRepository.lockForKey(...args);
        retryStarted.resolve();
        return acquired;
      });

    const first = transfer(payload, undefined, key);
    let second: ReturnType<typeof transfer>;
    try {
      await Promise.race([inserted.promise, first]);
      second = transfer(payload, undefined, key.toUpperCase());
      await Promise.race([retryStarted.promise, second]);
    } finally {
      allowCommit.resolve();
    }
    const [original, replay] = await Promise.all([first, second]);

    expect(lock).toHaveBeenCalledTimes(2);
    expect([original.statusCode, replay.statusCode]).toEqual([201, 201]);
    expect(replay.body).toBe(original.body);
    expect(await storedTransfers(key)).toHaveLength(1);
    expect(await balances()).toEqual(['20.00', '105.00', '5.00']);
  });

  it('возвращает 409 при повторе ключа с другой суммой, получателем или отправителем', async () => {
    const key = randomUUID();
    const payload = { toUserId: recipient.id, amount: '1.00' };
    expect((await transfer(payload, undefined, key)).statusCode).toBe(201);

    const responses = await Promise.all([
      transfer({ ...payload, amount: '2.00' }, undefined, key),
      transfer({ ...payload, toUserId: other.id }, undefined, key),
      transfer(payload, other.tokens.access_token, key),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: 'IDEMPOTENCY_KEY_CONFLICT',
      });
    }
    expect(await storedTransfers(key)).toHaveLength(1);
    expect(await balances()).toEqual(['99.00', '26.00', '5.00']);
  });

  it('откатывает запись и оба баланса при ошибке до фиксации и разрешает повтор с тем же ключом', async () => {
    const before = await balances();
    const key = randomUUID();
    const payload = { toUserId: recipient.id, amount: '10.00' };
    const repository = app.get<TransfersRepository>(TransfersRepository);
    const realRepository = new TransfersRepository();
    jest.spyOn(repository, 'create').mockImplementationOnce(async (...args) => {
      await realRepository.create(...args);
      throw new Error('Failure before transfer commit');
    });

    const failed = await transfer(payload, undefined, key);

    expect(failed.statusCode).toBe(500);
    expect(failed.json()).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
      message: ['Внутренняя ошибка сервера'],
    });
    expect(await balances()).toEqual(before);
    expect(await storedTransfers(key)).toEqual([]);

    const retried = await transfer(payload, undefined, key);
    expect(retried.statusCode).toBe(201);
    expect(await storedTransfers(key)).toHaveLength(1);
    expect(await balances()).toEqual(['90.00', '35.00', '5.00']);
  });

  it('не позволяет двум одновременным переводам потратить один остаток дважды', async () => {
    const responses = await Promise.all([
      transfer({ toUserId: recipient.id, amount: '80.00' }),
      transfer({ toUserId: other.id, amount: '80.00' }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([
      201, 409,
    ]);
    const failure = responses.find(({ statusCode }) => statusCode === 409);
    expect(failure?.json()).toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await balances()).toEqual(
      responses[0].statusCode === 201
        ? ['20.00', '105.00', '5.00']
        : ['20.00', '25.00', '85.00'],
    );
  });

  it('не превышает лимит получателя при двух одновременных пополнениях', async () => {
    await setBalance(recipient, '9999999999.98');

    const responses = await Promise.all([
      transfer({ toUserId: recipient.id, amount: '0.01' }),
      transfer(
        { toUserId: recipient.id, amount: '0.01' },
        other.tokens.access_token,
      ),
    ]);

    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([
      201, 409,
    ]);
    const failure = responses.find(({ statusCode }) => statusCode === 409);
    expect(failure?.json()).toMatchObject({ code: 'BALANCE_LIMIT_EXCEEDED' });
    expect(await balances()).toEqual(
      responses[0].statusCode === 201
        ? ['99.99', '9999999999.99', '5.00']
        : ['100.00', '9999999999.99', '4.99'],
    );
  });

  it('сохраняет оба встречных перевода без потери обновлений', async () => {
    const responses = await Promise.all([
      transfer({ toUserId: recipient.id, amount: '10.00' }),
      transfer(
        { toUserId: sender.id, amount: '5.00' },
        recipient.tokens.access_token,
      ),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([201, 201]);
    expect(await balances()).toEqual(['95.00', '30.00', '5.00']);
  });
});
