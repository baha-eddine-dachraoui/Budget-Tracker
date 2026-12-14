import { validateTransactionInvariants } from '@domain/ledger';
import type { LedgerRepositoryPort } from '@domain/ports';
import type {
  Account,
  AccountWithBalance,
  AnalyticsRollupRow,
  AppSettings,
  Attachment,
  Category,
  FxRateEntry,
  RecurringBill,
  Transaction,
} from '@domain/types';
import { DEFAULT_APP_SETTINGS } from './seed';

/**
 * Minimal synchronous SQLite driver interface implemented identically by
 * expo-sqlite (production) and better-sqlite3 (Vitest/fast-check tests).
 */
export interface SqliteDriver {
  run(sql: string, params?: Array<string | number | null>): void;
  get<T>(sql: string, params?: Array<string | number | null>): T | null;
  all<T>(sql: string, params?: Array<string | number | null>): T[];
  transaction<T>(fn: () => T): T;
}

export function bigIntToSafeNumber(value: bigint): number {
  const num = Number(value);
  if (!Number.isSafeInteger(num)) {
    throw new RangeError(
      `Integer minor-unit value ${value.toString()} exceeds JavaScript MAX_SAFE_INTEGER.`
    );
  }
  return num;
}

export function numberToBigInt(value: number | bigint | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Unsafe SQLite integer value encountered: ${String(value)}`);
  }
  return BigInt(value);
}

interface AccountRow {
  id: string;
  kind: 'main' | 'project';
  name: string;
  slug: string;
  low_balance_floor_millimes: number | null;
  budget_alert_pct: number | null;
  floor_alert_armed: number;
  budget_alert_armed: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TransactionRow {
  id: string;
  account_id: string;
  entry_type: Transaction['entryType'];
  transfer_group_id: string | null;
  original_amount_minor: number;
  original_currency: Transaction['originalCurrency'];
  currency_exponent: Transaction['currencyExponent'];
  tnd_amount_millimes: number;
  fx_status: Transaction['fxStatus'];
  fx_rate_micros: number | null;
  fx_provider: string | null;
  fx_rate_at: string | null;
  category_id: string | null;
  place_name: string | null;
  supplier_name: string | null;
  note: string;
  capture_source: Transaction['captureSource'];
  raw_input_text: string;
  occurred_at_utc_ms: number;
  occurred_local_date: string;
  created_at: string;
  updated_at: string;
}

interface AttachmentRow {
  id: string;
  transaction_id: string;
  sha256: string;
  relative_path: string;
  mime_type: string;
  byte_size: number;
  ocr_raw_json: string;
  created_at: string;
}

interface CategoryRow {
  id: string;
  slug: string;
  custom_label: string | null;
  icon_key: string;
  kind: Category['kind'];
  is_default: number;
}

interface FxRateRow {
  pair: 'USD_TND' | 'EUR_TND';
  rate_micros: number;
  provider: string;
  fetched_at: string;
}

interface RecurringBillRow {
  id: string;
  title: string;
  account_id: string;
  category_id: string | null;
  amount_minor: number;
  currency: RecurringBill['currency'];
  cadence: RecurringBill['cadence'];
  weekday: number | null;
  day_of_month: number | null;
  month_of_year: number | null;
  reminder_time_local: string;
  enabled: number;
  last_paid_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapAccount(row: AccountRow): Account {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    slug: row.slug,
    lowBalanceFloorMillimes:
      row.low_balance_floor_millimes === null
        ? null
        : numberToBigInt(row.low_balance_floor_millimes),
    budgetAlertPct: row.budget_alert_pct,
    floorAlertArmed: row.floor_alert_armed === 1,
    budgetAlertArmed: row.budget_alert_armed === 1,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    entryType: row.entry_type,
    transferGroupId: row.transfer_group_id,
    originalAmountMinor: numberToBigInt(row.original_amount_minor),
    originalCurrency: row.original_currency,
    currencyExponent: row.currency_exponent,
    tndAmountMillimes: numberToBigInt(row.tnd_amount_millimes),
    fxStatus: row.fx_status,
    fxRateMicros:
      row.fx_rate_micros === null ? null : numberToBigInt(row.fx_rate_micros),
    fxProvider: row.fx_provider,
    fxRateAt: row.fx_rate_at,
    categoryId: row.category_id,
    placeName: row.place_name,
    supplierName: row.supplier_name,
    note: row.note,
    captureSource: row.capture_source,
    rawInputText: row.raw_input_text,
    occurredAtUtcMs: row.occurred_at_utc_ms,
    occurredLocalDate: row.occurred_local_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    transactionId: row.transaction_id,
    sha256: row.sha256,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    ocrRawJson: row.ocr_raw_json,
    createdAt: row.created_at,
  };
}

function mapRecurringBill(row: RecurringBillRow): RecurringBill {
  return {
    id: row.id,
    title: row.title,
    accountId: row.account_id,
    categoryId: row.category_id,
    amountMinor: numberToBigInt(row.amount_minor),
    currency: row.currency,
    cadence: row.cadence,
    weekday: row.weekday,
    dayOfMonth: row.day_of_month,
    monthOfYear: row.month_of_year,
    reminderTimeLocal: row.reminder_time_local,
    enabled: row.enabled === 1,
    lastPaidAt: row.last_paid_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteLedgerRepository implements LedgerRepositoryPort {
  constructor(private readonly db: SqliteDriver) {}

  async listAccountsWithBalances(includeArchived = false): Promise<AccountWithBalance[]> {
    const whereClause = includeArchived ? '' : 'WHERE a.archived_at IS NULL';
    const rows = this.db.all<
      AccountRow & {
        balance_millimes: number;
        total_funded_millimes: number;
        total_spent_millimes: number;
        provisional_count: number;
      }
    >(
      `SELECT
        a.*,
        COALESCE(SUM(CASE
          WHEN t.entry_type IN ('opening_balance', 'income', 'transfer_in') THEN t.tnd_amount_millimes
          WHEN t.entry_type IN ('expense', 'transfer_out') THEN -t.tnd_amount_millimes
          ELSE 0
        END), 0) AS balance_millimes,
        COALESCE(SUM(CASE
          WHEN t.entry_type IN ('opening_balance', 'income', 'transfer_in') THEN t.tnd_amount_millimes
          WHEN t.entry_type = 'transfer_out' THEN -t.tnd_amount_millimes
          ELSE 0
        END), 0) AS total_funded_millimes,
        COALESCE(SUM(CASE
          WHEN t.entry_type = 'expense' THEN t.tnd_amount_millimes
          ELSE 0
        END), 0) AS total_spent_millimes,
        COALESCE(SUM(CASE
          WHEN t.fx_status = 'provisional' THEN 1
          ELSE 0
        END), 0) AS provisional_count
      FROM accounts a
      LEFT JOIN transactions t ON t.account_id = a.id
      ${whereClause}
      GROUP BY a.id
      ORDER BY CASE WHEN a.kind = 'main' THEN 0 ELSE 1 END, a.created_at ASC`
    );

    return rows.map((r) => ({
      ...mapAccount(r),
      balanceMillimes: numberToBigInt(r.balance_millimes),
      totalFundedMillimes: numberToBigInt(r.total_funded_millimes),
      totalSpentMillimes: numberToBigInt(r.total_spent_millimes),
      provisionalCount: r.provisional_count ?? 0,
    }));
  }

  async getAccountById(id: string): Promise<Account | null> {
    const row = this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id]);
    return row ? mapAccount(row) : null;
  }

  async getMainAccount(): Promise<Account> {
    const row = this.db.get<AccountRow>("SELECT * FROM accounts WHERE kind = 'main' LIMIT 1");
    if (!row) {
      throw new Error('Main Money account not found in database.');
    }
    return mapAccount(row);
  }

  async createProjectAccount(input: {
    id: string;
    name: string;
    slug: string;
    lowBalanceFloorMillimes: bigint | null;
    budgetAlertPct: number | null;
    nowIso: string;
  }): Promise<Account> {
    this.db.run(
      `INSERT INTO accounts (
        id, kind, name, slug, low_balance_floor_millimes, budget_alert_pct,
        floor_alert_armed, budget_alert_armed, archived_at, created_at, updated_at
      ) VALUES (?, 'project', ?, ?, ?, ?, 1, 1, NULL, ?, ?)`,
      [
        input.id,
        input.name.trim(),
        input.slug,
        input.lowBalanceFloorMillimes === null
          ? null
          : bigIntToSafeNumber(input.lowBalanceFloorMillimes),
        input.budgetAlertPct,
        input.nowIso,
        input.nowIso,
      ]
    );
    const created = await this.getAccountById(input.id);
    if (!created) throw new Error('Failed to load newly created project account.');
    return created;
  }

  async updateAccount(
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
  ): Promise<Account> {
    const existing = await this.getAccountById(id);
    if (!existing) throw new Error(`Account ${id} not found.`);
    if (existing.kind === 'main' && patch.archivedAt) {
      throw new Error('Main Money account cannot be archived.');
    }

    const nextName = patch.name ?? existing.name;
    const nextSlug = patch.slug ?? existing.slug;
    const nextFloor =
      patch.lowBalanceFloorMillimes !== undefined
        ? patch.lowBalanceFloorMillimes
        : existing.lowBalanceFloorMillimes;
    const nextBudgetPct =
      patch.budgetAlertPct !== undefined
        ? patch.budgetAlertPct
        : existing.budgetAlertPct;
    const nextFloorArmed =
      patch.floorAlertArmed !== undefined
        ? patch.floorAlertArmed
        : existing.floorAlertArmed;
    const nextBudgetArmed =
      patch.budgetAlertArmed !== undefined
        ? patch.budgetAlertArmed
        : existing.budgetAlertArmed;
    const nextArchivedAt =
      patch.archivedAt !== undefined ? patch.archivedAt : existing.archivedAt;
    const nextUpdatedAt = patch.updatedAt ?? new Date().toISOString();

    this.db.run(
      `UPDATE accounts SET
        name = ?, slug = ?, low_balance_floor_millimes = ?, budget_alert_pct = ?,
        floor_alert_armed = ?, budget_alert_armed = ?, archived_at = ?, updated_at = ?
      WHERE id = ?`,
      [
        nextName,
        nextSlug,
        nextFloor === null ? null : bigIntToSafeNumber(nextFloor),
        nextBudgetPct,
        nextFloorArmed ? 1 : 0,
        nextBudgetArmed ? 1 : 0,
        nextArchivedAt,
        nextUpdatedAt,
        id,
      ]
    );

    const updated = await this.getAccountById(id);
    if (!updated) throw new Error(`Account ${id} disappeared after update.`);
    return updated;
  }

  private insertTxRaw(tx: Transaction): void {
    validateTransactionInvariants(tx);
    this.db.run(
      `INSERT INTO transactions (
        id, account_id, entry_type, transfer_group_id,
        original_amount_minor, original_currency, currency_exponent,
        tnd_amount_millimes, fx_status, fx_rate_micros, fx_provider, fx_rate_at,
        category_id, place_name, supplier_name, note,
        capture_source, raw_input_text, occurred_at_utc_ms, occurred_local_date,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        tx.accountId,
        tx.entryType,
        tx.transferGroupId,
        bigIntToSafeNumber(tx.originalAmountMinor),
        tx.originalCurrency,
        tx.currencyExponent,
        bigIntToSafeNumber(tx.tndAmountMillimes),
        tx.fxStatus,
        tx.fxRateMicros === null ? null : bigIntToSafeNumber(tx.fxRateMicros),
        tx.fxProvider,
        tx.fxRateAt,
        tx.categoryId,
        tx.placeName,
        tx.supplierName,
        tx.note,
        tx.captureSource,
        tx.rawInputText,
        tx.occurredAtUtcMs,
        tx.occurredLocalDate,
        tx.createdAt,
        tx.updatedAt,
      ]
    );
  }

  async insertTransaction(tx: Transaction, attachment?: Attachment | null): Promise<void> {
    const account = await this.getAccountById(tx.accountId);
    if (!account) throw new Error(`Account ${tx.accountId} not found.`);
    if (account.archivedAt !== null) {
      throw new Error(`Account ${account.name} is archived and cannot accept new transactions.`);
    }

    this.db.transaction(() => {
      this.insertTxRaw(tx);
      if (attachment) {
        this.db.run(
          `INSERT INTO attachments (
            id, transaction_id, sha256, relative_path, mime_type, byte_size, ocr_raw_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            attachment.id,
            attachment.transactionId,
            attachment.sha256,
            attachment.relativePath,
            attachment.mimeType,
            attachment.byteSize,
            attachment.ocrRawJson,
            attachment.createdAt,
          ]
        );
      }
    });
  }

  async insertTransferPair(outTx: Transaction, inTx: Transaction): Promise<void> {
    const source = await this.getAccountById(outTx.accountId);
    const dest = await this.getAccountById(inTx.accountId);
    if (!source || !dest) throw new Error('Transfer source or destination account not found.');
    if (source.archivedAt !== null || dest.archivedAt !== null) {
      throw new Error('Cannot transfer to or from an archived project.');
    }
    this.db.transaction(() => {
      this.insertTxRaw(outTx);
      this.insertTxRaw(inTx);
    });
  }

  async getTransactionById(id: string): Promise<Transaction | null> {
    const row = this.db.get<TransactionRow>('SELECT * FROM transactions WHERE id = ?', [id]);
    return row ? mapTransaction(row) : null;
  }

  async getTransactionsByTransferGroup(groupId: string): Promise<Transaction[]> {
    const rows = this.db.all<TransactionRow>(
      'SELECT * FROM transactions WHERE transfer_group_id = ? ORDER BY entry_type ASC',
      [groupId]
    );
    return rows.map(mapTransaction);
  }

  async listTransactions(filters?: {
    accountId?: string;
    limit?: number;
    offset?: number;
    fxStatus?: Transaction['fxStatus'];
    startLocalDate?: string;
    endLocalDate?: string;
  }): Promise<Transaction[]> {
    const conditions: string[] = [];
    const params: Array<string | number | null> = [];

    if (filters?.accountId) {
      conditions.push('account_id = ?');
      params.push(filters.accountId);
    }
    if (filters?.fxStatus) {
      conditions.push('fx_status = ?');
      params.push(filters.fxStatus);
    }
    if (filters?.startLocalDate) {
      conditions.push('occurred_local_date >= ?');
      params.push(filters.startLocalDate);
    }
    if (filters?.endLocalDate) {
      conditions.push('occurred_local_date <= ?');
      params.push(filters.endLocalDate);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = filters?.limit ?? 200;
    const offset = filters?.offset ?? 0;

    const rows = this.db.all<TransactionRow>(
      `SELECT * FROM transactions ${where} ORDER BY occurred_at_utc_ms DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    return rows.map(mapTransaction);
  }

  async updateTransaction(
    id: string,
    patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>
  ): Promise<void> {
    const existing = await this.getTransactionById(id);
    if (!existing) throw new Error(`Transaction ${id} not found.`);
    const merged: Transaction = { ...existing, ...patch };
    validateTransactionInvariants(merged);

    this.db.run(
      `UPDATE transactions SET
        account_id = ?, entry_type = ?, transfer_group_id = ?,
        original_amount_minor = ?, original_currency = ?, currency_exponent = ?,
        tnd_amount_millimes = ?, fx_status = ?, fx_rate_micros = ?, fx_provider = ?, fx_rate_at = ?,
        category_id = ?, place_name = ?, supplier_name = ?, note = ?,
        capture_source = ?, raw_input_text = ?, occurred_at_utc_ms = ?, occurred_local_date = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        merged.accountId,
        merged.entryType,
        merged.transferGroupId,
        bigIntToSafeNumber(merged.originalAmountMinor),
        merged.originalCurrency,
        merged.currencyExponent,
        bigIntToSafeNumber(merged.tndAmountMillimes),
        merged.fxStatus,
        merged.fxRateMicros === null ? null : bigIntToSafeNumber(merged.fxRateMicros),
        merged.fxProvider,
        merged.fxRateAt,
        merged.categoryId,
        merged.placeName,
        merged.supplierName,
        merged.note,
        merged.captureSource,
        merged.rawInputText,
        merged.occurredAtUtcMs,
        merged.occurredLocalDate,
        merged.updatedAt,
        id,
      ]
    );
  }

  async updateTransferPair(
    transferGroupId: string,
    patch: {
      tndAmountMillimes?: bigint;
      note?: string;
      occurredAtUtcMs?: number;
      occurredLocalDate?: string;
      updatedAt: string;
    }
  ): Promise<void> {
    const legs = await this.getTransactionsByTransferGroup(transferGroupId);
    if (legs.length !== 2) {
      throw new Error(`Transfer group ${transferGroupId} is incomplete (${legs.length} legs).`);
    }
    this.db.transaction(() => {
      for (const leg of legs) {
        const nextAmount = patch.tndAmountMillimes ?? leg.tndAmountMillimes;
        if (nextAmount <= 0n) throw new Error('Transfer amount must be positive.');
        this.db.run(
          `UPDATE transactions SET
            original_amount_minor = ?, tnd_amount_millimes = ?, note = ?,
            occurred_at_utc_ms = ?, occurred_local_date = ?, updated_at = ?
          WHERE id = ?`,
          [
            bigIntToSafeNumber(nextAmount),
            bigIntToSafeNumber(nextAmount),
            patch.note ?? leg.note,
            patch.occurredAtUtcMs ?? leg.occurredAtUtcMs,
            patch.occurredLocalDate ?? leg.occurredLocalDate,
            patch.updatedAt,
            leg.id,
          ]
        );
      }
    });
  }

  async deleteTransaction(id: string): Promise<{ deletedAttachments: Attachment[] }> {
    const atts = this.db
      .all<AttachmentRow>('SELECT * FROM attachments WHERE transaction_id = ?', [id])
      .map(mapAttachment);
    this.db.run('DELETE FROM transactions WHERE id = ?', [id]);
    return { deletedAttachments: atts };
  }

  async deleteTransferGroup(transferGroupId: string): Promise<void> {
    this.db.transaction(() => {
      this.db.run('DELETE FROM transactions WHERE transfer_group_id = ?', [transferGroupId]);
    });
  }

  async findRecentTransactionsForSuggestion(limit: number): Promise<Transaction[]> {
    const rows = this.db.all<TransactionRow>(
      `SELECT * FROM transactions
       WHERE entry_type IN ('expense', 'income')
       ORDER BY occurred_at_utc_ms DESC
       LIMIT ?`,
      [limit]
    );
    return rows.map(mapTransaction);
  }

  async getAttachmentByTransactionId(transactionId: string): Promise<Attachment | null> {
    const row = this.db.get<AttachmentRow>(
      'SELECT * FROM attachments WHERE transaction_id = ?',
      [transactionId]
    );
    return row ? mapAttachment(row) : null;
  }

  async countAttachmentsBySha256(sha256: string): Promise<number> {
    const row = this.db.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM attachments WHERE sha256 = ?',
      [sha256]
    );
    return row?.cnt ?? 0;
  }

  async listAllAttachments(): Promise<Attachment[]> {
    return this.db
      .all<AttachmentRow>('SELECT * FROM attachments ORDER BY created_at DESC')
      .map(mapAttachment);
  }

  async getAccountBalanceSummary(accountId: string): Promise<{
    balanceMillimes: bigint;
    totalFundedMillimes: bigint;
    totalSpentMillimes: bigint;
    provisionalCount: number;
  }> {
    const row = this.db.get<{
      balance_millimes: number;
      total_funded_millimes: number;
      total_spent_millimes: number;
      provisional_count: number;
    }>(
      `SELECT
        COALESCE(SUM(CASE
          WHEN entry_type IN ('opening_balance', 'income', 'transfer_in') THEN tnd_amount_millimes
          WHEN entry_type IN ('expense', 'transfer_out') THEN -tnd_amount_millimes
          ELSE 0
        END), 0) AS balance_millimes,
        COALESCE(SUM(CASE
          WHEN entry_type IN ('opening_balance', 'income', 'transfer_in') THEN tnd_amount_millimes
          WHEN entry_type = 'transfer_out' THEN -tnd_amount_millimes
          ELSE 0
        END), 0) AS total_funded_millimes,
        COALESCE(SUM(CASE
          WHEN entry_type = 'expense' THEN tnd_amount_millimes
          ELSE 0
        END), 0) AS total_spent_millimes,
        COALESCE(SUM(CASE
          WHEN fx_status = 'provisional' THEN 1
          ELSE 0
        END), 0) AS provisional_count
      FROM transactions
      WHERE account_id = ?`,
      [accountId]
    );

    return {
      balanceMillimes: numberToBigInt(row?.balance_millimes ?? 0),
      totalFundedMillimes: numberToBigInt(row?.total_funded_millimes ?? 0),
      totalSpentMillimes: numberToBigInt(row?.total_spent_millimes ?? 0),
      provisionalCount: row?.provisional_count ?? 0,
    };
  }

  async getAnalyticsRollups(params: {
    startLocalDate: string;
    endLocalDate: string;
    accountId?: string;
  }): Promise<AnalyticsRollupRow[]> {
    const conditions = ['occurred_local_date >= ?', 'occurred_local_date <= ?'];
    const sqlParams: Array<string | number | null> = [
      params.startLocalDate,
      params.endLocalDate,
    ];
    if (params.accountId) {
      conditions.push('account_id = ?');
      sqlParams.push(params.accountId);
    }

    const rows = this.db.all<{
      account_id: string;
      entry_type: Transaction['entryType'];
      fx_status: Transaction['fxStatus'];
      category_id: string | null;
      place_name: string | null;
      supplier_name: string | null;
      occurred_local_date: string;
      total_tnd_millimes: number;
      tx_count: number;
    }>(
      `SELECT
        account_id,
        entry_type,
        fx_status,
        category_id,
        place_name,
        supplier_name,
        occurred_local_date,
        SUM(tnd_amount_millimes) AS total_tnd_millimes,
        COUNT(*) AS tx_count
      FROM transactions
      WHERE ${conditions.join(' AND ')}
      GROUP BY account_id, entry_type, fx_status, category_id, place_name, supplier_name, occurred_local_date`,
      sqlParams
    );

    return rows.map((r) => ({
      accountId: r.account_id,
      entryType: r.entry_type,
      fxStatus: r.fx_status,
      categoryId: r.category_id,
      placeName: r.place_name,
      supplierName: r.supplier_name,
      occurredLocalDate: r.occurred_local_date,
      totalTndMillimes: numberToBigInt(r.total_tnd_millimes),
      txCount: r.tx_count,
    }));
  }

  async listCategories(): Promise<Category[]> {
    return this.db
      .all<CategoryRow>('SELECT * FROM categories ORDER BY is_default DESC, slug ASC')
      .map((r) => ({
        id: r.id,
        slug: r.slug,
        customLabel: r.custom_label,
        iconKey: r.icon_key,
        kind: r.kind,
        isDefault: r.is_default === 1,
      }));
  }

  async createCategory(category: Category): Promise<Category> {
    this.db.run(
      `INSERT INTO categories (id, slug, custom_label, icon_key, kind, is_default)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        category.id,
        category.slug,
        category.customLabel,
        category.iconKey,
        category.kind,
        category.isDefault ? 1 : 0,
      ]
    );
    return category;
  }

  async updateCategory(
    id: string,
    patch: { customLabel: string | null; iconKey?: string }
  ): Promise<void> {
    if (patch.iconKey) {
      this.db.run('UPDATE categories SET custom_label = ?, icon_key = ? WHERE id = ?', [
        patch.customLabel,
        patch.iconKey,
        id,
      ]);
    } else {
      this.db.run('UPDATE categories SET custom_label = ? WHERE id = ?', [
        patch.customLabel,
        id,
      ]);
    }
  }

  async deleteCategory(id: string): Promise<void> {
    this.db.run('DELETE FROM categories WHERE id = ? AND is_default = 0', [id]);
  }

  async getFxRate(pair: 'USD_TND' | 'EUR_TND'): Promise<FxRateEntry | null> {
    const row = this.db.get<FxRateRow>('SELECT * FROM fx_rate_cache WHERE pair = ?', [pair]);
    return row
      ? {
          pair: row.pair,
          rateMicros: numberToBigInt(row.rate_micros),
          provider: row.provider,
          fetchedAt: row.fetched_at,
        }
      : null;
  }

  async listFxRates(): Promise<FxRateEntry[]> {
    return this.db.all<FxRateRow>('SELECT * FROM fx_rate_cache').map((r) => ({
      pair: r.pair,
      rateMicros: numberToBigInt(r.rate_micros),
      provider: r.provider,
      fetchedAt: r.fetched_at,
    }));
  }

  async upsertFxRate(entry: FxRateEntry): Promise<void> {
    this.db.run(
      `INSERT INTO fx_rate_cache (pair, rate_micros, provider, fetched_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(pair) DO UPDATE SET
         rate_micros = excluded.rate_micros,
         provider = excluded.provider,
         fetched_at = excluded.fetched_at`,
      [entry.pair, bigIntToSafeNumber(entry.rateMicros), entry.provider, entry.fetchedAt]
    );
  }

  async listProvisionalTransactions(): Promise<Transaction[]> {
    const rows = this.db.all<TransactionRow>(
      "SELECT * FROM transactions WHERE fx_status = 'provisional' ORDER BY occurred_at_utc_ms DESC"
    );
    return rows.map(mapTransaction);
  }

  async settleProvisionalBatch(
    updates: Array<{
      id: string;
      tndAmountMillimes: bigint;
      fxRateMicros: bigint;
      fxProvider: string;
      fxRateAt: string;
      updatedAt: string;
    }>
  ): Promise<void> {
    this.db.transaction(() => {
      for (const u of updates) {
        this.db.run(
          `UPDATE transactions SET
            tnd_amount_millimes = ?, fx_status = 'settled', fx_rate_micros = ?,
            fx_provider = ?, fx_rate_at = ?, updated_at = ?
          WHERE id = ? AND fx_status = 'provisional'`,
          [
            bigIntToSafeNumber(u.tndAmountMillimes),
            bigIntToSafeNumber(u.fxRateMicros),
            u.fxProvider,
            u.fxRateAt,
            u.updatedAt,
            u.id,
          ]
        );
      }
    });
  }

  async listRecurringBills(): Promise<RecurringBill[]> {
    return this.db
      .all<RecurringBillRow>('SELECT * FROM recurring_bills ORDER BY enabled DESC, title ASC')
      .map(mapRecurringBill);
  }

  async upsertRecurringBill(bill: RecurringBill): Promise<void> {
    this.db.run(
      `INSERT INTO recurring_bills (
        id, title, account_id, category_id, amount_minor, currency, cadence,
        weekday, day_of_month, month_of_year, reminder_time_local, enabled,
        last_paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        account_id = excluded.account_id,
        category_id = excluded.category_id,
        amount_minor = excluded.amount_minor,
        currency = excluded.currency,
        cadence = excluded.cadence,
        weekday = excluded.weekday,
        day_of_month = excluded.day_of_month,
        month_of_year = excluded.month_of_year,
        reminder_time_local = excluded.reminder_time_local,
        enabled = excluded.enabled,
        last_paid_at = excluded.last_paid_at,
        updated_at = excluded.updated_at`,
      [
        bill.id,
        bill.title,
        bill.accountId,
        bill.categoryId,
        bigIntToSafeNumber(bill.amountMinor),
        bill.currency,
        bill.cadence,
        bill.weekday,
        bill.dayOfMonth,
        bill.monthOfYear,
        bill.reminderTimeLocal,
        bill.enabled ? 1 : 0,
        bill.lastPaidAt,
        bill.createdAt,
        bill.updatedAt,
      ]
    );
  }

  async deleteRecurringBill(id: string): Promise<void> {
    this.db.run('DELETE FROM recurring_bills WHERE id = ?', [id]);
  }

  async markRecurringBillPaid(id: string, paidAtIso: string, updatedAt: string): Promise<void> {
    this.db.run(
      'UPDATE recurring_bills SET last_paid_at = ?, updated_at = ? WHERE id = ?',
      [paidAtIso, updatedAt, id]
    );
  }

  async getSettings(): Promise<AppSettings> {
    const rows = this.db.all<{ key: string; value: string }>(
      'SELECT key, value FROM app_settings'
    );
    const map: Record<string, string> = { ...DEFAULT_APP_SETTINGS };
    for (const r of rows) {
      map[r.key] = r.value;
    }

    const lang = map.language === 'fr' || map.language === 'ar' ? map.language : 'en';
    const defaultCurrency =
      map.default_currency === 'USD' || map.default_currency === 'EUR'
        ? map.default_currency
        : 'TND';
    return {
      language: lang,
      defaultCurrency,
      currencyOnboarded: map.currency_onboarded === 'true',
      privacyHidden: map.privacy_hidden === 'true',
      dailyReminderEnabled: map.daily_reminder_enabled === 'true',
      dailyReminderTime: map.daily_reminder_time ?? '21:00',
      quietHoursEnabled: map.quiet_hours_enabled === 'true',
      quietStart: map.quiet_start ?? '23:00',
      quietEnd: map.quiet_end ?? '07:00',
      soundEnabled: map.sound_enabled !== 'false',
      hapticsEnabled: map.haptics_enabled !== 'false',
    };
  }

  async updateSettings(patch: Partial<AppSettings>, nowIso: string): Promise<AppSettings> {
    const entries: Array<[string, string]> = [];
    if (patch.language !== undefined) entries.push(['language', patch.language]);
    if (patch.defaultCurrency !== undefined) {
      entries.push(['default_currency', patch.defaultCurrency]);
    }
    if (patch.currencyOnboarded !== undefined) {
      entries.push(['currency_onboarded', String(patch.currencyOnboarded)]);
    }
    if (patch.privacyHidden !== undefined) {
      entries.push(['privacy_hidden', String(patch.privacyHidden)]);
    }
    if (patch.dailyReminderEnabled !== undefined) {
      entries.push(['daily_reminder_enabled', String(patch.dailyReminderEnabled)]);
    }
    if (patch.dailyReminderTime !== undefined) {
      entries.push(['daily_reminder_time', patch.dailyReminderTime]);
    }
    if (patch.quietHoursEnabled !== undefined) {
      entries.push(['quiet_hours_enabled', String(patch.quietHoursEnabled)]);
    }
    if (patch.quietStart !== undefined) entries.push(['quiet_start', patch.quietStart]);
    if (patch.quietEnd !== undefined) entries.push(['quiet_end', patch.quietEnd]);
    if (patch.soundEnabled !== undefined) {
      entries.push(['sound_enabled', String(patch.soundEnabled)]);
    }
    if (patch.hapticsEnabled !== undefined) {
      entries.push(['haptics_enabled', String(patch.hapticsEnabled)]);
    }

    this.db.transaction(() => {
      for (const [key, value] of entries) {
        this.db.run(
          `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [key, value, nowIso]
        );
      }
    });

    return this.getSettings();
  }

  async runIntegrityChecks(): Promise<{
    sqliteOk: boolean;
    transferImbalanceMillimes: bigint;
    tableCounts: Record<string, number>;
  }> {
    const integrity = this.db.get<{ integrity_check: string }>('PRAGMA integrity_check;');
    const sqliteOk = integrity?.integrity_check === 'ok';

    const imbalanceRow = this.db.get<{ diff: number }>(
      `SELECT COALESCE(SUM(CASE
        WHEN entry_type = 'transfer_in' THEN tnd_amount_millimes
        WHEN entry_type = 'transfer_out' THEN -tnd_amount_millimes
        ELSE 0
      END), 0) AS diff
      FROM transactions
      WHERE entry_type IN ('transfer_in', 'transfer_out')`
    );

    const tables = [
      'accounts',
      'transactions',
      'attachments',
      'categories',
      'fx_rate_cache',
      'recurring_bills',
      'app_settings',
    ];
    const tableCounts: Record<string, number> = {};
    for (const t of tables) {
      const c = this.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${t}`);
      tableCounts[t] = c?.cnt ?? 0;
    }

    return {
      sqliteOk,
      transferImbalanceMillimes: numberToBigInt(imbalanceRow?.diff ?? 0),
      tableCounts,
    };
  }

  async resetLedgerToFresh(
    preserveLanguage?: AppSettings['language'],
    nowIso: string = new Date().toISOString()
  ): Promise<void> {
    this.db.transaction(() => {
      this.db.run('DELETE FROM attachments');
      this.db.run('DELETE FROM transactions');
      this.db.run('DELETE FROM recurring_bills');
      this.db.run("DELETE FROM accounts WHERE kind = 'project'");
      this.db.run(
        `UPDATE accounts SET
          low_balance_floor_millimes = NULL,
          budget_alert_pct = NULL,
          floor_alert_armed = 1,
          budget_alert_armed = 1,
          archived_at = NULL,
          updated_at = ?
        WHERE kind = 'main'`,
        [nowIso]
      );
      this.db.run('DELETE FROM categories WHERE is_default = 0');
      this.db.run('DELETE FROM app_settings');
      const nextSettings: Record<string, string> = {
        ...DEFAULT_APP_SETTINGS,
        ...(preserveLanguage ? { language: preserveLanguage } : {}),
      };
      for (const [key, value] of Object.entries(nextSettings)) {
        this.db.run(
          'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
          [key, value, nowIso]
        );
      }
    });
  }
}

export function createExpoSqliteDriver(
  sqlite: {
    runSync: (source: string, params: Array<string | number | null>) => unknown;
    getFirstSync: <T>(source: string, params: Array<string | number | null>) => T | null;
    getAllSync: <T>(source: string, params: Array<string | number | null>) => T[];
    withTransactionSync: (task: () => void) => void;
  }
): SqliteDriver {
  return {
    run(query, params = []) {
      sqlite.runSync(query, params);
    },
    get<T>(query: string, params: Array<string | number | null> = []): T | null {
      return sqlite.getFirstSync<T>(query, params);
    },
    all<T>(query: string, params: Array<string | number | null> = []): T[] {
      return sqlite.getAllSync<T>(query, params);
    },
    transaction<T>(fn: () => T): T {
      let result!: T;
      sqlite.withTransactionSync(() => {
        result = fn();
      });
      return result;
    },
  };
}
