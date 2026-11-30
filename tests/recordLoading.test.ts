// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  maps: [] as any[],
  eventHandlers: new Map<string, Array<(payload?: any) => void>>(),
  requestWakeLock: vi.fn(async () => true),
  releaseWakeLock: vi.fn(async () => {}),
  updateWeatherLocation: vi.fn(),
  refreshWeather: vi.fn(async () => {}),
  setThemeModeOverride: vi.fn(),
  setThemeColorOverride: vi.fn(),
  rec: {
    status: 'idle' as 'idle' | 'recording' | 'paused' | 'finished',
    tripId: null as string | null,
    segmentId: null as string | null,
    live: null as any,
    simulated: false,
    permissionDenied: false,
    geoError: null,
    activityGuess: null,
    saveState: { pending: 0, lastSavedAt: 0, error: null, degraded: false }
  },
  rewalk: {
    active: false, tripId: null as string | null, name: '', mode: 'full-fwd',
    pts: [], cum: [], total: 0, idx: 0, maxIdx: 0, entryIdx: 0, entryAlong: 0,
    offTrack: 0, phase: 'locating', targetType: 'end', navTarget: null,
    navTargetType: null, lastFix: null, finished: false, departed: false,
    muted: false, sim: false, externalNav: false, approachBand: null
  },
  appState: {
    view: 'record', activeTripId: null as string | null, activeTripFull: null as any,
    editMode: false, showTripInRecord: false,
    tripDetail: { open: false, tripId: null as string | null, section: 'overview' }
  },
  getTrip: vi.fn(),
  loadTripTrack: vi.fn(),
  loadTripPreview: vi.fn(),
  listWaypoints: vi.fn(),
  loadTripFull: vi.fn(),
  findTrackGaps: vi.fn(),
  updateTrip: vi.fn(),
  addPhotoWaypoint: vi.fn(),
  deletePhotoWaypoint: vi.fn(),
  stopRecording: vi.fn(),
  findRecoverableTrip: vi.fn(),
  setActiveTrip: vi.fn(),
  refreshActiveTrip: vi.fn(),
  openCamera: vi.fn(),
  openWaypointModal: vi.fn(),
  modal: vi.fn(),
  navigate: vi.fn(),
  safetySettings: { enabled: false },
  openSafetyCheckIn: vi.fn(),
  sendSafetyNow: vi.fn()
}));

vi.mock('../src/core/i18n', () => ({
  t: (key: string, vars: Record<string, any> = {}) => {
    const values = Object.values(vars).map(String);
    return values.length ? `${key} ${values.join(' ')}` : key;
  },
  currentLang: () => 'en'
}));
vi.mock('../src/core/settings', () => ({
  get: (key: string) => ({
    language: 'en', activity: 'hike', units: 'metric', weightKg: 65,
    ascentThreshold: 4, panelCollapsed: false, oledBrightness: 70
  } as Record<string, any>)[key],
  set: vi.fn()
}));
vi.mock('../src/core/events', () => ({
  on: vi.fn((name: string, handler: (payload?: any) => void) => {
    const handlers = mocks.eventHandlers.get(name) || [];
    handlers.push(handler);
    mocks.eventHandlers.set(name, handlers);
    return vi.fn();
  }),
  emit: vi.fn()
}));
vi.mock('../src/core/recorder', () => ({
  rec: mocks.rec,
  startRecording: vi.fn(), pauseRecording: vi.fn(), resumeRecording: vi.fn(),
  stopRecording: mocks.stopRecording, continueTrip: vi.fn(),
  findRecoverableTrip: mocks.findRecoverableTrip, retryGeolocation: vi.fn(),
  setRecordingActivity: vi.fn(), flushBuffer: vi.fn()
}));
vi.mock('../src/core/keepalive', () => ({
  armKeepAlive: vi.fn(), disarmKeepAlive: vi.fn(), isKeepAliveActive: () => false
}));
vi.mock('../src/core/wakelock', () => ({
  requestWakeLock: mocks.requestWakeLock,
  releaseWakeLock: mocks.releaseWakeLock
}));
vi.mock('../src/core/theme', () => ({
  setThemeColorOverride: mocks.setThemeColorOverride,
  setThemeModeOverride: mocks.setThemeModeOverride
}));
vi.mock('../src/core/region', () => ({ regionState: { effective: 'global' } }));
vi.mock('../src/core/weatherService', () => ({
  updateWeatherLocation: mocks.updateWeatherLocation,
  refreshWeather: mocks.refreshWeather,
  weatherState: { location: null, ranking: null, current: null }
}));
vi.mock('../src/core/providers', () => ({
  availableBasemaps: () => [{ id: 'test', name: 'Test', nameEn: 'Test', kind: 'street', coordSystem: 'WGS' }]
}));
vi.mock('../src/core/geo', () => ({
  fmtDistance: (value: number) => ({ v: String(value), u: 'm' }),
  fmtDuration: (value: number) => String(value),
  fmtSpeed: (value: number) => ({ v: String(value), u: 'km/h' }),
  fmtPace: (value: number) => ({ v: String(value), u: '/km' }),
  fmtAltitude: (value: number) => ({ v: String(value), u: 'm' }),
  signalLevel: () => 0, haversine: () => 0, bearing: () => 0
}));
vi.mock('../src/core/calories', () => ({ estimateCalories: () => 0 }));
vi.mock('../src/core/elevation', () => ({ altSourceShortKey: () => '', altSourceTagClass: () => '' }));
vi.mock('../src/core/store', () => ({
  getTrip: mocks.getTrip,
  loadTripTrack: mocks.loadTripTrack,
  loadTripPreview: mocks.loadTripPreview,
  listWaypoints: mocks.listWaypoints,
  loadTripFull: mocks.loadTripFull,
  updateTrip: mocks.updateTrip,
  addPhotoWaypoint: mocks.addPhotoWaypoint,
  deletePhotoWaypoint: mocks.deletePhotoWaypoint
}));
vi.mock('../src/core/gapRepair', () => ({ findTrackGaps: mocks.findTrackGaps }));
vi.mock('../src/core/safety', () => ({ loadSafetySettings: () => mocks.safetySettings }));
vi.mock('../src/ui/safety', () => ({
  openSafetyCheckIn: mocks.openSafetyCheckIn,
  sendSafetyNow: mocks.sendSafetyNow
}));
vi.mock('../src/core/locks', () => ({ onBroadcast: () => vi.fn() }));
vi.mock('../src/core/history', () => ({ clearHistory: vi.fn() }));
vi.mock('../src/core/waypointMeta', () => ({ WP_ICONS: {} }));
vi.mock('../src/core/rewalk', () => ({
  rewalk: mocks.rewalk,
  stopRewalk: vi.fn(), toggleMute: vi.fn(), startSim: vi.fn(), stopSim: vi.fn(),
  getRewalkNavigation: vi.fn(), markExternalNavigation: vi.fn(), EXTERNAL_NAV_MIN_M: 1000
}));
vi.mock('../src/ui/state', () => ({
  appState: mocks.appState,
  setActiveTrip: mocks.setActiveTrip,
  refreshActiveTrip: mocks.refreshActiveTrip
}));
vi.mock('../src/ui/editor', () => ({
  openWaypointModal: mocks.openWaypointModal, moveWaypoint: vi.fn(), moveVertex: vi.fn(),
  insertVertex: vi.fn(), deleteVertex: vi.fn(), undoEdit: vi.fn(), redoEdit: vi.fn(),
  histState: () => ({ canUndo: false, canRedo: false })
}));
vi.mock('../src/ui/camera', () => ({ openCamera: mocks.openCamera }));
vi.mock('../src/ui/history', () => ({
  clearHistory: vi.fn(), backFromUIState: vi.fn(async () => {}), clearForwardUIState: vi.fn(async () => {}), currentUIState: () => null,
  pushUIState: () => ({ id: 1 }), pushOverlayState: () => 2,
  removeOverlayState: vi.fn(async () => {}), onUIPop: () => vi.fn()
}));
vi.mock('../src/ui/helpers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/ui/helpers')>();
  return { ...actual, toast: vi.fn(), modal: mocks.modal };
});
vi.mock('../src/ui/map', () => ({
  TrackMap: class FakeTrackMap {
    destroyed = false;
    liveMode = false;
    _liveFeats = new Map();
    posMarker = null;
    follow = false;
    basemapId = 'test';
    vectorFallback = false;
    map = { getZoom: () => 5 };
    constructor() { mocks.maps.push(this); }
    init() { return this; }
    observeViewportInset = vi.fn();
    updateViewportInset = vi.fn();
    setTrackData = vi.fn();
    setWaypoints = vi.fn();
    fitTrack = vi.fn();
    pendingFitTimer: ReturnType<typeof setTimeout> | null = null;
    fitTrackAfterViewportInset = vi.fn((padding = 60) => {
      this.fitTrack(padding);
      if (this.pendingFitTimer != null) clearTimeout(this.pendingFitTimer);
      this.pendingFitTimer = setTimeout(() => {
        this.pendingFitTimer = null;
        this.fitTrack(padding);
      }, 120);
    });
    updatePosition = vi.fn();
    endLive = vi.fn();
    startLive = vi.fn();
    setFollow = vi.fn();
    setEditMode = vi.fn();
    clearNavGuide = vi.fn();
    setNavGuide = vi.fn();
    clearPosition = vi.fn();
    clearHover = vi.fn();
    appendLive = vi.fn();
    flyTo = vi.fn();
    setBasemap = vi.fn();
    resize = vi.fn();
    pauseRendering = vi.fn();
    resumeRendering = vi.fn();
    destroy = vi.fn(() => {
      if (this.pendingFitTimer != null) clearTimeout(this.pendingFitTimer);
      this.pendingFitTimer = null;
    });
  }
}));

import { createRecordView } from '../src/ui/record';

const trip = { id: 'trip-1', name: 'Hike', activity: 'hike', status: 'finished', createdAt: 1_700_000_000_000 };
const points = [{ lat: 30, lon: 120, acc: 5, t: 1 }, { lat: 30.001, lon: 120.001, acc: 5, t: 2 }];
const segments = [{ id: 'seg-1', points }];
const waypoints = [{ id: 'wp-1', tripId: 'trip-1', type: 'note', lat: 30, lon: 120 }];
const track = { trip, segments };
const preview = { trip, segments, waypoints, readOnly: true };
let mounted: Array<{ destroy: () => void }> = [];
const originalCreateObjectURL = URL.createObjectURL;
const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');

async function mount() {
  const view = createRecordView(mocks.navigate);
  document.body.append(view.view);
  mounted.push(view);
  return view;
}

async function waitForIdleInit() {
  await vi.waitFor(() => expect(mocks.findRecoverableTrip).toHaveBeenCalled());
}

function emitRecorder(name: string, payload?: any) {
  for (const handler of [...(mocks.eventHandlers.get(name) || [])]) handler(payload);
}

async function finish(view: HTMLElement) {
  await waitForIdleInit();
  Object.assign(mocks.rec, { status: 'recording', tripId: 'trip-1' });
  (view.querySelector('.rec-btn.stop') as HTMLButtonElement).click();
  await vi.waitFor(() => expect(view.querySelector('.record-result-sheet')).not.toBeNull());
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
  mounted = [];
  mocks.maps.length = 0;
  mocks.eventHandlers.clear();
  Object.assign(mocks.rec, {
    status: 'idle', tripId: null, segmentId: null, live: null, simulated: false,
    permissionDenied: false, geoError: null, activityGuess: null,
    saveState: { pending: 0, lastSavedAt: 0, error: null, degraded: false }
  });
  Object.assign(mocks.rewalk, {
    active: false, tripId: null, name: '', mode: 'full-fwd', pts: [], cum: [],
    total: 0, idx: 0, maxIdx: 0, entryIdx: 0, entryAlong: 0, offTrack: 0,
    phase: 'locating', targetType: 'end', navTarget: null, navTargetType: null,
    lastFix: null, finished: false, departed: false, muted: false, sim: false,
    externalNav: false, approachBand: null
  });
  Object.assign(mocks.appState, {
    view: 'record', activeTripId: null, activeTripFull: null,
    editMode: false, showTripInRecord: false,
    tripDetail: { open: false, tripId: null, section: 'overview' }
  });
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
  mocks.getTrip.mockResolvedValue(trip);
  mocks.loadTripTrack.mockResolvedValue(track);
  mocks.listWaypoints.mockResolvedValue(waypoints);
  mocks.loadTripPreview.mockResolvedValue(preview);
  mocks.loadTripFull.mockResolvedValue({ ...track, waypoints, media: [{ blob: new Blob(['photo']) }] });
  mocks.findTrackGaps.mockReturnValue([]);
  mocks.updateTrip.mockResolvedValue(undefined);
  mocks.findRecoverableTrip.mockResolvedValue(null);
  mocks.refreshActiveTrip.mockResolvedValue(null);
  mocks.openCamera.mockReset();
  mocks.modal.mockReset().mockImplementation(({ body }: { body: HTMLElement }) => {
    document.body.append(body);
    return { close: vi.fn(() => body.remove()) };
  });
  mocks.navigate.mockResolvedValue(undefined);
  mocks.safetySettings.enabled = false;
  mocks.openSafetyCheckIn.mockReset();
  mocks.sendSafetyNow.mockReset().mockResolvedValue(undefined);
  mocks.stopRecording.mockImplementation(async () => {
    mocks.rec.status = 'finished';
    mocks.rec.tripId = null;
    mocks.rec.live = null;
    return 'trip-1';
  });
  mocks.setActiveTrip.mockImplementation(async (id: string) => {
    const full = await mocks.loadTripFull(id);
    mocks.appState.activeTripId = id;
    mocks.appState.activeTripFull = full;
    return full;
  });
});

afterEach(() => {
  for (const view of mounted) view.destroy();
  document.body.innerHTML = '';
  if (originalCreateObjectURL) URL.createObjectURL = originalCreateObjectURL;
  else delete (URL as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
  if (originalPermissions) Object.defineProperty(navigator, 'permissions', originalPermissions);
  else delete (navigator as any).permissions;
  vi.restoreAllMocks();
});

describe('record view bounded loading', () => {
  it('finishes and renames with track/waypoint reads only, without loading media', async () => {
    const view = await mount();
    await finish(view.view);

    expect(mocks.loadTripTrack).toHaveBeenCalledWith('trip-1');
    expect(mocks.listWaypoints).toHaveBeenCalledWith('trip-1');
    expect(mocks.maps[0].setTrackData).toHaveBeenCalledWith(segments, waypoints);
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
    expect(mocks.setActiveTrip).not.toHaveBeenCalled();

    const input = view.view.querySelector('#record-result-name') as HTMLInputElement;
    input.value = 'Renamed hike';
    input.dispatchEvent(new Event('input'));
    (view.view.querySelector('[data-result-action="done"]') as HTMLButtonElement).click();

    await vi.waitFor(() => expect(view.view.querySelector('.record-result-sheet')).toBeNull());
    expect(mocks.updateTrip).toHaveBeenCalledWith('trip-1', { name: 'Renamed hike' });
    expect(mocks.refreshActiveTrip).not.toHaveBeenCalled();
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
  });

  it('refits the finished track after the trip-view layout settles', async () => {
    const view = await mount();
    await finish(view.view);
    const target = mocks.maps[0];

    expect(target.endLive).toHaveBeenCalledTimes(1);
    expect(target.setTrackData).toHaveBeenCalledWith(segments, waypoints);
    await vi.waitFor(() => expect(target.fitTrack).toHaveBeenCalledTimes(2));
  });

  it('ignores an idle fix that arrives after recording finish begins', async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    const target = mocks.maps[0];
    await waitForIdleInit();
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    const staleFix = getCurrentPosition.mock.calls[0][0];

    await finish(view.view);
    staleFix({
      coords: { latitude: 30.2, longitude: 120.2, accuracy: 5, altitude: null, heading: null },
      timestamp: Date.now()
    });

    expect(target.updatePosition).not.toHaveBeenCalled();
    expect(target.flyTo).not.toHaveBeenCalled();
  });

  it('coalesces duplicate resume events while an idle fix is pending', async () => {
    const getCurrentPosition = vi.fn((_success: any, failure: any, _options?: any) => {
      queueMicrotask(() => failure({ code: 1, message: 'denied' }));
    });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    await mount();
    await waitForIdleInit();
    await vi.waitFor(() => expect(mocks.rec.permissionDenied).toBe(true));
    getCurrentPosition.mockClear();

    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('coalesces a Follow tap into the pending fix and then requests one fresh fix', async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));

    (view.view.querySelector('.map-tools button[title="record.follow"]') as HTMLButtonElement).click();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    getCurrentPosition.mock.calls[0][0]({
      coords: { latitude: 30.2, longitude: 120.2, accuracy: 5, altitude: null, heading: null },
      timestamp: Date.now()
    });
    await Promise.resolve();

    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(getCurrentPosition.mock.calls[1][2]).toMatchObject({ maximumAge: 0 });
    expect(target.updatePosition).not.toHaveBeenCalled();
    getCurrentPosition.mock.calls[1][0]({
      coords: { latitude: 30.3, longitude: 120.3, accuracy: 5, altitude: null, heading: null },
      timestamp: Date.now()
    });
    await Promise.resolve();
    expect(target.setFollow).toHaveBeenCalledWith(true);
    expect(target.updatePosition).toHaveBeenCalledTimes(1);
    expect(target.flyTo).toHaveBeenCalledWith(30.3, 120.3, 15);
  });

  it('invalidates a pending idle fix when destroyed', async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    const target = mocks.maps[0];
    await waitForIdleInit();
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    const pendingFix = getCurrentPosition.mock.calls[0][0];

    view.destroy();
    expect(() => pendingFix({
      coords: { latitude: 30.2, longitude: 120.2, accuracy: 5, altitude: null, heading: null },
      timestamp: Date.now()
    })).not.toThrow();
    expect(target.updatePosition).not.toHaveBeenCalled();
    expect(target.flyTo).not.toHaveBeenCalled();
  });

  it('ignores an active-trip preview that resolves after destroy', async () => {
    let resolvePreview!: (value: any) => void;
    Object.assign(mocks.rec, { status: 'recording', tripId: 'trip-1' });
    mocks.loadTripPreview.mockImplementation(() => new Promise((resolve) => { resolvePreview = resolve; }));
    const view = await mount();
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(mocks.loadTripPreview).toHaveBeenCalledWith('trip-1'));

    view.destroy();
    resolvePreview(preview);
    await Promise.resolve();
    await Promise.resolve();

    expect(target.setTrackData).not.toHaveBeenCalled();
    expect(target.fitTrack).not.toHaveBeenCalled();
  });

  it('cancels a delayed interrupted-trip preview when destroyed', async () => {
    vi.useFakeTimers();
    try {
      mocks.findRecoverableTrip.mockResolvedValue({ id: 'old-trip', name: 'Interrupted' });
      const view = await mount();
      const target = mocks.maps[0];
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect(mocks.loadTripPreview).toHaveBeenCalledWith('old-trip');

      view.destroy();
      await vi.advanceTimersByTimeAsync(600);

      expect(target.setTrackData).not.toHaveBeenCalled();
      expect(target.fitTrack).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores an interrupted-trip preview that resolves after recording starts', async () => {
    let resolvePreview!: (value: any) => void;
    mocks.findRecoverableTrip.mockResolvedValue({ id: 'old-trip', name: 'Interrupted' });
    mocks.loadTripPreview.mockImplementation(() => new Promise((resolve) => { resolvePreview = resolve; }));
    const view = await mount();
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(mocks.loadTripPreview).toHaveBeenCalledWith('old-trip'));

    Object.assign(mocks.rec, { status: 'recording', tripId: 'new-trip' });
    emitRecorder('recorder:started', { simulated: false });
    resolvePreview(preview);
    await Promise.resolve();
    await Promise.resolve();

    expect(target.setTrackData).not.toHaveBeenCalled();
    expect(target.fitTrack).not.toHaveBeenCalled();
  });

  it('cancels a delayed interrupted-trip preview when recording starts', async () => {
    vi.useFakeTimers();
    try {
      mocks.findRecoverableTrip.mockResolvedValue({ id: 'old-trip', name: 'Interrupted' });
      const view = await mount();
      const target = mocks.maps[0];
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect(mocks.loadTripPreview).toHaveBeenCalledWith('old-trip');

      Object.assign(mocks.rec, { status: 'recording', tripId: 'new-trip' });
      emitRecorder('recorder:started', { simulated: false });
      await vi.advanceTimersByTimeAsync(600);

      expect(target.setTrackData).not.toHaveBeenCalled();
      expect(target.fitTrack).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not attach a permission listener after destroy', async () => {
    const status: any = { state: 'denied', onchange: null };
    let resolveQuery!: (value: any) => void;
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: vi.fn(() => new Promise((resolve) => { resolveQuery = resolve; })) }
    });
    const view = await mount();

    view.destroy();
    resolveQuery(status);
    await Promise.resolve();
    await Promise.resolve();

    expect(status.onchange).toBeNull();
  });

  it('clears the stale marker and requests a fresh fix after exiting a finished trip', async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    await finish(view.view);
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    getCurrentPosition.mockClear();

    (view.view.querySelector('[data-result-action="done"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(view.view.querySelector('.record-result-sheet')).toBeNull());
    (view.view.querySelector('.vt-name + button') as HTMLButtonElement).click();

    expect(target.clearPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({ maximumAge: 0 });
  });

  it('reacquires idle location when geolocation permission becomes granted', async () => {
    const status: any = { state: 'denied', onchange: null };
    const getCurrentPosition = vi.fn((_success: any, failure: any, _options?: any) => {
      queueMicrotask(() => failure({ code: 1, message: 'denied' }));
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: vi.fn(async () => status) }
    });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    await waitForIdleInit();
    await vi.waitFor(() => expect(status.onchange).toBeTypeOf('function'));
    await vi.waitFor(() => expect(mocks.rec.permissionDenied).toBe(true));
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    getCurrentPosition.mockClear();

    status.state = 'granted';
    status.onchange();

    expect(mocks.rec.permissionDenied).toBe(false);
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({ maximumAge: 0 });
  });

  it('does not duplicate the initial fix when resume events arrive during initialization', async () => {
    const status: any = { state: 'granted', onchange: null };
    let resolveRecoverable!: (value: any) => void;
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: vi.fn(async () => status) }
    });
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    mocks.findRecoverableTrip.mockImplementation(() => new Promise((resolve) => { resolveRecoverable = resolve; }));
    await mount();
    await vi.waitFor(() => expect(mocks.findRecoverableTrip).toHaveBeenCalled());

    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    expect(getCurrentPosition).not.toHaveBeenCalled();

    resolveRecoverable(null);
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
  });

  it.each(['success', 'failure'] as const)('waits for a pending permission fix before recovering after %s', async (outcome) => {
    const status: any = { state: 'prompt', onchange: null };
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: vi.fn(async () => status) }
    });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(status.onchange).toBeTypeOf('function'));

    status.state = 'granted';
    status.onchange();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    const pendingSuccess = getCurrentPosition.mock.calls[0][0];
    const pendingFailure = getCurrentPosition.mock.calls[0][1];
    if (outcome === 'success') {
      pendingSuccess({
        coords: { latitude: 30.2, longitude: 120.2, accuracy: 5, altitude: null, heading: null },
        timestamp: Date.now()
      });
    } else {
      pendingFailure({ code: 2, message: 'unavailable' });
    }
    await Promise.resolve();

    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(getCurrentPosition.mock.calls[1][2]).toMatchObject({ maximumAge: 0 });
    expect(target.updatePosition).not.toHaveBeenCalled();

    getCurrentPosition.mock.calls[1][0]({
      coords: { latitude: 30.3, longitude: 120.3, accuracy: 5, altitude: null, heading: null },
      timestamp: Date.now()
    });
    await Promise.resolve();
    expect(target.updatePosition).toHaveBeenCalledTimes(1);
    expect(target.updatePosition).toHaveBeenCalledWith(30.3, 120.3, 5, null);
    view.destroy();
  });

  it('ignores an interrupted-trip query that resolves after a new recording starts', async () => {
    let resolveRecoverable!: (value: any) => void;
    mocks.findRecoverableTrip.mockImplementation(() => new Promise((resolve) => { resolveRecoverable = resolve; }));
    const view = await mount();
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(mocks.findRecoverableTrip).toHaveBeenCalled());

    Object.assign(mocks.rec, { status: 'recording', tripId: 'new-trip' });
    emitRecorder('recorder:started', { simulated: true });
    resolveRecoverable({ id: 'old-trip', name: 'Interrupted' });
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.loadTripPreview).not.toHaveBeenCalledWith('old-trip');
    expect(target.setTrackData).not.toHaveBeenCalled();
    view.destroy();
  });

  it('clears interrupted-trip state when a new recording starts so later idle fixes apply', async () => {
    mocks.findRecoverableTrip.mockResolvedValue({ id: 'old-trip', name: 'Interrupted' });
    mocks.loadTripPreview.mockResolvedValue(null);
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const view = await mount();
    const target = mocks.maps[0];
    await vi.waitFor(() => expect(mocks.loadTripPreview).toHaveBeenCalledWith('old-trip'));

    Object.assign(mocks.rec, { status: 'recording', tripId: 'new-trip' });
    emitRecorder('recorder:started', { simulated: true });
    await Promise.resolve();
    Object.assign(mocks.rec, { status: 'finished', tripId: null });
    window.dispatchEvent(new Event('focus'));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    getCurrentPosition.mock.calls[0][0]({
      coords: { latitude: 30.5, longitude: 120.5, accuracy: 5, altitude: null, heading: null },
      timestamp: Date.now()
    });
    await Promise.resolve();
    expect(target.updatePosition).toHaveBeenCalledWith(30.5, 120.5, 5, null);
    view.destroy();
  });

  it('reacquires idle location on window focus after a runtime permission grant', async () => {
    const status: any = { state: 'denied', onchange: null };
    const getCurrentPosition = vi.fn((_success: any, failure: any, _options?: any) => {
      queueMicrotask(() => failure({ code: 1, message: 'denied' }));
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: vi.fn(async () => status) }
    });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    await mount();
    await waitForIdleInit();
    await vi.waitFor(() => expect(mocks.rec.permissionDenied).toBe(true));
    getCurrentPosition.mockClear();

    status.state = 'granted';
    window.dispatchEvent(new Event('focus'));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({ maximumAge: 0 });
  });

  it('loads media on demand only when the result sheet opens analysis', async () => {
    const view = await mount();
    await finish(view.view);
    expect(mocks.loadTripFull).not.toHaveBeenCalled();

    (view.view.querySelector('[data-result-action="analysis"]') as HTMLButtonElement).click();

    await vi.waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('analysis'));
    expect(mocks.setActiveTrip).toHaveBeenCalledWith('trip-1');
    expect(mocks.loadTripFull).toHaveBeenCalledTimes(1);
  });

  it('prompts driving trips with large gaps and deep-links to track repair', async () => {
    const view = await mount();
    mocks.loadTripTrack.mockResolvedValue({
      trip: { ...trip, activity: 'drive' },
      segments: [{ id: 'seg-1', points }, { id: 'seg-2', points }]
    });
    mocks.findTrackGaps.mockReturnValue([{ index: 0, distance: 640 }]);
    await finish(view.view);

    const sheet = view.view.querySelector('.record-result-sheet')!;
    expect(sheet.textContent).toContain('record.gapRepairTitle');
    expect(sheet.textContent).toContain('640 m');
    (sheet.querySelector('[data-result-gap-repair]') as HTMLButtonElement).click();

    await vi.waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('analysis', { section: 'data', anchor: 'track-gaps' }));
    expect(mocks.setActiveTrip).toHaveBeenCalledWith('trip-1');
    expect(mocks.loadTripFull).toHaveBeenCalledTimes(1);
  });

  it('reattaches to an active recording without reading media', async () => {
    Object.assign(mocks.rec, { status: 'recording', tripId: 'trip-1' });
    await mount();

    await vi.waitFor(() => expect(mocks.maps[0].setTrackData).toHaveBeenCalledWith(segments, waypoints));
    expect(mocks.loadTripPreview).toHaveBeenCalledWith('trip-1');
    expect(mocks.loadTripTrack).not.toHaveBeenCalled();
    expect(mocks.listWaypoints).not.toHaveBeenCalled();
    expect(mocks.maps[0].updatePosition).toHaveBeenCalledWith(30.001, 120.001, 5, null);
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
    expect(mocks.setActiveTrip).not.toHaveBeenCalled();
  });

  it('refreshes quick-photo waypoints without loading the full track or media', async () => {
    Object.assign(mocks.rec, {
      status: 'recording', tripId: 'trip-1', live: { lat: 30, lon: 120 }
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true, value: vi.fn(() => 'blob:photo-thumb')
    });
    mocks.addPhotoWaypoint.mockResolvedValue({
      number: 1, waypoint: { id: 'photo-waypoint' }, media: { id: 'photo-media' }
    });
    const view = await mount();
    await vi.waitFor(() => expect(mocks.maps[0].setTrackData).toHaveBeenCalled());
    mocks.listWaypoints.mockClear();
    mocks.loadTripFull.mockClear();
    mocks.refreshActiveTrip.mockClear();

    (view.view.querySelector('.rec-btn.node') as HTMLButtonElement).click();
    (document.querySelectorAll('.sheet-row')[1] as HTMLButtonElement).click();
    const camera = mocks.openCamera.mock.calls[0][0];
    const result = await camera.onQuickSave({
      fix: { lat: 30, lon: 120 }, takenAt: 1, thumb: new Blob(['thumb'])
    });

    expect(result.ok).toBe(true);
    expect(mocks.listWaypoints).toHaveBeenCalledWith('trip-1');
    expect(mocks.maps[0].setWaypoints).toHaveBeenCalledWith(waypoints);
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
    expect(mocks.refreshActiveTrip).not.toHaveBeenCalled();

    await result.undo();
    expect(mocks.deletePhotoWaypoint).toHaveBeenCalledWith('photo-waypoint', 'trip-1', 'photo-media');
    expect(mocks.listWaypoints).toHaveBeenCalledTimes(2);
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
    expect(mocks.refreshActiveTrip).not.toHaveBeenCalled();
  });

  it('shows an interrupted trip through the bounded preview loader', async () => {
    mocks.findRecoverableTrip.mockResolvedValue({ id: 'trip-1', name: 'Interrupted', status: 'paused' });
    await mount();

    await vi.waitFor(() => expect(mocks.maps[0].setTrackData).toHaveBeenCalledWith(segments, waypoints), { timeout: 2000 });
    expect(mocks.loadTripPreview).toHaveBeenCalledWith('trip-1');
    expect(mocks.loadTripTrack).not.toHaveBeenCalled();
    expect(mocks.listWaypoints).not.toHaveBeenCalled();
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
    expect(mocks.setActiveTrip).not.toHaveBeenCalled();
  });

  it('creates recording additions as route nodes by default', async () => {
    const view = await mount();
    await waitForIdleInit();
    Object.assign(mocks.rec, {
      status: 'recording', tripId: 'trip-1', live: { lat: 30, lon: 120 }
    });
    view.refresh();

    (view.view.querySelector('.rec-btn.node') as HTMLButtonElement).click();
    const sheet = mocks.modal.mock.calls[0][0].body as HTMLElement;
    (sheet.querySelector('.sheet-row') as HTMLButtonElement).click();

    expect(mocks.openWaypointModal).toHaveBeenCalledWith(
      { lat: 30, lon: 120 },
      expect.objectContaining({ tripId: 'trip-1', defaultType: 'route' })
    );
  });

  it('opens a check-in confirmation from the map safety button without changing recording state', async () => {
    const view = await mount();
    await waitForIdleInit();
    (view.view.querySelector('.safety-entry') as HTMLButtonElement).click();
    expect(mocks.openSafetyCheckIn).toHaveBeenCalledWith('checkin');
    expect(mocks.rec.status).toBe('idle');
  });

  it('sends SOS after a two-second hold and swallows the following click', async () => {
    const view = await mount();
    await waitForIdleInit();
    const entry = view.view.querySelector('.safety-entry') as HTMLButtonElement;
    vi.useFakeTimers();
    try {
      const down = new MouseEvent('pointerdown', { bubbles: true });
      Object.defineProperty(down, 'pointerId', { value: 7 });
      entry.dispatchEvent(down);
      expect(entry.classList.contains('holding')).toBe(true);
      vi.advanceTimersByTime(1999);
      expect(mocks.sendSafetyNow).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(mocks.sendSafetyNow).toHaveBeenCalledWith('sos');
      entry.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      entry.click();
      expect(mocks.openSafetyCheckIn).not.toHaveBeenCalled();
      expect(entry.classList.contains('holding')).toBe(false);
      expect(mocks.rec.status).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels a short or cancelled safety hold', async () => {
    const view = await mount();
    await waitForIdleInit();
    const entry = view.view.querySelector('.safety-entry') as HTMLButtonElement;
    vi.useFakeTimers();
    try {
      const down = new MouseEvent('pointerdown', { bubbles: true });
      Object.defineProperty(down, 'pointerId', { value: 8 });
      entry.dispatchEvent(down);
      vi.advanceTimersByTime(1000);
      entry.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true }));
      vi.advanceTimersByTime(2000);
      expect(mocks.sendSafetyNow).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('OLED pocket lock', () => {
    async function enterFromIdle() {
      const view = await mount();
      await waitForIdleInit();
      const entry = view.view.querySelector('.power-lock-entry') as HTMLButtonElement;
      await vi.waitFor(() => expect(entry.disabled).toBe(false));
      expect(view.isPowerLockActive()).toBe(false);
      entry.click();
      expect(view.isPowerLockActive()).toBe(true);
      return { view, entry, target: mocks.maps[0] };
    }

    function unlock() {
      const ring = document.querySelector('.ps-unlock') as HTMLElement;
      ring.dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    }

    function powerSavePointer(type: string, pointerId: number, clientX = 100, clientY = 100) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
      Object.defineProperties(event, {
        pointerId: { value: pointerId },
        pointerType: { value: 'touch' }
      });
      return event;
    }

    function powerLockTouch(type: string, identifier: number, clientX: number) {
      const touch = { identifier, clientX, clientY: 120 };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        changedTouches: { value: [touch] },
        touches: { value: type === 'touchend' ? [] : [touch] }
      });
      return event;
    }

    it('enters manually from idle and restores the map, theme and wake lock on unlock', async () => {
      const { view, target } = await enterFromIdle();

      expect(mocks.rec.status).toBe('idle');
      expect(target.pauseRendering).toHaveBeenCalledTimes(1);
      expect((view.view.querySelector('#map-container') as HTMLElement).style.display).toBe('none');
      expect(document.documentElement.classList.contains('oled-lock')).toBe(true);
      expect(document.querySelector('#oled-dash')?.getAttribute('aria-hidden')).toBe('false');
      expect(mocks.setThemeModeOverride).toHaveBeenCalledWith('dark');
      expect(mocks.setThemeColorOverride).toHaveBeenCalledWith('#000000');
      expect(mocks.requestWakeLock).toHaveBeenCalledTimes(1);

      unlock();

      await vi.waitFor(() => expect(view.isPowerLockActive()).toBe(false));
      expect(target.resumeRendering).toHaveBeenCalledTimes(1);
      expect((view.view.querySelector('#map-container') as HTMLElement).style.display).toBe('');
      expect(document.documentElement.classList.contains('oled-lock')).toBe(false);
      expect(document.querySelector('#oled-dash')?.getAttribute('aria-hidden')).toBe('true');
      expect(mocks.setThemeColorOverride).toHaveBeenLastCalledWith(null);
      expect(mocks.setThemeModeOverride).toHaveBeenLastCalledWith(null);
      expect(mocks.releaseWakeLock).toHaveBeenCalledTimes(1);
    });

    it('cancels edge touch navigation only while pocket lock is active', async () => {
      const { view } = await enterFromIdle();
      const dash = document.querySelector('#oled-dash') as HTMLElement;
      const edgeStart = powerLockTouch('touchstart', 1, 2);
      const edgeMove = powerLockTouch('touchmove', 1, 90);
      const edgeEnd = powerLockTouch('touchend', 1, 90);
      const centerStart = powerLockTouch('touchstart', 2, 180);

      dash.dispatchEvent(edgeStart);
      dash.dispatchEvent(edgeMove);
      dash.dispatchEvent(edgeEnd);
      dash.dispatchEvent(centerStart);

      expect(edgeStart.defaultPrevented).toBe(true);
      expect(edgeMove.defaultPrevented).toBe(true);
      expect(edgeEnd.defaultPrevented).toBe(false);
      expect(centerStart.defaultPrevented).toBe(false);

      unlock();
      await vi.waitFor(() => expect(view.isPowerLockActive()).toBe(false));
      const afterExit = powerLockTouch('touchstart', 3, 2);
      dash.dispatchEvent(afterExit);
      expect(afterExit.defaultPrevented).toBe(false);
    });

    it('enters super power saver and exits only after two fingers hold for ten seconds', async () => {
      const { view } = await enterFromIdle();
      const dash = document.querySelector('#oled-dash') as HTMLElement;
      const button = document.querySelector('.ps-super-save') as HTMLButtonElement;
      mocks.requestWakeLock.mockClear();

      button.click();

      expect(view.isSuperPowerSaveActive()).toBe(true);
      expect(view.isPowerLockActive()).toBe(true);
      expect(dash.classList.contains('super-power-save')).toBe(true);
      expect(dash.getAttribute('aria-label')).toBe('record.superPowerSaveActive');
      expect(mocks.requestWakeLock).toHaveBeenCalledTimes(1);
      expect(mocks.releaseWakeLock).not.toHaveBeenCalled();

      vi.useFakeTimers();
      try {
        dash.dispatchEvent(powerSavePointer('pointerdown', 1));
        vi.advanceTimersByTime(10_000);
        expect(view.isSuperPowerSaveActive()).toBe(true);
        dash.dispatchEvent(powerSavePointer('pointerup', 1));

        dash.dispatchEvent(powerSavePointer('pointerdown', 1));
        vi.advanceTimersByTime(4_000);
        dash.dispatchEvent(powerSavePointer('pointerdown', 2));
        vi.advanceTimersByTime(9_999);
        expect(view.isSuperPowerSaveActive()).toBe(true);
        vi.advanceTimersByTime(1);

        expect(view.isSuperPowerSaveActive()).toBe(false);
        expect(view.isPowerLockActive()).toBe(true);
        expect(dash.classList.contains('super-power-save')).toBe(false);
        expect(dash.getAttribute('aria-label')).toBeNull();
        expect(mocks.releaseWakeLock).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('resets the super power saver timer after movement or an early finger lift', async () => {
      const { view } = await enterFromIdle();
      const dash = document.querySelector('#oled-dash') as HTMLElement;
      (document.querySelector('.ps-super-save') as HTMLButtonElement).click();

      vi.useFakeTimers();
      try {
        dash.dispatchEvent(powerSavePointer('pointerdown', 1));
        dash.dispatchEvent(powerSavePointer('pointerdown', 2));
        vi.advanceTimersByTime(5_000);
        dash.dispatchEvent(powerSavePointer('pointermove', 2, 130, 100));
        vi.advanceTimersByTime(10_000);
        expect(view.isSuperPowerSaveActive()).toBe(true);
        expect(dash.classList.contains('super-power-holding')).toBe(false);

        dash.dispatchEvent(powerSavePointer('pointercancel', 1));
        dash.dispatchEvent(powerSavePointer('pointerup', 2));
        dash.dispatchEvent(powerSavePointer('pointerdown', 1));
        dash.dispatchEvent(powerSavePointer('pointerdown', 2));
        vi.advanceTimersByTime(9_000);
        dash.dispatchEvent(powerSavePointer('pointerup', 2));
        vi.advanceTimersByTime(2_000);
        expect(view.isSuperPowerSaveActive()).toBe(true);
        dash.dispatchEvent(powerSavePointer('pointerup', 1));
      } finally {
        vi.useRealTimers();
      }
    });

    it('clears a pending super power saver gesture when pocket lock exits', async () => {
      const { view } = await enterFromIdle();
      const dash = document.querySelector('#oled-dash') as HTMLElement;
      (document.querySelector('.ps-super-save') as HTMLButtonElement).click();

      vi.useFakeTimers();
      try {
        dash.dispatchEvent(powerSavePointer('pointerdown', 1));
        dash.dispatchEvent(powerSavePointer('pointerdown', 2));
        unlock();
        expect(view.isPowerLockActive()).toBe(false);
        expect(view.isSuperPowerSaveActive()).toBe(false);
        expect(dash.classList.contains('super-power-save')).toBe(false);
        vi.advanceTimersByTime(10_000);
        expect(mocks.releaseWakeLock).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('cancels a pending super power saver gesture when the record view is destroyed', async () => {
      const { view } = await enterFromIdle();
      const dash = document.querySelector('#oled-dash') as HTMLElement;
      (document.querySelector('.ps-super-save') as HTMLButtonElement).click();

      vi.useFakeTimers();
      try {
        dash.dispatchEvent(powerSavePointer('pointerdown', 1));
        dash.dispatchEvent(powerSavePointer('pointerdown', 2));
        view.destroy();
        expect(view.isSuperPowerSaveActive()).toBe(false);
        expect(document.querySelector('#oled-dash')).toBeNull();
        vi.advanceTimersByTime(10_000);
      } finally {
        vi.useRealTimers();
      }
    });

    it('adds the SOS action only after safety is enabled and keeps keyboard confirmation available', async () => {
      const { view } = await enterFromIdle();
      expect(document.querySelectorAll('#oled-dash button')).toHaveLength(2);
      expect(document.querySelectorAll('[data-oled-action]')).toHaveLength(0);

      mocks.safetySettings.enabled = true;
      emitRecorder('safety:settings-changed', mocks.safetySettings);
      expect(document.querySelectorAll('#oled-dash button')).toHaveLength(3);
      const sos = document.querySelector('[data-oled-action="sos"]') as HTMLButtonElement;
      expect(sos.disabled).toBe(false);
      sos.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      expect(mocks.openSafetyCheckIn).toHaveBeenCalledWith('sos');
      expect(view.isPowerLockActive()).toBe(true);
      expect(mocks.rec.status).toBe('idle');
    });

    it('reuses a pending fix for OLED weather without moving the map after unlock', async () => {
      const getCurrentPosition = vi.fn();
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
      const view = await mount();
      const target = mocks.maps[0];
      await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));

      const entry = view.view.querySelector('.power-lock-entry') as HTMLButtonElement;
      entry.click();
      expect(view.isPowerLockActive()).toBe(true);
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      unlock();
      await vi.waitFor(() => expect(view.isPowerLockActive()).toBe(false));

      getCurrentPosition.mock.calls[0][0]({
        coords: { latitude: 30.4, longitude: 120.4, accuracy: 5, altitude: null, heading: null },
        timestamp: Date.now()
      });
      await Promise.resolve();

      expect(mocks.updateWeatherLocation).toHaveBeenCalledWith(30.4, 120.4);
      expect(target.updatePosition).toHaveBeenCalledWith(30.4, 120.4, 5, null);
      expect(target.flyTo).not.toHaveBeenCalled();
    });

    it('retries a failed OLED weather fix after permission is granted', async () => {
      const status: any = { state: 'prompt', onchange: null };
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: vi.fn(async () => status) }
      });
      const getCurrentPosition = vi.fn();
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
      const view = await mount();
      const target = mocks.maps[0];
      await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
      await vi.waitFor(() => expect(status.onchange).toBeTypeOf('function'));

      const entry = view.view.querySelector('.power-lock-entry') as HTMLButtonElement;
      entry.click();
      status.state = 'granted';
      status.onchange();
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      getCurrentPosition.mock.calls[0][1]({ code: 1, message: 'denied' });
      await Promise.resolve();

      expect(getCurrentPosition).toHaveBeenCalledTimes(2);
      expect(getCurrentPosition.mock.calls[1][2]).toMatchObject({ maximumAge: 0 });
      getCurrentPosition.mock.calls[1][0]({
        coords: { latitude: 30.6, longitude: 120.6, accuracy: 5, altitude: null, heading: null },
        timestamp: Date.now()
      });
      await Promise.resolve();
      expect(mocks.updateWeatherLocation).toHaveBeenCalledWith(30.6, 120.6);
      expect(target.updatePosition).toHaveBeenCalledWith(30.6, 120.6, 5, null);
      expect(target.flyTo).not.toHaveBeenCalled();
    });

    it('renders and fits the saved track when stopping directly from OLED', async () => {
      const { view, target } = await enterFromIdle();
      await finish(view.view);

      expect(view.isPowerLockActive()).toBe(false);
      expect(target.endLive).toHaveBeenCalledTimes(1);
      expect(target.setTrackData).toHaveBeenCalledWith(segments, waypoints);
      await vi.waitFor(() => expect(target.fitTrack).toHaveBeenCalledTimes(2));
    });

    it('re-enables the entry after saving and exiting a finished trip view', async () => {
      const view = await mount();
      await finish(view.view);
      const entry = view.view.querySelector('.power-lock-entry') as HTMLButtonElement;
      expect(entry.disabled).toBe(true);

      (view.view.querySelector('[data-result-action="done"]') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(view.view.querySelector('.record-result-sheet')).toBeNull());
      expect(view.view.querySelector('.vt-name')).not.toBeNull();
      expect(entry.disabled).toBe(true);

      (view.view.querySelector('.vt-name + button') as HTMLButtonElement).click();
      expect(view.view.querySelector('.vt-name')).toBeNull();
      expect(mocks.rec.status).toBe('finished');
      expect(entry.disabled).toBe(false);

      entry.click();
      expect(view.isPowerLockActive()).toBe(true);
    });

    it('reacquires the wake lock on pause and direct stop while OLED is active', async () => {
      const { view } = await enterFromIdle();

      mocks.requestWakeLock.mockClear();
      mocks.rec.status = 'paused';
      emitRecorder('recorder:paused');
      expect(mocks.requestWakeLock).toHaveBeenCalledTimes(1);

      mocks.requestWakeLock.mockClear();
      mocks.rec.status = 'finished';
      emitRecorder('recorder:stopped');
      expect(mocks.requestWakeLock).toHaveBeenCalledTimes(1);
      expect(view.isPowerLockActive()).toBe(true);

      unlock();
      await vi.waitFor(() => expect(view.isPowerLockActive()).toBe(false));
      expect(mocks.releaseWakeLock).toHaveBeenCalledTimes(1);
    });
  });

  it('redraws an active re-walk with a preview instead of full media loading', async () => {
    Object.assign(mocks.rewalk, {
      active: true, tripId: 'trip-1', name: 'Hike', cum: [0, 100], total: 100
    });
    await mount();

    await vi.waitFor(() => expect(mocks.maps[0].setTrackData).toHaveBeenCalledWith(segments, waypoints));
    expect(mocks.loadTripPreview).toHaveBeenCalledWith('trip-1');
    expect(mocks.loadTripTrack).not.toHaveBeenCalled();
    expect(mocks.listWaypoints).not.toHaveBeenCalled();
    expect(mocks.loadTripFull).not.toHaveBeenCalled();
  });
});
