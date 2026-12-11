import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import type { BackgroundId, Rarity } from '../config/schemas.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';
import { DomainError } from './errors.js';
import {
  applyExpeditionDurabilityLoss,
  computeGearBonuses,
  rollAndInsertGear,
} from './gear.js';
import { appendLedger, truncateSummary } from './ledger.js';
import { addThreatExposure } from './threat-crisis.js';
import { getHeartbeatDayKey } from '../clock/game-clock.js';
import { discoverBlindVault } from './blind-vault.js';
import { rememberNpcContact, tradeWithNpc } from './npc.js';

export interface ScavengerRow {
  id: string;
  world_id: string;
  generation_no: number;
  name: string;
  background_id: BackgroundId;
  status: 'CANDIDATE' | 'IDLE' | 'ON_EXPEDITION' | 'DEAD';
  hp: number;
  stamina: number;
  radiation: number;
  morale: number;
  weapon_gear_id: string | null;
  armor_gear_id: string | null;
  accessory_gear_id: string | null;
  died_zone_id: string | null;
  recruited_at_utc_ms: number | null;
  died_at_utc_ms: number | null;
}

export interface ExpeditionRow {
  id: string;
  world_id: string;
  scavenger_id: string;
  zone_id: string;
  phase:
    | 'TRAVELING_OUT'
    | 'EXPLORING'
    | 'WAITING_ORDER'
    | 'RETURNING'
    | 'ARRIVED_WAIT_CLAIM'
    | 'CLAIMED'
    | 'FAILED_DEAD';
  seed: string;
  total_duration_sec: number;
  travel_out_sec: number;
  explore_sec: number;
  return_sec: number;
  elapsed_active_sec: number;
  started_at_utc_ms: number;
  phase_started_at_utc_ms: number;
  paused_at_utc_ms: number | null;
  waiting_order_deadline_utc_ms: number | null;
  pending_event_json: string | null;
  chosen_option_id: string | null;
  staged_loot_json: string | null;
  summary_json: string | null;
  completed_at_utc_ms: number | null;
}

export interface PendingEventPayload {
  id: string;
  kind: 'ENCOUNTER' | 'CORPSE_BEACON' | 'BLIND_VAULT' | 'EXTERNAL_NPC';
  title: string;
  pages: string[];
  choices: Array<{ id: string; label: string; outcome?: unknown }>;
  beacon_id?: string;
  vault_entry_id?: string;
}

export interface StagedLoot {
  items: Record<string, number>;
  gear_rarities: Rarity[];
  reclaim_beacon_id?: string;
  had_encounter: boolean;
  safe_trip: boolean;
}

export function addInventoryItem(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  itemId: string,
  qty: number,
  nowUtcMs: number
): void {
  if (qty <= 0) return;
  db.prepare(`
    INSERT INTO inventory_stacks (world_id, item_id, qty)
    VALUES (?, ?, ?)
    ON CONFLICT(world_id, item_id) DO UPDATE SET qty = qty + excluded.qty
  `).run(worldId, itemId, qty);

  const unlockKey = config.items[itemId]?.grants_permanent_unlock;
  if (unlockKey) {
    db.prepare(`
      INSERT OR IGNORE INTO permanent_unlocks (world_id, unlock_key, unlocked_at_utc_ms)
      VALUES (?, ?, ?)
    `).run(worldId, unlockKey, nowUtcMs);
  }
}

export function consumeInventoryItem(
  db: DatabaseSync,
  worldId: string,
  itemId: string,
  qty: number
): void {
  if (qty <= 0) return;
  const row = db
    .prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?')
    .get(worldId, itemId) as { qty: number } | undefined;
  if (!row || row.qty < qty) {
    throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Không đủ vật phẩm: ${itemId}`);
  }
  const nextQty = row.qty - qty;
  if (nextQty === 0) {
    db.prepare('DELETE FROM inventory_stacks WHERE world_id = ? AND item_id = ?').run(
      worldId,
      itemId
    );
  } else {
    db.prepare('UPDATE inventory_stacks SET qty = ? WHERE world_id = ? AND item_id = ?').run(
      nextQty,
      worldId,
      itemId
    );
  }
}

export function getActiveScavenger(
  db: DatabaseSync,
  worldId: string,
  scavengerId?: string
): ScavengerRow | undefined {
  if (scavengerId) {
    return db
      .prepare(`SELECT * FROM scavengers WHERE world_id = ? AND id = ? AND status = 'IDLE'`)
      .get(worldId, scavengerId) as unknown as ScavengerRow | undefined;
  }
  return db
    .prepare(
      `SELECT * FROM scavengers
       WHERE world_id = ? AND status IN ('IDLE', 'ON_EXPEDITION')
       ORDER BY CASE WHEN status = 'ON_EXPEDITION' THEN 0 ELSE 1 END,
                generation_no DESC, recruited_at_utc_ms DESC, id DESC LIMIT 1`
    )
    .get(worldId) as unknown as ScavengerRow | undefined;
}

export function getActiveExpedition(db: DatabaseSync, worldId: string): ExpeditionRow | undefined {
  return db
    .prepare(
      `SELECT * FROM expeditions
       WHERE world_id = ? AND phase NOT IN ('CLAIMED', 'FAILED_DEAD')
       ORDER BY started_at_utc_ms DESC LIMIT 1`
    )
    .get(worldId) as unknown as ExpeditionRow | undefined;
}

export function dispatchExpedition(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  zoneId: string,
  nowUtcMs: number,
  scavengerId?: string
): ExpeditionRow {
  const zone = config.zones[zoneId];
  if (!zone) {
    throw new DomainError('ERR_NOT_FOUND', `Khu vực không tồn tại: ${zoneId}`, 404);
  }

  const existingExp = getActiveExpedition(db, worldId);
  if (existingExp) {
    throw new DomainError('ERR_SCAVENGER_BUSY', 'Scavenger đang có chuyến đi chưa hoàn tất.');
  }

  const scav = getActiveScavenger(db, worldId, scavengerId);
  if (!scav) {
    throw new DomainError('ERR_SCAVENGER_DEAD', 'Cần tuyển Scavenger mới trước khi xuất phát.');
  }
  if (scav.status !== 'IDLE') {
    throw new DomainError('ERR_SCAVENGER_BUSY', 'Scavenger hiện không rảnh.');
  }

  const godModeRow = db.prepare('SELECT god_mode FROM worlds WHERE id = ?').get(worldId) as { god_mode: number };
  const godMode = Boolean(godModeRow?.god_mode);

  const unlocked = db
    .prepare('SELECT 1 FROM zone_unlocks WHERE world_id = ? AND zone_id = ?')
    .get(worldId, zoneId);
  if (!godMode && !unlocked) {
    throw new DomainError('ERR_ZONE_LOCKED', `Khu vực ${zone.name} chưa được mở khóa.`);
  }

  const radioRow = db
    .prepare("SELECT level FROM buildings WHERE world_id = ? AND building_id = 'radio_station'")
    .get(worldId) as { level: number };
  if (!godMode && radioRow.level < zone.unlock.radio_station_level) {
    throw new DomainError(
      'ERR_ZONE_LOCKED',
      `Cần Trạm Radio Lv${zone.unlock.radio_station_level} để đi ${zone.name}.`
    );
  }

  if (!godMode && zone.unlock.permanent_unlock_required) {
    const perm = db
      .prepare('SELECT 1 FROM permanent_unlocks WHERE world_id = ? AND unlock_key = ?')
      .get(worldId, zone.unlock.permanent_unlock_required);
    if (!perm) {
      throw new DomainError(
        'ERR_ZONE_LOCKED',
        `Cần sở hữu ${zone.unlock.permanent_unlock_required} để mở quyền đi ${zone.name}.`
      );
    }
  }

  const world = db
    .prepare('SELECT world_seed, time_scale, is_hibernating FROM worlds WHERE id = ?')
    .get(worldId) as { world_seed: string; time_scale: number; is_hibernating: number };

  if (!godMode && world.is_hibernating && zone.tier >= 3) {
    const res = db
      .prepare('SELECT water, power FROM base_resources WHERE world_id = ?')
      .get(worldId) as { water: number; power: number };
    if (
      res.water <= config.resources.floor_tier3_min_water ||
      res.power <= config.resources.floor_tier3_min_power
    ) {
      throw new DomainError(
        'ERR_BASE_HIBERNATING',
        'Căn cứ đang ngủ đông; cần Nước và Điện > 20 để đi Tầng 3–4.'
      );
    }
  }

  if (!godMode && scav.stamina < zone.stamina_cost) {
    throw new DomainError(
      'ERR_INSUFFICIENT_RESOURCES',
      `Cần ${zone.stamina_cost} Thể lực để đi ${zone.name}.`
    );
  }

  // God Mode bypasses expedition resource restrictions; ordinary mode preserves stamina costs.
  const nextStamina = godMode ? scav.stamina : Math.max(0, scav.stamina - zone.stamina_cost);
  db.prepare('UPDATE scavengers SET stamina = ?, status = ? WHERE id = ?').run(
    nextStamina,
    'ON_EXPEDITION',
    scav.id
  );

  // Tính tổng thời gian chuyến đi T
  const bonuses = computeGearBonuses(db, config, scav);
  const bg = config.backgrounds[scav.background_id];
  let durationMultiplier = 1 + bonuses.speed_boost / 100; // speed_boost âm = giảm thời gian
  if (bg?.modifiers.speed_boost_pct) {
    durationMultiplier += bg.modifiers.speed_boost_pct / 100;
  }
  if (zone.needs_climbing && bg?.modifiers.climb_speed_penalty_pct) {
    durationMultiplier += bg.modifiers.climb_speed_penalty_pct / 100;
  }
  if (scav.hp <= 30) {
    durationMultiplier += 0.25;
  }
  durationMultiplier = Math.max(0.45, durationMultiplier);

  const scaledDuration = Math.max(
    6,
    Math.round((zone.base_duration_sec * durationMultiplier) / Math.max(1, world.time_scale))
  );
  const travelOutSec = Math.max(1, Math.round(scaledDuration * 0.3));
  const exploreSec = Math.max(2, Math.round(scaledDuration * 0.4));
  const returnSec = Math.max(1, scaledDuration - travelOutSec - exploreSec);
  const totalSec = travelOutSec + exploreSec + returnSec;

  // Keep expedition randomness isolated from unrelated ledger entries (e.g. Phase 2 weather/threat logs).
  const expNo = (db.prepare('SELECT COUNT(*) AS n FROM expeditions WHERE world_id = ?').get(worldId) as { n: number }).n + 1;
  const seed = `${world.world_seed}:exp:${scav.id}:${zoneId}:${expNo}`;
  const expId = `exp_${crypto.createHash('sha256').update(`${seed}:${nowUtcMs}`).digest('hex').slice(0, 14)}`;

  const expRow: ExpeditionRow = {
    id: expId,
    world_id: worldId,
    scavenger_id: scav.id,
    zone_id: zoneId,
    phase: 'TRAVELING_OUT',
    seed,
    total_duration_sec: totalSec,
    travel_out_sec: travelOutSec,
    explore_sec: exploreSec,
    return_sec: returnSec,
    elapsed_active_sec: 0,
    started_at_utc_ms: nowUtcMs,
    phase_started_at_utc_ms: nowUtcMs,
    paused_at_utc_ms: null,
    waiting_order_deadline_utc_ms: null,
    pending_event_json: null,
    chosen_option_id: null,
    staged_loot_json: null,
    summary_json: null,
    completed_at_utc_ms: null,
  };

  db.prepare(`
    INSERT INTO expeditions (
      id, world_id, scavenger_id, zone_id, phase, seed,
      total_duration_sec, travel_out_sec, explore_sec, return_sec,
      elapsed_active_sec, started_at_utc_ms, phase_started_at_utc_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    expRow.id,
    expRow.world_id,
    expRow.scavenger_id,
    expRow.zone_id,
    expRow.phase,
    expRow.seed,
    expRow.total_duration_sec,
    expRow.travel_out_sec,
    expRow.explore_sec,
    expRow.return_sec,
    expRow.started_at_utc_ms,
    expRow.phase_started_at_utc_ms
  );

  db.prepare(`UPDATE scavengers SET status = 'ON_EXPEDITION' WHERE id = ? AND world_id = ? AND status = 'IDLE'`)
    .run(scav.id, worldId);

  appendLedger(db, {
    worldId,
    eventType: 'EXPEDITION_DISPATCHED',
    actorType: 'OPERATOR',
    actorId: scav.id,
    location: zoneId,
    seed,
    facts: { zone_id: zoneId, stamina_cost: zone.stamina_cost, total_duration_sec: totalSec },
    summaryShort: `${scav.name} xuất phát đi ${zone.name}.`,
    occurredAtUtcMs: nowUtcMs,
  });

  return expRow;
}

export function getNextExpeditionBoundaryUtcMs(exp: ExpeditionRow): number | null {
  if (exp.phase === 'TRAVELING_OUT') {
    return exp.phase_started_at_utc_ms + exp.travel_out_sec * 1000;
  }
  if (exp.phase === 'EXPLORING') {
    const hasPendingTrigger = Boolean(exp.pending_event_json) && !exp.chosen_option_id;
    const exploreElapsed = Math.max(0, exp.elapsed_active_sec - exp.travel_out_sec);
    if (hasPendingTrigger) {
      const midSec = exp.explore_sec * 0.5;
      if (exploreElapsed < midSec) {
        return exp.phase_started_at_utc_ms + Math.round((midSec - exploreElapsed) * 1000);
      }
      return exp.phase_started_at_utc_ms;
    }
    const remSec = Math.max(0, exp.explore_sec - exploreElapsed);
    return exp.phase_started_at_utc_ms + Math.round(remSec * 1000);
  }
  if (exp.phase === 'WAITING_ORDER') {
    return exp.waiting_order_deadline_utc_ms;
  }
  if (exp.phase === 'RETURNING') {
    return exp.phase_started_at_utc_ms + exp.return_sec * 1000;
  }
  return null;
}

function generateZoneBaseLoot(
  config: GameConfig,
  zoneId: string,
  rng: DeterministicRng,
  gearRareFindPct: number,
  extraLootSlotsDelta = 0
): { items: Record<string, number>; gearRarities: Rarity[] } {
  const zone = config.zones[zoneId]!;
  const items: Record<string, number> = {};
  const rolls = Math.max(1, rng.nextInt(2, 3) + extraLootSlotsDelta);
  for (let i = 0; i < rolls; i++) {
    const entry = rng.pickWeighted(zone.loot_table);
    const qty = rng.nextInt(entry.min, entry.max);
    items[entry.item_id] = (items[entry.item_id] ?? 0) + qty;
  }

  const gearRarities: Rarity[] = [];
  const gearChance = Math.min(0.9, zone.gear_drop_chance + gearRareFindPct / 200);
  if (rng.nextFloat() < gearChance) {
    const tierRarities: Record<Rarity, Rarity[]> = {
      common: ['common'],
      uncommon: ['common', 'uncommon'],
      rare: ['common', 'uncommon', 'rare'],
      epic: ['uncommon', 'rare', 'epic'],
    };
    const pool = tierRarities[zone.max_gear_rarity];
    gearRarities.push(rng.pickOne(pool));
  }

  return { items, gearRarities };
}

function handleScavengerDeath(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  scav: ScavengerRow,
  zoneId: string,
  expId: string,
  seed: string,
  nowUtcMs: number
): void {
  db.prepare(
    `UPDATE scavengers
     SET status = 'DEAD', hp = 0, died_zone_id = ?, died_at_utc_ms = ?,
         weapon_gear_id = NULL, armor_gear_id = NULL, accessory_gear_id = NULL
     WHERE id = ?`
  ).run(zoneId, nowUtcMs, scav.id);

  // Chỉ giữ 1 beacon ACTIVE gần nhất
  db.prepare(
    `UPDATE corpse_beacons SET status = 'SUPERSEDED', resolved_at_utc_ms = ?
     WHERE world_id = ? AND status = 'ACTIVE'`
  ).run(nowUtcMs, worldId);

  const beaconId = `beacon_${crypto.createHash('sha256').update(`${seed}:dead:${nowUtcMs}`).digest('hex').slice(0, 14)}`;
  db.prepare(`
    INSERT INTO corpse_beacons (
      id, world_id, scavenger_id, scavenger_name, generation_no, zone_id, status, created_at_utc_ms
    ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
  `).run(beaconId, worldId, scav.id, scav.name, scav.generation_no, zoneId, nowUtcMs);

  const gearIds = [scav.weapon_gear_id, scav.armor_gear_id, scav.accessory_gear_id].filter(
    (x): x is string => Boolean(x)
  );
  if (gearIds.length > 0) {
    const stmt = db.prepare(
      `UPDATE gear_items SET location = 'CORPSE_BEACON', corpse_beacon_id = ? WHERE id = ?`
    );
    for (const gId of gearIds) {
      stmt.run(beaconId, gId);
    }
  }

  db.prepare(
    `UPDATE expeditions SET phase = 'FAILED_DEAD', completed_at_utc_ms = ?, summary_json = ? WHERE id = ?`
  ).run(
    nowUtcMs,
    JSON.stringify({ dead: true, zone_id: zoneId, beacon_id: beaconId }),
    expId
  );

  // Sinh sẵn 3 ứng viên Scavenger mới
  const world = db.prepare('SELECT world_seed FROM worlds WHERE id = ?').get(worldId) as {
    world_seed: string;
  };
  const rng = DeterministicRng.derive(world.world_seed, 'candidates', scav.id, nowUtcMs);
  const bgIds = rng.pickUnique(Object.keys(config.backgrounds) as BackgroundId[], 3);
  const names = rng.pickUnique(config.candidateNames, 3);
  const nextGen = scav.generation_no + 1;

  const existingCandidateCount = (db
    .prepare("SELECT COUNT(*) AS n FROM scavengers WHERE world_id = ? AND status = 'CANDIDATE'")
    .get(worldId) as { n: number }).n;
  const insertCand = db.prepare(`
    INSERT INTO scavengers (
      id, world_id, generation_no, name, background_id, status,
      hp, stamina, radiation, morale
    ) VALUES (?, ?, ?, ?, ?, 'CANDIDATE', 100, 100, 0, 75)
  `);
  for (let i = existingCandidateCount; i < 3; i++) {
    const bgId = bgIds[i] ?? 'electrician';
    const name = names[i] ?? `Tân binh ${i + 1}`;
    const candId = `scav_${crypto.createHash('sha256').update(`${seed}:cand:${i}:${nowUtcMs}`).digest('hex').slice(0, 12)}`;
    insertCand.run(candId, worldId, nextGen, name, bgId);
  }

  const zoneName = config.zones[zoneId]?.name ?? zoneId;
  appendLedger(db, {
    worldId,
    eventType: 'SCAVENGER_DIED',
    actorType: 'SCAVENGER',
    actorId: scav.id,
    location: zoneId,
    seed,
    facts: { scavenger_name: scav.name, generation_no: scav.generation_no, beacon_id: beaconId },
    consequences: { corpse_beacon_zone: zoneId, candidates_spawned: 3 },
    summaryShort: truncateSummary(`${scav.name} đã hy sinh tại ${zoneName}. Tín hiệu di vật đã phát.`),
    occurredAtUtcMs: nowUtcMs,
  });
}

export function advanceExpeditionBoundary(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  expId: string,
  boundaryUtcMs: number
): void {
  const exp = db.prepare('SELECT * FROM expeditions WHERE id = ?').get(expId) as
    | ExpeditionRow
    | undefined;
  if (!exp) return;
  const scav = db.prepare('SELECT * FROM scavengers WHERE id = ?').get(exp.scavenger_id) as
    | ScavengerRow
    | undefined;
  if (!scav || scav.status === 'DEAD') return;

  const zone = config.zones[exp.zone_id]!;
  const world = db
    .prepare('SELECT time_scale, waiting_order_timeout_hours FROM worlds WHERE id = ?')
    .get(worldId) as { time_scale: number; waiting_order_timeout_hours: number };
  const bonuses = computeGearBonuses(db, config, scav);

  if (exp.phase === 'TRAVELING_OUT') {
    if (scav.radiation >= 80) {
      const nextHp = Math.max(0, scav.hp - 5);
      db.prepare('UPDATE scavengers SET hp = ? WHERE id = ?').run(nextHp, scav.id);
      scav.hp = nextHp;
      if (nextHp <= 0) {
        handleScavengerDeath(db, config, worldId, scav, exp.zone_id, exp.id, exp.seed, boundaryUtcMs);
        return;
      }
    }

    const rng = new DeterministicRng(`${exp.seed}:explore_prep`);
    const activeBeacon = db
      .prepare("SELECT * FROM corpse_beacons WHERE world_id = ? AND zone_id = ? AND status = 'ACTIVE'")
      .get(worldId, exp.zone_id) as
      | { id: string; scavenger_name: string; generation_no: number }
      | undefined;

    const bg = config.backgrounds[scav.background_id];
    const substationRiskRed =
      exp.zone_id === 'power_substation' ? (bg?.modifiers.substation_risk_reduction_pct ?? 0) : 0;
    const effectiveEncounterChance = Math.max(0, Math.min(1, zone.encounter_chance - substationRiskRed / 100));

    let pendingEvent: PendingEventPayload | null = null;
    if (activeBeacon) {
      pendingEvent = {
        id: `corpse_beacon_${activeBeacon.id}`,
        kind: 'CORPSE_BEACON',
        title: 'Tín hiệu Người Tiền Nhiệm',
        pages: [
          truncateSummary(
            `Bắt được tín hiệu từ ${activeBeacon.scavenger_name} (Đời ${activeBeacon.generation_no}) gần đây.`
          ),
          'Đồ nghề của người cũ vẫn nằm trong hốc đá phía trước.',
        ],
        choices: [
          { id: 'reclaim', label: 'Thu hồi toàn bộ di vật' },
          { id: 'skip_beacon', label: 'Đánh dấu lại rồi rút' },
        ],
        beacon_id: activeBeacon.id,
      };
    } else if (rng.nextFloat() < effectiveEncounterChance) {
      const matching = config.encounters.filter(
        (e) => zone.tier >= e.min_tier && zone.tier <= e.max_tier
      );
      if (matching.length > 0) {
        const enc = rng.pickOne(matching);
        pendingEvent = { id: enc.id, kind: 'ENCOUNTER', title: enc.title, pages: enc.pages, choices: enc.choices.map((c) => ({ id: c.id, label: c.label })) };
      }
      if (pendingEvent) {
        const npcRow = db.prepare('SELECT npc_id FROM external_npcs WHERE world_id = ? AND current_zone_id = ? ORDER BY npc_id LIMIT 1').get(worldId, exp.zone_id) as { npc_id: string } | undefined;
        if (npcRow && new DeterministicRng(`${exp.seed}:npc-contact`).nextFloat() < 0.25) {
          const npcConfig = config.phase2.externalNpcs[npcRow.npc_id as keyof typeof config.phase2.externalNpcs];
          if (npcConfig) pendingEvent = { id: `npc_${npcRow.npc_id}`, kind: 'EXTERNAL_NPC', title: `Gặp ${npcConfig.name}`, pages: [`${npcConfig.role} đang có mặt tại khu vực. Quan hệ với Trạm 09 sẽ được ghi nhớ.`], choices: [{ id: 'trade', label: 'Mở giao dịch' }, { id: 'friendly', label: 'Chào hỏi thân thiện' }, { id: 'leave', label: 'Rời đi' }] };
        }
      }
    }
    if (!activeBeacon && !pendingEvent) {
      const worldRow = db.prepare('SELECT world_seed FROM worlds WHERE id = ?').get(worldId) as { world_seed: string };
      const radio = db.prepare("SELECT level FROM buildings WHERE world_id = ? AND building_id = 'radio_station'").get(worldId) as { level: number };
      const baseChance = 0.08 + Math.max(0, radio.level - 1) * 0.05;
      const vaultChance = Math.min(0.25, baseChance);
      if (new DeterministicRng(`${exp.seed}:blind-vault-roll`).nextFloat() < vaultChance) {
        const payload = discoverBlindVault(db, worldId, exp.id, zone.tier, boundaryUtcMs, new Set(Object.keys(config.items))) as PendingEventPayload | null;
        if (payload) pendingEvent = payload;
      }
    }

    db.prepare(
      `UPDATE expeditions
       SET phase = 'EXPLORING', elapsed_active_sec = ?, phase_started_at_utc_ms = ?, pending_event_json = ?
       WHERE id = ?`
    ).run(
      exp.travel_out_sec,
      boundaryUtcMs,
      pendingEvent ? JSON.stringify(pendingEvent) : null,
      exp.id
    );
    return;
  }

  if (exp.phase === 'EXPLORING') {
    const hasPendingTrigger = Boolean(exp.pending_event_json) && !exp.chosen_option_id;
    if (hasPendingTrigger) {
      const deadline =
        world.waiting_order_timeout_hours > 0
          ? boundaryUtcMs +
            Math.round((world.waiting_order_timeout_hours * 3600_000) / Math.max(1, world.time_scale))
          : null;
      const midElapsed = exp.travel_out_sec + exp.explore_sec * 0.5;
      db.prepare(
        `UPDATE expeditions
         SET phase = 'WAITING_ORDER', elapsed_active_sec = ?, paused_at_utc_ms = ?, waiting_order_deadline_utc_ms = ?
         WHERE id = ?`
      ).run(midElapsed, boundaryUtcMs, deadline, exp.id);

      const ev = JSON.parse(exp.pending_event_json!) as PendingEventPayload;
      appendLedger(db, {
        worldId,
        eventType: 'EXPEDITION_WAITING_ORDER',
        actorType: 'SCAVENGER',
        actorId: scav.id,
        location: exp.zone_id,
        seed: exp.seed,
        facts: { event_id: ev.id, title: ev.title },
        summaryShort: truncateSummary(`${scav.name} gặp biến (${ev.title}), đang chờ chỉ thị.`),
        occurredAtUtcMs: boundaryUtcMs,
      });
      return;
    }

    if (scav.radiation >= 80) {
      const nextHp = Math.max(0, scav.hp - 5);
      db.prepare('UPDATE scavengers SET hp = ? WHERE id = ?').run(nextHp, scav.id);
      scav.hp = nextHp;
      if (nextHp <= 0) {
        handleScavengerDeath(db, config, worldId, scav, exp.zone_id, exp.id, exp.seed, boundaryUtcMs);
        return;
      }
    }

    const rng = new DeterministicRng(`${exp.seed}:loot`);
    const extraSlots = config.backgrounds[scav.background_id]?.modifiers.extra_loot_slots_delta ?? 0;
    const baseLoot = generateZoneBaseLoot(config, exp.zone_id, rng, bonuses.rare_find, extraSlots);
    const staged: StagedLoot = {
      items: baseLoot.items,
      gear_rarities: baseLoot.gearRarities,
      had_encounter: false,
      safe_trip: true,
    };

    db.prepare(
      `UPDATE expeditions
       SET phase = 'RETURNING', elapsed_active_sec = ?, phase_started_at_utc_ms = ?, staged_loot_json = ?
       WHERE id = ?`
    ).run(exp.travel_out_sec + exp.explore_sec, boundaryUtcMs, JSON.stringify(staged), exp.id);
    return;
  }

  if (exp.phase === 'WAITING_ORDER') {
    const rng = new DeterministicRng(`${exp.seed}:timeout_retreat`);
    const extraSlots = config.backgrounds[scav.background_id]?.modifiers.extra_loot_slots_delta ?? 0;
    const baseLoot = generateZoneBaseLoot(config, exp.zone_id, rng, bonuses.rare_find, extraSlots);
    const staged: StagedLoot = {
      items: baseLoot.items,
      gear_rarities: [],
      had_encounter: true,
      safe_trip: true,
    };

    db.prepare(
      `UPDATE expeditions
       SET phase = 'RETURNING', chosen_option_id = 'SAFE_RETREAT_TIMEOUT',
           elapsed_active_sec = ?, phase_started_at_utc_ms = ?,
           paused_at_utc_ms = NULL, waiting_order_deadline_utc_ms = NULL,
           staged_loot_json = ?
       WHERE id = ?`
    ).run(exp.travel_out_sec + exp.explore_sec, boundaryUtcMs, JSON.stringify(staged), exp.id);

    appendLedger(db, {
      worldId,
      eventType: 'EXPEDITION_TIMEOUT_RETREAT',
      actorType: 'SYSTEM',
      actorId: scav.id,
      location: exp.zone_id,
      seed: exp.seed,
      summaryShort: truncateSummary(`Quá giờ chờ lệnh, ${scav.name} chủ động rút về từ ${zone.name}.`),
      occurredAtUtcMs: boundaryUtcMs,
    });
    return;
  }

  if (exp.phase === 'RETURNING') {
    const radResist = Math.min(75, bonuses.rad_resist);
    const bgRadMod = config.backgrounds[scav.background_id]?.modifiers.rad_gain_pct ?? 0;
    const gainedRad = Math.max(
      0,
      Math.round(zone.radiation_gain * (1 - radResist / 100) * (1 + bgRadMod / 100))
    );
    const nextRad = Math.min(100, scav.radiation + gainedRad);
    let nextHp = scav.hp;
    if (nextRad >= 80) {
      nextHp = Math.max(0, nextHp - 5);
    }
    db.prepare('UPDATE scavengers SET hp = ?, radiation = ? WHERE id = ?').run(
      nextHp,
      nextRad,
      scav.id
    );
    scav.hp = nextHp;
    scav.radiation = nextRad;

    if (nextHp <= 0) {
      handleScavengerDeath(db, config, worldId, scav, exp.zone_id, exp.id, exp.seed, boundaryUtcMs);
      return;
    }

    db.prepare(
      `UPDATE expeditions
       SET phase = 'ARRIVED_WAIT_CLAIM', elapsed_active_sec = ?, phase_started_at_utc_ms = ?
       WHERE id = ?`
    ).run(exp.total_duration_sec, boundaryUtcMs, exp.id);

    appendLedger(db, {
      worldId,
      eventType: 'EXPEDITION_ARRIVED',
      actorType: 'SCAVENGER',
      actorId: scav.id,
      location: exp.zone_id,
      seed: exp.seed,
      summaryShort: truncateSummary(`${scav.name} đã về tới cửa Trạm 09 từ ${zone.name}.`),
      occurredAtUtcMs: boundaryUtcMs,
    });
  }
}

export function replyExpeditionEvent(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  expeditionId: string,
  eventId: string,
  choiceId: string,
  nowUtcMs: number
): ExpeditionRow {
  const exp = db
    .prepare('SELECT * FROM expeditions WHERE id = ? AND world_id = ?')
    .get(expeditionId, worldId) as ExpeditionRow | undefined;
  if (!exp) {
    throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy chuyến đi.', 404);
  }
  if (exp.phase !== 'WAITING_ORDER' || !exp.pending_event_json) {
    throw new DomainError('ERR_STALE_COMMAND', 'Chuyến đi không ở trạng thái chờ trả lời.');
  }
  // A zero/null deadline means no timeout; otherwise the deadline is exclusive.
  // Catch-up normally processes the boundary first, but domain callers must not
  // be able to accept a reply after the deadline by bypassing the API handler.
  if (exp.waiting_order_deadline_utc_ms != null &&
      exp.waiting_order_deadline_utc_ms > 0 &&
      nowUtcMs >= exp.waiting_order_deadline_utc_ms) {
    throw new DomainError('ERR_STALE_COMMAND', 'Đã quá hạn trả lời sự kiện.');
  }

  const pending = JSON.parse(exp.pending_event_json) as PendingEventPayload;
  if (pending.id !== eventId) {
    throw new DomainError('ERR_STALE_COMMAND', 'Sự kiện chờ đã thay đổi.');
  }
  if (!pending.choices.some((c) => c.id === choiceId)) {
    throw new DomainError('ERR_INVALID_PAYLOAD', `Lựa chọn không hợp lệ: ${choiceId}`, 400);
  }

  const scav = db.prepare('SELECT * FROM scavengers WHERE id = ?').get(exp.scavenger_id) as
    | ScavengerRow
    | undefined;
  if (!scav || scav.status === 'DEAD') {
    throw new DomainError('ERR_SCAVENGER_DEAD', 'Scavenger không còn khả năng thực hiện lệnh.');
  }

  const bonuses = computeGearBonuses(db, config, scav);
  const bg = config.backgrounds[scav.background_id];
  const rng = new DeterministicRng(`${exp.seed}:reply:${choiceId}`);
  const baseLoot = generateZoneBaseLoot(
    config,
    exp.zone_id,
    rng,
    bonuses.rare_find,
    bg?.modifiers.extra_loot_slots_delta ?? 0
  );

  let hpDelta = 0;
  let radDelta = 0;
  let moraleDelta = 0;
  let summaryText = '';
  const items = { ...baseLoot.items };
  const gearRarities = [...baseLoot.gearRarities];
  let reclaimBeaconId: string | undefined;

    if (pending.kind === 'EXTERNAL_NPC') {
      const npcId = pending.id.replace(/^npc_/, '');
      if (choiceId === 'trade') {
        const npc = config.phase2.externalNpcs[npcId as keyof typeof config.phase2.externalNpcs]!;
        const choices = npc.trade_offers.map((offer) => ({ id: offer.id, label: offer.label }));
        pending.choices = choices.length ? [...choices, { id: 'leave', label: 'Rời cuộc gặp' }] : [{ id: 'leave', label: 'Rời cuộc gặp' }];
        pending.pages = [`${npc.name} · Quan hệ: ${((db.prepare('SELECT trust_score FROM external_npcs WHERE world_id = ? AND npc_id = ?').get(worldId, npcId) as { trust_score: number } | undefined)?.trust_score ?? 0)}. Chọn một giao dịch để thực hiện.`];
        db.prepare('UPDATE expeditions SET pending_event_json = ? WHERE id = ?').run(JSON.stringify(pending), exp.id);
        return db.prepare('SELECT * FROM expeditions WHERE id = ?').get(exp.id) as unknown as ExpeditionRow;
      }
      const npc = config.phase2.externalNpcs[npcId as keyof typeof config.phase2.externalNpcs]!;
      const tradeOffer = npc.trade_offers.find((offer) => offer.id === choiceId);
      if (tradeOffer) {
        tradeWithNpc(db, config, worldId, npcId, tradeOffer.id, nowUtcMs);
        summaryText = `Đã hoàn tất: ${tradeOffer.label}`;
      } else {
        rememberNpcContact(db, worldId, npcId, choiceId, nowUtcMs);
        summaryText = choiceId === 'friendly' ? 'Đã trao đổi thân thiện với người sống sót.' : 'Đã rời cuộc gặp an toàn.';
      }
      appendLedger(db, { worldId, eventType: 'NPC_ENCOUNTER_RESOLVED', actorType: 'SCAVENGER', actorId: scav.id, location: exp.zone_id, seed: exp.seed, facts: { npc_id: npcId, choice_id: choiceId }, summaryShort: `Đã gặp ${npc.name}; ${summaryText}.`, occurredAtUtcMs: nowUtcMs });
    } else if (pending.kind === 'BLIND_VAULT') {
    const vault = pending as unknown as { vault_entry_id?: string; choices: Array<{ id: string; label: string; outcome?: { hp_delta: number; radiation_delta: number; morale_delta: number; items: Record<string, number>; gear_bonus_rarity?: Rarity; summary: string } }> };
    const chosen = vault.choices.find((choice) => choice.id === choiceId);
    if (!chosen?.outcome || !vault.vault_entry_id) throw new DomainError('ERR_INVALID_PAYLOAD', 'Dữ liệu Blind Vault không hợp lệ.', 400);
    hpDelta = chosen.outcome.hp_delta;
    radDelta = chosen.outcome.radiation_delta;
    moraleDelta = chosen.outcome.morale_delta;
    summaryText = chosen.outcome.summary;
    for (const [itemId, qty] of Object.entries(chosen.outcome.items)) items[itemId] = (items[itemId] ?? 0) + qty;
    if (chosen.outcome.gear_bonus_rarity) gearRarities.push(chosen.outcome.gear_bonus_rarity);
    db.prepare("UPDATE blind_vault_entries SET status = 'CLAIMED', resolved_at_utc_ms = ? WHERE id = ? AND status = 'DISCOVERED'").run(nowUtcMs, vault.vault_entry_id);
    appendLedger(db, { worldId, eventType: 'BLIND_VAULT_RESOLVED', actorType: 'SCAVENGER', actorId: scav.id, location: exp.zone_id, seed: exp.seed, facts: { vault_entry_id: vault.vault_entry_id, choice_id: choiceId }, summaryShort: `Blind Vault: ${summaryText}`, occurredAtUtcMs: nowUtcMs });
  } else if (pending.kind === 'CORPSE_BEACON') {
    if (choiceId === 'reclaim' && pending.beacon_id) {
      reclaimBeaconId = pending.beacon_id;
      moraleDelta = -5;
      summaryText = 'Đã thu hồi toàn bộ di vật của người tiền nhiệm.';
    } else {
      summaryText = 'Đã đánh dấu lại tọa độ di vật và tiếp tục rút về.';
    }
  } else {
    const enc = config.encounters.find((e) => e.id === pending.id);
    const chosen = enc?.choices.find((c) => c.id === choiceId);
    if (!chosen) {
      throw new DomainError('ERR_INVALID_PAYLOAD', 'Không tìm thấy phương án sự kiện.', 400);
    }

    hpDelta = chosen.outcome.hp_delta;
    const effectiveEvasion = Math.min(
      config.gear.affix_caps.evasion!.max,
      bonuses.evasion + (bg?.modifiers.evasion_pct ?? 0)
    );
    if (hpDelta < 0 && effectiveEvasion > 0) {
      hpDelta = Math.min(0, Math.round(hpDelta * (1 - effectiveEvasion / 100)));
    }
    radDelta = chosen.outcome.radiation_delta;
    if (radDelta > 0 && bonuses.rad_resist > 0) {
      radDelta = Math.max(0, Math.round(radDelta * (1 - bonuses.rad_resist / 100)));
    }
    moraleDelta = chosen.outcome.morale_delta;
    summaryText = chosen.outcome.summary;

    for (const [k, v] of Object.entries(chosen.outcome.items)) {
      items[k] = (items[k] ?? 0) + v;
    }
    if (chosen.outcome.gear_bonus_rarity) {
      gearRarities.push(chosen.outcome.gear_bonus_rarity);
    }
  }

  const nextHp = Math.max(0, Math.min(100, scav.hp + hpDelta));
  const nextRad = Math.max(0, Math.min(100, scav.radiation + radDelta));
  const nextMorale = Math.max(0, Math.min(100, scav.morale + moraleDelta));

  db.prepare('UPDATE scavengers SET hp = ?, radiation = ?, morale = ? WHERE id = ?').run(
    nextHp,
    nextRad,
    nextMorale,
    scav.id
  );
  scav.hp = nextHp;

  if (nextHp <= 0) {
    handleScavengerDeath(db, config, worldId, scav, exp.zone_id, exp.id, exp.seed, nowUtcMs);
    return db.prepare('SELECT * FROM expeditions WHERE id = ?').get(exp.id) as unknown as ExpeditionRow;
  }

  const staged: StagedLoot = {
    items,
    gear_rarities: gearRarities,
    reclaim_beacon_id: reclaimBeaconId,
    had_encounter: true,
    safe_trip: hpDelta >= 0,
  };

  db.prepare(
    `UPDATE expeditions
     SET phase = 'RETURNING',
         chosen_option_id = ?,
         elapsed_active_sec = ?,
         phase_started_at_utc_ms = ?,
         paused_at_utc_ms = NULL,
         waiting_order_deadline_utc_ms = NULL,
         staged_loot_json = ?
     WHERE id = ?`
  ).run(
    choiceId,
    exp.travel_out_sec + exp.explore_sec,
    nowUtcMs,
    JSON.stringify(staged),
    exp.id
  );

  appendLedger(db, {
    worldId,
    eventType: 'EXPEDITION_EVENT_REPLIED',
    actorType: 'OPERATOR',
    actorId: scav.id,
    location: exp.zone_id,
    seed: exp.seed,
    facts: { event_id: eventId, choice_id: choiceId },
    outcome: { hp_delta: hpDelta, radiation_delta: radDelta },
    summaryShort: truncateSummary(summaryText),
    occurredAtUtcMs: nowUtcMs,
  });

  return db.prepare('SELECT * FROM expeditions WHERE id = ?').get(exp.id) as unknown as ExpeditionRow;
}

export function claimExpedition(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  expeditionId: string,
  nowUtcMs: number
): {
  grantedItems: Record<string, number>;
  grantedGearIds: string[];
  reclaimedGearIds: string[];
} {
  const exp = db
    .prepare('SELECT * FROM expeditions WHERE id = ? AND world_id = ?')
    .get(expeditionId, worldId) as ExpeditionRow | undefined;
  if (!exp) {
    throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy chuyến đi.', 404);
  }
  if (exp.phase !== 'ARRIVED_WAIT_CLAIM') {
    throw new DomainError('ERR_STALE_COMMAND', 'Chuyến đi chưa về tới nơi để nhận đồ.');
  }

  const scav = db.prepare('SELECT * FROM scavengers WHERE id = ?').get(exp.scavenger_id) as
    | ScavengerRow
    | undefined;
  if (!scav) {
    throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy Scavenger.', 404);
  }

  const bonuses = computeGearBonuses(db, config, scav);
  const bg = config.backgrounds[scav.background_id];
  const staged: StagedLoot = exp.staged_loot_json
    ? (JSON.parse(exp.staged_loot_json) as StagedLoot)
    : { items: {}, gear_rarities: [], had_encounter: false, safe_trip: true };

  let lootMult = 1 + bonuses.loot_bonus / 100;
  if (scav.radiation >= 50) lootMult -= 0.15;
  lootMult = Math.max(0.5, lootMult);

  const grantedItems: Record<string, number> = {};
  for (const [itemId, rawQty] of Object.entries(staged.items)) {
    let finalQty = Math.max(1, Math.round(rawQty * lootMult));
    if (
      bg?.modifiers.loot_electric_bonus_pct &&
      (itemId === 'electronic_parts' || itemId === 'battery_cell')
    ) {
      finalQty = Math.max(1, Math.round(finalQty * (1 + bg.modifiers.loot_electric_bonus_pct / 100)));
    }
    grantedItems[itemId] = finalQty;
    addInventoryItem(db, config, worldId, itemId, finalQty, nowUtcMs);
  }

  const rng = new DeterministicRng(`${exp.seed}:claim`);
  const grantedGearIds: string[] = [];
  for (let i = 0; i < staged.gear_rarities.length; i++) {
    const rarity = staged.gear_rarities[i]!;
    const gear = rollAndInsertGear(db, config, {
      worldId,
      rarity,
      rollSeed: `${exp.seed}:gear:${i}`,
      location: 'STASH',
      nowUtcMs,
    });
    grantedGearIds.push(gear.id);
  }

  const reclaimedGearIds: string[] = [];
  if (staged.reclaim_beacon_id) {
    const beaconGear = db
      .prepare('SELECT id, durability FROM gear_items WHERE corpse_beacon_id = ?')
      .all(staged.reclaim_beacon_id) as Array<{ id: string; durability: number }>;
    const updateGear = db.prepare(
      `UPDATE gear_items SET location = 'STASH', corpse_beacon_id = NULL, durability = ? WHERE id = ?`
    );
    for (const g of beaconGear) {
      const nextDur = Math.max(1, g.durability - 2);
      updateGear.run(nextDur, g.id);
      reclaimedGearIds.push(g.id);
    }
    db.prepare(
      `UPDATE corpse_beacons SET status = 'RECLAIMED', resolved_at_utc_ms = ? WHERE id = ?`
    ).run(nowUtcMs, staged.reclaim_beacon_id);
  }

  const totalDurSave = Math.min(
    60,
    bonuses.durability_save + (bg?.modifiers.durability_save_pct ?? 0)
  );
  applyExpeditionDurabilityLoss(db, scav, rng, totalDurSave, staged.had_encounter);

  let nextHp = scav.hp;
  if (staged.safe_trip && bg?.modifiers.safe_trip_hp_regen) {
    nextHp = Math.min(100, scav.hp + bg.modifiers.safe_trip_hp_regen);
  }

  db.prepare('UPDATE scavengers SET status = ?, hp = ? WHERE id = ?').run('IDLE', nextHp, scav.id);
  db.prepare(
    `UPDATE expeditions SET phase = 'CLAIMED', completed_at_utc_ms = ?, summary_json = ? WHERE id = ?`
  ).run(
    nowUtcMs,
    JSON.stringify({ grantedItems, grantedGearIds, reclaimedGearIds }),
    exp.id
  );

  const zoneName = config.zones[exp.zone_id]?.name ?? exp.zone_id;
  appendLedger(db, {
    worldId,
    eventType: 'EXPEDITION_CLAIMED',
    actorType: 'OPERATOR',
    actorId: scav.id,
    location: exp.zone_id,
    seed: exp.seed,
    outcome: { grantedItems, grantedGearIds, reclaimedGearIds },
    summaryShort: truncateSummary(
      `Nhận đồ từ ${zoneName}: ${Object.keys(grantedItems).length} loại vật tư.`
    ),
    occurredAtUtcMs: nowUtcMs,
  });

  const world = db.prepare('SELECT time_scale FROM worlds WHERE id = ?').get(worldId) as { time_scale: number };
  addThreatExposure(db, config, worldId, exp.zone_id, getHeartbeatDayKey(nowUtcMs, config.resources.heartbeat_hour_local, config.resources.heartbeat_minute_local), nowUtcMs, world.time_scale);

  return { grantedItems, grantedGearIds, reclaimedGearIds };
}
