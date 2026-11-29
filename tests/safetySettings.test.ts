// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  acceptSafetyDisclaimer: vi.fn(),
  locateForSafety: vi.fn(),
  sendSafetyNow: vi.fn(),
  sendEmailTest: vi.fn(),
  sendWebhookTest: vi.fn(),
  toast: vi.fn()
}));

vi.mock('../src/core/i18n', () => ({
  t: (key: string) => key,
  currentLang: () => 'en'
}));
vi.mock('../src/core/notifier', () => ({ sendEmailTest: mocks.sendEmailTest, sendWebhookTest: mocks.sendWebhookTest }));
vi.mock('../src/ui/safety', () => ({
  acceptSafetyDisclaimer: mocks.acceptSafetyDisclaimer,
  locateForSafety: mocks.locateForSafety,
  sendSafetyNow: mocks.sendSafetyNow
}));
vi.mock('../src/ui/helpers', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/ui/helpers')>(),
  toast: mocks.toast
}));

import {
  createWebhook,
  defaultSafetySettings,
  loadSafetySettings,
  saveSafetySettings
} from '../src/core/safety';
import { createSafetySettingsCard } from '../src/ui/safetySettings';

function mount() {
  const card = createSafetySettingsCard();
  document.body.append(card.card);
  return card;
}

function fieldIn(root: ParentNode, label: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const node = [...root.querySelectorAll<HTMLLabelElement>('label')]
    .find((item) => item.textContent === label);
  if (!node?.htmlFor) throw new Error(`missing field: ${label}`);
  const input = root.querySelector<HTMLElement>(`#${node.htmlFor}`);
  if (!input) throw new Error(`missing input: ${label}`);
  return input as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
}

function field(label: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  return fieldIn(document, label);
}

function buttonIn(root: ParentNode, label: string): HTMLButtonElement {
  const node = [...root.querySelectorAll<HTMLButtonElement>('button')]
    .find((item) => item.textContent?.trim() === label);
  if (!node) throw new Error(`missing button: ${label}`);
  return node;
}

function button(label: string): HTMLButtonElement {
  return buttonIn(document, label);
}

function fillRequired() {
  (field('safety.senderAlias') as HTMLInputElement).value = 'Alex';
  (field('safety.emergencyEmails') as HTMLTextAreaElement).value = 'family@example.com';
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  vi.clearAllMocks();
  mocks.acceptSafetyDisclaimer.mockImplementation(async (candidate) => saveSafetySettings({
    ...candidate,
    disclaimerAccepted: true,
    disclaimerAcceptedAt: Date.now()
  }));
  mocks.locateForSafety.mockResolvedValue({ lat: 30, lon: 120, timestamp: Date.now() });
  mocks.sendEmailTest.mockResolvedValue({ channel: 'email', ok: true, detail: 'draft-opened' });
  mocks.sendWebhookTest.mockResolvedValue({ channel: 'local-id', ok: true, detail: 'ok' });
  mocks.sendSafetyNow.mockResolvedValue(undefined);
});

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('safety settings card', () => {
  it('saves credentials only under the independent safety storage key', () => {
    mount();
    fillRequired();
    button('safety.save').click();

    expect(loadSafetySettings()).toMatchObject({
      enabled: false,
      senderAlias: 'Alex',
      emergencyEmails: ['family@example.com']
    });
    expect(localStorage.getItem('localtrace.settings.v1')).toBeNull();
  });

  it('asks for disclaimer acceptance before enabling a valid configuration', async () => {
    mount();
    fillRequired();
    const enabled = document.querySelector<HTMLInputElement>('input[aria-label="safety.enable"]')!;
    enabled.checked = true;
    enabled.dispatchEvent(new Event('change'));

    await vi.waitFor(() => expect(mocks.acceptSafetyDisclaimer).toHaveBeenCalledTimes(1));
    expect(mocks.acceptSafetyDisclaimer).toHaveBeenCalledWith(expect.objectContaining({
      enabled: true,
      disclaimerAccepted: false,
      senderAlias: 'Alex'
    }));
    expect(loadSafetySettings().enabled).toBe(true);
    expect(document.querySelector('.safety-state')?.textContent).toBe('safety.enabled');
  });

  it('keeps safety disabled when the disclaimer is dismissed', async () => {
    mocks.acceptSafetyDisclaimer.mockResolvedValue(null);
    mount();
    fillRequired();
    const enabled = document.querySelector<HTMLInputElement>('input[aria-label="safety.enable"]')!;
    enabled.checked = true;
    enabled.dispatchEvent(new Event('change'));

    await vi.waitFor(() => expect(enabled.disabled).toBe(false));
    expect(loadSafetySettings().enabled).toBe(false);
    expect(enabled.checked).toBe(false);
  });

  it('blocks enabling incomplete settings before showing the disclaimer', async () => {
    mount();
    const enabled = document.querySelector<HTMLInputElement>('input[aria-label="safety.enable"]')!;
    enabled.checked = true;
    enabled.dispatchEvent(new Event('change'));

    await vi.waitFor(() => expect(enabled.disabled).toBe(false));
    expect(mocks.acceptSafetyDisclaimer).not.toHaveBeenCalled();
    expect(document.querySelector('.safety-validation')?.textContent).toContain('safety.errAlias');
    expect(document.querySelector('.safety-validation')?.textContent).toContain('safety.errChannels');
    expect(loadSafetySettings().enabled).toBe(false);
  });

  it('accepts a direct Feishu webhook without channel relay settings', () => {
    saveSafetySettings({
      ...defaultSafetySettings(), enabled: true, disclaimerAccepted: true,
      senderAlias: 'Alex', emergencyEmails: ['family@example.com']
    });
    mount();
    const platform = document.querySelector<HTMLSelectElement>('select[aria-label="safety.addWebhook"]')!;
    platform.value = 'feishu';
    button('safety.addWebhook').click();
    const webhook = document.querySelector<HTMLElement>('.safety-webhook')!;
    (fieldIn(webhook, 'safety.webhookUrl') as HTMLInputElement).value = 'https://open.feishu.cn/open-apis/bot/v2/hook/test';
    fieldIn(webhook, 'safety.webhookUrl').dispatchEvent(new Event('input'));
    button('safety.save').click();

    expect(document.querySelector('.safety-validation')?.textContent).not.toContain('safety.errRelay');
    expect(document.querySelector('.safety-validation')?.textContent).not.toContain('safety.failed');
  });

  it('starts configured webhooks collapsed and opens them on summary click', () => {
    const webhook = { ...createWebhook('wecom'), url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test' };
    saveSafetySettings({ ...defaultSafetySettings(), webhooks: [webhook] });
    mount();
    const configured = document.querySelector<HTMLDetailsElement>('.safety-webhook')!;
    expect(configured.open).toBe(false);
    expect(configured.querySelector(':scope > summary .settings-chevron')).not.toBeNull();
    configured.querySelector<HTMLElement>(':scope > summary')!.click();
    expect(configured.open).toBe(true);
  });

  it('adds, tests and removes a webhook without exposing its URL in status text', async () => {
    saveSafetySettings({ ...defaultSafetySettings(), disclaimerAccepted: true });
    mount();
    const platform = document.querySelector<HTMLSelectElement>('select[aria-label="safety.addWebhook"]')!;
    platform.value = 'feishu';
    button('safety.addWebhook').click();
    const webhook = document.querySelector<HTMLElement>('.safety-webhook')!;
    (fieldIn(webhook, 'safety.webhookUrl') as HTMLInputElement).value = 'https://hooks.example.com/secret-token';
    fieldIn(webhook, 'safety.webhookUrl').dispatchEvent(new Event('input'));
    buttonIn(webhook, 'safety.webhookTest').click();

    await vi.waitFor(() => expect(mocks.sendWebhookTest).toHaveBeenCalledTimes(1));
    expect(mocks.sendWebhookTest.mock.calls[0][0].relayProxyUrl).toBe('');
    expect(mocks.sendWebhookTest.mock.calls[0][1].url).toContain('secret-token');
    expect(mocks.sendWebhookTest.mock.calls[0][1]).not.toHaveProperty('relayProxyUrl');
    expect(webhook.querySelector('.safety-webhook-status')?.textContent).toBe('safety.webhookTestOk');
    expect(document.body.textContent).not.toContain('secret-token');

    buttonIn(webhook, 'safety.removeWebhook').click();
    expect(document.querySelector('.safety-webhook')).toBeNull();
  });

  it('saves each webhook independently without persisting sibling or email edits', () => {
    saveSafetySettings({ ...defaultSafetySettings(), disclaimerAccepted: true });
    mount();
    button('safety.addWebhook').click();
    button('safety.addWebhook').click();
    const webhooks = [...document.querySelectorAll<HTMLElement>('.safety-webhook')];
    (field('safety.emergencyEmails') as HTMLTextAreaElement).value = 'unsaved@example.com';
    (fieldIn(webhooks[0], 'safety.webhookUrl') as HTMLInputElement).value = 'https://hooks.example.test/first';
    fieldIn(webhooks[0], 'safety.webhookUrl').dispatchEvent(new Event('input'));
    (fieldIn(webhooks[1], 'safety.webhookUrl') as HTMLInputElement).value = 'https://hooks.example.test/second';
    fieldIn(webhooks[1], 'safety.webhookUrl').dispatchEvent(new Event('input'));
    buttonIn(webhooks[0], 'safety.channelSave').click();

    expect(loadSafetySettings().emergencyEmails).toEqual([]);
    expect(loadSafetySettings().webhooks).toHaveLength(1);
    expect(loadSafetySettings().webhooks[0].url).toBe('https://hooks.example.test/first');
    expect(webhooks[0].querySelector('.safety-webhook-status')?.textContent).toBe('safety.channelSaved');

    buttonIn(webhooks[1], 'safety.channelSave').click();
    expect(loadSafetySettings().webhooks).toHaveLength(2);
    expect(loadSafetySettings().webhooks[1].url).toBe('https://hooks.example.test/second');
    expect(loadSafetySettings().emergencyEmails).toEqual([]);
  });

  it('tests and saves the email channel independently', async () => {
    saveSafetySettings({ ...defaultSafetySettings(), disclaimerAccepted: true });
    mount();
    (field('safety.emergencyEmails') as HTMLTextAreaElement).value = 'family@example.com';
    (field('safety.relayProxyUrl') as HTMLInputElement).value = 'https://email-relay.example.com';
    button('safety.emailTest').click();
    await vi.waitFor(() => expect(mocks.sendEmailTest).toHaveBeenCalledTimes(1));
    expect(mocks.sendEmailTest.mock.calls[0][0]).toMatchObject({
      emailEnabled: true,
      emailProvider: 'custom',
      emergencyEmails: ['family@example.com'],
      relayProxyUrl: 'https://email-relay.example.com'
    });
    button('safety.channelSave').click();
    expect(loadSafetySettings()).toMatchObject({
      emailEnabled: true,
      emailProvider: 'custom',
      emergencyEmails: ['family@example.com'],
      relayProxyUrl: 'https://email-relay.example.com',
      webhooks: []
    });
    expect(document.querySelector('.safety-channel-section .safety-webhook-status')?.textContent).toBe('safety.channelSaved');
  });

  it('offers provider presets and tutorials while keeping authorization codes separate from relay tokens', () => {
    saveSafetySettings({ ...defaultSafetySettings(), disclaimerAccepted: true });
    mount();
    const mode = field('safety.emailMode') as HTMLSelectElement;
    mode.value = 'relay';
    mode.dispatchEvent(new Event('change'));
    expect(document.querySelector('.safety-email-relay')).not.toHaveProperty('hidden', true);
    const provider = field('safety.emailProvider') as HTMLSelectElement;
    expect([...provider.options].map((option) => option.value)).toEqual([
      'custom', 'qq', 'netease163', 'netease126', 'gmail', 'outlook', 'yahoo', 'icloud', 'sina'
    ]);
    provider.value = 'qq';
    provider.dispatchEvent(new Event('change'));
    expect(field('safety.smtpHost')).toHaveProperty('value', 'smtp.qq.com');
    expect(field('safety.smtpPort')).toHaveProperty('value', '465');
    expect(field('safety.smtpSecurity')).toHaveProperty('value', 'ssl');
    expect(document.querySelector('.safety-email-tutorial-body')?.textContent).toContain('safety.emailProviders.qq.tutorial');
    expect(document.querySelector('.safety-email-tutorial summary .settings-chevron')).not.toBeNull();
    expect(field('safety.smtpPassword').getAttribute('type')).toBe('password');

    (field('safety.emergencyEmails') as HTMLTextAreaElement).value = 'family@example.com';
    (field('safety.relayProxyUrl') as HTMLInputElement).value = 'https://relay.example.com';
    (field('safety.relayToken') as HTMLInputElement).value = 'relay-token';
    (field('safety.smtpUsername') as HTMLInputElement).value = 'alerts@qq.com';
    (field('safety.smtpPassword') as HTMLInputElement).value = '  smtp-authorization-code  ';
    (field('safety.smtpFrom') as HTMLInputElement).value = 'alerts@qq.com';
    const security = field('safety.smtpSecurity') as HTMLSelectElement;
    security.value = 'starttls';
    security.dispatchEvent(new Event('change'));
    expect(field('safety.smtpPort')).toHaveProperty('value', '587');
    button('safety.channelSave').click();

    expect(loadSafetySettings()).toMatchObject({
      emailMode: 'relay', emailProvider: 'qq', relayToken: 'relay-token', smtpHost: 'smtp.qq.com', smtpPort: 587,
      smtpSecurity: 'starttls', smtpUsername: 'alerts@qq.com',
      smtpPassword: '  smtp-authorization-code  ', smtpFrom: 'alerts@qq.com'
    });
    expect(document.body.textContent).not.toContain('smtp-authorization-code');
    expect(document.body.textContent).not.toContain('relay-token');
    document.body.innerHTML = '';
    mount();
    expect(field('safety.smtpPassword')).toHaveProperty('value', '  smtp-authorization-code  ');
  });

  it('configures and persists TG credentials, topic and native location without displaying the token', async () => {
    saveSafetySettings({ ...defaultSafetySettings(), disclaimerAccepted: true });
    mount();
    expect(document.body.textContent?.match(/safety\.telegramHint/g)).toHaveLength(1);
    button('safety.addTelegram').click();
    const telegram = document.querySelector<HTMLElement>('.safety-telegram')!;
    expect(document.body.textContent?.match(/safety\.telegramHint/g)).toHaveLength(1);

    expect(fieldIn(telegram, 'safety.webhookName')).toHaveProperty('value', 'TG');
    (fieldIn(telegram, 'safety.tgApiBase') as HTMLInputElement).value = 'https://tg-proxy.example.com';
    (fieldIn(telegram, 'safety.tgBotToken') as HTMLInputElement).value = '123456:abcdefghijklmnopqrstuvwxyz123456';
    (fieldIn(telegram, 'safety.tgChatId') as HTMLInputElement).value = '-1001234567890';
    (fieldIn(telegram, 'safety.tgMessageThreadId') as HTMLInputElement).value = '42';
    for (const label of ['safety.tgApiBase', 'safety.tgBotToken', 'safety.tgChatId', 'safety.tgMessageThreadId']) {
      fieldIn(telegram, label).dispatchEvent(new Event('input'));
    }
    const nativeLocation = telegram.querySelector<HTMLInputElement>('input[aria-label="safety.tgNativeLocation"]')!;
    expect(nativeLocation.checked).toBe(true);
    nativeLocation.checked = false;
    nativeLocation.dispatchEvent(new Event('change'));
    expect(telegram.textContent).toContain('safety.tgSetupHint');
    buttonIn(telegram, 'safety.channelSave').click();

    expect(loadSafetySettings().webhooks[0]).toMatchObject({
      name: 'TG',
      platform: 'telegram',
      url: 'https://tg-proxy.example.com',
      botToken: '123456:abcdefghijklmnopqrstuvwxyz123456',
      chatId: '-1001234567890',
      messageThreadId: 42,
      sendNativeLocation: false
    });
    expect(document.body.textContent).not.toContain('abcdefghijklmnopqrstuvwxyz123456');
    buttonIn(telegram, 'safety.telegramTest').click();
    await vi.waitFor(() => expect(mocks.sendWebhookTest).toHaveBeenCalledTimes(1));
    expect(mocks.sendWebhookTest.mock.calls[0][1]).toMatchObject({ chatId: '-1001234567890', messageThreadId: 42 });
    expect(telegram.querySelector('.safety-webhook-status')?.textContent).toBe('safety.telegramTestOk');
  });

  it('offers five-minute and custom automatic intervals plus recurring battery reports', () => {
    saveSafetySettings({ ...defaultSafetySettings(), disclaimerAccepted: true });
    mount();
    const interval = field('safety.autoCheckIn') as HTMLSelectElement;
    expect([...interval.options].map((option) => option.value)).toEqual(['0', '5', '15', '30', '60', 'custom']);
    interval.value = 'custom';
    interval.dispatchEvent(new Event('change'));
    const custom = field('safety.customInterval') as HTMLInputElement;
    expect(custom.closest<HTMLElement>('.field')?.hidden).toBe(false);
    custom.value = '17';
    custom.dispatchEvent(new Event('input'));
    const battery = field('safety.lowBattery') as HTMLSelectElement;
    expect([...battery.options].map((option) => option.value)).toEqual(['0', '5']);
    expect(battery.options[1].textContent).toBe('safety.lowBatteryEvery');
    battery.value = '5';
    battery.dispatchEvent(new Event('change'));
    button('safety.save').click();

    expect(loadSafetySettings()).toMatchObject({ autoCheckInIntervalMin: 17, lowBatteryStepPercent: 5 });
    expect(document.querySelector('#safety-settings > summary .settings-chevron')).not.toBeNull();
    const labels = [...document.querySelectorAll('#safety-settings .settings-subhead:not(.safety-channel-subhead)')].map((node) => node.textContent);
    expect(labels).toEqual(['safety.profile', 'safety.automation', 'safety.channels']);
  });

  it.each([true, false])('rejects a blank custom interval without disabling the saved schedule (enabled: %s)', (enabled) => {
    saveSafetySettings({
      ...defaultSafetySettings(),
      enabled,
      disclaimerAccepted: true,
      senderAlias: 'Alex',
      emergencyEmails: ['family@example.com'],
      autoCheckInIntervalMin: 17
    });
    mount();
    const interval = field('safety.autoCheckIn') as HTMLSelectElement;
    interval.value = 'custom';
    interval.dispatchEvent(new Event('change'));
    (field('safety.customInterval') as HTMLInputElement).value = '';
    button('safety.save').click();

    expect(document.querySelector('.safety-validation')).toHaveProperty('hidden', false);
    expect(document.querySelector('.safety-validation')?.textContent).toContain('safety.errInterval');
    expect(loadSafetySettings().autoCheckInIntervalMin).toBe(17);
  });

  it('rejects a blank custom interval when toggling Safety off', () => {
    saveSafetySettings({
      ...defaultSafetySettings(),
      enabled: true,
      disclaimerAccepted: true,
      senderAlias: 'Alex',
      emergencyEmails: ['family@example.com'],
      autoCheckInIntervalMin: 17
    });
    mount();
    const interval = field('safety.autoCheckIn') as HTMLSelectElement;
    interval.value = 'custom';
    interval.dispatchEvent(new Event('change'));
    (field('safety.customInterval') as HTMLInputElement).value = '';
    const enabled = document.querySelector<HTMLInputElement>('input[aria-label="safety.enable"]')!;
    expect(enabled).toBeTruthy();
    enabled.checked = false;
    enabled.dispatchEvent(new Event('change'));

    expect(document.querySelector('.safety-validation')).toHaveProperty('hidden', false);
    expect(document.querySelector('.safety-validation')?.textContent).toContain('safety.errInterval');
    expect(loadSafetySettings()).toMatchObject({ enabled: true, autoCheckInIntervalMin: 17 });
    expect(enabled.checked).toBe(true);
  });

  it('persists current fields before sending a check-in test', async () => {
    saveSafetySettings({
      ...defaultSafetySettings(),
      enabled: true,
      disclaimerAccepted: true,
      senderAlias: 'Alex',
      emergencyEmails: ['family@example.com']
    });
    mount();
    (field('safety.senderAlias') as HTMLInputElement).value = 'Trail team';
    button('safety.testSend').click();

    await vi.waitFor(() => expect(mocks.sendSafetyNow).toHaveBeenCalledWith('test'));
    expect(loadSafetySettings().senderAlias).toBe('Trail team');
  });
});
