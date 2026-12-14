import {
  APP_SCHEMA_VERSION,
  BUNDLE_VERSION,
  MAX_BACKUP_UNCOMPRESSED_BYTES,
  isSafeRelativeArchivePath,
  validateManifest,
} from '@domain/backup/manifest';
import { describe, expect, it } from 'vitest';

const VALID_SHA = 'a'.repeat(64);
const RECEIPT_REL = `receipts/${'b'.repeat(64)}.jpg`;

describe('Backup manifest contract & Zip Slip security validation', () => {
  const validManifest = {
    bundleVersion: BUNDLE_VERSION,
    schemaVersion: APP_SCHEMA_VERSION,
    appVersion: '1.0.0',
    sourceOs: 'ios' as const,
    exportedAt: '2026-12-12T12:00:00.000Z',
    tableCounts: { accounts: 2, transactions: 10 },
    sha256: {
      'ledger.db': VALID_SHA,
      [RECEIPT_REL]: 'b'.repeat(64),
    },
  };

  it('accepts a valid manifest with matching hashes and safe relative paths', () => {
    const res = validateManifest(
      validManifest,
      { 'ledger.db': VALID_SHA, [RECEIPT_REL]: 'b'.repeat(64) },
      APP_SCHEMA_VERSION,
      1024 * 1024
    );
    expect(res.valid).toBe(true);
    expect(res.manifest?.sourceOs).toBe('ios');
  });

  it('rejects Zip Slip traversal paths, oversize archives, newer schemas, and checksum mismatches', () => {
    expect(isSafeRelativeArchivePath('../evil.db')).toBe(false);
    expect(isSafeRelativeArchivePath('/etc/passwd')).toBe(false);
    expect(isSafeRelativeArchivePath('receipts/not-a-sha.jpg')).toBe(false);
    expect(isSafeRelativeArchivePath(RECEIPT_REL)).toBe(true);

    const zipSlip = validateManifest(
      {
        ...validManifest,
        sha256: { 'ledger.db': VALID_SHA, '../escape.jpg': VALID_SHA },
      },
      { 'ledger.db': VALID_SHA, '../escape.jpg': VALID_SHA }
    );
    expect(zipSlip.valid).toBe(false);
    expect(zipSlip.errorCode).toBe('INVALID_RELATIVE_PATH');

    const newerSchema = validateManifest(
      { ...validManifest, schemaVersion: APP_SCHEMA_VERSION + 1 },
      { 'ledger.db': VALID_SHA, [RECEIPT_REL]: 'b'.repeat(64) }
    );
    expect(newerSchema.valid).toBe(false);
    expect(newerSchema.errorCode).toBe('NEWER_SCHEMA_VERSION');

    const badHash = validateManifest(validManifest, {
      'ledger.db': 'f'.repeat(64),
      [RECEIPT_REL]: 'b'.repeat(64),
    });
    expect(badHash.valid).toBe(false);
    expect(badHash.errorCode).toBe('CHECKSUM_MISMATCH');

    const tooBig = validateManifest(
      validManifest,
      { 'ledger.db': VALID_SHA, [RECEIPT_REL]: 'b'.repeat(64) },
      APP_SCHEMA_VERSION,
      MAX_BACKUP_UNCOMPRESSED_BYTES + 1
    );
    expect(tooBig.valid).toBe(false);
    expect(tooBig.errorCode).toBe('SIZE_LIMIT_EXCEEDED');

    const missingFile = validateManifest(validManifest, { 'ledger.db': VALID_SHA });
    expect(missingFile.valid).toBe(false);
    expect(missingFile.errorCode).toBe('MISSING_FILE');

    expect(validateManifest(null, {}).errorCode).toBe('INVALID_JSON');
    expect(validateManifest({ ...validManifest, bundleVersion: 99 }, {}).errorCode).toBe(
      'UNSUPPORTED_BUNDLE_VERSION'
    );
    expect(validateManifest({ ...validManifest, schemaVersion: 0 }, {}).errorCode).toBe(
      'INVALID_JSON'
    );
    expect(validateManifest({ ...validManifest, sha256: {} }, {}).errorCode).toBe('MISSING_FILE');
  });
});
