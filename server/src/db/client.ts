import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, 'migrations');

export type DbClient = DatabaseSync;

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at_utc_ms INTEGER NOT NULL
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const checkStmt = db.prepare('SELECT 1 FROM schema_migrations WHERE filename = ?');
  const markStmt = db.prepare(
    'INSERT INTO schema_migrations (filename, applied_at_utc_ms) VALUES (?, ?)'
  );

  for (const file of files) {
    const existing = checkStmt.get(file);
    if (existing) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      markStmt.run(file, Date.now());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}

export function withTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction already closed
    }
    throw err;
  }
}

const GAMEPLAY_TABLES = [
  'worlds', 'base_resources', 'buildings', 'scavengers', 'zone_unlocks', 'permanent_unlocks',
  'inventory_stacks', 'gear_items', 'corpse_beacons', 'expeditions', 'crises', 'threat_cooldowns',
  'event_ledger', 'decoded_tapes', 'threat_states', 'foreshadowing_clues',
  'daily_weather', 'external_npcs', 'blind_vault_entries',
] as const;

function gameplaySnapshot(db: DatabaseSync, worldId: string): string {
  const snapshot: Record<string, unknown[]> = {};
  for (const table of GAMEPLAY_TABLES) {
    const rows = (table === 'worlds'
      ? db.prepare('SELECT * FROM worlds WHERE id = ?').all(worldId)
      : db.prepare(`SELECT * FROM ${table} WHERE world_id = ? ORDER BY rowid`).all(worldId)) as Array<Record<string, unknown>>;
    snapshot[table] = rows.map((row) => {
      if (table === 'worlds') {
        const { state_rev: _revision, last_advanced_at_utc_ms: _advanced, ...gameplayFields } = row;
        return gameplayFields;
      }
      return row;
    });
  }
  return JSON.stringify(snapshot);
}

/** One revision increment at most, and only if gameplay rows changed in this transaction. */
export function withGameplayTx<T>(db: DatabaseSync, worldId: string, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const beforeWorld = db.prepare('SELECT protocol_world_id FROM worlds WHERE id = ?').get(worldId) as { protocol_world_id: string } | undefined;
    const before = gameplaySnapshot(db, worldId);
    const result = fn();
    const after = gameplaySnapshot(db, worldId);
    const afterWorld = db.prepare('SELECT protocol_world_id FROM worlds WHERE id = ?').get(worldId) as { protocol_world_id: string } | undefined;
    // A reset creates a new world identity with its own initial revision (1).
    if (before !== after && beforeWorld && afterWorld?.protocol_world_id === beforeWorld.protocol_world_id) {
      db.prepare('UPDATE worlds SET state_rev = state_rev + 1 WHERE id = ?').run(worldId);
    }
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch { /* Ignore rollback error if transaction already closed */ }
    throw err;
  }
}

export async function backupDatabase(db: DatabaseSync, destPath: string): Promise<number> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  return backup(db, destPath);
}
