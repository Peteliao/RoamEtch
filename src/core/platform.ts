import { Capacitor } from '@capacitor/core';

export function isNativeShell(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isAndroidShell(): boolean {
  return isNativeShell() && Capacitor.getPlatform() === 'android';
}

export function isIOSShell(): boolean {
  return isNativeShell() && Capacitor.getPlatform() === 'ios';
}
