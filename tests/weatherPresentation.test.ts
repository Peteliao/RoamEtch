// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { initI18n, setLanguage } from '../src/core/i18n';
import type { CurrentWeather } from '../src/core/weatherLive';
import { buildWeatherPresentation } from '../src/ui/weatherPresentation';

function current(overrides: Partial<CurrentWeather['summary']> = {}): CurrentWeather {
  return {
    lat: 30, lon: 120, sampledAt: Date.parse('2026-11-29T01:00:00Z'),
    fetchedAt: Date.parse('2026-11-29T01:15:00Z'), source: 'Open-Meteo',
    providerId: 'open-meteo', timezone: 'Asia/Shanghai', cached: false, latencyMs: 20,
    summary: {
      temp: 18, code: 61, condition: null, rain: 80, wind: 16, gust: 32,
      precipitation: 2, precipitationIntensity: 8, apparent: 16, visibility: 16093,
      uv: 8, hour: 9, sample: '2026-11-29 09:00', missing: [],
      hours: [10, 11, 12, 13, 14].map((hour, index) => ({
        time: Date.parse(`2026-11-29T${String(hour - 8).padStart(2, '0')}:00:00Z`),
        h: hour, temp: 19 + index, code: index === 2 ? 0 : 61, rain: 70 - index * 10,
        wind: 18 + index, gust: 30 + index, precipitation: index ? 0 : 1,
        apparent: 17 + index, visibility: 16000, uv: 3 + index
      })),
      ...overrides
    },
    alerts: []
  };
}

beforeAll(async () => {
  await initI18n();
  await setLanguage('en');
});

describe('compact weather presentation', () => {
  it('covers feels-like, gusts, rain intensity, visibility, UV and four forecast hours', () => {
    const result = buildWeatherPresentation(current());
    const titles = result.frames.map((frame) => frame.title);
    expect(titles).toContain('Feels like 16°');
    expect(titles).toContain('Average wind 16 km/h');
    expect(titles).toContain('Rain chance 80%');
    expect(titles).toContain('Visibility 16.1 km');
    expect(result.frames.find((frame) => frame.icon === '↟')?.detail).toBe('Wind gust 32 km/h');
    expect(result.frames.find((frame) => frame.icon === '≋')?.detail).toBe('Rain intensity 8.0 mm/h');
    expect(result.frames.find((frame) => frame.icon === '°')?.detail).toBe('Wind chill');
    expect(result.frames.find((frame) => frame.icon === '◉')?.detail).toContain('Very high');
    expect(result.hours).toHaveLength(4);
    expect(result.frames.at(-1)?.title).toContain('10:00');
    expect(result.frames.at(-1)?.detail).toContain('13:00');
    expect(result.frames.at(-1)?.detail).not.toContain('14:00');
  });

  it('converts temperature, wind, precipitation and visibility for imperial units', () => {
    const result = buildWeatherPresentation(current(), 'imperial');
    expect(result.frames.find((frame) => frame.icon === '↟')?.title).toBe('Average wind 9.9 mph');
    expect(result.frames.find((frame) => frame.icon === '↟')?.detail).toBe('Wind gust 20 mph');
    expect(result.frames.find((frame) => frame.icon === '≋')?.detail).toBe('Rain intensity 0.31 in/h');
    expect(result.frames.find((frame) => frame.icon === '◉')?.title).toBe('Visibility 10.0 mi');
    expect(result.metrics[0].value).toBe('64°');
    expect(result.metrics.find((metric) => metric.label === 'Precipitation')?.value).toBe('0.08 in');
  });

  it('keeps the strongest alert first and respects the alert setting', () => {
    const value = current();
    value.alerts = [
      { level: 'warning', kind: 'heavyRain' },
      { level: 'extreme', kind: 'thunderstorm', official: true, message: 'Take shelter' }
    ];
    const result = buildWeatherPresentation(value);
    expect(result.alert?.kind).toBe('thunderstorm');
    expect(result.frames[0].title).toContain('Thunderstorm risk');
    expect(result.frames[0].detail).toContain('Take shelter');
    expect(result.alerts).toHaveLength(2);
    expect(buildWeatherPresentation(value, 'metric', false).alert).toBeNull();
  });

  it('does not invent values when a provider omits optional fields', () => {
    const result = buildWeatherPresentation(current({
      apparent: null, visibility: null, uv: null, rain: null,
      precipitation: null, precipitationIntensity: null, gust: null, hours: []
    }));
    expect(result.frames.some((frame) => frame.icon === '↟')).toBe(true);
    expect(result.frames.find((frame) => frame.icon === '↟')?.detail).toBe('Wind gust —');
    expect(result.frames.some((frame) => frame.icon === '◉')).toBe(false);
    expect(result.frames.some((frame) => frame.icon === '◷')).toBe(false);
    expect(result.metrics.find((metric) => metric.label === 'Rain intensity')?.value).toBe('—');
  });
});
