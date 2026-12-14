import { commitTransaction, type CommitTransactionResult } from '@app/useCases/commitTransaction';
import {
  deleteTransactionById,
  editTransaction,
} from '@app/useCases/editDeleteTransaction';
import type { BackupServicePort } from '@app/useCases/exportImportBackup';
import {
  archiveProject,
  createProject,
  updateAccountThresholds,
} from '@app/useCases/manageProjects';
import { markBillPaid } from '@app/useCases/markBillPaid';
import { overrideTransactionFx } from '@app/useCases/overrideTransactionFx';
import {
  runReceiptOcrDraft,
  type ReceiptOcrDraftResult,
} from '@app/useCases/runReceiptOcrDraft';
import {
  settleProvisionalFx,
  type SettleProvisionalFxResult,
} from '@app/useCases/settleProvisionalFx';
import { syncNotifications } from '@app/useCases/syncNotifications';
import { transferFunds } from '@app/useCases/transferFunds';
import {
  verifyIntegrity,
  type IntegrityVerificationReport,
} from '@app/useCases/verifyIntegrity';
import { generateUuidV7 } from '@domain/id';
import type {
  FxProviderPort,
  LedgerRepositoryPort,
  MediaStorePort,
  NotificationDriverPort,
  OcrEnginePort,
  OfflineSpeechPort,
  PlatformBridgePort,
} from '@domain/ports';
import {
  AccountWithBalance,
  AppSettings,
  Category,
  CurrencyCode,
  FxRateEntry,
  RecurringBill,
  Transaction,
  TransactionDraft,
} from '@domain/types';
import { initI18n } from '@i18n/index';
import { ExpoBackupService } from '@infra/backup/backupService';
import {
  bootstrapDatabase,
  getActiveSqlite,
  type DbBootstrapResult,
} from '@infra/db/client';
import {
  SqliteLedgerRepository,
  createExpoSqliteDriver,
} from '@infra/db/ledgerRepository';
import { feedback, setFeedbackPreferences } from '@infra/feedback/feedbackEngine';
import { isPinEnabled } from '@infra/security/pinService';
import { OnlineFxProvider } from '@infra/fx/fxProvider';
import { McpBridgeClient } from '@infra/mcp/mcpBridgeClient';
import {
  clearMcpConfig,
  EMPTY_MCP_CONFIG,
  loadMcpConfig,
  saveMcpConfig,
} from '@infra/mcp/mcpConfigStore';
import type {
  McpConnectionStatus,
  McpStoredConfig,
} from '@infra/mcp/mcpTypes';
import { ExpoMediaStore } from '@infra/media/mediaStore';
import { ExpoNotificationDriver } from '@infra/notifications/notificationDriver';
import { ExpoOfflineSpeechAdapter } from '@infra/speech/speechAdapter';
import * as BdOcr from '@modules/bd-ocr/src';
import * as BdPlatform from '@modules/bd-platform/src';
import * as Crypto from 'expo-crypto';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

export function formatLocalDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface LedgerContextValue {
  ready: boolean;
  recoveryMode: boolean;
  recoveryReason?: string;
  accounts: AccountWithBalance[];
  transactions: Transaction[];
  categories: Category[];
  fxRates: FxRateEntry[];
  recurringBills: RecurringBill[];
  settings: AppSettings;
  defaultCurrency: CurrencyCode;
  privacyHidden: boolean;
  privacyPinPrompt: { visible: boolean; targetHidden: boolean };
  requestPrivacyToggle: () => Promise<void>;
  confirmPrivacyPinVerified: () => Promise<void>;
  dismissPrivacyPinPrompt: () => void;
  provisionalTransactions: Transaction[];
  repo: LedgerRepositoryPort | null;
  mediaStore: MediaStorePort;
  speech: OfflineSpeechPort;
  backupService: BackupServicePort | null;
  notifications: NotificationDriverPort;
  refreshAll: () => Promise<void>;
  generateId: () => string;
  commitDraft: (
    draft: TransactionDraft,
    opts?: { entryTypeOverride?: 'opening_balance'; manualTndOverrideMillimes?: bigint }
  ) => Promise<CommitTransactionResult>;
  editTx: (
    id: string,
    patch: Parameters<typeof editTransaction>[0]['patch']
  ) => Promise<void>;
  deleteTx: (id: string) => Promise<void>;
  transfer: (params: {
    sourceAccountId: string;
    destAccountId: string;
    amountMillimes: bigint;
    note?: string;
  }) => Promise<void>;
  addProject: (params: {
    name: string;
    slug: string;
    lowBalanceFloorMillimes?: bigint | null;
    budgetAlertPct?: number | null;
  }) => Promise<void>;
  updateAccount: (
    accountId: string,
    patch: Parameters<typeof updateAccountThresholds>[0]['patch']
  ) => Promise<void>;
  setProjectArchived: (projectId: string, archive: boolean) => Promise<void>;
  settleFxNow: () => Promise<SettleProvisionalFxResult>;
  overrideFx: (txId: string, actualTndMillimes: bigint) => Promise<void>;
  runReceiptOcr: (imageUri: string) => Promise<ReceiptOcrDraftResult>;
  payRecurringBill: (billId: string, overrideAmountMinor?: bigint) => Promise<void>;
  saveRecurringBill: (bill: RecurringBill) => Promise<void>;
  removeRecurringBill: (billId: string) => Promise<void>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  refreshFxRates: (force?: boolean) => Promise<boolean>;
  runIntegrityCheck: () => Promise<IntegrityVerificationReport>;
  addCustomCategory: (label: string, kind: Category['kind'], iconKey: string) => Promise<void>;
  removeCustomCategory: (id: string) => Promise<void>;
  mcpConfig: McpStoredConfig;
  mcpStatus: McpConnectionStatus;
  mcpLastError: string | null;
  updateMcpConfig: (next: McpStoredConfig) => Promise<void>;
  disconnectMcp: () => Promise<void>;
  syncMcpNow: () => Promise<boolean>;
  setMcpLockPaused: (paused: boolean) => void;
  resetAppToFresh: () => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  defaultCurrency: 'TND',
  currencyOnboarded: false,
  privacyHidden: false,
  dailyReminderEnabled: false,
  dailyReminderTime: '21:00',
  quietHoursEnabled: false,
  quietStart: '23:00',
  quietEnd: '07:00',
  soundEnabled: true,
  hapticsEnabled: true,
};

const LedgerContext = createContext<LedgerContextValue | null>(null);

export function LedgerProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryReason, setRecoveryReason] = useState<string | undefined>();
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [fxRates, setFxRates] = useState<FxRateEntry[]>([]);
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [privacyPinPrompt, setPrivacyPinPrompt] = useState<{
    visible: boolean;
    targetHidden: boolean;
  }>({ visible: false, targetHidden: true });
  const [provisionalTransactions, setProvisionalTransactions] = useState<Transaction[]>([]);
  const [mcpConfig, setMcpConfig] = useState<McpStoredConfig>(EMPTY_MCP_CONFIG);
  const [mcpStatus, setMcpStatus] = useState<McpConnectionStatus>('disabled');
  const [mcpLastError, setMcpLastError] = useState<string | null>(null);
  const mcpConfigRef = useRef<McpStoredConfig>(EMPTY_MCP_CONFIG);
  const mcpClientRef = useRef<McpBridgeClient | null>(null);
  const mcpLockPausedRef = useRef(false);

  const platformBridge = useMemo<PlatformBridgePort>(
    () => ({
      sha256File: BdPlatform.sha256File,
      excludeFromCloudBackup: BdPlatform.excludeFromCloudBackup,
      canScheduleExactAlarms: BdPlatform.canScheduleExactAlarms,
      reloadApp: BdPlatform.reloadApp,
    }),
    []
  );

  const ocrEngine = useMemo<OcrEnginePort>(
    () => ({
      recognizeReceipt: BdOcr.recognizeReceipt,
      getHealthStatus: BdOcr.getHealthStatus,
    }),
    []
  );

  const mediaStore = useMemo(() => new ExpoMediaStore(platformBridge), [platformBridge]);
  const notifications = useMemo(() => new ExpoNotificationDriver(), []);
  const speech = useMemo(() => new ExpoOfflineSpeechAdapter(), []);

  const repoRef = useRef<LedgerRepositoryPort | null>(null);
  const fxProviderRef = useRef<FxProviderPort | null>(null);
  const backupRef = useRef<BackupServicePort | null>(null);

  const generateId = useCallback(
    () => generateUuidV7(Date.now(), (n) => Crypto.getRandomBytes(n)),
    []
  );

  const refreshAll = useCallback(async () => {
    const repo = repoRef.current;
    if (!repo) return;
    const [accs, txs, cats, rates, bills, appSet, prov] = await Promise.all([
      repo.listAccountsWithBalances(true),
      repo.listTransactions({ limit: 300 }),
      repo.listCategories(),
      repo.listFxRates(),
      repo.listRecurringBills(),
      repo.getSettings(),
      repo.listProvisionalTransactions(),
    ]);
    setAccounts(accs);
    setTransactions(txs);
    setCategories(cats);
    setFxRates(rates);
    setRecurringBills(bills);
    setSettings(appSet);
    setProvisionalTransactions(prov);
    setFeedbackPreferences({
      soundEnabled: appSet.soundEnabled !== false,
      hapticsEnabled: appSet.hapticsEnabled !== false,
    });
    initI18n(appSet.language);
    mcpClientRef.current?.scheduleSnapshotPush();
  }, []);

  const rebindRepository = useCallback(async () => {
    const sqlite = getActiveSqlite();
    const repo = new SqliteLedgerRepository(createExpoSqliteDriver(sqlite));
    repoRef.current = repo;
    fxProviderRef.current = new OnlineFxProvider(repo);
    backupRef.current = new ExpoBackupService(
      repo,
      mediaStore,
      platformBridge,
      async () => {
        await rebindRepository();
        await refreshAll();
      }
    );
  }, [mediaStore, platformBridge, refreshAll]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const boot: DbBootstrapResult = await bootstrapDatabase();
        if (!active) return;
        if (boot.recoveryMode) {
          setRecoveryMode(true);
          setRecoveryReason(boot.recoveryReason);
          setReady(true);
          return;
        }
        await rebindRepository();
        await refreshAll();

        // Initialize outbound MCP bridge client (respecting lock state & saved permissions)
        const savedMcp = await loadMcpConfig();
        if (!active) return;
        mcpConfigRef.current = savedMcp;
        setMcpConfig(savedMcp);
        const client = new McpBridgeClient({
          getRepo: () => repoRef.current,
          notifications,
          mediaStore,
          generateId,
          getPermissions: () => mcpConfigRef.current.permissions,
          getPermissionsEpoch: () => mcpConfigRef.current.permissionsEpoch,
          onMutated: async () => {
            await refreshAll();
          },
        });
        mcpClientRef.current = client;
        client.subscribe((st) => {
          setMcpStatus(st.status);
          setMcpConfig(st.config);
          mcpConfigRef.current = st.config;
          setMcpLastError(st.lastError);
        });
        client.setPaused(mcpLockPausedRef.current);
        client.setConfig(savedMcp);

        setReady(true);

        // Background non-blocking FX cache refresh & notification trigger sync
        const fx = fxProviderRef.current;
        const repo = repoRef.current;
        if (fx && process.env.EXPO_PUBLIC_OFFLINE_TEST_MODE !== '1') {
          void fx.refreshRatesIfStale(false).then(() => refreshAll());
        }
        if (repo) {
          void syncNotifications({ repo, notifications });
        }
      } catch (err) {
        if (!active) return;
        setRecoveryMode(true);
        setRecoveryReason(err instanceof Error ? err.message : String(err));
        setReady(true);
      }
    })();

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        mcpClientRef.current?.setPaused(mcpLockPausedRef.current);
      } else if (state === 'background') {
        mcpClientRef.current?.setPaused(true);
      }
      if (state === 'active' && repoRef.current) {
        if (fxProviderRef.current && process.env.EXPO_PUBLIC_OFFLINE_TEST_MODE !== '1') {
          void fxProviderRef.current.refreshRatesIfStale(false).then(() => refreshAll());
        }
        void syncNotifications({ repo: repoRef.current, notifications });
      }
    });

    return () => {
      active = false;
      appStateSub.remove();
      mcpClientRef.current?.destroy();
      mcpClientRef.current = null;
    };
  }, [generateId, mediaStore, notifications, rebindRepository, refreshAll]);

  const commitDraft = useCallback<LedgerContextValue['commitDraft']>(
    async (draft, opts) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      let isOnline = false;
      if (
        draft.currency !== 'TND' &&
        process.env.EXPO_PUBLIC_OFFLINE_TEST_MODE !== '1'
      ) {
        const pair = draft.currency === 'USD' ? 'USD_TND' : 'EUR_TND';
        const cached = await repo.getFxRate(pair);
        if (cached && cached.provider !== 'bundled_fallback') {
          const ts = Date.parse(cached.fetchedAt);
          if (!Number.isNaN(ts) && Date.now() - ts < 24 * 60 * 60 * 1000) {
            isOnline = true;
          }
        }
      }
      const res = await commitTransaction({
        repo,
        notifications,
        draft,
        entryTypeOverride: opts?.entryTypeOverride,
        manualTndOverrideMillimes: opts?.manualTndOverrideMillimes,
        isOnline,
        generateId,
      });
      await refreshAll();
      return res;
    },
    [generateId, notifications, refreshAll]
  );

  const editTx = useCallback<LedgerContextValue['editTx']>(
    async (id, patch) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await editTransaction({ repo, notifications, transactionId: id, patch });
      await refreshAll();
    },
    [notifications, refreshAll]
  );

  const deleteTx = useCallback<LedgerContextValue['deleteTx']>(
    async (id) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await deleteTransactionById({
        repo,
        mediaStore,
        notifications,
        transactionId: id,
      });
      await refreshAll();
    },
    [mediaStore, notifications, refreshAll]
  );

  const transfer = useCallback<LedgerContextValue['transfer']>(
    async (params) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await transferFunds({
        repo,
        notifications,
        sourceAccountId: params.sourceAccountId,
        destAccountId: params.destAccountId,
        amountMillimes: params.amountMillimes,
        note: params.note,
        occurredLocalDate: formatLocalDate(),
        generateId,
      });
      await refreshAll();
    },
    [generateId, notifications, refreshAll]
  );

  const addProject = useCallback<LedgerContextValue['addProject']>(
    async (params) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await createProject({ repo, ...params, generateId });
      await refreshAll();
    },
    [generateId, refreshAll]
  );

  const updateAccount = useCallback<LedgerContextValue['updateAccount']>(
    async (accountId, patch) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await updateAccountThresholds({ repo, notifications, accountId, patch });
      await refreshAll();
    },
    [notifications, refreshAll]
  );

  const setProjectArchived = useCallback<LedgerContextValue['setProjectArchived']>(
    async (projectId, archive) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await archiveProject({ repo, notifications, projectId, archive });
      await refreshAll();
    },
    [notifications, refreshAll]
  );

  const settleFxNow = useCallback<LedgerContextValue['settleFxNow']>(async () => {
    const repo = repoRef.current;
    const fxProvider = fxProviderRef.current;
    if (!repo || !fxProvider) throw new Error('Ledger not ready.');
    const res = await settleProvisionalFx({ repo, fxProvider, notifications });
    await refreshAll();
    return res;
  }, [notifications, refreshAll]);

  const overrideFx = useCallback<LedgerContextValue['overrideFx']>(
    async (txId, actualTndMillimes) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await overrideTransactionFx({
        repo,
        notifications,
        transactionId: txId,
        actualTndMillimes,
      });
      await refreshAll();
    },
    [notifications, refreshAll]
  );

  const runReceiptOcr = useCallback<LedgerContextValue['runReceiptOcr']>(
    async (imageUri) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      return runReceiptOcrDraft({
        sourceImageUri: imageUri,
        mediaStore,
        ocrEngine,
        repo,
        nowUtcMs: Date.now(),
        localDate: formatLocalDate(),
      });
    },
    [mediaStore, ocrEngine]
  );

  const payRecurringBill = useCallback<LedgerContextValue['payRecurringBill']>(
    async (billId, overrideAmountMinor) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await markBillPaid({
        repo,
        notifications,
        billId,
        overrideAmountMinor,
        occurredLocalDate: formatLocalDate(),
        generateId,
      });
      await refreshAll();
    },
    [generateId, notifications, refreshAll]
  );

  const saveRecurringBill = useCallback<LedgerContextValue['saveRecurringBill']>(
    async (bill) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await repo.upsertRecurringBill(bill);
      await syncNotifications({ repo, notifications });
      await refreshAll();
    },
    [notifications, refreshAll]
  );

  const removeRecurringBill = useCallback<LedgerContextValue['removeRecurringBill']>(
    async (billId) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await repo.deleteRecurringBill(billId);
      await syncNotifications({ repo, notifications });
      await refreshAll();
    },
    [notifications, refreshAll]
  );

  const saveSettings = useCallback<LedgerContextValue['saveSettings']>(
    async (patch) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      const next = await repo.updateSettings(patch, new Date().toISOString());
      await syncNotifications({ repo, notifications });
      await refreshAll();
      return next;
    },
    [notifications, refreshAll]
  );

  const refreshFxRates = useCallback<LedgerContextValue['refreshFxRates']>(
    async (force = true) => {
      const fx = fxProviderRef.current;
      if (!fx) return false;
      const res = await fx.refreshRatesIfStale(force);
      await refreshAll();
      return !res.offlineOrFailed;
    },
    [refreshAll]
  );

  const runIntegrityCheck = useCallback<LedgerContextValue['runIntegrityCheck']>(
    async () => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      return verifyIntegrity({
        repo,
        mediaStore,
        notifications,
        platform: platformBridge,
        ocrEngine,
        speech,
      });
    },
    [mediaStore, notifications, ocrEngine, platformBridge, speech]
  );

  const addCustomCategory = useCallback<LedgerContextValue['addCustomCategory']>(
    async (label, kind, iconKey) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      const slug = `custom-${label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`;
      await repo.createCategory({
        id: generateId(),
        slug,
        customLabel: label.trim(),
        iconKey,
        kind,
        isDefault: false,
      });
      await refreshAll();
    },
    [generateId, refreshAll]
  );

  const removeCustomCategory = useCallback<LedgerContextValue['removeCustomCategory']>(
    async (id) => {
      const repo = repoRef.current;
      if (!repo) throw new Error('Ledger not ready.');
      await repo.deleteCategory(id);
      await refreshAll();
    },
    [refreshAll]
  );

  const updateMcpConfig = useCallback<LedgerContextValue['updateMcpConfig']>(
    async (next) => {
      const saved = await saveMcpConfig(next);
      mcpConfigRef.current = saved;
      setMcpConfig(saved);
      mcpClientRef.current?.setConfig(saved);
    },
    []
  );

  const disconnectMcp = useCallback<LedgerContextValue['disconnectMcp']>(async () => {
    const cleared = await clearMcpConfig();
    mcpConfigRef.current = cleared;
    setMcpConfig(cleared);
    mcpClientRef.current?.setConfig(cleared);
  }, []);

  const syncMcpNow = useCallback<LedgerContextValue['syncMcpNow']>(async () => {
    if (!mcpClientRef.current) return false;
    return mcpClientRef.current.syncNow();
  }, []);

  const setMcpLockPaused = useCallback<LedgerContextValue['setMcpLockPaused']>(
    (paused) => {
      mcpLockPausedRef.current = paused;
      mcpClientRef.current?.setPaused(paused);
      if (paused) {
        setPrivacyPinPrompt((prev) =>
          prev.visible ? { ...prev, visible: false } : prev
        );
      }
    },
    []
  );

  const defaultCurrency: CurrencyCode = settings.defaultCurrency ?? 'TND';
  const privacyHidden = Boolean(settings.privacyHidden);

  const requestPrivacyToggle = useCallback(async () => {
    const targetHidden = !privacyHidden;
    let pinOn = false;
    try {
      pinOn = await isPinEnabled();
    } catch {
      pinOn = false;
    }
    if (pinOn) {
      feedback.select();
      setPrivacyPinPrompt({ visible: true, targetHidden });
      return;
    }
    feedback.select();
    await saveSettings({ privacyHidden: targetHidden });
  }, [privacyHidden, saveSettings]);

  const confirmPrivacyPinVerified = useCallback(async () => {
    const nextHidden = privacyPinPrompt.targetHidden;
    setPrivacyPinPrompt((prev) => ({ ...prev, visible: false }));
    await saveSettings({ privacyHidden: nextHidden });
  }, [privacyPinPrompt.targetHidden, saveSettings]);

  const dismissPrivacyPinPrompt = useCallback(() => {
    setPrivacyPinPrompt((prev) => ({ ...prev, visible: false }));
  }, []);

  const resetAppToFresh = useCallback<LedgerContextValue['resetAppToFresh']>(async () => {
    const repo = repoRef.current;
    if (!repo) throw new Error('Ledger not ready.');
    await repo.resetLedgerToFresh(settings.language, new Date().toISOString());
    await mediaStore.garbageCollectOrphans([]).catch(() => {});
    await notifications.syncRepeatingTriggers([]).catch(() => {});
    await notifications.cancelDeferredThresholdAlert().catch(() => {});
    await disconnectMcp();
    await refreshAll();
  }, [disconnectMcp, mediaStore, notifications, refreshAll, settings.language]);

  const value: LedgerContextValue = {
    ready,
    recoveryMode,
    recoveryReason,
    accounts,
    transactions,
    categories,
    fxRates,
    recurringBills,
    settings,
    defaultCurrency,
    privacyHidden,
    privacyPinPrompt,
    requestPrivacyToggle,
    confirmPrivacyPinVerified,
    dismissPrivacyPinPrompt,
    provisionalTransactions,
    repo: repoRef.current,
    mediaStore,
    speech,
    backupService: backupRef.current,
    notifications,
    refreshAll,
    generateId,
    commitDraft,
    editTx,
    deleteTx,
    transfer,
    addProject,
    updateAccount,
    setProjectArchived,
    settleFxNow,
    overrideFx,
    runReceiptOcr,
    payRecurringBill,
    saveRecurringBill,
    removeRecurringBill,
    saveSettings,
    refreshFxRates,
    runIntegrityCheck,
    addCustomCategory,
    removeCustomCategory,
    mcpConfig,
    mcpStatus,
    mcpLastError,
    updateMcpConfig,
    disconnectMcp,
    syncMcpNow,
    setMcpLockPaused,
    resetAppToFresh,
  };

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useOptionalLedger(): LedgerContextValue | null {
  return useContext(LedgerContext);
}

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) {
    throw new Error('useLedger must be used inside LedgerProvider.');
  }
  return ctx;
}
