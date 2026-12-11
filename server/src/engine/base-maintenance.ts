import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { DomainError } from './errors.js';
import { consumeInventoryItem } from './expedition.js';
import { appendLedger } from './ledger.js';

export function fortifyBase(db: DatabaseSync, config: GameConfig, worldId: string, now: number): { defense_gain: number; power_cost: number; items: Record<string, number> } {
  const cost = config.phase2.combat.fortify_base;
  const base = db.prepare('SELECT power, defense, defense_max FROM base_resources WHERE world_id = ?').get(worldId) as { power: number; defense: number; defense_max: number };
  if (base.defense >= base.defense_max) throw new DomainError('ERR_ALREADY_MAX', 'Phòng thủ đã đạt tối đa.');
  if (base.power - cost.power_cost < config.resources.floor) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', 'Không đủ điện sau khi giữ sàn sinh tồn.');
  for (const [item, qty] of Object.entries(cost.items)) {
    const have = db.prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?').get(worldId, item) as { qty: number } | undefined;
    if (!have || have.qty < qty) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Không đủ ${item}.`);
  }
  db.prepare('UPDATE base_resources SET power = power - ?, defense = MIN(defense_max, defense + ?), updated_at_utc_ms = ? WHERE world_id = ?').run(cost.power_cost, cost.defense_gain, now, worldId);
  for (const [item, qty] of Object.entries(cost.items)) consumeInventoryItem(db, worldId, item, qty);
  appendLedger(db, { worldId, eventType: 'BASE_FORTIFIED', actorType: 'OPERATOR', location: 'base', facts: { defense_gain: Math.min(cost.defense_gain, base.defense_max - base.defense), power_cost: cost.power_cost, items: cost.items }, summaryShort: 'Đã gia cố phòng thủ Trạm 09.', occurredAtUtcMs: now });
  return { defense_gain: Math.min(cost.defense_gain, base.defense_max - base.defense), power_cost: cost.power_cost, items: cost.items };
}

export function repairBuilding(db: DatabaseSync, config: GameConfig, worldId: string, buildingId: string, now: number): { building_id: string; condition: string; power_cost: number; items: Record<string, number> } {
  const building = db.prepare('SELECT level, condition FROM buildings WHERE world_id = ? AND building_id = ?').get(worldId, buildingId) as { level: number; condition: 'INTACT' | 'DAMAGED' | 'CONTAMINATED' } | undefined;
  if (!building) throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy công trình.');
  if (building.condition === 'INTACT') throw new DomainError('ERR_ALREADY_REPAIRED', 'Công trình không cần sửa.');
  const bucket = building.condition === 'DAMAGED' ? config.phase2.combat.building_repair_costs.damaged : config.phase2.combat.building_repair_costs.contaminated;
  const cost = bucket[String(building.level) as keyof typeof bucket];
  if (!cost) throw new DomainError('ERR_INVALID_BUILDING_LEVEL', 'Cấp công trình không hợp lệ.');
  const power = db.prepare('SELECT power FROM base_resources WHERE world_id = ?').get(worldId) as { power: number };
  if (power.power - cost.power < config.resources.floor) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', 'Không đủ điện sau khi giữ sàn sinh tồn.');
  for (const [item, qty] of Object.entries(cost.items)) {
    const have = db.prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?').get(worldId, item) as { qty: number } | undefined;
    if (!have || have.qty < qty) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Không đủ ${item}.`);
  }
  db.prepare('UPDATE base_resources SET power = power - ?, updated_at_utc_ms = ? WHERE world_id = ?').run(cost.power, now, worldId);
  for (const [item, qty] of Object.entries(cost.items)) consumeInventoryItem(db, worldId, item, qty);
  db.prepare("UPDATE buildings SET condition = 'INTACT', updated_at_utc_ms = ? WHERE world_id = ? AND building_id = ?").run(now, worldId, buildingId);
  appendLedger(db, { worldId, eventType: 'BUILDING_REPAIRED', actorType: 'OPERATOR', location: 'base', facts: { building_id: buildingId, previous_condition: building.condition, power_cost: cost.power, items: cost.items }, summaryShort: `Đã sửa ${buildingId}; công trình hoạt động bình thường.`, occurredAtUtcMs: now });
  return { building_id: buildingId, condition: 'INTACT', power_cost: cost.power, items: cost.items };
}
