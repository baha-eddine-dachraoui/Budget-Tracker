import { CURRENCY_EXPONENT } from './money';
import type { Transaction } from './types';

export interface ProjectThresholdEvaluation {
  totalFundedMillimes: bigint;
  totalSpentMillimes: bigint;
  spentPctDisplay: number;
  breached: boolean;
}

/**
 * Evaluates a project's spending percentage against its Net Funded Balance using exact BigInt
 * cross-multiplication (no truncating float/int division).
 * Treats totalFundedMillimes <= 0 && totalSpentMillimes > 0 as overspent (breached).
 */
export function computeProjectSpentThreshold(
  totalFundedMillimes: bigint,
  totalSpentMillimes: bigint,
  budgetAlertPct: number | null
): ProjectThresholdEvaluation {
  if (totalSpentMillimes <= 0n) {
    return {
      totalFundedMillimes,
      totalSpentMillimes,
      spentPctDisplay: 0,
      breached: false,
    };
  }

  if (totalFundedMillimes <= 0n) {
    return {
      totalFundedMillimes,
      totalSpentMillimes,
      spentPctDisplay: 100,
      breached: budgetAlertPct !== null,
    };
  }

  // Display percentage rounded half-up to nearest integer (capped visually by caller if needed)
  const spentPctDisplay = Number(
    (totalSpentMillimes * 100n + totalFundedMillimes / 2n) / totalFundedMillimes
  );

  const breached =
    budgetAlertPct !== null &&
    totalSpentMillimes * 100n >= totalFundedMillimes * BigInt(budgetAlertPct);

  return {
    totalFundedMillimes,
    totalSpentMillimes,
    spentPctDisplay,
    breached,
  };
}

export function buildTransferPair(params: {
  sourceAccountId: string;
  destAccountId: string;
  sourceKind: 'main' | 'project';
  destKind: 'main' | 'project';
  amountMillimes: bigint;
  occurredAtUtcMs: number;
  occurredLocalDate: string;
  note: string;
  nowIso: string;
  generateId: () => string;
}): { outTx: Transaction; inTx: Transaction; transferGroupId: string } {
  if (params.sourceAccountId === params.destAccountId) {
    throw new Error('Transfer source and destination accounts must differ.');
  }
  if (params.sourceKind === params.destKind) {
    throw new Error('Transfers are restricted strictly to Main <-> Project accounts.');
  }
  if (params.amountMillimes <= 0n) {
    throw new Error('Transfer amount must be strictly positive.');
  }

  const transferGroupId = params.generateId();
  const base = {
    transferGroupId,
    originalAmountMinor: params.amountMillimes,
    originalCurrency: 'TND' as const,
    currencyExponent: 3 as const,
    tndAmountMillimes: params.amountMillimes,
    fxStatus: 'native' as const,
    fxRateMicros: null,
    fxProvider: null,
    fxRateAt: null,
    categoryId: null,
    placeName: null,
    supplierName: null,
    note: params.note.trim(),
    captureSource: 'manual' as const,
    rawInputText: '',
    occurredAtUtcMs: params.occurredAtUtcMs,
    occurredLocalDate: params.occurredLocalDate,
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };

  const outTx: Transaction = {
    ...base,
    id: params.generateId(),
    accountId: params.sourceAccountId,
    entryType: 'transfer_out',
  };

  const inTx: Transaction = {
    ...base,
    id: params.generateId(),
    accountId: params.destAccountId,
    entryType: 'transfer_in',
  };

  validateTransactionInvariants(outTx);
  validateTransactionInvariants(inTx);

  return { outTx, inTx, transferGroupId };
}

export function validateTransactionInvariants(tx: Transaction): void {
  if (tx.originalAmountMinor <= 0n) {
    throw new Error('originalAmountMinor must be > 0.');
  }
  if (tx.tndAmountMillimes <= 0n) {
    throw new Error('tndAmountMillimes must be > 0.');
  }
  if (tx.currencyExponent !== CURRENCY_EXPONENT[tx.originalCurrency]) {
    throw new Error(
      `Currency exponent mismatch for ${tx.originalCurrency}: expected ${CURRENCY_EXPONENT[tx.originalCurrency]}, got ${tx.currencyExponent}.`
    );
  }
  if (tx.originalCurrency === 'TND') {
    if (tx.fxStatus !== 'native') {
      throw new Error('TND transactions must have fxStatus = native.');
    }
    if (tx.originalAmountMinor !== tx.tndAmountMillimes) {
      throw new Error('TND transactions must have equal originalAmountMinor and tndAmountMillimes.');
    }
  } else if (tx.fxStatus === 'native') {
    throw new Error(`Foreign currency ${tx.originalCurrency} cannot have fxStatus = native.`);
  }

  const isTransfer = tx.entryType === 'transfer_out' || tx.entryType === 'transfer_in';
  if (isTransfer) {
    if (!tx.transferGroupId) {
      throw new Error('Transfer transactions require a non-null transferGroupId.');
    }
    if (tx.originalCurrency !== 'TND' || tx.fxStatus !== 'native') {
      throw new Error('Main <-> Project transfers must be TND native.');
    }
  } else if (tx.transferGroupId !== null) {
    throw new Error('Non-transfer transactions must have transferGroupId = null.');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.occurredLocalDate)) {
    throw new Error(`Invalid occurredLocalDate format: "${tx.occurredLocalDate}"`);
  }
}

export function validateAccountSlug(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!/^[a-z0-9_-]{2,24}$/.test(normalized)) {
    throw new Error(
      'Project handle must be 2–24 lowercase characters (letters, digits, - or _).'
    );
  }
  if (normalized === 'main') {
    throw new Error('Handle "main" is reserved.');
  }
  return normalized;
}
