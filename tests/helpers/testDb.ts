import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  SqliteLedgerRepository,
  type SqliteDriver,
} from '@infra/db/ledgerRepository';
import { seedDatabaseSync } from '@infra/db/seed';

export function createTestSqliteDriver(): {
  rawDb: Database.Database;
  driver: SqliteDriver;
  repo: SqliteLedgerRepository;
} {
  const rawDb = new Database(':memory:');
  rawDb.pragma('foreign_keys = ON');

  const migrationsDir = path.resolve(process.cwd(), 'src/infra/db/migrations');
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of sqlFiles) {
    const rawSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const statements = rawSql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      rawDb.exec(stmt);
    }
  }

  seedDatabaseSync((query, params = []) => {
    rawDb.prepare(query).run(...params);
  }, '2026-12-12T10:00:00.000Z');

  const driver: SqliteDriver = {
    run(query, params = []) {
      rawDb.prepare(query).run(...params);
    },
    get<T>(query: string, params: Array<string | number | null> = []): T | null {
      const row = rawDb.prepare(query).get(...params) as T | undefined;
      return row ?? null;
    },
    all<T>(query: string, params: Array<string | number | null> = []): T[] {
      return rawDb.prepare(query).all(...params) as T[];
    },
    transaction<T>(fn: () => T): T {
      const wrapped = rawDb.transaction(fn);
      return wrapped();
    },
  };

  return { rawDb, driver, repo: new SqliteLedgerRepository(driver) };
}
