import type { AccountKind, AppLanguage, CurrencyCode } from '../types';

export interface NotificationText {
  title: string;
  body: string;
}

export function getLocalizedAccountLabel(
  accountName: string,
  accountKind: AccountKind,
  language: AppLanguage
): string {
  if (accountKind !== 'main') {
    return accountName;
  }
  switch (language) {
    case 'fr':
      return 'Compte Principal';
    case 'ar':
      return 'الحساب الرئيسي';
    case 'en':
    default:
      return 'Main Money';
  }
}

export function formatDailyReminderNotification(
  language: AppLanguage,
  currency: CurrencyCode
): NotificationText {
  switch (language) {
    case 'fr':
      return {
        title: 'BD Tracker',
        body: `Enregistrez vos dépenses du jour pour garder vos soldes (${currency}) à jour.`,
      };
    case 'ar':
      return {
        title: 'BD Tracker',
        body: `سجّل مصاريف اليوم للحفاظ على دقة أرصدتك (${currency}).`,
      };
    case 'en':
    default:
      return {
        title: 'BD Tracker',
        body: `Log today’s expenses to keep your ${currency} balances accurate.`,
      };
  }
}

export function formatRecurringBillNotification(
  language: AppLanguage,
  billTitle: string,
  amountText: string
): NotificationText {
  switch (language) {
    case 'fr':
      return {
        title: `Facture due : ${billTitle}`,
        body: `${amountText} — Appuyez pour marquer comme payée.`,
      };
    case 'ar':
      return {
        title: `فاتورة مستحقة: ${billTitle}`,
        body: `${amountText} — اضغط لتحديدها كمدفوعة.`,
      };
    case 'en':
    default:
      return {
        title: `Bill Due: ${billTitle}`,
        body: `${amountText} — Tap to mark as paid.`,
      };
  }
}

export function formatLowBalanceAlertNotification(
  language: AppLanguage,
  accountLabel: string,
  balanceText: string,
  floorText: string
): NotificationText {
  switch (language) {
    case 'fr':
      return {
        title: `${accountLabel} : Solde bas`,
        body: `Le solde (${balanceText}) est passé sous le seuil (${floorText}).`,
      };
    case 'ar':
      return {
        title: `${accountLabel}: رصيد منخفض`,
        body: `انخفض الرصيد (${balanceText}) دون الحد الأدنى (${floorText}).`,
      };
    case 'en':
    default:
      return {
        title: `${accountLabel}: Low Balance`,
        body: `Balance (${balanceText}) dropped below floor (${floorText}).`,
      };
  }
}

export function formatBudgetPctAlertNotification(
  language: AppLanguage,
  accountLabel: string,
  thresholdPct: number,
  spentPctDisplay: number,
  spentText: string
): NotificationText {
  switch (language) {
    case 'fr':
      return {
        title: `${accountLabel} : ${thresholdPct}% du budget atteint`,
        body: `${spentPctDisplay}% du financement net dépensé (${spentText}).`,
      };
    case 'ar':
      return {
        title: `${accountLabel}: تم بلوغ ${thresholdPct}% من الميزانية`,
        body: `تم صرف ${spentPctDisplay}% من صافي التمويل (${spentText}).`,
      };
    case 'en':
    default:
      return {
        title: `${accountLabel}: ${thresholdPct}% Budget Reached`,
        body: `Spent ${spentPctDisplay}% of Net Funded Balance (${spentText}).`,
      };
  }
}

export function formatCoalescedAlertTitle(
  language: AppLanguage,
  accountLabel: string,
  count: number
): string {
  switch (language) {
    case 'fr':
      return `${accountLabel} : ${count} alertes budgétaires`;
    case 'ar':
      return `${accountLabel}: ${count} تنبيهات ميزانية`;
    case 'en':
    default:
      return `${accountLabel}: ${count} Budget Alerts`;
  }
}
