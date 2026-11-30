// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  get: vi.fn((key: string) => key === 'tiandituAppKey' ? 'test-app-key' : '')
}));

vi.mock('../src/core/settings', () => ({ get: mocks.get }));
vi.mock('../src/core/region', () => ({
  regionState: { effective: 'cn' },
  isOfflineSim: () => false,
  isCorsFailSim: () => false
}));
vi.mock('../src/core/theme', () => ({ effectiveTheme: () => 'light' }));
vi.mock('../src/core/themeRegistry', () => ({
  paintThemeBackground: vi.fn(),
  themeDefinition: () => ({ effect: 'none', palette: { vectorBg: '#ffffff', grid: '#cccccc' } })
}));
vi.mock('../src/core/palette', () => ({
  canvasPalette: () => ({ panel: '#ffffff', vectorBg: '#ffffff', grid: '#cccccc' })
}));

let tileSources: string[];

class FailingImage {
  crossOrigin = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(value: string) {
    if (!value) return;
    tileSources.push(value);
    queueMicrotask(() => this.onerror?.());
  }
}

beforeEach(() => {
  vi.resetModules();
  tileSources = [];
  vi.stubGlobal('Image', FailingImage);
  const ctx = new Proxy({}, { get: () => vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as any);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('share map painting', () => {
  it('loads Tianditu base and overlay tiles and falls back cleanly when CORS blocks them', async () => {
    const { prepareMap } = await import('../src/core/mapPaint');
    const result = await prepareMap({
      w: 64,
      h: 64,
      pad: 4,
      basemapId: 'tianditu-vec',
      segments: [{
        points: [
          { lon: 120.1, lat: 30.1, t: 1 },
          { lon: 120.2, lat: 30.2, t: 2 }
        ]
      }]
    });

    expect(tileSources.some((url) => url.includes('/vec_w/wmts?'))).toBe(true);
    expect(tileSources.some((url) => url.includes('/cva_w/wmts?'))).toBe(true);
    expect(result.vector).toBe(true);
    expect(result.label).toBe('vector');
    expect(result.bg.width).toBe(64);
    expect(result.bg.height).toBe(64);
  });
});
