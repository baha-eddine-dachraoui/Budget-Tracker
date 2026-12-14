import { commitTransaction } from '@app/useCases/commitTransaction';
import {
  deleteTransactionById,
  editTransaction,
} from '@app/useCases/editDeleteTransaction';
import { createProject } from '@app/useCases/manageProjects';
import { markBillPaid } from '@app/useCases/markBillPaid';
import { transferFunds } from '@app/useCases/transferFunds';
import { isBillPaidInCurrentCycle } from '@domain/alerts/alertPlanner';
import { computeAnalyticsFromRollups } from '@domain/analytics/projections';
import { parseChatInput } from '@domain/capture/chatParser';
import { parseDecimalToMinor } from '@domain/money';
import type {
  LedgerRepositoryPort,
  MediaStorePort,
  NotificationDriverPort,
} from '@domain/ports';
import type {
  AccountWithBalance,
  AnalyticsScope,
  CurrencyCode,
  Transaction,
} from '@domain/types';
import {
  ACTION_REQUIRED_PERMISSION,
  isAiAddedTransactionId,
  type McpAnalyticsSummary,
  type McpLedgerSnapshot,
  type McpPermissions,
  type McpRpcRequestPayload,
  type McpRpcResponsePayload,
} from './mcpTypes';

const MAX_COMMAND_AGE_MS = 24 * 60 * 60 * 1000;

function millimesToTnd(millimes: bigint): number {
  return Number(millimes) / 1000;
}

function minorToDecimal(minor: bigint, currency: CurrencyCode): number {
  return Number(minor) / (currency === 'TND' ? 1000 : 100);
}

function formatDateLocal(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeRange(period: 'day' | 'week' | 'month'): {
  startLocalDate: string;
  endLocalDate: string;
  todayLocalDate: string;
} {
  const now = new Date();
  const today = formatDateLocal(now);
  if (period === 'day') {
    return { startLocalDate: today, endLocalDate: today, todayLocalDate: today };
  }
  if (period === 'week') {
    const start = new Date(now);
    const day = start.getDay() || 7;
    start.setDate(start.getDate() - (day - 1));
    return {
      startLocalDate: formatDateLocal(start),
      endLocalDate: today,
      todayLocalDate: today,
    };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return {
    startLocalDate: formatDateLocal(start),
    endLocalDate: today,
    todayLocalDate: today,
  };
}

export interface McpExecutionDeps {
  getRepo: () => LedgerRepositoryPort | null;
  notifications: NotificationDriverPort;
  mediaStore: MediaStorePort;
  generateId: () => string;
  getPermissions: () => McpPermissions;
  getPermissionsEpoch: () => number;
  onMutated?: () => Promise<void>;
}

async function computeSummaryFor(
  repo: LedgerRepositoryPort,
  accounts: AccountWithBalance[],
  categoryLabels: Record<string, string>,
  scopeStr: string,
  period: 'day' | 'week' | 'month'
): Promise<McpAnalyticsSummary> {
  const range = computeRange(period);
  const mainAcc = accounts.find((a) => a.kind === 'main');
  let scope: AnalyticsScope = { kind: 'combined' };
  let accountIdFilter: string | undefined;

  if (scopeStr === 'main') {
    scope = { kind: 'main' };
    accountIdFilter = mainAcc?.id;
  } else if (scopeStr !== 'combined') {
    const cleanSlug = scopeStr.replace(/^@/, '').toLowerCase();
    const project = accounts.find(
      (a) => a.kind === 'project' && a.slug.toLowerCase() === cleanSlug
    );
    if (!project) {
      throw new Error(`Unknown project scope "@${cleanSlug}".`);
    }
    scope = { kind: 'project', projectId: project.id };
    accountIdFilter = project.id;
  }

  const rollups = await repo.getAnalyticsRollups({
    startLocalDate: range.startLocalDate,
    endLocalDate: range.endLocalDate,
    accountId: accountIdFilter,
  });

  const proj = computeAnalyticsFromRollups(
    rollups,
    scope,
    range,
    categoryLabels,
    mainAcc?.id ?? 'acc-main'
  );

  return {
    scope: scopeStr,
    period,
    startLocalDate: range.startLocalDate,
    endLocalDate: range.endLocalDate,
    totalSpendTnd: millimesToTnd(proj.totalSpendMillimes),
    totalInflowTnd: millimesToTnd(proj.totalInflowMillimes),
    netCashflowTnd: millimesToTnd(proj.netCashflowMillimes),
    netTransfersTnd: millimesToTnd(proj.netTransfersMillimes),
    burnRateTndPerDay: millimesToTnd(proj.burnRateMillimesPerDay),
    elapsedDays: proj.elapsedDays,
    byCategory: proj.byCategory.slice(0, 8).map((i) => ({
      label: i.label,
      totalTnd: millimesToTnd(i.totalMillimes),
      txCount: i.txCount,
      sharePct: i.sharePct,
    })),
    bySupplier: proj.bySupplier.slice(0, 8).map((i) => ({
      label: i.label,
      totalTnd: millimesToTnd(i.totalMillimes),
      txCount: i.txCount,
      sharePct: i.sharePct,
    })),
    byPlace: proj.byPlace.slice(0, 8).map((i) => ({
      label: i.label,
      totalTnd: millimesToTnd(i.totalMillimes),
      txCount: i.txCount,
      sharePct: i.sharePct,
    })),
    byIncomeSource: proj.byIncomeSource.slice(0, 8).map((i) => ({
      label: i.label,
      totalTnd: millimesToTnd(i.totalMillimes),
      txCount: i.txCount,
      sharePct: i.sharePct,
    })),
  };
}

/**
 * Builds a strictly allowlisted, permission-scoped snapshot to push to the MCP bridge.
 * Never includes local file paths, raw OCR blobs, secrets, or revoked slices.
 */
export async function buildAllowlistedSnapshot(
  deps: McpExecutionDeps
): Promise<McpLedgerSnapshot> {
  const repo = deps.getRepo();
  const permissions = deps.getPermissions();
  const permissionsEpoch = deps.getPermissionsEpoch();
  const syncedAt = new Date().toISOString();

  if (!repo) {
    return {
      version: 1,
      syncedAt,
      permissions,
      permissionsEpoch,
      overview: null,
      transactions: null,
      analyticsByPeriod: null,
    };
  }

  const [accounts, categories, fxRates, bills] = await Promise.all([
    repo.listAccountsWithBalances(true),
    repo.listCategories(),
    repo.listFxRates(),
    repo.listRecurringBills(),
  ]);

  const accById = new Map(accounts.map((a) => [a.id, a]));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const categoryLabels: Record<string, string> = {};
  for (const c of categories) {
    categoryLabels[c.id] = c.customLabel ?? c.slug;
  }

  let overview: McpLedgerSnapshot['overview'] = null;
  if (permissions.readOverview) {
    const mainAcc = accounts.find((a) => a.kind === 'main');
    const combined = accounts.reduce((sum, a) => sum + a.balanceMillimes, 0n);
    const now = new Date();
    overview = {
      mainBalanceTnd: millimesToTnd(mainAcc?.balanceMillimes ?? 0n),
      combinedBalanceTnd: millimesToTnd(combined),
      accounts: accounts.map((a) => ({
        id: a.id,
        kind: a.kind,
        name: a.name,
        slug: a.slug,
        balanceTnd: millimesToTnd(a.balanceMillimes),
        totalFundedTnd: millimesToTnd(a.totalFundedMillimes),
        totalSpentTnd: millimesToTnd(a.totalSpentMillimes),
        budgetAlertPct: a.budgetAlertPct,
        lowBalanceFloorTnd:
          a.lowBalanceFloorMillimes !== null
            ? millimesToTnd(a.lowBalanceFloorMillimes)
            : null,
        archived: a.archivedAt !== null,
      })),
      fxRates: fxRates.map((r) => ({
        pair: r.pair,
        rate: Number(r.rateMicros) / 1_000_000,
        provider: r.provider,
      })),
      recurringBills: bills.map((b) => ({
        id: b.id,
        title: b.title,
        accountSlug: accById.get(b.accountId)?.slug ?? 'main',
        amount: minorToDecimal(b.amountMinor, b.currency),
        currency: b.currency,
        cadence: b.cadence,
        reminderTimeLocal: b.reminderTimeLocal,
        paidThisCycle: isBillPaidInCurrentCycle(b, now),
      })),
    };
  }

  let transactions: McpLedgerSnapshot['transactions'] = null;
  if (permissions.readHistory) {
    const rawTxs = await repo.listTransactions({ limit: 500 });
    transactions = rawTxs.map((tx) => {
      const cat = tx.categoryId ? catById.get(tx.categoryId) : undefined;
      return {
        id: tx.id,
        accountSlug: accById.get(tx.accountId)?.slug ?? 'main',
        entryType: tx.entryType,
        tndAmount: millimesToTnd(tx.tndAmountMillimes),
        originalAmount: minorToDecimal(tx.originalAmountMinor, tx.originalCurrency),
        originalCurrency: tx.originalCurrency,
        fxStatus: tx.fxStatus,
        categorySlug: cat?.slug ?? null,
        categoryLabel: cat?.customLabel ?? cat?.slug ?? null,
        sourceOrSupplier: tx.supplierName,
        placeName: tx.placeName,
        note: tx.note,
        occurredLocalDate: tx.occurredLocalDate,
        addedByAi: isAiAddedTransactionId(tx.id),
      };
    });
  }

  let analyticsByPeriod: McpLedgerSnapshot['analyticsByPeriod'] = null;
  if (permissions.readAnalytics) {
    const [day, week, month] = await Promise.all([
      computeSummaryFor(repo, accounts, categoryLabels, 'combined', 'day'),
      computeSummaryFor(repo, accounts, categoryLabels, 'combined', 'week'),
      computeSummaryFor(repo, accounts, categoryLabels, 'combined', 'month'),
    ]);
    analyticsByPeriod = { day, week, month };
  }

  return {
    version: 1,
    syncedAt,
    permissions,
    permissionsEpoch,
    overview,
    transactions,
    analyticsByPeriod,
  };
}

/**
 * Executes a single MCP RPC or queued command on the device's authoritative SQLite ledger.
 * Enforces fail-closed permission checks, permissionsEpoch matching, 24h queue TTL,
 * and crash-atomic SQLite idempotency via deterministic commandId-derived primary keys.
 */
export async function executeMcpRequest(
  req: McpRpcRequestPayload,
  deps: McpExecutionDeps
): Promise<McpRpcResponsePayload> {
  const repo = deps.getRepo();
  if (!repo) {
    return {
      requestId: req.requestId,
      commandId: req.commandId,
      ok: false,
      error: 'Ledger repository is not ready.',
    };
  }

  const permissions = deps.getPermissions();
  const currentEpoch = deps.getPermissionsEpoch();
  const requiredPerm = ACTION_REQUIRED_PERMISSION[req.action];

  if (!permissions[requiredPerm]) {
    return {
      requestId: req.requestId,
      commandId: req.commandId,
      ok: false,
      error: `Permission denied: "${requiredPerm}" is disabled in BD Tracker Settings → AI Agent (MCP).`,
    };
  }

  if (
    req.permissionsEpoch !== undefined &&
    req.permissionsEpoch !== currentEpoch
  ) {
    return {
      requestId: req.requestId,
      commandId: req.commandId,
      ok: false,
      error: 'Stale queued command rejected because MCP permissions were changed.',
    };
  }

  if (
    req.enqueuedAtUtcMs !== undefined &&
    Date.now() - req.enqueuedAtUtcMs > MAX_COMMAND_AGE_MS
  ) {
    return {
      requestId: req.requestId,
      commandId: req.commandId,
      ok: false,
      error: 'Queued command expired (>24h TTL).',
    };
  }

  try {
    switch (req.action) {
      case 'get_overview': {
        const snap = await buildAllowlistedSnapshot(deps);
        return {
          requestId: req.requestId,
          ok: true,
          data: {
            source: 'live_device',
            syncedAt: snap.syncedAt,
            overview: snap.overview,
            permissions: snap.permissions,
          },
        };
      }

      case 'get_analytics': {
        const scopeStr =
          typeof req.params.scope === 'string' && req.params.scope.trim()
            ? req.params.scope.trim()
            : 'combined';
        const periodRaw = req.params.period;
        const period: 'day' | 'week' | 'month' =
          periodRaw === 'day' || periodRaw === 'week' || periodRaw === 'month'
            ? periodRaw
            : 'month';
        const [accounts, categories] = await Promise.all([
          repo.listAccountsWithBalances(true),
          repo.listCategories(),
        ]);
        const categoryLabels: Record<string, string> = {};
        for (const c of categories) {
          categoryLabels[c.id] = c.customLabel ?? c.slug;
        }
        const summary = await computeSummaryFor(
          repo,
          accounts,
          categoryLabels,
          scopeStr,
          period
        );
        return {
          requestId: req.requestId,
          ok: true,
          data: { source: 'live_device', summary },
        };
      }

      case 'list_transactions': {
        const rawLimit = Number(req.params.limit ?? 50);
        const limit = Math.max(
          1,
          Math.min(200, Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 50)
        );
        const rawOffset = Number(req.params.offset ?? 0);
        const offset = Math.max(0, Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0);
        const typeFilter =
          typeof req.params.type === 'string' ? req.params.type : 'all';
        const accountSlug =
          typeof req.params.accountSlug === 'string'
            ? req.params.accountSlug.replace(/^@/, '').toLowerCase()
            : '';
        const query =
          typeof req.params.query === 'string'
            ? req.params.query.trim().toLowerCase()
            : '';
        const startDate =
          typeof req.params.startDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(req.params.startDate.trim())
            ? req.params.startDate.trim()
            : undefined;
        const endDate =
          typeof req.params.endDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(req.params.endDate.trim())
            ? req.params.endDate.trim()
            : undefined;

        const [accounts, categories] = await Promise.all([
          repo.listAccountsWithBalances(true),
          repo.listCategories(),
        ]);
        const accById = new Map(accounts.map((a) => [a.id, a]));
        const catById = new Map(categories.map((c) => [c.id, c]));

        const matchedAccount = accountSlug
          ? accounts.find((a) => a.slug.toLowerCase() === accountSlug)
          : undefined;
        if (accountSlug && !matchedAccount) {
          return {
            requestId: req.requestId,
            ok: true,
            data: {
              source: 'live_device',
              totalMatched: 0,
              offset,
              limit,
              hasMore: false,
              transactions: [],
            },
          };
        }

        const rawTxs = await repo.listTransactions({
          accountId: matchedAccount?.id,
          startLocalDate: startDate,
          endLocalDate: endDate,
          limit: 100_000,
        });

        const filteredAll = rawTxs.filter((tx) => {
          if (typeFilter === 'expense' && tx.entryType !== 'expense') return false;
          if (
            typeFilter === 'income' &&
            tx.entryType !== 'income' &&
            tx.entryType !== 'opening_balance'
          ) {
            return false;
          }
          if (
            typeFilter === 'transfer' &&
            tx.entryType !== 'transfer_in' &&
            tx.entryType !== 'transfer_out'
          ) {
            return false;
          }
          if (query) {
            const hay = [
              tx.note,
              tx.supplierName ?? '',
              tx.placeName ?? '',
              accById.get(tx.accountId)?.slug ?? '',
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(query)) return false;
          }
          return true;
        });

        const totalMatched = filteredAll.length;
        const page = filteredAll.slice(offset, offset + limit);
        const hasMore = offset + page.length < totalMatched;

        return {
          requestId: req.requestId,
          ok: true,
          data: {
            source: 'live_device',
            totalMatched,
            offset,
            limit,
            hasMore,
            transactions: page.map((tx) => {
              const cat = tx.categoryId ? catById.get(tx.categoryId) : undefined;
              return {
                id: tx.id,
                accountSlug: accById.get(tx.accountId)?.slug ?? 'main',
                entryType: tx.entryType,
                tndAmount: millimesToTnd(tx.tndAmountMillimes),
                originalAmount: minorToDecimal(
                  tx.originalAmountMinor,
                  tx.originalCurrency
                ),
                originalCurrency: tx.originalCurrency,
                fxStatus: tx.fxStatus,
                categorySlug: cat?.slug ?? null,
                categoryLabel: cat?.customLabel ?? cat?.slug ?? null,
                sourceOrSupplier: tx.supplierName,
                placeName: tx.placeName,
                note: tx.note,
                occurredLocalDate: tx.occurredLocalDate,
                addedByAi: isAiAddedTransactionId(tx.id),
              };
            }),
          },
        };
      }

      case 'add_entry': {
        const deterministicId = req.commandId
          ? `mcp-${req.commandId}`
          : `mcp-${deps.generateId()}`;
        const existing = await repo.getTransactionById(deterministicId);
        if (existing) {
          return {
            requestId: req.requestId,
            commandId: req.commandId,
            ok: true,
            data: { status: 'already_applied', transactionId: existing.id },
          };
        }

        const [accounts, recentTxs, categories, appSettings] = await Promise.all([
          repo.listAccountsWithBalances(true),
          repo.listTransactions({ limit: 50 }),
          repo.listCategories(),
          repo.getSettings(),
        ]);
        const defaultCurrency: CurrencyCode = appSettings.defaultCurrency ?? 'TND';
        const activeAccounts = accounts.filter((a) => a.archivedAt === null);

        let txResult: Transaction;

        if (typeof req.params.chatText === 'string' && req.params.chatText.trim()) {
          const draft = parseChatInput(req.params.chatText.trim(), {
            accounts: activeAccounts,
            recentTransactions: recentTxs,
            nowUtcMs: Date.now(),
            localDate: formatDateLocal(),
            defaultCurrency,
          });
          if (draft.amountMinor === null || draft.requiresConfirmation) {
            const opts = draft.disambiguationOptions
              .map((o) => o.label)
              .join(' or ');
            return {
              requestId: req.requestId,
              commandId: req.commandId,
              ok: false,
              error: opts
                ? `Ambiguous chat input ("${req.params.chatText}"). Please specify exact amount/currency (${opts}).`
                : `Could not parse amount/account from "${req.params.chatText}". Provide structured amount & currency.`,
            };
          }
          const res = await commitTransaction({
            repo,
            notifications: deps.notifications,
            draft,
            isOnline: true,
            generateId: () => deterministicId,
          });
          txResult = res.transaction;
        } else {
          const amountRaw = String(req.params.amount ?? '').trim();
          const currencyRaw = String(req.params.currency ?? defaultCurrency).toUpperCase();
          const currency: CurrencyCode =
            currencyRaw === 'USD' || currencyRaw === 'EUR' || currencyRaw === 'TND'
              ? currencyRaw
              : defaultCurrency;
          const direction =
            req.params.direction === 'income' ? 'income' : 'expense';
          const amountMinor = parseDecimalToMinor(amountRaw, currency);

          const accountSlug =
            typeof req.params.accountSlug === 'string'
              ? req.params.accountSlug.replace(/^@/, '').toLowerCase()
              : 'main';
          const acc =
            activeAccounts.find((a) => a.slug.toLowerCase() === accountSlug) ??
            activeAccounts.find((a) => a.kind === 'main');
          if (!acc) throw new Error(`Account "@${accountSlug}" not found or archived.`);

          const catSlug =
            typeof req.params.categorySlug === 'string'
              ? req.params.categorySlug.trim().toLowerCase()
              : '';
          const matchedCat = catSlug
            ? categories.find((c) => c.slug.toLowerCase() === catSlug)
            : undefined;

          const sourceOrSupplier =
            typeof req.params.sourceOrSupplier === 'string' &&
            req.params.sourceOrSupplier.trim()
              ? req.params.sourceOrSupplier.trim()
              : null;
          const placeName =
            direction === 'expense' &&
            typeof req.params.placeName === 'string' &&
            req.params.placeName.trim()
              ? req.params.placeName.trim()
              : null;
          const note =
            typeof req.params.note === 'string' && req.params.note.trim()
              ? req.params.note.trim()
              : sourceOrSupplier ?? (direction === 'income' ? 'Income' : 'Expense');

          const res = await commitTransaction({
            repo,
            notifications: deps.notifications,
            draft: {
              amountMinor,
              currency,
              direction,
              accountId: acc.id,
              accountSlug: acc.slug,
              categoryId: matchedCat?.id ?? null,
              categorySlugHint: matchedCat
                ? null
                : direction === 'income'
                  ? 'income'
                  : 'other',
              placeName,
              supplierName: sourceOrSupplier,
              note,
              occurredAtUtcMs: Date.now(),
              occurredLocalDate: formatDateLocal(),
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
            generateId: () => deterministicId,
          });
          txResult = res.transaction;
        }

        await deps.onMutated?.();
        return {
          requestId: req.requestId,
          commandId: req.commandId,
          ok: true,
          data: {
            status: 'committed',
            transactionId: txResult.id,
            tndAmount: millimesToTnd(txResult.tndAmountMillimes),
            entryType: txResult.entryType,
            note: txResult.note,
          },
        };
      }

      case 'transfer_funds': {
        const fromSlug = String(req.params.fromAccountSlug ?? 'main')
          .replace(/^@/, '')
          .toLowerCase();
        const toSlug = String(req.params.toAccountSlug ?? '')
          .replace(/^@/, '')
          .toLowerCase();
        const amountMillimes = parseDecimalToMinor(
          String(req.params.amountTnd ?? ''),
          'TND'
        );
        const note =
          typeof req.params.note === 'string' ? req.params.note.trim() : undefined;

        const accounts = await repo.listAccountsWithBalances(true);
        const active = accounts.filter((a) => a.archivedAt === null);
        const src = active.find((a) => a.slug.toLowerCase() === fromSlug);
        const dst = active.find((a) => a.slug.toLowerCase() === toSlug);
        if (!src || !dst) {
          throw new Error(`Invalid transfer accounts: @${fromSlug} -> @${toSlug}`);
        }

        if (req.commandId) {
          const existingLeg = await repo.getTransactionById(
            `mcp-tr-out-${req.commandId}`
          );
          if (existingLeg) {
            return {
              requestId: req.requestId,
              commandId: req.commandId,
              ok: true,
              data: { status: 'already_applied', transferGroupId: existingLeg.transferGroupId },
            };
          }
        }

        let idSeq = 0;
        const transferSeed = req.commandId ?? deps.generateId();
        const nextTransferId = () => {
          idSeq += 1;
          if (idSeq === 1) return `mcp-tr-grp-${transferSeed}`;
          if (idSeq === 2) return `mcp-tr-out-${transferSeed}`;
          return `mcp-tr-in-${transferSeed}`;
        };

        const pair = await transferFunds({
          repo,
          notifications: deps.notifications,
          sourceAccountId: src.id,
          destAccountId: dst.id,
          amountMillimes,
          note,
          occurredLocalDate: formatDateLocal(),
          generateId: nextTransferId,
        });
        await deps.onMutated?.();
        return {
          requestId: req.requestId,
          commandId: req.commandId,
          ok: true,
          data: {
            status: 'committed',
            transferGroupId: pair.transferGroupId,
            amountTnd: millimesToTnd(amountMillimes),
            from: src.slug,
            to: dst.slug,
          },
        };
      }

      case 'manage_project_or_bill': {
        const op = String(req.params.operation ?? '');
        if (op === 'create_project') {
          const name = String(req.params.name ?? '').trim();
          const slug = String(req.params.slug ?? name)
            .replace(/^@/, '')
            .trim()
            .toLowerCase();
          const budgetAlertPct =
            req.params.budgetAlertPct !== undefined &&
            req.params.budgetAlertPct !== null
              ? Number(req.params.budgetAlertPct)
              : null;
          const lowBalanceFloorMillimes =
            req.params.lowBalanceFloorTnd !== undefined &&
            req.params.lowBalanceFloorTnd !== null
              ? parseDecimalToMinor(String(req.params.lowBalanceFloorTnd), 'TND')
              : null;

          const deterministicProjId = req.commandId
            ? `mcp-proj-${req.commandId}`
            : deps.generateId();
          const existing = await repo.getAccountById(deterministicProjId);
          if (existing) {
            return {
              requestId: req.requestId,
              commandId: req.commandId,
              ok: true,
              data: { status: 'already_applied', projectId: existing.id, slug: existing.slug },
            };
          }

          const created = await createProject({
            repo,
            name,
            slug,
            lowBalanceFloorMillimes,
            budgetAlertPct,
            generateId: () => deterministicProjId,
          });
          await deps.onMutated?.();
          return {
            requestId: req.requestId,
            commandId: req.commandId,
            ok: true,
            data: { status: 'committed', projectId: created.id, slug: created.slug },
          };
        }

        if (op === 'pay_bill') {
          const billId = String(req.params.billId ?? '').trim();
          if (!billId) throw new Error('billId is required for pay_bill.');
          const deterministicTxId = req.commandId
            ? `mcp-bill-${req.commandId}`
            : `mcp-bill-${deps.generateId()}`;
          const existing = await repo.getTransactionById(deterministicTxId);
          if (existing) {
            return {
              requestId: req.requestId,
              commandId: req.commandId,
              ok: true,
              data: { status: 'already_applied', transactionId: existing.id },
            };
          }
          const allBills = await repo.listRecurringBills();
          const targetBill = allBills.find((b) => b.id === billId);
          const billCurrency: CurrencyCode = targetBill?.currency ?? 'TND';
          const overrideAmountMinor =
            req.params.overrideAmount !== undefined &&
            req.params.overrideAmount !== null
              ? parseDecimalToMinor(
                  String(req.params.overrideAmount),
                  (req.params.currency === 'USD' ||
                  req.params.currency === 'EUR' ||
                  req.params.currency === 'TND'
                    ? req.params.currency
                    : billCurrency) as CurrencyCode
                )
              : undefined;
          const paidTx = await markBillPaid({
            repo,
            notifications: deps.notifications,
            billId,
            overrideAmountMinor,
            occurredLocalDate: formatDateLocal(),
            generateId: () => deterministicTxId,
          });
          await deps.onMutated?.();
          return {
            requestId: req.requestId,
            commandId: req.commandId,
            ok: true,
            data: { status: 'committed', transactionId: paidTx.transaction.id },
          };
        }

        throw new Error(`Unsupported operation "${op}". Expected create_project or pay_bill.`);
      }

      case 'update_or_delete_entry': {
        const op = String(req.params.operation ?? '');
        const transactionId = String(req.params.transactionId ?? '').trim();
        if (!transactionId) throw new Error('transactionId is required.');

        if (op === 'delete') {
          await deleteTransactionById({
            repo,
            mediaStore: deps.mediaStore,
            notifications: deps.notifications,
            transactionId,
          });
          await deps.onMutated?.();
          return {
            requestId: req.requestId,
            ok: true,
            data: { status: 'deleted', transactionId },
          };
        }

        if (op === 'edit') {
          const existing = await repo.getTransactionById(transactionId);
          if (!existing) throw new Error(`Transaction ${transactionId} not found.`);
          const patch: Parameters<typeof editTransaction>[0]['patch'] = {};
          if (typeof req.params.note === 'string') {
            patch.note = req.params.note.trim();
          }
          if (typeof req.params.sourceOrSupplier === 'string') {
            patch.supplierName = req.params.sourceOrSupplier.trim() || null;
          }
          if (typeof req.params.placeName === 'string') {
            patch.placeName = req.params.placeName.trim() || null;
          }
          if (req.params.amount !== undefined && req.params.amount !== null) {
            const minor = parseDecimalToMinor(
              String(req.params.amount),
              existing.originalCurrency
            );
            if (existing.transferGroupId) {
              patch.tndAmountMillimes = minor;
            } else {
              patch.originalAmountMinor = minor;
            }
          }
          await editTransaction({
            repo,
            notifications: deps.notifications,
            transactionId,
            patch,
          });
          await deps.onMutated?.();
          return {
            requestId: req.requestId,
            ok: true,
            data: { status: 'updated', transactionId },
          };
        }

        throw new Error(`Unsupported operation "${op}". Expected edit or delete.`);
      }

      default:
        return {
          requestId: req.requestId,
          ok: false,
          error: 'Unknown MCP action.',
        };
    }
  } catch (err) {
    return {
      requestId: req.requestId,
      commandId: req.commandId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
