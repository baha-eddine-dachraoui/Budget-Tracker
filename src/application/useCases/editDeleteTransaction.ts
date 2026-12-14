import { convertToTndMillimes } from '@domain/money';
import type {
  LedgerRepositoryPort,
  MediaStorePort,
  NotificationDriverPort,
} from '@domain/ports';
import type { Transaction } from '@domain/types';
import { runWriteAlertCheck } from './commitTransaction';

export async function editTransaction(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  transactionId: string;
  patch: Partial<{
    accountId: string;
    categoryId: string | null;
    placeName: string | null;
    supplierName: string | null;
    note: string;
    tndAmountMillimes: bigint;
    originalAmountMinor: bigint;
    occurredAtUtcMs: number;
    occurredLocalDate: string;
  }>;
  nowDate?: Date;
}): Promise<void> {
  const nowDate = params.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();
  const existing = await params.repo.getTransactionById(params.transactionId);
  if (!existing) {
    throw new Error(`Transaction ${params.transactionId} not found.`);
  }

  if (existing.transferGroupId) {
    await params.repo.updateTransferPair(existing.transferGroupId, {
      tndAmountMillimes: params.patch.tndAmountMillimes ?? params.patch.originalAmountMinor,
      note: params.patch.note,
      occurredAtUtcMs: params.patch.occurredAtUtcMs,
      occurredLocalDate: params.patch.occurredLocalDate,
      updatedAt: nowIso,
    });
    const legs = await params.repo.getTransactionsByTransferGroup(
      existing.transferGroupId
    );
    for (const leg of legs) {
      await runWriteAlertCheck({
        repo: params.repo,
        notifications: params.notifications,
        accountId: leg.accountId,
        triggerSource: leg.entryType === 'transfer_out' ? 'transfer_out' : 'income',
        nowDate,
      });
    }
    return;
  }

  const updatePayload: Partial<Omit<Transaction, 'id' | 'createdAt'>> = {
    ...params.patch,
    updatedAt: nowIso,
  };
  if (params.patch.originalAmountMinor !== undefined && params.patch.tndAmountMillimes === undefined) {
    if (existing.originalCurrency === 'TND') {
      updatePayload.tndAmountMillimes = params.patch.originalAmountMinor;
    } else if (existing.fxRateMicros !== null) {
      updatePayload.tndAmountMillimes = convertToTndMillimes(
        params.patch.originalAmountMinor,
        existing.originalCurrency,
        existing.fxRateMicros
      );
    }
  }

  await params.repo.updateTransaction(existing.id, updatePayload);

  const affectedAccounts = new Set<string>([existing.accountId]);
  if (params.patch.accountId) affectedAccounts.add(params.patch.accountId);

  for (const accountId of affectedAccounts) {
    await runWriteAlertCheck({
      repo: params.repo,
      notifications: params.notifications,
      accountId,
      triggerSource: existing.entryType === 'expense' ? 'expense' : 'income',
      nowDate,
    });
  }
}

export async function deleteTransactionById(params: {
  repo: LedgerRepositoryPort;
  mediaStore?: MediaStorePort;
  notifications?: NotificationDriverPort;
  transactionId: string;
  nowDate?: Date;
}): Promise<void> {
  const nowDate = params.nowDate ?? new Date();
  const existing = await params.repo.getTransactionById(params.transactionId);
  if (!existing) return;

  if (existing.transferGroupId) {
    const legs = await params.repo.getTransactionsByTransferGroup(
      existing.transferGroupId
    );
    await params.repo.deleteTransferGroup(existing.transferGroupId);
    for (const leg of legs) {
      await runWriteAlertCheck({
        repo: params.repo,
        notifications: params.notifications,
        accountId: leg.accountId,
        triggerSource: 'income',
        nowDate,
      });
    }
    return;
  }

  const { deletedAttachments } = await params.repo.deleteTransaction(existing.id);
  if (params.mediaStore) {
    for (const att of deletedAttachments) {
      const remainingRefs = await params.repo.countAttachmentsBySha256(att.sha256);
      await params.mediaStore.deleteReceiptIfUnreferenced(
        att.relativePath,
        remainingRefs
      );
    }
  }

  await runWriteAlertCheck({
    repo: params.repo,
    notifications: params.notifications,
    accountId: existing.accountId,
    triggerSource: 'income',
    nowDate,
  });
}
