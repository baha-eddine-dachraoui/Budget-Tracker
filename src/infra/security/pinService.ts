import * as BdPlatform from '@modules/bd-platform/src';
import * as Crypto from 'expo-crypto';
import {
  deleteDeviceSecret,
  getDeviceSecret,
  setDeviceSecret,
} from './deviceSecrets';

export const PIN_LENGTH = 4;
const MAX_ATTEMPTS_PER_WINDOW = 5;
const BASE_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 300_000;
const PBKDF2_ITERATIONS = 100_000;

export interface StoredPinConfig {
  enabled: boolean;
  saltHex: string;
  hashHex: string;
  kdf: 'pbkdf2_sha256_100k' | 'sha256_test';
  failedAttempts: number;
  lockoutStreak: number;
  lockoutUntilMs: number | null;
}

export interface PinVerifyResult {
  ok: boolean;
  remainingAttempts: number;
  lockoutRemainingSec: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePinHash(
  pin: string,
  saltHex: string
): Promise<{ hashHex: string; kdf: StoredPinConfig['kdf'] }> {
  if (BdPlatform.hasNativeCryptoKdf()) {
    const hashHex = await BdPlatform.pbkdf2Sha256(pin, saltHex, PBKDF2_ITERATIONS);
    return { hashHex, kdf: 'pbkdf2_sha256_100k' };
  }
  // Test / non-native fallback
  const hashHex = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${saltHex}:${pin}:bd-tracker-pin-v1`
  );
  return { hashHex, kdf: 'sha256_test' };
}

async function deriveForConfig(pin: string, cfg: StoredPinConfig): Promise<string> {
  if (cfg.kdf === 'pbkdf2_sha256_100k' && BdPlatform.hasNativeCryptoKdf()) {
    return BdPlatform.pbkdf2Sha256(pin, cfg.saltHex, PBKDF2_ITERATIONS);
  }
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${cfg.saltHex}:${pin}:bd-tracker-pin-v1`
  );
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function getLockoutRemainingSeconds(
  cfg: StoredPinConfig | null,
  nowMs: number = Date.now()
): number {
  if (!cfg?.lockoutUntilMs) return 0;
  const rawRemaining = cfg.lockoutUntilMs - nowMs;
  if (rawRemaining <= 0) return 0;
  // Clamp against backward clock skew so users can never be bricked for hours
  const clamped = Math.min(rawRemaining, MAX_LOCKOUT_MS);
  return Math.ceil(clamped / 1000);
}

export async function loadPinConfig(): Promise<StoredPinConfig | null> {
  const raw = await getDeviceSecret('pin_config_v1');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredPinConfig;
    if (!parsed || typeof parsed.enabled !== 'boolean') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function isPinEnabled(): Promise<boolean> {
  const cfg = await loadPinConfig();
  return Boolean(cfg?.enabled);
}

export async function setNewPin(pin: string): Promise<StoredPinConfig> {
  if (!isValidPinFormat(pin)) {
    throw new Error('PIN must be exactly 4 digits.');
  }
  const saltBytes = Crypto.getRandomBytes(16);
  const saltHex = bytesToHex(saltBytes);
  const { hashHex, kdf } = await derivePinHash(pin, saltHex);

  const cfg: StoredPinConfig = {
    enabled: true,
    saltHex,
    hashHex,
    kdf,
    failedAttempts: 0,
    lockoutStreak: 0,
    lockoutUntilMs: null,
  };
  await setDeviceSecret('pin_config_v1', JSON.stringify(cfg));
  return cfg;
}

export async function verifyPin(
  pin: string,
  nowMs: number = Date.now()
): Promise<PinVerifyResult> {
  const cfg = await loadPinConfig();
  if (!cfg || !cfg.enabled) {
    return { ok: true, remainingAttempts: MAX_ATTEMPTS_PER_WINDOW, lockoutRemainingSec: 0 };
  }

  const lockedSec = getLockoutRemainingSeconds(cfg, nowMs);
  if (lockedSec > 0) {
    return { ok: false, remainingAttempts: 0, lockoutRemainingSec: lockedSec };
  }

  const candidateHex = await deriveForConfig(pin, cfg);
  if (constantTimeEqual(candidateHex, cfg.hashHex)) {
    if (cfg.failedAttempts > 0 || cfg.lockoutUntilMs !== null || cfg.lockoutStreak > 0) {
      const resetCfg: StoredPinConfig = {
        ...cfg,
        failedAttempts: 0,
        lockoutStreak: 0,
        lockoutUntilMs: null,
      };
      await setDeviceSecret('pin_config_v1', JSON.stringify(resetCfg));
    }
    return { ok: true, remainingAttempts: MAX_ATTEMPTS_PER_WINDOW, lockoutRemainingSec: 0 };
  }

  const nextFailed = cfg.failedAttempts + 1;
  if (nextFailed >= MAX_ATTEMPTS_PER_WINDOW) {
    const nextStreak = cfg.lockoutStreak + 1;
    const lockoutMs = Math.min(
      MAX_LOCKOUT_MS,
      BASE_LOCKOUT_MS * Math.pow(2, nextStreak - 1)
    );
    const updated: StoredPinConfig = {
      ...cfg,
      failedAttempts: 0,
      lockoutStreak: nextStreak,
      lockoutUntilMs: nowMs + lockoutMs,
    };
    await setDeviceSecret('pin_config_v1', JSON.stringify(updated));
    return {
      ok: false,
      remainingAttempts: 0,
      lockoutRemainingSec: Math.ceil(lockoutMs / 1000),
    };
  }

  const updated: StoredPinConfig = {
    ...cfg,
    failedAttempts: nextFailed,
    lockoutUntilMs: null,
  };
  await setDeviceSecret('pin_config_v1', JSON.stringify(updated));
  return {
    ok: false,
    remainingAttempts: MAX_ATTEMPTS_PER_WINDOW - nextFailed,
    lockoutRemainingSec: 0,
  };
}

export async function disablePinWithVerification(currentPin: string): Promise<PinVerifyResult> {
  const res = await verifyPin(currentPin);
  if (!res.ok) return res;
  await deleteDeviceSecret('pin_config_v1');
  return res;
}

export async function changePinWithVerification(
  currentPin: string,
  newPin: string
): Promise<PinVerifyResult> {
  const res = await verifyPin(currentPin);
  if (!res.ok) return res;
  await setNewPin(newPin);
  return res;
}
