import { createCache, type Cache } from 'cache-manager';
import { PinoLogger } from 'nestjs-pino';
import { UsersCacheService } from './users-cache.service';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

describe('UsersCacheService', () => {
  const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
  let cache: Cache;
  let service: UsersCacheService;

  beforeEach(() => {
    cache = createCache();
    service = new UsersCacheService(cache, logger);
  });

  afterEach(async () => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    await cache.disconnect();
  });

  it('caches a response for 30 seconds using a millisecond TTL', async () => {
    jest.useFakeTimers();
    const set = jest.spyOn(cache, 'set');
    const load = jest.fn(() => Promise.resolve({ id: 1 }));

    await service.remember('public:1', load);
    expect(set).toHaveBeenLastCalledWith(
      expect.stringContaining(':public:1'),
      { id: 1 },
      30_000,
    );
    jest.advanceTimersByTime(29_999);
    await service.remember('public:1', load);
    expect(load).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2);
    await service.remember('public:1', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('invalidates across app instances without clearing unrelated entries', async () => {
    const otherInstance = new UsersCacheService(cache, logger);
    const load = jest.fn(() => Promise.resolve('response'));
    await cache.set('other-feature', 'keep');
    await service.remember('list', load);
    await otherInstance.remember('list', load);
    expect(load).toHaveBeenCalledTimes(1);

    await otherInstance.invalidate();
    await service.remember('list', load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(await cache.get('other-feature')).toBe('keep');
  });

  it('does not repopulate the active revision with an in-flight stale read', async () => {
    const started = deferred<void>();
    const pending = deferred<string>();
    const stale = service.remember('list', () => {
      started.resolve();
      return pending.promise;
    });
    await started.promise;

    await service.invalidate();
    expect(
      await service.remember('list', () => Promise.resolve('updated')),
    ).toBe('updated');
    pending.resolve('old');
    await stale;

    const load = jest.fn(() => Promise.resolve('unexpected'));
    expect(await service.remember('list', load)).toBe('updated');
    expect(load).not.toHaveBeenCalled();
  });

  it('uses a fresh namespace if revision metadata is evicted', async () => {
    await service.remember('public:1', () => Promise.resolve('old'));
    await cache.del('revision');

    expect(
      await service.remember('public:1', () => Promise.resolve('updated')),
    ).toBe('updated');
  });

  it('loads the value without writing to cache when a cache read fails', async () => {
    jest
      .spyOn(cache, 'get')
      .mockRejectedValueOnce(new Error('Redis unavailable'));
    const set = jest.spyOn(cache, 'set');
    const load = jest.fn(() => Promise.resolve('response'));

    await expect(service.remember('list', load)).resolves.toBe('response');
    expect(load).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
  });

  it('does not cache missing users or failed queries', async () => {
    const missing = jest.fn(() => Promise.resolve(undefined));
    await service.remember('public:404', missing);
    await service.remember('public:404', missing);
    expect(missing).toHaveBeenCalledTimes(2);

    await expect(
      service.remember('list', () => Promise.reject(new Error('DB failure'))),
    ).rejects.toThrow('DB failure');
    expect(
      await service.remember('list', () => Promise.resolve('recovered')),
    ).toBe('recovered');
  });
});
