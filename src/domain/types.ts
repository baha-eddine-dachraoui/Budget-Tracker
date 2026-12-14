export type CurrencyCode = 'TND' | 'USD' | 'EUR';
export type CurrencyExponent = 2 | 3;
export type AccountKind = 'main' | 'project';
export type EntryType =
  | 'expense'
  | 'income'
  | 'transfer_out'
  | 'transfer_in'
  | 'opening_balance';
export type FxStatus = 'native' | 'settled' | 'provisional' | 'manual_override';
export type CaptureSource = 'chat' | 'voice' | 'ocr' | 'manual' | 'recurring';
export type FieldConfidence = 'high' | 'medium' | 'low';
export type AppLanguage = 'en' | 'fr' | 'ar';
export type BillCadence = 'weekly' | 'monthly' | 'yearly';
export type CategoryKind = 'expense' | 'income' | 'both';
export type OcrBlockSource = 'apple_vision' | 'mlkit' | 'paddle_arabic';

export interface Account {
  id: string;
  kind: AccountKind;
  name: string;
  slug: string;
  lowBalanceFloorMillimes: bigint | null;
  budgetAlertPct: number | null;
  floorAlertArmed: boolean;
  budgetAlertArmed: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AccountWithBalance extends Account {
  balanceMillimes: bigint;
  totalFundedMillimes: bigint;
  totalSpentMillimes: bigint;
  provisionalCount: number;
}

export interface Transaction {
  id: string;
  accountId: string;
  entryType: EntryType;
  transferGroupId: string | null;
  originalAmountMinor: bigint;
  originalCurrency: CurrencyCode;
  currencyExponent: CurrencyExponent;
  tndAmountMillimes: bigint;
  fxStatus: FxStatus;
  fxRateMicros: bigint | null;
  fxProvider: string | null;
  fxRateAt: string | null;
  categoryId: string | null;
  placeName: string | null;
  supplierName: string | null;
  note: string;
  captureSource: CaptureSource;
  rawInputText: string;
  occurredAtUtcMs: number;
  occurredLocalDate: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export interface Attachment {
  id: string;
  transactionId: string;
  sha256: string;
  relativePath: string;
  mimeType: string;
  byteSize: number;
  ocrRawJson: string;
  createdAt: string;
}

export interface Category {
  id: string;
  slug: string;
  customLabel: string | null;
  iconKey: string;
  kind: CategoryKind;
  isDefault: boolean;
}

export interface FxRateEntry {
  pair: 'USD_TND' | 'EUR_TND';
  rateMicros: bigint;
  provider: string;
  fetchedAt: string;
}

export interface RecurringBill {
  id: string;
  title: string;
  accountId: string;
  categoryId: string | null;
  amountMinor: bigint;
  currency: CurrencyCode;
  cadence: BillCadence;
  weekday: number | null; // 1 (Mon) .. 7 (Sun)
  dayOfMonth: number | null; // 1 .. 31
  monthOfYear: number | null; // 1 .. 12
  reminderTimeLocal: string; // HH:mm
  enabled: boolean;
  lastPaidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  language: AppLanguage;
  defaultCurrency?: CurrencyCode;
  currencyOnboarded?: boolean;
  privacyHidden?: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string; // HH:mm
  quietHoursEnabled: boolean;
  quietStart: string; // HH:mm
  quietEnd: string; // HH:mm
  soundEnabled?: boolean;
  hapticsEnabled?: boolean;
}

export interface DisambiguationOption {
  label: string;
  amountMinor: bigint;
  currency: CurrencyCode;
}

export interface DraftConfidenceMap {
  overall: FieldConfidence;
  amount: FieldConfidence;
  currency: FieldConfidence;
  account: FieldConfidence;
  date: FieldConfidence;
  supplier: FieldConfidence;
  place: FieldConfidence;
}

export interface TransactionDraft {
  amountMinor: bigint | null;
  currency: CurrencyCode;
  direction: 'expense' | 'income';
  accountId: string;
  accountSlug: string;
  categoryId: string | null;
  categorySlugHint: string | null;
  placeName: string | null;
  supplierName: string | null;
  note: string;
  occurredAtUtcMs: number;
  occurredLocalDate: string;
  captureSource: CaptureSource;
  rawInputText: string;
  attachmentTempRef: {
    sha256: string;
    relativePath: string;
    byteSize: number;
    ocrRawJson: string;
  } | null;
  confidence: DraftConfidenceMap;
  disambiguationOptions: DisambiguationOption[];
  requiresConfirmation: boolean;
}

export interface OcrBlock {
  text: string;
  bbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  confidence: number;
  source: OcrBlockSource;
}

export type AnalyticsScope =
  | { kind: 'combined' }
  | { kind: 'main' }
  | { kind: 'project'; projectId: string };

export interface AnalyticsRollupRow {
  accountId: string;
  entryType: EntryType;
  fxStatus: FxStatus;
  categoryId: string | null;
  placeName: string | null;
  supplierName: string | null;
  occurredLocalDate: string;
  totalTndMillimes: bigint;
  txCount: number;
}

export interface RankedBreakdownItem {
  key: string;
  label: string;
  totalMillimes: bigint;
  txCount: number;
  sharePct: number;
}

export interface AnalyticsProjection {
  scope: AnalyticsScope;
  totalSpendMillimes: bigint;
  totalInflowMillimes: bigint;
  netCashflowMillimes: bigint;
  netTransfersMillimes: bigint;
  provisionalSpendMillimes: bigint;
  provisionalInflowMillimes: bigint;
  burnRateMillimesPerDay: bigint;
  elapsedDays: number;
  byCategory: RankedBreakdownItem[];
  bySupplier: RankedBreakdownItem[];
  byPlace: RankedBreakdownItem[];
  byIncomeSource: RankedBreakdownItem[];
  byIncomeCategory: RankedBreakdownItem[];
  dailySpendSeries: Array<{ date: string; spendMillimes: bigint; inflowMillimes: bigint }>;
}

export interface QuietHoursConfig {
  enabled: boolean;
  start: string; // HH:mm
  end: string; // HH:mm
}

export interface AlertAccountState {
  accountId: string;
  accountName: string;
  accountKind: AccountKind;
  balanceMillimes: bigint;
  totalFundedMillimes: bigint;
  totalSpentMillimes: bigint;
  lowBalanceFloorMillimes: bigint | null;
  budgetAlertPct: number | null;
  floorAlertArmed: boolean;
  budgetAlertArmed: boolean;
  archived: boolean;
}

export interface BackupManifest {
  bundleVersion: number;
  schemaVersion: number;
  appVersion: string;
  sourceOs: 'ios' | 'android' | 'unknown';
  exportedAt: string;
  tableCounts: Record<string, number>;
  sha256: Record<string, string>;
}
