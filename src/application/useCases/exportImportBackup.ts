import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import type { AppLanguage, BackupManifest } from '@domain/types';
import { syncNotifications } from './syncNotifications';

export interface BackupServicePort {
  exportBackup(opts?: { passphrase?: string }): Promise<{
    archiveUri: string;
    manifest: BackupManifest;
  }>;
  inspectBackup(
    archiveUri: string,
    opts?: { passphrase?: string }
  ): Promise<{
    manifest: BackupManifest;
    stagingDirUri: string;
  }>;
  applyStagedBackup(params: {
    stagingDirUri: string;
    manifest: BackupManifest;
  }): Promise<{ importedLanguage: AppLanguage }>;
  cleanupStaging(stagingDirUri: string): Promise<void>;
}

export async function exportBackupUseCase(params: {
  backupService: BackupServicePort;
  passphrase?: string;
}): Promise<{ archiveUri: string; manifest: BackupManifest }> {
  return params.backupService.exportBackup(
    params.passphrase ? { passphrase: params.passphrase } : undefined
  );
}

export async function importBackupUseCase(params: {
  backupService: BackupServicePort;
  repo: LedgerRepositoryPort;
  notifications: NotificationDriverPort;
  stagingDirUri: string;
  manifest: BackupManifest;
  previousLanguage: AppLanguage;
}): Promise<{ importedLanguage: AppLanguage; directionChanged: boolean }> {
  const { importedLanguage } = await params.backupService.applyStagedBackup({
    stagingDirUri: params.stagingDirUri,
    manifest: params.manifest,
  });

  await syncNotifications({
    repo: params.repo,
    notifications: params.notifications,
  });

  const prevRtl = params.previousLanguage === 'ar';
  const nextRtl = importedLanguage === 'ar';
  return {
    importedLanguage,
    directionChanged: prevRtl !== nextRtl,
  };
}
