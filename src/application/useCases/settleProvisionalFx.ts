import { convertToTndMillimes } from '@domain/money';
import type {
  FxProviderPort,
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import { runWriteAlertCheck } from './commitTransaction';

export interface SettleProvisionalFxResult {
  settledCount: number;
  totalDeltaMillimes: bigint;
  staleOver48hCount: number;
  offlineOrFailed: boolean;
}

const HOURS_48_MS = 48 * 60 * 60 * 1000;

/**
 * User-confirmed settlement of provisional USD/EUR transactions using freshly fetched TND spot rates.
 * Never mutates ledger rows silently in the background.
 */
export async function settleProvisionalFx(params: {
  repo: LedgerRepositoryPort;
  fxProvider: FxProviderPort;
  notifications?: NotificationDriverPort;
  nowDate?: Date;
}): Promise<SettleProvisionalFxResult> {
  const nowDate = params.nowDate ?? new Date();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();

  const refresh = await params.fxProvider.refreshRatesIfStale(true);
  if (refresh.offlineOrFailed) {
    return {
      settledCount: 0,
      totalDeltaMillimes: 0n,
      staleOver48hCount: 0,
      offlineOrFailed: true,
    };
  }

  const provisional = await params.repo.listProvisionalTransactions();
  if (provisional.length === 0) {
    return {
      settledCount: 0,
      totalDeltaMillimes: 0n,
      staleOver48hCount: 0,
      offlineOrFailed: false,
    };
  }

  const rates = await params.repo.listFxRates();
  const rateByPair = new Map(rates.map((r) => [r.pair, r]));

  const updates: Array<{
    id: string;
    tndAmountMillimes: bigint;
    fxRateMicros: bigint;
    fxProvider: string;
    fxRateAt: string;
    updatedAt: string;
  }> = [];

  let totalDeltaMillimes = 0n;
  let staleOver48hCount = 0;
  const affectedAccounts = new Set<string>();

  for (const tx of provisional) {
    if (tx.originalCurrency === 'TND') continue;
    const pair = tx.originalCurrency === 'USD' ? 'USD_TND' : 'EUR_TND';
    const rate = rateByPair.get(pair);
    if (!rate) continue;

    if (nowMs - tx.occurredAtUtcMs > HOURS_48_MS) {
      staleOver48hCount += 1;
    }

    const nextMillimes = convertToTndMillimes(
      tx.originalAmountMinor,
      tx.originalCurrency,
      rate.rateMicros
    );
    totalDeltaMillimes += nextMillimes - tx.tndAmountMillimes;
    affectedAccounts.add(tx.accountId);

    updates.push({
      id: tx.id,
      tndAmountMillimes: nextMillimes,
      fxRateMicros: rate.rateMicros,
      fxProvider: rate.provider,
      fxRateAt: rate.fetchedAt,
      updatedAt: nowIso,
    });
  }

  if (updates.length > 0) {
    await params.repo.settleProvisionalBatch(updates);
    for (const accountId of affectedAccounts) {
      await runWriteAlertCheck({
        repo: params.repo,
        notifications: params.notifications,
        accountId,
        triggerSource: 'fx_settlement',
        nowDate,
      });
    }
  }

  return {
    settledCount: updates.length,
    totalDeltaMillimes,
    staleOver48hCount,
    offlineOrFailed: false,
  };
}
