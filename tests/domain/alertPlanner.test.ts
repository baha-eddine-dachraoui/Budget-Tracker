import {
  MAX_ACTIVE_RECURRING_BILLS,
  clampDayOfMonth,
  evaluateWriteAlerts,
  isBillPaidInCurrentCycle,
  isInsideQuietHours,
  planNativeTriggers,
} from '@domain/alerts/alertPlanner';
import type { AlertAccountState, AppSettings, RecurringBill } from '@domain/types';
import { describe, expect, it } from 'vitest';

const BASE_SETTINGS: AppSettings = {
  language: 'en',
  dailyReminderEnabled: true,
  dailyReminderTime: '21:00',
  quietHoursEnabled: true,
  quietStart: '23:00',
  quietEnd: '07:00',
};

describe('Alert planner: hysteresis, quiet hours, transfer_out suppression & <=42 OS slots', () => {
  it('caps native triggers at <= 41 (<= 42 including deferred alert) and clamps month-end dates', () => {
    const bills: RecurringBill[] = Array.from({ length: 55 }, (_, i) => ({
      id: `bill-${i}`,
      title: `Bill ${i}`,
      accountId: 'acc-main',
      categoryId: 'cat-bills',
      amountMinor: 50_000n,
      currency: 'TND',
      cadence: i % 3 === 0 ? 'monthly' : i % 3 === 1 ? 'weekly' : 'yearly',
      weekday: (i % 7) + 1,
      dayOfMonth: 31,
      monthOfYear: 2,
      reminderTimeLocal: '23:30', // Inside quiet hours -> shifted to 07:00
      enabled: true,
      lastPaidAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }));

    const planned = planNativeTriggers(BASE_SETTINGS, bills);
    expect(planned.length).toBeLessThanOrEqual(MAX_ACTIVE_RECURRING_BILLS + 1);
    expect(planned.length).toBe(41);

    // Quiet-hours shift verified
    const firstBill = planned.find((p) => p.kind === 'recurring_bill');
    expect(firstBill?.schedule.type === 'monthly' && firstBill.schedule.hour).toBe(7);

    // Month-end clamping for February
    expect(clampDayOfMonth(31, 2, 2026)).toBe(28);
    expect(clampDayOfMonth(31, 2, 2024)).toBe(29);
    expect(clampDayOfMonth(31, 4, 2026)).toBe(30);
  });

  it('defers quiet-hours breach to quiet_end and cancels deferred alert when inflow re-arms', () => {
    const quiet = { enabled: true, start: '23:00', end: '07:00' };
    expect(isInsideQuietHours(23 * 60 + 15, quiet)).toBe(true);
    expect(isInsideQuietHours(6 * 60 + 59, quiet)).toBe(true);
    expect(isInsideQuietHours(7 * 60, quiet)).toBe(false);

    const lateNight = new Date(2026, 11, 12, 23, 15, 0);
    const breachedState: AlertAccountState = {
      accountId: 'acc-main',
      accountName: 'Main Money',
      accountKind: 'main',
      balanceMillimes: 180_000n,
      totalFundedMillimes: 500_000n,
      totalSpentMillimes: 320_000n,
      lowBalanceFloorMillimes: 200_000n,
      budgetAlertPct: null,
      floorAlertArmed: true,
      budgetAlertArmed: true,
      archived: false,
    };

    const res1 = evaluateWriteAlerts(breachedState, 'expense', quiet, lateNight);
    expect(res1.immediateAlerts).toHaveLength(0);
    expect(res1.deferredAlert).not.toBeNull();
    expect(res1.nextFloorAlertArmed).toBe(false);

    // Subsequent spend while disarmed does not spam
    const res2 = evaluateWriteAlerts(
      { ...breachedState, balanceMillimes: 150_000n, floorAlertArmed: false },
      'expense',
      quiet,
      lateNight
    );
    expect(res2.deferredAlert).toBeNull();
    expect(res2.immediateAlerts).toHaveLength(0);

    // Inflow restores balance above floor -> re-arms and cancels deferred notification
    const res3 = evaluateWriteAlerts(
      { ...breachedState, balanceMillimes: 250_000n, floorAlertArmed: false },
      'income',
      quiet,
      lateNight
    );
    expect(res3.nextFloorAlertArmed).toBe(true);
    expect(res3.cancelDeferredAlert).toBe(true);
  });

  it('suppresses project % overspend alarm on transfer_out surplus sweep and handles dynamic Net Funded growth', () => {
    const quiet = { enabled: false, start: '23:00', end: '07:00' };
    const noon = new Date(2026, 11, 12, 12, 0, 0);

    // 600 / 700 = 85.7% caused by transferring 300 TND surplus back to Main -> MUST NOT fire alarm
    const sweepState: AlertAccountState = {
      accountId: 'acc-4youth',
      accountName: '4Youth',
      accountKind: 'project',
      balanceMillimes: 100_000n,
      totalFundedMillimes: 700_000n,
      totalSpentMillimes: 600_000n,
      lowBalanceFloorMillimes: null,
      budgetAlertPct: 80,
      floorAlertArmed: true,
      budgetAlertArmed: true,
      archived: false,
    };
    const sweepEval = evaluateWriteAlerts(sweepState, 'transfer_out', quiet, noon);
    expect(sweepEval.immediateAlerts).toHaveLength(0);

    // Genuine expense crossing 80% of 1,000 TND (820 TND) -> fires once
    const breachEval = evaluateWriteAlerts(
      {
        ...sweepState,
        totalFundedMillimes: 1_000_000n,
        totalSpentMillimes: 820_000n,
        balanceMillimes: 180_000n,
      },
      'expense',
      quiet,
      noon
    );
    expect(breachEval.immediateAlerts).toHaveLength(1);
    expect(breachEval.nextBudgetAlertArmed).toBe(false);

    // Adding +500 TND funding shifts Net Funded to 1,500 TND (820/1500 = 54.7%) -> re-arms!
    const rearmEval = evaluateWriteAlerts(
      {
        ...sweepState,
        totalFundedMillimes: 1_500_000n,
        totalSpentMillimes: 820_000n,
        balanceMillimes: 680_000n,
        budgetAlertArmed: false,
      },
      'income',
      quiet,
      noon
    );
    expect(rearmEval.nextBudgetAlertArmed).toBe(true);
  });

  it('detects recurring bill payment within the current monthly/weekly/yearly cycle', () => {
    const bill: RecurringBill = {
      id: 'b1',
      title: 'Topnet',
      accountId: 'acc-main',
      categoryId: 'cat-bills',
      amountMinor: 75_000n,
      currency: 'TND',
      cadence: 'monthly',
      weekday: null,
      dayOfMonth: 5,
      monthOfYear: null,
      reminderTimeLocal: '10:00',
      enabled: true,
      lastPaidAt: '2026-12-05T10:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-12-05T10:00:00.000Z',
    };
    expect(isBillPaidInCurrentCycle(bill, new Date('2026-12-12T10:00:00.000Z'))).toBe(true);
    expect(isBillPaidInCurrentCycle(bill, new Date('2027-01-01T10:00:00.000Z'))).toBe(false);
    expect(
      isBillPaidInCurrentCycle({ ...bill, cadence: 'yearly' }, new Date('2026-06-01T00:00:00.000Z'))
    ).toBe(true);
    expect(
      isBillPaidInCurrentCycle({ ...bill, cadence: 'weekly' }, new Date('2026-12-06T00:00:00.000Z'))
    ).toBe(true);
    expect(
      isBillPaidInCurrentCycle({ ...bill, lastPaidAt: 'invalid' }, new Date('2026-12-12T00:00:00.000Z'))
    ).toBe(false);
  });

  it('handles archived accounts, daytime quiet windows, dual quiet-hour breaches, and invalid HH:mm strings', () => {
    const dayQuiet = { enabled: true, start: '13:00', end: '15:00' };
    expect(isInsideQuietHours(14 * 60, dayQuiet)).toBe(true);
    expect(isInsideQuietHours(16 * 60, dayQuiet)).toBe(false);
    expect(isInsideQuietHours(14 * 60, { enabled: true, start: '12:00', end: '12:00' })).toBe(false);

    const archivedRes = evaluateWriteAlerts(
      {
        accountId: 'acc-arch',
        accountName: 'Old',
        accountKind: 'project',
        balanceMillimes: 0n,
        totalFundedMillimes: 100n,
        totalSpentMillimes: 100n,
        lowBalanceFloorMillimes: 50n,
        budgetAlertPct: 80,
        floorAlertArmed: true,
        budgetAlertArmed: true,
        archived: true,
      },
      'expense',
      dayQuiet,
      new Date(2026, 11, 12, 14, 0, 0)
    );
    expect(archivedRes.cancelDeferredAlert).toBe(true);
    expect(archivedRes.immediateAlerts).toHaveLength(0);

    // Dual breach (floor + budget %) during daytime quiet hours coalesces into 1 deferred notification
    const dual = evaluateWriteAlerts(
      {
        accountId: 'acc-p',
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
      },
      'expense',
      dayQuiet,
      new Date(2026, 11, 12, 14, 0, 0)
    );
    expect(dual.deferredAlert?.title).toContain('2 Budget Alerts');

    const fallbackTriggers = planNativeTriggers(
      { ...BASE_SETTINGS, dailyReminderTime: 'invalid' },
      [],
      new Set()
    );
    expect(fallbackTriggers).toHaveLength(1);
  });
});
