// Live meetup view: create/join codes, encrypted peer map, distance/bearing list,
// meetup routing, QR sharing, kick/reset and self-destruct countdown.
import { currentLang, t } from '../core/i18n';
import { languageTag } from '../core/language';
import { get, set } from '../core/settings';
import { on } from '../core/events';
import { meet, getMeetSnapshot, MEET_CHAT_MAX_LEN } from '../core/meet';
import { getRuntimeSecurityResult } from '../core/runtimeSecurity';
import { normalizeMeetInvite, isLegacyMeetCode, parseMeetLink } from '../core/meetLink';
import { MEET_MARKER_TTL_OPTIONS, MEET_MARKER_TYPES, MEET_MARKER_LABEL_MAX } from '../core/meetCollab';
import { fmtDistance, fmtDuration } from '../core/geo';
import { regionState } from '../core/region';
import { drawQr } from '../core/brand';
import { decodeQrImageFile } from '../core/qr';
import { TrackMap } from './map';
import { meetFitKey } from '../core/meetVisuals';
import { el, icon, toast, modal, confirmModal, filePicker } from './helpers';
import { openCamera } from './camera';
import { openQrScanner } from './qrScanner';
import { CHAT_IMAGE_KEEP, readChatImageHeader } from '../core/chatImage';
import { CHAT_VOICE_KEEP, CHAT_VOICE_MAX_DURATION_MS, ChatVoiceRecorder, chatVoiceBlob } from '../core/chatVoice';
import { P2PTransferError } from '../core/webrtcTransfer';
import { exportImage, nativeShare } from '../core/shareEnv';
import { playChatNotificationSound, unlockChatNotificationSound } from '../core/chatNotify';

const CHAT_EMOJIS = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🙂', '🙃', '😉', '😊', '😍',
  '🥰', '😘', '😎', '🤔', '😐', '😴', '😭', '😡', '👍', '👎', '👏', '🙌',
  '💪', '🤝', '✌️', '👌', '🙏', '🎉', '❤️', '🔥', '✅', '⭐', '🚀', '🌈'
];

const MARKER_ICONS = {
  here: 'pin', gather: 'flag', supply: 'batch', danger: 'warn', scenic: 'mountain', parking: 'tag'
} as const;

function emojiOnly(text: string) {
  return /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*\s*){1,12}$/u.test(text);
}

export function createMeetView(navigate) {
  const view = el('div', { class: 'view', id: 'view-meet' });
  const mapContainer = el('div', { class: 'meet-map' });
  const top = el('div', { class: 'meet-top' });
  const codeText = el('span', { class: 'meet-code-txt' });
  const codePill = el('button', {
    class: 'meet-code-pill', type: 'button', title: t('meet.shareTitle'),
    onclick: () => openShareSheet()
  }, icon('meet', 16), codeText, el('span', { class: 'chev' }, icon('share', 14)));
  const statusDot = el('span', { class: 'dot' });
  const statusTxt = el('span', { class: 'meet-status-txt' });
  const statusChip = el('div', { class: 'meet-status-chip' }, statusDot, statusTxt);
  top.append(codePill, statusChip);

  const tools = el('div', { class: 'meet-tools' });
  const followBtn = el('button', {
    class: 'iconbtn', type: 'button', title: t('record.follow'), 'aria-label': t('record.follow'),
    onclick: toggleFollow
  }, icon('follow'));
  const fitBtn = el('button', {
    class: 'iconbtn', type: 'button', title: t('record.fit'), 'aria-label': t('record.fit'),
    onclick: () => map?.fitMeet(70, true)
  }, icon('fit'));
  const shareBtn = el('button', {
    class: 'iconbtn', type: 'button', title: t('meet.shareTitle'), 'aria-label': t('meet.shareTitle'),
    onclick: () => openShareSheet()
  }, icon('share'));
  const chatBadge = el('span', { class: 'meet-chat-badge', hidden: true });
  const chatBtn = el('button', {
    class: 'iconbtn meet-chat-btn', type: 'button', title: t('meet.chat'), 'aria-label': t('meet.chat'),
    onclick: () => openChatSheet()
  }, icon('chat'), chatBadge);
  const markerBtn = el('button', {
    class: 'iconbtn', type: 'button', title: t('meet.markerTool'), 'aria-label': t('meet.markerTool'),
    onclick: () => openMarkerSheet()
  }, icon('pin'));
  const goalBtn = el('button', {
    class: 'iconbtn', type: 'button', title: t('meet.goalTool'), 'aria-label': t('meet.goalTool'),
    onclick: () => pickerCode ? cancelGoalPicker() : openGoalSheet()
  }, icon('flag'));
  tools.append(chatBtn, markerBtn, goalBtn, followBtn, fitBtn, shareBtn);

  const empty = el('div', { class: 'meet-empty' });
  const panel = el('div', { class: 'meet-panel' });
  const peerCountEl = el('div', { class: 'mp-title' });
  const nearestEl = el('div', { class: 'mp-sub' });
  const chevEl = el('span', { class: 'mp-chev' }, icon('chevron', 16));
  const panelHead = el('div', {
    class: 'mp-head', role: 'button', tabindex: '0',
    onclick: togglePanel,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePanel(); } }
  }, el('span', { class: 'mp-ic' }, icon('meet', 18)), el('div', { class: 'mp-titles' }, peerCountEl, nearestEl), chevEl);
  const panelBody = el('div', { class: 'mp-body' });
  const panelFoot = el('div', { class: 'mp-foot' });
  panel.append(panelHead, panelBody, panelFoot);

  view.append(mapContainer, top, tools, empty, panel);

  let snap = getMeetSnapshot();
  let map = null;
  let lastFitKey = '';
  let fitWaitingKey = '';
  let lastCode = '';
  let pickerCode = '';
  let pickerLabel = '';
  let panelCollapsed = false;
  let lastHostId = '';
  let lastTickRender = 0;
  let rateLimitedUntil = 0;
  let chatModal = null;
  let chatPingTimer = 0;
  let chatDraft = '';
  let chatRefresh: (() => void) | null = null;
  let chatAudioHost: HTMLDivElement | null = null;
  let chatImageViewer = null;
  let photoRefTimer = 0;
  const chatImageUrls = new Map<string, string>();
  const chatImagePending = new Map<string, Promise<string>>();
  const originalImages = new Map<string, { blob: Blob; url: string }>();
  const originalTransfers = new Map<string, {
    status: 'loading' | 'ready' | 'error'; progress: number; code?: string;
    peerId: string; fileId: string; sha256: string; token: number;
  }>();
  const originalControls = new Map<string, { action: HTMLButtonElement; status: HTMLSpanElement; cancel: HTMLButtonElement; label: string }>();
  const chatVoicePlayers = new Map<string, {
    audio: HTMLAudioElement; url: string; button?: HTMLButtonElement;
    icon?: HTMLElement; time?: HTMLSpanElement;
  }>();
  let cancelChatRecording: (() => void) | null = null;
  let originalTransferToken = 0;

  function originalKey(peerId: string, fileId: string, sha256 = '') {
    return `${peerId}:${fileId}:${sha256}`;
  }

  function messageOriginalKey(msg) {
    return originalKey(msg.fromId, msg.img?.fileId || '', msg.img?.hdSha256 || '');
  }

  function initialCenter() {
    if (snap.active && snap.self?.positionStatus === 'fresh') return [snap.self.lon, snap.self.lat] as any;
    if (regionState.effective === 'cn') return [116.4, 39.9] as any;
    return [10, 30] as any;
  }

  function ensureMap() {
    if (map) return map;
    const center = initialCenter();
    map = new TrackMap(mapContainer, {
      compact: true,
      preserveDrawingBuffer: false,
      fallbackText: t('map.fallback'),
      onMeetPeerClick: (id) => flyPeer(id),
      onMapPick: (lon, lat) => { void handleGoalMapPick(lon, lat); }
    }).init(center, snap.active && snap.self?.positionStatus === 'fresh' ? 14 : (regionState.effective === 'cn' ? 9 : 3));
    map.observeViewportInset(panel);
    map.map?.once('load', maybeAutoFit);
    return map;
  }

  on('map:followoff', () => followBtn.classList.remove('active'));

  function relayLabel() {
    return get('meetRelayMode') === 'ws' ? t('meet.relayCustom') : t('meet.relayPublic');
  }

  function buildEmpty() {
    empty.innerHTML = '';
    const securityBlocked = getRuntimeSecurityResult()?.ok === false;
    empty.append(el('div', { class: 'meet-empty-card' },
      el('div', { class: 'me-hero' }, icon('meet', 30)),
      el('h2', {}, t('meet.emptyTitle')),
      el('p', { class: 'meet-empty-copy' }, t('meet.emptyText')),
      el('div', { class: 'meet-empty-actions' },
        el('button', { class: 'btn primary big block', onclick: openCreate, disabled: securityBlocked }, icon('meet', 18), t('meet.create')),
        el('button', { class: 'btn ghost big block', onclick: () => openJoin(), disabled: securityBlocked }, icon('pin', 18), t('meet.join'))),
      securityBlocked ? el('div', { class: 'meet-safe-note' }, icon('warn', 15), t('security.meetDisabled')) : null,
      el('div', { class: 'meet-safe-note' }, icon('shield', 15), t('meet.expiryWarning')),
      el('div', { class: 'meet-safe-sub' }, `${relayLabel()} · ${t('meet.serverless')}`),
      el('button', { class: 'meet-settings-link', onclick: () => navigate('settings', 'relay') }, icon('settings', 14), t('meet.relaySettings'))
    ));
  }
  buildEmpty();

  function updateChatBadge(s = snap) {
    const n = Number(s?.chatUnread) || 0;
    chatBadge.hidden = n <= 0;
    chatBadge.textContent = n > 99 ? '99+' : String(n);
    chatBtn.classList.toggle('chat-notice', n > 0);
    const label = n > 0 ? t('meet.chatUnread', { n }) : t('meet.chat');
    chatBtn.title = label;
    chatBtn.setAttribute('aria-label', label);
    chatBtn.disabled = !s?.active;
  }

  function unlockChatSound() {
    if (snap.active) unlockChatNotificationSound();
  }
  view.addEventListener('pointerdown', unlockChatSound, { passive: true });
  view.addEventListener('keydown', unlockChatSound);

  function base64ImageBlob(data: string, mime: string) {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function chatImageUrl(msg) {
    if (!msg?.img?.data) return '';
    const cached = chatImageUrls.get(msg.id);
    if (cached) return cached;
    const pending = chatImagePending.get(msg.id);
    if (pending) return pending;
    const job = (async () => {
      try {
        const blob = base64ImageBlob(msg.img.data, msg.img.mime);
        const header = await readChatImageHeader(blob, msg.img.mime);
        if (!chatModal || !header || header.width !== msg.img.width || header.height !== msg.img.height) return '';
        if (!getMeetSnapshot().messages.some((m) => m.id === msg.id && m.img?.data)) return '';
        const url = URL.createObjectURL(blob);
        chatImageUrls.set(msg.id, url);
        while (chatImageUrls.size > CHAT_IMAGE_KEEP + 8) {
          const oldest = chatImageUrls.keys().next().value;
          if (!oldest) break;
          URL.revokeObjectURL(chatImageUrls.get(oldest));
          chatImageUrls.delete(oldest);
        }
        return url;
      } catch {
        return '';
      }
    })().finally(() => chatImagePending.delete(msg.id));
    chatImagePending.set(msg.id, job);
    return job;
  }

  function syncChatImageUrls(messages) {
    const live = new Set(messages.filter((m) => m.img?.data).map((m) => m.id));
    for (const [id, url] of chatImageUrls) {
      if (live.has(id)) continue;
      URL.revokeObjectURL(url);
      chatImageUrls.delete(id);
    }
    const liveOriginals = new Set(messages.filter((m) => m.img?.fileId).map(messageOriginalKey));
    for (const [key, entry] of originalImages) {
      if (liveOriginals.has(key)) continue;
      URL.revokeObjectURL(entry.url);
      originalImages.delete(key);
    }
    for (const [key, transfer] of originalTransfers) {
      if (liveOriginals.has(key)) continue;
      if (transfer.status === 'loading') meet.cancelOriginal(transfer.peerId, transfer.fileId, transfer.sha256);
      originalTransfers.delete(key);
    }
    for (const key of originalControls.keys()) {
      if (!liveOriginals.has(key)) originalControls.delete(key);
    }
  }

  function clearChatImageUrls() {
    for (const url of chatImageUrls.values()) {
      try { URL.revokeObjectURL(url); } catch { /* already revoked */ }
    }
    chatImageUrls.clear();
  }

  function voiceSeconds(duration: number) {
    return Math.max(1, Math.round(duration / 1000));
  }

  function voiceWaveform(msg) {
    const samples = msg.voice?.waveform?.length ? msg.voice.waveform : null;
    if (samples) return Array.from({ length: 18 }, (_, i) => samples[Math.floor(i * samples.length / 18)] ?? 8);
    let hash = 2166136261;
    for (const char of String(msg.voice?.data || msg.id)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return Array.from({ length: 18 }, (_, i) => 6 + ((hash >>> ((i % 8) * 4)) % 25));
  }

  function updateVoicePlayer(id: string) {
    const player = chatVoicePlayers.get(id);
    if (!player?.button) return;
    const playing = !player.audio.paused && !player.audio.ended;
    player.button.classList.toggle('is-playing', playing);
    player.button.setAttribute('aria-label', t(playing ? 'meet.chatVoicePause' : 'meet.chatVoicePlay', {
      s: voiceSeconds(Number(player.button.dataset.duration || 0))
    }));
    player.icon?.replaceChildren(icon(playing ? 'pause' : 'play', 17));
    const progress = player.audio.duration ? player.audio.currentTime / player.audio.duration : 0;
    player.button.style.setProperty('--voice-progress', `${Math.min(100, Math.max(0, progress * 100))}%`);
  }

  function chatVoicePlayer(msg) {
    if (!msg?.voice?.data || !chatModal) return null;
    const cached = chatVoicePlayers.get(msg.id);
    if (cached) return cached;
    const blob = chatVoiceBlob({ base64: msg.voice.data, mime: msg.voice.mime });
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    chatAudioHost?.append(audio);
    audio.src = url;
    audio.load();
    const player: { audio: HTMLAudioElement; url: string; button?: HTMLButtonElement; icon?: HTMLElement; time?: HTMLSpanElement } = { audio, url };
    audio.onplay = () => {
      for (const [id, other] of chatVoicePlayers) {
        if (id !== msg.id && !other.audio.paused) other.audio.pause();
      }
      updateVoicePlayer(msg.id);
    };
    audio.onpause = () => updateVoicePlayer(msg.id);
    audio.onended = () => updateVoicePlayer(msg.id);
    audio.ontimeupdate = () => updateVoicePlayer(msg.id);
    audio.onerror = () => toast(t('meet.chatVoicePlayFail'), 'err');
    chatVoicePlayers.set(msg.id, player);
    return player;
  }

  function syncChatVoicePlayers(messages) {
    const live = new Set(messages.filter((m) => m.voice?.data).map((m) => m.id));
    for (const [id, player] of chatVoicePlayers) {
      if (live.has(id)) continue;
      player.audio.pause();
      URL.revokeObjectURL(player.url);
      chatVoicePlayers.delete(id);
    }
    while (chatVoicePlayers.size > CHAT_VOICE_KEEP + 8) {
      const oldest = chatVoicePlayers.keys().next().value;
      if (!oldest) break;
      const player = chatVoicePlayers.get(oldest);
      player?.audio.pause();
      if (player) URL.revokeObjectURL(player.url);
      chatVoicePlayers.delete(oldest);
    }
  }

  function clearChatVoicePlayers() {
    for (const player of chatVoicePlayers.values()) {
      player.audio.pause();
      URL.revokeObjectURL(player.url);
    }
    chatVoicePlayers.clear();
    chatAudioHost?.replaceChildren();
    chatAudioHost = null;
  }

  function fmtImageSize(bytes: number) {
    return bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function originalErrorText(code = 'closed') {
    const keys = {
      unsupported: 'originalErrUnsupported', disabled: 'originalErrDisabled',
      offline: 'originalErrOffline', expired: 'originalErrExpired', busy: 'originalErrBusy',
      'privacy-disabled': 'originalErrPrivacy', timeout: 'originalErrTimeout',
      aborted: 'originalErrAborted', checksum: 'originalErrChecksum',
      protocol: 'originalErrProtocol', closed: 'originalErrClosed'
    };
    return t(`meet.${keys[code] || keys.closed}`);
  }

  function originalFilename(msg) {
    const ext = msg?.img?.hdMime === 'image/png' ? 'png' : msg?.img?.hdMime === 'image/webp' ? 'webp' : 'jpg';
    return `roametch-${msg?.img?.fileId || Date.now()}.${ext}`;
  }

  function cacheOriginal(key: string, blob: Blob) {
    const cached = originalImages.get(key);
    if (cached) {
      originalImages.delete(key);
      originalImages.set(key, cached);
      return cached.url;
    }
    const url = URL.createObjectURL(blob);
    originalImages.set(key, { blob, url });
    while (originalImages.size > 4 || [...originalImages.values()].reduce((sum, entry) => sum + entry.blob.size, 0) > 64 * 1024 * 1024) {
      const oldest = originalImages.keys().next().value;
      if (!oldest || oldest === key) break;
      URL.revokeObjectURL(originalImages.get(oldest)!.url);
      originalImages.delete(oldest);
    }
    return url;
  }

  function clearOriginalImages() {
    for (const entry of originalImages.values()) URL.revokeObjectURL(entry.url);
    originalImages.clear();
    originalTransfers.clear();
    originalControls.clear();
  }

  function cancelOriginalTransfers() {
    for (const transfer of originalTransfers.values()) {
      if (transfer.status !== 'loading') continue;
      meet.cancelOriginal(transfer.peerId, transfer.fileId, transfer.sha256);
    }
  }

  function updateOriginalControl(key: string) {
    const control = originalControls.get(key);
    if (!control) return;
    const transfer = originalTransfers.get(key);
    control.action.disabled = transfer?.status === 'loading';
    control.cancel.hidden = transfer?.status !== 'loading';
    if (!transfer) {
      control.action.replaceChildren(icon('download', 14), control.label);
      control.status.textContent = '';
      control.status.classList.remove('error');
      return;
    }
    if (transfer.status === 'loading') {
      control.action.replaceChildren(el('span', { class: 'mc-mini-spin' }), t('meet.originalLoading', { n: transfer.progress }));
      control.status.textContent = '';
      control.status.classList.remove('error');
    } else if (transfer.status === 'ready') {
      control.action.replaceChildren(icon('photo', 14), t('meet.originalView'));
      control.status.textContent = '';
      control.status.classList.remove('error');
    } else {
      control.action.replaceChildren(icon('refresh', 14), t('meet.originalRetry'));
      control.status.textContent = originalErrorText(transfer.code);
      control.status.classList.add('error');
    }
  }

  async function loadOriginal(msg) {
    const fileId = msg.img?.fileId;
    const sha256 = msg.img?.hdSha256;
    if (!fileId || !sha256 || !chatModal) return;
    const key = messageOriginalKey(msg);
    const cached = originalImages.get(key);
    if (cached) {
      await openChatImage(msg, cached.blob);
      return;
    }
    const current = originalTransfers.get(key);
    if (current?.status === 'loading') return;
    if (msg.self || msg.fromId === getMeetSnapshot().self?.id) {
      const blob = meet.originalBlob(fileId);
      if (!blob) {
        originalTransfers.set(key, {
          status: 'error', progress: 0, code: 'expired', peerId: msg.fromId,
          fileId, sha256, token: ++originalTransferToken
        });
        updateOriginalControl(key);
        return;
      }
      originalTransfers.set(key, {
        status: 'ready', progress: 100, peerId: msg.fromId,
        fileId, sha256, token: ++originalTransferToken
      });
      cacheOriginal(key, blob);
      updateOriginalControl(key);
      await openChatImage(msg, blob);
      return;
    }
    const token = ++originalTransferToken;
    originalTransfers.set(key, { status: 'loading', progress: 0, peerId: msg.fromId, fileId, sha256, token });
    updateOriginalControl(key);
    try {
      const blob = await meet.requestOriginal({
        peerId: msg.fromId, fileId, sha256,
        onProgress: (progress: number) => {
          const transfer = originalTransfers.get(key);
          if (!transfer || transfer.token !== token || transfer.status !== 'loading') return;
          transfer.progress = Math.max(transfer.progress, Math.min(99, progress));
          updateOriginalControl(key);
        }
      });
      if (!chatModal || originalTransfers.get(key)?.token !== token) return;
      originalTransfers.set(key, { status: 'ready', progress: 100, peerId: msg.fromId, fileId, sha256, token });
      cacheOriginal(key, blob);
      updateOriginalControl(key);
      await openChatImage(msg, blob);
    } catch (error) {
      if (!chatModal || originalTransfers.get(key)?.token !== token) return;
      originalTransfers.set(key, {
        status: 'error', progress: 0, peerId: msg.fromId, fileId, sha256, token,
        code: error instanceof P2PTransferError ? error.code : 'closed'
      });
      updateOriginalControl(key);
    }
  }

  function originalControl(msg) {
    const fileId = msg.img?.fileId;
    const sha256 = msg.img?.hdSha256;
    if (!fileId || !sha256) return null;
    const key = messageOriginalKey(msg);
    const action = el('button', { class: 'mc-original-action', type: 'button' });
    const status = el('span', { class: 'mc-original-status' });
    const cancel = el('button', {
      class: 'mc-original-cancel', type: 'button', hidden: true,
      title: t('common.cancel'), 'aria-label': t('common.cancel')
    }, icon('x', 12));
    cancel.onclick = () => {
      originalTransfers.delete(key);
      meet.cancelOriginal(msg.fromId, fileId, sha256);
      updateOriginalControl(key);
    };
    action.onclick = () => { void loadOriginal(msg); };
    originalControls.set(key, {
      action, status, cancel,
      label: t('meet.originalLoad', { size: fmtImageSize(msg.img.hdSize) })
    });
    const box = el('div', { class: 'mc-original' }, action, cancel, status);
    updateOriginalControl(key);
    return box;
  }

  function closeChat() {
    const m = chatModal;
    chatModal = null;
    chatRefresh = null;
    cancelChatRecording?.();
    cancelChatRecording = null;
    cancelOriginalTransfers();
    clearOriginalImages();
    chatImageViewer?.close();
    chatImageViewer = null;
    clearChatImageUrls();
    clearChatVoicePlayers();
    m?.close();
  }

  function chatEmptyState() {
    return el('div', { class: 'meet-chat-empty' },
      el('span', { class: 'mce-ic' }, icon('chat', 28)),
      el('div', { class: 'mce-t' }, t('meet.chatEmpty')),
      el('div', { class: 'mce-d' }, t('meet.chatEmptyHint')));
  }

  function locateChatPhoto(msg) {
    closeChat();
    const target = ensureMap();
    const pin = () => {
      target.flyTo(msg.lat, msg.lon, 16);
      target.setPhotoRef(msg.lat, msg.lon, t('meet.chatImagePin'));
    };
    if (target.map.loaded()) pin();
    else target.map.once('load', pin);
    clearTimeout(photoRefTimer);
    photoRefTimer = window.setTimeout(() => map?.clearPhotoRef(), 60_000);
    toast(t('meet.chatImageMapHint'), 'ok');
  }

  async function openChatImage(msg, original: Blob | null = null) {
    chatImageViewer?.close();
    chatImageViewer = null;
    const url = original ? cacheOriginal(msg.img.fileId, original) : await chatImageUrl(msg);
    if (!url) return;
    const time = new Date(msg.ts).toLocaleTimeString(languageTag(currentLang()), { hour: '2-digit', minute: '2-digit', hour12: false });
    const coords = msg.lat != null && msg.lon != null
      ? `${msg.lat.toFixed(5)}, ${msg.lon.toFixed(5)} (WGS-84)`
      : t('meet.chatImageNoFix');
    const image = el('img', { src: url, alt: t('meet.chatImageView') });
    const body = el('div', { class: 'chat-image-viewer' + (original ? ' is-original' : '') },
      image,
      msg.text ? el('div', { class: 'iv-caption' }, msg.text) : null,
      el('div', { class: 'iv-meta' }, `${msg.name} · ${time} · ${coords}`));
    const footer = el('div', { class: 'iv-actions' });
    if (msg.lat != null && msg.lon != null) {
      footer.append(el('button', {
        class: 'btn primary', type: 'button',
        onclick: () => { chatImageViewer?.close(); chatImageViewer = null; locateChatPhoto(msg); }
      }, icon('map', 16), t('meet.chatImageLocate')));
    }
    if (original) {
      const saveBtn = el('button', { class: 'btn ghost', type: 'button' }, icon('download', 16), t('meet.originalSave'));
      saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        try {
          const result = await exportImage(original, originalFilename(msg));
          if (result.mode === 'longpress') {
            image.src = result.dataUrl;
            toast(t('settings.promoLongPress'), 'warn');
          } else if (result.mode === 'download' || result.mode === 'shared') toast(t('settings.promoDownloaded'), 'ok');
        } catch {
          toast(t('camera.originalFail'), 'err');
        } finally {
          saveBtn.disabled = false;
        }
      };
      footer.append(saveBtn);
    }
    chatImageViewer = modal({
      title: original ? t('meet.originalView') : t('meet.chatImageView'),
      body,
      wide: true,
      footer: footer.children.length ? footer : null,
      onClose: () => { chatImageViewer = null; }
    });
  }

  function systemChatText(msg) {
    const params = msg.sysParams || {};
    const key = {
      join: 'join', leave: 'leave', kick: 'kick',
      goalSet: 'goalSet', goalCleared: 'goalCleared',
      incompatible: 'incompatible', hostChanged: 'hostChanged'
    }[msg.sys];
    return key ? t(`meet.system.${key}`, params) : '';
  }

  function chatRow(s, msg) {
    if (msg.sys) {
      return el('div', { class: 'meet-chat-system' },
        el('span', { class: 'mcs-ic' }, icon(
          msg.sys === 'join' ? 'meet'
            : msg.sys === 'kick' ? 'shield'
              : msg.sys === 'incompatible' ? 'warn' : 'info', 13)),
        el('span', {}, systemChatText(msg)));
    }
    const own = !!msg.self || msg.fromId === s.self?.id;
    const time = new Date(msg.ts).toLocaleTimeString(languageTag(currentLang()), { hour: '2-digit', minute: '2-digit', hour12: false });
    let bubble;
    if (msg.img) {
      const img = el('img', { alt: t('meet.chatImageView') });
      const lock = el('span', { class: 'mc-image-lock' }, icon('shield', 12));
      bubble = el('button', {
        class: 'mc-image', type: 'button', disabled: true,
        'aria-label': t('meet.chatImageView')
      }, img,
      msg.img.fileId ? el('span', { class: 'mc-hd-badge' }, 'HD', fmtImageSize(msg.img.hdSize)) : null,
      lock);
      bubble.addEventListener('click', () => {
        const original = msg.img.fileId ? originalImages.get(messageOriginalKey(msg))?.blob : null;
        void openChatImage(msg, original || null);
      });
      void chatImageUrl(msg).then((url) => {
        if (!bubble.isConnected) return;
        if (!url) {
          bubble.className = 'mc-image-expired';
          bubble.replaceChildren(icon('photo', 18), t('meet.chatImageExpired'));
          return;
        }
        img.src = url;
        bubble.disabled = false;
      });
    } else if (msg.voice) {
      if (!msg.voice.data) {
        bubble = el('div', { class: 'mc-voice-expired' }, icon('mic', 17), t('meet.chatVoiceExpired'));
      } else {
        const player = chatVoicePlayer(msg);
        const voiceIcon = el('span', { class: 'mc-voice-icon' }, icon('play', 17));
        const time = el('span', { class: 'mc-voice-time' }, `${voiceSeconds(msg.voice.duration)}″`);
        const bars = el('span', { class: 'mc-voice-wave', 'aria-hidden': 'true' },
          ...voiceWaveform(msg).map((level) => el('i', { style: { height: `${20 + level * 2.5}%` } })));
        bubble = el('button', {
          class: 'mc-voice', type: 'button', disabled: !player,
          'aria-label': t('meet.chatVoicePlay', { s: voiceSeconds(msg.voice.duration) }),
          'data-duration': String(msg.voice.duration)
        }, voiceIcon, bars, time);
        if (player) {
          player.button = bubble;
          player.icon = voiceIcon;
          player.time = time;
          bubble.addEventListener('click', async () => {
            if (player.audio.paused) {
              try { await player.audio.play(); } catch { toast(t('meet.chatVoicePlayFail'), 'err'); }
            } else {
              player.audio.pause();
            }
          });
        }
      }
    } else {
      bubble = el('div', { class: 'mc-bubble' + (emojiOnly(msg.text || '') ? ' mc-emoji' : '') }, msg.text);
    }
    const main = el('div', { class: 'mc-main' },
      own ? null : el('div', { class: 'mc-name' }, msg.name),
      bubble,
      msg.img && msg.text ? el('div', { class: 'mc-caption' }, msg.text) : null,
      originalControl(msg),
      el('div', { class: 'mc-time' }, time));
    const row = el('div', { class: 'meet-chat-row' + (own ? ' self' : '') });
    if (!own) {
      row.append(el('span', { class: 'mc-avatar', style: { background: msg.color || 'var(--accent)' } },
        String(msg.name || '?').slice(0, 1)));
    }
    row.append(main);
    return row;
  }

  function openChatSheet() {
    if (chatModal) return;
    const initial = getMeetSnapshot();
    if (!initial.active) return;
    unlockChatNotificationSound();
    const list = el('div', { class: 'meet-chat-list', role: 'log', 'aria-live': 'polite' });
    const note = el('div', { class: 'meet-chat-note' },
      icon('shield', 15),
      el('div', {}, t('meet.chatPrivacy')));
    const input = el('textarea', {
      class: 'meet-chat-input', rows: '1', maxlength: String(MEET_CHAT_MAX_LEN),
      placeholder: t('meet.chatPlaceholder'), 'aria-label': t('meet.chatPlaceholder'),
      enterkeyhint: 'send'
    });
    input.value = chatDraft;
    const sendBtn = el('button', {
      class: 'meet-chat-send', type: 'button', title: t('meet.chatSend'),
      'aria-label': t('meet.chatSend'), disabled: true, hidden: true
    }, icon('send', 18));
    const modeBtn = el('button', {
      class: 'meet-chat-mode', type: 'button', title: t('meet.chatVoice'),
      'aria-label': t('meet.chatVoice')
    }, icon('voice', 20));
    const camBtn = el('button', {
      class: 'meet-chat-cam', type: 'button', title: t('meet.chatPhoto'),
      'aria-label': t('meet.chatPhoto')
    }, icon('camera', 19));
    camBtn.addEventListener('click', () => {
      const cooldown = meet.imageCooldownLeft();
      if (cooldown > 0) {
        toast(t('meet.chatImageCooldown', { s: Math.ceil(cooldown / 1000) }), 'warn', 2200);
        return;
      }
      openCamera({
        mode: 'chat',
        getFix: () => {
          const self = getMeetSnapshot().self;
          return self?.hasFix && self.lat != null && self.lon != null
            ? { lat: self.lat, lon: self.lon, acc: self.acc }
            : null;
        },
        onChatSend: async (shot) => {
          const ok = await meet.sendImage({
            base64: shot.base64,
            mime: shot.mime,
            width: shot.width,
            height: shot.height,
            caption: shot.caption,
            lat: shot.fix?.lat ?? null,
            lon: shot.fix?.lon ?? null,
            acc: shot.fix?.acc ?? null,
            original: shot.original,
            originalMime: shot.originalMime,
            originalWidth: shot.originalWidth,
            originalHeight: shot.originalHeight
          });
          if (ok) {
            render(true);
            meet.markChatRead();
            toast(t('meet.chatImageSent'), 'ok', 2200);
          }
          return ok;
        }
      });
    });
    const emojiBtn = el('button', {
      class: 'meet-chat-emoji', type: 'button', title: t('meet.chatEmoji'),
      'aria-label': t('meet.chatEmoji'), 'aria-expanded': 'false'
    }, icon('smile', 19));
    const emojiPanel = el('div', {
      class: 'meet-chat-emoji-panel', role: 'group', 'aria-label': t('meet.chatEmoji'), hidden: true
    }, ...CHAT_EMOJIS.map((emoji) => el('button', {
      type: 'button', 'aria-label': emoji, 'data-emoji': emoji
    }, emoji)));
    chatAudioHost = el('div', { class: 'meet-chat-audio-host', 'aria-hidden': 'true' });
    const toggleEmoji = (open = emojiPanel.hidden) => {
      if (open && inputMode !== 'text') {
        inputMode = 'text';
        syncInputMode();
      }
      emojiPanel.hidden = !open;
      emojiBtn.classList.toggle('active', open);
      emojiBtn.setAttribute('aria-expanded', String(open));
    };
    emojiBtn.addEventListener('click', () => toggleEmoji());
    emojiPanel.addEventListener('click', (event: any) => {
      const button = event.target.closest?.('[data-emoji]');
      if (!button) return;
      const emoji = button.dataset.emoji;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      const next = input.value.slice(0, start) + emoji + input.value.slice(end);
      input.value = Array.from(next).slice(0, MEET_CHAT_MAX_LEN).join('');
      chatDraft = input.value;
      input.selectionStart = input.selectionEnd = Math.min(start + emoji.length, input.value.length);
      grow();
      syncSend();
      input.focus();
    });
    const recordDot = el('span', { class: 'mc-record-dot' });
    const recordTime = el('span', { class: 'mc-record-time' }, '0:00');
    const recordHint = el('span', { class: 'mc-record-hint' }, t('meet.chatVoiceSlideCancel'));
    const recordPanel = el('div', { class: 'meet-chat-recording', hidden: true },
      recordDot, recordTime, recordHint);
    const voiceBtn = el('button', {
      class: 'meet-chat-voice-btn', type: 'button', title: t('meet.chatVoice'),
      'aria-label': t('meet.chatVoice'), hidden: true
    }, icon('mic', 18), el('span', {}, t('meet.chatVoice')));
    const entry = el('div', { class: 'meet-chat-entry' }, input, voiceBtn, recordPanel);
    const composer = el('div', { class: 'meet-chat-compose' }, modeBtn, entry, emojiBtn, sendBtn, camBtn);
    const body = el('div', { class: 'meet-chat' }, note, list, emojiPanel, composer, chatAudioHost);
    let sending = false;
    let inputMode: 'text' | 'voice' = 'text';
    let recorder: ChatVoiceRecorder | null = null;
    let recording = false;
    let starting = false;
    let released = false;
    let cancelled = false;
    let pointerId: number | null = null;
    let startY = 0;
    let startedAt = 0;
    let recordTimer: any = null;
    let recordToken = 0;

    const grow = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(96, input.scrollHeight)}px`;
    };
    const syncSend = () => {
      const visible = inputMode === 'text' && !!input.value.trim() && !sending && !starting && !recording;
      sendBtn.disabled = !visible;
      sendBtn.hidden = !visible;
    };
    const syncInputMode = () => {
      const text = inputMode === 'text';
      input.hidden = !text || starting || recording;
      voiceBtn.hidden = text;
      modeBtn.replaceChildren(icon(text ? 'voice' : 'keyboard', 20));
      const label = t(text ? 'meet.chatVoice' : 'meet.chatKeyboard');
      modeBtn.title = label;
      modeBtn.setAttribute('aria-label', label);
      modeBtn.disabled = starting || recording;
      composer.classList.toggle('is-voice-mode', !text);
      syncSend();
    };
    const setInputMode = (mode: 'text' | 'voice') => {
      if (starting || recording || mode === inputMode) return;
      toggleEmoji(false);
      inputMode = mode;
      syncInputMode();
      if (mode === 'text') {
        grow();
        input.focus();
      } else {
        input.blur();
      }
    };
    modeBtn.addEventListener('click', () => setInputMode(inputMode === 'text' ? 'voice' : 'text'));
    const render = (jump = false) => {
      const s = getMeetSnapshot();
      const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      syncChatImageUrls(s.messages);
      syncChatVoicePlayers(s.messages);
      list.innerHTML = '';
      if (!s.messages.length) list.append(chatEmptyState());
      else for (const msg of s.messages) list.append(chatRow(s, msg));
      if (jump || nearBottom) {
        requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
      }
    };
    const send = async () => {
      if (sending) return;
      const text = input.value;
      if (!text.trim()) return;
      toggleEmoji(false);
      sending = true;
      syncSend();
      const ok = await meet.sendMessage(text);
      sending = false;
      if (ok) {
        input.value = '';
        chatDraft = '';
        grow();
        syncSend();
        render(true);
        input.focus();
      } else {
        syncSend();
        if (Date.now() >= rateLimitedUntil) toast(t('meet.chatSendFail'), 'err');
      }
    };

    const resetRecordUi = () => {
      clearInterval(recordTimer);
      recordTimer = null;
      composer.classList.remove('is-recording', 'is-processing');
      voiceBtn.classList.remove('is-starting', 'is-recording', 'is-cancel');
      voiceBtn.disabled = false;
      recordPanel.hidden = true;
      recordPanel.classList.remove('is-cancel');
      recordHint.textContent = t('meet.chatVoiceSlideCancel');
      recordTime.textContent = '0:00';
      syncInputMode();
    };
    const voiceErrorText = (error: any) => {
      const code = error?.name === 'NotAllowedError' || error?.name === 'SecurityError' ? 'voice-denied' : error?.message;
      if (code === 'voice-unsupported') return t('meet.chatVoiceUnsupported');
      if (code === 'voice-denied') return t('meet.chatVoiceDenied');
      if (code === 'voice-too-short') return t('meet.chatVoiceTooShort');
      if (code === 'voice-too-large') return t('meet.chatVoiceTooLarge');
      return t('meet.chatVoiceFailed');
    };
    const startVoice = async () => {
      if (inputMode !== 'voice' || starting || recording || sending) return;
      const token = ++recordToken;
      const current = new ChatVoiceRecorder();
      recorder = current;
      starting = true;
      released = false;
      cancelled = false;
      toggleEmoji(false);
      composer.classList.add('is-recording');
      voiceBtn.classList.add('is-starting');
      recordPanel.hidden = false;
      syncInputMode();
      recordHint.textContent = t('meet.chatVoiceRequesting');
      try {
        await current.start();
        if (token !== recordToken || !chatModal) {
          current.cancel();
          return;
        }
        starting = false;
        recording = true;
        startedAt = Date.now();
        voiceBtn.classList.remove('is-starting');
        voiceBtn.classList.add('is-recording');
        recordHint.textContent = t('meet.chatVoiceSlideCancel');
        if (released) {
          void finishVoice();
          return;
        }
        recordTimer = window.setInterval(() => {
          const elapsed = Date.now() - startedAt;
          recordTime.textContent = `${Math.floor(elapsed / 60000)}:${String(Math.floor(elapsed % 60000 / 1000)).padStart(2, '0')}`;
          if (elapsed >= CHAT_VOICE_MAX_DURATION_MS) void finishVoice();
        }, 100);
      } catch (error) {
        if (token !== recordToken) return;
        recorder = null;
        starting = false;
        resetRecordUi();
        toast(voiceErrorText(error), 'warn', 3600);
      }
    };
    const finishVoice = async (forceCancel = false) => {
      if (starting) {
        released = true;
        cancelled ||= forceCancel;
        return;
      }
      if (!recording) return;
      const current = recorder;
      if (!current) return;
      const token = recordToken;
      recording = false;
      clearInterval(recordTimer);
      recordTimer = null;
      cancelled ||= forceCancel;
      const abort = cancelled || token !== recordToken || !chatModal;
      pointerId = null;
      composer.classList.add('is-processing');
      voiceBtn.disabled = true;
      recordHint.textContent = abort ? t('meet.chatVoiceCanceled') : t('meet.chatVoiceSending');
      try {
        const result = await current.stop();
        recorder = null;
        if (abort || token !== recordToken || !chatModal) {
          if (cancelled) toast(t('meet.chatVoiceCanceled'), 'info', 1800);
          return;
        }
        const ok = await meet.sendVoice({
          au: result.base64, aut: result.mime, aud: result.duration, auw: result.waveform
        });
        if (ok) {
          render(true);
          meet.markChatRead();
          toast(t('meet.chatVoiceSent'), 'ok', 1800);
        } else if (Date.now() >= rateLimitedUntil) {
          toast(t('meet.chatVoiceFailed'), 'err');
        }
      } catch (error) {
        recorder = null;
        if (!abort) toast(voiceErrorText(error), 'warn', 3600);
      } finally {
        resetRecordUi();
      }
    };
    const cancelVoice = () => {
      recordToken++;
      clearInterval(recordTimer);
      const current = recorder;
      recorder = null;
      starting = false;
      recording = false;
      released = false;
      cancelled = false;
      pointerId = null;
      current?.cancel();
      resetRecordUi();
    };
    cancelChatRecording = cancelVoice;

    voiceBtn.addEventListener('pointerdown', (event: any) => {
      if (event.button !== 0 || starting || recording) return;
      event.preventDefault();
      pointerId = event.pointerId;
      startY = event.clientY;
      try { voiceBtn.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
      void startVoice();
    });
    voiceBtn.addEventListener('pointermove', (event: any) => {
      if (!recording || event.pointerId !== pointerId) return;
      cancelled = startY - event.clientY > 70;
      voiceBtn.classList.toggle('is-cancel', cancelled);
      recordPanel.classList.toggle('is-cancel', cancelled);
      recordHint.textContent = t(cancelled ? 'meet.chatVoiceReleaseCancel' : 'meet.chatVoiceSlideCancel');
    });
    voiceBtn.addEventListener('pointerup', (event: any) => {
      if (event.pointerId !== pointerId) return;
      event.preventDefault();
      void finishVoice();
    });
    voiceBtn.addEventListener('pointercancel', (event: any) => {
      if (event.pointerId !== pointerId) return;
      void finishVoice(true);
    });
    voiceBtn.addEventListener('lostpointercapture', (event: any) => {
      if (recording && event.pointerId === pointerId) void finishVoice(true);
    });
    voiceBtn.addEventListener('keydown', (event: any) => {
      if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
        event.preventDefault();
        void startVoice();
      }
    });
    voiceBtn.addEventListener('keyup', (event: any) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        void finishVoice();
      }
    });
    const cancelOnBlur = () => { if (starting || recording) cancelVoice(); };
    const cancelWhenHidden = () => { if (document.hidden) cancelOnBlur(); };
    window.addEventListener('blur', cancelOnBlur);
    document.addEventListener('visibilitychange', cancelWhenHidden);

    input.addEventListener('input', () => {
      chatDraft = input.value;
      grow();
      syncSend();
    });
    input.addEventListener('keydown', (e: any) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void send();
      }
    });
    sendBtn.addEventListener('click', () => void send());
    syncInputMode();

    const m = modal({
      title: t('meet.chatTitle'),
      body,
      onClose: () => {
        chatModal = null;
        chatRefresh = null;
        cancelVoice();
        cancelChatRecording = null;
        window.removeEventListener('blur', cancelOnBlur);
        document.removeEventListener('visibilitychange', cancelWhenHidden);
        cancelOriginalTransfers();
        clearOriginalImages();
        chatImageViewer?.close();
        chatImageViewer = null;
        clearChatImageUrls();
        clearChatVoicePlayers();
      }
    });
    m.box.classList.add('meet-chat-modal');
    chatModal = m;
    chatRefresh = () => render(false);
    render(true);
    meet.markChatRead();
    updateChatBadge(getMeetSnapshot());
    setTimeout(() => { input.focus(); grow(); }, 80);
  }

  function fmtDist(m) {
    if (m == null) return '--';
    const d = fmtDistance(m, get('units'));
    return `${d.v} ${t(`units.${d.u}`)}`;
  }

  function dirLabel(deg) {
    const keys = ['dirN', 'dirNE', 'dirE', 'dirSE', 'dirS', 'dirSW', 'dirW', 'dirNW'];
    return t(`meet.${keys[Math.round(deg / 45) % 8]}`);
  }

  function bearingText(p) {
    if (p.clock != null) return t('meet.clock', { n: p.clock });
    if (p.bearing != null) return `${dirLabel(p.bearing)} ${t('meet.bearingDeg', { n: Math.round(p.bearing) })}`;
    return '';
  }

  function badge(text, cls = '') {
    return el('span', { class: 'meet-badge' + (cls ? ` ${cls}` : '') }, text);
  }

  function positionLabel(p) {
    const keys = {
      locating: 'positionLocating', fresh: 'positionFresh', weak: 'positionWeak',
      stale: 'positionStale', paused: 'positionPaused'
    };
    return t(`meet.${keys[p?.positionStatus] || keys.locating}`);
  }

  function networkLabel(p) {
    if (p?.networkStatus === 'left') return t('meet.networkLeft');
    if (p?.networkStatus === 'offline') {
      return p.contactAge != null
        ? t('meet.networkOfflineAge', { s: Math.ceil(p.contactAge / 1000) })
        : t('meet.networkOffline');
    }
    return t('meet.networkOnline');
  }

  function fixUpdateText(p) {
    if (p?.fixAge == null) return '';
    const seconds = Math.max(0, Math.floor(p.fixAge / 1000));
    const time = seconds < 5
      ? t('meet.justNow')
      : seconds < 60
        ? t('meet.secondsAgo', { s: seconds })
        : t('meet.minutesAgo', { m: Math.floor(seconds / 60) });
    return t('meet.positionUpdated', { time });
  }

  function statusBadges(p) {
    const badges = [];
    if (p?.networkStatus === 'left') badges.push(badge(t('meet.networkLeftShort'), 'left'));
    else if (p?.networkStatus === 'offline') badges.push(badge(t('meet.networkOfflineShort'), 'offline'));
    if (p?.positionStatus === 'weak') badges.push(badge(t('meet.positionWeakShort'), 'weak'));
    else if (p?.positionStatus === 'stale') badges.push(badge(t('meet.positionStaleShort'), 'stale'));
    else if (p?.positionStatus === 'paused') badges.push(badge(t('meet.positionPausedShort'), 'paused'));
    if (p?.fixApprox) badges.push(el('span', { class: 'meet-badge approx', title: t('meet.fixApprox') }, '~'));
    if (p?.shareTo === false) badges.push(badge(t('meet.hiddenPeerShort'), 'hidden'));
    if (p?.legacy) badges.push(badge(t('meet.legacyPeerShort'), 'legacy'));
    return badges;
  }

  function subForPeer(p) {
    const bits = [networkLabel(p), positionLabel(p)];
    const updated = fixUpdateText(p);
    if (updated) bits.push(updated);
    if (p.fixApprox) bits.push(t('meet.fixApprox'));
    if (p.distance != null) bits.push(fmtDist(p.distance));
    if (p.goalDistance != null) bits.push(t('meet.goalDistanceShort', { dist: fmtDist(p.goalDistance) }));
    const b = bearingText(p);
    if (b) bits.push(b);
    return bits.join(' · ');
  }

  function selfRow(s) {
    const self = s.self || {};
    const sub = [];
    if (s.geoError) sub.push(s.geoError === 'denied' ? t('meet.statusGpsDenied') : t('meet.gpsUnavailableHint'));
    else sub.push(positionLabel(self));
    const updated = fixUpdateText(self);
    if (updated) sub.push(updated);
    if (self.goalDistance != null) sub.push(t('meet.goalDistanceShort', { dist: fmtDist(self.goalDistance) }));
    return el('div', { class: 'meet-peer-row self' },
      el('span', { class: 'meet-peer-dot', style: { background: self.color || 'var(--accent)' } }),
      el('div', { class: 'meet-peer-main' },
        el('div', { class: 'meet-peer-name' },
          el('span', { class: 'mp-name' }, self.name || t('meet.me')),
          badge(t('meet.me')), s.isHost ? badge(t('meet.hostBadge'), 'host') : null,
          ...statusBadges(self)),
        el('div', { class: 'meet-peer-sub' }, sub.join(' · ')))
    );
  }

  function peerRow(s, p) {
    const main = el('div', { class: 'meet-peer-main', onclick: () => { if (p.networkStatus !== 'left') flyPeer(p.id); } },
      el('div', { class: 'meet-peer-name' },
        el('span', { class: 'mp-name' }, p.name),
        p.isHost ? badge(t('meet.hostBadge'), 'host') : null,
        ...statusBadges(p)),
      el('div', { class: 'meet-peer-sub' }, subForPeer(p))
    );
    const actions = el('div', { class: 'meet-peer-actions' });
    const activeRoute = s.route?.peerId === p.id;
    const loadingRoute = !!s.route?.loading && s.route.peerId === p.id;
    const routeBtn = el('button', {
      class: 'iconbtn meet-row-btn' + (activeRoute ? ' active' : ''),
      type: 'button',
      title: activeRoute ? t('meet.routeClear') : t('meet.route'),
      'aria-label': activeRoute ? t('meet.routeClear') : t('meet.route'),
      disabled: loadingRoute || p.positionStatus !== 'fresh' || p.networkStatus === 'left' || s.self?.positionStatus !== 'fresh'
    }, icon('routeFwd', 17));
    routeBtn.onclick = async (e) => {
      e.stopPropagation();
      if (loadingRoute) return;
      if (activeRoute) { meet.clearRoute(); return; }
      const route = await meet.route(p.id);
      if (route) toast(t('meet.routeDone', { dist: fmtDist(route.distance) }), 'ok');
      else toast(t('meet.routeFail'), 'err');
    };
    actions.append(routeBtn);
    if (p.networkStatus !== 'left') {
      const visible = p.shareTo !== false;
      const visBtn = el('button', {
        class: 'iconbtn meet-row-btn' + (visible ? '' : ' muted'),
        type: 'button',
        title: visible ? t('meet.hideFromPeer', { name: p.name }) : t('meet.showToPeer', { name: p.name }),
        'aria-label': visible ? t('meet.hideFromPeer', { name: p.name }) : t('meet.showToPeer', { name: p.name }),
        'aria-pressed': String(!visible),
        onclick: (e) => {
          e.stopPropagation();
          const done = meet.setPeerVisibility(p.id, !visible);
          toast(t(done
            ? (visible ? 'meet.visibilityOff' : 'meet.visibilityOn')
            : 'meet.visibilityFail', { name: p.name }), done ? (visible ? 'warn' : 'ok') : 'err');
        }
      }, icon(visible ? 'eye' : 'eyeOff', 17));
      actions.append(visBtn);
    }
    if (s.isHost && p.networkStatus !== 'left') {
      const kickBtn = el('button', {
        class: 'iconbtn meet-row-btn danger', type: 'button',
        title: t('meet.kick'), 'aria-label': t('meet.kick'),
        onclick: async (e) => { e.stopPropagation(); await kickPeer(p); }
      }, icon('x', 16));
      actions.append(kickBtn);
    }
    return el('div', {
      class: 'meet-peer-row' + (p.stale ? ' stale' : '')
        + ` network-${p.networkStatus} position-${p.positionStatus}`
    }, el('span', { class: 'meet-peer-dot', style: { background: p.color } }), main, actions);
  }

  function warningBanner(key, text, action = null) {
    return el('div', { class: 'meet-warn' },
      el('span', { class: 'mi' }, icon(key, 16)),
      el('div', { class: 'mt' }, text),
      action || null);
  }

  function flyPoint(lat, lon) {
    if (lat == null || lon == null) return;
    map?.flyTo(lat, lon, Math.max(map.map?.getZoom?.() || 14, 15));
  }

  function goalCard(s) {
    const goal = s.goal;
    if (!goal) return null;
    const label = goal.label || t('meet.goalDefault');
    const clearBtn = s.isHost ? el('button', {
      class: 'iconbtn meet-row-btn danger', type: 'button',
      title: t('meet.goalClear'), 'aria-label': t('meet.goalClear'),
      onclick: async (event) => {
        event.stopPropagation();
        const ok = await confirmModal({
          title: t('meet.goalClear'),
          message: t('meet.goalClearConfirm'),
          confirmText: t('meet.goalClear'),
          danger: true
        });
        if (!ok) return;
        const done = await meet.clearGoal();
        toast(t(done ? 'meet.goalClearedDone' : 'meet.goalClearFail'), done ? 'ok' : 'err');
      }
    }, icon('x', 15)) : null;
    return el('div', {
      class: 'meet-goal-card', role: 'button', tabindex: '0',
      onclick: () => flyPoint(goal.lat, goal.lon),
      onkeydown: (event) => { if (event.key === 'Enter') flyPoint(goal.lat, goal.lon); }
    },
    el('span', { class: 'mcg-ic' }, icon('flag', 17)),
    el('div', { class: 'mcg-main' },
      el('div', { class: 'mcg-t' }, t('meet.goalCardTitle', { label })),
      el('div', { class: 'mcg-d' },
        [t('meet.goalSetBy', { name: goal.byName }), goal.distance != null ? fmtDist(goal.distance) : '']
          .filter(Boolean).join(' · '))),
    el('span', { class: 'mcg-fit' }, icon('fit', 15)),
    clearBtn);
  }

  function spreadCard(s) {
    if (!s.spread || s.spread.count < 2) return null;
    return el('div', { class: 'meet-spread-card' },
      el('span', { class: 'msc-ic' }, icon('meet', 16)),
      el('div', { class: 'msc-main' },
        el('div', { class: 'msc-t' }, t('meet.spreadValue', {
          dist: fmtDist(s.spread.maxMeters), n: s.spread.count
        })),
        el('div', { class: 'msc-d' }, t('meet.spreadHint'))),
      el('button', {
        class: 'iconbtn meet-row-btn', type: 'button',
        title: t('meet.spreadFit'), 'aria-label': t('meet.spreadFit'),
        onclick: () => map?.fitMeet(70, true)
      }, icon('fit', 15)));
  }

  function markerSection(s) {
    if (!s.markers.length) return null;
    const list = el('div', { class: 'meet-marker-list' });
    for (const marker of s.markers) {
      const typeLabel = t(`meet.markerType.${marker.type}`);
      const remaining = Math.max(1, Math.ceil((marker.remainingMs || 0) / 60_000));
      const sub = [
        marker.label ? typeLabel : '',
        t('meet.markerBy', { name: marker.byName }),
        marker.distance != null ? fmtDist(marker.distance) : '',
        t('meet.markerRemaining', { m: remaining })
      ].filter(Boolean).join(' · ');
      const row = el('div', {
        class: `meet-marker-row marker-${marker.type}`,
        role: 'button', tabindex: '0',
        onclick: () => flyPoint(marker.lat, marker.lon),
        onkeydown: (event) => { if (event.key === 'Enter') flyPoint(marker.lat, marker.lon); }
      },
      el('span', { class: 'mmr-ic' }, icon(MARKER_ICONS[marker.type] || 'pin', 15)),
      el('div', { class: 'mmr-main' },
        el('div', { class: 'mmr-t' }, marker.label || typeLabel),
        el('div', { class: 'mmr-d' }, sub)),
      marker.mine ? el('button', {
        class: 'iconbtn meet-row-btn danger', type: 'button',
        title: t('meet.markerDelete'), 'aria-label': t('meet.markerDelete'),
        onclick: async (event) => {
          event.stopPropagation();
          const done = await meet.deleteMarker(marker.id);
          toast(t(done ? 'meet.markerDeleted' : 'meet.markerDeleteFail'), done ? 'ok' : 'err');
        }
      }, icon('trash', 14)) : null);
      list.append(row);
    }
    return el('div', { class: 'meet-marker-section' },
      el('div', { class: 'mms-head' }, icon('pin', 14), t('meet.markersTitle', { n: s.markers.length })),
      list);
  }

  function renderPanel(s) {
    if (!s.active) {
      panel.classList.remove('show');
      panelFoot.innerHTML = '';
      panelBody.innerHTML = '';
      map?.updateViewportInset();
      return;
    }
    panel.classList.add('show');
    panel.classList.toggle('collapsed', panelCollapsed);
    panelHead.setAttribute('aria-expanded', panelCollapsed ? 'false' : 'true');
    const activeCount = s.peers.filter((p) => p.networkStatus !== 'left').length;
    peerCountEl.textContent = t('meet.peerCount', { n: activeCount, count: activeCount });
    const nearest = s.self?.positionStatus === 'fresh'
      ? s.peers.find((p) => p.networkStatus !== 'left' && p.positionStatus === 'fresh' && p.distance != null)
      : null;
    nearestEl.textContent = nearest
      ? t('meet.nearest', { name: nearest.name, dist: fmtDist(nearest.distance) })
      : t('meet.noPeersHint');
    const scrollTop = panelBody.scrollTop;
    panelBody.innerHTML = '';
    panelBody.append(selfRow(s));
    if (s.peers.length) {
      for (const p of s.peers) panelBody.append(peerRow(s, p));
    } else {
      panelBody.append(el('div', { class: 'meet-peer-empty' },
        el('span', { class: 'me-ic' }, icon('meet', 22)),
        el('div', { class: 'me-t' }, t('meet.noPeers')),
        el('div', { class: 'me-d' }, t('meet.noPeersHint')),
        el('button', { class: 'btn sm primary', onclick: openShareSheet }, icon('share', 15), t('meet.copyLink'))
      ));
    }
    if (s.incompatiblePeers?.length) {
      const text = t('meet.incompatiblePeers', { n: s.incompatiblePeers.length })
        + (s.updateRequired ? ` ${t('meet.incompatibleUpdate')}` : '');
      panelBody.append(warningBanner('shield', text));
    }
    const hiddenPeers = Number(s.security?.hiddenPeers) || 0;
    if (s.keyEpoch > 0 || hiddenPeers > 0) {
      panelBody.append(el('div', { class: 'meet-security-note' },
        icon('shield', 15),
        el('div', { class: 'msn-main' },
          el('div', { class: 'msn-t' }, s.keyEpoch > 0
            ? t('meet.securityEpoch', { n: s.keyEpoch })
            : t('meet.hiddenSharing')),
          el('div', { class: 'msn-d' },
            [s.keyEpoch > 0 ? t('meet.securityEpochHint') : '',
            hiddenPeers > 0 ? t('meet.hiddenPeers', { n: hiddenPeers }) : '']
              .filter(Boolean).join(' · ')))));
    }
    for (const card of [goalCard(s), spreadCard(s), markerSection(s)]) {
      if (card) panelBody.append(card);
    }
    if (s.relayState === 'error' || s.relayState === 'reconnecting') {
      panelBody.append(warningBanner('warn', t('meet.relayErrorHint'),
        el('button', { class: 'btn sm ghost', onclick: () => navigate('settings', 'relay') }, t('meet.relaySettings'))));
    }
    if (s.geoError) {
      panelBody.append(warningBanner('pin', s.geoError === 'denied' ? t('meet.gpsDeniedHint') : t('meet.gpsUnavailableHint'),
        el('button', { class: 'btn sm ghost', onclick: () => meet.retryGeo() }, t('meet.retryGps'))));
    } else if (s.self?.positionStatus === 'weak') {
      panelBody.append(warningBanner('warn', s.self.weakGpsReason === 'accuracy'
        ? t('meet.weakGpsAccuracy', { acc: Math.round(s.self.acc || 0) })
        : t('meet.weakGpsTrend')));
    } else if (s.self?.positionStatus === 'stale') {
      panelBody.append(warningBanner('warn', t('meet.selfPositionStale')));
    }
    if (s.route?.loading) {
      const p = s.peers.find((x) => x.id === s.route.peerId);
      panelBody.append(el('div', { class: 'meet-route-note' }, icon('routeFwd', 15),
        `${t('meet.routeLoading')}${p ? ' · ' + p.name : ''}`));
    } else if (s.route) {
      const p = s.peers.find((x) => x.id === s.route.peerId);
      panelBody.append(el('div', { class: 'meet-route-note' },
        icon('routeFwd', 15),
        el('div', { class: 'mr-txt' },
          el('div', {}, `${t('meet.routeHint')}${p ? ' · ' + p.name : ''} · ${fmtDist(s.route.distance)}`),
          el('div', { class: 'mr-d' }, t('meet.routePrivacy'))),
        el('button', { class: 'iconbtn meet-row-btn', title: t('meet.routeClear'), onclick: () => meet.clearRoute() }, icon('x', 15))));
    }
    panelBody.scrollTop = scrollTop;
    renderFoot(s);
    map?.updateViewportInset();
  }

  function renderFoot(s) {
    panelFoot.innerHTML = '';
    const remainder = Math.max(0, s.expiresAt - Date.now());
    const countdown = el('span', {
      class: 'meet-countdown', 'data-countdown': '',
      title: t('meet.shareRemainingHint')
    }, `${t('meet.shareRemaining')} ${fmtDuration(remainder)}`);
    const footTop = el('div', { class: 'mp-foot-top' }, countdown,
      el('span', { class: 'meet-foot-privacy' }, t('meet.footerPrivacy')));
    const pauseBtn = el('button', {
      class: 'btn sm ghost', onclick: () => meet.setSharing(!s.sharing)
    }, icon(s.sharing ? 'pause' : 'play', 14), s.sharing ? t('meet.pauseSharing') : t('meet.resumeSharing'));
    const leaveBtn = el('button', {
      class: 'btn sm ghost meet-leave', onclick: leaveMeetFlow
    }, icon('x', 14), t('meet.leave'));
    const expiry = s.inviteExpiresAt
      ? el('div', {
        class: 'meet-invite-expiry' + (s.inviteExpired ? ' expired' : ''),
        title: new Date(s.inviteExpiresAt).toLocaleString(languageTag(currentLang()))
      }, icon(s.inviteExpired ? 'warn' : 'clock', 13),
      s.inviteExpired
        ? t('meet.inviteExpired')
        : t('meet.inviteExpiresAt', {
          time: new Date(s.inviteExpiresAt).toLocaleString(languageTag(currentLang()), {
            month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
          })
        }))
      : null;
    panelFoot.append(footTop, expiry, el('div', { class: 'mp-foot-actions' }, pauseBtn, leaveBtn));
  }

  function updateCountdown(remaining?: number) {
    const elCountdown = panel.querySelector('[data-countdown]');
    if (!elCountdown || !snap.active) return;
    const ms = remaining != null ? remaining : Math.max(0, snap.expiresAt - Date.now());
    elCountdown.textContent = `${t('meet.shareRemaining')} ${fmtDuration(ms)}`;
  }

  function renderTop(s) {
    if (!s.active) {
      top.classList.remove('show');
      tools.classList.remove('show');
      shareBtn.disabled = true;
      return;
    }
    top.classList.add('show');
    tools.classList.add('show');
    shareBtn.disabled = false;
    codeText.textContent = s.roomLabel ? `#${s.roomLabel}` : '';
    const n = s.peers.filter((p) => p.networkStatus !== 'left').length;
    let cls = '';
    let text = t('meet.statusConnecting');
    if (s.relayState === 'connected') {
      cls = 'ok';
      text = t('meet.statusLive') + (n ? ` · ${t('meet.peerCount', { n, count: n })}` : '');
    } else if (s.relayState === 'reconnecting') {
      cls = 'probing';
      text = t('meet.statusReconnecting');
    } else if (s.relayState === 'error') {
      cls = 'bad';
      text = t('meet.statusError');
    } else {
      cls = 'probing';
    }
    statusDot.className = `dot ${cls}`;
    statusTxt.textContent = text;
    statusChip.title = s.relayError ? `${t('meet.relayErrorHint')} (${s.relayError})` : text;
  }

  function syncMap(s) {
    if (!s.active) {
      cancelGoalPicker();
      map?.clearMeetData();
      map?.clearPosition();
      lastFitKey = '';
      fitWaitingKey = '';
      lastCode = '';
      return;
    }
    if (s.code !== lastCode) {
      lastCode = s.code;
      lastFitKey = '';
      fitWaitingKey = '';
      cancelGoalPicker();
    }
    if (!s.isHost) cancelGoalPicker();
    if (!map) {
      if (!view.classList.contains('active')) return;
      ensureMap();
    }
    map.setMeetData({ self: s.self, peers: s.peers, route: s.route, markers: s.markers, goal: s.goal });
    maybeAutoFit();
  }

  function maybeAutoFit() {
    if (!snap.active || !map) return;
    const key = meetFitKey(snap.self, snap.peers, snap.markers, snap.goal);
    if (key === lastFitKey) return;
    if (!map.map?.isStyleLoaded()) {
      if (fitWaitingKey === key) return;
      fitWaitingKey = key;
      map.map?.once('load', () => {
        fitWaitingKey = '';
        maybeAutoFit();
      });
      return;
    }
    fitWaitingKey = '';
    lastFitKey = key;
    map.fitMeet();
  }

  function applySnapshot(s) {
    snap = s;
    if (s.active && s.hostId) {
      if (lastHostId && s.hostId !== lastHostId) {
        const hostName = s.isHost ? (s.self?.name || t('meet.me'))
          : (s.peers.find((p) => p.id === s.hostId)?.name || s.hostId);
        toast(t('meet.hostChangedToast', { name: hostName }), 'info', 3400);
      }
      lastHostId = s.hostId;
    } else if (!s.active) {
      lastHostId = '';
    }
    if (!s.active) closeChat();
    view.classList.toggle('meet-active', !!s.active);
    empty.style.display = s.active ? 'none' : 'flex';
    updateChatBadge(s);
    renderTop(s);
    renderPanel(s);
    syncMap(s);
    updateCountdown();
  }

  function togglePanel() {
    if (!snap.active) return;
    panelCollapsed = !panelCollapsed;
    panel.classList.toggle('collapsed', panelCollapsed);
    panelHead.setAttribute('aria-expanded', panelCollapsed ? 'false' : 'true');
    map?.updateViewportInset();
  }

  function toggleFollow() {
    if (!snap.active) return;
    if (!snap.self || snap.self.positionStatus !== 'fresh') {
      meet.retryGeo();
      toast(t('meet.gpsUnavailableHint'), 'warn');
      return;
    }
    map.setFollow(!map.follow);
    followBtn.classList.toggle('active', map.follow);
  }

  function flyPeer(id) {
    const s = getMeetSnapshot();
    const p = s.peers.find((x) => x.id === id);
    if (!p || p.networkStatus === 'left' || p.lat == null || p.lon == null) return;
    if (p.positionStatus !== 'fresh') toast(t('meet.lastKnownPosition'), 'warn', 2200);
    map.flyTo(p.lat, p.lon, Math.max(map.map?.getZoom?.() || 14, 14));
  }

  async function copyText(text: string, quiet = false) {
    try {
      await navigator.clipboard.writeText(text);
      if (!quiet) toast(t('common.copied'), 'ok');
      return true;
    } catch {
      try {
        const ta = el('textarea', { style: { position: 'fixed', left: '-9999px', top: '0' } });
        ta.value = text;
        document.body.append(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (ok) {
          if (!quiet) toast(t('common.copied'), 'ok');
          return true;
        }
      } catch { /* fall through */ }
    }
    if (!quiet) toast(t('meet.copyFail'), 'err');
    return false;
  }

  function drawShareQr(canvas, url) {
    const size = 256;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    drawQr(ctx, url, 0, 0, size);
  }

  function openShareSheet() {
    const s = getMeetSnapshot();
    if (!s.active) return;
    let m;
    const canvas = el('canvas', { class: 'meet-qr-canvas', 'aria-label': t('meet.qrHint') });
    const copyCodeBtn = el('button', { class: 'btn sm' }, icon('download', 14), t('meet.copyCode'));
    copyCodeBtn.onclick = () => copyText(s.invite);
    const copyLinkBtn = el('button', { class: 'btn sm primary' }, icon('share', 14), t('meet.copyLink'));
    copyLinkBtn.onclick = () => copyText(s.link);
    const nativeBtn = el('button', { class: 'btn sm' }, icon('share', 14), t('meet.shareLink'));
    nativeBtn.onclick = async () => {
      const shared = await nativeShare({ title: t('meet.title'), text: t('meet.shareHint'), url: s.link });
      if (shared) return;
      const ok = await copyText(s.link, true);
      if (ok) toast(t('meet.shareNotSupported'), 'info', 3000);
      else toast(t('meet.copyFail'), 'err');
    };
    const expiryNote = s.inviteExpiresAt
      ? el('div', { class: 'meet-invite-note' + (s.inviteExpired ? ' expired' : '') },
        icon(s.inviteExpired ? 'warn' : 'clock', 14),
        el('div', {},
          s.inviteExpired
            ? t('meet.inviteExpired')
            : t('meet.inviteExpiresAt', { time: new Date(s.inviteExpiresAt).toLocaleString(languageTag(currentLang())) }),
          el('div', { class: 'min' }, t('meet.inviteExpiryHint'))))
      : null;
    const sharingNote = el('div', { class: 'meet-invite-note' },
      icon('clock', 14),
      el('div', {},
        t('meet.shareRemainingNote', { time: fmtDuration(Math.max(0, s.expiresAt - Date.now())) }),
        el('div', { class: 'min' }, t('meet.shareRemainingHint'))));
    const body = el('div', { class: 'meet-share' },
      el('div', { class: 'meet-room-label' }, t('meet.roomLabel', { room: s.roomLabel })),
      el('div', { class: 'meet-code-big' }, s.invite),
      el('div', { class: 'meet-share-code-actions' }, copyCodeBtn),
      expiryNote,
      sharingNote,
      el('div', { class: 'meet-code-key-note' }, t('meet.codeAsKey')),
      el('div', { class: 'meet-qr-frame' }, canvas, el('div', { class: 'meet-qr-hint' }, t('meet.qrHint'))),
      el('div', { class: 'meet-share-actions' }, copyLinkBtn, nativeBtn),
      el('div', { class: 'meet-link-box', title: s.link }, s.link),
      el('div', { class: 'meet-share-note' }, icon('shield', 15), el('div', {}, t('meet.shareHint'))),
      el('div', { class: 'meet-share-note faint' }, icon('info', 15), el('div', {}, t('meet.linkNote') + ' ' + t('meet.publicNote'))),
      el('div', { class: 'meet-share-warn' }, t('meet.expiryWarning'))
    );
    if (s.isHost) {
      const resetBtn = el('button', { class: 'btn sm ghost meet-reset-btn' }, icon('refresh', 14), t('meet.resetCode'));
      resetBtn.onclick = async () => {
        const ok = await confirmModal({
          title: t('meet.resetCode'),
          message: t('meet.resetConfirm'),
          confirmText: t('meet.resetCode'),
          danger: true
        });
        if (!ok) return;
        await meet.reset();
        m?.close();
        toast(t('meet.resetDone'), 'ok', 3500);
        openShareSheet();
      };
      body.append(el('div', { class: 'meet-share-manage' },
        el('div', { class: 'msm-title' }, t('meet.hostManage')),
        resetBtn,
        el('div', { class: 'msm-hint' }, t('meet.resetHint'))));
    }
    m = modal({
      title: t('meet.shareTitle'),
      body,
      footer: [el('button', { class: 'btn ghost', onclick: () => m.close() }, t('common.close'))]
    });
    drawShareQr(canvas, s.link);
  }

  function openMarkerSheet() {
    const s = getMeetSnapshot();
    if (!s.active) return;
    let m;
    let busy = false;
    const labelInp = el('input', {
      type: 'text', maxlength: String(MEET_MARKER_LABEL_MAX),
      placeholder: t('meet.markerLabelPlaceholder'), 'aria-label': t('meet.markerLabel')
    });
    const ttlSel = el('select', { style: { width: '130px' } });
    for (const mins of MEET_MARKER_TTL_OPTIONS) {
      ttlSel.append(el('option', { value: mins }, t('meet.markerTtlOption', { m: mins })));
    }
    ttlSel.value = String(get('meetMarkerTtlMin') || 30);
    const grid = el('div', { class: 'meet-marker-grid' });
    for (const type of MEET_MARKER_TYPES) {
      const btn = el('button', {
        class: `meet-marker-choice marker-${type}`, type: 'button'
      }, el('span', { class: 'mmc-ic' }, icon(MARKER_ICONS[type], 18)),
      el('span', { class: 'mmc-label' }, t(`meet.markerType.${type}`)));
      btn.onclick = async () => {
        if (busy) return;
        const current = getMeetSnapshot();
        if (current.self?.positionStatus !== 'fresh') {
          toast(t('meet.markerNoFix'), 'warn', 3000);
          return;
        }
        busy = true;
        btn.classList.add('busy');
        btn.disabled = true;
        const ok = await meet.sendMarker({
          type,
          label: labelInp.value,
          ttlMin: Number(ttlSel.value) || 30
        });
        busy = false;
        btn.classList.remove('busy');
        btn.disabled = false;
        if (ok) {
          m?.close();
          toast(t('meet.markerAdded'), 'ok');
        } else if (Date.now() >= rateLimitedUntil) {
          toast(t('meet.markerAddFail'), 'err', 3200);
        }
      };
      grid.append(btn);
    }
    const fresh = s.self?.positionStatus === 'fresh';
    const body = el('div', { class: 'meet-marker-sheet' },
      el('div', { class: 'meet-sheet-note' }, icon('pin', 16), el('div', {}, t('meet.markerSubtitle'))),
      fresh ? null : el('div', { class: 'meet-inline-warn' }, icon('warn', 15), t('meet.markerNoFix')),
      el('div', { class: 'field' },
        el('label', {}, t('meet.markerLabel')), labelInp,
        el('div', { class: 'hint' }, t('meet.markerLabelHint', { n: MEET_MARKER_LABEL_MAX }))),
      el('div', { class: 'field' },
        el('label', {}, t('meet.markerTtl')), ttlSel,
        el('div', { class: 'hint' }, t('meet.markerTtlHint'))),
      grid);
    m = modal({
      title: t('meet.markerTitle'),
      body,
      footer: [el('button', { class: 'btn ghost', onclick: () => m.close() }, t('common.close'))]
    });
    setTimeout(() => labelInp.focus(), 80);
  }

  function cancelGoalPicker() {
    if (!pickerCode) return;
    pickerCode = '';
    pickerLabel = '';
    map?.setMapPickMode(false);
    goalBtn.classList.remove('active');
    goalBtn.setAttribute('aria-pressed', 'false');
  }

  function startGoalPicker(label: string) {
    const current = getMeetSnapshot();
    if (!current.active || !current.isHost) return;
    cancelGoalPicker();
    pickerCode = current.code;
    pickerLabel = label;
    const target = ensureMap();
    target.setMapPickMode(true);
    goalBtn.classList.add('active');
    goalBtn.setAttribute('aria-pressed', 'true');
    toast(t('meet.goalPickHint'), 'info', 4200);
  }

  async function handleGoalMapPick(lon: number, lat: number) {
    if (!pickerCode) return;
    const code = pickerCode;
    const label = pickerLabel;
    cancelGoalPicker();
    const latest = getMeetSnapshot();
    if (!latest.active || !latest.isHost || latest.code !== code) return;
    const ok = await meet.setGoal({ lat, lon, label });
    if (ok) toast(t('meet.goalSetDone'), 'ok');
    else if (Date.now() >= rateLimitedUntil) toast(t('meet.goalSetFail'), 'err', 3200);
  }

  function openGoalSheet() {
    const s = getMeetSnapshot();
    if (!s.active) return;
    let m;
    const labelInp = el('input', {
      type: 'text', maxlength: String(MEET_MARKER_LABEL_MAX),
      value: s.goal?.label || '', placeholder: t('meet.goalLabelPlaceholder'),
      'aria-label': t('meet.goalLabel')
    });
    const setBtn = el('button', { class: 'btn primary' }, icon('flag', 16), t('meet.goalSetHere'));
    setBtn.onclick = async () => {
      const current = getMeetSnapshot();
      if (current.self?.positionStatus !== 'fresh') {
        toast(t('meet.goalNoFix'), 'warn', 3000);
        return;
      }
      setBtn.disabled = true;
      setBtn.replaceChildren(icon('clock', 16), t('meet.settingGoal'));
      const ok = await meet.setGoal({ label: labelInp.value });
      setBtn.disabled = false;
      setBtn.replaceChildren(icon('flag', 16), t('meet.goalSetHere'));
      if (ok) {
        m?.close();
        toast(t('meet.goalSetDone'), 'ok');
      } else if (Date.now() >= rateLimitedUntil) {
        toast(t('meet.goalSetFail'), 'err', 3200);
      }
    };
    const pickBtn = el('button', {
      class: 'btn ghost', type: 'button',
      onclick: () => { m?.close(); startGoalPicker(labelInp.value); }
    }, icon('map', 16), t('meet.goalPickMap'));
    const goalSummary = s.goal ? el('div', { class: 'meet-goal-summary' },
      el('div', { class: 'mgs-head' }, icon('flag', 17), el('div', { class: 'mgs-t' }, s.goal.label || t('meet.goalDefault'))),
      el('div', { class: 'mgs-d' },
        [t('meet.goalSetBy', { name: s.goal.byName }),
        s.goal.distance != null ? t('meet.goalDistanceShort', { dist: fmtDist(s.goal.distance) }) : '']
          .filter(Boolean).join(' · '))) : null;
    const body = el('div', { class: 'meet-goal-sheet' },
      goalSummary,
      s.isHost
        ? el('div', {},
          el('div', { class: 'meet-sheet-note' }, icon('flag', 16), el('div', {}, t('meet.goalSubtitle'))),
          s.self?.positionStatus === 'fresh' ? null : el('div', { class: 'meet-inline-warn' }, icon('warn', 15), t('meet.goalNoFix')),
          el('div', { class: 'field' },
            el('label', {}, t('meet.goalLabel')), labelInp,
            el('div', { class: 'hint' }, t('meet.goalLabelHint'))),
          el('div', { class: 'meet-goal-actions' }, setBtn, pickBtn))
        : el('div', { class: 'meet-sheet-note faint' }, icon('info', 16), el('div', {}, t('meet.goalHostOnly'))));
    m = modal({
      title: t('meet.goalTitle'),
      body,
      footer: [el('button', { class: 'btn ghost', onclick: () => m.close() }, t('common.close'))]
    });
  }

  function openCreate() {
    let m;
    const nameInp = el('input', { type: 'text', value: get('meetName') || '', placeholder: t('meet.namePlaceholder'), maxlength: '20' });
    const expSel = el('select', { style: { width: '120px' } });
    for (const [v, key] of [[60, 'expiry1h'], [120, 'expiry2h'], [240, 'expiry4h'], [480, 'expiry8h']]) {
      expSel.append(el('option', { value: v }, t(`meet.${key}`)));
    }
    expSel.value = String(get('meetExpiryMin') || 120);
    const inviteSel = el('select', { style: { width: '120px' } });
    for (const [v, key] of [[60, 'inviteExpiry1h'], [360, 'inviteExpiry6h'], [1440, 'inviteExpiry24h'], [10080, 'inviteExpiry7d']]) {
      inviteSel.append(el('option', { value: v }, t(`meet.${key}`)));
    }
    inviteSel.value = String(get('meetInviteExpiryMin') || 1440);
    const startBtn = el('button', { class: 'btn primary' }, icon('meet', 16), t('meet.start'));
    const cancelBtn = el('button', { class: 'btn ghost', onclick: () => m.close() }, t('common.cancel'));
    const body = el('div', {},
      el('div', { class: 'field' }, el('label', {}, t('meet.nameLabel')), nameInp, el('div', { class: 'hint' }, t('meet.nameHint'))),
      el('div', { class: 'field' },
        el('label', {}, t('meet.expiryLabel')),
        expSel,
        el('div', { class: 'hint' }, t('meet.expiryNote'))),
      el('div', { class: 'field' },
        el('label', {}, t('meet.inviteExpiryLabel')),
        inviteSel,
        el('div', { class: 'hint' }, t('meet.inviteExpiryNote'))),
      el('div', { class: 'meet-create-note' }, icon('shield', 15),
        el('div', {}, t('meet.expiryWarning') + ' · ' + t('meet.publicNote')))
    );
    startBtn.onclick = async () => {
      const code = startBtn;
      code.disabled = true;
      startBtn.innerHTML = '';
      startBtn.append(icon('clock', 16), t('meet.starting'));
      try {
        const expiryMin = Number(expSel.value) || 120;
        set('meetExpiryMin', expiryMin);
        set('meetInviteExpiryMin', Number(inviteSel.value) || 1440);
        await meet.create({ name: nameInp.value, expiryMin });
        m.close();
        openShareSheet();
      } catch (e) {
        console.warn('meet create failed', e);
        toast(t('meet.createFailed'), 'err', 4500);
        startBtn.disabled = false;
        startBtn.innerHTML = '';
        startBtn.append(icon('meet', 16), t('meet.start'));
      }
    };
    nameInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') startBtn.click(); });
    m = modal({ title: t('meet.create'), body, footer: [cancelBtn, startBtn] });
    setTimeout(() => nameInp.focus(), 60);
  }

  function openJoin(prefill = '') {
    let m;
    const codeInp = el('input', {
      type: 'text', value: prefill || '',
      placeholder: t('meet.codePlaceholder'), maxlength: '512', autocomplete: 'off',
      autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
      style: { fontFamily: 'var(--mono)', letterSpacing: '0.02em' }
    });
    const nameInp = el('input', { type: 'text', value: get('meetName') || '', placeholder: t('meet.namePlaceholder'), maxlength: '20' });
    const joinBtn = el('button', { class: 'btn primary' }, icon('meet', 16), t('meet.join'));
    const cancelBtn = el('button', { class: 'btn ghost', onclick: () => m.close() }, t('common.cancel'));
    const scanCamBtn = el('button', { class: 'btn sm', type: 'button' }, icon('camera', 15), t('meet.scanCamera'));
    const scanImgBtn = el('button', { class: 'btn sm', type: 'button' }, icon('photo', 15), t('meet.scanImage'));
    const acceptScan = (raw: string) => {
      const invite = normalizeMeetInvite(raw);
      if (!invite) {
        const legacy = isLegacyMeetCode(raw);
        toast(legacy ? t('meet.legacyCode') : t('meet.scanInvalid'), legacy ? 'warn' : 'err', legacy ? 5200 : 3500);
        return false;
      }
      codeInp.value = raw.trim();
      codeInp.classList.add('scan-ok');
      setTimeout(() => codeInp.classList.remove('scan-ok'), 1200);
      toast(t('meet.scanOk'), 'ok', 2200);
      return true;
    };
    scanCamBtn.onclick = () => {
      openQrScanner((text) => {
        if (acceptScan(text)) setTimeout(() => nameInp.focus(), 80);
      });
    };
    scanImgBtn.onclick = async () => {
      const file = await filePicker('image/*');
      if (!file) return;
      scanImgBtn.disabled = true;
      try {
        const text = await decodeQrImageFile(file);
        if (!text) { toast(t('meet.scanNotFound'), 'warn', 3600); return; }
        if (acceptScan(text)) setTimeout(() => nameInp.focus(), 80);
      } finally {
        scanImgBtn.disabled = false;
      }
    };
    const body = el('div', {},
      el('div', { class: 'field' }, el('label', {}, t('meet.codeLabel')), codeInp,
        el('div', { class: 'row wrap', style: { marginTop: '8px', gap: '8px' } }, scanCamBtn, scanImgBtn),
        el('div', { class: 'hint' }, t('meet.joinHint'))),
      el('div', { class: 'field' }, el('label', {}, t('meet.nameLabel')), nameInp, el('div', { class: 'hint' }, t('meet.nameHint'))),
      el('div', { class: 'meet-create-note' }, icon('shield', 15),
        el('div', {}, t('meet.expiryWarning') + ' · ' + t('meet.publicNote')))
    );
    joinBtn.onclick = async () => {
      const link = parseMeetLink(codeInp.value);
      const invite = link?.invite || normalizeMeetInvite(codeInp.value);
      if (!invite) {
        const legacy = isLegacyMeetCode(codeInp.value);
        toast(legacy ? t('meet.legacyCode') : t('meet.invalidCode'), 'warn', legacy ? 5200 : 3000);
        codeInp.focus();
        return;
      }
      joinBtn.disabled = true;
      joinBtn.innerHTML = '';
      joinBtn.append(icon('clock', 16), t('meet.starting'));
      try {
        await meet.join(invite, {
          name: nameInp.value,
          inviteExpiresAt: link?.exp || 0,
          inviteSig: link?.sig || ''
        });
        m.close();
      } catch (e: any) {
        console.warn('meet join failed', e);
        const reason = e?.message;
        const legacy = reason === 'legacy-meet-invite';
        const expired = reason === 'meet-invite-expired';
        const badSig = reason === 'meet-invite-signature' || reason === 'meet-invite-invalid';
        toast(
          legacy ? t('meet.legacyCode')
            : expired ? t('meet.inviteExpiredJoin')
              : badSig ? t('meet.inviteBadSignature')
                : t('meet.joinFailed'),
          legacy || expired ? 'warn' : 'err',
          legacy || expired ? 5200 : 4000
        );
        joinBtn.disabled = false;
        joinBtn.innerHTML = '';
        joinBtn.append(icon('meet', 16), t('meet.join'));
      }
    };
    codeInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinBtn.click(); });
    nameInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinBtn.click(); });
    m = modal({ title: t('meet.joinTitle'), body, footer: [cancelBtn, joinBtn] });
    setTimeout(() => codeInp.focus(), 60);
  }

  async function kickPeer(p) {
    const ok = await confirmModal({
      title: t('meet.kickTitle'),
      message: t('meet.kickConfirm', { name: p.name }),
      confirmText: t('meet.kick'),
      danger: true
    });
    if (!ok) return;
    const done = await meet.kick(p.id);
    if (done) toast(t('meet.kicked', { name: p.name }), 'ok');
  }

  async function leaveMeetFlow() {
    const ok = await confirmModal({
      title: t('meet.leave'),
      message: t('meet.leaveConfirm'),
      confirmText: t('meet.leave'),
      danger: true
    });
    if (!ok) return;
    await meet.leave('manual');
  }

  on('meet:state', (s) => applySnapshot(s));
  on('meet:self', (s) => {
    snap = s;
    if (s.active) {
      syncMap(s);
      updateCountdown();
    }
  });
  on('meet:tick', ({ remaining }) => {
    updateCountdown(remaining);
    if (snap.active && Date.now() - lastTickRender >= 5000) {
      lastTickRender = Date.now();
      renderPanel(getMeetSnapshot());
    }
  });
  on('meet:chat', () => {
    const s = getMeetSnapshot();
    updateChatBadge(s);
    if (!chatModal) return;
    if (s.chatUnread) meet.markChatRead();
    chatRefresh?.();
  });
  on('meet:chat:received', () => {
    playChatNotificationSound();
    clearTimeout(chatPingTimer);
    chatBtn.classList.remove('chat-ping');
    requestAnimationFrame(() => chatBtn.classList.add('chat-ping'));
    chatPingTimer = window.setTimeout(() => chatBtn.classList.remove('chat-ping'), 1100);
  });
  on('meet:p2p', ({ type, peerId, fileId, sha256, progress, code }) => {
    if (!chatModal || !fileId || !sha256) return;
    const key = originalKey(peerId, fileId, sha256);
    const transfer = originalTransfers.get(key);
    if (type === 'progress' && transfer?.status === 'loading') {
      transfer.progress = Math.max(transfer.progress, Math.min(99, Number(progress) || 0));
      updateOriginalControl(key);
    } else if (type === 'error' && transfer?.status === 'loading') {
      originalTransfers.set(key, { ...transfer, status: 'error', progress: 0, code });
      updateOriginalControl(key);
    }
  });
  on('meet:peerjoined', ({ name, legacy }) => {
    if (!name) return;
    toast(t(legacy ? 'meet.peerJoinedLegacy' : 'meet.peerJoined', { name }), legacy ? 'warn' : 'info', 3400);
  });
  on('meet:peerleft', ({ name, kicked }) => {
    if (!name) return;
    toast(t(kicked ? 'meet.peerKicked' : 'meet.peerLeft', { name }), 'info', 3000);
  });
  on('meet:incompatible', ({ name, byHost }) => {
    if (byHost || !name) return;
    toast(t('meet.incompatibleRejected', { name }), 'warn', 4400);
  });
  on('meet:ratelimited', ({ kind, retryAfterMs }) => {
    rateLimitedUntil = Date.now() + Math.max(0, Number(retryAfterMs) || 0);
    toast(t(`meet.rateLimited.${kind}`, { s: Math.max(1, Math.ceil((retryAfterMs || 0) / 1000)) }), 'warn', 2800);
  });
  on('meet:marker', ({ action, marker }) => {
    if (action !== 'add' || !marker || marker.by === getMeetSnapshot().self?.id) return;
    toast(t('meet.markerAddedBy', { name: marker.byName || '—' }), 'info', 2600);
  });
  on('meet:goal', ({ action, goal, by }) => {
    if (by === getMeetSnapshot().self?.id) return;
    if (action === 'set') toast(t('meet.goalSetByToast', { label: goal?.label || t('meet.goalDefault') }), 'info', 3000);
    else if (action === 'clear') toast(t('meet.goalClearedToast'), 'info', 2600);
  });
  on('meet:alert', (alert) => {
    let text = '';
    if (alert.kind === 'distance') {
      text = t('meet.alertDistance', { name: alert.name, dist: fmtDist(alert.distance) });
    } else if (alert.kind === 'goal-self') {
      text = t('meet.alertGoalSelf', { dist: fmtDist(alert.distance) });
    } else if (alert.kind === 'goal-peer') {
      text = t('meet.alertGoalPeer', { name: alert.name, dist: fmtDist(alert.distance) });
    }
    if (!text) return;
    toast(text, 'warn', 4800);
    try { navigator.vibrate?.(alert.kind === 'distance' ? [70, 60, 70] : [90]); } catch { /* ignore */ }
  });
  on('meet:ended', ({ reason }) => {
    cancelGoalPicker();
    chatDraft = '';
    chatBtn.classList.remove('chat-notice', 'chat-ping');
    clearTimeout(chatPingTimer);
    closeChat();
    if (reason === 'expired') toast(t('meet.expired'), 'warn', 4200);
    else if (reason === 'kicked') toast(t('meet.kickedOut'), 'warn', 4200);
    else if (reason === 'room-closed') toast(t('meet.roomClosed'), 'warn', 4200);
    else if (reason === 'incompatible') toast(t('meet.incompatibleEnded'), 'warn', 4800);
    else if (reason === 'manual') toast(t('meet.left'), 'ok');
  });
  on('meet:codeReset', () => {
    cancelGoalPicker();
    chatDraft = '';
    closeChat();
    toast(t('meet.resetDone'), 'ok', 3500);
  });

  applySnapshot(snap);
  const activeObserver = typeof MutationObserver !== 'undefined'
    ? new MutationObserver(() => { if (!view.classList.contains('active')) cancelGoalPicker(); })
    : null;
  activeObserver?.observe(view, { attributes: true, attributeFilter: ['class'] });

  return {
    view,
    resize: () => { ensureMap(); map.resize(); },
    refresh: () => applySnapshot(getMeetSnapshot()),
    getMap: () => map,
    destroy: () => {
      activeObserver?.disconnect();
      cancelGoalPicker();
      chatDraft = '';
      chatBtn.classList.remove('chat-notice', 'chat-ping');
      clearTimeout(chatPingTimer);
      closeChat();
      clearTimeout(photoRefTimer);
      map?.clearPhotoRef();
      map?.destroy();
      map = null;
    }
  };
}
