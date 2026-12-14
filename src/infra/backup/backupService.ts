import type { BackupServicePort } from '@app/useCases/exportImportBackup';
import {
  APP_SCHEMA_VERSION,
  BUNDLE_VERSION,
  MAX_BACKUP_UNCOMPRESSED_BYTES,
  isSafeRelativeArchivePath,
  validateManifest,
} from '@domain/backup/manifest';
import type {
  LedgerRepositoryPort,
  MediaStorePort,
  PlatformBridgePort,
} from '@domain/ports';
import type { AppLanguage, BackupManifest } from '@domain/types';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { withLockSuppressed } from '../security/lockSuppression';
import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { unzip, unzipWithPassword, zip, zipWithPassword } from 'react-native-zip-archive';
import {
  EXPORT_STAGING_DIR_NAME,
  IMPORT_SENTINEL_NAME,
  IMPORT_STAGING_DIR_NAME,
  ROLLBACK_DB_NAME,
  bootstrapDatabase,
  closeActiveDatabase,
  getDatabaseDirectoryUri,
  getLiveDbPath,
  snapshotLiveDbToFile,
} from '../db/client';
import { RECEIPTS_DIR_NAME } from '../media/mediaStore';

export function formatBackupFilename(nowDate: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = nowDate.getUTCFullYear();
  const m = pad(nowDate.getUTCMonth() + 1);
  const d = pad(nowDate.getUTCDate());
  const hh = pad(nowDate.getUTCHours());
  const mm = pad(nowDate.getUTCMinutes());
  const ss = pad(nowDate.getUTCSeconds());
  return `bd-tracker-${y}-${m}-${d}-${hh}${mm}${ss}.bdbackup.zip`;
}

export function normalizePassphrase(raw: string): string {
  return raw.normalize('NFC');
}

function stripFileScheme(uri: string): string {
  return uri.startsWith('file://') ? decodeURI(uri.replace(/^file:\/\//, '')) : uri;
}

export class ExpoBackupService implements BackupServicePort {
  constructor(
    private readonly repo: LedgerRepositoryPort,
    private readonly mediaStore: MediaStorePort,
    private readonly platform: PlatformBridgePort,
    private readonly onDatabaseReopened: () => Promise<void>
  ) {}

  async exportBackup(opts?: { passphrase?: string }): Promise<{
    archiveUri: string;
    manifest: BackupManifest;
  }> {
    const stagingDir = new Directory(Paths.cache, EXPORT_STAGING_DIR_NAME);
    if (stagingDir.exists) stagingDir.delete();
    stagingDir.create({ intermediates: true, idempotent: true });

    const archiveDir = new Directory(Paths.cache, 'bd_exports');
    archiveDir.create({ intermediates: true, idempotent: true });

    try {
      const stagingReceiptsDir = new Directory(stagingDir, RECEIPTS_DIR_NAME);
      stagingReceiptsDir.create({ intermediates: true, idempotent: true });

      // 1. Checkpoint WAL & snapshot live DB into staging/ledger.db
      await snapshotLiveDbToFile(stripFileScheme(stagingDir.uri), 'ledger.db');
      const stagedDbFile = new File(stagingDir, 'ledger.db');
      const dbSha = await this.platform.sha256File(stagedDbFile.uri);

      // 2. Copy referenced receipts and compute streaming SHA-256 hashes
      const sha256Map: Record<string, string> = { 'ledger.db': dbSha };
      const attachments = await this.repo.listAllAttachments();
      const seenPaths = new Set<string>();

      for (const att of attachments) {
        if (seenPaths.has(att.relativePath)) continue;
        seenPaths.add(att.relativePath);
        const srcUri = this.mediaStore.resolveReceiptUri(att.relativePath);
        const srcFile = new File(srcUri);
        if (!srcFile.exists) {
          throw new Error(`Missing receipt file referenced in ledger: ${att.relativePath}`);
        }
        const filename = att.relativePath.replace(/^receipts\//, '');
        const destFile = new File(stagingReceiptsDir, filename);
        srcFile.copy(destFile);
        sha256Map[att.relativePath] = await this.platform.sha256File(destFile.uri);
      }

      const integrity = await this.repo.runIntegrityChecks();
      const manifest: BackupManifest = {
        bundleVersion: BUNDLE_VERSION,
        schemaVersion: APP_SCHEMA_VERSION,
        appVersion: '1.0.0',
        sourceOs:
          Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'unknown',
        exportedAt: new Date().toISOString(),
        tableCounts: integrity.tableCounts,
        sha256: sha256Map,
      };

      const manifestFile = new File(stagingDir, 'manifest.json');
      manifestFile.write(JSON.stringify(manifest, null, 2));

      // 3. Stream-zip via react-native-zip-archive (plain or AES-256 encrypted)
      const archiveFile = new File(archiveDir, formatBackupFilename());
      const srcPath = stripFileScheme(stagingDir.uri);
      const targetPath = stripFileScheme(archiveFile.uri);

      if (opts?.passphrase && opts.passphrase.length > 0) {
        await zipWithPassword(
          srcPath,
          targetPath,
          normalizePassphrase(opts.passphrase),
          'AES-256'
        );
      } else {
        await zip(srcPath, targetPath);
      }

      if (await Sharing.isAvailableAsync()) {
        await withLockSuppressed(() =>
          Sharing.shareAsync(archiveFile.uri, {
            mimeType: 'application/zip',
            dialogTitle: 'Export BD Tracker Backup',
          })
        );
      }

      return { archiveUri: archiveFile.uri, manifest };
    } finally {
      if (stagingDir.exists) {
        stagingDir.delete();
      }
    }
  }

  async inspectBackup(
    archiveUri: string,
    opts?: { passphrase?: string }
  ): Promise<{ manifest: BackupManifest; stagingDirUri: string }> {
    const stagingDir = new Directory(Paths.cache, IMPORT_STAGING_DIR_NAME);
    if (stagingDir.exists) stagingDir.delete();
    stagingDir.create({ intermediates: true, idempotent: true });

    try {
      const srcPath = stripFileScheme(archiveUri);
      const dstPath = stripFileScheme(stagingDir.uri);

      if (opts?.passphrase && opts.passphrase.length > 0) {
        await unzipWithPassword(srcPath, dstPath, normalizePassphrase(opts.passphrase));
      } else {
        await unzip(srcPath, dstPath);
      }

      // Inspect extracted files, enforce Zip Slip path safety & 512 MB ceiling
      let totalBytes = 0;
      const actualHashes: Record<string, string> = {};

      const ledgerFile = new File(stagingDir, 'ledger.db');
      if (ledgerFile.exists) {
        totalBytes += ledgerFile.size ?? 0;
        actualHashes['ledger.db'] = await this.platform.sha256File(ledgerFile.uri);
      }

      const receiptsDir = new Directory(stagingDir, RECEIPTS_DIR_NAME);
      if (receiptsDir.exists) {
        for (const item of receiptsDir.list()) {
          if (item instanceof File) {
            const rel = `${RECEIPTS_DIR_NAME}/${item.name}`;
            if (!isSafeRelativeArchivePath(rel)) {
              throw new Error(`Unsafe archive entry detected: ${rel}`);
            }
            totalBytes += item.size ?? 0;
            if (totalBytes > MAX_BACKUP_UNCOMPRESSED_BYTES) {
              throw new Error('Archive exceeds 512 MB uncompressed size limit.');
            }
            actualHashes[rel] = await this.platform.sha256File(item.uri);
          }
        }
      }

      const manifestFile = new File(stagingDir, 'manifest.json');
      if (!manifestFile.exists) {
        throw new Error('Backup archive is missing manifest.json.');
      }
      const rawManifest = JSON.parse(await manifestFile.text()) as unknown;
      const validation = validateManifest(
        rawManifest,
        actualHashes,
        APP_SCHEMA_VERSION,
        totalBytes
      );
      if (!validation.valid || !validation.manifest) {
        throw new Error(validation.errorMessage ?? 'Invalid backup manifest.');
      }

      // Verify staged SQLite integrity before returning preview
      const stagedDb = await SQLite.openDatabaseAsync('ledger.db', {}, dstPath);
      try {
        const row = await stagedDb.getFirstAsync<{ integrity_check: string }>(
          'PRAGMA integrity_check;'
        );
        if (row?.integrity_check !== 'ok') {
          throw new Error('Staged backup database failed PRAGMA integrity_check.');
        }
      } finally {
        await stagedDb.closeAsync();
      }

      return { manifest: validation.manifest, stagingDirUri: stagingDir.uri };
    } catch (err) {
      if (stagingDir.exists) stagingDir.delete();
      throw err;
    }
  }

  async applyStagedBackup(params: {
    stagingDirUri: string;
    manifest: BackupManifest;
  }): Promise<{ importedLanguage: AppLanguage }> {
    const stagingDir = new Directory(params.stagingDirUri);
    const dbDir = getDatabaseDirectoryUri().replace(/\/+$/, '');
    const sentinelFile = new File(`${dbDir}/${IMPORT_SENTINEL_NAME}`);
    const rollbackFile = new File(`${dbDir}/${ROLLBACK_DB_NAME}`);
    const liveDbFile = new File(getLiveDbPath());

    try {
      // 1. Copy incoming content-addressed receipts ADDITIVELY first (idempotent)
      const liveReceiptsDir = new Directory(Paths.document, RECEIPTS_DIR_NAME);
      liveReceiptsDir.create({ intermediates: true, idempotent: true });
      await this.platform.excludeFromCloudBackup(liveReceiptsDir.uri);

      const stagedReceiptsDir = new Directory(stagingDir, RECEIPTS_DIR_NAME);
      if (stagedReceiptsDir.exists) {
        for (const item of stagedReceiptsDir.list()) {
          if (item instanceof File && item.name.endsWith('.jpg')) {
            const dest = new File(liveReceiptsDir, item.name);
            if (!dest.exists) {
              item.copy(dest);
            }
          }
        }
      }

      // 2. Snapshot current live DB to .rollback and write .import_in_progress sentinel
      if (rollbackFile.exists) rollbackFile.delete();
      await snapshotLiveDbToFile(stripFileScheme(dbDir), ROLLBACK_DB_NAME);
      sentinelFile.write(new Date().toISOString());

      // 3. Close active SQLite connection, purge WAL/SHM sidecars, swap DB file atomically
      await closeActiveDatabase();
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = new File(`${getLiveDbPath()}${suffix}`);
        if (sidecar.exists) sidecar.delete();
      }
      if (liveDbFile.exists) liveDbFile.delete();
      const stagedDb = new File(stagingDir, 'ledger.db');
      stagedDb.copy(liveDbFile);

      // 4. Reopen, apply any forward Drizzle migrations, verify integrity
      const boot = await bootstrapDatabase();
      if (boot.recoveryMode) {
        throw new Error(boot.recoveryReason ?? 'Reopened imported database failed migration.');
      }

      // 5. Import succeeded: clear sentinel + rollback, then GC unreferenced old receipts
      if (sentinelFile.exists) sentinelFile.delete();
      if (rollbackFile.exists) rollbackFile.delete();

      await this.onDatabaseReopened();
      const attachments = await this.repo.listAllAttachments();
      await this.mediaStore.garbageCollectOrphans(attachments.map((a) => a.relativePath));
      const settings = await this.repo.getSettings();

      return { importedLanguage: settings.language };
    } catch (err) {
      // Restore rollback snapshot on any failure
      await closeActiveDatabase();
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = new File(`${getLiveDbPath()}${suffix}`);
        if (sidecar.exists) sidecar.delete();
      }
      if (rollbackFile.exists) {
        if (liveDbFile.exists) liveDbFile.delete();
        rollbackFile.copy(liveDbFile);
        rollbackFile.delete();
      }
      if (sentinelFile.exists) sentinelFile.delete();
      await bootstrapDatabase();
      await this.onDatabaseReopened();
      throw err;
    } finally {
      await this.cleanupStaging(params.stagingDirUri);
    }
  }

  async cleanupStaging(stagingDirUri: string): Promise<void> {
    const dir = new Directory(stagingDirUri);
    if (dir.exists) {
      dir.delete();
    }
  }
}
