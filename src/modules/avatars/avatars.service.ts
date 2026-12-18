import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
  UnitOfWork,
  type TransactionRepositories,
} from '@/database/unit-of-work.service';
import { UserNotFoundError } from '@/modules/users/errors/user.errors';
import { UsersCacheService } from '@/modules/users/users-cache.service';
import { FilesService } from '@/providers/files/files.service';
import { AvatarsRepository } from './avatars.repository';
import type { AvatarUpload } from './pipes/avatar-file.pipe';
import { MAX_ACTIVE_AVATARS } from './constants/avatar.constants';
import {
  AvatarLimitExceededError,
  AvatarNotFoundError,
  AvatarUploadFailedError,
} from './errors/avatar.errors';

@Injectable()
export class AvatarsService {
  constructor(
    private readonly avatarsRepository: AvatarsRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly files: FilesService,
    private readonly logger: PinoLogger,
    private readonly usersCache: UsersCacheService,
  ) {}

  async upload(userId: number, file: AvatarUpload) {
    await this.ensureUploadSlot(userId);

    const key = `avatars/${userId}/${randomUUID()}.${file.extension}`;

    try {
      await this.files.upload(key, file.buffer, file.contentType);
    } catch (error: unknown) {
      await this.cleanup(key);
      throw new AvatarUploadFailedError(undefined, { cause: error });
    }

    const avatar = await this.unitOfWork
      .run(async ({ users, avatars }) => {
        await this.lockOwner(userId, users);

        // Повторная проверка для защиты в случае параллельных запросов
        await this.ensureUploadSlot(userId, avatars);

        return avatars.create(userId, key);
      })
      .catch(async (error: unknown) => {
        await this.cleanup(key);
        throw error;
      });

    await this.usersCache.invalidate();

    this.logger.info(
      {
        event: 'avatar.uploaded',
        userId,
        objectKey: key,
        bytes: file.buffer.length,
        contentType: file.contentType,
      },
      'Avatar uploaded',
    );

    return avatar;
  }

  async remove(userId: number, avatarId: number): Promise<void> {
    await this.unitOfWork.run(async ({ users, avatars }) => {
      await this.lockOwner(userId, users);
      const avatar = await avatars.softDelete(userId, avatarId);
      if (!avatar) {
        throw new AvatarNotFoundError();
      }
    });

    await this.usersCache.invalidate();
  }

  private async lockOwner(
    userId: number,
    users: TransactionRepositories['users'],
  ) {
    const user = await users.findOneForUpdate(userId);
    if (!user) {
      throw new UserNotFoundError();
    }
  }

  private async ensureUploadSlot(
    userId: number,
    avatars: Pick<TransactionRepositories['avatars'], 'countActive'> = this
      .avatarsRepository,
  ) {
    const activeAvatars = await avatars.countActive(userId);
    if (activeAvatars >= MAX_ACTIVE_AVATARS) {
      throw new AvatarLimitExceededError();
    }
  }

  private async cleanup(key: string): Promise<void> {
    try {
      await this.files.remove(key);
      this.logger.info(
        { event: 'avatar.cleaned', objectKey: key },
        'Avatar object deleted',
      );
    } catch {
      this.logger.warn(
        { event: 'avatar.cleanup_failed', objectKey: key },
        'Avatar object cleanup failed',
      );
    }
  }
}
