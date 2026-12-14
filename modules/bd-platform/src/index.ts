import { requireOptionalNativeModule } from 'expo-modules-core';

export type SoundEffectName =
  | 'tap'
  | 'select'
  | 'confirm'
  | 'transfer'
  | 'undo'
  | 'warning'
  | 'error'
  | 'intro';

interface BdPlatformNativeModule {
  sha256File(filePath: string): Promise<string>;
  excludeFromCloudBackup(path: string): Promise<void>;
  canScheduleExactAlarms(): Promise<boolean>;
  reloadApp(): Promise<void>;
  playSound?: (effect: SoundEffectName) => void;
  setSecureItem?: (key: string, value: string) => Promise<void>;
  getSecureItem?: (key: string) => Promise<string | null>;
  deleteSecureItem?: (key: string) => Promise<void>;
  pbkdf2Sha256?: (secret: string, saltHex: string, iterations: number) => Promise<string>;
  hmacSha256?: (key: string, message: string) => Promise<string>;
}

const nativeModule =
  requireOptionalNativeModule<BdPlatformNativeModule>('BdPlatform');

export async function sha256File(filePath: string): Promise<string> {
  if (!nativeModule) {
    throw new Error('BdPlatform native module is unavailable in this runtime.');
  }
  return nativeModule.sha256File(filePath);
}

export async function excludeFromCloudBackup(path: string): Promise<void> {
  if (!nativeModule) {
    return;
  }
  await nativeModule.excludeFromCloudBackup(path);
}

export async function canScheduleExactAlarms(): Promise<boolean> {
  if (!nativeModule) {
    return true;
  }
  return nativeModule.canScheduleExactAlarms();
}

export async function reloadApp(): Promise<void> {
  if (!nativeModule) {
    return;
  }
  await nativeModule.reloadApp();
}

export function playSound(effect: SoundEffectName): void {
  try {
    nativeModule?.playSound?.(effect);
  } catch {
    // Non-fatal if binary predates sound support
  }
}

export function hasNativeSecureStorage(): boolean {
  return (
    typeof nativeModule?.setSecureItem === 'function' &&
    typeof nativeModule?.getSecureItem === 'function' &&
    typeof nativeModule?.deleteSecureItem === 'function'
  );
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  if (typeof nativeModule?.setSecureItem !== 'function') {
    throw new Error('BdPlatform secure storage unavailable');
  }
  await nativeModule.setSecureItem(key, value);
}

export async function getSecureItem(key: string): Promise<string | null> {
  if (typeof nativeModule?.getSecureItem !== 'function') {
    throw new Error('BdPlatform secure storage unavailable');
  }
  return nativeModule.getSecureItem(key);
}

export async function deleteSecureItem(key: string): Promise<void> {
  if (typeof nativeModule?.deleteSecureItem !== 'function') {
    return;
  }
  await nativeModule.deleteSecureItem(key);
}

export function hasNativeCryptoKdf(): boolean {
  return (
    typeof nativeModule?.pbkdf2Sha256 === 'function' &&
    typeof nativeModule?.hmacSha256 === 'function'
  );
}

export async function pbkdf2Sha256(
  secret: string,
  saltHex: string,
  iterations = 100_000
): Promise<string> {
  if (typeof nativeModule?.pbkdf2Sha256 !== 'function') {
    throw new Error('BdPlatform PBKDF2 unavailable');
  }
  return nativeModule.pbkdf2Sha256(secret, saltHex, iterations);
}

export async function hmacSha256(key: string, message: string): Promise<string> {
  if (typeof nativeModule?.hmacSha256 !== 'function') {
    throw new Error('BdPlatform HMAC unavailable');
  }
  return nativeModule.hmacSha256(key, message);
}
