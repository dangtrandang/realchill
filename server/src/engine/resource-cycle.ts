import type { DatabaseSync } from 'node:sqlite';
import type { BuildingCondition } from '../config/schemas.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { appendLedger } from './ledger.js';

export type { BuildingCondition };

export interface BaseResourcesRow {
  world_id: string;
  water: number;
  food: number;
  power: number;
  defense: number;
  water_max: number;
  food_max: number;
  power_max: number;
  defense_max: number;
  updated_at_utc_ms: number;
}

export function getBuildingLevels(
  db: DatabaseSync,
  worldId: string
): Record<string, number> {
  const rows = db
    .prepare('SELECT building_id, level FROM buildings WHERE world_id = ?')
    .all(worldId) as Array<{ building_id: string; level: number }>;
  const map: Record<string, number> = {};
  for (const r of rows) {
    map[r.building_id] = r.level;
  }
  return map;
}

export function getBuildingConditions(
  db: DatabaseSync,
  worldId: string
): Record<string, BuildingCondition> {
  const rows = db
    .prepare('SELECT building_id, condition FROM buildings WHERE world_id = ?')
    .all(worldId) as Array<{ building_id: string; condition: BuildingCondition }>;
  const map: Record<string, BuildingCondition> = {};
  for (const r of rows) {
    map[r.building_id] = r.condition;
  }
  return map;
}

export function recomputeHibernationState(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  nowUtcMs: number
): boolean {
  const res = db
    .prepare('SELECT water, food, power FROM base_resources WHERE world_id = ?')
    .get(worldId) as { water: number; food: number; power: number };
  const floor = config.resources.floor;
  const hibernating = res.water <= floor || res.food <= floor || res.power <= floor;

  db.prepare('UPDATE worlds SET is_hibernating = ? WHERE id = ?').run(
    hibernating ? 1 : 0,
    worldId
  );

  const purifierStatus = res.power > floor ? 'ACTIVE' : 'PAUSED_HIBERNATION';
  const gardenStatus = res.power > floor && res.water > floor ? 'ACTIVE' : 'PAUSED_HIBERNATION';

  // CHỈ cập nhật cột status (ACTIVE | PAUSED_HIBERNATION); TUYỆT ĐỐI không ghi đè cột condition.
  const updateBld = db.prepare(
    'UPDATE buildings SET status = ?, updated_at_utc_ms = ? WHERE world_id = ? AND building_id = ?'
  );
  updateBld.run('ACTIVE', nowUtcMs, worldId, 'solar_grid');
  updateBld.run('ACTIVE', nowUtcMs, worldId, 'radio_station');
  updateBld.run('ACTIVE', nowUtcMs, worldId, 'workbench');
  updateBld.run(purifierStatus, nowUtcMs, worldId, 'water_purifier');
  updateBld.run(gardenStatus, nowUtcMs, worldId, 'hydroponic_garden');

  return hibernating;
}

/**
 * Thực thi 1 chu kỳ Daily Heartbeat (06:00 GMT+7).
 * - solar_grid LUÔN sản xuất điện để căn cứ luôn có đường phục hồi.
 * - water_purifier sản xuất khi power > floor (10).
 * - hydroponic_garden sản xuất khi power > floor && water > floor.
 * - Tiêu hao thụ động không kéo tài nguyên xuống dưới floor (10) và không kéo âm.
 * - Tự thoát ngủ đông khi cả 3 tài nguyên > floor.
 */
export function applyDailyHeartbeat(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  heartbeatUtcMs: number,
  dayKey: string,
  logToLedger = true,
  weatherModifiers?: {
    water_drain_delta: number;
    food_drain_delta: number;
    power_prod_delta: number;
  }
): {
  water: number;
  food: number;
  power: number;
  isHibernating: boolean;
} {
  const res = db
    .prepare('SELECT * FROM base_resources WHERE world_id = ?')
    .get(worldId) as unknown as BaseResourcesRow;
  const levels = getBuildingLevels(db, worldId);
  const conditions = getBuildingConditions(db, worldId);
  const floor = config.resources.floor;
  const condMult = config.phase2.combat.damaged_output_multiplier;

  const applyCondition = (rawOut: number, cond?: BuildingCondition) =>
    cond && cond !== 'INTACT' ? Math.floor(rawOut * condMult) : rawOut;

  const solarLv = String(levels.solar_grid ?? 1);
  const purifierLv = String(levels.water_purifier ?? 1);
  const gardenLv = String(levels.hydroponic_garden ?? 1);

  const solarOut = applyCondition(
    Math.max(0, (config.buildings.solar_grid?.levels[solarLv]?.power_per_day ?? 6) + (weatherModifiers?.power_prod_delta ?? 0)),
    conditions.solar_grid
  );
  const purifierOut = applyCondition(
    config.buildings.water_purifier?.levels[purifierLv]?.water_per_day ?? 4,
    conditions.water_purifier
  );
  const gardenOut = applyCondition(
    config.buildings.hydroponic_garden?.levels[gardenLv]?.food_per_day ?? 4,
    conditions.hydroponic_garden
  );

  // Bước 2: Sản xuất thụ động (solar_grid luôn hoạt động để tạo đường phục hồi)
  let nextPower = Math.min(res.power_max, res.power + solarOut);
  const purifierProduced = nextPower > floor ? purifierOut : 0;
  let nextWater =
    purifierProduced > 0 ? Math.min(res.water_max, res.water + purifierProduced) : res.water;
  const gardenProduced = nextPower > floor && nextWater > floor ? gardenOut : 0;
  let nextFood =
    gardenProduced > 0 ? Math.min(res.food_max, res.food + gardenProduced) : res.food;

  // Bước 3: Tiêu hao thụ động & Bảo vệ sàn Realchill (không kéo dưới 10 và không kéo âm)
  const drain = config.resources.daily_drain;
  nextWater = nextWater > floor ? Math.max(floor, nextWater - Math.max(0, drain.water + (weatherModifiers?.water_drain_delta ?? 0))) : nextWater;
  nextFood = nextFood > floor ? Math.max(floor, nextFood - Math.max(0, drain.food + (weatherModifiers?.food_drain_delta ?? 0))) : nextFood;
  nextPower = nextPower > floor ? Math.max(floor, nextPower - drain.power) : nextPower;

  db.prepare(
    `UPDATE base_resources
     SET water = ?, food = ?, power = ?, updated_at_utc_ms = ?
     WHERE world_id = ?`
  ).run(nextWater, nextFood, nextPower, heartbeatUtcMs, worldId);

  db.prepare('UPDATE worlds SET last_heartbeat_day = ? WHERE id = ?').run(dayKey, worldId);

  const isHibernating = recomputeHibernationState(db, config, worldId, heartbeatUtcMs);

  if (logToLedger) {
    appendLedger(db, {
      worldId,
      eventType: 'DAILY_HEARTBEAT',
      actorType: 'SYSTEM',
      location: 'base',
      facts: {
        day_key: dayKey,
        produced: { power: solarOut, water: purifierProduced, food: gardenProduced },
      },
      outcome: { water: nextWater, food: nextFood, power: nextPower, is_hibernating: isHibernating },
      summaryShort: isHibernating
        ? `Ngày ${dayKey}: Trạm 09 vào chế độ Ngủ đông tiết kiệm.`
        : `Ngày ${dayKey}: Nước ${Math.round(nextWater)}, Lương ${Math.round(nextFood)}, Điện ${Math.round(nextPower)}.`,
      occurredAtUtcMs: heartbeatUtcMs,
    });
  }

  return { water: nextWater, food: nextFood, power: nextPower, isHibernating };
}

export function applyIdleScavengerRecovery(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  elapsedRealMs: number,
  timeScale: number
): void {
  if (elapsedRealMs <= 0) return;

  const world = db
    .prepare('SELECT is_hibernating FROM worlds WHERE id = ?')
    .get(worldId) as { is_hibernating: number };
  const scav = db
    .prepare("SELECT id, stamina, radiation FROM scavengers WHERE world_id = ? AND status = 'IDLE'")
    .get(worldId) as { id: string; stamina: number; radiation: number } | undefined;
  if (!scav) return;

  const res = db
    .prepare('SELECT power FROM base_resources WHERE world_id = ?')
    .get(worldId) as { power: number };
  const levels = getBuildingLevels(db, worldId);
  const gameHours = (elapsedRealMs * Math.max(1, timeScale)) / (3600 * 1000);

  const cap = world.is_hibernating
    ? config.resources.idle_recovery.hibernating_stamina_cap
    : config.resources.idle_recovery.normal_stamina_cap;
  const gain = gameHours * config.resources.idle_recovery.stamina_per_hour;
  const nextStamina =
    scav.stamina <= cap
      ? Math.min(cap, scav.stamina + gain)
      : scav.stamina; // Nếu đang > 60 trước lúc ngủ đông thì giữ nguyên, không trừ ngược

  let nextRad = scav.radiation;
  if ((levels.water_purifier ?? 1) >= 3 && res.power > config.resources.floor) {
    nextRad = Math.max(
      0,
      scav.radiation - gameHours * config.resources.idle_recovery.radiation_decay_per_hour_lv3_purifier
    );
  }

  if (nextStamina !== scav.stamina || nextRad !== scav.radiation) {
    db.prepare('UPDATE scavengers SET stamina = ?, radiation = ? WHERE id = ?').run(
      nextStamina,
      nextRad,
      scav.id
    );
  }
}
