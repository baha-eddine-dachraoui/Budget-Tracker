import { performance } from 'node:perf_hooks';
import { parseChatInput } from '@domain/capture/chatParser';
import type { Account, Transaction } from '@domain/types';
import { describe, expect, it } from 'vitest';
import goldenCases from '../fixtures/chat-golden.json';

const TEST_ACCOUNTS: Account[] = [
  {
    id: 'acc-main',
    kind: 'main',
    name: 'Main Money',
    slug: 'main',
    lowBalanceFloorMillimes: null,
    budgetAlertPct: null,
    floorAlertArmed: true,
    budgetAlertArmed: true,
    archivedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'acc-4youth',
    kind: 'project',
    name: '4Youth',
    slug: '4youth',
    lowBalanceFloorMillimes: null,
    budgetAlertPct: 80,
    floorAlertArmed: true,
    budgetAlertArmed: true,
    archivedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

describe('Chat parser golden corpus (Arabizi / French / English)', () => {
  it('achieves >= 95% exact extraction accuracy at p95 < 50ms per phrase', () => {
    expect(goldenCases.length).toBeGreaterThanOrEqual(50);

    let exactMatches = 0;
    const durationsMs: number[] = [];

    for (const tc of goldenCases) {
      const t0 = performance.now();
      const draft = parseChatInput(tc.input, {
        accounts: TEST_ACCOUNTS,
        recentTransactions: [],
        nowUtcMs: 1_765_536_000_000,
        localDate: '2026-12-12',
      });
      durationsMs.push(performance.now() - t0);

      const ok =
        draft.amountMinor === BigInt(tc.amountMinor) &&
        draft.currency === tc.currency &&
        draft.direction === tc.direction &&
        draft.accountSlug === tc.accountSlug;

      if (ok) exactMatches += 1;

      if (tc.requiresConfirmation) {
        expect(draft.requiresConfirmation).toBe(true);
        expect(draft.disambiguationOptions.length).toBe(2);
      }
    }

    const accuracy = exactMatches / goldenCases.length;
    durationsMs.sort((a, b) => a - b);
    const p95 = durationsMs[Math.floor(durationsMs.length * 0.95)] ?? 0;

    expect(accuracy).toBeGreaterThanOrEqual(0.95);
    expect(p95).toBeLessThan(50);
  });

  it('suggests recent transaction metadata and flags unknown/multiple @project handles', () => {
    const recent: Transaction[] = [
      {
        id: 'tx-prev',
        accountId: 'acc-main',
        entryType: 'expense',
        transferGroupId: null,
        originalAmountMinor: 10_000n,
        originalCurrency: 'TND',
        currencyExponent: 3,
        tndAmountMillimes: 10_000n,
        fxStatus: 'native',
        fxRateMicros: null,
        fxProvider: null,
        fxRateAt: null,
        categoryId: 'cat-food',
        placeName: 'Lac 2',
        supplierName: 'Chez Ali',
        note: 'kaskrout',
        captureSource: 'chat',
        rawInputText: '10 tnd kaskrout',
        occurredAtUtcMs: 1_765_500_000_000,
        occurredLocalDate: '2026-12-11',
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      },
    ];

    const suggested = parseChatInput('8 tnd kaskrout', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: recent,
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-12',
    });
    expect(suggested.categoryId).toBe('cat-food');
    expect(suggested.placeName).toBe('Lac 2');
    expect(suggested.supplierName).toBe('Chez Ali');

    const unknownMention = parseChatInput('20 tnd book @unknown', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-12',
    });
    expect(unknownMention.requiresConfirmation).toBe(true);
    expect(unknownMention.confidence.account).toBe('low');

    const missingAmount = parseChatInput('chrit kaskrout', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-12',
    });
    expect(missingAmount.amountMinor).toBeNull();
    expect(missingAmount.requiresConfirmation).toBe(true);

    const multiMention = parseChatInput('25 tnd lunch @4youth @other', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-12',
    });
    expect(multiMention.confidence.account).toBe('low');
    expect(multiMention.requiresConfirmation).toBe(true);

    const placeAndSupplier = parseChatInput('15 tnd coffee chez ben yedder fi lac', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-12',
    });
    expect(placeAndSupplier.supplierName).toBe('ben yedder');
    expect(placeAndSupplier.placeName).toBe('lac');
  });
});
