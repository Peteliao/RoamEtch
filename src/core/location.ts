import { Capacitor } from '@capacitor/core';
import { emit } from './events';

export type LocationFix = {
  lat: number;
  lon: number;
  acc: number | null;
  alt: number | null;
  altAcc: number | null;
  speed: number | null;
  heading: number | null;
  t: number;
  source: 'web' | 'native-live' | 'native-log';
};

export type LocationError = { code: number; message?: string };
export type LocationWatchOptions = {
  enableHighAccuracy?: boolean;
  maximumAge?: number;
  timeout?: number;
};

export type NativeLogEntry = LocationFix & { id: number };

export type LocationSubscriber = {
  onPosition: (fix: LocationFix) => void;
  onError?: (error: LocationError) => void;
  onResume?: () => void;
  onNativeActivity?: () => void;
  background?: boolean;
  log?: boolean;
  options?: LocationWatchOptions;
};

type NativeLocation = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  altitude: number | null;
  altitudeAccuracy: number | null;
  speed: number | null;
  bearing: number | null;
  time: number | null;
};

type NativeLogResult = { entries: Array<NativeLocation & { id: number }> };
type NativePermission = 'location' | 'backgroundLocation' | 'notification';

export type NativeLocationPlugin = {
  start: (options: Record<string, unknown>, callback: (location?: NativeLocation, error?: { code?: string; message?: string }) => void) => Promise<void>;
  stop: () => Promise<void>;
  getLocationLog: (options: { afterId: number; limit: number }) => Promise<NativeLogResult>;
  clearLocationLog: (options: { upToId?: number }) => Promise<void>;
  checkPermissions: () => Promise<Record<string, string>>;
  requestPermissions: (options: { permissions: NativePermission[] }) => Promise<Record<string, string>>;
};

type AppStateChange = { isActive: boolean };
type NativeAppPlugin = {
  App: {
    addListener: (event: 'appStateChange', callback: (state: AppStateChange) => void) => Promise<{ remove: () => void }>;
  };
};

export type LocationManagerOptions = {
  isNative?: () => boolean;
  loadNativePlugin?: () => Promise<NativeLocationPlugin>;
  loadAppPlugin?: () => Promise<NativeAppPlugin>;
};

function finiteOrNull(value: unknown): number | null {
  return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
}

export function normalizeLocation(location: Partial<NativeLocation>, source: LocationFix['source'], fallbackTime = Date.now()): LocationFix {
  const t = finiteOrNull(location.time);
  return {
    lat: Number(location.latitude),
    lon: Number(location.longitude),
    acc: finiteOrNull(location.accuracy),
    alt: finiteOrNull(location.altitude),
    altAcc: finiteOrNull(location.altitudeAccuracy),
    speed: finiteOrNull(location.speed),
    heading: finiteOrNull(location.bearing),
    t: t != null && t > 0 ? t : fallbackTime,
    source
  };
}

export function normalizeNativeLogEntry(entry: NativeLocation & { id: number }): NativeLogEntry {
  return { ...normalizeLocation(entry, 'native-log'), id: entry.id };
}

function browserError(error: any): LocationError {
  return { code: Number(error?.code) || 2, message: error?.message || undefined };
}

function nativeError(error: { code?: string; message?: string }): LocationError {
  const code = String(error?.code || '').toUpperCase();
  if (code.includes('PERMISSION') || code.includes('NOT_AUTHORIZED')) return { code: 1, message: error?.message };
  if (code.includes('TIMEOUT')) return { code: 3, message: error?.message };
  return { code: 2, message: error?.message };
}

export class LocationManager {
  private subscribers = new Map<string, LocationSubscriber>();
  private webWatches = new Map<string, number>();
  private sequence = 0;
  private nativeRunning = false;
  private nativeBackground = false;
  private nativeLog = false;
  private nativeSync: Promise<void> = Promise.resolve();
  private nativePlugin: NativeLocationPlugin | null = null;
  private appListener: { remove: () => void } | null = null;
  private latestFix: LocationFix | null = null;
  private lastPermissionWarning = '';
  private readonly native: boolean;
  private readonly loadNativePlugin: () => Promise<NativeLocationPlugin>;
  private readonly loadAppPlugin: () => Promise<NativeAppPlugin>;

  constructor(options: LocationManagerOptions = {}) {
    this.native = options.isNative?.() ?? Capacitor.isNativePlatform();
    this.loadNativePlugin = options.loadNativePlugin ?? (async () => {
      const module = await import('@capgo/background-geolocation');
      return module.BackgroundGeolocation as unknown as NativeLocationPlugin;
    });
    this.loadAppPlugin = options.loadAppPlugin ?? (async () => {
      const module = await import('@capacitor/app');
      return module as unknown as NativeAppPlugin;
    });
  }

  isNative() {
    return this.native;
  }

  isAvailable() {
    return this.native || !!globalThis.navigator?.geolocation;
  }

  watch(subscriber: LocationSubscriber): string {
    const id = `location-${++this.sequence}`;
    this.subscribers.set(id, subscriber);
    if (this.native) {
      void this.syncNativeService();
    } else {
      const watchId = globalThis.navigator?.geolocation?.watchPosition(
        (position) => {
          const fix = normalizeLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            altitude: position.coords.altitude,
            altitudeAccuracy: position.coords.altitudeAccuracy,
            speed: position.coords.speed,
            bearing: position.coords.heading,
            time: position.timestamp
          }, 'web');
          this.latestFix = fix;
          subscriber.onPosition(fix);
        },
        (error) => subscriber.onError?.(browserError(error)),
        subscriber.options
      );
      if (watchId != null) this.webWatches.set(id, watchId);
    }
    return id;
  }

  clearWatch(id: string): Promise<void> {
    const subscriber = this.subscribers.get(id);
    this.subscribers.delete(id);
    const webWatch = this.webWatches.get(id);
    if (webWatch != null) {
      try { globalThis.navigator?.geolocation?.clearWatch(webWatch); } catch { /* already gone */ }
      this.webWatches.delete(id);
    }
    if (this.native && subscriber) return this.syncNativeService();
    return Promise.resolve();
  }

  getCurrentPosition(options: LocationWatchOptions = {}): Promise<LocationFix> {
    if (this.native) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error?: LocationError) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.clearWatch(id);
          if (error) reject(error);
        };
        const id = this.watch({
          background: false,
          options,
          onPosition: (fix) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.clearWatch(id);
            resolve(fix);
          },
          onError: (error) => finish(error)
        });
        const timer = setTimeout(() => finish({ code: 3, message: 'geolocation-timeout' }), options.timeout ?? 15_000);
      });
    }
    if (!globalThis.navigator?.geolocation) return Promise.reject({ code: 2, message: 'geolocation-unavailable' });
    return new Promise((resolve, reject) => {
      globalThis.navigator.geolocation.getCurrentPosition(
        (position) => {
          const fix = normalizeLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            altitude: position.coords.altitude,
            altitudeAccuracy: position.coords.altitudeAccuracy,
            speed: position.coords.speed,
            bearing: position.coords.heading,
            time: position.timestamp
          }, 'web');
          this.latestFix = fix;
          resolve(fix);
        },
        (error) => reject(browserError(error)),
        options
      );
    });
  }

  getLatestFix() {
    return this.latestFix;
  }

  async readNativeLog(afterId: number, limit = 200): Promise<NativeLogEntry[]> {
    if (!this.native) return [];
    const plugin = await this.getNativePlugin();
    const result = await plugin.getLocationLog({ afterId, limit });
    return (result.entries || []).map(normalizeNativeLogEntry);
  }

  async clearNativeLog(upToId?: number) {
    if (!this.native) return;
    const plugin = await this.getNativePlugin();
    await plugin.clearLocationLog(upToId == null ? {} : { upToId });
  }

  async checkPermissions() {
    if (!this.native) return { location: 'granted', backgroundLocation: 'granted', notification: 'granted' };
    return this.getNativePlugin().then((plugin) => plugin.checkPermissions());
  }

  async requestPermissions(permissions: NativePermission[]) {
    if (!this.native) return { location: 'granted', backgroundLocation: 'granted', notification: 'granted' };
    return this.getNativePlugin().then((plugin) => plugin.requestPermissions({ permissions }));
  }

  async heal() {
    if (!this.native) return;
    await this.ensureAppListener();
    for (const subscriber of this.subscribers.values()) subscriber.onResume?.();
    if (this.subscribers.size) await this.syncNativeService(true);
  }

  private async getNativePlugin() {
    if (!this.nativePlugin) this.nativePlugin = await this.loadNativePlugin();
    return this.nativePlugin;
  }

  private backgroundCount() {
    let count = 0;
    for (const subscriber of this.subscribers.values()) if (subscriber.background) count++;
    return count;
  }

  private logCount() {
    let count = 0;
    for (const subscriber of this.subscribers.values()) if (subscriber.log) count++;
    return count;
  }

  private syncNativeService(force = false): Promise<void> {
    const run = this.nativeSync.then(async () => {
      if (!this.subscribers.size) {
        await this.stopNativeService(true);
        return;
      }
      const background = this.backgroundCount() > 0;
      const log = this.logCount() > 0;
      if (!force && this.nativeRunning && background === this.nativeBackground && log === this.nativeLog) return;
      await this.restartNativeService(background, log);
    }).catch((error) => {
      const normalized = nativeError(error);
      for (const subscriber of this.subscribers.values()) subscriber.onError?.(normalized);
    });
    this.nativeSync = run;
    return run;
  }

  private async requestNativePermissions(background: boolean) {
    const plugin = await this.getNativePlugin();
    let status = await plugin.requestPermissions({ permissions: ['location'] });
    if (!background || status.location !== 'granted') return status;
    try {
      status = await plugin.requestPermissions({ permissions: ['notification'] });
    } catch (error) {
      console.warn('native notification permission request failed', error);
    }
    try {
      status = await plugin.requestPermissions({ permissions: ['backgroundLocation'] });
    } catch (error) {
      console.warn('native background location permission request failed', error);
    }
    const notificationDenied = status.notification === 'denied' || status.notification === 'prompt';
    const backgroundDenied = status.backgroundLocation !== 'granted';
    const warning = `${notificationDenied}:${backgroundDenied}`;
    if ((notificationDenied || backgroundDenied) && warning !== this.lastPermissionWarning) {
      this.lastPermissionWarning = warning;
      emit('location:permissions', { notificationDenied, backgroundDenied });
    } else if (!notificationDenied && !backgroundDenied) {
      this.lastPermissionWarning = '';
    }
    return status;
  }

  private async restartNativeService(background: boolean, log: boolean) {
    const plugin = await this.getNativePlugin();
    const permissions = await this.requestNativePermissions(background);
    background = background && permissions.backgroundLocation === 'granted';
    if (this.nativeRunning) await plugin.stop();
    if (this.nativeLog && !log) await plugin.clearLocationLog({});
    await plugin.start({
      backgroundTitle: 'RoamEtch',
      ...(background ? { backgroundMessage: 'Recording your trip in the background.' } : {}),
      locationLog: log,
      locationLogSqlite: false,
      locationLogMaxEntries: 100000,
      requestPermissions: false,
      stale: false
    }, (location, error) => {
      if (error) {
        const normalized = nativeError(error);
        for (const subscriber of this.subscribers.values()) subscriber.onError?.(normalized);
        return;
      }
      if (!location) return;
      const fix = normalizeLocation(location, 'native-live');
      this.latestFix = fix;
      for (const subscriber of this.subscribers.values()) {
        subscriber.onPosition(fix);
        if (log) subscriber.onNativeActivity?.();
      }
    });
    this.nativeRunning = true;
    this.nativeBackground = background;
    this.nativeLog = log;
    await this.ensureAppListener();
  }

  private async stopNativeService(clearLog: boolean) {
    if (this.nativeRunning) {
      const plugin = await this.getNativePlugin();
      await plugin.stop();
    }
    this.nativeRunning = false;
    this.nativeBackground = false;
    this.nativeLog = false;
    if (clearLog) await this.clearNativeLog();
  }

  private async ensureAppListener() {
    if (this.appListener) return;
    const { App } = await this.loadAppPlugin();
    this.appListener = await App.addListener('appStateChange', (state) => {
      if (state.isActive) void this.heal();
    });
  }
}

export const locationAdapter = new LocationManager();
