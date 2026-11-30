import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createTrip: vi.fn(),
  getTrip: vi.fn(),
  addSegment: vi.fn(),
  updateTrip: vi.fn(),
  updateNativeLogCursor: vi.fn(),
  appendPoints: vi.fn(),
  pruneEmptySegments: vi.fn(),
  watch: vi.fn(),
  clearWatch: vi.fn(),
  readNativeLog: vi.fn(),
  clearNativeLog: vi.fn(),
  heal: vi.fn(),
  classifyActivityDetailed: vi.fn()
}));

vi.mock('../src/core/settings', () => ({
  get: vi.fn((key) => ({
    accuracyLimit: 65,
    ascentThreshold: 4,
    weightKg: 65,
    activity: 'auto',
    recordQuality: 'standard'
  })[key])
}));
vi.mock('../src/core/events', () => ({ emit: vi.fn() }));
vi.mock('../src/core/i18n', () => ({ t: vi.fn((key) => key), currentLang: () => 'zh' }));
vi.mock('../src/core/store', () => ({
  createTrip: mocks.createTrip,
  getTrip: mocks.getTrip,
  addSegment: mocks.addSegment,
  updateTrip: mocks.updateTrip,
  updateNativeLogCursor: mocks.updateNativeLogCursor,
  appendPoints: mocks.appendPoints,
  pruneEmptySegments: mocks.pruneEmptySegments,
  countTripSegments: async () => 1
}));
vi.mock('../src/core/elevation', () => ({
  patchFlushedAltitude: vi.fn(),
  resolveAltitude: vi.fn(async () => ({ alt: null }))
}));
vi.mock('../src/core/locks', () => ({
  acquireRecorderLock: vi.fn(async () => true),
  releaseRecorderLock: vi.fn(),
  broadcast: vi.fn(),
  isHolding: vi.fn(() => true)
}));
vi.mock('../src/core/wakelock', () => ({ requestWakeLock: vi.fn(), releaseWakeLock: vi.fn() }));
vi.mock('../src/core/keepalive', () => ({ armKeepAlive: vi.fn(), disarmKeepAlive: vi.fn() }));
vi.mock('../src/core/activity', () => ({
  ACTIVITY_CONFIDENCE_THRESHOLD: 0.56,
  classifyActivityDetailed: mocks.classifyActivityDetailed
}));
vi.mock('../src/core/storageKeys', () => ({ migrateLegacyKey: vi.fn() }));
vi.mock('../src/core/workerBridge', () => ({ computeStatsSummaryAsync: vi.fn() }));
vi.mock('../src/core/location', () => ({
  locationAdapter: {
    isNative: () => true,
    isAvailable: () => true,
    watch: mocks.watch,
    clearWatch: mocks.clearWatch,
    readNativeLog: mocks.readNativeLog,
    clearNativeLog: mocks.clearNativeLog,
    heal: mocks.heal,
    getLatestFix: () => null
  }
}));

const BASE_TIME = Date.UTC(2026, 0, 1, 12);

function installGlobals() {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible' });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() });
}

function entry(id: number, secondsAgo: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    lat: 30 + (id - 1) * 0.001,
    lon: 120,
    t: BASE_TIME - secondsAgo * 1000,
    acc: 5,
    alt: 100,
    altAcc: 5,
    speed: 1.8,
    heading: 0,
    source: 'native-log' as const,
    ...overrides
  };
}

async function startNativeRecorder(entries: ReturnType<typeof entry>[]) {
  installGlobals();
  const recorder = await import('../src/core/recorder');
  mocks.readNativeLog.mockImplementation(async (afterId: number) =>
    entries.filter((item) => item.id > afterId)
  );
  await recorder.startRecording({ activity: 'auto' });
  mocks.clearNativeLog.mockClear();
  mocks.addSegment.mockClear();
  mocks.appendPoints.mockClear();
  mocks.updateNativeLogCursor.mockClear();
  return recorder;
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.createTrip.mockResolvedValue({ id: 'trip-1', activity: 'auto', status: 'recording' });
  mocks.getTrip.mockResolvedValue({ id: 'trip-1', activity: 'auto', status: 'recording' });
  mocks.addSegment.mockResolvedValue({ id: 'seg-1' });
  mocks.updateTrip.mockResolvedValue(undefined);
  mocks.updateNativeLogCursor.mockResolvedValue(undefined);
  mocks.appendPoints.mockResolvedValue(undefined);
  mocks.pruneEmptySegments.mockResolvedValue(undefined);
  mocks.watch.mockReturnValue('native-watch');
  mocks.clearNativeLog.mockResolvedValue(undefined);
  mocks.heal.mockResolvedValue(undefined);
  mocks.classifyActivityDetailed.mockReturnValue({
    activity: null,
    confidence: 0.42,
    threshold: 0.56,
    lowConfidence: true,
    candidates: [],
    reasons: [],
    features: {}
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('recorder native backlog recovery', () => {
  it('accepts an old trusted backlog without using foreground time for segmentation', async () => {
    const entries = [entry(1, 1800), entry(2, 1740), entry(3, 1680)];
    const recorder = await startNativeRecorder(entries);

    expect(recorder.rec.status).toBe('recording');
    await expect(recorder.drainNativeBacklog()).resolves.toBe(3);
    expect(mocks.readNativeLog).toHaveBeenCalledWith(0, 100);

    expect(mocks.addSegment).not.toHaveBeenCalled();
    expect(mocks.appendPoints).toHaveBeenCalledTimes(3);
    expect(mocks.appendPoints).toHaveBeenNthCalledWith(1, 'seg-1', 'trip-1', [
      expect.objectContaining({ lat: 30, t: entries[0].t })
    ], { nativeCursor: 1 });
    expect(mocks.appendPoints).toHaveBeenLastCalledWith('seg-1', 'trip-1', [
      expect.objectContaining({ lat: 30.002, t: entries[2].t })
    ], { nativeCursor: 3 });
    expect(mocks.clearNativeLog.mock.calls).toEqual([[1], [2], [3]]);
  });

  it('advances the durable cursor for filtered entries before clearing them', async () => {
    const entries = [entry(1, 1800, { lat: 91 }), entry(2, 1740, { lat: 30 })];
    const recorder = await startNativeRecorder(entries);

    await expect(recorder.drainNativeBacklog()).resolves.toBe(2);

    expect(mocks.updateNativeLogCursor).toHaveBeenCalledWith('trip-1', 1);
    expect(mocks.appendPoints).toHaveBeenCalledTimes(1);
    expect(mocks.appendPoints).toHaveBeenCalledWith('seg-1', 'trip-1', [
      expect.objectContaining({ lat: 30, t: entries[1].t })
    ], { nativeCursor: 2 });
    expect(mocks.clearNativeLog.mock.calls).toEqual([[1], [2]]);
  });

  it('retains native entries when the Dexie write fails', async () => {
    const recorder = await startNativeRecorder([entry(1, 1800)]);
    mocks.appendPoints.mockRejectedValueOnce(new Error('disk full'));

    await expect(recorder.drainNativeBacklog()).resolves.toBe(-1);

    expect(mocks.clearNativeLog).not.toHaveBeenCalled();
    expect(mocks.updateNativeLogCursor).not.toHaveBeenCalled();
  });
});
