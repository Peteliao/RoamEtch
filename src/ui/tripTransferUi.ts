import { currentLang, t } from '../core/i18n';
import { languageTag } from '../core/language';
import { get } from '../core/settings';
import { emit } from '../core/events';
import { drawTransferQr } from '../core/brand';
import { createFountainEncoder, FountainDecoder, type FountainEncoder } from '../core/fountain';
import { db, listTrips } from '../core/store';
import {
  buildTripTransfer, decodeTripTransfer, findTripTransferConflicts, importTripTransfer,
  tripTransferSummary, TripTransferError, type TripTransferPackage
} from '../core/tripTransfer';
import { el, icon, modal, toast } from './helpers';
import { openQrScanner } from './qrScanner';
import { appState, refreshActiveTrip } from './state';

const TRANSFER_SENDER_LIMIT = 80;
const QR_SIZE = 328;

export interface TripTransferReceiverOptions {
  onImported?: () => void | Promise<void>;
}

type TransferFailure = { code?: string; name?: string };

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function tripName(trip: any) {
  return trip?.name || t('trips.untitled');
}

function tripMeta(trip: any) {
  const date = new Date(trip.createdAt).toLocaleDateString(languageTag(currentLang()));
  const activity = t(`record.activities.${trip.activity || 'hike'}`);
  return `${date} · ${activity}`;
}

function failureText(error: TransferFailure) {
  const code = error?.code || error?.name || '';
  if (code === 'AbortError') return t('tripTransfer.cancelled');
  const key = `tripTransfer.errors.${code}`;
  const localized = t(key);
  return localized === key ? t('tripTransfer.failed') : localized;
}

function showFailure(target: HTMLElement, error: unknown) {
  target.classList.remove('ok');
  target.classList.add('err');
  target.textContent = failureText(error as TransferFailure);
}

async function senderName(signal: AbortSignal): Promise<string | undefined> {
  const preferred = get('syncDeviceName');
  if (signal.aborted) return undefined;
  const configured = String(preferred || '').trim();
  if (configured) return Array.from(configured).slice(0, TRANSFER_SENDER_LIMIT).join('');
  const tripId = appState.tripDetail.open ? appState.tripDetail.tripId : appState.activeTripId;
  if (tripId) {
    const trip = await db.trips.get(tripId);
    if (signal.aborted) return undefined;
    const name = String(trip?.name || '').trim();
    if (name) return Array.from(name).slice(0, TRANSFER_SENDER_LIMIT).join('');
  }
  return undefined;
}

function selectionRow(trip: any, checked: boolean, onToggle: () => void) {
  const input = el('input', { type: 'checkbox' }) as HTMLInputElement;
  input.value = trip.id;
  input.checked = checked;
  input.addEventListener('change', onToggle);
  return el('label', { class: 'trip-transfer-pick' },
    input,
    el('span', { class: 'trip-transfer-pick-text' },
      el('span', { class: 'trip-transfer-pick-name' }, tripName(trip)),
      el('span', { class: 'small faint' }, tripMeta(trip))));
}

function addWakeLock() {
  let release = () => {};
  let stopped = false;
  let requesting = false;
  let sentinel: WakeLockSentinel | null = null;
  const acquire = () => {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> } };
    if (stopped || requesting || sentinel || !nav.wakeLock || document.visibilityState !== 'visible') return;
    requesting = true;
    void nav.wakeLock.request('screen').then((next) => {
      requesting = false;
      if (stopped || sentinel || document.visibilityState !== 'visible') {
        void next.release().catch(() => {});
        return;
      }
      sentinel = next;
      release = () => {
        if (sentinel === next) sentinel = null;
        void next.release().catch(() => {});
      };
      next.addEventListener?.('release', () => { if (sentinel === next) sentinel = null; });
    }).catch(() => { requesting = false; });
  };
  const onVisibility = () => { if (document.visibilityState === 'visible') acquire(); };
  document.addEventListener('visibilitychange', onVisibility);
  acquire();
  return () => {
    if (stopped) return;
    stopped = true;
    document.removeEventListener('visibilitychange', onVisibility);
    release();
  };
}

function drawFrame(canvas: HTMLCanvasElement, encoder: FountainEncoder, index: number) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const renderScale = Math.max(2, dpr);
  const width = Math.round(QR_SIZE * renderScale);
  if (canvas.width !== width || canvas.height !== width) {
    canvas.width = width;
    canvas.height = width;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, width);
  ctx.scale(renderScale, renderScale);
  drawTransferQr(ctx, encoder.frameAt(index), 0, 0, QR_SIZE);
}

async function showSenderQr(ids: string[], sender?: string) {
  const controller = new AbortController();
  const status = el('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' }, t('tripTransfer.preparing'));
  const canvas = el('canvas', {
    class: 'trip-transfer-qr', width: QR_SIZE, height: QR_SIZE,
    role: 'img', 'aria-label': t('tripTransfer.qrAlt'), hidden: true
  }) as HTMLCanvasElement;
  const pauseButton = el('button', { class: 'btn', hidden: true }, icon('pause', 15), t('tripTransfer.pause'));
  const dialog = modal({
    title: t('tripTransfer.sendTitle'),
    body: el('div', { class: 'trip-transfer-sender' },
      el('p', { class: 'small muted transfer-guide' }, t('tripTransfer.sendGuide')),
      el('div', { class: 'trip-transfer-qr-wrap' }, canvas),
      status,
      el('div', { class: 'small faint transfer-stats' }, t('tripTransfer.noMedia'))),
    footer: [pauseButton, el('button', { class: 'btn ghost', onclick: () => dialog.close() }, t('common.close'))],
    onClose: () => {
      controller.abort();
      window.clearInterval(timer);
      window.clearTimeout(nextFrame);
      releaseWakeLock();
    }
  });
  dialog.box.classList.add('trip-transfer-dialog');
  let encoder: FountainEncoder | null = null;
  let index = 0;
  let paused = false;
  let timer = 0;
  let nextFrame = 0;
  let rendering = false;
  const releaseWakeLock = addWakeLock();

  const renderFrame = async () => {
    if (!encoder || paused || controller.signal.aborted || rendering || document.hidden) return;
    rendering = true;
    try {
      drawFrame(canvas, encoder, index);
      index++;
    } catch (error) {
      if (!controller.signal.aborted) {
        dialog.close();
        toast(failureText(error as TransferFailure), 'err');
      }
    } finally {
      rendering = false;
    }
  };
  const schedule = () => {
    window.clearTimeout(nextFrame);
    if (!encoder || paused || controller.signal.aborted) return;
    nextFrame = window.setTimeout(() => {
      void renderFrame().then(() => {
        if (!controller.signal.aborted) schedule();
      });
    }, encoder.frameIntervalMs);
  };
  const setPaused = (value: boolean) => {
    paused = value;
    pauseButton.replaceChildren(icon(value ? 'play' : 'pause', 15), t(value ? 'tripTransfer.resume' : 'tripTransfer.pause'));
    if (value) {
      window.clearInterval(timer);
      window.clearTimeout(nextFrame);
      status.textContent = t('tripTransfer.paused');
    } else {
      timer = window.setInterval(() => {
        const progress = encoder?.meta.chunks || 0;
        status.textContent = t('tripTransfer.sending', { frames: index, chunks: progress });
      }, 1000);
      status.textContent = t('tripTransfer.sending', { frames: index, chunks: encoder?.meta.chunks || 0 });
      void renderFrame().then(() => { if (!controller.signal.aborted) schedule(); });
    }
  };
  pauseButton.addEventListener('click', () => setPaused(!paused));

  try {
    const built = await buildTripTransfer(ids, {
      sender,
      signal: controller.signal,
      onProgress: ({ phase, loaded, total }) => {
        if (controller.signal.aborted) return;
        status.textContent = phase === 'read'
          ? t('tripTransfer.reading')
          : t('tripTransfer.compressing', { p: total ? Math.round(loaded / total * 100) : 0 });
      }
    });
    if (controller.signal.aborted) return;
    encoder = await createFountainEncoder(built.data, {
      sender,
      label: `${built.stats.trips} ${t('tripTransfer.tripUnit')} · ${formatBytes(built.stats.compressedBytes)}`
    });
    if (controller.signal.aborted) return;
    canvas.hidden = false;
    pauseButton.hidden = false;
    (dialog.box.querySelector('.transfer-stats') as HTMLElement).textContent = t('tripTransfer.stats', {
      trips: built.stats.trips,
      points: built.stats.points,
      waypoints: built.stats.waypoints,
      size: formatBytes(built.stats.compressedBytes)
    });
    status.classList.add('ok');
    status.textContent = t('tripTransfer.sending', { frames: index, chunks: encoder.meta.chunks });
    timer = window.setInterval(() => {
      if (!paused) status.textContent = t('tripTransfer.sending', { frames: index, chunks: encoder?.meta.chunks || 0 });
    }, 1000);
    await renderFrame();
    schedule();
  } catch (error) {
    if (controller.signal.aborted) return;
    showFailure(status, error);
    pauseButton.hidden = true;
    canvas.hidden = true;
  }
}

export function openTripTransferSender(initialIds?: string[]): void {
  const controller = new AbortController();
  const selected = new Set((initialIds || []).filter(Boolean));
  const status = el('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' }, t('common.loading'));
  const list = el('div', { class: 'trip-transfer-list' });
  const selectAll = el('button', { class: 'btn sm ghost' }, t('trips.selectAll'));
  const selectNone = el('button', { class: 'btn sm ghost' }, t('trips.selectNone'));
  const generate = el('button', { class: 'btn primary', disabled: true }, icon('share', 15), t('tripTransfer.generate'));
  const dialog = modal({
    title: t('tripTransfer.selectTitle'),
    body: el('div', { class: 'trip-transfer-select' },
      el('div', { class: 'trip-transfer-select-tools' }, selectAll, selectNone, status),
      list),
    footer: [el('button', { class: 'btn ghost', onclick: () => dialog.close() }, t('common.cancel')), generate],
    onClose: () => controller.abort()
  });
  dialog.box.classList.add('trip-transfer-dialog');
  let trips: any[] = [];
  let working = false;

  const updateSelection = () => {
    generate.disabled = !selected.size || working;
    status.textContent = t('tripTransfer.selectedCount', { n: selected.size });
    for (const input of list.querySelectorAll('input[type="checkbox"]') as NodeListOf<HTMLInputElement>) {
      input.checked = selected.has(input.value);
    }
  };
  selectAll.addEventListener('click', () => {
    for (const trip of trips) selected.add(trip.id);
    updateSelection();
  });
  selectNone.addEventListener('click', () => {
    selected.clear();
    updateSelection();
  });
  generate.addEventListener('click', () => {
    if (working || !selected.size) return;
    working = true;
    generate.disabled = true;
    status.textContent = t('tripTransfer.preparing');
    void (async () => {
      try {
        const sender = await senderName(controller.signal);
        if (controller.signal.aborted) return;
        dialog.close();
        await showSenderQr([...selected], sender);
      } catch (error) {
        if (controller.signal.aborted) return;
        showFailure(status, error);
        working = false;
        generate.disabled = false;
      }
    })();
  });

  void listTrips().then((rows) => {
    if (controller.signal.aborted) return;
    trips = rows;
    const existing = new Set(trips.map((trip) => trip.id));
    for (const id of [...selected]) if (!existing.has(id)) selected.delete(id);
    if (!selected.size && trips.length === 1) selected.add(trips[0].id);
    if (initialIds && !selected.size && trips.length) toast(t('tripTransfer.selectionMissing'), 'warn');
    list.replaceChildren(...trips.map((trip) => selectionRow(trip, selected.has(trip.id), () => {
      if (selected.has(trip.id)) selected.delete(trip.id);
      else selected.add(trip.id);
      updateSelection();
    })));
    updateSelection();
  }).catch((error) => {
    if (!controller.signal.aborted) showFailure(status, error);
  });
}

function importSummary(result: Awaited<ReturnType<typeof importTripTransfer>>) {
  const parts = [t('tripTransfer.importedCount', { n: result.imported.length })];
  if (result.copied.length) parts.push(t('tripTransfer.copiedCount', { n: result.copied.length }));
  if (result.skipped.length) parts.push(t('tripTransfer.skippedCount', { n: result.skipped.length }));
  return parts.join(' · ');
}

async function notifyImported(options?: TripTransferReceiverOptions) {
  try {
    await options?.onImported?.();
  } catch (error) {
    console.warn('trip transfer imported but callback failed', error);
  }
  try {
    const activeId = appState.activeTripId;
    if (activeId) await refreshActiveTrip(activeId, { recalc: false, metadataOnly: true });
  } catch (error) {
    console.warn('trip transfer imported but refresh failed', error);
  } finally {
    emit('trip-transfer:imported');
    emit('sync:completed');
  }
}

async function showImportPreview(pkg: TripTransferPackage, options?: TripTransferReceiverOptions) {
  const selected = new Set(pkg.trips.map((trip) => trip.id));
  const summary = tripTransferSummary(pkg);
  const conflictWrap = el('div', { class: 'trip-transfer-conflict', hidden: true });
  const copyInput = el('input', { type: 'checkbox' }) as HTMLInputElement;
  const status = el('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' },
    t('tripTransfer.receivedSummary', {
      trips: summary.trips, points: summary.points, waypoints: summary.waypoints
    }));
  let importing = false;
  let checking = true;
  const importButton = el('button', { class: 'btn primary', disabled: true },
    icon('download', 15), t('tripTransfer.importAction', { n: selected.size }));
  const updateImportButton = () => {
    importButton.disabled = importing || checking || !selected.size;
    importButton.replaceChildren(icon('download', 15), t('tripTransfer.importAction', { n: selected.size }));
  };
  const list = el('div', { class: 'trip-transfer-list' },
    ...pkg.trips.map((trip) => selectionRow(trip, true, () => {
      if (selected.has(trip.id)) selected.delete(trip.id);
      else selected.add(trip.id);
      updateImportButton();
    })));
  const controller = new AbortController();
  const dialog = modal({
    title: t('tripTransfer.receiveTitle'),
    body: el('div', { class: 'trip-transfer-import' },
      pkg.sender ? el('div', { class: 'small muted transfer-sender' }, t('tripTransfer.from', { name: pkg.sender })) : null,
      status,
      el('div', { class: 'small faint transfer-stats' }, t('tripTransfer.importHint')),
      list,
      conflictWrap),
    footer: [el('button', { class: 'btn ghost', onclick: () => dialog.close() }, t('common.cancel')), importButton]
  });
  dialog.box.classList.add('trip-transfer-dialog');
  const originalClose = dialog.close;
  dialog.close = () => {
    controller.abort();
    originalClose();
  };
  importButton.addEventListener('click', async () => {
    if (importing || checking || !selected.size) return;
    importing = true;
    updateImportButton();
    for (const input of list.querySelectorAll('input')) input.disabled = true;
    copyInput.disabled = true;
    status.textContent = t('tripTransfer.importing');
    try {
      const result = await importTripTransfer(pkg, {
        selectedIds: [...selected],
        conflict: copyInput.checked ? 'copy' : 'skip',
        copySuffix: t('tripTransfer.copySuffix'),
        signal: controller.signal
      });
      status.classList.remove('err');
      status.classList.add('ok');
      status.textContent = importSummary(result);
      dialog.close();
      await notifyImported(options);
      toast(importSummary(result), 'ok', 4200);
    } catch (error) {
      showFailure(status, error);
      importing = false;
      updateImportButton();
      for (const input of list.querySelectorAll('input')) input.disabled = false;
      copyInput.disabled = false;
    }
  });
  try {
    const conflicts = await findTripTransferConflicts(pkg);
    if (!dialog.box.isConnected) return;
    conflictWrap.hidden = !conflicts.length;
    conflictWrap.append(
      el('div', { class: 'small' }, t('tripTransfer.conflicts', { n: conflicts.length })),
      el('label', { class: 'trip-transfer-copy-option' }, copyInput,
        el('span', {}, t('tripTransfer.copyConflicts'), el('span', { class: 'small faint transfer-subhint' }, t('tripTransfer.copyConflictsHint')))));
    const conflictIds = new Set(conflicts);
    for (const row of list.children) {
      const input = row.querySelector('input') as HTMLInputElement;
      if (input && conflictIds.has(input.value)) row.classList.add('is-conflict');
    }
    checking = false;
    updateImportButton();
  } catch (error) {
    if (!dialog.box.isConnected) return;
    checking = false;
    showFailure(status, error);
    updateImportButton();
    importButton.disabled = true;
  }
}

export function openTripTransferReceiver(options?: TripTransferReceiverOptions): void {
  const decoder = new FountainDecoder();
  let scanner: ReturnType<typeof openQrScanner> | null = null;
  let closed = false;
  let finishing = false;
  let failed = false;
  let invalidFrames = 0;

  const showError = (message: string) => {
    closed = true;
    failed = true;
    scanner?.close();
    scanner = null;
    const body = el('div', { class: 'trip-transfer-receive-error' },
      el('div', { class: 'sync-status err', role: 'alert' }, message),
      el('div', { class: 'small faint transfer-stats' }, t('tripTransfer.scanGuide')));
    const retryButton = el('button', { class: 'btn primary', onclick: () => {
      dialog.close();
      openTripTransferReceiver(options);
    } }, icon('refresh', 15), t('common.retry'));
    const dialog = modal({
      title: t('tripTransfer.receiveTitle'), body,
      footer: [el('button', { class: 'btn ghost', onclick: () => dialog.close() }, t('common.close')), retryButton]
    });
  };

  const finish = async () => {
    if (finishing || failed || closed) return;
    finishing = true;
    scanner?.close();
    scanner = null;
    const status = el('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' }, t('tripTransfer.verifying'));
    const dialog = modal({
      title: t('tripTransfer.receiveTitle'),
      body: el('div', { class: 'trip-transfer-verifying' }, el('div', { class: 'fp-spinner' }), status),
      footer: [el('button', { class: 'btn ghost', onclick: () => dialog.close() }, t('common.cancel'))]
    });
    try {
      const bytes = await decoder.tryFinish();
      if (!dialog.box.isConnected) return;
      if (!bytes) throw new TripTransferError('trip-transfer-invalid');
      const pkg = await decodeTripTransfer(bytes);
      if (!dialog.box.isConnected) return;
      dialog.close();
      await showImportPreview(pkg, options);
    } catch (error) {
      if (!dialog.box.isConnected) return;
      dialog.close();
      showError(failureText(error));
    }
  };

  const progressText = () => {
    const progress = decoder.progress;
    if (!progress.total) return t('tripTransfer.waitingMetadata');
    if (progress.complete) return t('tripTransfer.recovering', { received: progress.received, total: progress.total, p: 100 });
    return t('tripTransfer.recovering', {
      received: progress.received,
      total: progress.total,
      p: Math.round(progress.received / progress.total * 100)
    });
  };

  scanner = openQrScanner((text) => {
    if (closed || finishing) return;
    const result = decoder.addFrame(text);
    if (result.state === 'complete') {
      void finish();
      return;
    }
    if (result.state === 'ignored' && !decoder.meta) invalidFrames++;
    if (invalidFrames >= 12 && !decoder.meta) {
      showError(t('tripTransfer.noFountainCode'));
    }
  }, {
    title: t('tripTransfer.scanTitle'),
    hint: t('tripTransfer.scanHint'),
    starting: t('tripTransfer.starting'),
    cameraFail: t('tripTransfer.cameraFail'),
    permission: t('tripTransfer.cameraPermission'),
    continuous: true,
    statusText: progressText
  });
}
