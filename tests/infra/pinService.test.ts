import { clearTestDeviceSecrets } from '@infra/security/deviceSecrets';
import {
  isLockSuppressed,
  resetLockSuppressionForTest,
  withLockSuppressed,
} from '@infra/security/lockSuppression';
import {
  changePinWithVerification,
  disablePinWithVerification,
  getLockoutRemainingSeconds,
  isPinEnabled,
  loadPinConfig,
  setNewPin,
  verifyPin,
} from '@infra/security/pinService';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@modules/bd-platform/src', () => ({
  hasNativeSecureStorage: () => false,
  hasNativeCryptoKdf: () => false,
  excludeFromCloudBackup: async () => {},
  deleteSecureItem: async () => {},
}));

vi.mock('expo-file-system', () => ({
  File: class {},
  Paths: { document: '/tmp' },
}));

vi.mock('expo-crypto', async () => {
  const nodeCrypto = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytes: (len: number) => new Uint8Array(nodeCrypto.randomBytes(len)),
    digestStringAsync: async (_algo: string, data: string) =>
      nodeCrypto.createHash('sha256').update(data).digest('hex'),
  };
});

describe('Dedicated 4-digit app PIN service & lock suppression', () => {
  beforeEach(() => {
    clearTestDeviceSecrets();
    resetLockSuppressionForTest();
  });

  it('sets, verifies, changes, and disables a 4-digit PIN cleanly', async () => {
    expect(await isPinEnabled()).toBe(false);

    await setNewPin('4829');
    expect(await isPinEnabled()).toBe(true);

    const okRes = await verifyPin('4829');
    expect(okRes.ok).toBe(true);

    const wrongRes = await verifyPin('1111');
    expect(wrongRes.ok).toBe(false);
    expect(wrongRes.remainingAttempts).toBe(4);

    const changeRes = await changePinWithVerification('4829', '9012');
    expect(changeRes.ok).toBe(true);
    expect((await verifyPin('4829')).ok).toBe(false);
    expect((await verifyPin('9012')).ok).toBe(true);

    const disableWrong = await disablePinWithVerification('0000');
    expect(disableWrong.ok).toBe(false);
    expect(await isPinEnabled()).toBe(true);

    const disableOk = await disablePinWithVerification('9012');
    expect(disableOk.ok).toBe(true);
    expect(await isPinEnabled()).toBe(false);
  });

  it('enforces persisted brute-force lockout after 5 wrong attempts and clamps clock skew', async () => {
    await setNewPin('1234');
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 4; i += 1) {
      const r = await verifyPin('9999', t0 + i * 100);
      expect(r.ok).toBe(false);
      expect(r.lockoutRemainingSec).toBe(0);
    }
    const fifth = await verifyPin('9999', t0 + 500);
    expect(fifth.ok).toBe(false);
    expect(fifth.lockoutRemainingSec).toBe(30);

    // Even correct PIN is blocked during cooldown
    const blocked = await verifyPin('1234', t0 + 10_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.lockoutRemainingSec).toBeGreaterThan(15);

    // Backward clock skew clamped to <= 300s
    const cfg = await loadPinConfig();
    expect(getLockoutRemainingSeconds(cfg, t0 - 999_999_999)).toBeLessThanOrEqual(300);

    // Succeeds after cooldown passes
    const afterCooldown = await verifyPin('1234', t0 + 35_000);
    expect(afterCooldown.ok).toBe(true);
  });

  it('suppresses lock during native pickers with bounded TTL', async () => {
    expect(isLockSuppressed(0)).toBe(false);
    await withLockSuppressed(async () => {
      expect(isLockSuppressed(1_000)).toBe(true);
      expect(isLockSuppressed(120_000)).toBe(false);
    });
  });
});
