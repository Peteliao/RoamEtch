import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function installStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  });
}

describe('Tianditu providers', () => {
  beforeEach(() => {
    vi.resetModules();
    installStorage();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes application keys and validates security proxy prefixes', async () => {
    const { normalizeTiandituAppKey, normalizeTiandituProxyUrl } = await import('../src/core/providers');
    expect(normalizeTiandituAppKey('  tk=abc123  ')).toBe('abc123');
    expect(normalizeTiandituAppKey('abc&x=1')).toBe('abc&x=1');
    expect(normalizeTiandituProxyUrl('https://maps.example.com/tianditu')).toBe('https://maps.example.com/tianditu/');
    expect(normalizeTiandituProxyUrl('http://localhost:8080/tianditu')).toBe('http://localhost:8080/tianditu/');
    expect(normalizeTiandituProxyUrl('http://maps.example.com/tianditu')).toBeNull();
    expect(normalizeTiandituProxyUrl('https://user:pass@maps.example.com/tianditu')).toBeNull();
    expect(normalizeTiandituProxyUrl('https://maps.example.com/tianditu?sk=secret')).toBeNull();
    expect(normalizeTiandituProxyUrl('https://maps.example.com/tianditu#fragment')).toBeNull();
  });

  it('builds encoded direct WMTS raster URLs without a browser-side security key', async () => {
    const settings = await import('../src/core/settings');
    settings.set('tiandituAppKey', 'tk=app&key=1');
    const { getBasemap, expandTiles, buildRasterStyle } = await import('../src/core/providers');
    const provider = getBasemap('tianditu-vec');
    const urls = expandTiles(provider);
    expect(urls).toHaveLength(8);
    expect(urls[0]).toContain('https://t0.tianditu.gov.cn/vec_w/wmts?');
    expect(urls[0]).toContain('&tk=app%26key%3D1');
    expect(urls[0]).not.toContain('{s}');
    expect(urls[0]).not.toMatch(/[?&]sk=/);
    const style = buildRasterStyle(provider);
    expect(style.sources.base.type).toBe('raster');
    expect(style.sources.overlay.type).toBe('raster');
    expect(style.sources.overlay.tiles[0]).toContain('/cva_w/wmts?');
  });

  it('routes Tianditu tiles and annotations through a user-operated proxy when configured', async () => {
    const settings = await import('../src/core/settings');
    settings.set('tiandituAppKey', 'app-key');
    settings.set('tiandituProxyUrl', 'https://maps.example.com/tianditu');
    const { getBasemap, expandTiles, buildRasterStyle } = await import('../src/core/providers');
    const provider = getBasemap('tianditu-vec');
    const urls = expandTiles(provider);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('https://maps.example.com/tianditu/vec_w/wmts?');
    expect(urls[0]).not.toContain('{s}');
    expect(urls[0]).not.toMatch(/[?&]sk=/);
    const style = buildRasterStyle(provider);
    expect(style.sources.base.tiles[0]).toContain('https://maps.example.com/tianditu/vec_w/wmts?');
    expect(style.sources.overlay.tiles[0]).toContain('https://maps.example.com/tianditu/cva_w/wmts?');
  });

  it('expands single-string tile factories used by overlay layers', async () => {
    const { expandTiles } = await import('../src/core/providers');
    const urls = expandTiles({
      tiles: () => 'https://t{s}.example.test/{z}/{x}/{y}.png',
      subdomains: ['0', '1']
    } as any);
    expect(urls).toEqual([
      'https://t0.example.test/{z}/{x}/{y}.png',
      'https://t1.example.test/{z}/{x}/{y}.png'
    ]);
  });

  it('only exposes Tianditu basemaps after an application key is configured', async () => {
    const { regionState } = await import('../src/core/region');
    regionState.effective = 'cn';
    const settings = await import('../src/core/settings');
    const { availableBasemaps } = await import('../src/core/providers');
    expect(availableBasemaps().some((b) => b.id.startsWith('tianditu-'))).toBe(false);
    settings.set('tiandituAppKey', 'app-key');
    expect(availableBasemaps().filter((b) => b.id.startsWith('tianditu-'))).toHaveLength(3);
  });
});
