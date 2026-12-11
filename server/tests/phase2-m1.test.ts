import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCoreWorldState } from '../src/api/state-view.js';
import { advanceWorldTo } from '../src/clock/catchup.js';
import { loadGameConfig } from '../src/config/yaml-loader.js';
import { openDatabase, runMigrations, withTx } from '../src/db/client.js';
import { bootstrapWorld } from '../src/engine/bootstrap.js';
import { useItem } from '../src/engine/craft.js';
import { addInventoryItem } from '../src/engine/expedition.js';
import {
  applyDailyHeartbeat,
  getBuildingConditions,
  recomputeHibernationState,
} from '../src/engine/resource-cycle.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(__dirname, '..', '..', 'content', 'world');
const migrationsDir = path.resolve(__dirname, '..', 'src', 'db', 'migrations');
const config = loadGameConfig(contentDir);

describe('Realchill Phase 2 — Milestone M1 (Migration, Building Condition & YAML Loader)', () => {
  it('upgrades an existing populated Phase 1 DB (001 + 002) to Phase 2 via 003_phase2.sql without data loss', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-m1-upgrade-'));
    const dbPath = path.join(tmpDir, 'game.db');

    try {
      // 1. Tạo DB đúng trạng thái Phase 1 (chỉ chạy 001_init.sql & 002_decoded_tapes.sql)
      const p1Db = new DatabaseSync(dbPath);
      p1Db.exec('PRAGMA journal_mode = WAL;');
      p1Db.exec('PRAGMA foreign_keys = ON;');
      p1Db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          filename TEXT PRIMARY KEY,
          applied_at_utc_ms INTEGER NOT NULL
        );
      `);
      const now = Date.UTC(2026, 11, 1, 2, 0, 0);
      for (const fname of ['001_init.sql', '002_decoded_tapes.sql']) {
        const sql = fs.readFileSync(path.join(migrationsDir, fname), 'utf8');
        p1Db.exec(sql);
        p1Db
          .prepare('INSERT INTO schema_migrations (filename, applied_at_utc_ms) VALUES (?, ?)')
          .run(fname, now);
      }

      bootstrapWorld(p1Db, config, { worldSeed: 'p1-upgrade-seed', nowUtcMs: now });
      p1Db.prepare("UPDATE buildings SET level = 3 WHERE world_id = 'default' AND building_id = 'radio_station'").run();
      p1Db
        .prepare("INSERT INTO decoded_tapes (world_id, tape_id, decoded_at_utc_ms) VALUES ('default', 'tape_01_tram09_log', ?)")
        .run(now);
      p1Db.prepare("DELETE FROM scavengers WHERE world_id = 'default' AND status = 'CANDIDATE'").run();
      p1Db.close();

      // 2. Mở raw connection để test nâng migration; không bật WAL trong fixture temp.
      const upgradedDb = new DatabaseSync(dbPath);
      upgradedDb.exec('PRAGMA foreign_keys = ON;');
      runMigrations(upgradedDb);
      try {
        const applied = (
          upgradedDb.prepare('SELECT filename FROM schema_migrations ORDER BY filename').all() as Array<{
            filename: string;
          }>
        ).map((r) => r.filename);
        expect(applied).toEqual(['001_init.sql', '002_decoded_tapes.sql', '003_phase2.sql', '004_dev_mode.sql', '005_esp_sync_protocol.sql', '006_roster_reserve_candidate.sql', '007_llm_provider_config.sql']);

        const radio = upgradedDb
          .prepare("SELECT level, status, condition FROM buildings WHERE world_id = 'default' AND building_id = 'radio_station'")
          .get() as { level: number; status: string; condition: string };
        expect(radio).toEqual({ level: 3, status: 'ACTIVE', condition: 'INTACT' });

        const worldRow = upgradedDb
          .prepare("SELECT world_seed, rss_enabled, llm_enabled, rss_feeds_json FROM worlds WHERE id = 'default'")
          .get() as { world_seed: string; rss_enabled: number; llm_enabled: number; rss_feeds_json: string };
        expect(worldRow).toEqual({
          world_seed: 'p1-upgrade-seed',
          rss_enabled: 0,
          llm_enabled: 0,
          rss_feeds_json: '[]',
        });

        const reserve = upgradedDb.prepare("SELECT status, name FROM scavengers WHERE world_id = 'default' AND id = 'reserve_default'").get() as { status: string; name: string } | undefined;
        expect(reserve).toEqual({ status: 'CANDIDATE', name: 'Dự bị Trạm 09' });

        const tapeCount = (
          upgradedDb.prepare("SELECT COUNT(*) AS cnt FROM decoded_tapes WHERE world_id = 'default'").get() as {
            cnt: number;
          }
        ).cnt;
        expect(tapeCount).toBe(1);

        // Kiểm tra cột mới trên crises & 6 bảng Phase 2 tồn tại
        const tables = (
          upgradedDb
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
            .all() as Array<{ name: string }>
        ).map((r) => r.name);
        for (const t of [
          'threat_states',
          'foreshadowing_clues',
          'daily_weather',
          'external_npcs',
          'blind_vault_entries',
          'narration_cache',
        ]) {
          expect(tables).toContain(t);
        }

        const crisisCols = (
          upgradedDb.prepare('PRAGMA table_info(crises)').all() as Array<{ name: string }>
        ).map((c) => c.name);
        expect(crisisCols).toContain('soft_deadline_utc_ms');
      } finally {
        upgradedDb.close();
      }
    } finally {
      // Windows SQLite may briefly retain a file handle after close; this is a temp fixture only.
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        // The OS reclaims this test-only temp directory after the process releases handles.
      }
    }
  });

  it('initializes a fresh DB with all 3 migrations and clean default Phase 2 columns', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-m1-fresh-'));
    const dbPath = path.join(tmpDir, 'fresh.db');

    try {
      const db = openDatabase(dbPath);
      try {
        const now = Date.UTC(2026, 11, 1, 2, 0, 0);
        withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'fresh-m1', nowUtcMs: now }));

        const applied = (
          db.prepare('SELECT filename FROM schema_migrations ORDER BY filename').all() as Array<{
            filename: string;
          }>
        ).map((r) => r.filename);
        expect(applied).toEqual(['001_init.sql', '002_decoded_tapes.sql', '003_phase2.sql', '004_dev_mode.sql', '005_esp_sync_protocol.sql', '006_roster_reserve_candidate.sql', '007_llm_provider_config.sql']);

        const state = buildCoreWorldState(db, config, 'default', now);
        expect(state.buildings).toHaveLength(5);
        for (const b of state.buildings) {
          expect(b.status).toBe('ACTIVE');
          expect(b.condition).toBe('INTACT');
        }
      } finally {
        db.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('preserves buildings.condition across multiple Heartbeats, halves output without downgrading level, and avoids softlock', () => {
    const t0 = Date.UTC(2026, 11, 1, 0, 0, 0); // 07:00 GMT+7
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'cond-hb-test', nowUtcMs: t0 }));

    // Đặt solar_grid = DAMAGED, water_purifier = CONTAMINATED và hạ resource ban đầu để quan sát rõ
    withTx(db, () => {
      db.prepare("UPDATE buildings SET condition = 'DAMAGED' WHERE world_id = 'default' AND building_id = 'solar_grid'").run();
      db.prepare("UPDATE buildings SET condition = 'CONTAMINATED' WHERE world_id = 'default' AND building_id = 'water_purifier'").run();
      db.prepare("UPDATE base_resources SET water = 30, food = 30, power = 12 WHERE world_id = 'default'").run();
    });

    // Day 1 Heartbeat:
    // - solar_grid Lv1 (6) * 0.5 = 3 => power = 12 + 3 = 15, drain 8 => floor 10
    // - water_purifier Lv1 (4) * 0.5 = 2 => water = 30 + 2 = 32, drain 10 => 22
    // - hydroponic_garden Lv1 INTACT (4) => food = 30 + 4 = 34, drain 10 => 24
    const hb1 = withTx(db, () =>
      applyDailyHeartbeat(db, config, 'default', t0 + 24 * 3600_000, '2026-12-02', true)
    );
    expect(hb1.power).toBe(10);
    expect(hb1.water).toBe(22);
    expect(hb1.food).toBe(24);
    expect(hb1.isHibernating).toBe(true);

    // Chạy thêm 2 ngày via advanceWorldTo
    withTx(db, () => advanceWorldTo(db, config, 'default', t0 + 3 * 24 * 3600_000));

    const conds = getBuildingConditions(db, 'default');
    expect(conds.solar_grid).toBe('DAMAGED');
    expect(conds.water_purifier).toBe('CONTAMINATED');
    expect(conds.hydroponic_garden).toBe('INTACT');

    const levels = db
      .prepare("SELECT building_id, level FROM buildings WHERE world_id = 'default'")
      .all() as Array<{ building_id: string; level: number }>;
    for (const l of levels) {
      expect(l.level).toBe(1);
    }

    // Chống softlock: solar_grid DAMAGED vẫn sạc (+3/ng) khi đang ngủ đông nên không bao giờ tụt dưới sàn 10 nếu từ 7..10
    withTx(db, () => {
      db.prepare("UPDATE base_resources SET power = 7 WHERE world_id = 'default'").run();
      applyDailyHeartbeat(db, config, 'default', t0 + 4 * 24 * 3600_000, '2026-12-05', false);
    });
    const pAfter = (
      db.prepare("SELECT power FROM base_resources WHERE world_id = 'default'").get() as { power: number }
    ).power;
    expect(pAfter).toBe(10);
    db.close();
  });

  it('never overwrites buildings.condition when toggling hibernation ON and OFF', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'hib-cond-guard', nowUtcMs: t0 }));

    withTx(db, () => {
      db.prepare("UPDATE buildings SET condition = 'CONTAMINATED' WHERE building_id = 'water_purifier'").run();
      db.prepare("UPDATE buildings SET condition = 'DAMAGED' WHERE building_id = 'workbench'").run();
      db.prepare("UPDATE base_resources SET water = 10, food = 10, power = 10 WHERE world_id = 'default'").run();
    });

    // Bật ngủ đông -> status đổi PAUSED_HIBERNATION, condition giữ nguyên
    const hibOn = withTx(db, () => recomputeHibernationState(db, config, 'default', t0 + 1000));
    expect(hibOn).toBe(true);
    let purifier = db
      .prepare("SELECT status, condition FROM buildings WHERE building_id = 'water_purifier'")
      .get() as { status: string; condition: string };
    let workbench = db
      .prepare("SELECT status, condition FROM buildings WHERE building_id = 'workbench'")
      .get() as { status: string; condition: string };
    expect(purifier).toEqual({ status: 'PAUSED_HIBERNATION', condition: 'CONTAMINATED' });
    expect(workbench).toEqual({ status: 'ACTIVE', condition: 'DAMAGED' });

    // Tắt ngủ đông qua useItem -> status về ACTIVE, condition vẫn giữ nguyên
    withTx(db, () => {
      db.prepare("UPDATE base_resources SET power = 35 WHERE world_id = 'default'").run();
      addInventoryItem(db, config, 'default', 'clean_water', 1, t0);
      addInventoryItem(db, config, 'default', 'canned_food', 1, t0);
      useItem(db, config, 'default', 'clean_water', t0 + 2000);
      useItem(db, config, 'default', 'canned_food', t0 + 3000);
    });

    const wRow = db.prepare("SELECT is_hibernating FROM worlds WHERE id = 'default'").get() as {
      is_hibernating: number;
    };
    expect(wRow.is_hibernating).toBe(0);
    purifier = db
      .prepare("SELECT status, condition FROM buildings WHERE building_id = 'water_purifier'")
      .get() as { status: string; condition: string };
    workbench = db
      .prepare("SELECT status, condition FROM buildings WHERE building_id = 'workbench'")
      .get() as { status: string; condition: string };
    expect(purifier).toEqual({ status: 'ACTIVE', condition: 'CONTAMINATED' });
    expect(workbench).toEqual({ status: 'ACTIVE', condition: 'DAMAGED' });
    db.close();
  });

  it('persists Phase 2 schema data and building conditions across disk DB restart', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-m1-restart-'));
    const dbPath = path.join(tmpDir, 'restart.db');
    const now = Date.UTC(2026, 11, 2, 10, 0, 0);

    try {
      const db1 = openDatabase(dbPath);
      withTx(db1, () => {
        bootstrapWorld(db1, config, { worldSeed: 'm1-restart', nowUtcMs: now });
        db1.prepare("UPDATE buildings SET condition = 'DAMAGED' WHERE building_id = 'solar_grid'").run();
        db1
          .prepare(
            `INSERT INTO threat_states (
              world_id, threat_system, state, pressure, severity, cause_chain_key, prepared_mitigation_pct, last_cause_source, updated_at_utc_ms
            ) VALUES ('default', 'roaming_raiders', 'FORESHADOW_2', 78, 2, 'chain_raider_1', 20, 'weather', ?)`
          )
          .run(now);
        db1
          .prepare(
            `INSERT INTO crises (
              id, world_id, threat_system, cause_chain_key, severity, status, title, payload_json, created_at_utc_ms, soft_deadline_utc_ms
            ) VALUES ('cr_1', 'default', 'roaming_raiders', 'chain_raider_1', 2, 'CRISIS_PENDING', 'Tối hậu thư', '{}', ?, ?)`
          )
          .run(now, now + 36 * 3600_000);
        db1
          .prepare(
            `INSERT INTO external_npcs (
              world_id, npc_id, trust_score, attitude, current_zone_id, rotation_day_key, flags_json, memory_summary_json, updated_at_utc_ms
            ) VALUES ('default', 'red_crow', 25, 'FRIENDLY', 'container_port', '2026-12-02', '["truce"]', '["Trao đổi hòa bình"]', ?)`
          )
          .run(now);
      });
      db1.close();

      const db2 = openDatabase(dbPath);
      try {
        const solar = db2
          .prepare("SELECT condition FROM buildings WHERE building_id = 'solar_grid'")
          .get() as { condition: string };
        expect(solar.condition).toBe('DAMAGED');

        const threat = db2
          .prepare("SELECT state, pressure, prepared_mitigation_pct FROM threat_states WHERE threat_system = 'roaming_raiders'")
          .get() as { state: string; pressure: number; prepared_mitigation_pct: number };
        expect(threat).toEqual({ state: 'FORESHADOW_2', pressure: 78, prepared_mitigation_pct: 20 });

        const crisis = db2
          .prepare("SELECT soft_deadline_utc_ms FROM crises WHERE id = 'cr_1'")
          .get() as { soft_deadline_utc_ms: number };
        expect(crisis.soft_deadline_utc_ms).toBe(now + 36 * 3600_000);

        const npc = db2
          .prepare("SELECT trust_score, attitude FROM external_npcs WHERE npc_id = 'red_crow'")
          .get() as { trust_score: number; attitude: string };
        expect(npc).toEqual({ trust_score: 25, attitude: 'FRIENDLY' });
      } finally {
        db2.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates complete Phase 2 YAML configs and rejects invalid schemas or broken cross-references', () => {
    expect(Object.keys(config.phase2.weather)).toHaveLength(12);
    expect(Object.keys(config.phase2.threats)).toHaveLength(3);
    expect(Object.keys(config.phase2.externalNpcs)).toHaveLength(4);
    expect(config.phase2.combat.base_defender_hp_floor).toBe(15);
    expect(config.phase2.combat.damaged_output_multiplier).toBe(0.5);
    expect(config.phase2.blindVaultFallback.length).toBeGreaterThanOrEqual(4);

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-m1-yaml-'));
    const copyWorld = (sub: string) => {
      const dir = path.join(tmpRoot, sub);
      fs.cpSync(contentDir, dir, { recursive: true });
      return dir;
    };

    try {
      // 1. Thiếu 1 mã thời tiết trong weather_p2.yaml
      const dirMissingWeather = copyWorld('missing-weather');
      const wRaw = fs.readFileSync(path.join(dirMissingWeather, 'weather_p2.yaml'), 'utf8');
      fs.writeFileSync(
        path.join(dirMissingWeather, 'weather_p2.yaml'),
        wRaw.replace('ANOMALY_SPIKE:', 'ANOMALY_UNKNOWN:')
      );
      expect(() => loadGameConfig(dirMissingWeather)).toThrow(/YAML validation failed in weather_p2\.yaml/);

      // 2. Sai item_id tham chiếu chéo trong combat_p2.yaml
      const dirBadItem = copyWorld('bad-item');
      const cRaw = fs.readFileSync(path.join(dirBadItem, 'combat_p2.yaml'), 'utf8');
      fs.writeFileSync(
        path.join(dirBadItem, 'combat_p2.yaml'),
        cRaw.replace('scrap_metal: 3', 'nonexistent_item: 3')
      );
      expect(() => loadGameConfig(dirBadItem)).toThrow(/combat_p2\.yaml.*unknown item_id/);

      // 3. Sai zone_id tham chiếu chéo trong threats_p2.yaml
      const dirBadZone = copyWorld('bad-zone');
      const tRaw = fs.readFileSync(path.join(dirBadZone, 'threats_p2.yaml'), 'utf8');
      fs.writeFileSync(
        path.join(dirBadZone, 'threats_p2.yaml'),
        tRaw.replace('old_tenement: 8', 'ghost_zone: 8')
      );
      expect(() => loadGameConfig(dirBadZone)).toThrow(/threats_p2\.yaml.*unknown zone_exposure zone_id/);

      // 4. Blind Vault vượt trần sát thương Tier 1 (-15)
      const dirBadVault = copyWorld('bad-vault');
      const vRaw = fs.readFileSync(path.join(dirBadVault, 'blind_vault_fallback.yaml'), 'utf8');
      fs.writeFileSync(
        path.join(dirBadVault, 'blind_vault_fallback.yaml'),
        vRaw.replace('hp_delta: -10', 'hp_delta: -50')
      );
      expect(() => loadGameConfig(dirBadVault)).toThrow(/exceeds Tier 1 cap/);

      // 5. Fortify power_cost > 10 bị chặn chống softlock
      const dirBadFortify = copyWorld('bad-fortify');
      const fRaw = fs.readFileSync(path.join(dirBadFortify, 'combat_p2.yaml'), 'utf8');
      fs.writeFileSync(
        path.join(dirBadFortify, 'combat_p2.yaml'),
        fRaw.replace('power_cost: 4', 'power_cost: 15')
      );
      expect(() => loadGameConfig(dirBadFortify)).toThrow(/YAML validation failed in combat_p2\.yaml/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
