import type { CategoryKind } from '@domain/types';

export interface StarterCategorySeed {
  id: string;
  slug: string;
  iconKey: string;
  kind: CategoryKind;
}

export const STARTER_CATEGORIES: StarterCategorySeed[] = [
  { id: 'cat-food', slug: 'food', iconKey: 'utensils', kind: 'expense' },
  { id: 'cat-tech', slug: 'tech', iconKey: 'laptop', kind: 'expense' },
  { id: 'cat-transport', slug: 'transport', iconKey: 'car', kind: 'expense' },
  { id: 'cat-bills', slug: 'bills', iconKey: 'receipt', kind: 'expense' },
  { id: 'cat-shopping', slug: 'shopping', iconKey: 'shopping-bag', kind: 'expense' },
  { id: 'cat-health', slug: 'health', iconKey: 'heart-pulse', kind: 'expense' },
  { id: 'cat-salary', slug: 'salary', iconKey: 'briefcase', kind: 'income' },
  { id: 'cat-freelance', slug: 'freelance', iconKey: 'laptop', kind: 'income' },
  { id: 'cat-client', slug: 'client', iconKey: 'users', kind: 'income' },
  { id: 'cat-gift-refund', slug: 'gift_refund', iconKey: 'gift', kind: 'income' },
  { id: 'cat-income', slug: 'income', iconKey: 'arrow-down-left', kind: 'income' },
  { id: 'cat-other', slug: 'other', iconKey: 'tag', kind: 'both' },
];

export const DEFAULT_APP_SETTINGS: Record<string, string> = {
  language: 'en',
  default_currency: 'TND',
  currency_onboarded: 'false',
  privacy_hidden: 'false',
  daily_reminder_enabled: 'false',
  daily_reminder_time: '21:00',
  quiet_hours_enabled: 'false',
  quiet_start: '23:00',
  quiet_end: '07:00',
  sound_enabled: 'true',
  haptics_enabled: 'true',
};

export interface SeedExecutor {
  exec(sqlStatement: string, params?: unknown[]): void;
}

/**
 * Idempotently seeds the single Main Money account, 8 default categories, and default settings.
 * Works identically on both expo-sqlite and Node better-sqlite3 tests.
 */
export function seedDatabaseSync(
  runSql: (query: string, params?: Array<string | number | null>) => void,
  nowIso: string = new Date().toISOString()
): void {
  runSql(
    `INSERT OR IGNORE INTO accounts (
      id, kind, name, slug, low_balance_floor_millimes, budget_alert_pct,
      floor_alert_armed, budget_alert_armed, archived_at, created_at, updated_at
    ) VALUES (?, 'main', 'Main Money', 'main', NULL, NULL, 1, 1, NULL, ?, ?)`,
    ['acc-main', nowIso, nowIso]
  );

  for (const cat of STARTER_CATEGORIES) {
    runSql(
      `INSERT OR IGNORE INTO categories (id, slug, custom_label, icon_key, kind, is_default)
       VALUES (?, ?, NULL, ?, ?, 1)`,
      [cat.id, cat.slug, cat.iconKey, cat.kind]
    );
  }

  for (const [key, value] of Object.entries(DEFAULT_APP_SETTINGS)) {
    runSql(
      `INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)`,
      [key, value, nowIso]
    );
  }

  // Baseline offline fallback FX rates (epoch timestamp ensures online refresh overwrites them immediately)
  runSql(
    `INSERT OR IGNORE INTO fx_rate_cache (pair, rate_micros, provider, fetched_at)
     VALUES ('USD_TND', 3100000, 'bundled_fallback', '1970-01-01T00:00:00.000Z')`
  );
  runSql(
    `INSERT OR IGNORE INTO fx_rate_cache (pair, rate_micros, provider, fetched_at)
     VALUES ('EUR_TND', 3350000, 'bundled_fallback', '1970-01-01T00:00:00.000Z')`
  );
}
