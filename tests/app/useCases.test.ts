import { commitTransaction } from '@app/useCases/commitTransaction';
import {
  deleteTransactionById,
  editTransaction,
} from '@app/useCases/editDeleteTransaction';
import { createProject } from '@app/useCases/manageProjects';
import { markBillPaid } from '@app/useCases/markBillPaid';
import { overrideTransactionFx } from '@app/useCases/overrideTransactionFx';
import { settleProvisionalFx } from '@app/useCases/settleProvisionalFx';
import { transferFunds } from '@app/useCases/transferFunds';
import { parseChatInput } from '@domain/capture/chatParser';
import type { FxProviderPort, NotificationDriverPort } from '@domain/ports';
import { describe, expect, it, vi } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

describe('End-to-end application use-cases (CUJs 1, 4, 5, 6)', () => {
  it('runs full CUJ 1 + CUJ 4 + CUJ 5 + CUJ 6 lifecycle against Drizzle SQLite with zero drift', async () => {
    const { rawDb, repo } = createTestSqliteDriver();
    try {
      let seq = 0;
      const generateId = () => `id-${++seq}`;
      const notifications: NotificationDriverPort = {
        syncRepeatingTriggers: vi.fn(async () => {}),
        fireImmediateAlert: vi.fn(async () => {}),
        scheduleDeferredThresholdAlert: vi.fn(async () => {}),
        cancelDeferredThresholdAlert: vi.fn(async () => {}),
        getPendingCount: vi.fn(async () => 2),
      };

      const main = await repo.getMainAccount();
      const proj = await createProject({
        repo,
        name: '4Youth',
        slug: '4youth',
        budgetAlertPct: 80,
        generateId,
      });

      // Set opening balance 3,000 TND on Main
      await commitTransaction({
        repo,
        notifications,
        draft: {
          amountMinor: 3_000_000n,
          currency: 'TND',
          direction: 'income',
          accountId: main.id,
          accountSlug: main.slug,
          categoryId: null,
          categorySlugHint: null,
          placeName: null,
          supplierName: null,
          note: 'Opening Balance',
          occurredAtUtcMs: Date.parse('2026-12-12T08:00:00.000Z'),
          occurredLocalDate: '2026-12-12',
          captureSource: 'manual',
          rawInputText: '',
          attachmentTempRef: null,
          confidence: {
            overall: 'high',
            amount: 'high',
            currency: 'high',
            account: 'high',
            date: 'high',
            supplier: 'high',
            place: 'high',
          },
          disambiguationOptions: [],
          requiresConfirmation: false,
        },
        entryTypeOverride: 'opening_balance',
        generateId,
      });

      // Transfer 1,000 TND Main -> @4youth
      const { transferGroupId } = await transferFunds({
        repo,
        notifications,
        sourceAccountId: main.id,
        destAccountId: proj.id,
        amountMillimes: 1_000_000n,
        occurredLocalDate: '2026-12-12',
        generateId,
      });

      // Edit transfer atomically from 1,000 -> 1,000 (verifies atomic pair update path)
      const legs = await repo.getTransactionsByTransferGroup(transferGroupId);
      await editTransaction({
        repo,
        notifications,
        transactionId: legs[0]!.id,
        patch: { tndAmountMillimes: 1_000_000n, note: 'Initial @4youth funding' },
      });

      // Cache USD rate 3.120000 and log "50 usd hosting @4youth" offline -> 156.000 TND provisional
      await repo.upsertFxRate({
        pair: 'USD_TND',
        rateMicros: 3_120_000n,
        provider: 'open.er-api.com',
        fetchedAt: '2026-12-11T10:00:00.000Z',
      });

      const allAccs = await repo.listAccountsWithBalances();
      const usdDraft = parseChatInput('50 usd hosting @4youth', {
        accounts: allAccs,
        recentTransactions: [],
        nowUtcMs: Date.parse('2026-12-12T10:00:00.000Z'),
        localDate: '2026-12-12',
      });
      const usdCommit = await commitTransaction({
        repo,
        notifications,
        draft: usdDraft,
        isOnline: false,
        generateId,
      });
      expect(usdCommit.transaction.fxStatus).toBe('provisional');
      expect(usdCommit.transaction.tndAmountMillimes).toBe(156_000n);

      // Reconnect user-confirmed settlement at 3.200000 -> 160.000 TND
      const fxProvider: FxProviderPort = {
        refreshRatesIfStale: async () => {
          await repo.upsertFxRate({
            pair: 'USD_TND',
            rateMicros: 3_200_000n,
            provider: 'open.er-api.com',
            fetchedAt: '2026-12-12T12:00:00.000Z',
          });
          return { updated: [], skippedBecauseFresh: false, offlineOrFailed: false };
        },
      };
      const settled = await settleProvisionalFx({ repo, fxProvider, notifications });
      expect(settled.settledCount).toBe(1);
      expect(settled.totalDeltaMillimes).toBe(4_000n);

      // Manual bank override "Set actual TND charged" = 161.400 TND
      await overrideTransactionFx({
        repo,
        notifications,
        transactionId: usdCommit.transaction.id,
        actualTndMillimes: 161_400n,
      });
      const afterOverride = await repo.getTransactionById(usdCommit.transaction.id);
      expect(afterOverride?.fxStatus).toBe('manual_override');
      expect(afterOverride?.tndAmountMillimes).toBe(161_400n);
      expect(afterOverride?.originalAmountMinor).toBe(5_000n); // 50.00 USD untouched

      // Recurring bill Mark as Paid + duplicate-cycle protection
      await repo.upsertRecurringBill({
        id: 'bill-topnet',
        title: 'Topnet Internet',
        accountId: main.id,
        categoryId: 'cat-bills',
        amountMinor: 75_000n,
        currency: 'TND',
        cadence: 'monthly',
        weekday: null,
        dayOfMonth: 12,
        monthOfYear: null,
        reminderTimeLocal: '10:00',
        enabled: true,
        lastPaidAt: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
      const billTx = await markBillPaid({
        repo,
        notifications,
        billId: 'bill-topnet',
        occurredLocalDate: '2026-12-12',
        generateId,
        nowDate: new Date('2026-12-12T12:00:00.000Z'),
      });
      expect(billTx.transaction.tndAmountMillimes).toBe(75_000n);

      // Second pay in same month rejected cleanly
      await expect(
        markBillPaid({
          repo,
          notifications,
          billId: 'bill-topnet',
          occurredLocalDate: '2026-12-12',
          generateId,
          nowDate: new Date('2026-12-12T13:00:00.000Z'),
        })
      ).rejects.toThrow(/already marked as paid/i);

      // Hard-delete bill transaction and verify Main balance = 2,000.000 TND
      await deleteTransactionById({
        repo,
        notifications,
        transactionId: billTx.transaction.id,
      });
      const mainSum = await repo.getAccountBalanceSummary(main.id);
      const projSum = await repo.getAccountBalanceSummary(proj.id);
      expect(mainSum.balanceMillimes).toBe(2_000_000n);
      expect(projSum.balanceMillimes).toBe(838_600n);
    } finally {
      rawDb.close();
    }
  });

  it('recomputes tndAmountMillimes when editing originalAmountMinor on a foreign-currency transaction', async () => {
    const { rawDb, repo } = createTestSqliteDriver();
    try {
      let seq = 0;
      const generateId = () => `fx-edit-${++seq}`;
      const main = await repo.getMainAccount();

      await repo.upsertFxRate({
        pair: 'USD_TND',
        rateMicros: 3_100_000n,
        provider: 'open.er-api.com',
        fetchedAt: '2026-12-12T10:00:00.000Z',
      });

      const created = await commitTransaction({
        repo,
        draft: {
          amountMinor: 2_000n, // $20.00 -> 62.000 TND
          currency: 'USD',
          direction: 'expense',
          accountId: main.id,
          accountSlug: main.slug,
          categoryId: null,
          categorySlugHint: 'tech',
          placeName: null,
          supplierName: 'Cloudflare',
          note: 'Domain',
          occurredAtUtcMs: Date.parse('2026-12-12T10:00:00.000Z'),
          occurredLocalDate: '2026-12-12',
          captureSource: 'manual',
          rawInputText: '',
          attachmentTempRef: null,
          confidence: {
            overall: 'high',
            amount: 'high',
            currency: 'high',
            account: 'high',
            date: 'high',
            supplier: 'high',
            place: 'high',
          },
          disambiguationOptions: [],
          requiresConfirmation: false,
        },
        isOnline: true,
        generateId,
      });
      expect(created.transaction.tndAmountMillimes).toBe(62_000n);

      await editTransaction({
        repo,
        transactionId: created.transaction.id,
        patch: { originalAmountMinor: 3_000n }, // $30.00 -> 93.000 TND
      });

      const updated = await repo.getTransactionById(created.transaction.id);
      expect(updated?.originalAmountMinor).toBe(3_000n);
      expect(updated?.tndAmountMillimes).toBe(93_000n);
    } finally {
      rawDb.close();
    }
  });
});
