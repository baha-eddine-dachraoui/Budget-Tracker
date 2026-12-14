import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import { runWriteAlertCheck } from './commitTransaction';

/**
 * One-tap "Set actual TND charged" manual override locking tnd_amount_millimes
 * against future automatic FX settlement without altering original USD/EUR amount.
 */
export async function overrideTransactionFx(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  transactionId: string;
  actualTndMillimes: bigint;
  nowDate?: Date;
}): Promise<void> {
  if (params.actualTndMillimes <= 0n) {
    throw new Error('Actual TND charged must be greater than zero.');
  }

  const nowDate = params.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();
  const tx = await params.repo.getTransactionById(params.transactionId);
  if (!tx) {
    throw new Error(`Transaction ${params.transactionId} not found.`);
  }
  if (tx.originalCurrency === 'TND') {
    throw new Error('Manual FX override applies only to USD/EUR transactions.');
  }

  await params.repo.updateTransaction(tx.id, {
    tndAmountMillimes: params.actualTndMillimes,
    fxStatus: 'manual_override',
    fxProvider: 'manual',
    fxRateAt: nowIso,
    updatedAt: nowIso,
  });

  await runWriteAlertCheck({
    repo: params.repo,
    notifications: params.notifications,
    accountId: tx.accountId,
    triggerSource: tx.entryType === 'expense' ? 'fx_settlement' : 'income',
    nowDate,
  });
}
