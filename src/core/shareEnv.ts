// WeChat / QQ WebView detection and export adaptation [v1.4].
import { t } from './i18n';
import { emit } from './events';
import { triggerDownload, type DownloadResult } from './gpx';
import { isNativeShell } from './platform';
import { exportNativeBlob, shareNativeContent, shareNativeFiles } from './nativeExport';

export const isWeChat = () => /MicroMessenger/i.test(navigator.userAgent);
export const isQQ = () => /QQ\//i.test(navigator.userAgent) && !isWeChat();
export const isEmbeddedWebView = () => isWeChat() || isQQ();

export function wechatFileGuidance() {
  emit('toast', { type: 'warn', msg: t('export.wechatFileHint') });
}

export type ImageExportResult =
  | { mode: 'download' }
  | { mode: 'shared' | 'cancelled' | 'failed' }
  | { mode: 'longpress'; dataUrl: string };

/**
 * Image export: WeChat blocks <a download> blobs → show long-pressable <img>.
 * Native shells write a temporary cache file and open the system share sheet.
 */
export async function exportImage(blob: Blob, filename: string): Promise<ImageExportResult> {
  if (isNativeShell()) return { mode: await exportNativeBlob(blob, filename) };
  if (isEmbeddedWebView()) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    return { mode: 'longpress', dataUrl };
  }
  triggerDownload(blob, filename);
  return { mode: 'download' };
}

export async function exportFile(blob: Blob, filename: string): Promise<DownloadResult> {
  if (!isNativeShell() && isEmbeddedWebView()) {
    wechatFileGuidance();
    // still attempt; some WebViews allow it
  }
  return triggerDownload(blob, filename);
}

export function shareAvailable(): boolean {
  return isNativeShell() || !!navigator.share;
}

export function canShareFiles(files: File[] = []): boolean {
  if (isNativeShell()) return true;
  try {
    return !!navigator.share && !!navigator.canShare?.({ files });
  } catch {
    return false;
  }
}

export async function nativeShare({ title, text, url, files }: any = {}): Promise<boolean> {
  if (isNativeShell()) {
    const result = files?.length
      ? await shareNativeFiles(files, files.map((file: File, index: number) => file.name || `roametch-share-${index + 1}`), { title, text, url })
      : await shareNativeContent({ title, text, url });
    return result !== 'failed';
  }
  if (!navigator.share) return false;
  try {
    const payload: any = { title, text, url };
    if (files && navigator.canShare?.({ files })) payload.files = files;
    await navigator.share(payload);
    return true;
  } catch (error: any) {
    return error?.name === 'AbortError';
  }
}
