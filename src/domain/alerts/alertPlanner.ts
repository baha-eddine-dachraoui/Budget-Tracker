import { computeProjectSpentThreshold } from '../ledger';
import {
  convertFromTndMillimes,
  formatMinorUnits,
  getRateMicrosForCurrency,
} from '../money';
import type { NotificationTriggerSpec } from '../ports';
import type {
  AlertAccountState,
  AppLanguage,
  AppSettings,
  CurrencyCode,
  FxRateEntry,
  QuietHoursConfig,
  RecurringBill,
} from '../types';
import {
  formatBudgetPctAlertNotification,
  formatCoalescedAlertTitle,
  formatDailyReminderNotification,
  formatLowBalanceAlertNotification,
  formatRecurringBillNotification,
  getLocalizedAccountLabel,
} from './notificationCopy';

export const MAX_ACTIVE_RECURRING_BILLS = 40;
export const DEFERRED_THRESHOLD_ALERT_ID = 'deferred_threshold_alert';
export const DAILY_REMINDER_TRIGGER_ID = 'daily_logging_reminder';

export type WriteAlertTriggerSource =
  | 'expense'
  | 'fx_settlement'
  | 'income'
  | 'transfer_out'
  | 'setting_edit';

export interface WriteAlertEvaluation {
  nextFloorAlertArmed: boolean;
  nextBudgetAlertArmed: boolean;
  immediateAlerts: Array<{
    kind: 'low_balance_floor' | 'project_budget_pct';
    title: string;
    body: string;
    accountId: string;
  }>;
  deferredAlert: NotificationTriggerSpec | null;
  cancelDeferredAlert: boolean;
}

export function parseTimeHHmm(hhmm: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) {
    return { hour: 21, minute: 0 };
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function isInsideQuietHours(
  nowLocalMinutes: number,
  quietHours: QuietHoursConfig
): boolean {
  if (!quietHours.enabled) return false;
  const start = parseTimeHHmm(quietHours.start);
  const end = parseTimeHHmm(quietHours.end);
  const startMin = start.hour * 60 + start.minute;
  const endMin = end.hour * 60 + end.minute;

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowLocalMinutes >= startMin && nowLocalMinutes < endMin;
  }
  // Overnight quiet window, e.g. 23:00 -> 07:00
  return nowLocalMinutes >= startMin || nowLocalMinutes < endMin;
}

export function computeNextQuietEndTimestampMs(
  nowDate: Date,
  quietHours: QuietHoursConfig
): number {
  const end = parseTimeHHmm(quietHours.end);
  const target = new Date(nowDate.getTime());
  target.setHours(end.hour, end.minute, 0, 0);
  if (target.getTime() <= nowDate.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

export interface WriteAlertFormatOptions {
  language?: AppLanguage;
  displayCurrency?: CurrencyCode;
  fxRates?: ReadonlyArray<Pick<FxRateEntry, 'pair' | 'rateMicros'>>;
}

/**
 * Evaluates low-balance floor and project Net Funded percentage alerts synchronously
 * on ledger writes, enforcing armed hysteresis, transfer_out suppression for project %,
 * quiet-hours deferral, and automatic cancellation of pending deferred alerts on re-arm.
 */
export function evaluateWriteAlerts(
  state: AlertAccountState,
  triggerSource: WriteAlertTriggerSource,
  quietHours: QuietHoursConfig,
  nowDate: Date,
  options?: WriteAlertFormatOptions
): WriteAlertEvaluation {
  const language: AppLanguage = options?.language ?? 'en';
  const displayCurrency: CurrencyCode = options?.displayCurrency ?? 'TND';
  const rateMicros = getRateMicrosForCurrency(displayCurrency, options?.fxRates);
  const formatDisplay = (millimes: bigint): string =>
    formatMinorUnits(
      convertFromTndMillimes(millimes, displayCurrency, rateMicros),
      displayCurrency,
      language
    );
  const accountLabel = getLocalizedAccountLabel(
    state.accountName,
    state.accountKind,
    language
  );

  if (state.archived) {
    return {
      nextFloorAlertArmed: state.floorAlertArmed,
      nextBudgetAlertArmed: state.budgetAlertArmed,
      immediateAlerts: [],
      deferredAlert: null,
      cancelDeferredAlert: true,
    };
  }

  let nextFloorArmed = state.floorAlertArmed;
  let nextBudgetArmed = state.budgetAlertArmed;
  const triggered: Array<{
    kind: 'low_balance_floor' | 'project_budget_pct';
    title: string;
    body: string;
    accountId: string;
  }> = [];
  let reArmed = false;

  // 1. Low-balance floor check (Main or Project)
  if (state.lowBalanceFloorMillimes !== null) {
    const belowFloor = state.balanceMillimes <= state.lowBalanceFloorMillimes;
    if (belowFloor && state.floorAlertArmed && triggerSource !== 'setting_edit') {
      nextFloorArmed = false;
      const copy = formatLowBalanceAlertNotification(
        language,
        accountLabel,
        formatDisplay(state.balanceMillimes),
        formatDisplay(state.lowBalanceFloorMillimes)
      );
      triggered.push({
        kind: 'low_balance_floor',
        title: copy.title,
        body: copy.body,
        accountId: state.accountId,
      });
    } else if (!belowFloor) {
      if (!state.floorAlertArmed) reArmed = true;
      nextFloorArmed = true;
    }
  } else {
    nextFloorArmed = true;
  }

  // 2. Project Net Funded percentage alert (never fires on transfer_out surplus sweep)
  if (state.accountKind === 'project' && state.budgetAlertPct !== null) {
    const evalPct = computeProjectSpentThreshold(
      state.totalFundedMillimes,
      state.totalSpentMillimes,
      state.budgetAlertPct
    );
    const eligibleWrite =
      triggerSource === 'expense' || triggerSource === 'fx_settlement';

    if (evalPct.breached && state.budgetAlertArmed && eligibleWrite) {
      nextBudgetArmed = false;
      const copy = formatBudgetPctAlertNotification(
        language,
        accountLabel,
        state.budgetAlertPct,
        evalPct.spentPctDisplay,
        formatDisplay(state.totalSpentMillimes)
      );
      triggered.push({
        kind: 'project_budget_pct',
        title: copy.title,
        body: copy.body,
        accountId: state.accountId,
      });
    } else if (!evalPct.breached) {
      if (!state.budgetAlertArmed) reArmed = true;
      nextBudgetArmed = true;
    }
  } else {
    nextBudgetArmed = true;
  }

  if (triggered.length === 0) {
    return {
      nextFloorAlertArmed: nextFloorArmed,
      nextBudgetAlertArmed: nextBudgetArmed,
      immediateAlerts: [],
      deferredAlert: null,
      cancelDeferredAlert: reArmed,
    };
  }

  const nowLocalMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  if (isInsideQuietHours(nowLocalMinutes, quietHours)) {
    const first = triggered[0]!;
    return {
      nextFloorAlertArmed: nextFloorArmed,
      nextBudgetAlertArmed: nextBudgetArmed,
      immediateAlerts: [],
      deferredAlert: {
        id: DEFERRED_THRESHOLD_ALERT_ID,
        kind: 'deferred_threshold_alert',
        title:
          triggered.length === 1
            ? first.title
            : formatCoalescedAlertTitle(language, accountLabel, triggered.length),
        body: triggered.map((t) => t.body).join(' '),
        data: { accountId: state.accountId, kind: first.kind },
        schedule: {
          type: 'date',
          timestampMs: computeNextQuietEndTimestampMs(nowDate, quietHours),
        },
      },
      cancelDeferredAlert: false,
    };
  }

  return {
    nextFloorAlertArmed: nextFloorArmed,
    nextBudgetAlertArmed: nextBudgetArmed,
    immediateAlerts: triggered,
    deferredAlert: null,
    cancelDeferredAlert: false,
  };
}

/**
 * Clamps a requested day-of-month (1..31) to the valid last day of a given month/year.
 */
export function clampDayOfMonth(dayOfMonth: number, month1To12: number, year: number): number {
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  return Math.max(1, Math.min(dayOfMonth, daysInMonth));
}

function shiftOutOfQuietHours(
  hhmm: string,
  quietHours: QuietHoursConfig
): { hour: number; minute: number } {
  const parsed = parseTimeHHmm(hhmm);
  const mins = parsed.hour * 60 + parsed.minute;
  if (isInsideQuietHours(mins, quietHours)) {
    return parseTimeHHmm(quietHours.end);
  }
  return parsed;
}

/**
 * Emits native repeating calendar trigger definitions strictly capped at <= 41 slots
 * (1 daily + up to 40 active bills; leaves 1 dedicated slot for deferred_threshold_alert = <= 42 total).
 */
export function planNativeTriggers(
  settings: AppSettings,
  recurringBills: RecurringBill[],
  archivedAccountIds: Set<string> = new Set()
): NotificationTriggerSpec[] {
  const triggers: NotificationTriggerSpec[] = [];
  const quietHours: QuietHoursConfig = {
    enabled: settings.quietHoursEnabled,
    start: settings.quietStart,
    end: settings.quietEnd,
  };

  if (settings.dailyReminderEnabled) {
    const time = shiftOutOfQuietHours(settings.dailyReminderTime, quietHours);
    const dailyCopy = formatDailyReminderNotification(
      settings.language,
      settings.defaultCurrency ?? 'TND'
    );
    triggers.push({
      id: DAILY_REMINDER_TRIGGER_ID,
      kind: 'daily_reminder',
      title: dailyCopy.title,
      body: dailyCopy.body,
      data: { kind: 'daily_reminder' },
      schedule: { type: 'daily', hour: time.hour, minute: time.minute },
    });
  }

  const activeBills = recurringBills
    .filter((b) => b.enabled && !archivedAccountIds.has(b.accountId))
    .slice(0, MAX_ACTIVE_RECURRING_BILLS);

  for (const bill of activeBills) {
    const time = shiftOutOfQuietHours(bill.reminderTimeLocal, quietHours);
    const amountText = formatMinorUnits(bill.amountMinor, bill.currency, settings.language);
    let schedule: NotificationTriggerSpec['schedule'];

    if (bill.cadence === 'weekly') {
      schedule = {
        type: 'weekly',
        weekday: Math.max(1, Math.min(7, bill.weekday ?? 1)),
        hour: time.hour,
        minute: time.minute,
      };
    } else if (bill.cadence === 'yearly') {
      const month = Math.max(1, Math.min(12, bill.monthOfYear ?? 1));
      const day = clampDayOfMonth(bill.dayOfMonth ?? 1, month, 2026);
      schedule = {
        type: 'yearly',
        month,
        day,
        hour: time.hour,
        minute: time.minute,
      };
    } else {
      // Monthly: clamp to 28 if user selected 29..31 for cross-OS native trigger safety,
      // or store exact day <= 28 so February never skips
      const day = Math.max(1, Math.min(28, bill.dayOfMonth ?? 1));
      schedule = {
        type: 'monthly',
        day,
        hour: time.hour,
        minute: time.minute,
      };
    }

    const billCopy = formatRecurringBillNotification(
      settings.language,
      bill.title,
      amountText
    );
    triggers.push({
      id: `recurring_bill_${bill.id}`,
      kind: 'recurring_bill',
      title: billCopy.title,
      body: billCopy.body,
      data: { kind: 'recurring_bill', billId: bill.id },
      schedule,
    });
  }

  return triggers;
}

export function isBillPaidInCurrentCycle(bill: RecurringBill, nowDate: Date): boolean {
  if (!bill.lastPaidAt) return false;
  const paid = new Date(bill.lastPaidAt);
  if (Number.isNaN(paid.getTime())) return false;

  if (bill.cadence === 'monthly') {
    return (
      paid.getUTCFullYear() === nowDate.getUTCFullYear() &&
      paid.getUTCMonth() === nowDate.getUTCMonth()
    );
  }
  if (bill.cadence === 'yearly') {
    return paid.getUTCFullYear() === nowDate.getUTCFullYear();
  }
  // Weekly: ISO Monday-start week comparison
  const startOfWeek = (d: Date): number => {
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = copy.getUTCDay() || 7;
    copy.setUTCDate(copy.getUTCDate() - (day - 1));
    return copy.getTime();
  };
  return startOfWeek(paid) === startOfWeek(nowDate);
}
