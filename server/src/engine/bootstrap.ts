import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import type { BackgroundId } from '../config/schemas.js';
import { getHeartbeatDayKey } from '../clock/game-clock.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';
import { rollAndInsertGear } from './gear.js';
import { appendLedger } from './ledger.js';
import { ensureBlindVaultFallback } from './blind-vault.js';

export function bootstrapWorld(
  db: DatabaseSync,
  config: GameConfig,
  options: {
    worldId?: string;
    protocolWorldId?: string;
    worldSeed?: string;
    nowUtcMs?: number;
    resetExisting?: boolean;
  } = {}
): { worldId: string; protocolWorldId: string; worldSeed: string } {
  const worldId = options.worldId ?? 'default';
  const nowUtcMs = options.nowUtcMs ?? Date.now();
  const worldSeed =
    options.worldSeed?.trim() || config.bootstrap.world_seed || crypto.randomUUID();
  let protocolWorldId = options.protocolWorldId ?? crypto.randomUUID();
  let preservedTokens: Array<{
    id: string; device_id: string; device_type: string; label: string; token_hash: string;
    created_at_utc_ms: number; last_used_at_utc_ms: number | null; revoked_at_utc_ms: number | null;
  }> = [];
  let preservedWebSessions: Array<{
    session_id_hash: string; created_at_utc_ms: number; expires_at_utc_ms: number;
    revoked_at_utc_ms: number | null; user_agent: string | null;
  }> = [];

  const hasProtocolWorldId = (db.prepare('PRAGMA table_info(worlds)').all() as Array<{ name: string }>).some(
    (column) => column.name === 'protocol_world_id'
  );
  if (!hasProtocolWorldId) protocolWorldId = 'default';

  if (options.resetExisting) {
    const existing = hasProtocolWorldId
      ? db.prepare('SELECT protocol_world_id FROM worlds WHERE id = ?').get(worldId) as { protocol_world_id: string } | undefined
      : undefined;
    if (existing) {
      protocolWorldId = options.protocolWorldId ?? crypto.randomUUID();
      preservedTokens = db.prepare('SELECT * FROM device_tokens WHERE world_id = ?').all(worldId) as typeof preservedTokens;
      preservedWebSessions = db.prepare('SELECT * FROM web_sessions WHERE world_id = ?').all(worldId) as typeof preservedWebSessions;
    }
    db.prepare('DELETE FROM worlds WHERE id = ?').run(worldId);
  } else {
    const existing = db.prepare(hasProtocolWorldId
      ? 'SELECT world_seed, protocol_world_id FROM worlds WHERE id = ?'
      : 'SELECT world_seed FROM worlds WHERE id = ?').get(worldId) as
      | { world_seed: string; protocol_world_id?: string }
      | undefined;
    if (existing) {
      return { worldId, protocolWorldId: existing.protocol_world_id ?? 'default', worldSeed: existing.world_seed };
    }
  }

  const heartbeatDay = getHeartbeatDayKey(
    nowUtcMs,
    config.resources.heartbeat_hour_local,
    config.resources.heartbeat_minute_local
  );

  if (hasProtocolWorldId) {
    db.prepare(`
      INSERT INTO worlds (
        id, world_seed, state_rev, created_at_utc_ms, last_advanced_at_utc_ms,
        last_heartbeat_day, time_scale, waiting_order_timeout_hours, is_hibernating, config_version,
        protocol_world_id
      ) VALUES (?, ?, 1, ?, ?, ?, 1.0, 36, 0, '1.0', ?)
    `).run(worldId, worldSeed, nowUtcMs, nowUtcMs, heartbeatDay, protocolWorldId);
  } else {
    db.prepare(`
      INSERT INTO worlds (
        id, world_seed, state_rev, created_at_utc_ms, last_advanced_at_utc_ms,
        last_heartbeat_day, time_scale, waiting_order_timeout_hours, is_hibernating, config_version
      ) VALUES (?, ?, 1, ?, ?, ?, 1.0, 36, 0, '1.0')
    `).run(worldId, worldSeed, nowUtcMs, nowUtcMs, heartbeatDay);
  }

  const restoreToken = db.prepare(`
    INSERT INTO device_tokens (id, world_id, device_id, device_type, label, token_hash,
      created_at_utc_ms, last_used_at_utc_ms, revoked_at_utc_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const token of preservedTokens) {
    restoreToken.run(token.id, worldId, token.device_id, token.device_type, token.label,
      token.token_hash, token.created_at_utc_ms, token.last_used_at_utc_ms, token.revoked_at_utc_ms);
  }
  const restoreSession = db.prepare(`
    INSERT INTO web_sessions (session_id_hash, world_id, created_at_utc_ms, expires_at_utc_ms,
      revoked_at_utc_ms, user_agent)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const session of preservedWebSessions) {
    restoreSession.run(session.session_id_hash, worldId, session.created_at_utc_ms,
      session.expires_at_utc_ms, session.revoked_at_utc_ms, session.user_agent);
  }

  const r = config.bootstrap.resources;
  db.prepare(`
    INSERT INTO base_resources (
      world_id, water, food, power, defense,
      water_max, food_max, power_max, defense_max, updated_at_utc_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    worldId,
    r.water,
    r.food,
    r.power,
    r.defense,
    r.water_max,
    r.food_max,
    r.power_max,
    r.defense_max,
    nowUtcMs
  );

  const insertBld = db.prepare(
    'INSERT INTO buildings (world_id, building_id, level, status, updated_at_utc_ms) VALUES (?, ?, ?, ?, ?)'
  );
  for (const [bId, level] of Object.entries(config.bootstrap.buildings)) {
    insertBld.run(worldId, bId, level, 'ACTIVE', nowUtcMs);
  }

  const insertZone = db.prepare(
    'INSERT INTO zone_unlocks (world_id, zone_id, unlocked_at_utc_ms) VALUES (?, ?, ?)'
  );
  for (const zId of config.bootstrap.unlocked_zones) {
    insertZone.run(worldId, zId, nowUtcMs);
  }

  const insertInv = db.prepare(
    'INSERT INTO inventory_stacks (world_id, item_id, qty) VALUES (?, ?, ?)'
  );
  for (const [itemId, qty] of Object.entries(config.bootstrap.inventory)) {
    if (qty > 0) insertInv.run(worldId, itemId, qty);
  }

  const rng = DeterministicRng.derive(worldSeed, 'bootstrap_scavenger', 'gen_1', 0);
  const bgIds = Object.keys(config.backgrounds) as BackgroundId[];
  const bgId = rng.pickOne(bgIds);
  const scavName = rng.pickOne(config.candidateNames);
  const scavId = `scav_${crypto.createHash('sha256').update(`${worldSeed}:gen1`).digest('hex').slice(0, 12)}`;

  const starterGear = rollAndInsertGear(db, config, {
    worldId,
    slot: config.bootstrap.starter_gear.slot,
    rarity: config.bootstrap.starter_gear.rarity,
    templateId: config.bootstrap.starter_gear.template_id,
    rollSeed: `${worldSeed}:bootstrap_gear:gen_1`,
    location: 'EQUIPPED',
    nowUtcMs,
  });

  db.prepare(`
    INSERT INTO scavengers (
      id, world_id, generation_no, name, background_id, status,
      hp, stamina, radiation, morale,
      weapon_gear_id, armor_gear_id, accessory_gear_id,
      died_zone_id, recruited_at_utc_ms, died_at_utc_ms
    ) VALUES (?, ?, 1, ?, ?, 'IDLE', 100, 100, 0, 75, ?, NULL, NULL, NULL, ?, NULL)
  `).run(scavId, worldId, scavName, bgId, starterGear.id, nowUtcMs);

  // Seed one reserve candidate so the starter can grow a roster before their first death.
  const reserveRng = DeterministicRng.derive(worldSeed, 'bootstrap_candidate', 'gen_2', 0);
  const reserveBackgrounds = reserveRng.pickUnique(bgIds.filter((id) => id !== bgId), 1);
  const reserveNames = config.candidateNames.filter((name) => name !== scavName);
  const reserveBackground = reserveBackgrounds[0] ?? bgId;
  const reserveName = reserveRng.pickOne(reserveNames.length > 0 ? reserveNames : config.candidateNames);
  const reserveId = `cand_${crypto.createHash('sha256').update(`${worldSeed}:gen2:reserve`).digest('hex').slice(0, 12)}`;
  db.prepare(`
    INSERT INTO scavengers (
      id, world_id, generation_no, name, background_id, status,
      hp, stamina, radiation, morale
    ) VALUES (?, ?, 2, ?, ?, 'CANDIDATE', 100, 100, 0, 75)
  `).run(reserveId, worldId, reserveName, reserveBackground);

  const hasVaultTable = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'blind_vault_entries'").get() as { name: string } | undefined);
  if (hasVaultTable) ensureBlindVaultFallback(db, config, worldId, nowUtcMs);

  appendLedger(db, {
    worldId,
    eventType: 'WORLD_BOOTSTRAPPED',
    actorType: 'SYSTEM',
    actorId: scavId,
    location: 'base',
    seed: worldSeed,
    facts: { scavenger_name: scavName, background_id: bgId, starter_gear: starterGear.id },
    summaryShort: `Trạm 09 khởi động. ${scavName} (${config.backgrounds[bgId]?.name ?? bgId}) sẵn sàng.`,
    occurredAtUtcMs: nowUtcMs,
  });

  return { worldId, protocolWorldId, worldSeed };
}
