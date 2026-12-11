import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { DomainError } from './errors.js';
import { computeGearBonuses, getEquippedGearRows } from './gear.js';
import { consumeInventoryItem, addInventoryItem } from './expedition.js';
import { appendLedger } from './ledger.js';
import { resolveBaseCrisis, type CrisisTactic } from './combat-resolver-v2.js';
import { promoteFrozenCrisis } from './threat-crisis.js';

export function resolveCrisis(db: DatabaseSync, config: GameConfig, worldId: string, crisisId: string, tactic: CrisisTactic, now: number): Record<string, unknown> {
  const crisis = db.prepare("SELECT * FROM crises WHERE world_id = ? AND id = ? AND status = 'CRISIS_PENDING'").get(worldId, crisisId) as { id: string; threat_system: 'mutant_beast' | 'mutant_flora' | 'roaming_raiders'; severity: number; cause_chain_key: string; created_at_utc_ms: number } | undefined;
  if (!crisis) throw new DomainError('ERR_NOT_FOUND', 'Khủng hoảng không còn chờ xử lý.');
  if (tactic === 'NEGOTIATE') throw new DomainError('ERR_ACTION_UNAVAILABLE', 'Đàm phán chưa có giá cống nạp được chốt trong cấu hình.');
  const threat = config.phase2.threats[crisis.threat_system]!;
  if (tactic === 'COUNTERMEASURE') {
    const base = db.prepare('SELECT power FROM base_resources WHERE world_id = ?').get(worldId) as { power: number };
    if (base.power - threat.mitigation.power_cost < config.resources.floor) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', 'Không đủ điện sau khi giữ sàn sinh tồn.');
    for (const [item, qty] of Object.entries(threat.mitigation.items)) {
      const have = db.prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?').get(worldId, item) as { qty: number } | undefined;
      if (!have || have.qty < qty) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Không đủ ${item}.`);
    }
    db.prepare('UPDATE base_resources SET power = power - ? WHERE world_id = ?').run(threat.mitigation.power_cost, worldId);
    for (const [item, qty] of Object.entries(threat.mitigation.items)) consumeInventoryItem(db, worldId, item, qty);
  }
  const base = db.prepare('SELECT defense, defense_max FROM base_resources WHERE world_id = ?').get(worldId) as { defense: number; defense_max: number };
  const world = db.prepare('SELECT world_seed FROM worlds WHERE id = ?').get(worldId) as { world_seed: string };
  const scavenger = db.prepare("SELECT * FROM scavengers WHERE world_id = ? AND status = 'IDLE' AND hp > 30 ORDER BY hp DESC, recruited_at_utc_ms LIMIT 1").get(worldId) as {
    id: string; hp: number; radiation: number; background_id: string; weapon_gear_id: string | null; armor_gear_id: string | null; accessory_gear_id: string | null;
  } | undefined;
  let defender: { hp: number; combatPower: number; evasion: number; radResist: number } | null = null;
  let bonuses = { combat_power: 0, evasion: 0, rad_resist: 0 };
  if (scavenger && getEquippedGearRows(db, scavenger).some((g) => g.durability > 0)) {
    bonuses = computeGearBonuses(db, config, scavenger);
    const background = config.backgrounds[scavenger.background_id as keyof typeof config.backgrounds];
    defender = { hp: scavenger.hp, combatPower: bonuses.combat_power * (1 + (background?.modifiers.combat_power_pct ?? 0) / 100), evasion: bonuses.evasion, radResist: bonuses.rad_resist };
  }
  const rngSeed = `${world.world_seed}:crisis:${crisis.id}:${tactic}`;
  const state = db.prepare('SELECT prepared_mitigation_pct FROM threat_states WHERE world_id = ? AND threat_system = ?').get(worldId, crisis.threat_system) as { prepared_mitigation_pct: number } | undefined;
  const outcome = resolveBaseCrisis(config, { threatSystem: crisis.threat_system, severity: crisis.severity, tactic, baseDefense: base.defense, defenseMax: base.defense_max, defender, mitigationPct: state?.prepared_mitigation_pct ?? 0, seed: rngSeed });
  const floor = config.resources.floor;
  const resources = db.prepare('SELECT water, food, power FROM base_resources WHERE world_id = ?').get(worldId) as { water: number; food: number; power: number };
  const loss = outcome.result === 'VICTORY' ? 0 : outcome.result === 'PARTIAL_WIN' ? 4 : 8;
  const takeWater = Math.min(loss, Math.max(0, resources.water - floor));
  const takeFood = Math.min(loss, Math.max(0, resources.food - floor));
  db.prepare('UPDATE base_resources SET defense = MAX(0, MIN(defense_max, defense + ?)), water = water - ?, food = food - ?, power = power - ?, updated_at_utc_ms = ? WHERE world_id = ?')
    .run(outcome.defenseDelta, takeWater, takeFood, Math.min(3, Math.max(0, resources.power - floor)), now, worldId);
  if (scavenger && outcome.hpDelta) {
    const hp = Math.max(config.phase2.combat.base_defender_hp_floor, scavenger.hp + outcome.hpDelta);
    db.prepare('UPDATE scavengers SET hp = ?, radiation = MIN(100, radiation + ?) WHERE id = ?').run(hp, outcome.radiationDelta, scavenger.id);
  }
  if (outcome.damagedBuildingId && outcome.buildingCondition) {
    db.prepare('UPDATE buildings SET condition = ?, updated_at_utc_ms = ? WHERE world_id = ? AND building_id = ?').run(outcome.buildingCondition, now, worldId, outcome.damagedBuildingId);
  }
  for (const [item, qty] of Object.entries(outcome.lootItems)) addInventoryItem(db, config, worldId, item, qty, now);
  db.prepare("UPDATE crises SET status = 'RESOLVED', resolved_at_utc_ms = ? WHERE id = ?").run(now, crisis.id);
  const cooldownUntil = now + threat.cooldown_hours * 3_600_000;
  db.prepare('INSERT INTO threat_cooldowns (world_id, threat_system, cooldown_until_utc_ms) VALUES (?, ?, ?) ON CONFLICT(world_id, threat_system) DO UPDATE SET cooldown_until_utc_ms = excluded.cooldown_until_utc_ms').run(worldId, crisis.threat_system, cooldownUntil);
  db.prepare("UPDATE threat_states SET state = 'COOLDOWN_48H', pressure = 0, severity = 1, cause_chain_key = NULL, prepared_mitigation_pct = 0, updated_at_utc_ms = ? WHERE world_id = ? AND threat_system = ?").run(now, worldId, crisis.threat_system);
  appendLedger(db, { worldId, eventType: 'CRISIS_RESOLVED', actorType: 'OPERATOR', location: 'base', seed: rngSeed, outcome: { ...outcome }, facts: { crisis_id: crisis.id, threat_system: crisis.threat_system, tactic, cooldown_until_utc_ms: cooldownUntil }, summaryShort: `Khủng hoảng ${crisis.threat_system} kết thúc: ${outcome.result}.`, occurredAtUtcMs: now });
  const worldRow = db.prepare('SELECT time_scale FROM worlds WHERE id = ?').get(worldId) as { time_scale: number };
  promoteFrozenCrisis(db, config, worldId, now, worldRow.time_scale);
  return { crisis_id: crisis.id, ...outcome, defender_id: scavenger?.id ?? null, cooldown_until_utc_ms: cooldownUntil };
}
