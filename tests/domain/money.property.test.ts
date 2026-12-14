import crypto from 'node:crypto';
import { computeAnalyticsFromRollups } from '@domain/analytics/projections';
import { generateUuidV7 } from '@domain/id';
import {
  buildTransferPair,
  computeProjectSpentThreshold,
  validateAccountSlug,
  validateTransactionInvariants,
} from '@domain/ledger';
import {
  CURRENCY_EXPONENT,
  MoneyParseError,
  convertToTndMillimes,
  formatMinorUnits,
  parseDecimalToMicros,
  parseDecimalToMinor,
} from '@domain/money';
import type { CurrencyCode, Transaction } from '@domain/types';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

describe('Money math, UUIDv7, and 10,000-sequence Drizzle SQLite accounting invariants', () => {
  it('parses TND/USD/EUR decimals, Arabic-Indic digits, and rejects over-precision/non-positive inputs', () => {
    expect(parseDecimalToMinor('10', 'TND')).toBe(10_000n);
    expect(parseDecimalToMinor('0.5', 'TND')).toBe(500n);
    expect(parseDecimalToMinor('47,500', 'TND')).toBe(47_500n);
    expect(parseDecimalToMinor('1,250.50', 'USD')).toBe(125_050n);
    expect(parseDecimalToMinor('1.250,500', 'TND')).toBe(1_250_500n);
    expect(parseDecimalToMinor('١٨٫٥٠٠', 'TND')).toBe(18_500n);
    expect(parseDecimalToMinor('+25.5', 'EUR')).toBe(2_550n);
    expect(parseDecimalToMicros('3.1245678')).toBe(3_124_568n);

    expect(() => parseDecimalToMinor('10.1234', 'TND')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMinor('10.123', 'USD')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMinor('0', 'TND')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMinor('-5', 'TND')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMinor('', 'TND')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMinor('abc', 'TND')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMicros('0')).toThrowError(MoneyParseError);
    expect(() => parseDecimalToMicros('bad')).toThrowError(MoneyParseError);
  });

  it('formats minor units across EN/FR/AR with Western digits, signs, and provisional prefix', () => {
    expect(formatMinorUnits(10_500n, 'TND', 'en')).toBe('10.500 TND');
    expect(formatMinorUnits(-10_500n, 'TND', 'ar')).toBe('-10.500 TND');
    expect(formatMinorUnits(1_234_500n, 'TND', 'fr', { signed: true, provisional: true })).toBe(
      '~+1 234,500 TND'
    );
    expect(formatMinorUnits(5_000n, 'USD', 'en')).toBe('50.00 USD');
  });

  it('generates valid RFC 9562 UUIDv7 strings and validates account slugs', () => {
    const id = generateUuidV7(Date.now(), (n) => crypto.randomBytes(n));
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(() => generateUuidV7(-1, (n) => crypto.randomBytes(n))).toThrow();
    expect(() => generateUuidV7(1000, () => new Uint8Array(4))).toThrow();

    expect(validateAccountSlug('@4Youth')).toBe('4youth');
    expect(() => validateAccountSlug('main')).toThrow();
    expect(() => validateAccountSlug('a')).toThrow();
  });

  it('guarantees non-decreasing BigInt FX conversion across 2,000 random rate/amount pairs', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 1_000_000n }),
        fc.bigInt({ min: 1n, max: 100_000n }),
        fc.bigInt({ min: 500_000n, max: 10_000_000n }),
        fc.constantFrom<CurrencyCode>('USD', 'EUR'),
        (a, delta, rateMicros, currency) => {
          const b = a + delta;
          const convA = convertToTndMillimes(a, currency, rateMicros);
          const convB = convertToTndMillimes(b, currency, rateMicros);
          expect(convA).toBeGreaterThan(0n);
          expect(convB).toBeGreaterThanOrEqual(convA);
        }
      ),
      { numRuns: 2000 }
    );
  });

  it('holds 0 millime drift and 0 transfer double-counting across 10,000 randomized Drizzle SQLite operations', async () => {
    const { rawDb, repo } = createTestSqliteDriver();
    try {
      const nowIso = '2026-12-12T10:00:00.000Z';
      const main = await repo.getMainAccount();
      const proj = await repo.createProjectAccount({
        id: 'acc-proj-1',
        name: '4Youth',
        slug: '4youth',
        lowBalanceFloorMillimes: null,
        budgetAlertPct: 80,
        nowIso,
      });

      let expectedMain = 0n;
      let expectedProj = 0n;
      let expectedCombinedSpend = 0n;
      let expectedCombinedInflow = 0n;
      let expectedProjFunded = 0n;
      let expectedProjSpent = 0n;
      let seq = 0;

      const nextId = () => `tx-${++seq}`;
      const opsArb = fc.record({
        kind: fc.constantFrom<
          'opening' | 'main_exp' | 'main_inc' | 'proj_exp' | 'proj_inc' | 'xfer_m2p' | 'xfer_p2m' | 'usd_exp'
        >(
          'opening',
          'main_exp',
          'main_inc',
          'proj_exp',
          'proj_inc',
          'xfer_m2p',
          'xfer_p2m',
          'usd_exp'
        ),
        amount: fc.bigInt({ min: 100n, max: 500_000n }),
        usdRate: fc.bigInt({ min: 2_800_000n, max: 3_500_000n }),
      });

      const ops = fc.sample(opsArb, { numRuns: 10_000, seed: 42 });

      rawDb.exec('BEGIN');
      for (const op of ops) {
        const id = nextId();
        const ts = 1_765_500_000_000 + seq * 1000;
        if (op.kind === 'opening') {
          const tx: Transaction = {
            id,
            accountId: main.id,
            entryType: 'opening_balance',
            transferGroupId: null,
            originalAmountMinor: op.amount,
            originalCurrency: 'TND',
            currencyExponent: 3,
            tndAmountMillimes: op.amount,
            fxStatus: 'native',
            fxRateMicros: null,
            fxProvider: null,
            fxRateAt: null,
            categoryId: null,
            placeName: null,
            supplierName: null,
            note: 'open',
            captureSource: 'manual',
            rawInputText: '',
            occurredAtUtcMs: ts,
            occurredLocalDate: '2026-12-12',
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          validateTransactionInvariants(tx);
          rawDb
            .prepare(
              `INSERT INTO transactions (id,account_id,entry_type,transfer_group_id,original_amount_minor,original_currency,currency_exponent,tnd_amount_millimes,fx_status,fx_rate_micros,fx_provider,fx_rate_at,category_id,place_name,supplier_name,note,capture_source,raw_input_text,occurred_at_utc_ms,occurred_local_date,created_at,updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
            )
            .run(
              tx.id, tx.accountId, tx.entryType, null, Number(tx.originalAmountMinor),
              tx.originalCurrency, tx.currencyExponent, Number(tx.tndAmountMillimes),
              tx.fxStatus, null, null, null, null, null, null, tx.note,
              tx.captureSource, '', tx.occurredAtUtcMs, tx.occurredLocalDate, tx.createdAt, tx.updatedAt
            );
          expectedMain += op.amount;
        } else if (op.kind === 'xfer_m2p' || op.kind === 'xfer_p2m') {
          const isM2P = op.kind === 'xfer_m2p';
          const pair = buildTransferPair({
            sourceAccountId: isM2P ? main.id : proj.id,
            destAccountId: isM2P ? proj.id : main.id,
            sourceKind: isM2P ? 'main' : 'project',
            destKind: isM2P ? 'project' : 'main',
            amountMillimes: op.amount,
            occurredAtUtcMs: ts,
            occurredLocalDate: '2026-12-12',
            note: 'xfer',
            nowIso,
            generateId: nextId,
          });
          for (const leg of [pair.outTx, pair.inTx]) {
            rawDb
              .prepare(
                `INSERT INTO transactions (id,account_id,entry_type,transfer_group_id,original_amount_minor,original_currency,currency_exponent,tnd_amount_millimes,fx_status,fx_rate_micros,fx_provider,fx_rate_at,category_id,place_name,supplier_name,note,capture_source,raw_input_text,occurred_at_utc_ms,occurred_local_date,created_at,updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
              )
              .run(
                leg.id, leg.accountId, leg.entryType, leg.transferGroupId,
                Number(leg.originalAmountMinor), leg.originalCurrency, leg.currencyExponent,
                Number(leg.tndAmountMillimes), leg.fxStatus, null, null, null, null, null, null,
                leg.note, leg.captureSource, '', leg.occurredAtUtcMs, leg.occurredLocalDate,
                leg.createdAt, leg.updatedAt
              );
          }
          if (isM2P) {
            expectedMain -= op.amount;
            expectedProj += op.amount;
            expectedProjFunded += op.amount;
          } else {
            expectedMain += op.amount;
            expectedProj -= op.amount;
            expectedProjFunded -= op.amount;
          }
        } else if (op.kind === 'usd_exp') {
          const tnd = convertToTndMillimes(op.amount, 'USD', op.usdRate);
          rawDb
            .prepare(
              `INSERT INTO transactions (id,account_id,entry_type,transfer_group_id,original_amount_minor,original_currency,currency_exponent,tnd_amount_millimes,fx_status,fx_rate_micros,fx_provider,fx_rate_at,category_id,place_name,supplier_name,note,capture_source,raw_input_text,occurred_at_utc_ms,occurred_local_date,created_at,updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
            )
            .run(
              id, proj.id, 'expense', null, Number(op.amount), 'USD', CURRENCY_EXPONENT.USD,
              Number(tnd), 'provisional', Number(op.usdRate), 'open.er-api.com', nowIso,
              null, null, null, 'usd', 'chat', '', ts, '2026-12-12', nowIso, nowIso
            );
          expectedProj -= tnd;
          expectedProjSpent += tnd;
          expectedCombinedSpend += tnd;
        } else {
          const isMain = op.kind === 'main_exp' || op.kind === 'main_inc';
          const isExp = op.kind === 'main_exp' || op.kind === 'proj_exp';
          const accId = isMain ? main.id : proj.id;
          rawDb
            .prepare(
              `INSERT INTO transactions (id,account_id,entry_type,transfer_group_id,original_amount_minor,original_currency,currency_exponent,tnd_amount_millimes,fx_status,fx_rate_micros,fx_provider,fx_rate_at,category_id,place_name,supplier_name,note,capture_source,raw_input_text,occurred_at_utc_ms,occurred_local_date,created_at,updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
            )
            .run(
              id, accId, isExp ? 'expense' : 'income', null, Number(op.amount), 'TND', 3,
              Number(op.amount), 'native', null, null, null, null, null, null, 'op',
              'chat', '', ts, '2026-12-12', nowIso, nowIso
            );
          if (isMain) {
            expectedMain += isExp ? -op.amount : op.amount;
          } else {
            expectedProj += isExp ? -op.amount : op.amount;
            if (isExp) expectedProjSpent += op.amount;
            else expectedProjFunded += op.amount;
          }
          if (isExp) expectedCombinedSpend += op.amount;
          else expectedCombinedInflow += op.amount;
        }
      }
      rawDb.exec('COMMIT');

      const mainSummary = await repo.getAccountBalanceSummary(main.id);
      const projSummary = await repo.getAccountBalanceSummary(proj.id);
      expect(mainSummary.balanceMillimes).toBe(expectedMain);
      expect(projSummary.balanceMillimes).toBe(expectedProj);
      expect(projSummary.totalFundedMillimes).toBe(expectedProjFunded);
      expect(projSummary.totalSpentMillimes).toBe(expectedProjSpent);

      const rollups = await repo.getAnalyticsRollups({
        startLocalDate: '2026-12-01',
        endLocalDate: '2026-12-31',
      });
      const combined = computeAnalyticsFromRollups(
        rollups,
        { kind: 'combined' },
        {
          startLocalDate: '2026-12-01',
          endLocalDate: '2026-12-31',
          todayLocalDate: '2026-12-12',
        },
        {},
        main.id
      );
      expect(combined.totalSpendMillimes).toBe(expectedCombinedSpend);
      expect(combined.totalInflowMillimes).toBe(expectedCombinedInflow);

      const integrity = await repo.runIntegrityChecks();
      expect(integrity.sqliteOk).toBe(true);
      expect(integrity.transferImbalanceMillimes).toBe(0n);

      // Verify project threshold math on exact cross-multiplication
      const thresh = computeProjectSpentThreshold(1_000_000n, 800_000n, 80);
      expect(thresh.breached).toBe(true);
      expect(computeProjectSpentThreshold(1_000_000n, 799_999n, 80).breached).toBe(false);
      expect(computeProjectSpentThreshold(0n, 50_000n, 80).breached).toBe(true);
      expect(computeProjectSpentThreshold(1_000_000n, 0n, 80).spentPctDisplay).toBe(0);
    } finally {
      rawDb.close();
    }
  });

  it('rejects invalid transfer pairs, money conversion edge cases, and transaction invariant violations', () => {
    expect(convertToTndMillimes(5000n, 'TND', 1_000_000n)).toBe(5000n);
    expect(() => convertToTndMillimes(0n, 'USD', 3_000_000n)).toThrow(MoneyParseError);
    expect(() => convertToTndMillimes(100n, 'USD', 0n)).toThrow(MoneyParseError);
    expect(parseDecimalToMinor('1,000,000', 'TND')).toBe(1_000_000_000n);

    const basePairArgs = {
      sourceAccountId: 'acc-main',
      destAccountId: 'acc-p1',
      sourceKind: 'main' as const,
      destKind: 'project' as const,
      amountMillimes: 1000n,
      occurredAtUtcMs: 1_765_500_000_000,
      occurredLocalDate: '2026-12-12',
      note: 'n',
      nowIso: '2026-12-12T10:00:00.000Z',
      generateId: () => 'id-x',
    };
    expect(() => buildTransferPair({ ...basePairArgs, destAccountId: 'acc-main' })).toThrow();
    expect(() => buildTransferPair({ ...basePairArgs, destKind: 'main' })).toThrow();
    expect(() => buildTransferPair({ ...basePairArgs, amountMillimes: 0n })).toThrow();

    const validTx: Transaction = {
      id: 't1',
      accountId: 'acc-main',
      entryType: 'expense',
      transferGroupId: null,
      originalAmountMinor: 1000n,
      originalCurrency: 'TND',
      currencyExponent: 3,
      tndAmountMillimes: 1000n,
      fxStatus: 'native',
      fxRateMicros: null,
      fxProvider: null,
      fxRateAt: null,
      categoryId: null,
      placeName: null,
      supplierName: null,
      note: 'ok',
      captureSource: 'manual',
      rawInputText: '',
      occurredAtUtcMs: 1_765_500_000_000,
      occurredLocalDate: '2026-12-12',
      createdAt: '2026-12-12T10:00:00.000Z',
      updatedAt: '2026-12-12T10:00:00.000Z',
    };
    expect(() => validateTransactionInvariants({ ...validTx, originalAmountMinor: 0n })).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, tndAmountMillimes: 0n })).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, currencyExponent: 2 })).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, fxStatus: 'settled' })).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, tndAmountMillimes: 2000n })).toThrow();
    expect(() =>
      validateTransactionInvariants({
        ...validTx,
        originalCurrency: 'USD',
        currencyExponent: 2,
        fxStatus: 'native',
      })
    ).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, transferGroupId: 'grp' })).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, entryType: 'transfer_out' })).toThrow();
    expect(() =>
      validateTransactionInvariants({
        ...validTx,
        entryType: 'transfer_out',
        transferGroupId: 'grp',
        originalCurrency: 'USD',
        currencyExponent: 2,
        fxStatus: 'settled',
      })
    ).toThrow();
    expect(() => validateTransactionInvariants({ ...validTx, occurredLocalDate: 'bad' })).toThrow();
  });
});
