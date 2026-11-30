export type RuntimeSecurityFailure =
  | 'insecure-context'
  | 'webcrypto-unavailable'
  | 'aes-gcm-unavailable';

export type RuntimeSecurityResult = {
  ok: boolean;
  reason: RuntimeSecurityFailure | null;
};

export class RuntimeSecurityError extends Error {
  readonly code = 'runtime-security-unavailable';

  constructor(readonly reason: RuntimeSecurityFailure) {
    super('runtime-security-unavailable');
    this.name = 'RuntimeSecurityError';
  }
}

let securityCheck: Promise<RuntimeSecurityResult> | null = null;
let lastResult: RuntimeSecurityResult | null = null;

export async function probeRuntimeSecurity(
  secureContext: boolean | undefined = typeof window === 'undefined' ? true : globalThis.isSecureContext,
  cryptoApi: Crypto | undefined = globalThis.crypto
): Promise<RuntimeSecurityResult> {
  if (secureContext !== true) return { ok: false, reason: 'insecure-context' };
  if (!cryptoApi?.subtle) return { ok: false, reason: 'webcrypto-unavailable' };
  try {
    const key = await cryptoApi.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    const iv = new Uint8Array(12);
    const plaintext = new TextEncoder().encode('roametch-runtime-security');
    const encrypted = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    const decrypted = await cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted);
    const ok = new TextDecoder().decode(decrypted) === 'roametch-runtime-security';
    return ok ? { ok: true, reason: null } : { ok: false, reason: 'aes-gcm-unavailable' };
  } catch {
    return { ok: false, reason: 'aes-gcm-unavailable' };
  }
}

export function checkRuntimeSecurity(): Promise<RuntimeSecurityResult> {
  if (!securityCheck) {
    securityCheck = probeRuntimeSecurity().then((result) => {
      lastResult = result;
      return result;
    });
  }
  return securityCheck;
}

export function getRuntimeSecurityResult() {
  return lastResult;
}

export async function assertRuntimeSecurity() {
  const result = await checkRuntimeSecurity();
  if (!result.ok) throw new RuntimeSecurityError(result.reason!);
  return result;
}
