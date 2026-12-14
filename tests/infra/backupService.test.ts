import { importBackupUseCase } from '@app/useCases/exportImportBackup';
import type { BackupServicePort } from '@app/useCases/exportImportBackup';
import type { NotificationDriverPort } from '@domain/ports';
import type { BackupManifest } from '@domain/types';
import { describe, expect, it, vi } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

describe('Backup export/import use-case orchestration & RTL direction-change detection', () => {
  it('syncs native notifications after restore and detects LTR -> RTL language flips', async () => {
    const { rawDb, repo } = createTestSqliteDriver();
    try {
      const notifications: NotificationDriverPort = {
        syncRepeatingTriggers: vi.fn(async () => {}),
        fireImmediateAlert: vi.fn(async () => {}),
        scheduleDeferredThresholdAlert: vi.fn(async () => {}),
        cancelDeferredThresholdAlert: vi.fn(async () => {}),
        getPendingCount: vi.fn(async () => 0),
      };

      const manifest: BackupManifest = {
        bundleVersion: 1,
        schemaVersion: 1,
        appVersion: '1.0.0',
        sourceOs: 'ios',
        exportedAt: '2026-12-12T12:00:00.000Z',
        tableCounts: { accounts: 2, transactions: 25 },
        sha256: { 'ledger.db': 'a'.repeat(64) },
      };

      const backupService: BackupServicePort = {
        exportBackup: vi.fn(async () => ({ archiveUri: 'file:///tmp/b.zip', manifest })),
        inspectBackup: vi.fn(async () => ({ manifest, stagingDirUri: 'file:///tmp/stage' })),
        applyStagedBackup: vi.fn(async () => ({ importedLanguage: 'ar' as const })),
        cleanupStaging: vi.fn(async () => {}),
      };

      const res = await importBackupUseCase({
        backupService,
        repo,
        notifications,
        stagingDirUri: 'file:///tmp/stage',
        manifest,
        previousLanguage: 'en',
      });

      expect(res.importedLanguage).toBe('ar');
      expect(res.directionChanged).toBe(true);
      expect(notifications.syncRepeatingTriggers).toHaveBeenCalledTimes(1);
    } finally {
      rawDb.close();
    }
  });
});
