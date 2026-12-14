import {
  evaluateWriteAlerts,
  type WriteAlertTriggerSource,
} from '@domain/alerts/alertPlanner';
import { CURRENCY_EXPONENT, convertToTndMillimes } from '@domain/money';
import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import type { Attachment, Transaction, TransactionDraft } from '@domain/types';

export interface CommitTransactionResult {
  transaction: Transaction;
  triggeredImmediateAlerts: Array<{
    kind: 'low_balance_floor' | 'project_budget_pct';
    title: string;
    body: string;
    accountId: string;
  }>;
  deferredToQuietEnd: boolean;
}

export async function runWriteAlertCheck(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  accountId: string;
  triggerSource: WriteAlertTriggerSource;
  nowDate: Date;
}): Promise<{
  immediateAlerts: CommitTransactionResult['triggeredImmediateAlerts'];
  deferredToQuietEnd: boolean;
}> {
  const account = await params.repo.getAccountById(params.accountId);
  if (!account) {
    return { immediateAlerts: [], deferredToQuietEnd: false };
  }
  const [summary, settings, fxRates] = await Promise.all([
    params.repo.getAccountBalanceSummary(account.id),
    params.repo.getSettings(),
    params.repo.listFxRates(),
  ]);

  const evaluation = evaluateWriteAlerts(
    {
      accountId: account.id,
      accountName: account.name,
      accountKind: account.kind,
      balanceMillimes: summary.balanceMillimes,
      totalFundedMillimes: summary.totalFundedMillimes,
      totalSpentMillimes: summary.totalSpentMillimes,
      lowBalanceFloorMillimes: account.lowBalanceFloorMillimes,
      budgetAlertPct: account.budgetAlertPct,
      floorAlertArmed: account.floorAlertArmed,
      budgetAlertArmed: account.budgetAlertArmed,
      archived: account.archivedAt !== null,
    },
    params.triggerSource,
    {
      enabled: settings.quietHoursEnabled,
      start: settings.quietStart,
      end: settings.quietEnd,
    },
    params.nowDate,
    {
      language: settings.language,
      displayCurrency: settings.defaultCurrency ?? 'TND',
      fxRates,
    }
  );

  if (
    evaluation.nextFloorAlertArmed !== account.floorAlertArmed ||
    evaluation.nextBudgetAlertArmed !== account.budgetAlertArmed
  ) {
    await params.repo.updateAccount(account.id, {
      floorAlertArmed: evaluation.nextFloorAlertArmed,
      budgetAlertArmed: evaluation.nextBudgetAlertArmed,
      updatedAt: params.nowDate.toISOString(),
    });
  }

  if (params.notifications) {
    if (evaluation.cancelDeferredAlert) {
      await params.notifications.cancelDeferredThresholdAlert();
    }
    if (evaluation.deferredAlert) {
      await params.notifications.scheduleDeferredThresholdAlert(
        evaluation.deferredAlert
      );
    }
    for (const alert of evaluation.immediateAlerts) {
      await params.notifications.fireImmediateAlert({
        title: alert.title,
        body: alert.body,
        data: { accountId: alert.accountId, kind: alert.kind },
      });
    }
  }

  return {
    immediateAlerts: evaluation.immediateAlerts,
    deferredToQuietEnd: evaluation.deferredAlert !== null,
  };
}

export async function commitTransaction(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  draft: TransactionDraft;
  entryTypeOverride?: 'opening_balance';
  manualTndOverrideMillimes?: bigint;
  isOnline?: boolean;
  generateId: () => string;
  nowDate?: Date;
}): Promise<CommitTransactionResult> {
  const nowDate = params.nowDate ?? new Date();
  const nowIso = nowDate.toISOString();
  const { draft } = params;

  if (draft.amountMinor === null || draft.amountMinor <= 0n) {
    throw new Error('Cannot commit transaction without a positive amount.');
  }

  const entryType = params.entryTypeOverride ?? draft.direction;
  let tndAmountMillimes: bigint;
  let fxStatus: Transaction['fxStatus'] = 'native';
  let fxRateMicros: bigint | null = null;
  let fxProvider: string | null = null;
  let fxRateAt: string | null = null;

  if (draft.currency === 'TND') {
    tndAmountMillimes = draft.amountMinor;
    fxStatus = 'native';
  } else if (params.manualTndOverrideMillimes && params.manualTndOverrideMillimes > 0n) {
    tndAmountMillimes = params.manualTndOverrideMillimes;
    fxStatus = 'manual_override';
    fxProvider = 'manual';
    fxRateAt = nowIso;
  } else {
    const pair = draft.currency === 'USD' ? 'USD_TND' : 'EUR_TND';
    const cached = await params.repo.getFxRate(pair);
    if (!cached) {
      throw new Error(
        `No cached FX rate available for ${pair}. Enter an exact TND amount manually or connect online.`
      );
    }
    tndAmountMillimes = convertToTndMillimes(
      draft.amountMinor,
      draft.currency,
      cached.rateMicros
    );
    fxRateMicros = cached.rateMicros;
    fxProvider = cached.provider;
    fxRateAt = cached.fetchedAt;
    fxStatus = params.isOnline ? 'settled' : 'provisional';
  }

  // Resolve categoryId from slug hint if categoryId wasn't explicitly set
  let categoryId = draft.categoryId;
  if (!categoryId && draft.categorySlugHint) {
    const cats = await params.repo.listCategories();
    const found = cats.find((c) => c.slug === draft.categorySlugHint);
    categoryId = found?.id ?? null;
  }

  const txId = params.generateId();
  const tx: Transaction = {
    id: txId,
    accountId: draft.accountId,
    entryType,
    transferGroupId: null,
    originalAmountMinor: draft.amountMinor,
    originalCurrency: draft.currency,
    currencyExponent: CURRENCY_EXPONENT[draft.currency],
    tndAmountMillimes,
    fxStatus,
    fxRateMicros,
    fxProvider,
    fxRateAt,
    categoryId,
    placeName: draft.placeName?.trim() || null,
    supplierName: draft.supplierName?.trim() || null,
    note: draft.note.trim(),
    captureSource: draft.captureSource,
    rawInputText: draft.rawInputText,
    occurredAtUtcMs: draft.occurredAtUtcMs,
    occurredLocalDate: draft.occurredLocalDate,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let attachment: Attachment | null = null;
  if (draft.attachmentTempRef) {
    attachment = {
      id: params.generateId(),
      transactionId: txId,
      sha256: draft.attachmentTempRef.sha256,
      relativePath: draft.attachmentTempRef.relativePath,
      mimeType: 'image/jpeg',
      byteSize: draft.attachmentTempRef.byteSize,
      ocrRawJson: draft.attachmentTempRef.ocrRawJson,
      createdAt: nowIso,
    };
  }

  await params.repo.insertTransaction(tx, attachment);

  const triggerSource: WriteAlertTriggerSource =
    entryType === 'expense' ? 'expense' : 'income';
  const alertResult = await runWriteAlertCheck({
    repo: params.repo,
    notifications: params.notifications,
    accountId: tx.accountId,
    triggerSource,
    nowDate,
  });

  return {
    transaction: tx,
    triggeredImmediateAlerts: alertResult.immediateAlerts,
    deferredToQuietEnd: alertResult.deferredToQuietEnd,
  };
}
