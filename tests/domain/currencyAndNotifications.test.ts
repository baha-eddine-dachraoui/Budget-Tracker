import {
  evaluateWriteAlerts,
  planNativeTriggers,
} from '@domain/alerts/alertPlanner';
import { parseChatInput } from '@domain/capture/chatParser';
import { extractReceiptDraft } from '@domain/capture/receiptExtractor';
import {
  convertFromTndMillimes,
  convertToTndMillimes,
  formatMinorToInputString,
  getRateMicrosForCurrency,
} from '@domain/money';
import type {
  Account,
  AlertAccountState,
  AppSettings,
  FxRateEntry,
  RecurringBill,
} from '@domain/types';
import { describe, expect, it } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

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
];

const TEST_FX_RATES: FxRateEntry[] = [
  {
    pair: 'USD_TND',
    rateMicros: 3_124_567n,
    provider: 'test',
    fetchedAt: '2026-12-14T00:00:00.000Z',
  },
  {
    pair: 'EUR_TND',
    rateMicros: 3_350_000n,
    provider: 'test',
    fetchedAt: '2026-12-14T00:00:00.000Z',
  },
];

describe('Default currency parsing, BigInt conversion & persistence', () => {
  it('saves bare chat inputs like "5 PIZA" directly using the configured defaultCurrency', () => {
    const usdDraft = parseChatInput('5 PIZA', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'USD',
    });
    expect(usdDraft.currency).toBe('USD');
    expect(usdDraft.amountMinor).toBe(500n);
    expect(usdDraft.direction).toBe('expense');
    expect(usdDraft.note).toBe('PIZA');
    expect(usdDraft.requiresConfirmation).toBe(false);
    expect(usdDraft.disambiguationOptions).toHaveLength(0);

    const eurDraft = parseChatInput('5 PIZA', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'EUR',
    });
    expect(eurDraft.currency).toBe('EUR');
    expect(eurDraft.amountMinor).toBe(500n);
    expect(eurDraft.requiresConfirmation).toBe(false);

    const tndDraft = parseChatInput('5 PIZA', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'TND',
    });
    expect(tndDraft.currency).toBe('TND');
    expect(tndDraft.amountMinor).toBe(5000n);
    expect(tndDraft.requiresConfirmation).toBe(false);
  });

  it('skips Tunisian millime disambiguation for 3-4 digit bare numbers when defaultCurrency is USD/EUR', () => {
    const usdHotel = parseChatInput('250 hotel', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'USD',
    });
    expect(usdHotel.currency).toBe('USD');
    expect(usdHotel.amountMinor).toBe(25_000n);
    expect(usdHotel.requiresConfirmation).toBe(false);
    expect(usdHotel.disambiguationOptions).toHaveLength(0);

    const tndCoffee = parseChatInput('2500 kahwa', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'TND',
    });
    expect(tndCoffee.currency).toBe('TND');
    expect(tndCoffee.requiresConfirmation).toBe(true);
    expect(tndCoffee.disambiguationOptions).toHaveLength(2);
  });

  it('lets explicit currency tokens override defaultCurrency and applies defaultCurrency to OCR fallback', () => {
    const explicitTnd = parseChatInput('20 tnd taxi', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'USD',
    });
    expect(explicitTnd.currency).toBe('TND');
    expect(explicitTnd.amountMinor).toBe(20_000n);

    const explicitEur = parseChatInput('€14.50 lunch', {
      accounts: TEST_ACCOUNTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-14',
      defaultCurrency: 'USD',
    });
    expect(explicitEur.currency).toBe('EUR');
    expect(explicitEur.amountMinor).toBe(1450n);

    const ocrFallback = extractReceiptDraft(
      [
        {
          text: 'TOTAL 18.50',
          bbox: { x: 0.1, y: 0.6, width: 0.8, height: 0.05 },
          confidence: 0.95,
          source: 'mlkit',
        },
      ],
      1_765_536_000_000,
      '2026-12-14',
      'acc-main',
      'USD'
    );
    expect(ocrFallback.currency).toBe('USD');
    expect(ocrFallback.amountMinor).toBe(1850n);
  });

  it('round-trips USD and EUR amounts through canonical TND millimes without drift', () => {
    const usdRate = getRateMicrosForCurrency('USD', TEST_FX_RATES);
    const eurRate = getRateMicrosForCurrency('EUR', TEST_FX_RATES);

    const tndFromUsd = convertToTndMillimes(500n, 'USD', usdRate);
    expect(convertFromTndMillimes(tndFromUsd, 'USD', usdRate)).toBe(500n);
    expect(convertFromTndMillimes(-tndFromUsd, 'USD', usdRate)).toBe(-500n);
    expect(convertFromTndMillimes(0n, 'USD', usdRate)).toBe(0n);

    const tndFromEur = convertToTndMillimes(1999n, 'EUR', eurRate);
    expect(convertFromTndMillimes(tndFromEur, 'EUR', eurRate)).toBe(1999n);

    expect(formatMinorToInputString(5000n, 'TND')).toBe('5.000');
    expect(formatMinorToInputString(500n, 'USD')).toBe('5.00');
    expect(formatMinorToInputString(12345n, 'EUR')).toBe('123.45');
  });

  it('persists defaultCurrency, currencyOnboarded, and privacyHidden in SQLite app_settings', async () => {
    const { repo, rawDb } = createTestSqliteDriver();
    try {
      const initial = await repo.getSettings();
      expect(initial.defaultCurrency).toBe('TND');
      expect(initial.currencyOnboarded).toBe(false);
      expect(initial.privacyHidden).toBe(false);

      const updated = await repo.updateSettings(
        {
          defaultCurrency: 'USD',
          currencyOnboarded: true,
          privacyHidden: true,
        },
        '2026-12-14T12:00:00.000Z'
      );
      expect(updated.defaultCurrency).toBe('USD');
      expect(updated.currencyOnboarded).toBe(true);
      expect(updated.privacyHidden).toBe(true);

      await repo.resetLedgerToFresh('fr', '2026-12-14T12:05:00.000Z');
      const afterReset = await repo.getSettings();
      expect(afterReset.language).toBe('fr');
      expect(afterReset.defaultCurrency).toBe('TND');
      expect(afterReset.currencyOnboarded).toBe(false);
      expect(afterReset.privacyHidden).toBe(false);
    } finally {
      rawDb.close();
    }
  });
});

describe('Localized notifications across EN, FR, and AR', () => {
  const sampleBill: RecurringBill = {
    id: 'bill-net',
    title: 'Fiber Internet',
    accountId: 'acc-main',
    categoryId: 'cat-bills',
    amountMinor: 2500n,
    currency: 'USD',
    cadence: 'monthly',
    weekday: null,
    dayOfMonth: 5,
    monthOfYear: null,
    reminderTimeLocal: '10:00',
    enabled: true,
    lastPaidAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  it('translates daily reminder and recurring bill triggers into French and Arabic', () => {
    const frSettings: AppSettings = {
      language: 'fr',
      defaultCurrency: 'EUR',
      dailyReminderEnabled: true,
      dailyReminderTime: '20:00',
      quietHoursEnabled: false,
      quietStart: '23:00',
      quietEnd: '07:00',
    };
    const frTriggers = planNativeTriggers(frSettings, [sampleBill]);
    const frDaily = frTriggers.find((t) => t.kind === 'daily_reminder');
    const frBill = frTriggers.find((t) => t.kind === 'recurring_bill');

    expect(frDaily?.body).toContain('Enregistrez vos dépenses');
    expect(frDaily?.body).toContain('EUR');
    expect(frBill?.title).toBe('Facture due : Fiber Internet');
    expect(frBill?.body).toContain('Appuyez pour marquer comme payée');
    expect(frBill?.body).toContain('25,00 USD');

    const arSettings: AppSettings = {
      ...frSettings,
      language: 'ar',
      defaultCurrency: 'USD',
    };
    const arTriggers = planNativeTriggers(arSettings, [sampleBill]);
    const arDaily = arTriggers.find((t) => t.kind === 'daily_reminder');
    const arBill = arTriggers.find((t) => t.kind === 'recurring_bill');

    expect(arDaily?.body).toContain('سجّل مصاريف اليوم');
    expect(arDaily?.body).toContain('USD');
    expect(arBill?.title).toBe('فاتورة مستحقة: Fiber Internet');
    expect(arBill?.body).toContain('اضغط لتحديدها كمدفوعة');
  });

  it('translates write alerts (low-balance floor, project budget %, coalesced quiet alert) in FR and AR with defaultCurrency', () => {
    const mainState: AlertAccountState = {
      accountId: 'acc-main',
      accountName: 'Main Money',
      accountKind: 'main',
      balanceMillimes: 155_000n,
      totalFundedMillimes: 500_000n,
      totalSpentMillimes: 345_000n,
      lowBalanceFloorMillimes: 310_000n,
      budgetAlertPct: null,
      floorAlertArmed: true,
      budgetAlertArmed: true,
      archived: false,
    };

    const quietOff = { enabled: false, start: '23:00', end: '07:00' };
    const noon = new Date(2026, 11, 14, 12, 0, 0);

    const frMain = evaluateWriteAlerts(mainState, 'expense', quietOff, noon, {
      language: 'fr',
      displayCurrency: 'USD',
      fxRates: [{ pair: 'USD_TND', rateMicros: 3_100_000n }],
    });
    expect(frMain.immediateAlerts).toHaveLength(1);
    expect(frMain.immediateAlerts[0]?.title).toBe('Compte Principal : Solde bas');
    expect(frMain.immediateAlerts[0]?.body).toContain('50,00 USD');
    expect(frMain.immediateAlerts[0]?.body).toContain('100,00 USD');

    const arMain = evaluateWriteAlerts(mainState, 'expense', quietOff, noon, {
      language: 'ar',
      displayCurrency: 'EUR',
      fxRates: [{ pair: 'EUR_TND', rateMicros: 3_350_000n }],
    });
    expect(arMain.immediateAlerts[0]?.title).toBe('الحساب الرئيسي: رصيد منخفض');
    expect(arMain.immediateAlerts[0]?.body).toContain('EUR');

    const projectState: AlertAccountState = {
      accountId: 'acc-p1',
      accountName: '4Youth',
      accountKind: 'project',
      balanceMillimes: 50_000n,
      totalFundedMillimes: 1_000_000n,
      totalSpentMillimes: 950_000n,
      lowBalanceFloorMillimes: 100_000n,
      budgetAlertPct: 80,
      floorAlertArmed: true,
      budgetAlertArmed: true,
      archived: false,
    };
    const quietOn = { enabled: true, start: '11:00', end: '15:00' };

    const frCoalesced = evaluateWriteAlerts(projectState, 'expense', quietOn, noon, {
      language: 'fr',
      displayCurrency: 'TND',
    });
    expect(frCoalesced.deferredAlert?.title).toBe('4Youth : 2 alertes budgétaires');

    const arCoalesced = evaluateWriteAlerts(projectState, 'expense', quietOn, noon, {
      language: 'ar',
      displayCurrency: 'TND',
    });
    expect(arCoalesced.deferredAlert?.title).toBe('4Youth: 2 تنبيهات ميزانية');
  });
});
