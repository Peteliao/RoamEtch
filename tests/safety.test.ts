import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wgs84ToGcj02 } from '../src/core/coords';

const values = new Map<string, string>();
const position = {
  lat: 25.033964,
  lon: 121.564468,
  accuracy: 8,
  altitude: 685,
  timestamp: Date.parse('2026-11-28T08:42:10Z'),
  batteryLevel: 0.24,
  distanceM: 7400,
  durationMs: 2 * 3600_000 + 15 * 60_000 + 30_000,
  recordingState: 'recording' as const
};

let safety: typeof import('../src/core/safety');
let navLinks: typeof import('../src/core/navLinks');
let notifier: typeof import('../src/core/notifier');

beforeEach(async () => {
  vi.resetModules();
  values.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear()
  });
  safety = await import('../src/core/safety');
  navLinks = await import('../src/core/navLinks');
  notifier = await import('../src/core/notifier');
});

function enabledSettings() {
  return {
    ...safety.defaultSafetySettings(),
    enabled: true,
    disclaimerAccepted: true,
    senderAlias: '张三的手机',
    emergencyEmails: ['family@example.com'],
    emergencyPhone: '+8613800138000',
    webhooks: []
  };
}

describe('safety settings', () => {
  it('normalizes credentials and requires the disclaimer before enabling', () => {
    const disabled = safety.normalizeSafetySettings({ enabled: true, emergencyEmails: 'A@EXAMPLE.com, a@example.com，b@example.com' });
    expect(disabled.enabled).toBe(false);
    expect(disabled.emergencyEmails).toEqual(['a@example.com', 'b@example.com']);
    const enabled = safety.normalizeSafetySettings({ ...disabled, disclaimerAccepted: true, enabled: true });
    expect(enabled.enabled).toBe(true);
    expect(enabled.disclaimerAcceptedAt).toBeUndefined();
  });

  it('persists only under the dedicated local safety key', () => {
    const settings = enabledSettings();
    safety.saveSafetySettings(settings);
    expect([...values.keys()]).toEqual([safety.SAFETY_STORAGE_KEY]);
    expect(safety.loadSafetySettings()).toEqual(settings);
  });

  it('validates all webhook platforms as direct HTTPS endpoints without relay settings', () => {
    const settings = enabledSettings();
    settings.webhooks = [
      { ...safety.createWebhook('wecom'), url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret' },
      { ...safety.createWebhook('feishu'), url: 'https://open.feishu.cn/open-apis/bot/v2/hook/secret' },
      { ...safety.createWebhook('dingtalk'), url: 'https://oapi.dingtalk.com/robot/send?access_token=secret' },
      { ...safety.createWebhook('ntfy'), url: 'https://ntfy.sh/roametch' }
    ];
    expect(safety.validateSafetySettings(settings)).toEqual([]);
  });

  it('ignores legacy per-webhook relay credentials while retaining the email relay', () => {
    const migrated = safety.normalizeSafetySettings({
      ...enabledSettings(),
      relayProxyUrl: 'https://email-relay.example.com',
      relayToken: 'legacy-token',
      webhooks: [{
        id: 'legacy-wecom', name: 'wecom', platform: 'wecom', enabled: true,
        url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret',
        relayProxyUrl: 'https://channel-relay.example.com',
        relayToken: 'channel-token'
      }]
    });
    expect(migrated.relayProxyUrl).toBe('https://email-relay.example.com');
    expect(migrated.webhooks[0]).not.toHaveProperty('relayProxyUrl');
    expect(migrated.webhooks[0]).not.toHaveProperty('relayToken');
    expect(safety.validateSafetySettings(migrated)).toEqual([]);
  });

  it('purges legacy per-channel relay secrets from raw storage while retaining email relay settings', () => {
    values.set(safety.SAFETY_STORAGE_KEY, JSON.stringify({
      ...enabledSettings(),
      relayProxyUrl: 'https://email-relay.example.com',
      relayToken: 'email-relay-token',
      webhooks: [{
        id: 'legacy-wecom', name: 'wecom', platform: 'wecom', enabled: true,
        url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret',
        relayProxyUrl: 'https://channel-relay.example.com',
        relayToken: 'channel-token'
      }]
    }));

    const loaded = safety.loadSafetySettings();
    const raw = values.get(safety.SAFETY_STORAGE_KEY)!;
    expect(loaded.relayToken).toBe('email-relay-token');
    expect(JSON.parse(raw).webhooks[0]).not.toHaveProperty('relayProxyUrl');
    expect(JSON.parse(raw).webhooks[0]).not.toHaveProperty('relayToken');
    expect(raw).not.toContain('channel-token');
    expect(raw).not.toContain('channel-relay.example.com');
  });

  it('returns normalized settings when legacy relay secrets cannot be purged', () => {
    values.set(safety.SAFETY_STORAGE_KEY, JSON.stringify({
      ...enabledSettings(),
      webhooks: [{
        id: 'legacy-wecom', name: 'wecom', platform: 'wecom', enabled: true,
        url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret',
        relayProxyUrl: 'https://channel-relay.example.com',
        relayToken: 'channel-token'
      }]
    }));
    const setItem = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('quota-exceeded'); };
    try {
      const loaded = safety.loadSafetySettings();
      expect(loaded.enabled).toBe(true);
      expect(loaded.webhooks[0]).not.toHaveProperty('relayProxyUrl');
      expect(loaded.webhooks[0]).not.toHaveProperty('relayToken');
    } finally {
      localStorage.setItem = setItem;
    }
  });

  it('respects the independent email enable switch', () => {
    const settings = enabledSettings();
    settings.emailEnabled = false;
    settings.emergencyPhone = '';
    expect(safety.hasDeliveryChannel(settings)).toBe(false);
    expect(safety.validateSafetySettings(settings)).toContain('channels');
    settings.emergencyPhone = '+8613800138000';
    expect(safety.validateSafetySettings(settings)).toEqual([]);
    settings.emailMode = 'relay';
    expect(safety.validateSafetySettings(settings)).toEqual([]);
    settings.emailEnabled = true;
    expect(safety.validateSafetySettings(settings)).toContain('relayProxyUrl');
  });

  it('normalizes provider presets, custom intervals and five-percent battery reporting', () => {
    const settings = safety.normalizeSafetySettings({
      ...enabledSettings(),
      emailProvider: 'qq',
      autoCheckInIntervalMin: 5,
      lowBatteryStepPercent: 5
    });
    expect(settings).toMatchObject({ emailProvider: 'qq', autoCheckInIntervalMin: 5, lowBatteryStepPercent: 5 });
    expect(safety.validateSafetySettings(settings)).toEqual([]);
    expect(safety.CHECK_IN_INTERVALS).toContain(5);
    expect(safety.LOW_BATTERY_STEP_PERCENT).toBe(5);
    expect(safety.normalizeSafetySettings({ autoCheckInIntervalMin: 17 }).autoCheckInIntervalMin).toBe(17);
    expect(safety.normalizeSafetySettings({ autoCheckInIntervalMin: 4 }).autoCheckInIntervalMin).toBe(0);
    expect(safety.normalizeSafetySettings({ autoCheckInIntervalMin: 1441 }).autoCheckInIntervalMin).toBe(0);
    expect(safety.normalizeSafetySettings({ lowBatteryStepPercent: 10 }).lowBatteryStepPercent).toBe(0);
    settings.autoCheckInIntervalMin = 17.5;
    expect(safety.validateSafetySettings(settings)).toContain('autoCheckInIntervalMin');
  });

  it('migrates every legacy enabled battery threshold to recurring five-percent reports', () => {
    for (let threshold = 5; threshold <= 95; threshold += 5) {
      values.set(safety.SAFETY_STORAGE_KEY, JSON.stringify({
        ...enabledSettings(),
        lowBatteryStepPercent: undefined,
        lowBatteryThreshold: threshold
      }));

      const loaded = safety.loadSafetySettings();
      expect(loaded.lowBatteryStepPercent).toBe(5);
      const raw = values.get(safety.SAFETY_STORAGE_KEY)!;
      expect(JSON.parse(raw).lowBatteryStepPercent).toBe(5);
      expect(JSON.parse(raw)).not.toHaveProperty('lowBatteryThreshold');
    }
    expect(safety.normalizeSafetySettings({ lowBatteryThreshold: 0 }).lowBatteryStepPercent).toBe(0);
    expect(safety.normalizeSafetySettings({ lowBatteryThreshold: 97 }).lowBatteryStepPercent).toBe(0);
  });

  it('does not let an unused email relay block independent delivery channels', () => {
    const settings = enabledSettings();
    settings.webhooks = [{ ...safety.createWebhook('ntfy'), url: 'https://ntfy.sh/roametch' }];
    settings.relayProxyUrl = 'http://stale-email-relay.example.com';
    settings.emailEnabled = false;
    expect(safety.validateSafetySettings(settings)).toEqual([]);
    settings.emailEnabled = true;
    settings.emailMode = 'mailto';
    expect(safety.validateSafetySettings(settings)).toEqual([]);
    settings.emailMode = 'relay';
    expect(safety.validateSafetySettings(settings)).toContain('relayProxyUrl');
  });

  it('normalizes and validates a complete QQ SMTP configuration independently', () => {
    const settings = safety.normalizeSafetySettings({
      ...enabledSettings(),
      emailMode: 'relay',
      relayProxyUrl: 'https://relay.example.com',
      relayToken: 'relay-token',
      smtpHost: 'SMTP.QQ.COM',
      smtpPort: 465,
      smtpSecurity: 'ssl',
      smtpUsername: 'alerts@qq.com',
      smtpPassword: 'smtp-authorization-code',
      smtpFrom: 'alerts@qq.com'
    });
    expect(settings).toMatchObject({
      smtpHost: 'smtp.qq.com', smtpPort: 465, smtpSecurity: 'ssl',
      smtpUsername: 'alerts@qq.com', smtpPassword: 'smtp-authorization-code', smtpFrom: 'alerts@qq.com'
    });
    expect(settings.relayToken).toBe('relay-token');
    expect(safety.validateEmailChannel(settings)).toEqual([]);
    settings.smtpPort = 587;
    expect(safety.validateEmailChannel(settings)).toContain('smtpSecurity');
    settings.smtpSecurity = 'starttls';
    expect(safety.validateEmailChannel(settings)).toEqual([]);
    settings.smtpPassword = '';
    expect(safety.validateEmailChannel(settings)).toContain('smtpPassword');
  });

  it('preserves SMTP password whitespace and rejects whitespace-only passwords', () => {
    const password = '  smtp-authorization-code  ';
    const settings = safety.normalizeSafetySettings({
      ...enabledSettings(),
      emailMode: 'relay',
      relayProxyUrl: 'https://relay.example.com',
      smtpHost: 'smtp.qq.com',
      smtpPort: 465,
      smtpSecurity: 'ssl',
      smtpUsername: 'alerts@qq.com',
      smtpPassword: password,
      smtpFrom: 'alerts@qq.com'
    });
    safety.saveSafetySettings(settings);
    expect(safety.loadSafetySettings().smtpPassword).toBe(password);
    expect(safety.validateEmailChannel(settings)).toEqual([]);
    settings.smtpPassword = '   ';
    expect(safety.validateEmailChannel(settings)).toContain('smtpPassword');
  });

  it('requires every SMTP field once any request-level SMTP setting is supplied', () => {
    const settings = { ...enabledSettings(), emailMode: 'relay' as const, relayProxyUrl: 'https://relay.example.com' };
    expect(safety.validateEmailChannel(settings)).toEqual([]);
    settings.smtpHost = 'smtp.qq.com';
    expect(safety.validateEmailChannel(settings)).toEqual(expect.arrayContaining([
      'smtpUsername', 'smtpPassword', 'smtpFrom'
    ]));
  });

  it('requires HTTPS for relay and direct webhook transport', () => {
    const settings = enabledSettings();
    settings.webhooks = [{ ...safety.createWebhook('ntfy'), url: 'http://ntfy.sh/roametch' }];
    expect(safety.validateSafetySettings(settings)).toContain(`webhook:${settings.webhooks[0].id}:url`);
    settings.webhooks[0].url = 'https://ntfy.sh/roametch';
    expect(safety.validateSafetySettings(settings)).toEqual([]);
  });

  it('normalizes TG credentials, negative chat ids, topics and native location defaults', () => {
    const settings = safety.normalizeSafetySettings({
      ...enabledSettings(),
      emergencyEmails: [],
      webhooks: [{
        ...safety.createWebhook('telegram'),
        botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
        chatId: '-1001234567890',
        messageThreadId: 42,
        url: 'https://tg-proxy.example/'
      }]
    });
    expect(settings.webhooks[0]).toMatchObject({
      name: 'TG',
      platform: 'telegram',
      chatId: '-1001234567890',
      messageThreadId: 42,
      sendNativeLocation: true
    });
    expect(safety.validateSafetySettings(settings)).toEqual([]);
    settings.webhooks[0].chatId = 'not-a-chat';
    expect(safety.validateSafetySettings(settings)).toContain(`webhook:${settings.webhooks[0].id}:tg-chat-id`);
    settings.webhooks[0].chatId = '-1001234567890';
    settings.webhooks[0].botToken = '';
    expect(safety.validateSafetySettings(settings)).toContain(`webhook:${settings.webhooks[0].id}:tg-token`);
  });
});

describe('safety navigation and message generation', () => {
  it('keeps all navigation links in WGS-84 outside mainland China', () => {
    const settings = enabledSettings();
    const message = navLinks.buildSafetyMessage(position, settings, 'checkin', 'zh');
    expect(message.links.map((link) => link.map)).toEqual(['amap', 'google', 'apple', 'baidu']);
    const [amap, google, apple, baidu] = message.links.map((link) => new URL(link.url));
    expect(amap.searchParams.get('position')).toBe('121.564468,25.033964');
    expect(amap.searchParams.get('coordinate')).toBe('wgs84');
    expect(google.searchParams.get('query')).toBe('25.033964,121.564468');
    expect(apple.searchParams.get('ll')).toBe('25.033964,121.564468');
    expect(baidu.searchParams.get('location')).toBe('25.033964,121.564468');
    expect(baidu.searchParams.get('coord_type')).toBe('wgs84');
    expect(message.text).toContain('25.033964, 121.564468');
    expect(message.text).toContain('±8m');
    expect(message.text).toContain('24%');
  });

  it('corrects every China navigation link to GCJ-02 and supports Baidu', () => {
    const chinaPosition = { ...position, lat: 31.2304, lon: 121.4737 };
    const links = navLinks.buildNavigationLinks(chinaPosition, 'all', 'en');
    const [gcjLon, gcjLat] = wgs84ToGcj02(chinaPosition.lon, chinaPosition.lat);
    const latLon = `${gcjLat.toFixed(6)},${gcjLon.toFixed(6)}`;
    const [amap, google, apple, baidu] = links.map((link) => new URL(link.url));
    expect(amap.origin + amap.pathname).toBe('https://uri.amap.com/marker');
    expect(amap.searchParams.get('position')).toBe(`${gcjLon.toFixed(6)},${gcjLat.toFixed(6)}`);
    expect(amap.searchParams.get('coordinate')).toBe('gaode');
    expect(google.origin + google.pathname).toBe('https://www.google.com/maps/search/');
    expect(google.searchParams.get('query')).toBe(latLon);
    expect(apple.origin + apple.pathname).toBe('https://maps.apple.com/');
    expect(apple.searchParams.get('ll')).toBe(latLon);
    expect(baidu.origin + baidu.pathname).toBe('https://api.map.baidu.com/marker');
    expect(baidu.searchParams.get('location')).toBe(latLon);
    expect(baidu.searchParams.get('coord_type')).toBe('gcj02');
    expect(baidu.searchParams.get('src')).toBe('webapp.RoamEtch.app');
    expect(links.every((link) => link.label.includes('China-corrected'))).toBe(true);
    expect(navLinks.buildNavigationLinks(chinaPosition, 'baidu', 'zh').map((link) => link.map)).toEqual(['baidu']);
    expect(safety.normalizeSafetySettings({ preferredNavMap: 'baidu' }).preferredNavMap).toBe('baidu');
  });

  it('honors the preferred map and builds compact SMS and mail drafts', () => {
    const settings = { ...enabledSettings(), preferredNavMap: 'google' as const };
    const message = navLinks.buildSafetyMessage(position, settings, 'sos', 'en');
    expect(message.title).toContain('SOS');
    expect(message.links.map((link) => link.map)).toEqual(['google']);
    expect(message.smsText).toContain('WGS-84: 25.033964, 121.564468');
    expect(message.smsText).not.toContain('Altitude');
    expect(navLinks.buildSmsHref(settings.emergencyPhone, message)).toMatch(/^sms:%2B8613800138000\?body=/);
    expect(navLinks.buildMailtoHref(settings.emergencyEmails, message)).toMatch(/^mailto:family%40example\.com\?subject=/);
  });
});

describe('safety notifier', () => {
  it('renders a custom JSON template without exposing the endpoint in the result', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    settings.webhooks = [{
      ...safety.createWebhook('custom'),
      name: 'Private endpoint',
      url: 'https://example.com/secret-token',
      customTemplate: '{"sender":"{{sender}}","coordinates":"{{lat}},{{lon}}","title":"{{title}}"}'
    }];
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));
    const [result] = await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', { fetchImpl: fetchImpl as any, automated: true });
    expect(result).toEqual({ channel: settings.webhooks[0].id, ok: true, detail: 'ok' });
    expect(JSON.stringify(result)).not.toContain('secret-token');
    expect(JSON.parse((fetchImpl.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      sender: '张三的手机', coordinates: '25.033964,121.564468', title: '[RoamEtch Safety Check-in]'
    });
  });

  it('encodes Chinese ntfy titles as UTF-8 header bytes accepted by fetch', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    const webhook = { ...safety.createWebhook('ntfy'), url: 'https://ntfy.example/roametch' };
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"ok":true}', {
      status: 200, headers: { 'content-type': 'application/json' }
    }));
    const result = await notifier.sendWebhookTest(settings, webhook, position, 'zh', { fetchImpl: fetchImpl as any });
    expect(result.ok).toBe(true);
    const headers = (fetchImpl.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect([...headers.Title].every((character) => character.charCodeAt(0) <= 255)).toBe(true);
    const decoded = new TextDecoder().decode(Uint8Array.from([...headers.Title], (character) => character.charCodeAt(0)));
    expect(decoded).toBe(navLinks.buildSafetyMessage(position, settings, 'test', 'zh').title);
  });

  it('rejects ntfy redirects without replaying the location message', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    const webhook = { ...safety.createWebhook('ntfy'), url: 'https://ntfy.example/roametch' };
    const response = new Response('{"error":"redirect-body-must-stay-unread"}', {
      status: 307,
      headers: { 'content-type': 'application/json', location: 'https://redirect-target.example/roametch' }
    });
    const readJson = vi.spyOn(response, 'json');
    const fetchImpl = vi.fn(async () => response);

    const result = await notifier.sendWebhookTest(settings, webhook, position, 'en', { fetchImpl: fetchImpl as any });
    expect(result).toEqual({ channel: webhook.id, ok: false, detail: 'redirect-rejected', fallback: 'copy' });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(response.bodyUsed).toBe(false);
    expect(readJson).not.toHaveBeenCalled();
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe('manual');
    expect(String(init.body)).toContain('25.033964');
    expect(JSON.stringify(result)).not.toContain('25.033964');
  });

  it('treats provider-level errors as failed delivery with a stable safe detail', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    settings.webhooks = [{ ...safety.createWebhook('custom'), url: 'https://example.com/hook' }];
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"errcode":93000,"errmsg":"invalid keyword"}', {
      status: 200, headers: { 'content-type': 'application/json' }
    }));
    const [result] = await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', { fetchImpl: fetchImpl as any, automated: true });
    expect(result.ok).toBe(false);
    expect(result.detail).toBe('provider-rejected');
    expect(result.fallback).toBe('copy');
  });

  it('never echoes provider response secrets into delivery results', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    settings.webhooks = [{ ...safety.createWebhook('custom'), url: 'https://example.com/hook?token=local-secret' }];
    const echoed = 'https://example.com/hook?token=local-secret 张三的手机 25.033964,121.564468';
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({
      ok: false,
      error: echoed
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const [result] = await notifier.sendSafetyCheckIn(settings, position, 'sos', 'en', {
      fetchImpl: fetchImpl as any,
      automated: true
    });
    expect(result).toMatchObject({ channel: settings.webhooks[0].id, ok: false, detail: 'provider-rejected', fallback: 'copy' });
    expect(JSON.stringify(result)).not.toContain('local-secret');
    expect(JSON.stringify(result)).not.toContain(echoed);
    expect(JSON.stringify(result)).not.toContain('张三的手机');
    expect(JSON.stringify(result)).not.toContain('25.033964');
  });

  it('sends WeCom, Feishu and DingTalk directly and signs Feishu and DingTalk', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"errcode":0}', { status: 200, headers: { 'content-type': 'application/json' } }));
    settings.webhooks = [
      { ...safety.createWebhook('wecom'), url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret' },
      { ...safety.createWebhook('feishu'), url: 'https://open.feishu.cn/open-apis/bot/v2/hook/secret', secret: 'signing-secret' },
      { ...safety.createWebhook('dingtalk'), url: 'https://oapi.dingtalk.com/robot/send?access_token=secret', secret: 'signing-secret' }
    ];
    const results = await notifier.sendSafetyCheckIn(settings, position, 'sos', 'en', {
      fetchImpl: fetchImpl as any, automated: true, now: () => Date.parse('2026-11-28T08:42:10Z')
    });
    expect(results.every((result) => result.ok)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      settings.webhooks[0].url,
      settings.webhooks[1].url,
      expect.stringContaining('https://oapi.dingtalk.com/robot/send?access_token=secret&sign=')
    ]);
    const feishuBody = JSON.parse((fetchImpl.mock.calls[1][1] as RequestInit).body as string);
    const timestamp = Date.parse('2026-11-28T08:42:10Z');
    expect(feishuBody.timestamp).toBe(Math.floor(timestamp / 1000));
    expect(feishuBody.sign).toBe('5PV3iq5RGkQ0ccPr4dEKHGyieaThIyz9G/2z8bjcfio=');
    expect(feishuBody.card.header.template).toBe('red');
    const dingtalkUrl = new URL(fetchImpl.mock.calls[2][0] as string);
    expect(dingtalkUrl.searchParams.get('sign')).toBe('bvDORVcpQ/nTJzWCCfScx20ppcSvDW9jL7LolKat228=');
    expect(dingtalkUrl.searchParams.get('timestamp')).toBe(String(timestamp));
  });

  it('opens mail drafts synchronously and offers offline fallbacks on network failure', async () => {
    const settings = enabledSettings();
    const openUrl = vi.fn();
    const mailResults = await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', { openUrl, automated: true });
    expect(openUrl).toHaveBeenCalledOnce();
    expect(mailResults[0]).toMatchObject({ ok: true, detail: 'draft-opened' });

    settings.emailMode = 'relay';
    settings.relayProxyUrl = 'https://relay.example.com';
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => { throw new TypeError('Failed to fetch'); });
    const relayResults = await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', { fetchImpl: fetchImpl as any, automated: true });
    expect(relayResults[0]).toMatchObject({ ok: false, detail: 'network-or-cors', fallback: 'mailto' });
  });

  it('does not send or offer fallback email when the email channel is disabled', async () => {
    const settings = { ...enabledSettings(), emailEnabled: false };
    settings.webhooks = [{ ...safety.createWebhook('custom'), url: 'https://example.com/hook' }];
    const openUrl = vi.fn();
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const results = await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', {
      openUrl,
      fetchImpl: fetchImpl as any,
      automated: true
    });
    expect(openUrl).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(results).toEqual([{ channel: settings.webhooks[0].id, ok: true, detail: 'ok' }]);
    const message = navLinks.buildSafetyMessage(position, settings, 'checkin', 'en');
    expect(notifier.fallbackHref(settings, message, 'mailto')).toBeNull();
  });

  it('tests only the email channel in draft or relay mode', async () => {
    const settings = enabledSettings();
    const openUrl = vi.fn();
    await expect(notifier.sendEmailTest(settings, position, 'en', { openUrl })).resolves.toMatchObject({
      channel: 'email', ok: true, detail: 'draft-opened'
    });
    expect(openUrl).toHaveBeenCalledOnce();

    settings.emailMode = 'relay';
    settings.relayProxyUrl = 'https://email-relay.example.com';
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(notifier.sendEmailTest(settings, position, 'en', { fetchImpl: fetchImpl as any })).resolves.toMatchObject({
      channel: 'email', ok: true, detail: 'ok'
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0][0]).toBe('https://email-relay.example.com/api/notify/email');
  });

  it('sends QQ SMTP settings as a separate relay payload without exposing credentials', async () => {
    const settings = {
      ...enabledSettings(),
      emailMode: 'relay' as const,
      relayProxyUrl: 'https://email-relay.example.com',
      relayToken: 'private-relay-token',
      smtpHost: 'smtp.qq.com',
      smtpPort: 465,
      smtpSecurity: 'ssl' as const,
      smtpUsername: 'alerts@qq.com',
      smtpPassword: 'private-smtp-authorization-code',
      smtpFrom: 'alerts@qq.com'
    };
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', {
      status: 200, headers: { 'content-type': 'application/json' }
    }));
    const result = await notifier.sendEmailTest(settings, position, 'en', { fetchImpl: fetchImpl as any });
    expect(result).toEqual({ channel: 'email', ok: true, detail: 'ok' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://email-relay.example.com/api/notify/email');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer private-relay-token');
    expect(JSON.parse(init.body as string)).toMatchObject({
      to: ['family@example.com'],
      smtp: {
        host: 'smtp.qq.com', port: 465, secure: true,
        user: 'alerts@qq.com', pass: 'private-smtp-authorization-code', from: 'alerts@qq.com'
      }
    });
    expect(JSON.stringify(result)).not.toContain('private-smtp-authorization-code');
    expect(JSON.stringify(result)).not.toContain('private-relay-token');
  });

  it('rejects relay redirects without replaying credential payloads', async () => {
    const settings = {
      ...enabledSettings(),
      emailMode: 'relay' as const,
      relayProxyUrl: 'https://email-relay.example.com',
      relayToken: 'private-relay-token',
      smtpHost: 'smtp.qq.com',
      smtpPort: 465,
      smtpSecurity: 'ssl' as const,
      smtpUsername: 'alerts@qq.com',
      smtpPassword: 'private-smtp-authorization-code',
      smtpFrom: 'alerts@qq.com'
    };
    const fetchImpl = vi.fn(async () => new Response(null, {
      status: 307,
      headers: { location: 'https://redirect-target.example.com/api/notify/email' }
    }));
    const result = await notifier.sendEmailTest(settings, position, 'en', { fetchImpl: fetchImpl as any });
    expect(result).toEqual({
      channel: 'email', ok: false, detail: 'redirect-rejected', fallback: 'mailto'
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1]).toHaveProperty('redirect', 'manual');
    expect(JSON.stringify(result)).not.toContain('private-smtp-authorization-code');
    expect(JSON.stringify(result)).not.toContain('private-relay-token');
  });

  it('rejects plaintext notification requests before calling fetch', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    settings.webhooks = [{ ...safety.createWebhook('custom'), url: 'http://example.com/hook' }];
    const fetchImpl = vi.fn();
    const webhookResults = await notifier.sendSafetyCheckIn(settings, position, 'sos', 'en', { fetchImpl, automated: true });
    expect(webhookResults[0]).toMatchObject({ ok: false, detail: 'https-required' });

    settings.emergencyEmails = ['family@example.com'];
    settings.emailMode = 'relay';
    settings.relayProxyUrl = 'http://relay.example.com';
    settings.webhooks = [];
    const emailResults = await notifier.sendSafetyCheckIn(settings, position, 'sos', 'en', { fetchImpl, automated: true });
    expect(emailResults[0]).toMatchObject({ ok: false, detail: 'relay-required', fallback: 'mailto' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('does not count an unlaunchable mail draft against successful automatic delivery', async () => {
    const settings = enabledSettings();
    settings.webhooks = [{ ...safety.createWebhook('custom'), url: 'https://example.com/hook' }];
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const results = await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', {
      fetchImpl: fetchImpl as any,
      automated: true,
      allowProtocolLaunch: false
    });
    expect(results).toEqual([{ channel: settings.webhooks[0].id, ok: true, detail: 'ok' }]);
  });

  it('sends a TG native location with navigation buttons and replies with escaped telemetry', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [], senderAlias: '<Alex> & Team' };
    const webhook = {
      ...safety.createWebhook('telegram'),
      botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
      chatId: '-1001234567890',
      messageThreadId: 42
    };
    const responses = [
      new Response('{"ok":true,"result":{"message_id":321}}', {
        status: 200, headers: { 'content-type': 'application/json' }
      }),
      new Response('{"ok":true,"result":{"message_id":322}}', {
        status: 200, headers: { 'content-type': 'application/json' }
      })
    ];
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => responses.shift()!);
    const result = await notifier.sendWebhookTest(settings, webhook, { ...position, heading: 0 }, 'en', { fetchImpl: fetchImpl as any });

    expect(result).toEqual({ channel: webhook.id, ok: true, detail: 'ok' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toBe(`https://api.telegram.org/bot${webhook.botToken}/sendLocation`);
    expect(fetchImpl.mock.calls[1][0]).toBe(`https://api.telegram.org/bot${webhook.botToken}/sendMessage`);
    const location = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(location).toMatchObject({
      chat_id: '-1001234567890',
      message_thread_id: 42,
      latitude: position.lat,
      longitude: position.lon,
      horizontal_accuracy: 8,
      heading: 360
    });
    expect(location.reply_markup.inline_keyboard).toHaveLength(2);
    expect(location.reply_markup.inline_keyboard[0][0].url).toContain('coordinate=wgs84');
    expect(location.reply_markup.inline_keyboard[1].map((button: any) => button.url).join(' ')).toContain('25.033964');
    const telemetry = JSON.parse(fetchImpl.mock.calls[1][1].body as string);
    expect(telemetry.parse_mode).toBe('HTML');
    expect(telemetry.reply_parameters).toEqual({ message_id: 321, allow_sending_without_reply: true });
    expect(telemetry.text).toContain('&lt;Alex&gt; &amp; Team');
    expect(telemetry.text).toContain('<code>25.033964, 121.564468</code>');
    expect(telemetry.text).toContain('Altitude: 685 m');
    expect(telemetry.text).toContain('Distance: 7.4 km');
    expect(telemetry.text).toContain('Duration: 02:15:30');
    expect(telemetry.text).toContain('Battery: 24%');
    expect(telemetry.text).toContain('Activity: Trip in progress');
    expect(telemetry.text).toContain('[TEST]');
    expect(JSON.stringify(result)).not.toContain(webhook.botToken);
  });

  it('can send TG text only through a custom API base', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    const webhook = {
      ...safety.createWebhook('telegram'),
      botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
      chatId: '@roametch_alerts',
      url: 'https://tg-proxy.example/',
      sendNativeLocation: false
    };
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"ok":true,"result":{"message_id":9}}', {
      status: 200, headers: { 'content-type': 'application/json' }
    }));
    const result = await notifier.sendWebhookTest(settings, webhook, position, 'zh', { fetchImpl: fetchImpl as any });
    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0][0]).toBe(`https://tg-proxy.example/bot${webhook.botToken}/sendMessage`);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body.chat_id).toBe('@roametch_alerts');
    expect(body.reply_parameters).toBeUndefined();
  });

  it('sends TG location and telemetry directly to its custom API base', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [], relayProxyUrl: 'https://unused-email-relay.example.com', relayToken: 'unused-relay-secret' };
    const webhook = {
      ...safety.createWebhook('telegram'),
      botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
      chatId: '-1001234567890',
      url: 'https://tg-proxy.example'
    };
    settings.webhooks = [webhook];
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"ok":true,"result":{"message_id":321}}', {
      status: 200, headers: { 'content-type': 'application/json' }
    }));
    const [result] = await notifier.sendSafetyCheckIn(settings, { ...position, heading: 90 }, 'sos', 'en', {
      fetchImpl: fetchImpl as any, automated: true
    });
    expect(result).toEqual({ channel: webhook.id, ok: true, detail: 'ok' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      `https://tg-proxy.example/bot${webhook.botToken}/sendLocation`,
      `https://tg-proxy.example/bot${webhook.botToken}/sendMessage`
    ]);
    expect((fetchImpl.mock.calls[0][1] as RequestInit).headers).not.toHaveProperty('Authorization');
    const telemetry = JSON.parse((fetchImpl.mock.calls[1][1] as RequestInit).body as string);
    expect(telemetry.reply_parameters).toEqual({ message_id: 321, allow_sending_without_reply: true });
    expect(JSON.stringify(result)).not.toContain(webhook.botToken);
  });

  it('does not expose TG provider details in failures', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    const webhook = {
      ...safety.createWebhook('telegram'),
      botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
      chatId: '-1001234567890'
    };
    settings.webhooks = [webhook];
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({
      ok: false, error: `private provider detail ${webhook.botToken}`
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const [result] = await notifier.sendSafetyCheckIn(settings, position, 'sos', 'en', {
      fetchImpl: fetchImpl as any, automated: true
    });
    expect(result).toEqual({ channel: webhook.id, ok: false, detail: 'tg-api-error', fallback: 'copy' });
    expect(JSON.stringify(result)).not.toContain(webhook.botToken);
    expect(JSON.stringify(result)).not.toContain('private provider detail');
  });

  it('maps TG API failures to safe details and stops before replying', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    const webhook = {
      ...safety.createWebhook('telegram'),
      botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
      chatId: '-1001234567890'
    };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      ok: false, error_code: 400, description: `Unauthorized ${webhook.botToken}`
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const result = await notifier.sendWebhookTest(settings, webhook, position, 'en', { fetchImpl: fetchImpl as any });
    expect(result).toEqual({ channel: webhook.id, ok: false, detail: 'tg-api-error', fallback: 'copy' });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).not.toContain(webhook.botToken);
  });

  it('enforces the manual cooldown but does not block automated check-ins', async () => {
    const settings = { ...enabledSettings(), emergencyEmails: [] };
    settings.webhooks = [{ ...safety.createWebhook('custom'), url: 'https://example.com/hook' }];
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200 }));
    let now = 2_000_000_000_000;
    const options = { fetchImpl: fetchImpl as any, now: () => now };
    await notifier.sendSafetyCheckIn(settings, position, 'sos', 'en', options);
    await expect(notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', options)).rejects.toThrow('cooldown');
    await notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', { ...options, automated: true });
    now += 10_000;
    await expect(notifier.sendSafetyCheckIn(settings, position, 'checkin', 'en', options)).resolves.toBeDefined();
  });
});
