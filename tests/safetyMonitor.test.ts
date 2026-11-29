// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendSafetyCheckIn: vi.fn()
}));

vi.mock('../src/core/notifier', () => ({
  sendSafetyCheckIn: mocks.sendSafetyCheckIn
}));

import {
  createWebhook,
  defaultSafetySettings,
  loadSafetySettings,
  saveSafetySettings,
  type SafetyPosition,
  type SafetySettings
} from '../src/core/safety';
import {
  resetBatteryCheckInState,
  startSafetyMonitor,
  stopSafetyMonitor
} from '../src/core/safetyMonitor';

const NOW = Date.parse('2026-11-28T08:00:00Z');
const BATTERY_CYCLE_KEY = 'localtrace.safety.battery-cycle.v1';
const LAST_AUTO_AT_KEY = 'localtrace.safety.last-auto-at.v1';
let recording = true;
let position: SafetyPosition;
const originalGetBattery = Object.getOwnPropertyDescriptor(navigator, 'getBattery');

function configure(overrides: Partial<SafetySettings> = {}) {
  return saveSafetySettings({
    ...defaultSafetySettings(),
    enabled: true,
    disclaimerAccepted: true,
    senderAlias: 'Alex',
    emergencyEmails: ['family@example.com'],
    emailMode: 'relay',
    relayProxyUrl: 'https://relay.example.com',
    autoCheckInIntervalMin: 15,
    ...overrides
  });
}

function createBattery(level: number, charging = false) {
  const battery = new EventTarget() as EventTarget & { level: number; charging: boolean };
  battery.level = level;
  battery.charging = charging;
  return battery;
}

function installBattery(battery: ReturnType<typeof createBattery>) {
  Object.defineProperty(navigator, 'getBattery', {
    configurable: true,
    value: vi.fn(async () => battery)
  });
  return battery;
}

async function changeBattery(battery: ReturnType<typeof createBattery>, level: number, charging = battery.charging) {
  battery.level = level;
  battery.charging = charging;
  battery.dispatchEvent(new Event('levelchange'));
  await flush();
}

async function beginDischarge(battery: ReturnType<typeof createBattery>, level = 1) {
  await changeBattery(battery, level, true);
  await changeBattery(battery, level, false);
}

function batteryCycle() {
  return JSON.parse(localStorage.getItem(BATTERY_CYCLE_KEY) || 'null');
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

function start(positionFollowsClock = true) {
  return startSafetyMonitor({
    getSnapshot: () => ({
      position: positionFollowsClock ? { ...position, timestamp: Date.now() } : position,
      recording
    }),
    getLanguage: () => 'en'
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  localStorage.clear();
  recording = true;
  position = { lat: 30, lon: 120, timestamp: NOW, recordingState: 'recording' };
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  Object.defineProperty(navigator, 'getBattery', { configurable: true, value: undefined });
  mocks.sendSafetyCheckIn.mockResolvedValue([{ channel: 'email', ok: true, detail: 'ok' }]);
});

afterEach(() => {
  stopSafetyMonitor();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  if (originalGetBattery) Object.defineProperty(navigator, 'getBattery', originalGetBattery);
  else delete (navigator as Navigator & { getBattery?: unknown }).getBattery;
});

describe('safety monitor', () => {
  it('sends scheduled check-ins only in a visible active recording with automated options', async () => {
    configure();
    const stop = start();
    await flush();

    await vi.advanceTimersByTimeAsync(15 * 60_000);

    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledWith(
      loadSafetySettings(),
      expect.objectContaining({ lat: 30, lon: 120 }),
      'checkin',
      'en',
      expect.objectContaining({ automated: true, allowProtocolLaunch: false })
    );
    stop();
  });

  it.each([5, 17])('sends automatic check-ins at a %i-minute interval', async (interval) => {
    configure({ autoCheckInIntervalMin: interval });
    const stop = start();
    await flush();

    await vi.advanceTimersByTimeAsync((interval - 1) * 60_000);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('includes direct TG channels in automatic reporting without requiring a relay', async () => {
    const telegram = {
      ...createWebhook('telegram'),
      botToken: '123456789:abcdefghijklmnopqrstuvwxyzABCDE',
      chatId: '-1001234567890'
    };
    configure({
      emergencyEmails: [],
      emailMode: 'mailto',
      relayProxyUrl: '',
      webhooks: [telegram],
      autoCheckInIntervalMin: 15,
      lowBatteryStepPercent: 5
    });
    const stop = start();
    await flush();

    await vi.advanceTimersByTimeAsync(15 * 60_000);

    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(loadSafetySettings().webhooks[0].platform).toBe('telegram');
    stop();
  });

  it('does not send while stopped or with a stale position', async () => {
    configure();
    recording = false;
    const stop = start(false);
    await flush();
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();

    recording = true;
    position.timestamp = Date.now() - 6 * 60_000;
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    stop();
  });

  it('catches up once when the app returns to the foreground', async () => {
    configure();
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    const stop = start();
    await flush();
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();

    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reports once for every five-percent drop from the charging baseline', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();

    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(batteryCycle()).toEqual({ baseline: 100, previous: 95, reportedThrough: 95, pending: null });
    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.9);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.85);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(3);
    stop();
  });

  it('waits for exact five-percent boundaries instead of reporting within a band', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.99);
    await changeBattery(battery, 0.96);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    expect(batteryCycle()).toMatchObject({ previous: 96, pending: null });

    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.94);
    await changeBattery(battery, 0.91);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    await changeBattery(battery, 0.9);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does not treat floating-point drift within a percentage band as a boundary', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.956);
    await changeBattery(battery, 0.954);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    expect(batteryCycle()).toMatchObject({ previous: 96, reportedThrough: 100, pending: null });

    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(mocks.sendSafetyCheckIn.mock.calls[0][1].batteryLevel).toBe(0.95);
    stop();
  });

  it('reports an exact 55 percent boundary without floating-point drift', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.6);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.55);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    expect(mocks.sendSafetyCheckIn.mock.calls[1][1].batteryLevel).toBe(0.55);
    expect(batteryCycle()).toEqual({ baseline: 100, previous: 55, reportedThrough: 55, pending: null });
    stop();
  });

  it('reports the final drop from five percent to zero', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.05);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(batteryCycle()).toMatchObject({ reportedThrough: 5, pending: null });

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    expect(batteryCycle()).toEqual({ baseline: 100, previous: 0, reportedThrough: 0, pending: null });
    stop();
  });

  it('starts mid-discharge without a retroactive report', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(0.3));
    const stop = start();
    await flush();
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    await changeBattery(battery, 0.29);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    await changeBattery(battery, 0.25);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('keeps a crossed battery boundary pending through delivery cooldown', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    await changeBattery(battery, 0.9);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(batteryCycle().pending).toBe(90);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    expect(batteryCycle()).toMatchObject({ reportedThrough: 90, pending: null });
    stop();
  });

  it('keeps pending battery reports through unrelated settings changes', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    await changeBattery(battery, 0.9);
    expect(batteryCycle().pending).toBe(90);

    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5, senderAlias: 'Updated' });
    expect(batteryCycle().pending).toBe(90);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    expect(batteryCycle()).toMatchObject({ reportedThrough: 90, pending: null });
    stop();
  });

  it('clears a pending battery report when reporting is disabled', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    await changeBattery(battery, 0.9);
    expect(batteryCycle().pending).toBe(90);

    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 0 });
    expect(batteryCycle().pending).toBeNull();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('resets reported boundaries only after reaching a full charge', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);

    await changeBattery(battery, 0.95, true);
    expect(batteryCycle()).toMatchObject({ baseline: 100, reportedThrough: 95, pending: null });
    await changeBattery(battery, 0.95, false);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.9);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);

    await changeBattery(battery, 0.99, true);
    expect(batteryCycle()).toMatchObject({ reportedThrough: 90, pending: null });
    await changeBattery(battery, 0.99, false);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.94);
    await changeBattery(battery, 0.9);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    await changeBattery(battery, 0.85);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(3);

    await changeBattery(battery, 1, true);
    expect(batteryCycle()).toMatchObject({ baseline: 100, reportedThrough: 100, pending: null });
    await changeBattery(battery, 1, false);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(4);
    stop();
  });

  it('keeps a pending report through partial charging until the cooldown expires', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    await changeBattery(battery, 0.9);
    expect(batteryCycle().pending).toBe(90);

    await changeBattery(battery, 0.95, true);
    expect(batteryCycle().pending).toBe(90);
    await changeBattery(battery, 0.95, false);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    expect(batteryCycle()).toMatchObject({ reportedThrough: 90, pending: null });
    stop();
  });

  it('coalesces large battery drops without repeating the same reading', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.8);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(batteryCycle()).toMatchObject({ previous: 80, reportedThrough: 80, pending: null });
    await changeBattery(battery, 0.8);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.75);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    stop();
  });

  it('persists reported and pending boundaries and the delivery cooldown across restarts', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.9);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(Number(localStorage.getItem(LAST_AUTO_AT_KEY))).toBe(NOW);
    stop();

    const stopAfterReload = start();
    await flush();
    await changeBattery(battery, 0.85);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(batteryCycle()).toMatchObject({ baseline: 100, reportedThrough: 90, pending: 85 });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    expect(batteryCycle()).toMatchObject({ baseline: 100, reportedThrough: 85, pending: null });
    stopAfterReload();
  });

  it('waits for recording instead of consuming a pending battery boundary', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    recording = false;
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    expect(batteryCycle()).toMatchObject({ reportedThrough: 100, pending: 95 });

    recording = true;
    battery.dispatchEvent(new Event('levelchange'));
    await flush();
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);
    expect(batteryCycle()).toMatchObject({ reportedThrough: 95, pending: null });
    stop();
  });

  it('does not repeat a boundary after an unplugged battery reading rises', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(1, true));
    const stop = start();
    await flush();
    await beginDischarge(battery);
    await changeBattery(battery, 0.95);
    await changeBattery(battery, 0.99);
    await changeBattery(battery, 0.94);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await changeBattery(battery, 0.89);
    expect(mocks.sendSafetyCheckIn).toHaveBeenCalledTimes(2);
    stop();
  });

  it('removes interval, visibility, settings and battery listeners on cleanup', async () => {
    configure({ autoCheckInIntervalMin: 15, lowBatteryStepPercent: 5 });
    const battery = installBattery(createBattery(0.5));
    const stop = start();
    await flush();
    stop();

    battery.level = 0.1;
    battery.dispatchEvent(new Event('levelchange'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
  });

  it('ignores a battery promise that resolves after the monitor is restarted', async () => {
    configure({ autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
    const oldBattery = createBattery(0.1);
    let resolveOld!: (battery: typeof oldBattery) => void;
    const getBattery = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce(createBattery(0.5));
    Object.defineProperty(navigator, 'getBattery', { configurable: true, value: getBattery });

    const stopOld = start();
    stopOld();
    const stopCurrent = start();
    await flush();
    resolveOld(oldBattery);
    await flush();
    oldBattery.dispatchEvent(new Event('levelchange'));
    await flush();

    expect(mocks.sendSafetyCheckIn).not.toHaveBeenCalled();
    stopCurrent();
  });

  it('clears the persisted battery cycle and delivery cooldown on reset', () => {
    localStorage.setItem(BATTERY_CYCLE_KEY, JSON.stringify({ baseline: 100, previous: 95, reportedThrough: 95, pending: null }));
    localStorage.setItem(LAST_AUTO_AT_KEY, String(NOW));
    resetBatteryCheckInState();
    expect(localStorage.getItem(BATTERY_CYCLE_KEY)).toBeNull();
    expect(localStorage.getItem(LAST_AUTO_AT_KEY)).toBeNull();
  });
});
