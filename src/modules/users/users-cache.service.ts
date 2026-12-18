import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import { USERS_CACHE_TTL_MS } from '@/providers/cache/cache.constants';
import { PinoLogger } from 'nestjs-pino';

const REVISION_KEY = 'revision';

@Injectable()
export class UsersCacheService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly logger: PinoLogger,
  ) {}

  async remember<T>(key: string, load: () => Promise<T>): Promise<T> {
    let versionedKey: string;
    try {
      const revision = await this.revision();
      versionedKey = `${revision}:${key}`;
      const cached = await this.cache.get<T>(versionedKey);

      if (cached !== undefined && cached !== null) {
        return cached;
      }
    } catch (err) {
      this.logger.warn(
        { err, event: 'users.cache.lookup_failed' },
        'Cache lookup failed, loading from the database',
      );
      return load();
    }

    const value = await load();
    if (value !== undefined && value !== null) {
      try {
        await this.cache.set(versionedKey, value, USERS_CACHE_TTL_MS);
      } catch (err) {
        this.logger.warn(
          { err, event: 'users.cache.write_failed' },
          'Failed to cache the database result',
        );
      }
    }

    return value;
  }

  async invalidate(): Promise<void> {
    // Запись в БД уже завершилась. Если обе попытки не удались, сработает TTL.
    for (const attempt of [1, 2]) {
      try {
        const revision = randomUUID();
        // cache-manager скрывает false, который Keyv возвращает при сбое.
        const written = await Promise.all(
          this.cache.stores.map((store) =>
            store.set(REVISION_KEY, revision, 0),
          ),
        );
        if (written.every(Boolean)) return;
        throw new Error('Cache revision was not written');
      } catch (err) {
        if (attempt === 2) {
          this.logger.warn(
            { err, event: 'users.cache.invalidation_failed' },
            'Cache invalidation failed after commit',
          );
        }
      }
    }
  }

  private async revision(): Promise<string> {
    const revision = await this.cache.get<string>(REVISION_KEY);
    if (revision) {
      return revision;
    }

    // Создаём новую версию, в том числе после вытеснения ключа или перезапуска Redis.
    const initial = randomUUID();
    await this.cache.set(REVISION_KEY, initial, 0);
    return initial;
  }
}
