import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  renderAnalyticsMarkdown,
  renderOverviewMarkdown,
  renderTransactionsMarkdown,
} from './markdown.js';
import {
  auditLog,
  type BridgeStateStore,
  type McpPermissionKey,
  type SnapshotAnalyticsSummary,
  type SnapshotTransaction,
} from './state.js';

export interface DeviceRpcBridge {
  isConnected: () => boolean;
  sendRpc: (
    action: string,
    params: Record<string, unknown>,
    timeoutMs?: number
  ) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
}

function mdText(text: string, isError = false) {
  return {
    content: [{ type: 'text' as const, text }],
    ...(isError ? { isError: true } : {}),
  };
}

function assertScope(
  store: BridgeStateStore,
  tool: string,
  scope: McpPermissionKey
): string | null {
  if (!store.config.permissions[scope]) {
    auditLog({ tool, scope, mode: 'denied', ok: false, detail: 'scope disabled' });
    return `Permission denied: \`${scope}\` is disabled in BD Tracker Settings → AI Agent (MCP). Enable it on your phone to allow this action.`;
  }
  return null;
}

export function registerBdTrackerTools(
  server: McpServer,
  store: BridgeStateStore,
  bridge: DeviceRpcBridge
) {
  // 1. bd_get_overview
  server.tool(
    'bd_get_overview',
    'Get current Main Money balance, combined balance, all @project budgets, recurring bills (with IDs), FX rates, and active MCP permissions. Use whenever the user asks about balances, projects, or upcoming bills.',
    {},
    async () => {
      const denied = assertScope(store, 'bd_get_overview', 'readOverview');
      if (denied) return mdText(denied, true);

      if (bridge.isConnected()) {
        const res = await bridge.sendRpc('get_overview', {});
        if (res.ok && res.data && typeof res.data === 'object') {
          const d = res.data as {
            syncedAt: string;
            overview: NonNullable<typeof store.snapshot>['overview'];
            permissions: typeof store.config.permissions;
          };
          if (d.overview) {
            auditLog({ tool: 'bd_get_overview', scope: 'readOverview', mode: 'live', ok: true });
            return mdText(
              renderOverviewMarkdown({
                source: 'live_device',
                syncedAt: d.syncedAt,
                overview: d.overview,
                permissions: d.permissions,
                pendingQueueCount: store.queue.length,
              })
            );
          }
        }
      }

      if (store.snapshot?.overview) {
        auditLog({ tool: 'bd_get_overview', scope: 'readOverview', mode: 'cached', ok: true });
        return mdText(
          renderOverviewMarkdown({
            source: 'cached_snapshot',
            syncedAt: store.snapshot.syncedAt,
            overview: store.snapshot.overview,
            permissions: store.config.permissions,
            pendingQueueCount: store.queue.length,
          })
        );
      }

      return mdText(
        'BD Tracker is currently offline and has not synced a snapshot yet. Open BD Tracker on your phone while MCP is enabled to sync.',
        true
      );
    }
  );

  // 2. bd_get_analytics
  server.tool(
    'bd_get_analytics',
    'Get spending, income streams/sources, net cashflow, daily burn rate, and top categories/suppliers/places for a period (day, week, month) and account scope (combined, main, or @project). Use when analyzing spending or income streams.',
    {
      scope: z
        .string()
        .default('combined')
        .describe('Account scope: "combined", "main", or "@project_slug".'),
      period: z
        .enum(['day', 'week', 'month'])
        .default('month')
        .describe('Time window: "day", "week", or "month".'),
    },
    async ({ scope, period }) => {
      const denied = assertScope(store, 'bd_get_analytics', 'readAnalytics');
      if (denied) return mdText(denied, true);

      if (bridge.isConnected()) {
        const res = await bridge.sendRpc('get_analytics', { scope, period });
        if (res.ok && res.data && typeof res.data === 'object') {
          const d = res.data as { summary: SnapshotAnalyticsSummary };
          auditLog({ tool: 'bd_get_analytics', scope: 'readAnalytics', mode: 'live', ok: true });
          return mdText(
            renderAnalyticsMarkdown({
              source: 'live_device',
              summary: d.summary,
            })
          );
        }
        return mdText(`Error fetching live analytics: ${res.error ?? 'Unknown error'}`, true);
      }

      const cached = store.snapshot?.analyticsByPeriod?.[period];
      if (cached && scope === 'combined') {
        auditLog({ tool: 'bd_get_analytics', scope: 'readAnalytics', mode: 'cached', ok: true });
        return mdText(
          renderAnalyticsMarkdown({
            source: 'cached_snapshot',
            syncedAt: store.snapshot?.syncedAt,
            summary: cached,
          })
        );
      }

      return mdText(
        'Phone is offline. Cached analytics are available for scope="combined" after first sync; open BD Tracker on your phone for per-project analytics.',
        true
      );
    }
  );

  // 3. bd_list_transactions
  server.tool(
    'bd_list_transactions',
    'Read full ledger transaction history with pagination (offset + limit up to 200 per page), optional date range (startDate/endDate YYYY-MM-DD), accountSlug, type (all/expense/income/transfer), and search query. Returns totalMatched, hasMore, transaction IDs, and whether each entry was added by AI.',
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .default(50)
        .describe('Entries per page (1-200, default 50). Use offset to read entire history.'),
      offset: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe('Pagination offset (default 0).'),
      startDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('Optional inclusive start date (YYYY-MM-DD).'),
      endDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('Optional inclusive end date (YYYY-MM-DD).'),
      type: z.enum(['all', 'expense', 'income', 'transfer']).default('all'),
      accountSlug: z.string().optional().describe('Optional account handle such as "main" or "4youth".'),
      query: z.string().optional().describe('Optional text filter on note, supplier, or income source.'),
    },
    async ({ limit, offset, startDate, endDate, type, accountSlug, query }) => {
      const denied = assertScope(store, 'bd_list_transactions', 'readHistory');
      if (denied) return mdText(denied, true);

      if (bridge.isConnected()) {
        const res = await bridge.sendRpc('list_transactions', {
          limit,
          offset,
          startDate,
          endDate,
          type,
          accountSlug,
          query,
        });
        if (res.ok && res.data && typeof res.data === 'object') {
          const d = res.data as {
            transactions: SnapshotTransaction[];
            totalMatched?: number;
            offset?: number;
            hasMore?: boolean;
          };
          auditLog({ tool: 'bd_list_transactions', scope: 'readHistory', mode: 'live', ok: true });
          return mdText(
            renderTransactionsMarkdown({
              source: 'live_device',
              transactions: d.transactions,
              totalMatched: d.totalMatched ?? d.transactions.length,
              offset: d.offset ?? offset,
              hasMore: d.hasMore ?? false,
            })
          );
        }
      }

      if (store.snapshot?.transactions) {
        const slugClean = accountSlug?.replace(/^@/, '').toLowerCase() ?? '';
        const q = query?.trim().toLowerCase() ?? '';
        const filteredAll = store.snapshot.transactions.filter((tx) => {
          if (slugClean && tx.accountSlug.toLowerCase() !== slugClean) return false;
          if (startDate && tx.occurredLocalDate < startDate) return false;
          if (endDate && tx.occurredLocalDate > endDate) return false;
          if (type === 'expense' && tx.entryType !== 'expense') return false;
          if (
            type === 'income' &&
            tx.entryType !== 'income' &&
            tx.entryType !== 'opening_balance'
          ) {
            return false;
          }
          if (
            type === 'transfer' &&
            tx.entryType !== 'transfer_in' &&
            tx.entryType !== 'transfer_out'
          ) {
            return false;
          }
          if (q) {
            const hay = `${tx.note} ${tx.sourceOrSupplier ?? ''} ${tx.placeName ?? ''} ${tx.accountSlug}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        const page = filteredAll.slice(offset, offset + limit);
        const hasMore = offset + page.length < filteredAll.length;
        auditLog({ tool: 'bd_list_transactions', scope: 'readHistory', mode: 'cached', ok: true });
        return mdText(
          renderTransactionsMarkdown({
            source: 'cached_snapshot',
            syncedAt: store.snapshot.syncedAt,
            transactions: page,
            totalMatched: filteredAll.length,
            offset,
            hasMore,
          })
        );
      }

      return mdText('Phone is offline and no cached transaction history is available yet.', true);
    }
  );

  // 4. bd_add_entry
  server.tool(
    'bd_add_entry',
    'Add a new expense or income entry to BD Tracker. Provide structured fields (amount, currency, direction, accountSlug, categorySlug, sourceOrSupplier, note) OR a clear chatText string (e.g. "12 tnd coffee" or "2500 tnd freelance client"). Executes live when connected or queues cleanly if phone is asleep.',
    {
      chatText: z
        .string()
        .max(200)
        .optional()
        .describe('Optional natural-language entry with explicit currency (e.g. "15 tnd lunch @main").'),
      amount: z
        .union([z.number().positive(), z.string().min(1)])
        .optional()
        .describe('Positive amount in major units (e.g. "45.500" for TND or "20" for USD).'),
      currency: z.enum(['TND', 'USD', 'EUR']).default('TND'),
      direction: z.enum(['expense', 'income']).default('expense'),
      accountSlug: z.string().default('main').describe('"main" or a project handle like "4youth".'),
      categorySlug: z
        .string()
        .optional()
        .describe('Optional category slug: food, tech, transport, bills, shopping, health, salary, freelance, client, gift_refund, income, other.'),
      sourceOrSupplier: z
        .string()
        .max(100)
        .optional()
        .describe('For expenses: merchant/supplier. For income: payer/income stream source.'),
      placeName: z.string().max(100).optional().describe('Optional location (expenses only).'),
      note: z.string().max(240).optional().describe('Description or details of where money came from / went.'),
    },
    async (args) => {
      const denied = assertScope(store, 'bd_add_entry', 'writeEntries');
      if (denied) return mdText(denied, true);

      if (!args.chatText && (args.amount === undefined || args.amount === '')) {
        return mdText('Provide either `chatText` or a positive `amount`.', true);
      }

      const params = { ...args };
      if (bridge.isConnected()) {
        const res = await bridge.sendRpc('add_entry', params);
        if (res.ok && res.data && typeof res.data === 'object') {
          const d = res.data as { transactionId: string; tndAmount?: number; note?: string };
          auditLog({ tool: 'bd_add_entry', scope: 'writeEntries', mode: 'live', ok: true });
          return mdText(
            `Entry committed live on BD Tracker.\n- **Transaction ID**: \`${d.transactionId}\`\n- **Amount**: ${d.tndAmount !== undefined ? `${d.tndAmount.toFixed(3)} TND` : 'Recorded'}\n- **Note**: ${d.note ?? args.note ?? args.chatText ?? '—'}`
          );
        }
        auditLog({ tool: 'bd_add_entry', scope: 'writeEntries', mode: 'error', ok: false, detail: res.error });
        return mdText(`Failed to add entry: ${res.error ?? 'Unknown error'}`, true);
      }

      try {
        const queued = store.enqueueCommand({
          action: 'add_entry',
          requiredScope: 'writeEntries',
          params,
        });
        auditLog({ tool: 'bd_add_entry', scope: 'writeEntries', mode: 'queued', ok: true });
        return mdText(
          `Phone is currently asleep/offline. Entry queued safely (\`${queued.commandId}\`) and will commit automatically the moment you open BD Tracker.`
        );
      } catch (err) {
        return mdText(err instanceof Error ? err.message : String(err), true);
      }
    }
  );

  // 5. bd_transfer_funds
  server.tool(
    'bd_transfer_funds',
    'Transfer TND between Main Money ("main") and a project handle (e.g. "4youth"). Strictly supports main <-> project transfers.',
    {
      fromAccountSlug: z.string().min(1).describe('"main" or project slug'),
      toAccountSlug: z.string().min(1).describe('project slug or "main"'),
      amountTnd: z.union([z.number().positive(), z.string().min(1)]),
      note: z.string().max(200).optional(),
    },
    async (args) => {
      const denied = assertScope(store, 'bd_transfer_funds', 'writeTransfers');
      if (denied) return mdText(denied, true);

      const fromClean = args.fromAccountSlug.replace(/^@/, '').toLowerCase();
      const toClean = args.toAccountSlug.replace(/^@/, '').toLowerCase();
      if (fromClean === toClean) {
        return mdText('Source and destination accounts must be different.', true);
      }
      if (fromClean !== 'main' && toClean !== 'main') {
        return mdText('Transfers must be between "main" and a project account (not project-to-project).', true);
      }

      const params = { ...args, fromAccountSlug: fromClean, toAccountSlug: toClean };
      if (bridge.isConnected()) {
        const res = await bridge.sendRpc('transfer_funds', params);
        if (res.ok) {
          auditLog({ tool: 'bd_transfer_funds', scope: 'writeTransfers', mode: 'live', ok: true });
          return mdText(
            `Transfer committed live: **${args.amountTnd} TND** from \`@${fromClean}\` → \`@${toClean}\`.`
          );
        }
        return mdText(`Transfer failed: ${res.error ?? 'Unknown error'}`, true);
      }

      const queued = store.enqueueCommand({
        action: 'transfer_funds',
        requiredScope: 'writeTransfers',
        params,
      });
      auditLog({ tool: 'bd_transfer_funds', scope: 'writeTransfers', mode: 'queued', ok: true });
      return mdText(
        `Phone is offline. Transfer queued (\`${queued.commandId}\`): ${args.amountTnd} TND \`@${fromClean}\` → \`@${toClean}\`. Will commit when BD Tracker opens.`
      );
    }
  );

  // 6. bd_manage_projects_and_bills
  server.tool(
    'bd_manage_projects_and_bills',
    'Create a new dedicated project budget (operation="create_project") or mark a recurring bill paid for the current cycle (operation="pay_bill" with billId from bd_get_overview).',
    {
      operation: z.enum(['create_project', 'pay_bill']),
      name: z.string().max(80).optional().describe('Project display name (for create_project).'),
      slug: z.string().max(40).optional().describe('Project @handle slug (for create_project).'),
      budgetAlertPct: z.number().int().min(1).max(100).optional(),
      lowBalanceFloorTnd: z.union([z.number().nonnegative(), z.string()]).optional(),
      billId: z.string().optional().describe('Recurring bill ID from bd_get_overview (for pay_bill).'),
      overrideAmount: z.union([z.number().positive(), z.string()]).optional(),
      currency: z.enum(['TND', 'USD', 'EUR']).optional(),
    },
    async (args) => {
      const denied = assertScope(store, 'bd_manage_projects_and_bills', 'manageEntities');
      if (denied) return mdText(denied, true);

      if (args.operation === 'create_project' && !args.name?.trim()) {
        return mdText('`name` is required when operation="create_project".', true);
      }
      if (args.operation === 'pay_bill' && !args.billId?.trim()) {
        return mdText('`billId` is required when operation="pay_bill".', true);
      }

      const params = { ...args };
      if (bridge.isConnected()) {
        const res = await bridge.sendRpc('manage_project_or_bill', params);
        if (res.ok) {
          auditLog({ tool: 'bd_manage_projects_and_bills', scope: 'manageEntities', mode: 'live', ok: true });
          return mdText(
            args.operation === 'create_project'
              ? `Project **${args.name}** created live on BD Tracker.`
              : `Recurring bill \`${args.billId}\` marked paid live on BD Tracker.`
          );
        }
        return mdText(`Operation failed: ${res.error ?? 'Unknown error'}`, true);
      }

      const queued = store.enqueueCommand({
        action: 'manage_project_or_bill',
        requiredScope: 'manageEntities',
        params,
      });
      auditLog({ tool: 'bd_manage_projects_and_bills', scope: 'manageEntities', mode: 'queued', ok: true });
      return mdText(
        `Phone is offline. Operation \`${args.operation}\` queued (\`${queued.commandId}\`) and will execute when BD Tracker opens.`
      );
    }
  );

  // 7. bd_update_or_delete_entry (LIVE-ONLY, destructiveOps required)
  server.tool(
    'bd_update_or_delete_entry',
    'Edit or permanently delete an existing transaction by transactionId (from bd_list_transactions). Requires "Edit & Delete Entries" permission enabled on the phone AND an active live connection (never queued offline). Note: editing/deleting a transfer leg applies to both paired transfer legs.',
    {
      operation: z.enum(['edit', 'delete']),
      transactionId: z.string().min(1),
      amount: z.union([z.number().positive(), z.string()]).optional(),
      note: z.string().max(240).optional(),
      sourceOrSupplier: z.string().max(100).optional(),
      placeName: z.string().max(100).optional(),
    },
    async (args) => {
      const denied = assertScope(store, 'bd_update_or_delete_entry', 'destructiveOps');
      if (denied) return mdText(denied, true);

      if (!bridge.isConnected()) {
        auditLog({
          tool: 'bd_update_or_delete_entry',
          scope: 'destructiveOps',
          mode: 'denied',
          ok: false,
          detail: 'device offline (live-only)',
        });
        return mdText(
          'Phone is offline. Editing or deleting existing transactions requires BD Tracker to be open and connected live.',
          true
        );
      }

      const res = await bridge.sendRpc('update_or_delete_entry', { ...args });
      if (res.ok) {
        auditLog({ tool: 'bd_update_or_delete_entry', scope: 'destructiveOps', mode: 'live', ok: true });
        return mdText(
          args.operation === 'delete'
            ? `Transaction \`${args.transactionId}\` permanently deleted on BD Tracker.`
            : `Transaction \`${args.transactionId}\` updated live on BD Tracker.`
        );
      }
      return mdText(`Operation failed: ${res.error ?? 'Unknown error'}`, true);
    }
  );
}
