import { buildTransferPair } from '@domain/ledger';
import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import { runWriteAlertCheck } from './commitTransaction';

export async function transferFunds(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  sourceAccountId: string;
  destAccountId: string;
  amountMillimes: bigint;
  note?: string;
  occurredAtUtcMs?: number;
  occurredLocalDate: string;
  generateId: () => string;
  nowDate?: Date;
}): Promise<{ transferGroupId: string }> {
  const nowDate = params.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();
  const source = await params.repo.getAccountById(params.sourceAccountId);
  const dest = await params.repo.getAccountById(params.destAccountId);

  if (!source || !dest) {
    throw new Error('Transfer source and destination accounts must exist.');
  }
  if (source.archivedAt !== null || dest.archivedAt !== null) {
    throw new Error('Archived projects cannot participate in transfers.');
  }

  const { outTx, inTx, transferGroupId } = buildTransferPair({
    sourceAccountId: source.id,
    destAccountId: dest.id,
    sourceKind: source.kind,
    destKind: dest.kind,
    amountMillimes: params.amountMillimes,
    occurredAtUtcMs: params.occurredAtUtcMs ?? nowDate.getTime(),
    occurredLocalDate: params.occurredLocalDate,
    note: params.note ?? `Transfer ${source.name} -> ${dest.name}`,
    nowIso,
    generateId: params.generateId,
  });

  await params.repo.insertTransferPair(outTx, inTx);

  // Source uses 'transfer_out' (checks low-balance floor, never fires project % overspend alarm)
  await runWriteAlertCheck({
    repo: params.repo,
    notifications: params.notifications,
    accountId: source.id,
    triggerSource: 'transfer_out',
    nowDate,
  });

  // Destination received funding: re-evaluates and re-arms thresholds if recovered
  await runWriteAlertCheck({
    repo: params.repo,
    notifications: params.notifications,
    accountId: dest.id,
    triggerSource: 'income',
    nowDate,
  });

  return { transferGroupId };
}
