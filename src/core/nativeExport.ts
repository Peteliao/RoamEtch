import { t } from './i18n';
import { emit } from './events';

export type NativeExportResult = 'shared' | 'cancelled' | 'failed';

type NativeShareContent = {
  title?: string;
  text?: string;
  url?: string;
};

function safeFilename(filename: string): string {
  const cleaned = String(filename || 'roametch-export')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 180);
  return cleaned || 'roametch-export';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('file-read-failed'));
    reader.readAsDataURL(blob);
  });
}

function shareCancelled(error: any): boolean {
  return error?.name === 'AbortError' || /cancel/i.test(String(error?.message || error || ''));
}

async function reportFailure(error: unknown) {
  const { diag } = await import('./diag');
  diag('export', 'native export failed', { message: String((error as any)?.message || error) });
  emit('toast', { type: 'err', msg: t('export.nativeFailed') });
}

async function writeNativeFiles(files: Blob[], filenames: string[]) {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share')
  ]);
  const directory = `roametch-export-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await Filesystem.mkdir({ path: directory, directory: Directory.Cache, recursive: true });
  const uris: string[] = [];
  for (let index = 0; index < files.length; index++) {
    const path = `${directory}/${safeFilename(filenames[index])}`;
    await Filesystem.writeFile({
      path,
      data: await blobToBase64(files[index]),
      directory: Directory.Cache,
      recursive: true
    });
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    uris.push(uri);
  }
  return { Share, uris };
}

export async function exportNativeBlob(
  blob: Blob,
  filename: string,
  content: NativeShareContent = {}
): Promise<NativeExportResult> {
  if (!blob?.size) return 'failed';
  try {
    const { Share, uris } = await writeNativeFiles([blob], [filename]);
    await Share.share({ ...content, files: uris });
    return 'shared';
  } catch (error) {
    if (shareCancelled(error)) return 'cancelled';
    await reportFailure(error);
    return 'failed';
  }
}

export async function shareNativeFiles(
  files: Blob[],
  filenames: string[],
  content: NativeShareContent = {}
): Promise<NativeExportResult> {
  if (!files.length || files.length !== filenames.length) return 'failed';
  try {
    const { Share, uris } = await writeNativeFiles(files, filenames);
    await Share.share({ ...content, files: uris });
    return 'shared';
  } catch (error) {
    if (shareCancelled(error)) return 'cancelled';
    await reportFailure(error);
    return 'failed';
  }
}

export async function shareNativeContent(content: NativeShareContent): Promise<NativeExportResult> {
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share(content);
    return 'shared';
  } catch (error) {
    if (shareCancelled(error)) return 'cancelled';
    await reportFailure(error);
    return 'failed';
  }
}
