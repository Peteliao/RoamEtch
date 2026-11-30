import { emit } from './events';
import { isNativeShell } from './platform';

export type StoragePersistenceResult = {
  checkedAt: number;
  localStorage: boolean;
  indexedDB: boolean;
  cacheStorage: boolean;
  persisted: boolean | null;
  usage: number | null;
  quota: number | null;
  ok: boolean;
  issues: string[];
};

const PROBE_TIMEOUT_MS = 2500;
let cached: StoragePersistenceResult | null = null;
let pending: Promise<StoragePersistenceResult> | null = null;

export function storagePersistenceResult(): StoragePersistenceResult | null {
  return cached;
}

function within<T>(promise: Promise<T>, timeout = PROBE_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('storage-probe-timeout')), timeout);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

function probeLocalStorage(): boolean {
  const key = `roametch.storage-probe.${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    localStorage.setItem(key, 'ok');
    return localStorage.getItem(key) === 'ok';
  } catch {
    return false;
  } finally {
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
  }
}

function probeIndexedDB(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const name = `roametch-storage-probe-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let database: IDBDatabase | null = null;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      database?.close();
      try { indexedDB.deleteDatabase(name); } catch { /* probe database is temporary */ }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
    try {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('probe');
      request.onerror = () => finish(false);
      request.onblocked = () => finish(false);
      request.onsuccess = () => {
        database = request.result;
        if (settled) { database.close(); return; }
        database.onversionchange = () => database?.close();
        try {
          const transaction = database.transaction('probe', 'readwrite');
          const store = transaction.objectStore('probe');
          store.put('ok', 'value');
          const read = store.get('value');
          transaction.oncomplete = () => finish(read.result === 'ok');
          transaction.onerror = () => finish(false);
          transaction.onabort = () => finish(false);
        } catch {
          finish(false);
        }
      };
    } catch {
      finish(false);
    }
  });
}

function probeCacheStorage(): Promise<boolean> {
  if (typeof caches === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const name = `roametch-storage-probe-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let settled = false;
    const cleanup = () => { void caches.delete(name).catch(() => {}); };
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
    void (async () => {
      const cache = await caches.open(name);
      if (settled) return;
      const request = new Request(`https://roametch.invalid/storage-probe?${Date.now()}`);
      await cache.put(request, new Response('ok'));
      const response = await cache.match(request);
      finish(await response?.text() === 'ok');
    })().catch(() => finish(false));
  });
}

async function probeNativeStorageApi(requestPersistence: boolean) {
  let persisted: boolean | null = null;
  let usage: number | null = null;
  let quota: number | null = null;
  try {
    if (navigator.storage?.persisted) persisted = await within(navigator.storage.persisted());
    if (requestPersistence && navigator.storage?.persist) {
      await within(navigator.storage.persist());
      if (navigator.storage.persisted) persisted = await within(navigator.storage.persisted());
    }
    if (navigator.storage?.estimate) {
      const estimate = await within(navigator.storage.estimate());
      usage = typeof estimate.usage === 'number' ? estimate.usage : null;
      quota = typeof estimate.quota === 'number' ? estimate.quota : null;
    }
  } catch {
    persisted = persisted ?? null;
  }
  return { persisted, usage, quota };
}

export function probeStoragePersistence({ requestPersistence = isNativeShell() } = {}): Promise<StoragePersistenceResult> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  pending = (async () => {
    const [localStorageOk, indexedDBOk, cacheStorageOk, storage] = await Promise.all([
      Promise.resolve(probeLocalStorage()),
      probeIndexedDB(),
      probeCacheStorage(),
      probeNativeStorageApi(requestPersistence)
    ]);
    const issues: string[] = [];
    if (!localStorageOk) issues.push('local-storage');
    if (!indexedDBOk) issues.push('indexed-db');
    if (storage.persisted !== true) issues.push('not-persisted');
    const result: StoragePersistenceResult = {
      checkedAt: Date.now(),
      localStorage: localStorageOk,
      indexedDB: indexedDBOk,
      cacheStorage: cacheStorageOk,
      persisted: storage.persisted,
      usage: storage.usage,
      quota: storage.quota,
      ok: localStorageOk && indexedDBOk,
      issues
    };
    cached = result;
    emit('storage:probed', result);
    return result;
  })().finally(() => { pending = null; });
  return pending;
}
