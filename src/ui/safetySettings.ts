import { currentLang, t } from '../core/i18n';
import { sendEmailTest, sendWebhookTest } from '../core/notifier';
import {
  EMAIL_PROVIDER_IDS,
  EMAIL_PROVIDER_PRESETS,
  LOW_BATTERY_THRESHOLDS,
  WEBHOOK_PLATFORMS,
  createWebhook,
  loadSafetySettings,
  normalizePhone,
  parseEmails,
  saveSafetySettings,
  validateEmailChannel,
  validateSafetySettings,
  validateWebhookChannel,
  type EmailProviderId,
  type SafetySettings,
  type WebhookConfig,
  type WebhookPlatform
} from '../core/safety';
import { acceptSafetyDisclaimer, locateForSafety, sendSafetyNow } from './safety';
import { el, icon, toast } from './helpers';

const GENERIC_PLATFORMS = WEBHOOK_PLATFORMS.filter((platform) => platform !== 'telegram');
let fieldSequence = 0;

function field(label: string, hint: string, input: HTMLElement) {
  const id = `safety-field-${++fieldSequence}`;
  const hintId = `${id}-hint`;
  input.id = id;
  if (hint) input.setAttribute('aria-describedby', hintId);
  return el('div', { class: 'field' },
    el('label', { for: id }, label),
    input,
    hint ? el('div', { class: 'hint', id: hintId }, hint) : null);
}

function select(value: string, options: Array<[string, string]>, label: string) {
  const node = el('select', { 'aria-label': label });
  for (const [optionValue, text] of options) {
    node.append(el('option', { value: optionValue }, text));
  }
  node.value = value;
  return node;
}

function switchRow(label: string, hint: string, input: HTMLInputElement) {
  return el('div', { class: 'setting-row' },
    el('div', { class: 'txt' }, el('div', { class: 't' }, label), hint ? el('div', { class: 'd' }, hint) : null),
    el('label', { class: 'switch' }, input, el('span', { class: 'slider' })));
}

function validationText(code: string): string {
  if (code === 'disclaimer') return t('safety.errDisclaimer');
  if (code === 'senderAlias') return t('safety.errAlias');
  if (code === 'channels') return t('safety.errChannels');
  if (code === 'email' || code.startsWith('email:') || code === 'email-required') return t('safety.errEmail');
  if (code === 'emergencyPhone') return t('safety.errPhone');
  if (code === 'autoCheckInIntervalMin') return t('safety.errInterval');
  if (code === 'relayProxyUrl' || code.endsWith(':relayProxyUrl')) return t('safety.errRelay');
  if (code === 'smtpHost') return t('safety.errSmtpHost');
  if (code === 'smtpPort') return t('safety.errSmtpPort');
  if (code === 'smtpSecurity') return t('safety.errSmtpSecurity');
  if (code === 'smtpUsername') return t('safety.errSmtpUsername');
  if (code === 'smtpPassword') return t('safety.errSmtpPassword');
  if (code === 'smtpFrom') return t('safety.errSmtpFrom');
  if (code.endsWith(':tg-token')) return t('safety.errTgToken');
  if (code.endsWith(':tg-chat-id')) return t('safety.errTgChatId');
  if (code.endsWith(':tg-thread')) return t('safety.errTgThread');
  if (code.endsWith(':tg-api-base')) return t('safety.errTgApiBase');
  if (code.endsWith(':template')) return t('safety.errTemplate');
  if (code.endsWith(':url')) return t('safety.errWebhookUrl');
  return t('safety.failed');
}

export function createSafetySettingsCard() {
  let draft = loadSafetySettings();
  const details = el('details', { class: 'settings-collapse safety-settings', id: 'safety-settings' },
    el('summary', {},
      el('span', { class: 'settings-chevron' }, icon('chevronRight', 14)),
      icon('shield', 14), t('settings.safetyCard'), el('span', { class: 'safety-state' })));
  const body = el('div', { class: 'settings-collapse-body safety-settings-body' });
  details.append(body);
  const state = details.querySelector('.safety-state') as HTMLElement;
  const errors = el('div', { class: 'safety-validation', role: 'alert', hidden: true });
  const enabled = el('input', { type: 'checkbox', 'aria-label': t('safety.enable') });
  const senderAlias = el('input', { type: 'text', maxlength: '80', autocomplete: 'nickname' });
  const emails = el('textarea', { rows: '2', spellcheck: 'false', placeholder: 'name@example.com' });
  const emailEnabled = el('input', { type: 'checkbox', 'aria-label': t('safety.emailEnabled') });
  const emailStatus = el('div', { class: 'small muted safety-webhook-status', role: 'status' });
  const emailSave = el('button', { class: 'btn sm', type: 'button' }, icon('check', 14), t('safety.channelSave'));
  const emailTest = el('button', { class: 'btn sm', type: 'button' }, icon('send', 14), t('safety.emailTest'));
  const phone = el('input', { type: 'tel', inputmode: 'tel', autocomplete: 'off' });
  const navMap = select('all', [
    ['all', t('safety.navAll')], ['amap', t('safety.navAmap')],
    ['google', t('safety.navGoogle')], ['apple', t('safety.navApple')], ['baidu', t('safety.navBaidu')]
  ], t('safety.preferredNavMap'));
  const emailMode = select('mailto', [
    ['mailto', t('safety.emailMailto')], ['relay', t('safety.emailRelay')]
  ], t('safety.emailMode'));
  const emailProvider = select('custom', EMAIL_PROVIDER_IDS.map((provider) => [provider, t(`safety.emailProviders.${provider}.name`)]), t('safety.emailProvider'));
  const emailTutorialBody = el('div', { class: 'safety-email-tutorial-body' });
  const emailTutorial = el('details', { class: 'safety-email-tutorial' },
    el('summary', {}, el('span', { class: 'settings-chevron' }, icon('chevronRight', 14)), t('safety.emailTutorial')),
    emailTutorialBody);
  const relayUrl = el('input', { type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://relay.example.com' });
  const relayToken = el('input', { type: 'password', autocomplete: 'new-password', spellcheck: 'false' });
  const smtpHost = el('input', { type: 'text', maxlength: '253', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'smtp.example.com' });
  const smtpPort = el('input', { type: 'number', min: '1', max: '65535', step: '1', inputmode: 'numeric' });
  const smtpSecurity = select('ssl', [
    ['ssl', t('safety.smtpSsl')], ['starttls', t('safety.smtpStarttls')]
  ], t('safety.smtpSecurity'));
  const smtpUsername = el('input', { type: 'text', maxlength: '254', inputmode: 'email', autocomplete: 'username', spellcheck: 'false', placeholder: 'name@example.com' });
  const smtpPassword = el('input', { type: 'password', maxlength: '1024', autocomplete: 'new-password', spellcheck: 'false' });
  const smtpFrom = el('input', { type: 'email', maxlength: '254', autocomplete: 'email', spellcheck: 'false', placeholder: 'name@example.com' });
  const smtpSection = el('section', { class: 'safety-smtp-section' },
    el('div', { class: 'small faint' }, t('safety.smtpTransportHint')),
    field(t('safety.smtpHost'), t('safety.smtpHostHint'), smtpHost),
    el('div', { class: 'safety-smtp-row' },
      field(t('safety.smtpPort'), t('safety.smtpPortHint'), smtpPort),
      field(t('safety.smtpSecurity'), t('safety.smtpSecurityHint'), smtpSecurity)),
    field(t('safety.smtpUsername'), t('safety.smtpUsernameHint'), smtpUsername),
    field(t('safety.smtpPassword'), t('safety.smtpPasswordHint'), smtpPassword),
    field(t('safety.smtpFrom'), t('safety.smtpFromHint'), smtpFrom));
  const emailRelaySection = el('section', { class: 'safety-email-relay' },
    el('div', { class: 'small faint' }, t('safety.emailRelayHint')),
    field(t('safety.emailProvider'), t('safety.emailProviderHint'), emailProvider),
    emailTutorial,
    field(t('safety.relayProxyUrl'), t('safety.relayProxyHint'), relayUrl),
    field(t('safety.relayToken'), t('safety.relayTokenHint'), relayToken),
    smtpSection);
  function renderProviderGuidance(applyPreset: boolean) {
    const provider = emailProvider.value as EmailProviderId;
    emailTutorialBody.textContent = t(`safety.emailProviders.${provider}.tutorial`);
    smtpHost.placeholder = t(`safety.emailProviders.${provider}.host`);
    smtpUsername.placeholder = t(`safety.emailProviders.${provider}.username`);
    smtpFrom.placeholder = smtpUsername.placeholder;
    if (!applyPreset || provider === 'custom') return;
    const preset = EMAIL_PROVIDER_PRESETS[provider];
    smtpHost.value = preset.host;
    smtpPort.value = String(preset.port);
    smtpSecurity.value = preset.security;
    emailStatus.textContent = '';
  }
  emailProvider.addEventListener('change', () => renderProviderGuidance(true));
  smtpSecurity.onchange = () => { smtpPort.value = smtpSecurity.value === 'ssl' ? '465' : '587'; };
  const autoInterval = select('0', [
    ['0', t('safety.intervalOff')], ['5', t('safety.interval5')],
    ['15', t('safety.interval15')], ['30', t('safety.interval30')],
    ['60', t('safety.interval60')], ['custom', t('safety.intervalCustom')]
  ], t('safety.autoCheckIn'));
  const customInterval = el('input', { type: 'number', min: '5', max: '1440', step: '1', inputmode: 'numeric', value: '5' });
  const customIntervalField = field(t('safety.customInterval'), t('safety.customIntervalHint'), customInterval);
  customIntervalField.hidden = true;
  autoInterval.addEventListener('change', () => { customIntervalField.hidden = autoInterval.value !== 'custom'; });
  const lowBattery = select('0', [
    ['0', t('safety.lowBatteryOff')],
    ...LOW_BATTERY_THRESHOLDS.filter((value) => value > 0).map((value): [string, string] => [String(value), t('safety.lowBatteryPercent', { value })])
  ], t('safety.lowBattery'));
  const feedback = el('input', { type: 'checkbox', 'aria-label': t('safety.sosFeedback') });
  const webhookList = el('div', { class: 'safety-webhook-list' });
  const telegramList = el('div', { class: 'safety-webhook-list' });
  const newPlatform = select('ntfy', GENERIC_PLATFORMS.map((platform) => [platform, t(`safety.platforms.${platform}`)]), t('safety.addWebhook'));
  const addWebhook = el('button', { class: 'btn sm', type: 'button' }, icon('plus', 14), t('safety.addWebhook'));
  const addTelegram = el('button', { class: 'btn sm', type: 'button' }, icon('plus', 14), t('safety.addTelegram'));
  const save = el('button', { class: 'btn primary', type: 'button' }, icon('check', 15), t('safety.save'));
  const testSend = el('button', { class: 'btn', type: 'button' }, icon('send', 15), t('safety.testSend'));

  function syncState() {
    state.textContent = draft.enabled ? t('safety.enabled') : t('safety.disabled');
    state.classList.toggle('on', draft.enabled);
    enabled.checked = draft.enabled;
    testSend.disabled = !draft.enabled || !draft.disclaimerAccepted;
  }

  function showErrors(codes: string[]) {
    errors.innerHTML = '';
    errors.hidden = !codes.length;
    if (codes.length) errors.append(el('ul', {}, codes.map((code) => el('li', {}, validationText(code)))));
  }

  function normalizeDraft(): SafetySettings {
    return {
      ...draft,
      senderAlias: senderAlias.value.trim(),
      emergencyEmails: parseEmails(emails.value),
      emergencyPhone: normalizePhone(phone.value),
      preferredNavMap: navMap.value as SafetySettings['preferredNavMap'],
      emailEnabled: emailEnabled.checked,
      emailMode: emailMode.value as SafetySettings['emailMode'],
      emailProvider: emailProvider.value as SafetySettings['emailProvider'],
      relayProxyUrl: relayUrl.value.trim(),
      relayToken: relayToken.value.trim(),
      smtpHost: smtpHost.value.trim(),
      smtpPort: Number(smtpPort.value),
      smtpSecurity: smtpSecurity.value as SafetySettings['smtpSecurity'],
      smtpUsername: smtpUsername.value.trim(),
      smtpPassword: smtpPassword.value,
      smtpFrom: smtpFrom.value.trim(),
      autoCheckInIntervalMin: autoInterval.value === 'custom'
        ? customInterval.value.trim() ? Number(customInterval.value) : Number.NaN
        : Number(autoInterval.value),
      lowBatteryThreshold: Number(lowBattery.value),
      sosFeedback: feedback.checked
    };
  }

  function persist(): boolean {
    const candidate = normalizeDraft();
    const codes = validateSafetySettings(candidate);
    showErrors(codes);
    if (codes.length) return false;
    draft = saveSafetySettings(candidate);
    fillForm();
    renderChannels();
    syncState();
    toast(t('safety.saved'), 'ok', 1800);
    return true;
  }

  function persistEmail() {
    const candidate = normalizeDraft();
    const codes = validateEmailChannel(candidate);
    emailStatus.textContent = codes.map(validationText).join(' · ');
    if (codes.length) {
      toast(t('safety.failed'), 'warn');
      return;
    }
    const stored = loadSafetySettings();
    const saved = saveSafetySettings({
      ...stored,
      emailEnabled: candidate.emailEnabled,
      emergencyEmails: candidate.emergencyEmails,
      emailMode: candidate.emailMode,
      emailProvider: candidate.emailProvider,
      relayProxyUrl: candidate.relayProxyUrl,
      relayToken: candidate.relayToken,
      smtpHost: candidate.smtpHost,
      smtpPort: candidate.smtpPort,
      smtpSecurity: candidate.smtpSecurity,
      smtpUsername: candidate.smtpUsername,
      smtpPassword: candidate.smtpPassword,
      smtpFrom: candidate.smtpFrom
    });
    draft = {
      ...draft,
      emailEnabled: saved.emailEnabled,
      emergencyEmails: saved.emergencyEmails,
      emailMode: saved.emailMode,
      emailProvider: saved.emailProvider,
      relayProxyUrl: saved.relayProxyUrl,
      relayToken: saved.relayToken,
      smtpHost: saved.smtpHost,
      smtpPort: saved.smtpPort,
      smtpSecurity: saved.smtpSecurity,
      smtpUsername: saved.smtpUsername,
      smtpPassword: saved.smtpPassword,
      smtpFrom: saved.smtpFrom
    };
    emailStatus.textContent = t('safety.channelSaved');
    toast(t('safety.saved'), 'ok', 1800);
  }

  function persistChannel(webhook: WebhookConfig, status: HTMLElement) {
    const codes = validateWebhookChannel(webhook);
    status.textContent = codes.map(validationText).join(' · ');
    if (codes.length) {
      toast(t('safety.failed'), 'warn');
      return;
    }
    const stored = loadSafetySettings();
    const exists = stored.webhooks.some((item) => item.id === webhook.id);
    const saved = saveSafetySettings({
      ...stored,
      webhooks: exists
        ? stored.webhooks.map((item) => item.id === webhook.id ? webhook : item)
        : [...stored.webhooks, webhook]
    });
    const savedChannel = saved.webhooks.find((item) => item.id === webhook.id);
    if (savedChannel) Object.assign(webhook, savedChannel);
    status.textContent = t('safety.channelSaved');
    toast(t('safety.saved'), 'ok', 1800);
  }

  async function testEmail() {
    if (!draft.disclaimerAccepted) {
      emailStatus.textContent = t('safety.errDisclaimer');
      toast(t('safety.errDisclaimer'), 'warn');
      return;
    }
    emailTest.disabled = true;
    emailStatus.textContent = t('safety.emailTesting');
    try {
      const position = await locateForSafety();
      if (!position) {
        emailStatus.textContent = t('safety.noLocation');
        return;
      }
      const result = await sendEmailTest(normalizeDraft(), position, currentLang());
      emailStatus.textContent = t(result.ok ? 'safety.emailTestOk' : 'safety.emailTestFail');
      toast(emailStatus.textContent, result.ok ? 'ok' : 'err');
    } finally {
      emailTest.disabled = false;
    }
  }

  async function testChannel(webhook: WebhookConfig, status: HTMLElement, button: HTMLButtonElement) {
    if (!draft.disclaimerAccepted) {
      status.textContent = t('safety.errDisclaimer');
      toast(t('safety.errDisclaimer'), 'warn');
      return;
    }
    button.disabled = true;
    status.textContent = t('safety.webhookTesting');
    try {
      const position = await locateForSafety();
      if (!position) {
        status.textContent = t('safety.noLocation');
        return;
      }
      const result = await sendWebhookTest(normalizeDraft(), webhook, position, currentLang());
      const telegram = webhook.platform === 'telegram';
      status.textContent = t(result.ok
        ? telegram ? 'safety.telegramTestOk' : 'safety.webhookTestOk'
        : telegram ? 'safety.telegramTestFail' : 'safety.webhookTestFail');
      toast(status.textContent, result.ok ? 'ok' : 'err');
    } finally {
      button.disabled = false;
    }
  }

  function fillForm() {
    enabled.checked = draft.enabled;
    senderAlias.value = draft.senderAlias;
    emails.value = draft.emergencyEmails.join('\n');
    emailEnabled.checked = draft.emailEnabled;
    phone.value = draft.emergencyPhone;
    navMap.value = draft.preferredNavMap;
    emailMode.value = draft.emailMode;
    emailProvider.value = draft.emailProvider;
    renderProviderGuidance(false);
    relayUrl.value = draft.relayProxyUrl;
    relayToken.value = draft.relayToken;
    smtpHost.value = draft.smtpHost;
    smtpPort.value = String(draft.smtpPort);
    smtpSecurity.value = draft.smtpSecurity;
    smtpUsername.value = draft.smtpUsername;
    smtpPassword.value = draft.smtpPassword;
    smtpFrom.value = draft.smtpFrom;
    emailRelaySection.hidden = draft.emailMode !== 'relay';
    const standardInterval = [0, 5, 15, 30, 60].includes(draft.autoCheckInIntervalMin);
    autoInterval.value = standardInterval ? String(draft.autoCheckInIntervalMin) : 'custom';
    customInterval.value = standardInterval ? '5' : String(draft.autoCheckInIntervalMin);
    customIntervalField.hidden = standardInterval;
    lowBattery.value = String(draft.lowBatteryThreshold);
    feedback.checked = draft.sosFeedback;
  }

  function renderChannel(webhook: WebhookConfig) {
    const telegram = webhook.platform === 'telegram';
    const platformName = t(`safety.platforms.${webhook.platform}`);
    const item = el('details', { class: `safety-webhook${telegram ? ' safety-telegram' : ''}` },
      el('summary', {},
        el('span', { class: 'settings-chevron' }, icon('chevronRight', 14)),
        icon(telegram ? 'chat' : 'send', 14),
        el('span', { class: 'grow' }, webhook.name || platformName),
        el('span', { class: 'small muted' }, platformName)));
    const content = el('div', { class: 'safety-webhook-fields' });
    const active = el('input', { type: 'checkbox', checked: webhook.enabled, 'aria-label': t(telegram ? 'safety.telegramEnabled' : 'safety.webhookEnabled') });
    const name = el('input', { type: 'text', maxlength: '80', value: webhook.name });
    const url = el('input', { type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', value: webhook.url });
    const botToken = el('input', { type: 'password', maxlength: '128', autocomplete: 'new-password', spellcheck: 'false', value: webhook.botToken || '' });
    const chatId = el('input', { type: 'text', maxlength: '64', inputmode: 'text', autocomplete: 'off', spellcheck: 'false', value: webhook.chatId || '', placeholder: '-1001234567890' });
    const messageThreadId = el('input', { type: 'number', min: '1', max: '2147483647', step: '1', inputmode: 'numeric', value: webhook.messageThreadId?.toString() || '' });
    const nativeLocation = el('input', { type: 'checkbox', checked: webhook.sendNativeLocation !== false, 'aria-label': t('safety.tgNativeLocation') });
    const secret = el('input', { type: 'password', autocomplete: 'new-password', spellcheck: 'false', value: webhook.secret || '' });
    const keyword = el('input', { type: 'text', maxlength: '120', autocomplete: 'off', value: webhook.keyword || '' });
    const template = el('textarea', { rows: '4', spellcheck: 'false', value: webhook.customTemplate || '', placeholder: '{"title":"{{title}}","text":"{{text}}"}' });
    const status = el('div', { class: 'small muted safety-webhook-status', role: 'status' });
    const channelSave = el('button', { class: 'btn sm', type: 'button' }, icon('check', 14), t('safety.channelSave'));
    const test = el('button', { class: 'btn sm', type: 'button' }, icon('send', 14), t(telegram ? 'safety.telegramTest' : 'safety.webhookTest'));
    const remove = el('button', { class: 'btn sm ghost', type: 'button' }, icon('trash', 14), t('safety.removeWebhook'));
    active.onchange = () => { webhook.enabled = active.checked; status.textContent = ''; };
    name.oninput = () => {
      webhook.name = name.value;
      item.querySelector('summary .grow')!.textContent = name.value.trim() || platformName;
      status.textContent = '';
    };
    url.oninput = () => { webhook.url = url.value; status.textContent = ''; };
    botToken.oninput = () => { webhook.botToken = botToken.value; status.textContent = ''; };
    chatId.oninput = () => { webhook.chatId = chatId.value; status.textContent = ''; };
    messageThreadId.oninput = () => { webhook.messageThreadId = messageThreadId.value ? Number(messageThreadId.value) : undefined; status.textContent = ''; };
    nativeLocation.onchange = () => { webhook.sendNativeLocation = nativeLocation.checked; status.textContent = ''; };
    secret.oninput = () => { webhook.secret = secret.value; status.textContent = ''; };
    keyword.oninput = () => { webhook.keyword = keyword.value; status.textContent = ''; };
    template.oninput = () => { webhook.customTemplate = template.value; status.textContent = ''; };
    channelSave.onclick = () => persistChannel(webhook, status);
    test.onclick = () => { void testChannel(webhook, status, test); };
    remove.onclick = () => {
      draft.webhooks = draft.webhooks.filter((item) => item.id !== webhook.id);
      const stored = loadSafetySettings();
      saveSafetySettings({ ...stored, webhooks: stored.webhooks.filter((item) => item.id !== webhook.id) });
      renderChannels();
    };
    content.append(...[
      switchRow(t(telegram ? 'safety.telegramEnabled' : 'safety.webhookEnabled'), '', active),
      field(t('safety.webhookName'), '', name),
      field(telegram ? t('safety.tgApiBase') : t('safety.webhookUrl'), telegram ? t('safety.tgApiBaseHint') : t('safety.webhookUrlHint'), url),
      telegram ? field(t('safety.tgBotToken'), t('safety.tgBotTokenHint'), botToken) : null,
      telegram ? field(t('safety.tgChatId'), t('safety.tgChatIdHint'), chatId) : null,
      telegram ? field(t('safety.tgMessageThreadId'), t('safety.tgMessageThreadIdHint'), messageThreadId) : null,
      telegram ? switchRow(t('safety.tgNativeLocation'), t('safety.tgNativeLocationHint'), nativeLocation) : null,
      telegram ? el('div', { class: 'small muted safety-tg-hint' }, t('safety.tgSetupHint')) : null,
      ['feishu', 'dingtalk'].includes(webhook.platform) ? field(t('safety.webhookSecret'), t('safety.webhookSecretHint'), secret) : null,
      webhook.platform === 'dingtalk' ? field(t('safety.webhookKeyword'), t('safety.webhookKeywordHint'), keyword) : null,
      webhook.platform === 'custom' ? field(t('safety.customTemplate'), t('safety.customTemplateHint'), template) : null,
      el('div', { class: 'row wrap', style: { marginTop: '8px' } }, channelSave, test, remove),
      status
    ].filter((node) => node !== null));
    item.append(content);
    return item;
  }

  function renderChannels() {
    for (const [list, telegram] of [[webhookList, false], [telegramList, true]] as const) {
      list.innerHTML = '';
      const channels = draft.webhooks.filter((webhook) => (webhook.platform === 'telegram') === telegram);
      if (!channels.length) {
        list.append(el('div', { class: 'small faint' }, t(telegram ? 'safety.telegramHint' : 'safety.webhooksHint')));
        continue;
      }
      for (const webhook of channels) list.append(renderChannel(webhook));
    }
  }

  function addChannel(platform: WebhookPlatform) {
    const webhook = createWebhook(platform);
    draft.webhooks.push(webhook);
    renderChannels();
    const list = platform === 'telegram' ? telegramList : webhookList;
    const last = list.lastElementChild as HTMLDetailsElement | null;
    last?.toggleAttribute('open', true);
    last?.querySelector<HTMLInputElement>('input[type="text"]')?.focus();
  }

  enabled.onchange = async () => {
    enabled.disabled = true;
    try {
      if (!enabled.checked) {
        const candidate = { ...normalizeDraft(), enabled: false };
        const codes = validateSafetySettings(candidate);
        showErrors(codes);
        if (codes.length) {
          syncState();
          return;
        }
        draft = saveSafetySettings(candidate);
        fillForm();
        renderChannels();
        syncState();
        return;
      }
      const candidate = { ...normalizeDraft(), enabled: true };
      const codes = validateSafetySettings(candidate).filter((code) => code !== 'disclaimer');
      showErrors(codes);
      if (codes.length) {
        syncState();
        return;
      }
      if (!draft.disclaimerAccepted) {
        const accepted = await acceptSafetyDisclaimer(candidate);
        if (!accepted) {
          syncState();
          return;
        }
        draft = accepted;
      } else {
        draft = saveSafetySettings(candidate);
      }
      fillForm();
      renderChannels();
      syncState();
    } finally {
      enabled.disabled = false;
    }
  };
  addWebhook.onclick = () => addChannel(newPlatform.value as WebhookPlatform);
  addTelegram.onclick = () => addChannel('telegram');
  emailSave.onclick = persistEmail;
  emailTest.onclick = () => { void testEmail(); };
  save.onclick = () => { persist(); };
  testSend.onclick = async () => {
    if (!persist()) return;
    await sendSafetyNow('test');
  };
  emailMode.addEventListener('change', () => { emailRelaySection.hidden = emailMode.value !== 'relay'; });
  for (const input of [senderAlias, emails, emailEnabled, phone, navMap, emailMode, emailProvider, relayUrl, relayToken,
    smtpHost, smtpPort, smtpSecurity, smtpUsername, smtpPassword, smtpFrom, autoInterval, customInterval, lowBattery, feedback]) {
    input.addEventListener('input', () => { errors.hidden = true; emailStatus.textContent = ''; });
  }

  body.append(
    el('div', { class: 'safety-intro' },
      switchRow(t('safety.enable'), t('safety.settingsDesc'), enabled),
      el('div', { class: 'backup-warning', style: { marginTop: '8px' } }, icon('shield', 14), t('safety.localOnly'))),
    errors,
    el('div', { class: 'settings-subhead' }, icon('shield', 15), t('safety.profile')),
    field(t('safety.senderAlias'), t('safety.senderAliasHint'), senderAlias),
    field(t('safety.emergencyPhone'), t('safety.emergencyPhoneHint'), phone),
    field(t('safety.preferredNavMap'), t('safety.coordinateHint'), navMap),
    el('div', { class: 'settings-subhead' }, icon('refresh', 15), t('safety.automation')),
    field(t('safety.autoCheckIn'), t('safety.autoCheckInHint'), autoInterval),
    customIntervalField,
    field(t('safety.lowBattery'), t('safety.lowBatteryHint'), lowBattery),
    switchRow(t('safety.sosFeedback'), t('safety.sosFeedbackHint'), feedback),
    el('div', { class: 'settings-subhead' }, icon('send', 15), t('safety.channels')),
    el('div', { class: 'small faint safety-channel-hint' }, t('safety.independentChannels')),
    el('div', { class: 'settings-subhead safety-channel-subhead' }, t('safety.emailNotifications')),
    el('section', { class: 'safety-channel-section' },
      switchRow(t('safety.emailEnabled'), t('safety.emailEnabledHint'), emailEnabled),
      field(t('safety.emergencyEmails'), t('safety.emergencyEmailsHint'), emails),
      field(t('safety.emailMode'), t('safety.emailModeHint'), emailMode),
      emailRelaySection,
      el('div', { class: 'row wrap', style: { marginTop: '8px' } }, emailSave, emailTest),
      emailStatus),
    el('div', { class: 'settings-subhead safety-channel-subhead' }, icon('send', 15), t('safety.webhooks')),
    el('div', { class: 'small faint safety-channel-hint' }, t('safety.webhooksHint')),
    webhookList,
    el('div', { class: 'row wrap', style: { marginTop: '8px' } }, newPlatform, addWebhook),
    el('div', { class: 'settings-subhead safety-channel-subhead' }, icon('chat', 15), t('safety.telegram')),
    el('div', { class: 'small faint safety-channel-hint' }, t('safety.telegramHint')),
    telegramList,
    el('div', { class: 'row wrap', style: { marginTop: '8px' } }, addTelegram),
    el('div', { class: 'sep' }),
    el('details', { class: 'safety-limitations' }, el('summary', {}, t('safety.limitationsTitle')), el('div', { class: 'small muted' }, t('safety.limitations'))),
    el('div', { class: 'small faint safety-backup-note' }, t('safety.backupExcluded')),
    el('div', { class: 'row wrap', style: { marginTop: '10px' } }, save, testSend)
  );

  fillForm();
  renderChannels();
  syncState();
  return {
    card: details,
    open: () => { details.open = true; },
    refresh: () => {
      draft = loadSafetySettings();
      fillForm();
      renderChannels();
      syncState();
      showErrors([]);
      emailStatus.textContent = '';
    }
  };
}
