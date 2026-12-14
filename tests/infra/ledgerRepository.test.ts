import {
  bigIntToSafeNumber,
  numberToBigInt,
} from '@infra/db/ledgerRepository';
import { describe, expect, it } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

describe('SqliteLedgerRepository integration (Drizzle schema, transfers, archiving, ref-counting)', () => {
  it('enforces safe integer boundaries, archived project write rejection, and attachment SHA-256 ref-counting', async () => {
    expect(() => bigIntToSafeNumber(BigInt(Number.MAX_SAFE_INTEGER) + 1n)).toThrow(
      RangeError
    );
    expect(numberToBigInt(12345)).toBe(12345n);

    const { rawDb, repo } = createTestSqliteDriver();
    try {
      const nowIso = '2026-12-12T10:00:00.000Z';
      const main = await repo.getMainAccount();
      expect(main.slug).toBe('main');

      const proj = await repo.createProjectAccount({
        id: 'acc-p1',
        name: '4Youth',
        slug: '4youth',
        lowBalanceFloorMillimes: 100_000n,
        budgetAlertPct: 80,
        nowIso,
      });

      // Archive project and verify new writes fail
      await repo.updateAccount(proj.id, { archivedAt: nowIso, updatedAt: nowIso });
      await expect(
        repo.insertTransaction({
          id: 'tx-blocked',
          accountId: proj.id,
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
          placeName: null,
          supplierName: null,
          note: 'blocked',
          captureSource: 'manual',
          rawInputText: '',
          occurredAtUtcMs: 1_765_536_000_000,
          occurredLocalDate: '2026-12-12',
          createdAt: nowIso,
          updatedAt: nowIso,
        })
      ).rejects.toThrow(/archived/i);

      // Insert two transactions sharing the same receipt SHA-256 -> ref count tracks accurately
      const sharedSha = 'c'.repeat(64);
      for (const txId of ['tx-r1', 'tx-r2']) {
        await repo.insertTransaction(
          {
            id: txId,
            accountId: main.id,
            entryType: 'expense',
            transferGroupId: null,
            originalAmountMinor: 15_000n,
            originalCurrency: 'TND',
            currencyExponent: 3,
            tndAmountMillimes: 15_000n,
            fxStatus: 'native',
            fxRateMicros: null,
            fxProvider: null,
            fxRateAt: null,
            categoryId: 'cat-food',
            placeName: 'Tunis',
            supplierName: 'Monoprix',
            note: 'groceries',
            captureSource: 'ocr',
            rawInputText: 'TOTAL 15,000',
            occurredAtUtcMs: 1_765_536_000_000,
            occurredLocalDate: '2026-12-12',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: `att-${txId}`,
            transactionId: txId,
            sha256: sharedSha,
            relativePath: `receipts/${sharedSha}.jpg`,
            mimeType: 'image/jpeg',
            byteSize: 120_000,
            ocrRawJson: '{}',
            createdAt: nowIso,
          }
        );
      }

      expect(await repo.countAttachmentsBySha256(sharedSha)).toBe(2);
      await repo.deleteTransaction('tx-r1');
      expect(await repo.countAttachmentsBySha256(sharedSha)).toBe(1);
      await repo.deleteTransaction('tx-r2');
      expect(await repo.countAttachmentsBySha256(sharedSha)).toBe(0);

      // Factory reset wipes projects, transactions, bills, custom categories while preserving main & language
      await repo.resetLedgerToFresh('ar', nowIso);
      const accsAfter = await repo.listAccountsWithBalances(true);
      expect(accsAfter).toHaveLength(1);
      expect(accsAfter[0]?.kind).toBe('main');
      expect(accsAfter[0]?.balanceMillimes).toBe(0n);
      expect((await repo.getSettings()).language).toBe('ar');
    } finally {
      rawDb.close();
    }
  });
});
