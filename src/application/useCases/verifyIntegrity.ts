import type {
  LedgerRepositoryPort,
  MediaStorePort,
  NotificationDriverPort,
  OcrEnginePort,
  OfflineSpeechPort,
  PlatformBridgePort,
} from '@domain/ports';

export interface IntegrityVerificationReport {
  sqliteOk: boolean;
  transferImbalanceMillimes: bigint;
  missingReceipts: string[];
  orphanedReceipts: string[];
  tableCounts: Record<string, number>;
  pendingNotifications: number;
  exactAlarmsEnabled: boolean;
  ocrReady: boolean;
  ocrArabicSupported: boolean;
  voiceSupported: boolean;
  voiceLocaleInstalled: boolean;
}

export async function verifyIntegrity(params: {
  repo: LedgerRepositoryPort;
  mediaStore: MediaStorePort;
  notifications: NotificationDriverPort;
  platform: PlatformBridgePort;
  ocrEngine: OcrEnginePort;
  speech: OfflineSpeechPort;
}): Promise<IntegrityVerificationReport> {
  const [
    dbChecks,
    attachments,
    pendingNotifications,
    exactAlarmsEnabled,
    ocrHealth,
    speechReadiness,
  ] = await Promise.all([
    params.repo.runIntegrityChecks(),
    params.repo.listAllAttachments(),
    params.notifications.getPendingCount(),
    params.platform.canScheduleExactAlarms(),
    params.ocrEngine.getHealthStatus(),
    params.speech.checkReadiness(),
  ]);

  const parity = await params.mediaStore.verifyReceiptParity(
    attachments.map((a) => a.relativePath)
  );

  return {
    sqliteOk: dbChecks.sqliteOk,
    transferImbalanceMillimes: dbChecks.transferImbalanceMillimes,
    missingReceipts: parity.missing,
    orphanedReceipts: parity.orphaned,
    tableCounts: dbChecks.tableCounts,
    pendingNotifications,
    exactAlarmsEnabled,
    ocrReady: ocrHealth.ready,
    ocrArabicSupported: ocrHealth.arabicSupported,
    voiceSupported: speechReadiness.supported,
    voiceLocaleInstalled: speechReadiness.localeInstalled,
  };
}
