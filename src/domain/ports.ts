import type {
  Account,
  AccountWithBalance,
  AnalyticsRollupRow,
  AppSettings,
  Attachment,
  Category,
  FxRateEntry,
  OcrBlock,
  RecurringBill,
  Transaction,
} from './types';

export interface LedgerRepositoryPort {
  listAccountsWithBalances(includeArchived?: boolean): Promise<AccountWithBalance[]>;
  getAccountById(id: string): Promise<Account | null>;
  getMainAccount(): Promise<Account>;
  createProjectAccount(input: {
    id: string;
    name: string;
    slug: string;
    lowBalanceFloorMillimes: bigint | null;
    budgetAlertPct: number | null;
    nowIso: string;
  }): Promise<Account>;
  updateAccount(
    id: string,
    patch: Partial<{
      name: string;
      slug: string;
      lowBalanceFloorMillimes: bigint | null;
      budgetAlertPct: number | null;
      floorAlertArmed: boolean;
      budgetAlertArmed: boolean;
      archivedAt: string | null;
      updatedAt: string;
    }>
  ): Promise<Account>;

  insertTransaction(tx: Transaction, attachment?: Attachment | null): Promise<void>;
  insertTransferPair(outTx: Transaction, inTx: Transaction): Promise<void>;
  getTransactionById(id: string): Promise<Transaction | null>;
  getTransactionsByTransferGroup(groupId: string): Promise<Transaction[]>;
  listTransactions(filters?: {
    accountId?: string;
    limit?: number;
    offset?: number;
    fxStatus?: Transaction['fxStatus'];
    startLocalDate?: string;
    endLocalDate?: string;
  }): Promise<Transaction[]>;
  updateTransaction(
    id: string,
    patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>
  ): Promise<void>;
  updateTransferPair(
    transferGroupId: string,
    patch: {
      tndAmountMillimes?: bigint;
      note?: string;
      occurredAtUtcMs?: number;
      occurredLocalDate?: string;
      updatedAt: string;
    }
  ): Promise<void>;
  deleteTransaction(id: string): Promise<{ deletedAttachments: Attachment[] }>;
  deleteTransferGroup(transferGroupId: string): Promise<void>;
  findRecentTransactionsForSuggestion(limit: number): Promise<Transaction[]>;

  getAttachmentByTransactionId(transactionId: string): Promise<Attachment | null>;
  countAttachmentsBySha256(sha256: string): Promise<number>;
  listAllAttachments(): Promise<Attachment[]>;

  getAccountBalanceSummary(accountId: string): Promise<{
    balanceMillimes: bigint;
    totalFundedMillimes: bigint;
    totalSpentMillimes: bigint;
    provisionalCount: number;
  }>;
  getAnalyticsRollups(params: {
    startLocalDate: string;
    endLocalDate: string;
    accountId?: string;
  }): Promise<AnalyticsRollupRow[]>;

  listCategories(): Promise<Category[]>;
  createCategory(category: Category): Promise<Category>;
  updateCategory(id: string, patch: { customLabel: string | null; iconKey?: string }): Promise<void>;
  deleteCategory(id: string): Promise<void>;

  getFxRate(pair: 'USD_TND' | 'EUR_TND'): Promise<FxRateEntry | null>;
  listFxRates(): Promise<FxRateEntry[]>;
  upsertFxRate(entry: FxRateEntry): Promise<void>;
  listProvisionalTransactions(): Promise<Transaction[]>;
  settleProvisionalBatch(
    updates: Array<{
      id: string;
      tndAmountMillimes: bigint;
      fxRateMicros: bigint;
      fxProvider: string;
      fxRateAt: string;
      updatedAt: string;
    }>
  ): Promise<void>;

  listRecurringBills(): Promise<RecurringBill[]>;
  upsertRecurringBill(bill: RecurringBill): Promise<void>;
  deleteRecurringBill(id: string): Promise<void>;
  markRecurringBillPaid(id: string, paidAtIso: string, updatedAt: string): Promise<void>;

  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>, nowIso: string): Promise<AppSettings>;

  runIntegrityChecks(): Promise<{
    sqliteOk: boolean;
    transferImbalanceMillimes: bigint;
    tableCounts: Record<string, number>;
  }>;
  resetLedgerToFresh(preserveLanguage?: AppSettings['language'], nowIso?: string): Promise<void>;
}

export interface OcrEnginePort {
  recognizeReceipt(imageUri: string): Promise<{
    blocks: OcrBlock[];
    engine: 'apple_vision' | 'paddle_onnx' | 'mlkit_paddle_onnx';
    durationMs: number;
  }>;
  getHealthStatus(): Promise<{
    ready: boolean;
    arabicSupported: boolean;
    modelSha256?: string;
  }>;
}

export interface PlatformBridgePort {
  sha256File(filePath: string): Promise<string>;
  excludeFromCloudBackup(path: string): Promise<void>;
  canScheduleExactAlarms(): Promise<boolean>;
  reloadApp(): Promise<void>;
}

export interface OfflineSpeechPort {
  checkReadiness(): Promise<{
    supported: boolean;
    localeInstalled: boolean;
    platform: 'ios' | 'android' | 'other';
  }>;
  triggerAndroidOfflineDownload(): Promise<boolean>;
  startListening(params: {
    contextualStrings: string[];
    onInterim: (transcript: string) => void;
    onFinal: (transcript: string) => void;
    onError: (message: string) => void;
  }): Promise<void>;
  stopListening(): Promise<void>;
}

export interface FxFetchResult {
  pair: 'USD_TND' | 'EUR_TND';
  rateMicros: bigint;
  provider: string;
  fetchedAt: string;
  deviationOver20Pct: boolean;
}

export interface FxProviderPort {
  refreshRatesIfStale(force?: boolean): Promise<{
    updated: FxFetchResult[];
    skippedBecauseFresh: boolean;
    offlineOrFailed: boolean;
  }>;
}

export interface NotificationTriggerSpec {
  id: string;
  kind: 'daily_reminder' | 'recurring_bill' | 'deferred_threshold_alert';
  title: string;
  body: string;
  data: Record<string, string>;
  schedule:
    | { type: 'daily'; hour: number; minute: number }
    | { type: 'weekly'; weekday: number; hour: number; minute: number }
    | { type: 'monthly'; day: number; hour: number; minute: number }
    | { type: 'yearly'; month: number; day: number; hour: number; minute: number }
    | { type: 'date'; timestampMs: number };
}

export interface NotificationDriverPort {
  requestPermissions?(): Promise<boolean>;
  syncRepeatingTriggers(triggers: NotificationTriggerSpec[]): Promise<void>;
  fireImmediateAlert(alert: {
    title: string;
    body: string;
    data?: Record<string, string>;
  }): Promise<void>;
  scheduleDeferredThresholdAlert(trigger: NotificationTriggerSpec): Promise<void>;
  cancelDeferredThresholdAlert(): Promise<void>;
  getPendingCount(): Promise<number>;
}

export interface MediaStorePort {
  saveReceiptImage(sourceUri: string): Promise<{
    sha256: string;
    relativePath: string;
    byteSize: number;
    absoluteUri: string;
  }>;
  resolveReceiptUri(relativePath: string): string;
  deleteReceiptIfUnreferenced(relativePath: string, refCount: number): Promise<void>;
  verifyReceiptParity(
    referencedRelativePaths: string[]
  ): Promise<{ missing: string[]; orphaned: string[] }>;
  garbageCollectOrphans(referencedRelativePaths: string[]): Promise<number>;
}
