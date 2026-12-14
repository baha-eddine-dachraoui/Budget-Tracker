import { APP_SCHEMA_VERSION } from '@domain/backup/manifest';
import { excludeFromCloudBackup } from '@modules/bd-platform/src';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import migrations from './migrations/migrations';
import * as schema from './schema';
import { seedDatabaseSync } from './seed';

export const DB_FILENAME = 'bd_tracker.db';
export const IMPORT_SENTINEL_NAME = '.import_in_progress';
export const ROLLBACK_DB_NAME = 'bd_tracker.rollback.db';
export const EXPORT_STAGING_DIR_NAME = 'bd_export_staging';
export const IMPORT_STAGING_DIR_NAME = 'bd_import_staging';

export interface DbBootstrapResult {
  recoveryMode: boolean;
  recoveryReason?: string;
  db?: ExpoSQLiteDatabase<typeof schema>;
  sqlite?: SQLite.SQLiteDatabase;
}

let activeSqlite: SQLite.SQLiteDatabase | null = null;
let activeDrizzle: ExpoSQLiteDatabase<typeof schema> | null = null;

export function getDatabaseDirectoryUri(): string {
  const raw = SQLite.defaultDatabaseDirectory.replace(/\/+$/, '');
  return raw.startsWith('file://') ? raw : `file://${raw}`;
}

export function getLiveDbPath(): string {
  return `${getDatabaseDirectoryUri()}/${DB_FILENAME}`;
}

function deleteSidecarsIfPresent(dbPath: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const f = new File(`${dbPath}${suffix}`);
    if (f.exists) {
      f.delete();
    }
  }
}

export function scrubPrivateStagingDirs(): void {
  for (const dirName of [EXPORT_STAGING_DIR_NAME, IMPORT_STAGING_DIR_NAME]) {
    const dir = new Directory(Paths.cache, dirName);
    if (dir.exists) {
      try {
        dir.delete();
      } catch {
        // Best-effort cleanup of abandoned staging files
      }
    }
  }
}

function recoverInterruptedImportIfNeeded(): void {
  const dbDir = getDatabaseDirectoryUri();
  const sentinel = new File(`${dbDir}/${IMPORT_SENTINEL_NAME}`);
  const rollback = new File(`${dbDir}/${ROLLBACK_DB_NAME}`);
  const liveDb = new File(getLiveDbPath());

  if (!sentinel.exists) {
    return;
  }

  if (rollback.exists) {
    deleteSidecarsIfPresent(getLiveDbPath());
    if (liveDb.exists) {
      liveDb.delete();
    }
    rollback.copy(liveDb);
    rollback.delete();
  }
  sentinel.delete();
}

export async function snapshotLiveDbToFile(destDir: string, destFilename: string): Promise<void> {
  if (!activeSqlite) {
    throw new Error('Cannot snapshot database: active SQLite connection is not open.');
  }
  await activeSqlite.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
  const cleanDir = destDir.startsWith('file://')
    ? decodeURI(destDir.replace(/^file:\/\//, ''))
    : destDir;
  const destDb = await SQLite.openDatabaseAsync(destFilename, {}, cleanDir);
  try {
    await SQLite.backupDatabaseAsync({
      sourceDatabase: activeSqlite,
      destDatabase: destDb,
    });
  } finally {
    await destDb.closeAsync();
  }
}

export async function closeActiveDatabase(): Promise<void> {
  if (activeSqlite) {
    try {
      await activeSqlite.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Proceed to close even if checkpoint fails
    }
    await activeSqlite.closeAsync();
    activeSqlite = null;
    activeDrizzle = null;
  }
}

export function getActiveSqlite(): SQLite.SQLiteDatabase {
  if (!activeSqlite) {
    throw new Error('SQLite database has not been initialized.');
  }
  return activeSqlite;
}

export function getActiveDrizzle(): ExpoSQLiteDatabase<typeof schema> {
  if (!activeDrizzle) {
    throw new Error('Drizzle ORM instance has not been initialized.');
  }
  return activeDrizzle;
}

export async function bootstrapDatabase(): Promise<DbBootstrapResult> {
  scrubPrivateStagingDirs();
  recoverInterruptedImportIfNeeded();

  const dbDir = getDatabaseDirectoryUri();
  const dbDirObj = new Directory(dbDir);
  if (!dbDirObj.exists) {
    dbDirObj.create({ intermediates: true, idempotent: true });
  }

  const sqlite = SQLite.openDatabaseSync(DB_FILENAME, {
    enableChangeListener: true,
  });
  activeSqlite = sqlite;

  try {
    await excludeFromCloudBackup(dbDir);
  } catch {
    // Non-fatal if OS attribute cannot be set on this platform/environment
  }

  sqlite.execSync('PRAGMA journal_mode = WAL;');
  sqlite.execSync('PRAGMA foreign_keys = ON;');
  sqlite.execSync('PRAGMA busy_timeout = 5000;');

  const userVersionRow = sqlite.getFirstSync<{ user_version: number }>(
    'PRAGMA user_version;'
  );
  const currentVersion = userVersionRow?.user_version ?? 0;

  const db = drizzle(sqlite, { schema });
  activeDrizzle = db;

  const preMigrationBakName = `bd_tracker.pre_v${currentVersion}.bak`;
  const preMigrationBakFile = new File(`${dbDir}/${preMigrationBakName}`);

  if (currentVersion > 0 && currentVersion < APP_SCHEMA_VERSION) {
    await snapshotLiveDbToFile(dbDir, preMigrationBakName);
  }

  try {
    await migrate(db, migrations);
    sqlite.execSync(`PRAGMA user_version = ${APP_SCHEMA_VERSION};`);
    seedDatabaseSync((query, params = []) => {
      sqlite.runSync(query, params);
    });
    if (preMigrationBakFile.exists) {
      preMigrationBakFile.delete();
    }
    return { recoveryMode: false, db, sqlite };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await closeActiveDatabase();
    if (preMigrationBakFile.exists) {
      const liveDb = new File(getLiveDbPath());
      deleteSidecarsIfPresent(getLiveDbPath());
      if (liveDb.exists) {
        liveDb.delete();
      }
      preMigrationBakFile.copy(liveDb);
    }
    return {
      recoveryMode: true,
      recoveryReason: `Database migration failed: ${message}`,
    };
  }
}
