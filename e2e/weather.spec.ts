import { expect, test, type Page } from '@playwright/test';

const LAT = 31.2304;
const LON = 121.4737;
const SETTINGS_KEY = 'localtrace.settings.v1';
const LOCATION_KEY = 'lt.weather.location.v2.';
const CACHE_KEY = `lt.weather.current.v2.${LAT.toFixed(2)},${LON.toFixed(2)}`;
const RANKING_KEY = 'lt.weather.ranking.v3.auto';

const currentWeather = (alerts: any[] = []) => ({
  lat: LAT,
  lon: LON,
  sampledAt: Date.parse('2026-11-29T01:00:00Z'),
  fetchedAt: Date.now(),
  source: 'Open-Meteo',
  providerId: 'open-meteo',
  timezone: 'Asia/Shanghai',
  cached: false,
  latencyMs: 42,
  summary: {
    temp: 18,
    code: 3,
    condition: 'Overcast',
    rain: 70,
    wind: 12,
    gust: 29,
    precipitation: 2.5,
    precipitationIntensity: 10,
    apparent: 15,
    visibility: 12000,
    uv: 6.4,
    hour: 9,
    sample: '2026-11-29 09:00',
    missing: [],
    hours: [
      { h: 10, time: Date.parse('2026-11-29T02:00:00Z'), temp: 17, code: 61, rain: 80, wind: 14, gust: 31, precipitation: 1.2, apparent: 14, visibility: 9000, uv: 5 },
      { h: 11, time: Date.parse('2026-11-29T03:00:00Z'), temp: 16, code: 63, rain: 90, wind: 16, gust: 35, precipitation: 2.4, apparent: 13, visibility: 7000, uv: 4 },
      { h: 12, time: Date.parse('2026-11-29T04:00:00Z'), temp: 16, code: 2, rain: 40, wind: 11, gust: 24, precipitation: 0, apparent: 14, visibility: 14000, uv: 3 },
      { h: 13, time: Date.parse('2026-11-29T05:00:00Z'), temp: 17, code: 1, rain: 20, wind: 10, gust: 22, precipitation: 0, apparent: 15, visibility: 15000, uv: 3 }
    ]
  },
  alerts
});

test.use({
  serviceWorkers: 'block',
  permissions: ['geolocation'],
  geolocation: { latitude: LAT, longitude: LON, accuracy: 12 },
  reducedMotion: 'no-preference'
});

async function seedWeather(page: Page, alerts: any[] = []) {
  const weather = currentWeather(alerts);
  await page.addInitScript(({ settingsKey, locationKey, cacheKey, rankingKey, weather, lat, lon }) => {
    localStorage.setItem(settingsKey, JSON.stringify({
      language: 'en',
      weatherEnabled: true,
      weatherAlertEnabled: true,
      units: 'metric',
      theme: 'light'
    }));
    localStorage.setItem(locationKey, JSON.stringify({ lat, lon }));
    localStorage.setItem(cacheKey, JSON.stringify(weather));
    localStorage.setItem(rankingKey, JSON.stringify({
      at: Date.now(),
      order: ['open-meteo'],
      results: [{ id: 'open-meteo', ok: true, ms: 10 }]
    }));
  }, {
    settingsKey: SETTINGS_KEY,
    locationKey: LOCATION_KEY,
    cacheKey: CACHE_KEY,
    rankingKey: RANKING_KEY,
    weather,
    lat: LAT,
    lon: LON
  });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    return url.startsWith('http://127.0.0.1:5199') || url.startsWith('http://localhost:5199')
      ? route.continue()
      : route.abort();
  });
  await page.goto('/');
  await expect(page.locator('.weather-chip')).toBeVisible();
  await expect(page.locator('.weather-chip')).toHaveAttribute('aria-label', /Temperature/);
  if (!alerts.length) await expect(page.locator('.weather-chip')).toContainText('Overcast');
  await expect.poll(() => page.evaluate(async () => {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    return registrations.length + keys.length;
  })).toBe(0);
}

test('compact weather rotates, exposes every safety metric and keeps four nowcast hours', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await seedWeather(page);
  const chip = page.locator('.weather-chip');
  await expect(chip).toHaveAttribute('data-frame', '0');
  await expect.poll(() => chip.getAttribute('data-frame'), { timeout: 8000 }).not.toBe('0');
  await expect(chip).toHaveAttribute('aria-label', /Wind chill/);
  await expect(chip).toHaveAttribute('aria-label', /Wind gust/);
  await expect(chip).toHaveAttribute('aria-label', /Rain intensity/);
  await expect(chip).toHaveAttribute('aria-label', /Visibility/);
  await expect(chip).toHaveAttribute('aria-label', /UV index/);

  await page.setViewportSize({ width: 320, height: 800 });
  await expect.poll(() => page.evaluate(() => {
    const chipNode = document.querySelector('.weather-chip')!;
    const rect = chipNode.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth
      && document.documentElement.scrollWidth <= window.innerWidth;
  })).toBe(true);
  await chip.click();
  const dialog = page.getByRole('dialog', { name: 'Weather' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.weather-metric')).toHaveCount(9);
  await expect(dialog.locator('.weather-metric')).toContainText([
    'Temperature', 'Feels like', 'Average wind', 'Wind gust', 'Rain chance',
    'Rain intensity', 'Precipitation', 'Visibility', 'UV index'
  ]);
  await expect(dialog.locator('.weather-metric-grid')).toContainText('29 km/h');
  await expect(dialog.locator('.weather-metric-grid')).toContainText('10.0 mm/h');
  await expect(dialog.locator('.weather-metric-grid')).toContainText('12.0 km');
  await expect(dialog.locator('.weather-hour')).toHaveCount(4);
  await expect(dialog.locator('.weather-hour').first()).toContainText('10:00');
  await expect(dialog.locator('.weather-hour').first()).toContainText('80%');
  await expect(dialog.locator('.weather-hour').first()).toContainText('31 km/h');
  await expect(dialog.locator('.weather-hour').last()).toContainText('13:00');
  await expect.poll(() => dialog.locator('.weather-hour-list').evaluate((node) =>
    node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

test('topbar weather reveals more metrics as space grows and forecasts reflow on mobile', async ({ page }) => {
  await seedWeather(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const chip = page.locator('.weather-chip');
  await expect(chip).toHaveAttribute('data-density', 'full');
  await expect(chip.locator('.weather-feels')).toBeVisible();
  await expect(chip.locator('.weather-gust')).toBeVisible();
  await expect(chip.locator('.weather-rain')).toBeVisible();
  await chip.click();
  const dialog = page.getByRole('dialog', { name: 'Weather' });
  const hours = dialog.locator('.weather-hour');
  await expect(hours).toHaveCount(4);
  const desktopTops = await hours.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
  expect(new Set(desktopTops).size).toBe(1);

  await page.setViewportSize({ width: 640, height: 800 });
  await expect(chip).toHaveAttribute('data-density', 'expanded');
  await expect(chip.locator('.weather-feels')).toBeVisible();
  await expect(chip.locator('.weather-gust')).toBeVisible();
  await expect.poll(() => chip.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 240 && rect.right <= window.innerWidth;
  })).toBe(true);

  await page.setViewportSize({ width: 430, height: 800 });
  await expect(chip).toHaveAttribute('data-density', 'compact');
  await expect(chip.locator('.weather-feels')).toBeVisible();
  await expect(chip.locator('.weather-gust')).toBeHidden();
  await expect.poll(() => chip.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth
      && document.documentElement.scrollWidth <= window.innerWidth;
  })).toBe(true);

  await page.setViewportSize({ width: 320, height: 800 });
  await expect(chip).toHaveAttribute('data-density', 'minimal');
  await expect(chip.locator('.weather-feels')).toBeHidden();
  await expect(hours).toHaveCount(4);
  await expect.poll(() => dialog.locator('.weather-hour-list').evaluate((node) =>
    node.scrollWidth <= node.clientWidth + 1
      && [...node.querySelectorAll('.weather-hour')].every((hour) => {
        const rect = hour.getBoundingClientRect();
        const list = node.getBoundingClientRect();
        return rect.left >= list.left && rect.right <= list.right + 1;
      }))).toBe(true);
  await expect.poll(() => hours.evaluateAll((nodes) => {
    const tops = nodes.map((node) => node.getBoundingClientRect().top);
    return Math.abs(tops[0] - tops[1]) < 1 && Math.abs(tops[2] - tops[3]) < 1 && tops[2] > tops[0];
  })).toBe(true);
  const mobileLayout = await hours.evaluateAll((nodes) => nodes.map((node) => ({
    width: node.getBoundingClientRect().width
  })));
  expect(mobileLayout.every((item) => item.width > 60)).toBe(true);
});

test('strongest weather alert stays fixed and the details sheet retains every alert', async ({ page }) => {
  await seedWeather(page, [
    { level: 'warning', kind: 'wind', message: 'Breezy conditions' },
    { level: 'extreme', kind: 'heavyRain', message: 'Flash flood risk' },
    { level: 'severe', kind: 'thunderstorm', message: 'Storms approaching' }
  ]);
  const chip = page.locator('.weather-chip');
  await expect(chip).toHaveClass(/alert extreme/);
  await expect(chip).toHaveAttribute('data-frame', '0');
  await expect(chip).toHaveAttribute('title', /Flash flood risk/);
  await page.waitForTimeout(5200);
  await expect(chip).toHaveAttribute('data-frame', '0');
  await chip.click();
  const dialog = page.getByRole('dialog', { name: 'Weather' });
  await expect(dialog.locator('.weather-alert-item')).toHaveCount(3);
  await expect(dialog.locator('.weather-alert-item').filter({ hasText: 'Flash flood risk' })).toBeVisible();
  await expect(dialog).toContainText('Storms approaching');
  await expect(dialog).toContainText('Breezy conditions');
});

test('OLED weather uses the same compact frames and rotates without overflowing', async ({ page }) => {
  await seedWeather(page);
  await page.locator('.power-lock-entry').click();
  await expect(page.locator('#oled-dash')).toHaveClass(/active/);
  const weather = page.locator('#oled-dash .od-weather');
  await expect(weather).toBeVisible();
  const initial = await weather.textContent();
  await expect.poll(() => weather.textContent(), { timeout: 8000 }).not.toBe(initial);
  await expect(weather).toHaveAttribute('aria-label', /Wind chill/);
  await expect.poll(() => weather.evaluate((node) => {
    const copy = node.querySelector('.od-weather-copy')!;
    const rect = node.getBoundingClientRect();
    return copy.scrollWidth <= copy.clientWidth + 1 && rect.right <= window.innerWidth;
  })).toBe(true);
  const unlock = page.locator('.ps-unlock');
  const box = await unlock.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1650);
  await page.mouse.up();
  await expect(page.locator('#oled-dash')).not.toHaveClass(/active/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
