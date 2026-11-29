import { describe, expect, it, vi } from 'vitest';
import {
  cameraTrackIsLive, cameraZoomStops, clampCameraZoom, readCameraZoomRange, requestCameraZoom
} from '../src/ui/cameraControls';

function zoomTrack(opts: { range?: any; actual?: number; reject?: boolean; confirm?: boolean } = {}) {
  let settings = { zoom: opts.actual ?? 1 };
  const applyConstraints = vi.fn(async (constraints: any) => {
    if (opts.reject) throw new Error('unsupported');
    if (opts.confirm !== false) settings = { zoom: constraints.advanced[0].zoom };
  });
  return {
    applyConstraints,
    getCapabilities: vi.fn(() => ({ zoom: opts.range === undefined ? { min: 0.5, max: 5, step: 0.1 } : opts.range })),
    getSettings: vi.fn(() => ({ ...settings }))
  };
}

describe('camera hardware zoom capabilities', () => {
  it('accepts only finite positive ranges and normalizes a missing step', () => {
    expect(readCameraZoomRange({ zoom: { min: 1, max: 4 } })).toEqual({ min: 1, max: 4, step: 0 });
    for (const zoom of [null, {}, { min: 0, max: 4 }, { min: 3, max: 2 }, { min: 1, max: Number.NaN }]) {
      expect(readCameraZoomRange({ zoom })).toBeNull();
    }
  });

  it('clamps and snaps requested values to the device range', () => {
    const range = { min: 0.5, max: 3, step: 0.25 };
    expect(clampCameraZoom(-1, range)).toBe(0.5);
    expect(clampCameraZoom(1.13, range)).toBe(1.25);
    expect(clampCameraZoom(9, range)).toBe(3);
    expect(clampCameraZoom(Number.NaN, range)).toBeNull();
    expect(clampCameraZoom(1.234567, { min: 1, max: 2, step: 0 })).toBe(1.234567);
  });

  it('builds sorted shortcut stops without inventing unsupported focal lengths', () => {
    expect(cameraZoomStops({ min: 0.5, max: 5, step: 0.1 })).toEqual([0.5, 1, 2, 5]);
    expect(cameraZoomStops({ min: 1.2, max: 1.8, step: 0.1 })).toEqual([1.2, 1.8]);
    expect(cameraZoomStops(null)).toEqual([]);
  });

  it('applies a hardware constraint and returns the confirmed device value', async () => {
    const track = zoomTrack();
    await expect(requestCameraZoom(track, 2)).resolves.toBe(2);
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] });
  });

  it('accepts small device quantization around the requested value', async () => {
    const track = zoomTrack({ actual: 1.95, confirm: false });
    await expect(requestCameraZoom(track, 2)).resolves.toBe(1.95);
  });

  it('degrades without UI feedback when capabilities, application, or confirmation fail', async () => {
    const missing = { applyConstraints: vi.fn(async () => {}) };
    await expect(requestCameraZoom(missing, 2)).resolves.toBeNull();
    expect(missing.applyConstraints).not.toHaveBeenCalled();

    const unsupported = zoomTrack({ range: null });
    await expect(requestCameraZoom(unsupported, 2)).resolves.toBeNull();
    expect(unsupported.applyConstraints).not.toHaveBeenCalled();

    const rejected = zoomTrack({ reject: true });
    await expect(requestCameraZoom(rejected, 2)).resolves.toBeNull();

    const unconfirmed = zoomTrack({ confirm: false });
    await expect(requestCameraZoom(unconfirmed, 2)).resolves.toBeNull();

    const wrongValue = zoomTrack({ actual: 1, confirm: false });
    await expect(requestCameraZoom(wrongValue, 2)).resolves.toBeNull();
  });

  it('does not treat an ended track as a live camera', () => {
    expect(cameraTrackIsLive({ readyState: 'live' })).toBe(true);
    expect(cameraTrackIsLive({ readyState: 'ended' })).toBe(false);
    expect(cameraTrackIsLive(null)).toBe(false);
  });
});
