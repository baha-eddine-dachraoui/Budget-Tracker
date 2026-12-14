import * as BdPlatform from '@modules/bd-platform/src';
import { File, Paths } from 'expo-file-system';

const KNOWN_SECRET_KEYS = ['pin_config_v1', 'mcp_config_v1'] as const;
export type DeviceSecretKey = (typeof KNOWN_SECRET_KEYS)[number];

const memoryTestStore = new Map<string, string>();
let installChecked = false;

function isTestRuntime(): boolean {
  return process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
}

/**
 * Ensures stale iOS Keychain items from an uninstalled copy of BD Tracker
 * are wiped on fresh install (preventing permanent lockout after reinstall).
 */
export async function ensureInstallSentinel(): Promise<void> {
  if (installChecked || isTestRuntime()) {
    installChecked = true;
    return;
  }
  installChecked = true;

  try {
    const marker = new File(Paths.document, '.bd_install_marker');
    if (!marker.exists) {
      if (BdPlatform.hasNativeSecureStorage()) {
        for (const key of KNOWN_SECRET_KEYS) {
          await BdPlatform.deleteSecureItem(key).catch(() => {});
        }
      }
      marker.create({ overwrite: true });
      marker.write('1');
      await BdPlatform.excludeFromCloudBackup(marker.uri).catch(() => {});
    }
  } catch {
    // Non-fatal: keep fail-closed semantics on subsequent reads
  }
}

export async function getDeviceSecret(key: DeviceSecretKey): Promise<string | null> {
  if (isTestRuntime()) {
    return memoryTestStore.get(key) ?? null;
  }
  await ensureInstallSentinel();
  if (!BdPlatform.hasNativeSecureStorage()) {
    throw new Error('Native secure storage unavailable. Rebuild the app binary.');
  }
  return BdPlatform.getSecureItem(key);
}

export async function setDeviceSecret(key: DeviceSecretKey, value: string): Promise<void> {
  if (isTestRuntime()) {
    memoryTestStore.set(key, value);
    return;
  }
  await ensureInstallSentinel();
  if (!BdPlatform.hasNativeSecureStorage()) {
    throw new Error('Native secure storage unavailable. Rebuild the app binary.');
  }
  await BdPlatform.setSecureItem(key, value);
}

export async function deleteDeviceSecret(key: DeviceSecretKey): Promise<void> {
  if (isTestRuntime()) {
    memoryTestStore.delete(key);
    return;
  }
  await ensureInstallSentinel();
  if (!BdPlatform.hasNativeSecureStorage()) {
    return;
  }
  await BdPlatform.deleteSecureItem(key);
}

export function clearTestDeviceSecrets(): void {
  memoryTestStore.clear();
  installChecked = false;
}
