import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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

export const FAIL_CLOSED_PERMISSIONS: McpPermissions = {
  readOverview: false,
  readAnalytics: false,
  readHistory: false,
  writeEntries: false,
  writeTransfers: false,
  manageEntities: false,
  destructiveOps: false,
};

export interface BridgePersistedConfig {
  agentKey: string;
  deviceKey: string;
  permissions: McpPermissions;
  permissionsEpoch: number;
  /** Optional permanent public base URL (e.g. Cloudflare Named Tunnel or Tailscale Funnel). */
  publicUrl?: string;
  /** Optional Cloudflare Named Tunnel token (passed via TUNNEL_TOKEN env, never CLI args). */
  tunnelToken?: string;
}

export interface QueuedCommand {
  requestId: string;
  commandId: string;
  action: 'add_entry' | 'transfer_funds' | 'manage_project_or_bill';
  requiredScope: McpPermissionKey;
  params: Record<string, unknown>;
  permissionsEpoch: number;
  enqueuedAtUtcMs: number;
}

export interface SnapshotAccount {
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

export interface SnapshotTransaction {
  id: string;
  accountSlug: string;
  entryType: string;
  tndAmount: number;
  originalAmount: number;
  originalCurrency: string;
  fxStatus: string;
  categorySlug: string | null;
  categoryLabel: string | null;
  sourceOrSupplier: string | null;
  placeName: string | null;
  note: string;
  occurredLocalDate: string;
  addedByAi?: boolean;
}

export interface SnapshotBill {
  id: string;
  title: string;
  accountSlug: string;
  amount: number;
  currency: string;
  cadence: string;
  reminderTimeLocal: string;
  paidThisCycle: boolean;
}

export interface SnapshotBreakdownItem {
  label: string;
  totalTnd: number;
  txCount: number;
  sharePct: number;
}

export interface SnapshotAnalyticsSummary {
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
  byCategory: SnapshotBreakdownItem[];
  bySupplier: SnapshotBreakdownItem[];
  byPlace: SnapshotBreakdownItem[];
  byIncomeSource: SnapshotBreakdownItem[];
}

export interface RamSnapshot {
  version: 1;
  syncedAt: string;
  permissions: McpPermissions;
  permissionsEpoch: number;
  overview: {
    mainBalanceTnd: number;
    combinedBalanceTnd: number;
    accounts: SnapshotAccount[];
    fxRates: Array<{ pair: string; rate: number; provider: string }>;
    recurringBills: SnapshotBill[];
  } | null;
  transactions: SnapshotTransaction[] | null;
  analyticsByPeriod: Partial<Record<'day' | 'week' | 'month', SnapshotAnalyticsSummary>> | null;
}

const MAX_QUEUE_SIZE = 100;
const MAX_COMMAND_AGE_MS = 24 * 60 * 60 * 1000;

export function timingSafeTokenEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class BridgeStateStore {
  private readonly configPath: string;
  public config: BridgePersistedConfig;
  /** RAM-only ledger snapshot — never written unencrypted to disk. */
  public snapshot: RamSnapshot | null = null;
  public queue: QueuedCommand[] = [];

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.configPath = path.join(dataDir, 'config.json');
    this.config = this.loadOrInitConfig();
  }

  private loadOrInitConfig(): BridgePersistedConfig {
    if (fs.existsSync(this.configPath)) {
      try {
        const raw = fs.readFileSync(this.configPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<BridgePersistedConfig>;
        if (parsed.agentKey && parsed.deviceKey) {
          return {
            agentKey: process.env.BD_MCP_AGENT_KEY || parsed.agentKey,
            deviceKey: process.env.BD_MCP_DEVICE_KEY || parsed.deviceKey,
            permissions: {
              ...FAIL_CLOSED_PERMISSIONS,
              ...(parsed.permissions ?? {}),
            },
            permissionsEpoch:
              typeof parsed.permissionsEpoch === 'number' ? parsed.permissionsEpoch : 1,
            ...(parsed.publicUrl ? { publicUrl: parsed.publicUrl } : {}),
            ...(parsed.tunnelToken ? { tunnelToken: parsed.tunnelToken } : {}),
          };
        }
      } catch {
        // regenerate below
      }
    }

    const fresh: BridgePersistedConfig = {
      agentKey:
        process.env.BD_MCP_AGENT_KEY ||
        `bd_agent_${crypto.randomBytes(32).toString('hex')}`,
      deviceKey:
        process.env.BD_MCP_DEVICE_KEY ||
        `bd_dev_${crypto.randomBytes(32).toString('hex')}`,
      permissions: { ...FAIL_CLOSED_PERMISSIONS },
      permissionsEpoch: 1,
    };
    this.persistConfig(fresh);
    return fresh;
  }

  private persistConfig(cfg: BridgePersistedConfig) {
    fs.writeFileSync(this.configPath, JSON.stringify(cfg, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      fs.chmodSync(this.configPath, 0o600);
    } catch {
      // ignore on platforms without chmod
    }
  }

  updatePermissionsFromDevice(permissions: McpPermissions, epoch: number) {
    const nextPerms: McpPermissions = {
      readOverview: Boolean(permissions.readOverview),
      readAnalytics: Boolean(permissions.readAnalytics),
      readHistory: Boolean(permissions.readHistory),
      writeEntries: Boolean(permissions.writeEntries),
      writeTransfers: Boolean(permissions.writeTransfers),
      manageEntities: Boolean(permissions.manageEntities),
      destructiveOps: Boolean(permissions.destructiveOps),
    };
    this.config = {
      ...this.config,
      permissions: nextPerms,
      permissionsEpoch: Math.max(1, epoch),
    };
    this.persistConfig(this.config);

    // Immediately scrub any revoked slices from RAM snapshot
    if (this.snapshot) {
      this.snapshot = {
        ...this.snapshot,
        permissions: nextPerms,
        permissionsEpoch: this.config.permissionsEpoch,
        overview: nextPerms.readOverview ? this.snapshot.overview : null,
        transactions: nextPerms.readHistory ? this.snapshot.transactions : null,
        analyticsByPeriod: nextPerms.readAnalytics
          ? this.snapshot.analyticsByPeriod
          : null,
      };
    }

    // Drop queued commands whose scope was revoked or epoch no longer matches
    this.queue = this.queue.filter(
      (cmd) =>
        nextPerms[cmd.requiredScope] &&
        cmd.permissionsEpoch === this.config.permissionsEpoch
    );
  }

  updateSnapshot(snap: RamSnapshot) {
    this.updatePermissionsFromDevice(snap.permissions, snap.permissionsEpoch);
    this.snapshot = {
      ...snap,
      overview: this.config.permissions.readOverview ? snap.overview : null,
      transactions: this.config.permissions.readHistory
        ? (snap.transactions ?? []).slice(0, 500)
        : null,
      analyticsByPeriod: this.config.permissions.readAnalytics
        ? snap.analyticsByPeriod
        : null,
    };
  }

  enqueueCommand(cmd: Omit<QueuedCommand, 'requestId' | 'commandId' | 'permissionsEpoch' | 'enqueuedAtUtcMs'>): QueuedCommand {
    this.pruneExpiredQueue();
    if (this.queue.length >= MAX_QUEUE_SIZE) {
      throw new Error('Pending offline command queue is full (max 100). Open BD Tracker to sync.');
    }
    const id = crypto.randomUUID();
    const item: QueuedCommand = {
      ...cmd,
      requestId: id,
      commandId: id,
      permissionsEpoch: this.config.permissionsEpoch,
      enqueuedAtUtcMs: Date.now(),
    };
    this.queue.push(item);
    return item;
  }

  pruneExpiredQueue() {
    const now = Date.now();
    this.queue = this.queue.filter(
      (cmd) =>
        now - cmd.enqueuedAtUtcMs <= MAX_COMMAND_AGE_MS &&
        this.config.permissions[cmd.requiredScope] &&
        cmd.permissionsEpoch === this.config.permissionsEpoch
    );
  }

  ackCommands(commandIds: string[]) {
    const done = new Set(commandIds);
    this.queue = this.queue.filter((c) => !done.has(c.commandId));
  }
}

export function auditLog(event: {
  tool: string;
  scope: McpPermissionKey;
  mode: 'live' | 'cached' | 'queued' | 'denied' | 'error';
  ok: boolean;
  detail?: string;
}) {
  const ts = new Date().toISOString();
  const suffix = event.detail ? ` detail="${event.detail}"` : '';
  console.error(
    `[BD-MCP AUDIT] ${ts} tool=${event.tool} scope=${event.scope} mode=${event.mode} ok=${event.ok}${suffix}`
  );
}
