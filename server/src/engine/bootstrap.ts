import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import type { BackgroundId } from '../config/schemas.js';
import { getHeartbeatDayKey } from '../clock/game-clock.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';
import { rollAndInsertGear } from './gear.js';
import { appendLedger } from './ledger.js';

export function bootstrapWorld(
  db: DatabaseSync,
  config: GameConfig,
  options: {
    worldId?: string;
    worldSeed?: string;
    nowUtcMs?: number;
    resetExisting?: boolean;
  } = {}
): { worldId: string; worldSeed: string } {
  const worldId = options.worldId ?? 'default';
  const nowUtcMs = options.nowUtcMs ?? Date.now();
  const worldSeed =
    options.worldSeed?.trim() || config.bootstrap.world_seed || crypto.randomUUID();

  if (options.resetExisting) {
    db.prepare('DELETE FROM worlds WHERE id = ?').run(worldId);
  } else {
    const existing = db.prepare('SELECT world_seed FROM worlds WHERE id = ?').get(worldId) as
      | { world_seed: string }
      | undefined;
    if (existing) {
      return { worldId, worldSeed: existing.world_seed };
    }
  }

  const heartbeatDay = getHeartbeatDayKey(
    nowUtcMs,
    config.resources.heartbeat_hour_local,
    config.resources.heartbeat_minute_local
  );

  db.prepare(`
    INSERT INTO worlds (
      id, world_seed, state_rev, created_at_utc_ms, last_advanced_at_utc_ms,
      last_heartbeat_day, time_scale, waiting_order_timeout_hours, is_hibernating, config_version
    ) VALUES (?, ?, 1, ?, ?, ?, 1.0, 36, 0, '1.0')
  `).run(worldId, worldSeed, nowUtcMs, nowUtcMs, heartbeatDay);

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

  return { worldId, worldSeed };
}
