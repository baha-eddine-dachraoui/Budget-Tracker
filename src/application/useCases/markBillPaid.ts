import { isBillPaidInCurrentCycle } from '@domain/alerts/alertPlanner';
import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import { commitTransaction, type CommitTransactionResult } from './commitTransaction';

export async function markBillPaid(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  billId: string;
  overrideAmountMinor?: bigint;
  forceIfAlreadyPaidInCycle?: boolean;
  occurredLocalDate: string;
  isOnline?: boolean;
  generateId: () => string;
  nowDate?: Date;
}): Promise<CommitTransactionResult> {
  const nowDate = params.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();

  const bills = await params.repo.listRecurringBills();
  const bill = bills.find((b) => b.id === params.billId);
  if (!bill) {
    throw new Error(`Recurring bill ${params.billId} not found.`);
  }

  if (!params.forceIfAlreadyPaidInCycle && isBillPaidInCurrentCycle(bill, nowDate)) {
    throw new Error(
      `Bill "${bill.title}" was already marked as paid in the current billing cycle.`
    );
  }

  const account = await params.repo.getAccountById(bill.accountId);
  if (!account) {
    throw new Error(`Linked account ${bill.accountId} not found.`);
  }

  const result = await commitTransaction({
    repo: params.repo,
    notifications: params.notifications,
    draft: {
      amountMinor: params.overrideAmountMinor ?? bill.amountMinor,
      currency: bill.currency,
      direction: 'expense',
      accountId: account.id,
      accountSlug: account.slug,
      categoryId: bill.categoryId,
      categorySlugHint: bill.categoryId ? null : 'bills',
      placeName: null,
      supplierName: bill.title,
      note: bill.title,
      occurredAtUtcMs: nowDate.getTime(),
      occurredLocalDate: params.occurredLocalDate,
      captureSource: 'recurring',
      rawInputText: `recurring:${bill.id}`,
      attachmentTempRef: null,
      confidence: {
        overall: 'high',
        amount: 'high',
        currency: 'high',
        account: 'high',
        date: 'high',
        supplier: 'high',
        place: 'low',
      },
      disambiguationOptions: [],
      requiresConfirmation: false,
    },
    isOnline: params.isOnline,
    generateId: params.generateId,
    nowDate,
  });

  await params.repo.markRecurringBillPaid(bill.id, nowIso, nowIso);
  return result;
}
