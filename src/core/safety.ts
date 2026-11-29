import { emit } from './events';

export const SAFETY_STORAGE_KEY = 'localtrace.safety.v1';

export type WebhookPlatform = 'wecom' | 'feishu' | 'dingtalk' | 'telegram' | 'ntfy' | 'bark' | 'custom';
export type PreferredNavMap = 'all' | 'amap' | 'google' | 'apple' | 'baidu';
export type CheckInKind = 'checkin' | 'sos' | 'test';
export type SmtpSecurity = 'ssl' | 'starttls';
export type EmailProviderId = 'custom' | 'qq' | 'netease163' | 'netease126' | 'gmail' | 'outlook' | 'yahoo' | 'icloud' | 'sina';

export interface EmailProviderPreset {
  id: EmailProviderId;
  host: string;
  port: number;
  security: SmtpSecurity;
}

export const EMAIL_PROVIDER_IDS: EmailProviderId[] = [
  'custom', 'qq', 'netease163', 'netease126', 'gmail', 'outlook', 'yahoo', 'icloud', 'sina'
];

export const EMAIL_PROVIDER_PRESETS: Record<Exclude<EmailProviderId, 'custom'>, EmailProviderPreset> = {
  qq: { id: 'qq', host: 'smtp.qq.com', port: 465, security: 'ssl' },
  netease163: { id: 'netease163', host: 'smtp.163.com', port: 465, security: 'ssl' },
  netease126: { id: 'netease126', host: 'smtp.126.com', port: 465, security: 'ssl' },
  gmail: { id: 'gmail', host: 'smtp.gmail.com', port: 465, security: 'ssl' },
  outlook: { id: 'outlook', host: 'smtp.office365.com', port: 587, security: 'starttls' },
  yahoo: { id: 'yahoo', host: 'smtp.mail.yahoo.com', port: 465, security: 'ssl' },
  icloud: { id: 'icloud', host: 'smtp.mail.me.com', port: 587, security: 'starttls' },
  sina: { id: 'sina', host: 'smtp.sina.com', port: 465, security: 'ssl' }
};

export interface WebhookConfig {
  id: string;
  name: string;
  platform: WebhookPlatform;
  enabled: boolean;
  url: string;
  secret?: string;
  keyword?: string;
  customTemplate?: string;
  botToken?: string;
  chatId?: string;
  messageThreadId?: number;
  sendNativeLocation?: boolean;
}

export interface SafetySettings {
  enabled: boolean;
  disclaimerAccepted: boolean;
  disclaimerAcceptedAt?: number;
  senderAlias: string;
  emergencyEmails: string[];
  emergencyPhone: string;
  preferredNavMap: PreferredNavMap;
  relayProxyUrl: string;
  relayToken: string;
  emailEnabled: boolean;
  emailMode: 'mailto' | 'relay';
  emailProvider: EmailProviderId;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SmtpSecurity;
  smtpUsername: string;
  smtpPassword: string;
  smtpFrom: string;
  webhooks: WebhookConfig[];
  autoCheckInIntervalMin: number;
  lowBatteryStepPercent: number;
  sosFeedback: boolean;
}

export interface SafetyPosition {
  lat: number;
  lon: number;
  accuracy?: number;
  altitude?: number;
  speed?: number;
  heading?: number;
  timestamp?: number;
  distanceM?: number;
  durationMs?: number;
  batteryLevel?: number;
  recordingState?: 'idle' | 'recording' | 'paused' | 'finished';
}

export interface SafetySendResult {
  channel: string;
  ok: boolean;
  detail: string;
  fallback?: 'mailto' | 'sms' | 'copy';
}

export const WEBHOOK_PLATFORMS: WebhookPlatform[] = ['wecom', 'feishu', 'dingtalk', 'telegram', 'ntfy', 'bark', 'custom'];
export const CHECK_IN_INTERVALS: number[] = [0, 5, 15, 30, 60];
export const LOW_BATTERY_STEP_PERCENT = 5;

export function defaultSafetySettings(): SafetySettings {
  return {
    enabled: false,
    disclaimerAccepted: false,
    senderAlias: '',
    emergencyEmails: [],
    emergencyPhone: '',
    preferredNavMap: 'all',
    relayProxyUrl: '',
    relayToken: '',
    emailEnabled: true,
    emailMode: 'mailto',
    emailProvider: 'custom',
    smtpHost: '',
    smtpPort: 465,
    smtpSecurity: 'ssl',
    smtpUsername: '',
    smtpPassword: '',
    smtpFrom: '',
    webhooks: [],
    autoCheckInIntervalMin: 0,
    lowBatteryStepPercent: 0,
    sosFeedback: true
  };
}

export function createWebhook(platform: WebhookPlatform = 'ntfy'): WebhookConfig {
  return {
    id: globalThis.crypto?.randomUUID?.() || `safety-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: platform === 'telegram' ? 'TG' : platform,
    platform,
    enabled: true,
    url: '',
    secret: '',
    keyword: '',
    customTemplate: '',
    ...(platform === 'telegram' ? { botToken: '', chatId: '', sendNativeLocation: true } : {})
  };
}

function text(value: unknown, max = 2048): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function oneOf<T extends string | number>(value: unknown, values: readonly T[], fallback: T): T {
  return values.includes(value as T) ? value as T : fallback;
}

function boundedSmtpPort(value: unknown): number {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65_535 ? port : 465;
}

function normalizeCheckInInterval(value: unknown): number {
  const interval = Number(value);
  return Number.isInteger(interval) && interval >= 5 && interval <= 1440 ? interval : 0;
}

function normalizeLowBatteryStep(value: unknown, legacyThreshold: unknown): number {
  if (value !== undefined) return value === 0 || value === LOW_BATTERY_STEP_PERCENT ? value : 0;
  const threshold = Number(legacyThreshold);
  return Number.isInteger(threshold) && threshold >= 5 && threshold <= 95 && threshold % 5 === 0
    ? LOW_BATTERY_STEP_PERCENT
    : 0;
}

function normalizeEmails(value: unknown): string[] {
  const source = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，;；\n]+/) : [];
  return [...new Set(source.map((item) => text(item, 254).toLowerCase()).filter(Boolean))].slice(0, 10);
}

export function normalizePhone(value: string): string {
  return value.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '').slice(0, 24);
}

export function telegramConfigError(webhook: WebhookConfig): string | null {
  if (!/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(webhook.botToken || '')) return 'tg-token';
  if (!/^(?:-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/.test(webhook.chatId || '')) return 'tg-chat-id';
  if (webhook.messageThreadId != null
    && (!Number.isInteger(webhook.messageThreadId) || webhook.messageThreadId < 1 || webhook.messageThreadId > 2_147_483_647)) {
    return 'tg-thread';
  }
  if (webhook.url) {
    try {
      const url = new URL(webhook.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        return 'tg-api-base';
      }
    } catch {
      return 'tg-api-base';
    }
  }
  return null;
}

export function normalizeSafetySettings(value: unknown): SafetySettings {
  const defaults = defaultSafetySettings();
  if (!value || typeof value !== 'object') return defaults;
  const raw = value as Partial<SafetySettings> & { lowBatteryThreshold?: unknown };
  const disclaimerAccepted = raw.disclaimerAccepted === true;
  const webhooks = Array.isArray(raw.webhooks) ? raw.webhooks.slice(0, 12).map((item) => {
    const entry = (item || {}) as Partial<WebhookConfig>;
    const platform = oneOf(entry.platform, WEBHOOK_PLATFORMS, 'ntfy');
    const messageThreadId = Number(entry.messageThreadId);
    return {
      ...createWebhook(platform),
      id: text(entry.id, 80) || createWebhook(platform).id,
      name: text(entry.name, 80),
      enabled: entry.enabled !== false,
      url: text(entry.url, 4096),
      secret: text(entry.secret, 1024),
      keyword: text(entry.keyword, 120),
      customTemplate: typeof entry.customTemplate === 'string' ? entry.customTemplate.slice(0, 32_768) : '',
      botToken: text(entry.botToken, 128),
      chatId: text(entry.chatId, 64),
      messageThreadId: Number.isInteger(messageThreadId) && messageThreadId > 0 && messageThreadId <= 2_147_483_647
        ? messageThreadId
        : undefined,
      sendNativeLocation: entry.sendNativeLocation !== false
    };
  }) : [];
  return {
    enabled: raw.enabled === true && disclaimerAccepted,
    disclaimerAccepted,
    disclaimerAcceptedAt: typeof raw.disclaimerAcceptedAt === 'number' && Number.isFinite(raw.disclaimerAcceptedAt)
      ? raw.disclaimerAcceptedAt
      : undefined,
    senderAlias: text(raw.senderAlias, 80),
    emergencyEmails: normalizeEmails(raw.emergencyEmails),
    emergencyPhone: normalizePhone(text(raw.emergencyPhone, 32)),
    preferredNavMap: oneOf(raw.preferredNavMap, ['all', 'amap', 'google', 'apple', 'baidu'] as const, 'all'),
    relayProxyUrl: text(raw.relayProxyUrl, 2048),
    relayToken: text(raw.relayToken, 2048),
    emailEnabled: raw.emailEnabled !== false,
    emailMode: oneOf(raw.emailMode, ['mailto', 'relay'] as const, 'mailto'),
    emailProvider: oneOf(raw.emailProvider, EMAIL_PROVIDER_IDS, 'custom'),
    smtpHost: text(raw.smtpHost, 253).toLowerCase(),
    smtpPort: boundedSmtpPort(raw.smtpPort),
    smtpSecurity: oneOf(raw.smtpSecurity, ['ssl', 'starttls'] as const, 'ssl'),
    smtpUsername: text(raw.smtpUsername, 254),
    smtpPassword: typeof raw.smtpPassword === 'string' ? raw.smtpPassword.slice(0, 1024) : '',
    smtpFrom: text(raw.smtpFrom, 254),
    webhooks,
    autoCheckInIntervalMin: normalizeCheckInInterval(raw.autoCheckInIntervalMin),
    lowBatteryStepPercent: normalizeLowBatteryStep(raw.lowBatteryStepPercent, raw.lowBatteryThreshold),
    sosFeedback: raw.sosFeedback !== false
  };
}

export function loadSafetySettings(): SafetySettings {
  try {
    const stored = localStorage.getItem(SAFETY_STORAGE_KEY);
    if (!stored) return defaultSafetySettings();
    const raw = JSON.parse(stored);
    const normalized = normalizeSafetySettings(raw);
    if ('lowBatteryThreshold' in raw || (Array.isArray(raw?.webhooks) && raw.webhooks.some((entry) => entry && typeof entry === 'object'
      && ('relayProxyUrl' in entry || 'relayToken' in entry)))) {
      try { localStorage.setItem(SAFETY_STORAGE_KEY, JSON.stringify(normalized)); } catch { /* storage unavailable */ }
    }
    return normalized;
  } catch {
    return defaultSafetySettings();
  }
}

export function saveSafetySettings(settings: SafetySettings): SafetySettings {
  const normalized = normalizeSafetySettings(settings);
  try {
    localStorage.setItem(SAFETY_STORAGE_KEY, JSON.stringify(normalized));
    emit('safety:settings-changed', normalized);
  } catch { /* storage unavailable */ }
  return normalized;
}

export function parseEmails(value: string): string[] {
  return normalizeEmails(value);
}

export function hasDeliveryChannel(settings: SafetySettings): boolean {
  return (settings.emailEnabled && settings.emergencyEmails.length > 0) || settings.webhooks.some((webhook) => {
    if (!webhook.enabled) return false;
    return webhook.platform === 'telegram'
      ? Boolean(webhook.botToken?.trim() && webhook.chatId?.trim())
      : Boolean(webhook.url.trim());
  });
}

function validSmtpHost(host: string): boolean {
  return host.length <= 253
    && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(host);
}

export function validateEmailChannel(settings: SafetySettings): string[] {
  if (!settings.emailEnabled) return [];
  const errors = settings.emergencyEmails
    .filter((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    .map(() => 'email');
  if (settings.emailMode !== 'relay') return [...new Set(errors)];
  if (!/^https:\/\//i.test(settings.relayProxyUrl)) errors.push('relayProxyUrl');
  const smtpConfigured = Boolean(settings.smtpHost || settings.smtpUsername || settings.smtpPassword || settings.smtpFrom);
  if (smtpConfigured) {
    if (!validSmtpHost(settings.smtpHost)) errors.push('smtpHost');
    if (!Number.isInteger(settings.smtpPort) || settings.smtpPort < 1 || settings.smtpPort > 65_535) errors.push('smtpPort');
    if ((settings.smtpSecurity === 'ssl' && settings.smtpPort !== 465)
      || (settings.smtpSecurity === 'starttls' && settings.smtpPort !== 587)) errors.push('smtpSecurity');
    if (!settings.smtpUsername || /[\r\n\0]/.test(settings.smtpUsername)) errors.push('smtpUsername');
    if (!settings.smtpPassword.trim() || /[\r\n\0]/.test(settings.smtpPassword)) errors.push('smtpPassword');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.smtpFrom)) errors.push('smtpFrom');
  }
  return [...new Set(errors)];
}

export function validateWebhookChannel(webhook: WebhookConfig): string[] {
  if (!webhook.enabled) return [];
  if (webhook.platform === 'telegram') {
    const code = telegramConfigError(webhook);
    return code ? [code] : [];
  }
  const errors: string[] = [];
  if (!/^https:\/\//i.test(webhook.url)) errors.push('url');
  if (webhook.platform === 'custom' && webhook.customTemplate?.trim()) {
    try { JSON.parse(webhook.customTemplate); } catch { errors.push('template'); }
  }
  return errors;
}

export function validateSafetySettings(settings: SafetySettings): string[] {
  const errors: string[] = [];
  if (settings.autoCheckInIntervalMin !== 0
    && (!Number.isInteger(settings.autoCheckInIntervalMin) || settings.autoCheckInIntervalMin < 5 || settings.autoCheckInIntervalMin > 1440)) {
    errors.push('autoCheckInIntervalMin');
  }
  if (!settings.enabled) return errors;
  if (!settings.disclaimerAccepted) errors.push('disclaimer');
  if (!settings.senderAlias.trim()) errors.push('senderAlias');
  if (!hasDeliveryChannel(settings) && !settings.emergencyPhone) errors.push('channels');
  errors.push(...validateEmailChannel(settings));
  if (settings.emergencyPhone && !/^\+?\d{5,20}$/.test(settings.emergencyPhone)) errors.push('emergencyPhone');
  for (const webhook of settings.webhooks) {
    errors.push(...validateWebhookChannel(webhook).map((code) => `webhook:${webhook.id}:${code}`));
  }
  return [...new Set(errors)];
}
