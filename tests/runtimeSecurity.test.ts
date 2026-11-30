import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeRuntimeSecurity, RuntimeSecurityError } from '../src/core/runtimeSecurity';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('runtime security self-check', () => {
  it('rejects an insecure context before probing WebCrypto', async () => {
    await expect(probeRuntimeSecurity(false, webcrypto as unknown as Crypto)).resolves.toEqual({
      ok: false,
      reason: 'insecure-context'
    });
  });

  it('reports missing WebCrypto explicitly', async () => {
    await expect(probeRuntimeSecurity(true, {} as Crypto)).resolves.toEqual({
      ok: false,
      reason: 'webcrypto-unavailable'
    });
  });

  it('accepts a successful AES-GCM round trip', async () => {
    await expect(probeRuntimeSecurity(true, webcrypto as unknown as Crypto)).resolves.toEqual({
      ok: true,
      reason: null
    });
  });

  it('reports a failed AES-GCM round trip', async () => {
    const broken = {
      subtle: {
        generateKey: async () => { throw new Error('unsupported'); }
      }
    } as unknown as Crypto;
    await expect(probeRuntimeSecurity(true, broken)).resolves.toEqual({
      ok: false,
      reason: 'aes-gcm-unavailable'
    });
  });

  it('exposes a typed error for blocked encrypted features', () => {
    const error = new RuntimeSecurityError('webcrypto-unavailable');
    expect(error).toMatchObject({ code: 'runtime-security-unavailable', reason: 'webcrypto-unavailable' });
  });

  it('blocks encrypted backup envelopes when the runtime is insecure', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('isSecureContext', false);
    vi.stubGlobal('crypto', webcrypto);
    const { assertRuntimeSecurity } = await import('../src/core/runtimeSecurity');
    const { encryptBackupBytes } = await import('../src/core/backupCrypto');

    await expect(assertRuntimeSecurity()).rejects.toMatchObject({ code: 'runtime-security-unavailable' });
    await expect(encryptBackupBytes(new Uint8Array([1, 2, 3]), 'correct horse battery')).rejects.toMatchObject({
      code: 'backup-encrypted-unsupported'
    });
  });
});
