import { Injectable } from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersRepository } from './users.repository';
import { UsersCacheService } from './users-cache.service';
import type { FindUsersQueryDto } from './dto/find-users.dto';
import type { FindMostActiveUsersQueryDto } from './dto/find-most-active-users.dto';
import { hashPassword } from '@/common/helpers/password';
import { DatabaseService } from '@/database/database.service';
import { RefreshTokensRepository } from '@/modules/sessions/refresh-tokens.repository';
import {
  CurrentUserNotFoundError,
  ProfileAccessDeniedError,
  UserNotFoundError,
} from './errors/user.errors';

type PublicUser = NonNullable<Awaited<ReturnType<UsersRepository['findOne']>>>;

// Перед записью в кэш оставляем только разрешённые поля ответа.
function publicUser(user: PublicUser): PublicUser {
  return {
    id: user.id,
    login: user.login,
    age: user.age,
    description: user.description,
    avatars: user.avatars.map((avatar) => ({
      id: avatar.id,
      avatarKey: avatar.avatarKey,
      uploadedAt: avatar.uploadedAt,
    })),
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly userRepository: UsersRepository,
    private readonly refreshTokensRepository: RefreshTokensRepository,
    private readonly database: DatabaseService,
    private readonly cache: UsersCacheService,
  ) {}
  async create(dto: CreateUserDto) {
    const passwordHash = await hashPassword(dto.password);

    const user = await this.userRepository.create({
      login: dto.login,
      email: dto.email,
      password_hash: passwordHash,
      age: dto.age,
      description: dto.description ?? null,
    });

    await this.cache.invalidate();
    return user;
  }

  findAuthInfoByLogin(login: string) {
    return this.userRepository.findAuthInfoByLogin(login);
  }

  findAll({ page, limit, login }: FindUsersQueryDto) {
    return this.cache.remember(
      `list:${JSON.stringify([page, limit, login ?? ''])}`,
      async () => {
        const { items, total } = await this.userRepository.findAll({
          limit,
          offset: (page - 1) * limit,
          login,
        });

        return {
          items: items.map(publicUser),
          meta: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        };
      },
    );
  }

  async findMostActive(query: FindMostActiveUsersQueryDto) {
    return { items: await this.userRepository.findMostActive(query) };
  }

  async explainMostActive(query: FindMostActiveUsersQueryDto) {
    return { plan: await this.userRepository.explainMostActive(query) };
  }

  findOne(id: number) {
    return this.cache.remember(`public:${id}`, async () => {
      const user = await this.userRepository.findOne(id);
      return user && publicUser(user);
    });
  }

  async findOneOrThrow(id: number) {
    const user = await this.findOne(id);

    if (!user) {
      throw new UserNotFoundError();
    }

    return user;
  }

  async me(id: number) {
    const user = await this.cache.remember(`profile:${id}`, async () => {
      const user = await this.userRepository.findProfile(id);
      return user && { ...publicUser(user), email: user.email };
    });

    if (!user) {
      throw new CurrentUserNotFoundError();
    }

    return user;
  }

  async getBalance(id: number) {
    const user = await this.userRepository.findBalance(id);

    if (!user) {
      throw new CurrentUserNotFoundError();
    }

    return user;
  }

  async update(id: number, dto: UpdateUserDto, initiatorId: number) {
    if (initiatorId !== id) {
      throw new ProfileAccessDeniedError();
    }

    const user = await this.userRepository.update(id, dto);

    if (!user) {
      throw new UserNotFoundError();
    }

    await this.cache.invalidate();
    return user;
  }

  async remove(id: number, initiatorId: number) {
    if (initiatorId !== id) {
      throw new ProfileAccessDeniedError();
    }

    const user = await this.database.db.transaction().execute(async (trx) => {
      const user = await this.userRepository.remove(id, trx);

      if (!user) {
        throw new UserNotFoundError();
      }

      await this.refreshTokensRepository.removeAllForUser(id, trx);

      return user;
    });

    await this.cache.invalidate();
    return user;
  }
}
