// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  Marker: class {
    element = document.createElement('div');
    setLngLat = vi.fn(() => this);
    addTo = vi.fn(() => this);
    getLngLat = vi.fn(() => ({ lng: 0, lat: 0 }));
    getElement = () => this.element;
    remove = vi.fn();
  }
}));
vi.mock('../src/core/diag', () => ({ diag: vi.fn() }));
vi.mock('../src/core/region', () => ({
  isOfflineSim: () => false,
  regionState: { effective: 'cn', simulated: null }
}));
vi.mock('../src/core/providers', () => ({
  getBasemap: (id: string) => ({ id, coordSystem: id === 'amap-vec' ? 'GCJ02' : 'WGS84' }),
  buildRasterStyle: () => ({}),
  buildVectorStyle: () => ({}),
  availableBasemaps: () => [],
  defaultBasemapId: () => 'amap-vec',
  vectorBgColor: () => '#ffffff'
}));

import { TrackMap } from '../src/ui/map';
import { toDisplay } from '../src/core/coords';

function setup() {
  const setData = vi.fn();
  const map = {
    getSource: vi.fn(() => ({ setData })),
    getCenter: vi.fn(() => ({ lng: 120, lat: 30 })),
    jumpTo: vi.fn(),
    setStyle: vi.fn()
  };
  const trackMap = new TrackMap({} as any);
  (trackMap as any).map = map;
  (trackMap as any).coordSystem = 'GCJ02';
  return { setData, map, trackMap };
}

function accuracyCenter(setData: ReturnType<typeof vi.fn>, callIndex: number) {
  const ring = setData.mock.calls[callIndex][0].features[0].geometry.coordinates[0] as number[][];
  const unique = ring.slice(0, -1);
  return unique.reduce((sum, point) => [sum[0] + point[0], sum[1] + point[1]], [0, 0])
    .map((value) => value / unique.length);
}

describe('basemap coordinate changes', () => {
  it('reprojects the existing position marker and accuracy circle in both directions', () => {
    const { setData, trackMap } = setup();
    const gcj = toDisplay(120, 30, 'GCJ02');

    trackMap.updatePosition(30, 120, 10, null);
    expect(trackMap.posMarker.setLngLat).toHaveBeenLastCalledWith(gcj);
    expect(accuracyCenter(setData, 0)[0]).toBeCloseTo(gcj[0], 10);
    expect(accuracyCenter(setData, 0)[1]).toBeCloseTo(gcj[1], 10);

    trackMap.setBasemap('tianditu-vec');
    expect(trackMap.coordSystem).toBe('WGS84');
    expect(trackMap.posMarker.setLngLat).toHaveBeenLastCalledWith([120, 30]);
    expect(accuracyCenter(setData, 1)[0]).toBeCloseTo(120, 10);
    expect(accuracyCenter(setData, 1)[1]).toBeCloseTo(30, 10);

    trackMap.setBasemap('amap-vec');
    expect(trackMap.coordSystem).toBe('GCJ02');
    expect(trackMap.posMarker.setLngLat).toHaveBeenLastCalledWith(gcj);
    expect(accuracyCenter(setData, 2)[0]).toBeCloseTo(gcj[0], 10);
    expect(accuracyCenter(setData, 2)[1]).toBeCloseTo(gcj[1], 10);
  });

  it('preserves the geographic camera center across basemap changes', () => {
    const { map, trackMap } = setup();
    const gcj = toDisplay(120, 30, 'GCJ02');
    map.getCenter.mockReturnValue({ lng: gcj[0], lat: gcj[1] });

    trackMap.setBasemap('tianditu-vec');
    const tiandituCenter = map.jumpTo.mock.calls.at(-1)![0].center;
    expect(tiandituCenter[0]).toBeCloseTo(120, 10);
    expect(tiandituCenter[1]).toBeCloseTo(30, 10);

    map.getCenter.mockReturnValue({ lng: 120, lat: 30 });
    trackMap.setBasemap('amap-vec');
    const amapCenter = map.jumpTo.mock.calls.at(-1)![0].center;
    expect(amapCenter[0]).toBeCloseTo(gcj[0], 10);
    expect(amapCenter[1]).toBeCloseTo(gcj[1], 10);
  });

  it('does not recreate a cleared position after switching basemaps', () => {
    const { setData, trackMap } = setup();

    trackMap.updatePosition(30, 120, 10, null);
    trackMap.clearPosition();
    setData.mockClear();
    trackMap.setBasemap('tianditu-vec');

    expect(trackMap.posMarker).toBeNull();
    expect(setData).not.toHaveBeenCalled();
  });
});
