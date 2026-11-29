import { expect, test, type Locator, type Page } from '@playwright/test';
import { wgs84ToGcj02 } from '../src/core/coords';
import { gotoTab, openSettingsCategory } from './utils';

const SAFETY_KEY = 'localtrace.safety.v1';
const SETTINGS_KEY = 'localtrace.settings.v1';
const HOOK_URL = 'https://hooks.example.test/safety?token=local-secret';
const TG_API_BASE = 'https://tg.example.test';
const TG_TOKEN = '123456:abcdefghijklmnopqrstuvwxyz123456';

const safetySettings = {
  enabled: true,
  disclaimerAccepted: true,
  disclaimerAcceptedAt: 1,
  senderAlias: 'Trail Phone',
  emergencyEmails: [] as string[],
  emergencyPhone: '+8613800138000',
  preferredNavMap: 'all',
  relayProxyUrl: '',
  relayToken: '',
  emailMode: 'mailto',
  webhooks: [{
    id: 'e2e-safety-hook',
    name: 'Safety mock',
    platform: 'bark',
    enabled: true,
    url: HOOK_URL,
    secret: '',
    keyword: '',
    customTemplate: ''
  }],
  autoCheckInIntervalMin: 0,
  lowBatteryStepPercent: 0,
  sosFeedback: false
};

test.use({
  serviceWorkers: 'block',
  permissions: ['geolocation', 'clipboard-read', 'clipboard-write'],
  geolocation: { latitude: 31.2304, longitude: 121.4737, accuracy: 12 }
});

async function resetBrowserState(page: Page, path = '/') {
  const localOrigin = new URL(test.info().project.use.baseURL || 'http://127.0.0.1:5199').origin;
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('https://hooks.example.test/') || url.startsWith(`${TG_API_BASE}/`)
      || url.startsWith('https://relay.example.test/')) return route.fallback();
    if (url.startsWith(`${localOrigin}/`)) return route.continue();
    return route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__lt))).toBe(true);
  await page.evaluate(async () => {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  });
  await page.goto(path);
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__lt))).toBe(true);
}

async function seedSafety(page: Page, settings: object, mainSettings: object = {}, path = '/?sim=1') {
  await page.addInitScript(({ safetyKey, settingsKey, safety, settings: preferences }) => {
    localStorage.setItem(safetyKey, JSON.stringify(safety));
    if (Object.keys(preferences).length) localStorage.setItem(settingsKey, JSON.stringify(preferences));
  }, { safetyKey: SAFETY_KEY, settingsKey: SETTINGS_KEY, safety: settings, settings: mainSettings });
  await resetBrowserState(page, path);
}

async function openSafetyCard(page: Page) {
  await gotoTab(page, 'settings');
  await openSettingsCategory(page, 'privacy');
  const card = page.locator('#safety-settings');
  if (!await card.evaluate((node) => (node as HTMLDetailsElement).open)) {
    await card.locator(':scope > summary').click();
  }
  await expect(card).toBeVisible();
  return card;
}

async function hold(page: Page, selector: string, duration: number) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`Missing gesture target: ${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(duration);
  await page.mouse.up();
}

async function enableSafety(card: Locator) {
  const checkbox = card.getByRole('checkbox', { name: '启用安全与位置报备', exact: true });
  await checkbox.locator('..').locator('.slider').click();
  await expect(checkbox).toBeChecked();
}

async function mockSafetyWebhook(page: Page) {
  const requests: Array<{ body: any; headers: Record<string, string> }> = [];
  await page.route('https://hooks.example.test/**', async (route) => {
    const request = route.request();
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type, Title, Priority, Tags, Markdown'
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    const rawBody = request.postData() || '';
    let body: any = rawBody;
    try { body = request.postDataJSON(); } catch { /* ntfy sends plain text */ }
    requests.push({ body, headers: request.headers() });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: '{"ok":true}'
    });
  });
  return requests;
}

async function mockSosFeedback(page: Page) {
  await page.addInitScript(() => {
    const state = { vibrations: [] as unknown[], audioContexts: 0 };
    Object.defineProperty(window, '__sosFeedback', { configurable: true, value: state });
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (pattern: unknown) => { state.vibrations.push(pattern); return true; }
    });
    const UnexpectedAudioContext = function () {
      state.audioContexts += 1;
      throw new Error('SOS audio is disabled');
    };
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: UnexpectedAudioContext });
    Object.defineProperty(window, 'webkitAudioContext', { configurable: true, value: UnexpectedAudioContext });
  });
}

async function mockSafetyTelegram(page: Page) {
  const requests: Array<{ url: string; body: any; headers: Record<string, string> }> = [];
  await page.route(`${TG_API_BASE}/**`, async (route) => {
    const request = route.request();
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type'
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    requests.push({ url: request.url(), body: request.postDataJSON(), headers: request.headers() });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify({ ok: true, result: { message_id: requests.length === 1 ? 321 : 322 } })
    });
  });
  return requests;
}

async function mockSafetyEmail(page: Page) {
  const requests: Array<{ body: any; headers: Record<string, string> }> = [];
  await page.route('https://relay.example.test/**', async (route) => {
    const request = route.request();
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization'
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    requests.push({ body: request.postDataJSON(), headers: request.headers() });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: '{"ok":true}'
    });
  });
  return requests;
}

test('TG settings send a native location and reply with escaped telemetry through a custom API base', async ({ page }) => {
  const requests = await mockSafetyTelegram(page);
  await seedSafety(page, {
    ...safetySettings,
    senderAlias: '<Trail> & Phone',
    emergencyPhone: '',
    webhooks: [{
      id: 'e2e-tg-hook',
      name: 'TG',
      platform: 'telegram',
      enabled: true,
      url: TG_API_BASE,
      secret: '',
      keyword: '',
      customTemplate: '',
      botToken: TG_TOKEN,
      chatId: '-1001234567890',
      messageThreadId: 42,
      sendNativeLocation: true
    }]
  }, {}, '/');
  const card = await openSafetyCard(page);
  const webhook = card.locator('.safety-webhook');
  await expect(webhook.locator(':scope > summary')).toContainText('TG');
  if (!await webhook.evaluate((node) => (node as HTMLDetailsElement).open)) {
    await webhook.locator(':scope > summary').click();
  }
  await expect(webhook).toBeVisible();
  await expect(webhook.locator('.safety-webhook-fields').first()).not.toContainText('null');
  await expect(webhook.getByLabel('TG Bot Token', { exact: true })).toHaveAttribute('type', 'password');
  await expect(webhook.getByLabel('TG Chat ID', { exact: true })).toHaveValue('-1001234567890');
  await expect(webhook.getByLabel('TG 话题 ID', { exact: true })).toHaveValue('42');
  const nativeLocation = webhook.locator('input[aria-label="发送 TG 原生位置"]');
  await expect(nativeLocation).toBeChecked();
  await expect(webhook).toContainText('私人聊天请先对机器人发送 /start');

  await webhook.getByRole('button', { name: '测试 Telegram', exact: true }).click();
  await expect(webhook.locator('.safety-webhook-status')).toHaveText('Telegram 测试发送成功。');
  expect(requests).toHaveLength(2);
  expect(requests[0].url).toBe(`${TG_API_BASE}/bot${TG_TOKEN}/sendLocation`);
  expect(requests[1].url).toBe(`${TG_API_BASE}/bot${TG_TOKEN}/sendMessage`);
  expect(requests[0].body).toMatchObject({
    chat_id: '-1001234567890',
    message_thread_id: 42,
    latitude: 31.2304,
    longitude: 121.4737,
    horizontal_accuracy: 12
  });
  const buttons = requests[0].body.reply_markup.inline_keyboard.flat();
  expect(buttons).toHaveLength(4);
  const [gcjLon, gcjLat] = wgs84ToGcj02(121.4737, 31.2304);
  const amapButton = buttons.find((button: any) => button.text === '高德地图导航（已纠偏）');
  const googleButton = buttons.find((button: any) => button.text === 'Google 地图导航（已纠偏）');
  const baiduButton = buttons.find((button: any) => button.text === '百度地图导航（已纠偏）');
  expect(new URL(amapButton.url).searchParams.get('coordinate')).toBe('gaode');
  expect(amapButton.url).toContain('uri.amap.com');
  expect(new URL(googleButton.url).searchParams.get('query')).toBe(`${gcjLat.toFixed(6)},${gcjLon.toFixed(6)}`);
  expect(new URL(baiduButton.url).searchParams.get('coord_type')).toBe('gcj02');
  expect(new URL(baiduButton.url).searchParams.get('location')).toBe(`${gcjLat.toFixed(6)},${gcjLon.toFixed(6)}`);
  expect(requests[1].body).toMatchObject({
    chat_id: '-1001234567890',
    message_thread_id: 42,
    parse_mode: 'HTML',
    reply_parameters: { message_id: 321, allow_sending_without_reply: true }
  });
  expect(requests[1].body.text).toContain('&lt;Trail&gt; &amp; Phone');
  expect(requests[1].body.text).toContain('<code>31.230400, 121.473700</code>');
  expect(await card.textContent()).not.toContain(TG_TOKEN);

  await nativeLocation.locator('..').locator('.slider').click();
  await expect(nativeLocation).not.toBeChecked();
  await webhook.getByRole('button', { name: '测试 Telegram', exact: true }).click();
  await expect(webhook.locator('.safety-webhook-status')).toHaveText('Telegram 测试发送成功。');
  expect(requests).toHaveLength(3);
  expect(requests[2].url).toBe(`${TG_API_BASE}/bot${TG_TOKEN}/sendMessage`);
  expect(requests[2].body.reply_parameters).toBeUndefined();
  const stored = await page.evaluate(({ safetyKey, settingsKey }) => ({
    safety: localStorage.getItem(safetyKey) || '',
    settings: localStorage.getItem(settingsKey) || ''
  }), { safetyKey: SAFETY_KEY, settingsKey: SETTINGS_KEY });
  expect(stored.safety).toContain('abcdefghijklmnopqrstuvwxyz123456');
  expect(stored.settings).not.toContain('abcdefghijklmnopqrstuvwxyz123456');
});

test('first enable shows both disclaimers, isolates credentials and focuses the settings card', async ({ page }) => {
  await resetBrowserState(page, '/?sim=1');
  const card = await openSafetyCard(page);
  await card.getByLabel('报备人名称', { exact: true }).fill('Trail Phone');
  await card.getByLabel('紧急联系人邮箱', { exact: true }).fill('family@example.com');
  await enableSafety(card);

  const dialog = page.getByRole('dialog', { name: '安全与位置报备须知' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.safety-disclaimer-text[lang="zh-CN"]')).toContainText('不保证救援或消息送达');
  await expect(dialog.locator('.safety-disclaimer-text[lang="zh-CN"]')).toContainText('CORS/User-Agent');
  await expect(dialog.locator('.safety-disclaimer-text[lang="en"]')).toContainText('does not guarantee rescue or message delivery');
  await expect(dialog.locator('.safety-disclaimer-text[lang="en"]')).toContainText('CORS/User-Agent');
  const agree = dialog.getByRole('checkbox');
  const accept = dialog.getByRole('button', { name: '我已了解并同意', exact: true });
  await expect(accept).toBeDisabled();
  await agree.check();
  await expect(accept).toBeEnabled();
  await accept.click();

  await expect(dialog).toHaveCount(0);
  await expect(card.locator('.safety-state')).toHaveText('已启用');
  const stored = await page.evaluate(({ safetyKey, settingsKey }) => ({
    safety: localStorage.getItem(safetyKey) || '',
    settings: localStorage.getItem(settingsKey) || ''
  }), { safetyKey: SAFETY_KEY, settingsKey: SETTINGS_KEY });
  expect(stored.safety).toContain('family@example.com');
  expect(stored.settings).not.toContain('family@example.com');

  await page.evaluate(() => (window as any).__lt.shell.navigate('settings', { anchor: 'safety' }, { history: false }));
  await expect(card).toHaveClass(/settings-focus/);
  await expect.poll(() => card.locator(':scope > summary').evaluate((summary) => {
    const cardNode = summary.parentElement!;
    const scroll = cardNode.closest('.view-scroll')!;
    const summaryRect = summary.getBoundingClientRect();
    const scrollRect = scroll.getBoundingClientRect();
    const cardTop = cardNode.getBoundingClientRect().top;
    return summaryRect.top >= scrollRect.top && summaryRect.bottom <= scrollRect.bottom
      && cardTop >= scrollRect.top && cardTop - scrollRect.top < 24;
  })).toBe(true);
});

test('webhook tests use the current form, respect cooldown and do not expose credentials', async ({ page }) => {
  const requests = await mockSafetyWebhook(page);
  await resetBrowserState(page, '/?sim=1');
  const card = await openSafetyCard(page);
  await card.getByLabel('报备人名称', { exact: true }).fill('Trail Phone');
  await card.getByLabel('紧急联系人邮箱', { exact: true }).fill('family@example.com');
  await enableSafety(card);
  const disclaimer = page.getByRole('dialog', { name: '安全与位置报备须知' });
  await disclaimer.getByRole('checkbox').check();
  await disclaimer.getByRole('button', { name: '我已了解并同意', exact: true }).click();
  await card.getByLabel('紧急联系人邮箱', { exact: true }).fill('');

  await card.getByRole('button', { name: '添加 Webhook', exact: true }).click();
  const webhook = card.locator('.safety-webhook').last();
  await webhook.getByLabel('Webhook URL', { exact: true }).fill(HOOK_URL);
  await webhook.getByRole('button', { name: '测试', exact: true }).click();
  await expect(webhook.locator('.safety-webhook-status')).toHaveText('Webhook 测试发送成功。');
  expect(requests).toHaveLength(1);
  expect(requests[0].headers.priority).toBe('high');

  await card.getByRole('button', { name: '测试发送', exact: true }).click();
  await expect(page.getByText('安全报备已发送。', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(2);
  await card.getByRole('button', { name: '测试发送', exact: true }).click();
  await expect(page.getByText('请稍候片刻再发送。', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(2);

  const stored = await page.evaluate(({ safetyKey, settingsKey }) => ({
    safety: localStorage.getItem(safetyKey) || '',
    settings: localStorage.getItem(settingsKey) || ''
  }), { safetyKey: SAFETY_KEY, settingsKey: SETTINGS_KEY });
  expect(stored.safety).toContain('hooks.example.test');
  expect(stored.settings).not.toContain('hooks.example.test');
  await expect(webhook.locator('.safety-webhook-status')).not.toContainText(HOOK_URL);
  expect(await card.textContent()).not.toContain('local-secret');
});

test('email, webhook and Telegram settings save independently without leaking unsaved edits', async ({ page }) => {
  const webhookUrl = 'https://hooks.example.test/independent';
  await seedSafety(page, {
    ...safetySettings,
    emergencyEmails: ['saved@example.com'],
    relayProxyUrl: 'https://relay.example.test/email',
    relayToken: 'email-relay-token',
    webhooks: [
      {
        id: 'independent-webhook', name: 'Independent hook', platform: 'custom', enabled: true,
        url: webhookUrl, secret: '', keyword: '', customTemplate: ''
      },
      {
        id: 'independent-telegram', name: 'Independent TG', platform: 'telegram', enabled: true,
        url: TG_API_BASE, secret: '', keyword: '', customTemplate: '', botToken: TG_TOKEN,
        chatId: '-1001234567890', sendNativeLocation: true
      }
    ]
  });
  const card = await openSafetyCard(page);
  const emailSection = card.locator('.safety-channel-section');
  const webhook = card.locator('.safety-webhook-list').first().locator('.safety-webhook');
  const telegram = card.locator('.safety-webhook-list').last().locator('.safety-webhook');
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}'), SAFETY_KEY);

  await expect(emailSection.getByLabel('紧急联系人邮箱', { exact: true })).toHaveValue('saved@example.com');
  await expect(webhook).not.toHaveAttribute('open', '');
  await expect(telegram).not.toHaveAttribute('open', '');
  await webhook.locator(':scope > summary').click();
  await telegram.locator(':scope > summary').click();
  await expect(webhook.getByLabel('Webhook URL', { exact: true })).toHaveValue(webhookUrl);
  await expect(telegram.getByLabel('TG Bot Token', { exact: true })).toHaveValue(TG_TOKEN);
  await expect(telegram.locator('.safety-channel-relay')).toHaveCount(0);

  await emailSection.getByLabel('紧急联系人邮箱', { exact: true }).fill('email-saved@example.com');
  await webhook.getByLabel('Webhook URL', { exact: true }).fill('https://hooks.example.test/unsaved');
  await emailSection.getByRole('button', { name: '保存此渠道', exact: true }).click();
  let value = await stored();
  expect(value.emergencyEmails).toEqual(['email-saved@example.com']);
  expect(value.webhooks.find((item: any) => item.id === 'independent-webhook').url).toBe(webhookUrl);

  await emailSection.getByLabel('紧急联系人邮箱', { exact: true }).fill('discarded@example.com');
  await webhook.getByLabel('Webhook URL', { exact: true }).fill('https://hooks.example.test/saved');
  await webhook.getByRole('button', { name: '保存此渠道', exact: true }).click();
  value = await stored();
  expect(value.emergencyEmails).toEqual(['email-saved@example.com']);
  expect(value.webhooks.find((item: any) => item.id === 'independent-webhook').url).toBe('https://hooks.example.test/saved');
  expect(value.webhooks.find((item: any) => item.id === 'independent-telegram').relayProxyUrl).toBeUndefined();

  const emailEnabled = emailSection.getByRole('checkbox', { name: '启用邮件通知', exact: true });
  await emailEnabled.locator('..').locator('.slider').click();
  await expect(emailEnabled).not.toBeChecked();
  await emailSection.getByRole('button', { name: '保存此渠道', exact: true }).click();
  value = await stored();
  expect(value.emailEnabled).toBe(false);
  expect(value.webhooks.find((item: any) => item.id === 'independent-webhook').enabled).toBe(true);
  expect(value.webhooks.find((item: any) => item.id === 'independent-telegram').enabled).toBe(true);
});

test('QQ SMTP settings use a separate authorization code and mocked HTTPS relay', async ({ page }) => {
  const requests = await mockSafetyEmail(page);
  await seedSafety(page, {
    ...safetySettings,
    emergencyEmails: ['family@example.com'],
    emailMode: 'relay',
    relayProxyUrl: 'https://relay.example.test',
    relayToken: 'email-relay-token',
    webhooks: []
  });
  const card = await openSafetyCard(page);
  const emailSection = card.locator('.safety-channel-section');
  const emailProvider = emailSection.getByLabel('邮箱服务商', { exact: true });
  await expect(emailProvider.locator('option')).toHaveCount(9);
  await emailProvider.selectOption('qq');
  await expect(emailSection.getByLabel('SMTP 服务器', { exact: true })).toHaveValue('smtp.qq.com');
  await expect(emailSection.locator('.safety-email-tutorial-body')).toContainText('SMTP 授权码');
  await expect(emailSection.getByLabel('SMTP 端口', { exact: true })).toHaveValue('465');
  await expect(emailSection.getByLabel('加密方式', { exact: true })).toHaveValue('ssl');
  await expect(emailSection.getByLabel('SMTP 密码 / 授权码', { exact: true })).toHaveAttribute('type', 'password');
  await emailSection.getByLabel('SMTP 用户名', { exact: true }).fill('alerts@qq.com');
  await emailSection.getByLabel('SMTP 密码 / 授权码', { exact: true }).fill('private-smtp-authorization-code');
  await emailSection.getByLabel('发件人邮箱', { exact: true }).fill('alerts@qq.com');
  await emailSection.getByRole('button', { name: '测试邮件', exact: true }).click();
  await expect(emailSection.locator('.safety-webhook-status')).toHaveText('邮件测试完成；如使用草稿模式，请确认后手动发送。');

  expect(requests).toHaveLength(1);
  expect(requests[0].headers.authorization).toBe('Bearer email-relay-token');
  expect(requests[0].body).toMatchObject({
    to: ['family@example.com'],
    smtp: {
      host: 'smtp.qq.com', port: 465, secure: true,
      user: 'alerts@qq.com', pass: 'private-smtp-authorization-code', from: 'alerts@qq.com'
    }
  });
  expect(await card.textContent()).not.toContain('private-smtp-authorization-code');
  expect(await card.textContent()).not.toContain('email-relay-token');

  await emailSection.getByRole('button', { name: '保存此渠道', exact: true }).click();
  const stored = await page.evaluate(({ safetyKey, settingsKey }) => ({
    safety: localStorage.getItem(safetyKey) || '',
    settings: localStorage.getItem(settingsKey) || ''
  }), { safetyKey: SAFETY_KEY, settingsKey: SETTINGS_KEY });
  expect(stored.safety).toContain('private-smtp-authorization-code');
  expect(stored.settings).not.toContain('private-smtp-authorization-code');
});

test('custom automatic intervals and recurring battery reports persist independently', async ({ page }) => {
  await seedSafety(page, safetySettings);
  const card = await openSafetyCard(page);
  await card.getByLabel('自动报备', { exact: true }).selectOption('custom');
  await card.getByLabel('自定义间隔（分钟）', { exact: true }).fill('17');
  await card.getByLabel('低电量报备', { exact: true }).selectOption('5');
  await card.getByRole('button', { name: '保存设置', exact: true }).click();

  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}'), SAFETY_KEY);
  expect(stored.autoCheckInIntervalMin).toBe(17);
  expect(stored.lowBatteryStepPercent).toBe(5);
});

test('battery events report at exact five-percent boundaries and continue after reload', async ({ page }) => {
  const requests = await mockSafetyWebhook(page);
  await page.addInitScript(() => {
    const stored = JSON.parse(sessionStorage.getItem('localtrace.test.battery') || 'null');
    const battery = Object.assign(new EventTarget(), stored || { level: 1, charging: true });
    Object.defineProperty(window, '__testBattery', { configurable: true, value: battery });
    Object.defineProperty(navigator, 'getBattery', { configurable: true, value: async () => battery });
  });
  await seedSafety(page, { ...safetySettings, autoCheckInIntervalMin: 0, lowBatteryStepPercent: 5 });
  const setBattery = async (level: number, charging: boolean) => {
    await page.evaluate(({ level, charging }) => {
      const battery = (window as any).__testBattery;
      battery.level = level;
      battery.charging = charging;
      sessionStorage.setItem('localtrace.test.battery', JSON.stringify({ level, charging }));
      battery.dispatchEvent(new Event(charging ? 'chargingchange' : 'levelchange'));
    }, { level, charging });
  };
  await expect.poll(() => page.evaluate(() => (window as any).__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.safety.battery-cycle.v1') || 'null')?.baseline)).toBe(100);

  await setBattery(1, false);
  await setBattery(0.99, false);
  await setBattery(0.96, false);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.safety.battery-cycle.v1') || 'null')?.reportedThrough)).toBe(100);
  expect(requests).toHaveLength(0);
  await setBattery(0.95, false);
  await expect.poll(() => requests.length).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.safety.battery-cycle.v1') || 'null')?.reportedThrough)).toBe(95);
  await page.evaluate(() => localStorage.setItem(
    'localtrace.safety.last-auto-at.v1',
    String(Date.now() - 4 * 60_000)
  ));

  await page.reload();
  await expect.poll(() => page.evaluate(() => (window as any).__lt?.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await setBattery(0.9, false);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.safety.battery-cycle.v1') || 'null')?.pending)).toBe(90);
  expect(requests).toHaveLength(1);
  await page.evaluate(() => localStorage.setItem(
    'localtrace.safety.last-auto-at.v1',
    String(Date.now() - 5 * 60_000)
  ));
  await page.reload();
  await expect.poll(() => page.evaluate(() => (window as any).__lt?.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).__testBattery.dispatchEvent(new Event('levelchange')));
  await expect.poll(() => requests.length).toBe(2);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.safety.battery-cycle.v1') || 'null')?.reportedThrough)).toBe(90);
});

test('a blank custom interval keeps the saved schedule and shows validation', async ({ page }) => {
  await seedSafety(page, { ...safetySettings, autoCheckInIntervalMin: 17 });
  const card = await openSafetyCard(page);
  await card.getByLabel('自动报备', { exact: true }).selectOption('custom');
  await card.getByLabel('自定义间隔（分钟）', { exact: true }).fill('');
  await card.getByRole('button', { name: '保存设置', exact: true }).click();

  await expect(card.locator('.safety-validation')).toContainText('自定义自动报备间隔须为 5–1440 分钟的整数');
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}'), SAFETY_KEY);
  expect(stored.autoCheckInIntervalMin).toBe(17);
});

test('record check-in confirms while a two-second hold sends SOS without changing recording', async ({ page }) => {
  const requests = await mockSafetyWebhook(page);
  await seedSafety(page, safetySettings);
  await expect.poll(() => page.evaluate(() => (window as any).__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await expect(page.locator('.live-panel')).not.toHaveClass(/collapsed/);
  await expect.poll(() => page.locator('.safety-entry').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('.safety-entry') === node;
  })).toBe(true);

  await page.locator('.safety-entry').click();
  await expect(page.getByRole('dialog', { name: '确认发送安全报备？' })).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: '取消', exact: true }).click();

  await hold(page, '.safety-entry', 2150);
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].body.sound).toBe('alarm');
  await expect(page.locator('.safety-confirm')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__lt.recorder.rec.status)).toBe('recording');
});

test('OLED SOS keeps the pocket lock active and hold unlock restores theme and map', async ({ page }) => {
  const requests = await mockSafetyWebhook(page);
  await mockSosFeedback(page);
  await seedSafety(page, { ...safetySettings, sosFeedback: true }, { theme: 'matrix' });
  await expect.poll(() => page.evaluate(() => (window as any).__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'matrix');
  await page.evaluate(() => { (window as any).__safetyMap = (window as any).__lt.shell.getViews().record.getMap(); });

  await page.locator('.power-lock-entry').click();
  await expect(page.locator('#oled-dash.active')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'matrix');
  await expect(page.locator('#oled-dash button')).toHaveCount(2);
  expect(await page.locator('#oled-dash .ps-sos .fgc').evaluate((node) => getComputedStyle(node).stroke)).toBe('rgb(255, 91, 91)');

  await hold(page, '.ps-sos', 2150);
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].body.sound).toBe('alarm');
  await expect(page.locator('#oled-dash .od-sos-status')).toBeVisible();
  await expect(page.locator('#oled-dash .od-sos-status')).toHaveText('SOS 已触发');
  expect(await page.evaluate(() => ({
    vibrations: (window as any).__sosFeedback.vibrations.length,
    audioContexts: (window as any).__sosFeedback.audioContexts,
    flashes: document.querySelectorAll('.sos-flash').length
  }))).toEqual({ vibrations: 1, audioContexts: 0, flashes: 0 });
  await expect(page.locator('#oled-dash.active')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__lt.recorder.rec.status)).toBe('recording');

  await hold(page, '.ps-unlock', 1650);
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'matrix');
  expect(await page.evaluate(() => {
    const map = (window as any).__lt.shell.getViews().record.getMap();
    return map === (window as any).__safetyMap && !map.destroyed && !map._renderingPaused;
  })).toBe(true);
});

test('OLED SOS feedback stays visible while idle without sound or flash', async ({ page }) => {
  const requests = await mockSafetyWebhook(page);
  await mockSosFeedback(page);
  await seedSafety(page, { ...safetySettings, sosFeedback: true }, {}, '/');
  await gotoTab(page, 'record');
  expect(await page.evaluate(() => (window as any).__lt.recorder.rec.status)).toBe('idle');
  await page.locator('.iconbtn[aria-label="OLED 口袋锁"]').click();
  await expect(page.locator('#oled-dash.active')).toBeVisible();

  await hold(page, '.ps-sos', 2150);
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.locator('#oled-dash .od-sos-status')).toBeVisible();
  await expect(page.locator('#oled-dash .od-sos-status')).toHaveText('SOS 已触发');
  expect(await page.evaluate(() => ({
    status: (window as any).__lt.recorder.rec.status,
    vibrations: (window as any).__sosFeedback.vibrations.length,
    audioContexts: (window as any).__sosFeedback.audioContexts,
    flashes: document.querySelectorAll('.sos-flash').length
  }))).toEqual({ status: 'idle', vibrations: 1, audioContexts: 0, flashes: 0 });
});

test('provider error responses cannot echo webhook secrets into the fallback dialog', async ({ page }) => {
  await seedSafety(page, {
    ...safetySettings,
    webhooks: [{
      id: 'echo-hook',
      name: 'Safety mock',
      platform: 'custom',
      enabled: true,
      url: HOOK_URL,
      secret: '',
      keyword: '',
      customTemplate: '{"private":"do-not-echo-request-content"}'
    }]
  });
  await page.route('https://hooks.example.test/**', async (route) => {
    const echoed = `${HOOK_URL} ${route.request().postData() || ''}`;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ ok: false, error: echoed })
    });
  });
  await expect.poll(() => page.evaluate(() => (window as any).__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await page.locator('.safety-entry').click();
  await page.getByRole('dialog', { name: '确认发送安全报备？' }).getByRole('button', { name: '发送报备', exact: true }).click();

  const failures = page.locator('.safety-fallback-modal .safety-failure-list');
  await expect(failures).toHaveText('Safety mock: provider-rejected');
  await expect(failures).not.toContainText('local-secret');
  await expect(failures).not.toContainText('do-not-echo-request-content');
});

test('offline fallback copies the rescue text and exposes only SMS and mailto drafts', async ({ page }) => {
  await seedSafety(page, {
    ...safetySettings,
    webhooks: [],
    emergencyEmails: ['family@example.com']
  });
  await expect.poll(() => page.evaluate(() => (window as any).__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(0);
  await page.context().setOffline(true);
  try {
    await page.locator('.safety-entry').click();
    const confirm = page.getByRole('dialog', { name: '确认发送安全报备？' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '发送报备', exact: true }).click();

    const fallback = page.locator('.safety-fallback-modal');
    await expect(fallback).toBeVisible();
    await expect(fallback.locator('.safety-rescue-text')).toContainText('Trail Phone');
    const smsHref = await fallback.getByRole('link', { name: '打开短信草稿' }).getAttribute('href');
    const mailtoHref = await fallback.getByRole('link', { name: '邮件草稿（mailto）' }).getAttribute('href');
    expect(decodeURIComponent(smsHref || '')).toContain('sms:+8613800138000');
    expect(decodeURIComponent(mailtoHref || '')).toContain('mailto:family@example.com');

    await fallback.getByRole('button', { name: '复制报备文案' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Trail Phone');
  } finally {
    await page.context().setOffline(false);
  }
});
