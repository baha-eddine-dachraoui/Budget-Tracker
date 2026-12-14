import type { BackupManifest } from '../types';

export const APP_SCHEMA_VERSION = 1;
export const BUNDLE_VERSION = 1;
export const MAX_BACKUP_UNCOMPRESSED_BYTES = 512 * 1024 * 1024; // 512 MB

export type ManifestValidationErrorCode =
  | 'INVALID_JSON'
  | 'UNSUPPORTED_BUNDLE_VERSION'
  | 'NEWER_SCHEMA_VERSION'
  | 'INVALID_RELATIVE_PATH'
  | 'MISSING_FILE'
  | 'CHECKSUM_MISMATCH'
  | 'SIZE_LIMIT_EXCEEDED';

export interface ManifestValidationResult {
  valid: boolean;
  manifest?: BackupManifest;
  errorCode?: ManifestValidationErrorCode;
  errorMessage?: string;
}

export function isSafeRelativeArchivePath(relativePath: string): boolean {
  if (!relativePath || relativePath.startsWith('/') || relativePath.startsWith('\\')) {
    return false;
  }
  if (relativePath.includes('..') || relativePath.includes('\\') || relativePath.includes('\0')) {
    return false;
  }
  return relativePath === 'ledger.db' || /^receipts\/[a-f0-9]{64}\.jpg$/.test(relativePath);
}

export function validateManifest(
  rawJson: unknown,
  actualHashes: Record<string, string>,
  currentAppSchemaVersion: number = APP_SCHEMA_VERSION,
  totalUncompressedBytes?: number
): ManifestValidationResult {
  if (
    totalUncompressedBytes !== undefined &&
    totalUncompressedBytes > MAX_BACKUP_UNCOMPRESSED_BYTES
  ) {
    return {
      valid: false,
      errorCode: 'SIZE_LIMIT_EXCEEDED',
      errorMessage: `Archive exceeds maximum uncompressed size of ${MAX_BACKUP_UNCOMPRESSED_BYTES} bytes.`,
    };
  }

  if (!rawJson || typeof rawJson !== 'object') {
    return {
      valid: false,
      errorCode: 'INVALID_JSON',
      errorMessage: 'Backup manifest is missing or malformed.',
    };
  }

  const candidate = rawJson as Partial<BackupManifest>;
  if (candidate.bundleVersion !== BUNDLE_VERSION) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_BUNDLE_VERSION',
      errorMessage: `Unsupported backup bundleVersion: ${String(candidate.bundleVersion)}.`,
    };
  }

  if (
    typeof candidate.schemaVersion !== 'number' ||
    !Number.isInteger(candidate.schemaVersion) ||
    candidate.schemaVersion < 1
  ) {
    return {
      valid: false,
      errorCode: 'INVALID_JSON',
      errorMessage: 'Manifest schemaVersion must be a positive integer.',
    };
  }

  if (candidate.schemaVersion > currentAppSchemaVersion) {
    return {
      valid: false,
      errorCode: 'NEWER_SCHEMA_VERSION',
      errorMessage: `Backup schema v${candidate.schemaVersion} is newer than this app (v${currentAppSchemaVersion}). Update BD Tracker before importing.`,
    };
  }

  if (!candidate.sha256 || typeof candidate.sha256 !== 'object' || !candidate.sha256['ledger.db']) {
    return {
      valid: false,
      errorCode: 'MISSING_FILE',
      errorMessage: 'Manifest must include a SHA-256 hash for ledger.db.',
    };
  }

  for (const [relPath, expectedHash] of Object.entries(candidate.sha256)) {
    if (!isSafeRelativeArchivePath(relPath)) {
      return {
        valid: false,
        errorCode: 'INVALID_RELATIVE_PATH',
        errorMessage: `Unsafe archive entry path rejected: "${relPath}".`,
      };
    }
    const actualHash = actualHashes[relPath];
    if (!actualHash) {
      return {
        valid: false,
        errorCode: 'MISSING_FILE',
        errorMessage: `Expected archive file missing: "${relPath}".`,
      };
    }
    if (actualHash.toLowerCase() !== String(expectedHash).toLowerCase()) {
      return {
        valid: false,
        errorCode: 'CHECKSUM_MISMATCH',
        errorMessage: `SHA-256 checksum mismatch for "${relPath}".`,
      };
    }
  }

  return {
    valid: true,
    manifest: candidate as BackupManifest,
  };
}
