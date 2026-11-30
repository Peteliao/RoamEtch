// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  getUri: vi.fn(),
  share: vi.fn(),
  diag: vi.fn(),
  emit: vi.fn()
}));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { mkdir: mocks.mkdir, writeFile: mocks.writeFile, getUri: mocks.getUri },
  Directory: { Cache: 'CACHE' }
}));
vi.mock('@capacitor/share', () => ({ Share: { share: mocks.share } }));
vi.mock('../src/core/diag', () => ({ diag: mocks.diag }));
vi.mock('../src/core/events', () => ({ emit: mocks.emit }));
vi.mock('../src/core/i18n', () => ({ t: (key: string) => key }));

import { exportNativeBlob, shareNativeContent, shareNativeFiles } from '../src/core/nativeExport';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mkdir.mockResolvedValue(undefined);
  mocks.writeFile.mockResolvedValue(undefined);
  mocks.getUri.mockResolvedValue({ uri: 'file:///cache/export/photo.jpg' });
  mocks.share.mockResolvedValue(undefined);
});

describe('native export', () => {
  it('writes a Blob to Cache and shares the resulting file URI', async () => {
    await expect(exportNativeBlob(new Blob(['hello'], { type: 'text/plain' }), '../trip:1.gpx', {
      title: 'Trip', text: 'Shared from RoamEtch'
    })).resolves.toBe('shared');

    expect(mocks.mkdir).toHaveBeenCalledWith(expect.objectContaining({ directory: 'CACHE', recursive: true }));
    expect(mocks.writeFile).toHaveBeenCalledWith(expect.objectContaining({
      path: expect.stringMatching(/\/_trip_1\.gpx$/), data: 'aGVsbG8=', directory: 'CACHE', recursive: true
    }));
    expect(mocks.getUri).toHaveBeenCalledWith(expect.objectContaining({ directory: 'CACHE' }));
    expect(mocks.share).toHaveBeenCalledWith({
      title: 'Trip', text: 'Shared from RoamEtch', files: ['file:///cache/export/photo.jpg']
    });
  });

  it('shares multiple files in one native sheet', async () => {
    mocks.getUri
      .mockResolvedValueOnce({ uri: 'file:///cache/export/one.png' })
      .mockResolvedValueOnce({ uri: 'file:///cache/export/two.png' });

    await expect(shareNativeFiles(
      [new Blob(['one']), new Blob(['two'])], ['one.png', 'two.png'], { title: 'Photos' }
    )).resolves.toBe('shared');

    expect(mocks.writeFile).toHaveBeenCalledTimes(2);
    expect(mocks.share).toHaveBeenCalledWith({ title: 'Photos', files: [
      'file:///cache/export/one.png', 'file:///cache/export/two.png'
    ] });
  });

  it('treats native share cancellation as handled', async () => {
    mocks.share.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { name: 'AbortError' }));

    await expect(exportNativeBlob(new Blob(['trip']), 'trip.gpx')).resolves.toBe('cancelled');
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('reports write and share failures without throwing', async () => {
    mocks.writeFile.mockRejectedValueOnce(new Error('disk full'));

    await expect(exportNativeBlob(new Blob(['trip']), 'trip.gpx')).resolves.toBe('failed');
    expect(mocks.diag).toHaveBeenCalledWith('export', 'native export failed', { message: 'disk full' });
    expect(mocks.emit).toHaveBeenCalledWith('toast', { type: 'err', msg: 'export.nativeFailed' });
    expect(mocks.share).not.toHaveBeenCalled();
  });

  it('shares native link content without creating files', async () => {
    await expect(shareNativeContent({ title: 'Meet', url: 'https://example.invalid/meet' })).resolves.toBe('shared');
    expect(mocks.mkdir).not.toHaveBeenCalled();
    expect(mocks.share).toHaveBeenCalledWith({ title: 'Meet', url: 'https://example.invalid/meet' });
  });
});
