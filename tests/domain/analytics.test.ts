import { computeAnalyticsFromRollups } from '@domain/analytics/projections';
import type { AnalyticsRollupRow } from '@domain/types';
import { describe, expect, it } from 'vitest';

describe('Three-scope analytics projection engine (CUJ 5)', () => {
  const rollups: AnalyticsRollupRow[] = [
    // Opening balance on Main: 3,000 TND (excluded from spend/inflow)
    {
      accountId: 'acc-main',
      entryType: 'opening_balance',
      fxStatus: 'native',
      categoryId: null,
      placeName: null,
      supplierName: null,
      occurredLocalDate: '2026-12-01',
      totalTndMillimes: 3_000_000n,
      txCount: 1,
    },
    // Internal transfer 1,000 TND Main -> @4youth
    {
      accountId: 'acc-main',
      entryType: 'transfer_out',
      fxStatus: 'native',
      categoryId: null,
      placeName: null,
      supplierName: null,
      occurredLocalDate: '2026-12-02',
      totalTndMillimes: 1_000_000n,
      txCount: 1,
    },
    {
      accountId: 'acc-4youth',
      entryType: 'transfer_in',
      fxStatus: 'native',
      categoryId: null,
      placeName: null,
      supplierName: null,
      occurredLocalDate: '2026-12-02',
      totalTndMillimes: 1_000_000n,
      txCount: 1,
    },
    // Spend 820 TND on @4youth (provisional FX on 156 TND subset)
    {
      accountId: 'acc-4youth',
      entryType: 'expense',
      fxStatus: 'native',
      categoryId: 'cat-tech',
      placeName: 'Lac 2',
      supplierName: 'MyTek',
      occurredLocalDate: '2026-12-03',
      totalTndMillimes: 664_000n,
      txCount: 2,
    },
    {
      accountId: 'acc-4youth',
      entryType: 'expense',
      fxStatus: 'provisional',
      categoryId: 'cat-bills',
      placeName: null,
      supplierName: 'Vercel',
      occurredLocalDate: '2026-12-04',
      totalTndMillimes: 156_000n,
      txCount: 1,
    },
    // External inflow 500 TND into @4youth
    {
      accountId: 'acc-4youth',
      entryType: 'income',
      fxStatus: 'native',
      categoryId: 'cat-income',
      placeName: null,
      supplierName: 'Sponsor',
      occurredLocalDate: '2026-12-05',
      totalTndMillimes: 500_000n,
      txCount: 1,
    },
  ];

  const range = {
    startLocalDate: '2026-12-01',
    endLocalDate: '2026-12-31',
    todayLocalDate: '2026-12-10',
  };

  it('verifies Combined, Main-only, and @4youth-only analytics without double-counting transfers or opening balances', () => {
    const combined = computeAnalyticsFromRollups(
      rollups,
      { kind: 'combined' },
      range,
      { 'cat-tech': 'Tech & Gear', 'cat-bills': 'Bills & Hosting' },
      'acc-main'
    );
    expect(combined.totalSpendMillimes).toBe(820_000n);
    expect(combined.totalInflowMillimes).toBe(500_000n);
    expect(combined.netCashflowMillimes).toBe(-320_000n);
    expect(combined.netTransfersMillimes).toBe(0n);
    expect(combined.provisionalSpendMillimes).toBe(156_000n);
    expect(combined.elapsedDays).toBe(10); // Clamped to todayLocalDate, not future Dec 31
    expect(combined.burnRateMillimesPerDay).toBe(82_000n);
    expect(combined.byCategory[0]?.label).toBe('Tech & Gear');
    expect(combined.bySupplier[0]?.label).toBe('MyTek');
    expect(combined.byPlace[0]?.label).toBe('Lac 2');
    expect(combined.byIncomeSource[0]?.label).toBe('Sponsor');
    expect(combined.byIncomeSource[0]?.totalMillimes).toBe(500_000n);
    expect(combined.byIncomeCategory[0]?.totalMillimes).toBe(500_000n);

    const mainOnly = computeAnalyticsFromRollups(
      rollups,
      { kind: 'main' },
      range,
      {},
      'acc-main'
    );
    expect(mainOnly.totalSpendMillimes).toBe(0n);
    expect(mainOnly.totalInflowMillimes).toBe(0n);
    expect(mainOnly.netTransfersMillimes).toBe(-1_000_000n);

    const projectOnly = computeAnalyticsFromRollups(
      rollups,
      { kind: 'project', projectId: 'acc-4youth' },
      range,
      {},
      'acc-main'
    );
    expect(projectOnly.totalSpendMillimes).toBe(820_000n);
    expect(projectOnly.totalInflowMillimes).toBe(500_000n);
    expect(projectOnly.netTransfersMillimes).toBe(1_000_000n);

    // Out-of-range dates excluded and provisional inflow tracked
    const provInflow = computeAnalyticsFromRollups(
      [
        ...rollups,
        {
          accountId: 'acc-main',
          entryType: 'income',
          fxStatus: 'provisional',
          categoryId: 'cat-income',
          placeName: null,
          supplierName: null,
          occurredLocalDate: '2026-12-06',
          totalTndMillimes: 300_000n,
          txCount: 1,
        },
        {
          accountId: 'acc-main',
          entryType: 'expense',
          fxStatus: 'native',
          categoryId: 'cat-food',
          placeName: null,
          supplierName: null,
          occurredLocalDate: '2026-11-15',
          totalTndMillimes: 999_000n,
          txCount: 1,
        },
      ],
      { kind: 'combined' },
      range,
      {},
      'acc-main'
    );
    expect(provInflow.provisionalInflowMillimes).toBe(300_000n);
    expect(provInflow.totalSpendMillimes).toBe(820_000n);
    expect(provInflow.byIncomeSource).toHaveLength(2);
    expect(provInflow.byIncomeSource[0]?.label).toBe('Sponsor');
    expect(provInflow.byIncomeSource[1]?.label).toBe('Income');
  });
});
