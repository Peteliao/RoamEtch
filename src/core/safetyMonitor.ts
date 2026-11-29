import { emit, on } from './events';
import { sendSafetyCheckIn, type NotifierOptions } from './notifier';
import {
  loadSafetySettings,
  validateSafetySettings,
  type CheckInKind,
  type SafetyPosition,
  type SafetySendResult,
  type SafetySettings
} from './safety';

export interface SafetySnapshot {
  position: SafetyPosition | null;
  recording: boolean;
}

export interface SafetyMonitorHost {
  getSnapshot: () => SafetySnapshot;
  getLanguage: () => string;
  onResult?: (kind: CheckInKind, position: SafetyPosition, results: SafetySendResult[]) => void;
  notifierOptions?: NotifierOptions;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

const BATTERY_CYCLE_KEY = 'localtrace.safety.battery-cycle.v1';
const LAST_AUTO_AT_KEY = 'localtrace.safety.last-auto-at.v1';
const MAX_POSITION_AGE_MS = 5 * 60_000;
const MIN_AUTO_INTERVAL_MS = 5 * 60_000;
let started = false;
let stopHost: (() => void) | null = null;

interface BatteryCycle {
  baseline: number;
  previous: number;
  reportedThrough: number;
  pending: number | null;
}

function batteryPercent(level: number): number | null {
  if (!Number.isFinite(level)) return null;
  return Math.max(0, Math.min(100, Math.ceil(level * 100 - 1e-9)));
}

function readBatteryCycle(): BatteryCycle | null {
  try {
    const value = JSON.parse(localStorage.getItem(BATTERY_CYCLE_KEY) || 'null');
    if (!value || ![value.baseline, value.previous, value.reportedThrough]
      .every((entry) => Number.isInteger(entry) && entry >= 0 && entry <= 100)) return null;
    if (value.pending !== null && !(Number.isInteger(value.pending) && value.pending >= 0 && value.pending <= 100)) return null;
    return value;
  } catch {
    return null;
  }
}

function writeBatteryCycle(cycle: BatteryCycle): void {
  try { localStorage.setItem(BATTERY_CYCLE_KEY, JSON.stringify(cycle)); } catch { /* storage unavailable */ }
}

function clearBatteryCycle(): void {
  try { localStorage.removeItem(BATTERY_CYCLE_KEY); } catch { /* storage unavailable */ }
}

function readLastAutoAt(): number {
  try {
    const value = Number(localStorage.getItem(LAST_AUTO_AT_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeLastAutoAt(value: number): void {
  try { localStorage.setItem(LAST_AUTO_AT_KEY, String(value)); } catch { /* storage unavailable */ }
}

function clearLastAutoAt(): void {
  try { localStorage.removeItem(LAST_AUTO_AT_KEY); } catch { /* storage unavailable */ }
}

function fresh(position: SafetyPosition | null, now: number): position is SafetyPosition {
  if (!position || !Number.isFinite(position.timestamp)) return false;
  const age = now - position.timestamp!;
  return age >= -60_000 && age <= MAX_POSITION_AGE_MS;
}

function autoCapable(settings: SafetySettings): boolean {
  return (settings.emailEnabled && settings.emailMode === 'relay' && settings.emergencyEmails.length > 0)
    || settings.webhooks.some((webhook) => {
      if (!webhook.enabled) return false;
      return webhook.platform === 'telegram'
        ? Boolean(webhook.botToken?.trim() && webhook.chatId?.trim())
        : Boolean(webhook.url.trim());
    });
}

export function startSafetyMonitor(host: SafetyMonitorHost): () => void {
  if (started) return () => {};
  started = true;
  let active = true;
  let settings = loadSafetySettings();
  let nextAutoAt = 0;
  let lastAutoAt = readLastAutoAt();
  let sending = false;
  let battery: BatteryManagerLike | null = null;
  let batteryCycle = readBatteryCycle();
  let stopBattery: (() => void) | null = null;
  const batteryLevel = () => battery?.level;

  const resetSchedule = () => {
    nextAutoAt = settings.autoCheckInIntervalMin > 0 ? Date.now() + settings.autoCheckInIntervalMin * 60_000 : 0;
  };

  const deliver = async (kind: CheckInKind, lowBatteryBoundary: number | null = null): Promise<boolean> => {
    const snapshot = host.getSnapshot();
    const now = Date.now();
    if (
      sending || document.hidden || !settings.enabled || !settings.disclaimerAccepted
      || validateSafetySettings(settings).length || !snapshot.recording
      || !autoCapable(settings) || !fresh(snapshot.position, now)
      || now - lastAutoAt < MIN_AUTO_INTERVAL_MS
    ) return false;
    const position = { ...snapshot.position!, batteryLevel: batteryLevel() ?? snapshot.position!.batteryLevel };
    if (lowBatteryBoundary !== null && batteryCycle) {
      const currentPercent = batteryPercent(battery?.level ?? 0) ?? 0;
      batteryCycle.reportedThrough = Math.min(lowBatteryBoundary, Math.ceil(currentPercent / 5) * 5);
      batteryCycle.pending = null;
      writeBatteryCycle(batteryCycle);
    }
    sending = true;
    lastAutoAt = now;
    writeLastAutoAt(now);
    try {
      const results = await sendSafetyCheckIn(settings, position, kind, host.getLanguage(), {
        ...host.notifierOptions,
        automated: true,
        allowProtocolLaunch: false
      });
      host.onResult?.(kind, position, results);
      return true;
    } catch {
      host.onResult?.(kind, position, [{ channel: 'auto', ok: false, detail: 'send-failed', fallback: 'copy' }]);
      return true;
    } finally {
      sending = false;
    }
  };

  const tick = () => {
    if (!active || sending || document.hidden || !settings.enabled || !host.getSnapshot().recording) return;
    const now = Date.now();
    const scheduledDue = settings.autoCheckInIntervalMin > 0 && now >= nextAutoAt;
    const lowDue = batteryCycle?.pending != null && !!battery && !battery.charging
      && settings.lowBatteryStepPercent > 0;
    if ((!scheduledDue && !lowDue) || now - lastAutoAt < MIN_AUTO_INTERVAL_MS) return;
    if (scheduledDue) nextAutoAt = now + settings.autoCheckInIntervalMin * 60_000;
    void deliver('checkin', lowDue ? batteryCycle!.pending : null);
  };

  const lowBattery = () => {
    if (!battery) return;
    const currentPercent = batteryPercent(battery.level);
    if (currentPercent == null) return;
    if (battery.charging) {
      if (!batteryCycle) {
        batteryCycle = { baseline: currentPercent, previous: currentPercent, reportedThrough: 100, pending: null };
      } else {
        batteryCycle.baseline = Math.max(batteryCycle.baseline, currentPercent);
        batteryCycle.previous = currentPercent;
        if (battery.level >= 1) {
          batteryCycle.reportedThrough = 100;
          batteryCycle.pending = null;
        }
      }
      writeBatteryCycle(batteryCycle);
      return;
    }
    if (!batteryCycle) {
      batteryCycle = { baseline: currentPercent, previous: currentPercent, reportedThrough: 100, pending: null };
      writeBatteryCycle(batteryCycle);
      return;
    }
    batteryCycle.baseline = Math.max(batteryCycle.baseline, currentPercent);
    const previousPercent = batteryCycle.previous;
    batteryCycle.previous = currentPercent;
    if (currentPercent < previousPercent && settings.lowBatteryStepPercent > 0) {
      const highestBoundary = Math.min(95, Math.floor(batteryCycle.baseline / 5) * 5);
      const crossedBoundary = Math.max(0, Math.min(highestBoundary, Math.floor((previousPercent - 1) / 5) * 5));
      if (currentPercent <= crossedBoundary && crossedBoundary < batteryCycle.reportedThrough) {
        batteryCycle.pending = crossedBoundary;
      }
    }
    writeBatteryCycle(batteryCycle);
    tick();
  };

  const unsubscribeSettings = on('safety:settings-changed', (next: SafetySettings) => {
    settings = next;
    if (batteryCycle && (!next.enabled || next.lowBatteryStepPercent === 0)) {
      batteryCycle.pending = null;
      writeBatteryCycle(batteryCycle);
    }
    resetSchedule();
    lowBattery();
  });
  const unsubscribeBatteryReset = on('safety:battery-cycle-reset', () => {
    batteryCycle = null;
    lastAutoAt = 0;
    clearBatteryCycle();
    lowBattery();
  });
  const timer = window.setInterval(tick, 15_000);
  const visibility = () => { if (!document.hidden) tick(); };
  document.addEventListener('visibilitychange', visibility);
  resetSchedule();

  const setupBattery = async () => {
    const getBattery = (navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> }).getBattery;
    if (!getBattery?.bind(navigator)) return;
    try {
      battery = await getBattery.call(navigator);
      if (!active) return;
      battery.addEventListener('levelchange', lowBattery);
      battery.addEventListener('chargingchange', lowBattery);
      stopBattery = () => {
        battery?.removeEventListener('levelchange', lowBattery);
        battery?.removeEventListener('chargingchange', lowBattery);
        battery = null;
      };
      lowBattery();
    } catch { /* Battery API unavailable or denied */ }
  };
  void setupBattery();

  const cleanup = () => {
    if (!active) return;
    active = false;
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
    unsubscribeSettings();
    unsubscribeBatteryReset();
    stopBattery?.();
    stopBattery = null;
  };
  stopHost = cleanup;
  return () => {
    cleanup();
    if (stopHost === cleanup) {
      stopHost = null;
      started = false;
    }
  };
}

export function stopSafetyMonitor(): void {
  stopHost?.();
  stopHost = null;
  started = false;
}

export function resetBatteryCheckInState(): void {
  clearBatteryCycle();
  clearLastAutoAt();
  emit('safety:battery-cycle-reset');
}
