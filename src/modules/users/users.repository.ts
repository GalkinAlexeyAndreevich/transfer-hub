import { Injectable } from '@nestjs/common';
import {
  sql,
  type ExpressionBuilder,
  type Insertable,
  type Kysely,
  type Transaction,
  type Updateable,
} from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { DatabaseService } from '@/database/database.service';
import type { Database } from '@/database/database.types';
import { DatabaseError } from 'pg';
import { UserAlreadyExistsError } from './errors/user.errors';

type NewUser = Insertable<Database['users']>;
type UserChanges = Updateable<
  Omit<Database['users'], 'id' | 'password_hash' | 'deleted_at'>
>;

const publicFields = ['id', 'login', 'age', 'description'] as const;
const profileFields = [...publicFields, 'email'] as const;
const accountFields = ['id', 'login', 'email', 'balance'] as const;

// Сразу возвращаем дату ISO-строкой в UTC с точностью до миллисекунд.
const uploadedAtIso = sql<string>`to_char(
  avatars.uploaded_at AT TIME ZONE 'UTC',
  'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
)`;

// Формируем подзапрос с получением аватаров
function activeAvatars(eb: ExpressionBuilder<Database, 'users'>) {
  return jsonArrayFrom(
    eb
      .selectFrom('avatars')
      .select([
        'avatars.id',
        'avatars.object_key as avatarKey',
        uploadedAtIso.as('uploadedAt'),
      ])
      .whereRef('avatars.user_id', '=', 'users.id')
      .where('avatars.deleted_at', 'is', null)
      .orderBy('avatars.uploaded_at', 'desc')
      .orderBy('avatars.id', 'desc'),
  ).as('avatars');
}

type AvatarJson = { id: number; avatarKey: string; uploadedAt: string };

type FindUsersParams = {
  limit: number;
  offset: number;
  login?: string;
};

type FindMostActiveUsersParams = {
  minAge: number;
  maxAge: number;
  limit: number;
};

@Injectable()
export class UsersRepository {
  constructor(private readonly database: DatabaseService) {}

  findActiveId(id: number) {
    return this.activeUserById(id).select('id').executeTakeFirst();
  }

  findAuthInfoByLogin(login: string) {
    return this.activeUsers()
      .select(['id', 'password_hash'])
      .where('login', '=', login)
      .executeTakeFirst();
  }

  findOne(id: number) {
    return this.activeUserById(id)
      .select(publicFields)
      .select(activeAvatars)
      .executeTakeFirst();
  }

  findProfile(id: number) {
    return this.activeUserById(id)
      .select(profileFields)
      .select(activeAvatars)
      .executeTakeFirst();
  }

  findBalance(id: number) {
    return this.activeUserById(id)
      .select(sql<string>`balance::text`.as('balance'))
      .executeTakeFirst();
  }

  async findAll({ limit, offset, login }: FindUsersParams) {
    let query = this.activeUsers();

    if (login) {
      const escapedLogin = login.replace(/[\\%_]/g, '\\$&'); // экранирование для запроса

      query = query.where('login', 'ilike', `%${escapedLogin}%`);
    }

    const [items, count] = await Promise.all([
      query
        .select(publicFields)
        .select(activeAvatars)
        .orderBy('id', 'asc')
        .limit(limit)
        .offset(offset)
        .execute(),

      query
        .select(({ fn }) => fn.countAll<string>().as('total'))
        .executeTakeFirstOrThrow(),
    ]);

    return {
      items,
      total: Number(count.total),
    };
  }

  async findMostActive(params: FindMostActiveUsersParams) {
    const users = await this.mostActiveQuery(params).execute();

    return users.map(({ activeAvatarCount, ...user }) => ({
      ...user,
      activeAvatarCount: Number(activeAvatarCount),
    }));
  }

  async explainMostActive(params: FindMostActiveUsersParams) {
    const [row] = await this.mostActiveQuery(params).explain<{
      'QUERY PLAN': Record<string, unknown>[];
    }>('json', sql`analyze, buffers`);

    return row['QUERY PLAN'][0];
  }

  findOneForUpdate(id: number, trx: Transaction<Database>) {
    return this.activeUserById(id, trx)
      .select('id')
      .forUpdate()
      .executeTakeFirst();
  }

  findByLoginOrEmailForUpdate(
    login: string,
    email: string,
    trx: Transaction<Database>,
  ) {
    return this.activeUsers(trx)
      .select(accountFields)
      .where((eb) => eb.or([eb('login', '=', login), eb('email', '=', email)]))
      .forUpdate()
      .executeTakeFirst();
  }

  createWithBalance(data: NewUser, trx: Transaction<Database>) {
    return trx
      .insertInto('users')
      .values(data)
      .returning(accountFields)
      .executeTakeFirstOrThrow();
  }

  setBalance(id: number, balance: string, trx: Transaction<Database>) {
    return trx
      .updateTable('users')
      .set({ balance })
      .where('id', '=', id)
      .where('deleted_at', 'is', null)
      .returning(accountFields)
      .executeTakeFirstOrThrow();
  }

  lockForTransfer(
    fromUserId: number,
    toUserId: number,
    trx: Transaction<Database>,
  ) {
    return this.activeUsers(trx)
      .select(['id', sql<string>`balance::text`.as('balance')])
      .where('id', 'in', [fromUserId, toUserId])
      .orderBy('id', 'asc')
      .forUpdate()
      .execute();
  }

  async create(data: NewUser) {
    try {
      const user = await this.database.db
        .insertInto('users')
        .values(data)
        .returning(publicFields)
        .returning(activeAvatars)
        .executeTakeFirstOrThrow();
      return user;
    } catch (error: unknown) {
      this.uniqueUserError(error);
    }
  }

  async update(id: number, data: UserChanges) {
    try {
      const user = await this.database.db
        .updateTable('users')
        .set(data)
        .where('id', '=', id)
        .where('deleted_at', 'is', null)
        .returning(publicFields)
        .returning(activeAvatars)
        .executeTakeFirst();
      return user;
    } catch (error: unknown) {
      this.uniqueUserError(error);
    }
  }

  remove(id: number, db: Kysely<Database> = this.database.db) {
    return db
      .updateTable('users')
      .set({ deleted_at: new Date() })
      .where('id', '=', id)
      .where('deleted_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
  }

  private activeUsers(db: Kysely<Database> = this.database.db) {
    return db.selectFrom('users').where('deleted_at', 'is', null);
  }

  private activeUserById(id: number, db: Kysely<Database> = this.database.db) {
    return this.activeUsers(db).where('id', '=', id);
  }

  private mostActiveQuery({
    minAge,
    maxAge,
    limit,
  }: FindMostActiveUsersParams) {
    return this.database.db
      .selectFrom('users')
      .innerJoin('avatars', (join) =>
        join
          .onRef('avatars.user_id', '=', 'users.id')
          .on('avatars.deleted_at', 'is', null),
      )
      .select(['users.id', 'users.login', 'users.age', 'users.description'])
      .select(({ fn }) => [
        fn.countAll<string>().as('activeAvatarCount'),
        sql<AvatarJson>`jsonb_agg(
          jsonb_build_object(
            'id', avatars.id,
            'avatarKey', avatars.object_key,
            'uploadedAt', ${uploadedAtIso}
          )
          ORDER BY avatars.uploaded_at DESC, avatars.id DESC
        ) -> 0`.as('latestAvatar'),
      ])
      .where('users.deleted_at', 'is', null)
      .where('users.description', 'is not', null)
      .where('users.age', '>=', minAge)
      .where('users.age', '<=', maxAge)
      .groupBy('users.id')
      .having(({ fn }) => fn.countAll(), '>', 2)
      .orderBy('activeAvatarCount', 'desc')
      .orderBy(({ fn }) => fn.max('avatars.uploaded_at'), 'desc')
      .orderBy('users.id', 'asc')
      .limit(limit);
  }

  private uniqueUserError(error: unknown): never {
    if (
      error instanceof DatabaseError &&
      error.code === '23505' &&
      (error.constraint === 'users_login_active_uq' ||
        error.constraint === 'users_email_active_uq')
    ) {
      throw new UserAlreadyExistsError(undefined, { cause: error });
    }

    throw error;
  }
}
