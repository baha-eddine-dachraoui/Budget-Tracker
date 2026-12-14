import type { MediaStorePort, NotificationDriverPort } from '@domain/ports';
import type { SqliteLedgerRepository } from '@infra/db/ledgerRepository';
import {
  buildAllowlistedSnapshot,
  executeMcpRequest,
  type McpExecutionDeps,
} from '@infra/mcp/mcpExecutor';
import {
  DEFAULT_MCP_PERMISSIONS,
  isAiAddedTransactionId,
  type McpPermissions,
} from '@infra/mcp/mcpTypes';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

const noopNotifications: NotificationDriverPort = {
  syncRepeatingTriggers: async () => {},
  fireImmediateAlert: async () => {},
  scheduleDeferredThresholdAlert: async () => {},
  cancelDeferredThresholdAlert: async () => {},
  getPendingCount: async () => 0,
};

const noopMedia: MediaStorePort = {
  saveReceiptImage: async () => ({
    sha256: '',
    relativePath: '',
    byteSize: 0,
    absoluteUri: '',
  }),
  resolveReceiptUri: (p) => p,
  deleteReceiptIfUnreferenced: async () => {},
  verifyReceiptParity: async () => ({ missing: [], orphaned: [] }),
  garbageCollectOrphans: async () => 0,
};

describe('Scoped MCP device executor & snapshot privacy', () => {
  let closeDb: (() => void) | null = null;
  let repo: SqliteLedgerRepository;
  let perms: McpPermissions;
  let epoch: number;
  let seq: number;
  let deps: McpExecutionDeps;

  beforeEach(() => {
    const setup = createTestSqliteDriver();
    repo = setup.repo;
    closeDb = () => setup.rawDb.close();
    perms = { ...DEFAULT_MCP_PERMISSIONS };
    epoch = 1;
    seq = 0;
    deps = {
      getRepo: () => repo,
      notifications: noopNotifications,
      mediaStore: noopMedia,
      generateId: () => `test-id-${++seq}`,
      getPermissions: () => perms,
      getPermissionsEpoch: () => epoch,
    };
  });

  afterEach(() => {
    closeDb?.();
    closeDb = null;
  });

  it('fails closed on disabled write/destructive scopes and respects permission toggles', async () => {
    // Default permissions are Read-Only -> add_entry MUST be rejected
    const denied = await executeMcpRequest(
      {
        requestId: 'req-1',
        action: 'add_entry',
        params: { amount: '15.000', currency: 'TND', direction: 'expense', note: 'Coffee' },
      },
      deps
    );
    expect(denied.ok).toBe(false);
    expect(denied.error).toMatch(/Permission denied/i);

    // Enable writeEntries -> succeeds AND enforces crash-atomic commandId idempotency
    perms.writeEntries = true;
    const first = await executeMcpRequest(
      {
        requestId: 'req-2',
        commandId: 'cmd-abc',
        permissionsEpoch: 1,
        action: 'add_entry',
        params: {
          amount: '1500.000',
          currency: 'TND',
          direction: 'income',
          categorySlug: 'freelance',
          sourceOrSupplier: 'Upwork Client',
          note: 'Sprint milestone',
        },
      },
      deps
    );
    expect(first.ok).toBe(true);

    // Replay same commandId -> idempotent, zero duplicate write
    const replay = await executeMcpRequest(
      {
        requestId: 'req-3',
        commandId: 'cmd-abc',
        permissionsEpoch: 1,
        action: 'add_entry',
        params: {
          amount: '1500.000',
          currency: 'TND',
          direction: 'income',
          sourceOrSupplier: 'Upwork Client',
        },
      },
      deps
    );
    expect(replay.ok).toBe(true);
    expect((replay.data as { status: string }).status).toBe('already_applied');

    const txs = await repo.listTransactions({ limit: 20 });
    expect(txs).toHaveLength(1);
    expect(txs[0]?.supplierName).toBe('Upwork Client');
  });

  it('rejects stale queued commands when permissionsEpoch changes and rejects ambiguous chatText', async () => {
    perms.writeEntries = true;
    epoch = 2;

    const stale = await executeMcpRequest(
      {
        requestId: 'req-stale',
        commandId: 'cmd-old',
        permissionsEpoch: 1,
        action: 'add_entry',
        params: { amount: '10', currency: 'TND', direction: 'expense', note: 'Old' },
      },
      deps
    );
    expect(stale.ok).toBe(false);
    expect(stale.error).toMatch(/Stale queued command/i);

    // Ambiguous 1500 without currency (millimes vs dinars) MUST fail closed
    const ambig = await executeMcpRequest(
      {
        requestId: 'req-ambig',
        action: 'add_entry',
        params: { chatText: '1500 kaskrout' },
      },
      deps
    );
    expect(ambig.ok).toBe(false);
    expect(ambig.error).toMatch(/Ambiguous/i);
  });

  it('scrubs revoked slices from allowlisted snapshot and includes Income Streams', async () => {
    perms.writeEntries = true;
    await executeMcpRequest(
      {
        requestId: 'req-inc',
        action: 'add_entry',
        params: {
          amount: '2500',
          currency: 'TND',
          direction: 'income',
          categorySlug: 'salary',
          sourceOrSupplier: 'Sicca Labs',
          note: 'Monthly salary',
        },
      },
      deps
    );

    perms.readHistory = false;
    const snap = await buildAllowlistedSnapshot(deps);
    expect(snap.transactions).toBeNull();
    expect(snap.overview?.mainBalanceTnd).toBe(2500);
    expect(snap.analyticsByPeriod?.month?.byIncomeSource[0]?.label).toBe('Sicca Labs');
  });

  it('supports unlimited paginated history (>50 entries) and tags all live MCP writes with mcp- AI prefix', async () => {
    perms.writeEntries = true;
    perms.readHistory = true;

    // Insert 65 entries via live MCP (no commandId) — all should carry mcp- prefix
    for (let i = 1; i <= 65; i++) {
      const res = await executeMcpRequest(
        {
          requestId: `req-bulk-${i}`,
          action: 'add_entry',
          params: {
            amount: `${i}.000`,
            currency: 'TND',
            direction: 'expense',
            note: `Bulk item ${i}`,
          },
        },
        deps
      );
      expect(res.ok).toBe(true);
      const txId = (res.data as { transactionId: string }).transactionId;
      expect(isAiAddedTransactionId(txId)).toBe(true);
    }

    // Read page 1 (limit 60, offset 0) -> proves >50 cap is removed
    const page1 = await executeMcpRequest(
      {
        requestId: 'req-p1',
        action: 'list_transactions',
        params: { limit: 60, offset: 0 },
      },
      deps
    );
    expect(page1.ok).toBe(true);
    const p1 = page1.data as {
      totalMatched: number;
      hasMore: boolean;
      transactions: Array<{ id: string; addedByAi?: boolean }>;
    };
    expect(p1.totalMatched).toBe(65);
    expect(p1.transactions).toHaveLength(60);
    expect(p1.hasMore).toBe(true);
    expect(p1.transactions[0]?.addedByAi).toBe(true);

    // Read page 2 (offset 60) -> remaining 5 items
    const page2 = await executeMcpRequest(
      {
        requestId: 'req-p2',
        action: 'list_transactions',
        params: { limit: 60, offset: 60 },
      },
      deps
    );
    expect(page2.ok).toBe(true);
    const p2 = page2.data as {
      totalMatched: number;
      hasMore: boolean;
      transactions: Array<{ id: string }>;
    };
    expect(p2.totalMatched).toBe(65);
    expect(p2.transactions).toHaveLength(5);
    expect(p2.hasMore).toBe(false);
  });
});
