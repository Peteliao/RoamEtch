import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LocationManager,
  normalizeLocation,
  type NativeLocationPlugin
} from '../src/core/location';

function nativeLocation(overrides: Record<string, unknown> = {}) {
  return {
    latitude: 30,
    longitude: 120,
    accuracy: 5,
    altitude: 100,
    altitudeAccuracy: 4,
    speed: 1.2,
    bearing: 90,
    time: 1000,
    ...overrides
  };
}

function nativeHarness() {
  let callback: ((location?: ReturnType<typeof nativeLocation>, error?: { code?: string; message?: string }) => void) | null = null;
  const plugin: NativeLocationPlugin = {
    start: vi.fn(async (_options, next) => { callback = next; }),
    stop: vi.fn(async () => {}),
    getLocationLog: vi.fn(async () => ({ entries: [] })),
    clearLocationLog: vi.fn(async () => {}),
    checkPermissions: vi.fn(async () => ({ location: 'granted' })),
    requestPermissions: vi.fn(async () => ({ location: 'granted', backgroundLocation: 'granted' }))
  };
  const addListener = vi.fn(async () => ({ remove: vi.fn() }));
  const manager = new LocationManager({
    isNative: () => true,
    loadNativePlugin: async () => plugin,
    loadAppPlugin: async () => ({ App: { addListener } })
  });
  return { manager, plugin, addListener, emit: (location = nativeLocation()) => callback?.(location) };
}

afterEach(() => vi.unstubAllGlobals());

describe('LocationManager native service ownership', () => {
  it('keeps the background service running when a foreground subscriber leaves', async () => {
    const { manager, plugin } = nativeHarness();
    const background = manager.watch({ background: true, log: true, onPosition: vi.fn() });
    const foreground = manager.watch({ background: false, onPosition: vi.fn() });
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(1));
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ locationLog: true }), expect.any(Function));
    expect(plugin.clearLocationLog).not.toHaveBeenCalled();

    manager.clearWatch(foreground);
    await Promise.resolve();
    expect(plugin.stop).not.toHaveBeenCalled();
    expect(plugin.start).toHaveBeenCalledTimes(1);

    manager.clearWatch(background);
    await vi.waitFor(() => expect(plugin.stop).toHaveBeenCalledTimes(1));
    expect(plugin.clearLocationLog).toHaveBeenCalledWith({});
  });

  it('keeps the background transport but disables logging when the recorder leaves', async () => {
    const { manager, plugin } = nativeHarness();
    const meetup = manager.watch({ background: true, onPosition: vi.fn() });
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(1));
    expect(plugin.start).toHaveBeenLastCalledWith(expect.objectContaining({ locationLog: false }), expect.any(Function));

    const recorder = manager.watch({ background: true, log: true, onPosition: vi.fn() });
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(2));
    expect(plugin.start).toHaveBeenLastCalledWith(expect.objectContaining({ locationLog: true }), expect.any(Function));
    expect(plugin.clearLocationLog).not.toHaveBeenCalled();

    manager.clearWatch(recorder);
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(3));
    expect(plugin.start).toHaveBeenLastCalledWith(expect.objectContaining({ locationLog: false }), expect.any(Function));
    expect(plugin.stop).toHaveBeenCalledTimes(2);
    expect(plugin.clearLocationLog).toHaveBeenCalledTimes(1);

    manager.clearWatch(meetup);
    await vi.waitFor(() => expect(plugin.stop).toHaveBeenCalledTimes(3));
  });

  it('downgrades to foreground-only mode and clears the durable queue', async () => {
    const { manager, plugin } = nativeHarness();
    const background = manager.watch({ background: true, log: true, onPosition: vi.fn() });
    const foreground = manager.watch({ background: false, onPosition: vi.fn() });
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(1));

    manager.clearWatch(background);
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(2));
    expect(plugin.stop).toHaveBeenCalledTimes(1);
    expect(plugin.clearLocationLog).toHaveBeenCalledWith({});
    expect(plugin.start).toHaveBeenLastCalledWith(expect.objectContaining({ locationLog: false }), expect.any(Function));

    manager.clearWatch(foreground);
    await vi.waitFor(() => expect(plugin.stop).toHaveBeenCalledTimes(2));
  });

  it('uses the shared native watch for one-shot positioning', async () => {
    const browserGet = vi.fn();
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: browserGet } });
    const { manager, plugin, emit } = nativeHarness();
    const pending = manager.getCurrentPosition({ timeout: 1000 });

    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(1));
    emit(nativeLocation({ time: 1234 }));

    await expect(pending).resolves.toMatchObject({ lat: 30, lon: 120, t: 1234, source: 'native-live' });
    expect(browserGet).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(plugin.stop).toHaveBeenCalledTimes(1));
  });

  it('requests native permissions in foreground, notification, background order', async () => {
    const { manager, plugin } = nativeHarness();
    const requests: string[][] = [];
    plugin.requestPermissions = vi.fn(async ({ permissions }) => {
      requests.push(permissions);
      return {
        location: 'granted',
        notification: permissions.includes('notification') ? 'denied' : 'prompt',
        backgroundLocation: permissions.includes('backgroundLocation') ? 'granted' : 'prompt'
      };
    });

    manager.watch({ background: true, log: true, onPosition: vi.fn() });
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(1));

    expect(requests).toEqual([['location'], ['notification'], ['backgroundLocation']]);
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ locationLog: true }), expect.any(Function));
  });

  it('falls back to foreground recording when background location is denied', async () => {
    const { manager, plugin } = nativeHarness();
    plugin.requestPermissions = vi.fn(async ({ permissions }) => ({
      location: 'granted',
      notification: permissions.includes('notification') ? 'denied' : 'prompt',
      backgroundLocation: 'denied'
    }));

    manager.watch({ background: true, log: true, onPosition: vi.fn() });
    await vi.waitFor(() => expect(plugin.start).toHaveBeenCalledTimes(1));

    const options = vi.mocked(plugin.start).mock.calls[0][0];
    expect(options).not.toHaveProperty('backgroundMessage');
    expect(options).toMatchObject({ locationLog: true, requestPermissions: false });
  });

  it('normalizes missing numeric fields without producing NaN', () => {
    expect(normalizeLocation({ latitude: 30, longitude: 120, accuracy: null }, 'web', 5000)).toEqual({
      lat: 30,
      lon: 120,
      acc: null,
      alt: null,
      altAcc: null,
      speed: null,
      heading: null,
      t: 5000,
      source: 'web'
    });
  });
});
