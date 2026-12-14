import type {
  AnalyticsProjection,
  AnalyticsRollupRow,
  AnalyticsScope,
  RankedBreakdownItem,
} from '../types';

export interface AnalyticsRange {
  startLocalDate: string; // YYYY-MM-DD
  endLocalDate: string; // YYYY-MM-DD
  todayLocalDate: string; // YYYY-MM-DD
}

function parseUtcDateMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1);
}

function computeElapsedDays(range: AnalyticsRange): number {
  const startMs = parseUtcDateMs(range.startLocalDate);
  const effectiveEndDate =
    range.endLocalDate < range.todayLocalDate
      ? range.endLocalDate
      : range.todayLocalDate;
  const endMs = parseUtcDateMs(effectiveEndDate);
  if (endMs < startMs) return 1;
  return Math.max(1, Math.floor((endMs - startMs) / 86_400_000) + 1);
}

function buildRankedList(
  map: Map<string, { label: string; totalMillimes: bigint; txCount: number }>,
  grandTotal: bigint
): RankedBreakdownItem[] {
  const items = Array.from(map.entries()).map(([key, val]) => {
    const sharePct =
      grandTotal > 0n
        ? Number((val.totalMillimes * 1000n) / grandTotal) / 10
        : 0;
    return {
      key,
      label: val.label,
      totalMillimes: val.totalMillimes,
      txCount: val.txCount,
      sharePct,
    };
  });

  return items.sort((a, b) =>
    b.totalMillimes > a.totalMillimes
      ? 1
      : b.totalMillimes < a.totalMillimes
        ? -1
        : a.label.localeCompare(b.label)
  );
}

export interface AnalyticsFallbackLabels {
  other?: string;
  income?: string;
}

/**
 * Single production + test analytics projection engine consuming coarse SQLite rollup rows.
 * Excludes transfer_in, transfer_out, and opening_balance from spend and inflow totals.
 */
export function computeAnalyticsFromRollups(
  rollups: AnalyticsRollupRow[],
  scope: AnalyticsScope,
  range: AnalyticsRange,
  categoryLabels: Record<string, string> = {},
  mainAccountId = 'main',
  fallbackLabels: AnalyticsFallbackLabels = {}
): AnalyticsProjection {
  const otherLabel = fallbackLabels.other ?? 'Other';
  const incomeLabel = fallbackLabels.income ?? 'Income';
  let totalSpendMillimes = 0n;
  let totalInflowMillimes = 0n;
  let netTransfersMillimes = 0n;
  let provisionalSpendMillimes = 0n;
  let provisionalInflowMillimes = 0n;

  const byCategoryMap = new Map<string, { label: string; totalMillimes: bigint; txCount: number }>();
  const bySupplierMap = new Map<string, { label: string; totalMillimes: bigint; txCount: number }>();
  const byPlaceMap = new Map<string, { label: string; totalMillimes: bigint; txCount: number }>();
  const byIncomeSourceMap = new Map<string, { label: string; totalMillimes: bigint; txCount: number }>();
  const byIncomeCategoryMap = new Map<string, { label: string; totalMillimes: bigint; txCount: number }>();
  const dailyMap = new Map<string, { spendMillimes: bigint; inflowMillimes: bigint }>();

  const matchesScope = (row: AnalyticsRollupRow): boolean => {
    if (scope.kind === 'combined') return true;
    if (scope.kind === 'main') return row.accountId === mainAccountId;
    return row.accountId === scope.projectId;
  };

  for (const row of rollups) {
    if (!matchesScope(row)) continue;
    if (
      row.occurredLocalDate < range.startLocalDate ||
      row.occurredLocalDate > range.endLocalDate
    ) {
      continue;
    }

    if (row.entryType === 'opening_balance') {
      continue;
    }

    if (row.entryType === 'transfer_in') {
      if (scope.kind !== 'combined') {
        netTransfersMillimes += row.totalTndMillimes;
      }
      continue;
    }

    if (row.entryType === 'transfer_out') {
      if (scope.kind !== 'combined') {
        netTransfersMillimes -= row.totalTndMillimes;
      }
      continue;
    }

    const daily = dailyMap.get(row.occurredLocalDate) ?? {
      spendMillimes: 0n,
      inflowMillimes: 0n,
    };

    if (row.entryType === 'expense') {
      totalSpendMillimes += row.totalTndMillimes;
      if (row.fxStatus === 'provisional') {
        provisionalSpendMillimes += row.totalTndMillimes;
      }
      daily.spendMillimes += row.totalTndMillimes;

      const catKey = row.categoryId ?? 'uncategorized';
      const catEntry = byCategoryMap.get(catKey) ?? {
        label: categoryLabels[catKey] ?? otherLabel,
        totalMillimes: 0n,
        txCount: 0,
      };
      catEntry.totalMillimes += row.totalTndMillimes;
      catEntry.txCount += row.txCount;
      byCategoryMap.set(catKey, catEntry);

      if (row.supplierName && row.supplierName.trim()) {
        const supKey = row.supplierName.trim().toLowerCase();
        const supEntry = bySupplierMap.get(supKey) ?? {
          label: row.supplierName.trim(),
          totalMillimes: 0n,
          txCount: 0,
        };
        supEntry.totalMillimes += row.totalTndMillimes;
        supEntry.txCount += row.txCount;
        bySupplierMap.set(supKey, supEntry);
      }

      if (row.placeName && row.placeName.trim()) {
        const plcKey = row.placeName.trim().toLowerCase();
        const plcEntry = byPlaceMap.get(plcKey) ?? {
          label: row.placeName.trim(),
          totalMillimes: 0n,
          txCount: 0,
        };
        plcEntry.totalMillimes += row.totalTndMillimes;
        plcEntry.txCount += row.txCount;
        byPlaceMap.set(plcKey, plcEntry);
      }
    } else if (row.entryType === 'income') {
      totalInflowMillimes += row.totalTndMillimes;
      if (row.fxStatus === 'provisional') {
        provisionalInflowMillimes += row.totalTndMillimes;
      }
      daily.inflowMillimes += row.totalTndMillimes;

      const incCatKey = row.categoryId ?? 'cat-income';
      const incCatLabel =
        (row.categoryId ? categoryLabels[row.categoryId] : undefined) ??
        categoryLabels['cat-income'] ??
        incomeLabel;
      const incCatEntry = byIncomeCategoryMap.get(incCatKey) ?? {
        label: incCatLabel,
        totalMillimes: 0n,
        txCount: 0,
      };
      incCatEntry.totalMillimes += row.totalTndMillimes;
      incCatEntry.txCount += row.txCount;
      byIncomeCategoryMap.set(incCatKey, incCatEntry);

      const trimmedSource = row.supplierName?.trim();
      const sourceKey = trimmedSource
        ? `src:${trimmedSource.toLowerCase()}`
        : `cat:${incCatKey}`;
      const sourceLabel = trimmedSource || incCatLabel;
      const sourceEntry = byIncomeSourceMap.get(sourceKey) ?? {
        label: sourceLabel,
        totalMillimes: 0n,
        txCount: 0,
      };
      sourceEntry.totalMillimes += row.totalTndMillimes;
      sourceEntry.txCount += row.txCount;
      byIncomeSourceMap.set(sourceKey, sourceEntry);
    }

    dailyMap.set(row.occurredLocalDate, daily);
  }

  const elapsedDays = computeElapsedDays(range);
  const burnRateMillimesPerDay = totalSpendMillimes / BigInt(elapsedDays);

  const dailySpendSeries = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, val]) => ({
      date,
      spendMillimes: val.spendMillimes,
      inflowMillimes: val.inflowMillimes,
    }));

  return {
    scope,
    totalSpendMillimes,
    totalInflowMillimes,
    netCashflowMillimes: totalInflowMillimes - totalSpendMillimes,
    netTransfersMillimes,
    provisionalSpendMillimes,
    provisionalInflowMillimes,
    burnRateMillimesPerDay,
    elapsedDays,
    byCategory: buildRankedList(byCategoryMap, totalSpendMillimes),
    bySupplier: buildRankedList(bySupplierMap, totalSpendMillimes),
    byPlace: buildRankedList(byPlaceMap, totalSpendMillimes),
    byIncomeSource: buildRankedList(byIncomeSourceMap, totalInflowMillimes),
    byIncomeCategory: buildRankedList(byIncomeCategoryMap, totalInflowMillimes),
    dailySpendSeries,
  };
}
