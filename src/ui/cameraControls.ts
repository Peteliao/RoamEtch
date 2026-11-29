export type CameraZoomRange = { min: number; max: number; step: number };

export type CameraControlTrack = {
  applyConstraints?: (constraints: any) => Promise<void>;
  getCapabilities?: () => any;
  getSettings?: () => any;
  readyState?: string;
};

export function readCameraZoomRange(capabilities: any): CameraZoomRange | null {
  const range = capabilities?.zoom;
  if (!range) return null;
  const min = Number(range.min);
  const max = Number(range.max);
  const step = Number(range.step || 0);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) return null;
  return { min, max, step: Number.isFinite(step) && step > 0 ? step : 0 };
}

export function clampCameraZoom(value: number, range: CameraZoomRange): number | null {
  if (!range || !Number.isFinite(value) || !Number.isFinite(range.min) || !Number.isFinite(range.max)
    || range.min <= 0 || range.max < range.min) return null;
  const clamped = Math.max(range.min, Math.min(range.max, value));
  if (!range.step) return Number(clamped.toFixed(6));
  const steps = Math.round((clamped - range.min) / range.step);
  return Number((range.min + steps * range.step).toFixed(6));
}

export function cameraZoomStops(range: CameraZoomRange | null): number[] {
  if (!range) return [];
  const values = [range.min, range.max, 1, 2]
    .map((value) => clampCameraZoom(value, range))
    .filter((value): value is number => value != null);
  return [...new Set(values)].sort((a, b) => a - b);
}

export async function requestCameraZoom(track: CameraControlTrack, value: number): Promise<number | null> {
  if (!track?.applyConstraints || !Number.isFinite(value)) return null;
  let capabilities: any;
  try { capabilities = track.getCapabilities?.(); } catch { return null; }
  const range = readCameraZoomRange(capabilities);
  const target = range ? clampCameraZoom(value, range) : null;
  if (!range || target == null) return null;
  try {
    await track.applyConstraints({ advanced: [{ zoom: target }] });
  } catch {
    return null;
  }

  let settings: any;
  try { settings = track.getSettings?.(); } catch { return null; }
  const actual = Number(settings?.zoom);
  if (!Number.isFinite(actual)) return null;
  const tolerance = Math.max(range.step * 0.51, 0.001);
  return Math.abs(actual - target) <= tolerance ? actual : null;
}

export function cameraTrackIsLive(track: CameraControlTrack | null | undefined): boolean {
  return !!track && track.readyState !== 'ended';
}
