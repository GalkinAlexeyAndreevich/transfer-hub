import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import { USERS_CACHE_TTL_MS } from '@/providers/cache/cache.constants';

const REVISION_KEY = 'revision';

@Injectable()
export class UsersCacheService {
  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  async remember<T>(key: string, load: () => Promise<T>): Promise<T> {
    const revision = await this.revision();
    const versionedKey = `${revision}:${key}`;
    const cached = await this.cache.get<T>(versionedKey);

    if (cached !== undefined && cached !== null) {
      return cached;
    }

    const value = await load();
    if (value !== undefined && value !== null) {
      await this.cache.set(versionedKey, value, USERS_CACHE_TTL_MS);
    }

    return value;
  }

  async invalidate(): Promise<void> {
    // Меняем версию после фиксации транзакции. Незавершённые запросы чтения
    // запишут данные только в старую версию кэша, где они истекут через 30 секунд.
    await this.cache.set(REVISION_KEY, randomUUID(), 0);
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
