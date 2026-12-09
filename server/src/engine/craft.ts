import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import type { BuildingId, GearSlot } from '../config/schemas.js';
import { DomainError } from './errors.js';
import {
  addInventoryItem,
  consumeInventoryItem,
  getActiveScavenger,
} from './expedition.js';
import { type GearRow, rollAndInsertGear } from './gear.js';
import { appendLedger, truncateSummary } from './ledger.js';
import { getBuildingLevels, recomputeHibernationState } from './resource-cycle.js';

export function useItem(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  itemId: string,
  nowUtcMs: number
): void {
  const item = config.items[itemId];
  if (!item || !item.usable || (!item.effects && itemId !== 'story_tape')) {
    throw new DomainError('ERR_INVALID_PAYLOAD', `Vật phẩm không thể sử dụng trực tiếp: ${itemId}`, 400);
  }

  if (itemId === 'story_tape') {
    const decodedRows = db
      .prepare('SELECT tape_id FROM decoded_tapes WHERE world_id = ?')
      .all(worldId) as Array<{ tape_id: string }>;
    const decodedSet = new Set(decodedRows.map((r) => r.tape_id));
    const nextTape = config.storyTapes.find((t) => !decodedSet.has(t.id));
    if (!nextTape) {
      throw new DomainError(
        'ERR_STALE_COMMAND',
        'Toàn bộ băng ghi âm hồ sơ thực địa đã được giải mã.'
      );
    }

    consumeInventoryItem(db, worldId, 'story_tape', 1);
    db.prepare(
      'INSERT INTO decoded_tapes (world_id, tape_id, decoded_at_utc_ms) VALUES (?, ?, ?)'
    ).run(worldId, nextTape.id, nowUtcMs);

    appendLedger(db, {
      worldId,
      eventType: 'STORY_TAPE_DECODED',
      actorType: 'OPERATOR',
      location: 'base',
      facts: { tape_id: nextTape.id, code: nextTape.code, title: nextTape.title },
      outcome: { location: nextTape.location, content: nextTape.content },
      summaryShort: truncateSummary(`Giải mã ${nextTape.code} (${nextTape.title}): ${nextTape.content}`),
      occurredAtUtcMs: nowUtcMs,
    });
    return;
  }

  const eff = item.effects!;
  const affectsScavengerOnly =
    eff.base_water === undefined &&
    eff.base_food === undefined &&
    (eff.scavenger_hp !== undefined ||
      eff.scavenger_stamina !== undefined ||
      eff.scavenger_radiation !== undefined ||
      eff.scavenger_morale !== undefined);

  const scav = getActiveScavenger(db, worldId);
  if (affectsScavengerOnly) {
    if (!scav) throw new DomainError('ERR_SCAVENGER_DEAD', 'Không có Scavenger để dùng vật phẩm.');
    if (scav.status !== 'IDLE') {
      throw new DomainError('ERR_SCAVENGER_BUSY', 'Chỉ có thể dùng đồ hồi phục cho Scavenger khi đang ở trạm.');
    }
  }

  consumeInventoryItem(db, worldId, itemId, 1);

  if (eff.base_water || eff.base_food) {
    const res = db
      .prepare('SELECT water, food, water_max, food_max FROM base_resources WHERE world_id = ?')
      .get(worldId) as { water: number; food: number; water_max: number; food_max: number };
    const nextWater = Math.min(res.water_max, res.water + (eff.base_water ?? 0));
    const nextFood = Math.min(res.food_max, res.food + (eff.base_food ?? 0));
    db.prepare(
      'UPDATE base_resources SET water = ?, food = ?, updated_at_utc_ms = ? WHERE world_id = ?'
    ).run(nextWater, nextFood, nowUtcMs, worldId);
    recomputeHibernationState(db, config, worldId, nowUtcMs);
  }

  if (scav && scav.status === 'IDLE') {
    const bg = config.backgrounds[scav.background_id];
    const medMult = 1 + (bg?.modifiers.med_effect_bonus_pct ?? 0) / 100;
    const hpGain = eff.scavenger_hp ? Math.round(eff.scavenger_hp * medMult) : 0;
    const radDelta = eff.scavenger_radiation ? Math.round(eff.scavenger_radiation * medMult) : 0;

    const nextHp = Math.max(0, Math.min(100, scav.hp + hpGain));
    const nextStam = Math.max(0, Math.min(100, scav.stamina + (eff.scavenger_stamina ?? 0)));
    const nextRad = Math.max(0, Math.min(100, scav.radiation + radDelta));
    const nextMor = Math.max(0, Math.min(100, scav.morale + (eff.scavenger_morale ?? 0)));

    db.prepare(
      'UPDATE scavengers SET hp = ?, stamina = ?, radiation = ?, morale = ? WHERE id = ?'
    ).run(nextHp, nextStam, nextRad, nextMor, scav.id);
  }

  appendLedger(db, {
    worldId,
    eventType: 'ITEM_USED',
    actorType: 'OPERATOR',
    actorId: scav?.id ?? null,
    location: 'base',
    facts: { item_id: itemId },
    summaryShort: truncateSummary(`Đã sử dụng ${item.name}.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

function slotColumn(slot: GearSlot): 'weapon_gear_id' | 'armor_gear_id' | 'accessory_gear_id' {
  if (slot === 'weapon') return 'weapon_gear_id';
  if (slot === 'armor') return 'armor_gear_id';
  return 'accessory_gear_id';
}

export function equipGear(
  db: DatabaseSync,
  worldId: string,
  gearId: string,
  nowUtcMs: number
): void {
  const scav = getActiveScavenger(db, worldId);
  if (!scav) throw new DomainError('ERR_SCAVENGER_DEAD', 'Cần tuyển Scavenger trước.');
  if (scav.status !== 'IDLE') {
    throw new DomainError('ERR_SCAVENGER_BUSY', 'Không thể đổi trang bị khi đang đi thám hiểm.');
  }

  const gear = db
    .prepare('SELECT * FROM gear_items WHERE id = ? AND world_id = ?')
    .get(gearId, worldId) as GearRow | undefined;
  if (!gear || gear.location !== 'STASH') {
    throw new DomainError('ERR_STALE_COMMAND', 'Trang bị không nằm trong kho Trạm 09.');
  }

  const col = slotColumn(gear.slot);
  const currentlyEquippedId = scav[col];
  if (currentlyEquippedId) {
    db.prepare("UPDATE gear_items SET location = 'STASH' WHERE id = ?").run(currentlyEquippedId);
  }

  db.prepare("UPDATE gear_items SET location = 'EQUIPPED' WHERE id = ?").run(gear.id);
  db.prepare(`UPDATE scavengers SET ${col} = ? WHERE id = ?`).run(gear.id, scav.id);

  appendLedger(db, {
    worldId,
    eventType: 'GEAR_EQUIPPED',
    actorType: 'OPERATOR',
    actorId: scav.id,
    location: 'base',
    facts: { gear_id: gear.id, slot: gear.slot },
    summaryShort: truncateSummary(`${scav.name} trang bị ${gear.name}.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

export function unequipGear(
  db: DatabaseSync,
  worldId: string,
  slot: GearSlot,
  nowUtcMs: number
): void {
  const scav = getActiveScavenger(db, worldId);
  if (!scav) throw new DomainError('ERR_SCAVENGER_DEAD', 'Cần tuyển Scavenger trước.');
  if (scav.status !== 'IDLE') {
    throw new DomainError('ERR_SCAVENGER_BUSY', 'Không thể tháo trang bị khi đang đi thám hiểm.');
  }

  const col = slotColumn(slot);
  const currentId = scav[col];
  if (!currentId) {
    throw new DomainError('ERR_STALE_COMMAND', `Ô ${slot} hiện đang trống.`);
  }

  db.prepare("UPDATE gear_items SET location = 'STASH' WHERE id = ?").run(currentId);
  db.prepare(`UPDATE scavengers SET ${col} = NULL WHERE id = ?`).run(scav.id);

  appendLedger(db, {
    worldId,
    eventType: 'GEAR_UNEQUIPPED',
    actorType: 'OPERATOR',
    actorId: scav.id,
    location: 'base',
    facts: { gear_id: currentId, slot },
    summaryShort: truncateSummary(`${scav.name} tháo trang bị ô ${slot}.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

export function repairGear(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  gearId: string,
  method: 'repair_kit' | 'workbench',
  nowUtcMs: number
): void {
  const gear = db
    .prepare('SELECT * FROM gear_items WHERE id = ? AND world_id = ?')
    .get(gearId, worldId) as GearRow | undefined;
  if (!gear || gear.location === 'CORPSE_BEACON') {
    throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy trang bị hợp lệ để sửa.', 404);
  }
  if (gear.durability >= gear.max_durability) {
    throw new DomainError('ERR_STALE_COMMAND', 'Trang bị vẫn còn nguyên độ bền.');
  }

  if (method === 'repair_kit') {
    consumeInventoryItem(db, worldId, 'repair_kit', 1);
  } else {
    const levels = getBuildingLevels(db, worldId);
    const wbLv = String(levels.workbench ?? 1);
    const discountPct = config.buildings.workbench?.levels[wbLv]?.repair_discount_pct ?? 0;
    for (const [ingId, baseQty] of Object.entries(config.workbenchRepairCost.ingredients)) {
      const qty = Math.max(1, Math.round(baseQty * (1 - discountPct / 100)));
      consumeInventoryItem(db, worldId, ingId, qty);
    }
  }

  db.prepare('UPDATE gear_items SET durability = max_durability WHERE id = ?').run(gear.id);

  appendLedger(db, {
    worldId,
    eventType: 'GEAR_REPAIRED',
    actorType: 'OPERATOR',
    location: 'base',
    facts: { gear_id: gear.id, method },
    summaryShort: truncateSummary(`Đã sửa ${gear.name} về ${gear.max_durability}/${gear.max_durability}.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

export function craftItem(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  recipeId: string,
  nowUtcMs: number
): void {
  const recipe = config.recipes[recipeId];
  if (!recipe) {
    throw new DomainError('ERR_NOT_FOUND', `Công thức không tồn tại: ${recipeId}`, 404);
  }
  const levels = getBuildingLevels(db, worldId);
  const wbLv = levels.workbench ?? 1;
  if (wbLv < recipe.workbench_level) {
    throw new DomainError(
      'ERR_INSUFFICIENT_RESOURCES',
      `Cần Bàn Chế Tạo Lv${recipe.workbench_level} để chế ${recipe.name}.`
    );
  }

  const powerCost = recipe.power_cost ?? 0;
  let currentPower = 0;
  if (powerCost > 0) {
    const res = db
      .prepare('SELECT power FROM base_resources WHERE world_id = ?')
      .get(worldId) as { power: number };
    currentPower = res.power;
    if (currentPower < powerCost) {
      throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Cần ${powerCost} Điện để chế tạo.`);
    }
  }

  // Kiểm tra đủ toàn bộ nguyên liệu trước khi trừ bất kỳ tài nguyên nào
  for (const [ingId, qty] of Object.entries(recipe.ingredients)) {
    const row = db
      .prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?')
      .get(worldId, ingId) as { qty: number } | undefined;
    if (!row || row.qty < qty) {
      throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Không đủ vật phẩm: ${ingId}`);
    }
  }

  if (powerCost > 0) {
    db.prepare('UPDATE base_resources SET power = ?, updated_at_utc_ms = ? WHERE world_id = ?').run(
      currentPower - powerCost,
      nowUtcMs,
      worldId
    );
    recomputeHibernationState(db, config, worldId, nowUtcMs);
  }

  for (const [ingId, qty] of Object.entries(recipe.ingredients)) {
    consumeInventoryItem(db, worldId, ingId, qty);
  }

  addInventoryItem(db, config, worldId, recipe.output_item_id, recipe.output_qty, nowUtcMs);

  appendLedger(db, {
    worldId,
    eventType: 'ITEM_CRAFTED',
    actorType: 'OPERATOR',
    location: 'base',
    facts: { recipe_id: recipeId, output_item_id: recipe.output_item_id, qty: recipe.output_qty },
    summaryShort: truncateSummary(`Chế tạo thành công ${recipe.output_qty} ${recipe.name}.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

export function upgradeBuilding(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  buildingId: BuildingId,
  nowUtcMs: number
): { newLevel: number } {
  const cfg = config.buildings[buildingId];
  if (!cfg) {
    throw new DomainError('ERR_NOT_FOUND', `Công trình không tồn tại: ${buildingId}`, 404);
  }
  const bRow = db
    .prepare('SELECT level FROM buildings WHERE world_id = ? AND building_id = ?')
    .get(worldId, buildingId) as { level: number } | undefined;
  if (!bRow) {
    throw new DomainError('ERR_NOT_FOUND', `Không tìm thấy công trình: ${buildingId}`, 404);
  }
  if (bRow.level >= cfg.max_level) {
    throw new DomainError('ERR_STALE_COMMAND', `${cfg.name} đã đạt cấp tối đa.`);
  }

  const nextLevel = bRow.level + 1;
  const nextCfg = cfg.levels[String(nextLevel)];
  if (!nextCfg?.upgrade_cost) {
    throw new DomainError('ERR_INTERNAL', `Thiếu cấu hình chi phí nâng cấp ${buildingId} Lv${nextLevel}`, 500);
  }

  // Quyết định #1: Cho phép nâng cấp dù kéo power xuống dưới sàn 10, miễn đủ chi phí và không âm
  const res = db
    .prepare('SELECT power FROM base_resources WHERE world_id = ?')
    .get(worldId) as { power: number };
  if (res.power < nextCfg.upgrade_cost.power) {
    throw new DomainError(
      'ERR_INSUFFICIENT_RESOURCES',
      `Cần ${nextCfg.upgrade_cost.power} Điện để nâng cấp ${cfg.name}.`
    );
  }

  for (const [itemId, qty] of Object.entries(nextCfg.upgrade_cost.items)) {
    consumeInventoryItem(db, worldId, itemId, qty);
  }

  db.prepare('UPDATE base_resources SET power = ?, updated_at_utc_ms = ? WHERE world_id = ?').run(
    res.power - nextCfg.upgrade_cost.power,
    nowUtcMs,
    worldId
  );

  db.prepare(
    'UPDATE buildings SET level = ?, updated_at_utc_ms = ? WHERE world_id = ? AND building_id = ?'
  ).run(nextLevel, nowUtcMs, worldId, buildingId);

  if (buildingId === 'solar_grid' && nextCfg.defense_max) {
    db.prepare('UPDATE base_resources SET defense_max = ? WHERE world_id = ?').run(
      nextCfg.defense_max,
      worldId
    );
  }

  recomputeHibernationState(db, config, worldId, nowUtcMs);

  appendLedger(db, {
    worldId,
    eventType: 'BUILDING_UPGRADED',
    actorType: 'OPERATOR',
    location: 'base',
    facts: { building_id: buildingId, new_level: nextLevel },
    summaryShort: truncateSummary(`Nâng cấp ${cfg.name} lên Lv${nextLevel}.`),
    occurredAtUtcMs: nowUtcMs,
  });

  return { newLevel: nextLevel };
}

export function unlockZone(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  zoneId: string,
  nowUtcMs: number
): void {
  const zone = config.zones[zoneId];
  if (!zone) {
    throw new DomainError('ERR_NOT_FOUND', `Khu vực không tồn tại: ${zoneId}`, 404);
  }
  const already = db
    .prepare('SELECT 1 FROM zone_unlocks WHERE world_id = ? AND zone_id = ?')
    .get(worldId, zoneId);
  if (already) {
    throw new DomainError('ERR_STALE_COMMAND', `${zone.name} đã được mở khóa từ trước.`);
  }

  const levels = getBuildingLevels(db, worldId);
  if ((levels.radio_station ?? 1) < zone.unlock.radio_station_level) {
    throw new DomainError(
      'ERR_ZONE_LOCKED',
      `Cần Trạm Radio Lv${zone.unlock.radio_station_level} để mở ${zone.name}.`
    );
  }

  if (zone.unlock.permanent_unlock_required) {
    const perm = db
      .prepare('SELECT 1 FROM permanent_unlocks WHERE world_id = ? AND unlock_key = ?')
      .get(worldId, zone.unlock.permanent_unlock_required);
    if (!perm) {
      throw new DomainError(
        'ERR_ZONE_LOCKED',
        `Cần sở hữu ${zone.unlock.permanent_unlock_required} để mở ${zone.name}.`
      );
    }
  }

  // Quyết định #3: map_fragment tiêu hao 1 lần khi mở khu
  if (zone.unlock.map_fragments_cost > 0) {
    consumeInventoryItem(db, worldId, 'map_fragment', zone.unlock.map_fragments_cost);
  }

  db.prepare(
    'INSERT INTO zone_unlocks (world_id, zone_id, unlocked_at_utc_ms) VALUES (?, ?, ?)'
  ).run(worldId, zoneId, nowUtcMs);

  appendLedger(db, {
    worldId,
    eventType: 'ZONE_UNLOCKED',
    actorType: 'OPERATOR',
    location: zoneId,
    facts: { zone_id: zoneId, map_fragments_spent: zone.unlock.map_fragments_cost },
    summaryShort: truncateSummary(`Đã mở khóa tuyến đường tới ${zone.name}.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

export function recruitScavenger(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  candidateId: string,
  nowUtcMs: number
): void {
  const existingActive = getActiveScavenger(db, worldId);
  if (existingActive) {
    throw new DomainError('ERR_STALE_COMMAND', 'Trạm 09 hiện vẫn đang có Scavenger hoạt động.');
  }

  const cand = db
    .prepare("SELECT * FROM scavengers WHERE id = ? AND world_id = ? AND status = 'CANDIDATE'")
    .get(candidateId, worldId) as
    | { id: string; name: string; background_id: string; generation_no: number }
    | undefined;
  if (!cand) {
    throw new DomainError('ERR_NOT_FOUND', 'Ứng viên không tồn tại hoặc đã bị hủy.', 404);
  }

  const world = db.prepare('SELECT world_seed FROM worlds WHERE id = ?').get(worldId) as {
    world_seed: string;
  };
  const starterWeapon = rollAndInsertGear(db, config, {
    worldId,
    slot: 'weapon',
    rarity: 'common',
    templateId: config.bootstrap.starter_gear.template_id,
    rollSeed: `${world.world_seed}:recruit:${cand.id}`,
    location: 'EQUIPPED',
    nowUtcMs,
  });

  db.prepare(
    `UPDATE scavengers
     SET status = 'IDLE', recruited_at_utc_ms = ?, weapon_gear_id = ?
     WHERE id = ?`
  ).run(nowUtcMs, starterWeapon.id, cand.id);

  db.prepare(
    "DELETE FROM scavengers WHERE world_id = ? AND status = 'CANDIDATE' AND id != ?"
  ).run(worldId, cand.id);

  appendLedger(db, {
    worldId,
    eventType: 'SCAVENGER_RECRUITED',
    actorType: 'OPERATOR',
    actorId: cand.id,
    location: 'base',
    facts: { generation_no: cand.generation_no, background_id: cand.background_id },
    summaryShort: truncateSummary(`Tuyển ${cand.name} (Đời ${cand.generation_no}) gia nhập Trạm 09.`),
    occurredAtUtcMs: nowUtcMs,
  });
}
