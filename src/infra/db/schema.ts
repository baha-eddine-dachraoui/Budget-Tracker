import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    lowBalanceFloorMillimes: integer('low_balance_floor_millimes', {
      mode: 'number',
    }),
    budgetAlertPct: integer('budget_alert_pct', { mode: 'number' }),
    floorAlertArmed: integer('floor_alert_armed', { mode: 'number' })
      .notNull()
      .default(1),
    budgetAlertArmed: integer('budget_alert_armed', { mode: 'number' })
      .notNull()
      .default(1),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    check('chk_accounts_kind', sql`${table.kind} IN ('main', 'project')`),
    check(
      'chk_accounts_budget_pct',
      sql`${table.budgetAlertPct} IS NULL OR (${table.budgetAlertPct} >= 1 AND ${table.budgetAlertPct} <= 100)`
    ),
    check(
      'chk_accounts_main_not_archived',
      sql`${table.kind} != 'main' OR ${table.archivedAt} IS NULL`
    ),
    uniqueIndex('idx_accounts_single_main')
      .on(table.kind)
      .where(sql`${table.kind} = 'main'`),
  ]
);

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    customLabel: text('custom_label'),
    iconKey: text('icon_key').notNull(),
    kind: text('kind').notNull(),
    isDefault: integer('is_default', { mode: 'number' }).notNull().default(0),
  },
  (table) => [
    check(
      'chk_categories_kind',
      sql`${table.kind} IN ('expense', 'income', 'both')`
    ),
  ]
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    entryType: text('entry_type').notNull(),
    transferGroupId: text('transfer_group_id'),
    originalAmountMinor: integer('original_amount_minor', {
      mode: 'number',
    }).notNull(),
    originalCurrency: text('original_currency').notNull(),
    currencyExponent: integer('currency_exponent', {
      mode: 'number',
    }).notNull(),
    tndAmountMillimes: integer('tnd_amount_millimes', {
      mode: 'number',
    }).notNull(),
    fxStatus: text('fx_status').notNull(),
    fxRateMicros: integer('fx_rate_micros', { mode: 'number' }),
    fxProvider: text('fx_provider'),
    fxRateAt: text('fx_rate_at'),
    categoryId: text('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    placeName: text('place_name'),
    supplierName: text('supplier_name'),
    note: text('note').notNull().default(''),
    captureSource: text('capture_source').notNull(),
    rawInputText: text('raw_input_text').notNull().default(''),
    occurredAtUtcMs: integer('occurred_at_utc_ms', {
      mode: 'number',
    }).notNull(),
    occurredLocalDate: text('occurred_local_date').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    check(
      'chk_tx_entry_type',
      sql`${table.entryType} IN ('expense', 'income', 'transfer_out', 'transfer_in', 'opening_balance')`
    ),
    check('chk_tx_orig_amount_pos', sql`${table.originalAmountMinor} > 0`),
    check('chk_tx_tnd_amount_pos', sql`${table.tndAmountMillimes} > 0`),
    check(
      'chk_tx_currency',
      sql`${table.originalCurrency} IN ('TND', 'USD', 'EUR')`
    ),
    check('chk_tx_exponent', sql`${table.currencyExponent} IN (2, 3)`),
    check(
      'chk_tx_fx_status',
      sql`${table.fxStatus} IN ('native', 'settled', 'provisional', 'manual_override')`
    ),
    check(
      'chk_tx_capture_source',
      sql`${table.captureSource} IN ('chat', 'voice', 'ocr', 'manual', 'recurring')`
    ),
    check(
      'chk_tx_transfer_tnd_native',
      sql`(${table.entryType} NOT IN ('transfer_out', 'transfer_in')) OR (${table.originalCurrency} = 'TND' AND ${table.fxStatus} = 'native' AND ${table.transferGroupId} IS NOT NULL)`
    ),
    index('idx_tx_balance').on(
      table.accountId,
      table.entryType,
      table.tndAmountMillimes
    ),
    index('idx_tx_analytics_time').on(
      table.occurredLocalDate,
      table.entryType,
      table.accountId,
      table.tndAmountMillimes
    ),
    index('idx_tx_chrono').on(table.occurredAtUtcMs),
    index('idx_tx_fx_status').on(table.fxStatus),
    index('idx_tx_transfer_group').on(table.transferGroupId),
    index('idx_tx_place').on(table.placeName),
    index('idx_tx_supplier').on(table.supplierName),
  ]
);

export const attachments = sqliteTable(
  'attachments',
  {
    id: text('id').primaryKey(),
    transactionId: text('transaction_id')
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    sha256: text('sha256').notNull(),
    relativePath: text('relative_path').notNull(),
    mimeType: text('mime_type').notNull().default('image/jpeg'),
    byteSize: integer('byte_size', { mode: 'number' }).notNull(),
    ocrRawJson: text('ocr_raw_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_att_tx').on(table.transactionId),
    index('idx_att_sha256').on(table.sha256),
  ]
);

export const fxRateCache = sqliteTable(
  'fx_rate_cache',
  {
    pair: text('pair').primaryKey(),
    rateMicros: integer('rate_micros', { mode: 'number' }).notNull(),
    provider: text('provider').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (table) => [
    check('chk_fx_pair', sql`${table.pair} IN ('USD_TND', 'EUR_TND')`),
    check('chk_fx_rate_pos', sql`${table.rateMicros} > 0`),
  ]
);

export const recurringBills = sqliteTable(
  'recurring_bills',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    categoryId: text('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    amountMinor: integer('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    cadence: text('cadence').notNull(),
    weekday: integer('weekday', { mode: 'number' }),
    dayOfMonth: integer('day_of_month', { mode: 'number' }),
    monthOfYear: integer('month_of_year', { mode: 'number' }),
    reminderTimeLocal: text('reminder_time_local').notNull(),
    enabled: integer('enabled', { mode: 'number' }).notNull().default(1),
    lastPaidAt: text('last_paid_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    check('chk_bills_amount_pos', sql`${table.amountMinor} > 0`),
    check('chk_bills_currency', sql`${table.currency} IN ('TND', 'USD', 'EUR')`),
    check(
      'chk_bills_cadence',
      sql`${table.cadence} IN ('weekly', 'monthly', 'yearly')`
    ),
    check(
      'chk_bills_weekday',
      sql`${table.weekday} IS NULL OR (${table.weekday} >= 1 AND ${table.weekday} <= 7)`
    ),
    check(
      'chk_bills_day_of_month',
      sql`${table.dayOfMonth} IS NULL OR (${table.dayOfMonth} >= 1 AND ${table.dayOfMonth} <= 31)`
    ),
    check(
      'chk_bills_month_of_year',
      sql`${table.monthOfYear} IS NULL OR (${table.monthOfYear} >= 1 AND ${table.monthOfYear} <= 12)`
    ),
    index('idx_bills_account').on(table.accountId),
  ]
);

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});
