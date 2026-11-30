// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../src/core/events', () => ({ emit: mocks.emit }));
vi.mock('../src/core/platform', () => ({ isNativeShell: () => true }));

function installStorage(overrides = {}) {
  const storage = {
    persisted: vi.fn(async () => true),
    persist: vi.fn(async () => true),
    estimate: vi.fn(async () => ({ usage: 1024, quota: 4096 })),
    ...overrides
  };
  Object.defineProperty(navigator, 'storage', { configurable: true, value: storage });
  return storage;
}

function installCache() {
  const entries = new Map<string, Response>();
  const cache = {
    put: vi.fn(async (request: Request, response: Response) => { entries.set(request.url, response.clone()); }),
    match: vi.fn(async (request: Request) => entries.get(request.url)?.clone())
  };
  const storage = {
    open: vi.fn(async () => cache),
    delete: vi.fn(async () => true)
  };
  vi.stubGlobal('caches', storage);
  return storage;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  installStorage();
  installCache();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('native storage persistence probe', () => {
  it('checks local storage, IndexedDB, Cache Storage and requests persistence', async () => {
    const storage = installStorage();
    const cache = installCache();
    const { probeStoragePersistence, storagePersistenceResult } = await import('../src/core/storagePersistence');

    const result = await probeStoragePersistence();

    expect(result).toMatchObject({
      localStorage: true, indexedDB: true, cacheStorage: true,
      persisted: true, usage: 1024, quota: 4096, ok: true, issues: []
    });
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(storage.estimate).toHaveBeenCalledOnce();
    expect(cache.delete).toHaveBeenCalledWith(expect.stringContaining('roametch-storage-probe-'));
    expect(storagePersistenceResult()).toBe(result);
    expect(mocks.emit).toHaveBeenCalledWith('storage:probed', result);
  });

  it('caches the probe result and does not request persistence twice', async () => {
    const storage = installStorage();
    const { probeStoragePersistence } = await import('../src/core/storagePersistence');

    const first = await probeStoragePersistence();
    const second = await probeStoragePersistence();

    expect(second).toBe(first);
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(mocks.emit).toHaveBeenCalledOnce();
  });

  it('does not request persistence for a non-native probe', async () => {
    const storage = installStorage();
    const { probeStoragePersistence } = await import('../src/core/storagePersistence');

    await probeStoragePersistence({ requestPersistence: false });

    expect(storage.persist).not.toHaveBeenCalled();
  });

  it('flags localStorage write failures', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { probeStoragePersistence } = await import('../src/core/storagePersistence');

    const result = await probeStoragePersistence();

    expect(result.localStorage).toBe(false);
    expect(result.indexedDB).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.issues).toContain('local-storage');
  });

  it('flags IndexedDB failures without hiding Cache Storage results', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => { throw new Error('blocked'); },
      deleteDatabase: vi.fn()
    });
    const { probeStoragePersistence } = await import('../src/core/storagePersistence');

    const result = await probeStoragePersistence();

    expect(result.indexedDB).toBe(false);
    expect(result.cacheStorage).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.issues).toContain('indexed-db');
  });

  it('treats Cache Storage as optional for app data durability', async () => {
    vi.stubGlobal('caches', {
      open: vi.fn(async () => { throw new Error('blocked'); }),
      delete: vi.fn(async () => false)
    });
    const { probeStoragePersistence } = await import('../src/core/storagePersistence');

    const result = await probeStoragePersistence();

    expect(result.cacheStorage).toBe(false);
    expect(result.ok).toBe(true);
    expect(result.issues).not.toContain('cache-storage');
  });
});
