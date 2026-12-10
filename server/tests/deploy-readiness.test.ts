import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { loadGameConfig } from '../src/config/yaml-loader.js';
import { runMigrations } from '../src/db/client.js';
import { bootstrapWorld } from '../src/engine/bootstrap.js';

const contentDir = path.resolve(import.meta.dirname, '..', '..', 'content', 'world');
const config = loadGameConfig(contentDir);
const tempPaths: string[] = [];

afterEach(() => {
  for (const tempPath of tempPaths.splice(0)) {
    try { fs.rmSync(tempPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* temp-only SQLite handles */ }
  }
});

describe('ESP protocol migration deployment readiness', () => {
  it('applies migration 005 additively to a populated SQLite pre-005 database', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-prod-clone-'));
    tempPaths.push(tempDir);
    const dbPath = path.join(tempDir, 'prod-clone.sqlite');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA foreign_keys = ON;');
      db.exec(`CREATE TABLE schema_migrations (filename TEXT PRIMARY KEY, applied_at_utc_ms INTEGER NOT NULL);`);
      for (const filename of ['001_init.sql', '002_decoded_tapes.sql', '003_phase2.sql', '004_dev_mode.sql']) {
        db.exec('BEGIN IMMEDIATE;');
        try {
          db.exec(fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'db', 'migrations', filename), 'utf8'));
          db.prepare('INSERT INTO schema_migrations (filename, applied_at_utc_ms) VALUES (?, ?)').run(filename, 1);
          db.exec('COMMIT;');
        } catch (error) {
          db.exec('ROLLBACK;');
          throw error;
        }
      }
      bootstrapWorld(db, config, { worldId: 'default', worldSeed: 'prod-clone-seed', nowUtcMs: 1_800_000_000_000 });
      db.prepare(`INSERT INTO device_tokens (id, world_id, device_id, device_type, label, token_hash, created_at_utc_ms)
        VALUES ('dt_prod_clone', 'default', 'esp32-prod', 'ESP32', 'clone token', ?, 1)`)
        .run('a'.repeat(64));
      db.prepare(`INSERT INTO command_idempotency (
        world_id, idempotency_key, device_id, client_seq, command_type, status, result_json,
        resulting_state_rev, created_at_utc_ms
      ) VALUES ('default', 'legacy-command', 'esp32-prod', 1, 'USE_ITEM', 'APPLIED', '{}', 1, 1)`).run();

      const before = {
        world: db.prepare("SELECT id, world_seed, state_rev FROM worlds WHERE id='default'").get(),
        token: db.prepare("SELECT id, device_id, label, token_hash FROM device_tokens WHERE id='dt_prod_clone'").get(),
        legacyCommand: db.prepare("SELECT * FROM command_idempotency WHERE idempotency_key='legacy-command'").get(),
        inventory: db.prepare("SELECT item_id, qty FROM inventory_stacks WHERE world_id='default' ORDER BY item_id").all(),
        ledgerCount: (db.prepare("SELECT COUNT(*) AS cnt FROM event_ledger WHERE world_id='default'").get() as { cnt: number }).cnt,
      };

      // Same transactional migration runner as application startup; this is an isolated temp clone.
      runMigrations(db);

      expect(db.prepare("SELECT id, world_seed, state_rev FROM worlds WHERE id='default'").get()).toEqual(before.world);
      expect(db.prepare("SELECT id, device_id, label, token_hash FROM device_tokens WHERE id='dt_prod_clone'").get()).toEqual(before.token);
      expect(db.prepare("SELECT * FROM command_idempotency WHERE idempotency_key='legacy-command'").get()).toEqual(before.legacyCommand);
      expect(db.prepare("SELECT item_id, qty FROM inventory_stacks WHERE world_id='default' ORDER BY item_id").all()).toEqual(before.inventory);
      expect((db.prepare("SELECT COUNT(*) AS cnt FROM event_ledger WHERE world_id='default'").get() as { cnt: number }).cnt).toBe(before.ledgerCount);
      expect((db.prepare("SELECT protocol_world_id FROM worlds WHERE id='default'").get() as { protocol_world_id: string }).protocol_world_id).toBe('default');

      const receiptColumns = db.prepare('PRAGMA table_info(esp_command_receipts)').all() as Array<{ name: string; notnull: number; pk: number }>;
      expect(receiptColumns.find((column) => column.name === 'payload_hash')?.notnull).toBe(1);
      expect(receiptColumns.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk).map((column) => column.name)).toEqual(['device_id', 'command_id']);
      expect(db.prepare('PRAGMA foreign_key_list(esp_command_receipts)').all()).toEqual([]);
      const indices = db.prepare('PRAGMA index_list(esp_command_receipts)').all() as Array<{ name: string; unique: number }>;
      expect(indices.some((index) => index.name === 'idx_esp_command_receipts_created' && index.unique === 0)).toBe(true);
      expect(db.prepare("SELECT filename FROM schema_migrations WHERE filename='005_esp_sync_protocol.sql'").get()).toBeTruthy();
      expect(() => db.prepare(`INSERT INTO esp_command_receipts (
        device_id, command_id, world_id, command_type, payload_hash, status,
        resulting_revision, result_json, created_at_utc_ms
      ) VALUES ('d', 'c', 'w', 'USE_ITEM', 'bad-hash', 'accepted', 1, '{}', 1)`).run()).toThrow();
    } finally {
      db.close();
    }
  });
});
