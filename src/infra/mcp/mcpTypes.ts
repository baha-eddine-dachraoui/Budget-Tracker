import type { CurrencyCode, EntryType } from '@domain/types';

export interface McpPermissions {
  readOverview: boolean;
  readAnalytics: boolean;
  readHistory: boolean;
  writeEntries: boolean;
  writeTransfers: boolean;
  manageEntities: boolean;
  destructiveOps: boolean;
}

export type McpPermissionKey = keyof McpPermissions;

export const DEFAULT_MCP_PERMISSIONS: McpPermissions = {
  readOverview: true,
  readAnalytics: true,
  readHistory: true,
  writeEntries: false,
  writeTransfers: false,
  manageEntities: false,
  destructiveOps: false,
};

export const FAIL_CLOSED_MCP_PERMISSIONS: McpPermissions = {
  readOverview: false,
  readAnalytics: false,
  readHistory: false,
  writeEntries: false,
  writeTransfers: false,
  manageEntities: false,
  destructiveOps: false,
};

export interface McpStoredConfig {
  enabled: boolean;
  bridgeUrl: string;
  deviceKey: string;
  permissions: McpPermissions;
  permissionsEpoch: number;
  lastSyncAt: string | null;
}

export type McpConnectionStatus =
  | 'disabled'
  | 'disconnected'
  | 'connecting'
  | 'connected';

export interface McpSnapshotAccount {
  id: string;
  kind: 'main' | 'project';
  name: string;
  slug: string;
  balanceTnd: number;
  totalFundedTnd: number;
  totalSpentTnd: number;
  budgetAlertPct: number | null;
  lowBalanceFloorTnd: number | null;
  archived: boolean;
}

export interface McpSnapshotTransaction {
  id: string;
  accountSlug: string;
  entryType: EntryType;
  tndAmount: number;
  originalAmount: number;
  originalCurrency: CurrencyCode;
  fxStatus: string;
  categorySlug: string | null;
  categoryLabel: string | null;
  sourceOrSupplier: string | null;
  placeName: string | null;
  note: string;
  occurredLocalDate: string;
  addedByAi?: boolean;
}

/**
 * Zero-migration check: all MCP-created entries (live & queued) carry the `mcp-` ID prefix.
 */
export function isAiAddedTransactionId(id: string): boolean {
  return id.startsWith('mcp-');
}

export interface McpSnapshotBill {
  id: string;
  title: string;
  accountSlug: string;
  amount: number;
  currency: CurrencyCode;
  cadence: 'weekly' | 'monthly' | 'yearly';
  reminderTimeLocal: string;
  paidThisCycle: boolean;
}

export interface McpSnapshotBreakdownItem {
  label: string;
  totalTnd: number;
  txCount: number;
  sharePct: number;
}

export interface McpAnalyticsSummary {
  scope: string;
  period: 'day' | 'week' | 'month';
  startLocalDate: string;
  endLocalDate: string;
  totalSpendTnd: number;
  totalInflowTnd: number;
  netCashflowTnd: number;
  netTransfersTnd: number;
  burnRateTndPerDay: number;
  elapsedDays: number;
  byCategory: McpSnapshotBreakdownItem[];
  bySupplier: McpSnapshotBreakdownItem[];
  byPlace: McpSnapshotBreakdownItem[];
  byIncomeSource: McpSnapshotBreakdownItem[];
}

export interface McpLedgerSnapshot {
  version: 1;
  syncedAt: string;
  permissions: McpPermissions;
  permissionsEpoch: number;
  overview: {
    mainBalanceTnd: number;
    combinedBalanceTnd: number;
    accounts: McpSnapshotAccount[];
    fxRates: Array<{ pair: string; rate: number; provider: string }>;
    recurringBills: McpSnapshotBill[];
  } | null;
  transactions: McpSnapshotTransaction[] | null;
  analyticsByPeriod: Partial<Record<'day' | 'week' | 'month', McpAnalyticsSummary>> | null;
}

export type McpRpcAction =
  | 'get_overview'
  | 'get_analytics'
  | 'list_transactions'
  | 'add_entry'
  | 'transfer_funds'
  | 'manage_project_or_bill'
  | 'update_or_delete_entry';

export interface McpRpcRequestPayload {
  requestId: string;
  commandId?: string;
  action: McpRpcAction;
  params: Record<string, unknown>;
  permissionsEpoch?: number;
  enqueuedAtUtcMs?: number;
}

export interface McpRpcResponsePayload {
  requestId: string;
  commandId?: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export const ACTION_REQUIRED_PERMISSION: Record<McpRpcAction, McpPermissionKey> = {
  get_overview: 'readOverview',
  get_analytics: 'readAnalytics',
  list_transactions: 'readHistory',
  add_entry: 'writeEntries',
  transfer_funds: 'writeTransfers',
  manage_project_or_bill: 'manageEntities',
  update_or_delete_entry: 'destructiveOps',
};
