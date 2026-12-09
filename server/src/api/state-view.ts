import type { DatabaseSync } from 'node:sqlite';
import { formatLocalHm } from '../clock/game-clock.js';
import type { GameConfig } from '../config/yaml-loader.js';
import {
  type ExpeditionRow,
  type PendingEventPayload,
  type ScavengerRow,
  getActiveExpedition,
  getActiveScavenger,
} from '../engine/expedition.js';
import { type GearRow, computeGearBonuses, formatGearShortStats } from '../engine/gear.js';

export interface EspStatePayload {
  rev: number;
  sync_hm: string;
  alert_priority: 'CRISIS' | 'EVENT' | 'CLAIM' | 'RECRUIT' | 'NONE';
  haptic: 'CONFIRM' | 'ALERT' | 'DANGER' | 'NONE';
  base: {
    water: number;
    food: number;
    power: number;
    defense: number;
    hibernating: boolean;
  };
  scav: {
    name: string;
    bg: string;
    status: string;
    hp: number;
    stam: number;
    rad: number;
    mor: number;
  } | null;
  exp: {
    id: string;
    zone_id: string;
    zone_name: string;
    phase: string;
    eta_sec: number;
    pct: number;
  } | null;
  pending_event: {
    id: string;
    title: string;
    pages: string[];
    choices: Array<{ id: string; label: string }>;
  } | null;
  inbox: string[];
  actions: Array<{
    cmd: string;
    label: string;
    online_only: boolean;
    payload?: Record<string, unknown>;
  }>;
  cache: {
    stacks: Record<string, number>;
    gear: Array<{
      id: string;
      name: string;
      slot: string;
      dur: number;
      max: number;
      eq: boolean;
      stats: string;
    }>;
  };
}

function computeExpeditionProgress(exp: ExpeditionRow, nowUtcMs: number): {
  eta_sec: number;
  pct: number;
} {
  if (exp.phase === 'ARRIVED_WAIT_CLAIM') return { eta_sec: 0, pct: 100 };
  if (exp.phase === 'WAITING_ORDER') {
    const pct = Math.min(99, Math.round((exp.elapsed_active_sec / exp.total_duration_sec) * 100));
    return { eta_sec: 0, pct };
  }
  const activeElapsed =
    exp.elapsed_active_sec + Math.max(0, (nowUtcMs - exp.phase_started_at_utc_ms) / 1000);
  const eta_sec = Math.max(1, Math.ceil(exp.total_duration_sec - activeElapsed));
  const pct = Math.min(99, Math.max(0, Math.round((activeElapsed / exp.total_duration_sec) * 100)));
  return { eta_sec, pct };
}

export function buildCoreWorldState(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  nowUtcMs: number
) {
  const world = db.prepare('SELECT * FROM worlds WHERE id = ?').get(worldId) as {
    id: string;
    world_seed: string;
    state_rev: number;
    created_at_utc_ms: number;
    last_advanced_at_utc_ms: number;
    last_heartbeat_day: string;
    time_scale: number;
    waiting_order_timeout_hours: number;
    is_hibernating: number;
    config_version: string;
  };

  const resources = db.prepare('SELECT * FROM base_resources WHERE world_id = ?').get(worldId) as {
    water: number;
    food: number;
    power: number;
    defense: number;
    water_max: number;
    food_max: number;
    power_max: number;
    defense_max: number;
    updated_at_utc_ms: number;
  };

  const buildings = db
    .prepare('SELECT building_id, level, status, updated_at_utc_ms FROM buildings WHERE world_id = ?')
    .all(worldId) as Array<{
    building_id: string;
    level: number;
    status: string;
    updated_at_utc_ms: number;
  }>;

  const scavenger = getActiveScavenger(db, worldId) ?? null;
  const candidates = db
    .prepare("SELECT id, generation_no, name, background_id FROM scavengers WHERE world_id = ? AND status = 'CANDIDATE'")
    .all(worldId) as Array<{
    id: string;
    generation_no: number;
    name: string;
    background_id: string;
  }>;

  const activeExpRow = getActiveExpedition(db, worldId) ?? null;
  const activeExpedition = activeExpRow
    ? {
        ...activeExpRow,
        ...computeExpeditionProgress(activeExpRow, nowUtcMs),
        pending_event: activeExpRow.pending_event_json
          ? (JSON.parse(activeExpRow.pending_event_json) as PendingEventPayload)
          : null,
      }
    : null;

  const corpseBeacon =
    (db
      .prepare("SELECT * FROM corpse_beacons WHERE world_id = ? AND status = 'ACTIVE' LIMIT 1")
      .get(worldId) as Record<string, unknown> | undefined) ?? null;

  const unlockedZones = (
    db.prepare('SELECT zone_id FROM zone_unlocks WHERE world_id = ?').all(worldId) as Array<{
      zone_id: string;
    }>
  ).map((r) => r.zone_id);

  const permanentUnlocks = (
    db
      .prepare('SELECT unlock_key FROM permanent_unlocks WHERE world_id = ?')
      .all(worldId) as Array<{ unlock_key: string }>
  ).map((r) => r.unlock_key);

  const inventory = db
    .prepare('SELECT item_id, qty FROM inventory_stacks WHERE world_id = ? ORDER BY item_id')
    .all(worldId) as Array<{ item_id: string; qty: number }>;

  const gear = (
    db
      .prepare("SELECT * FROM gear_items WHERE world_id = ? AND location != 'CORPSE_BEACON' ORDER BY created_at_utc_ms DESC")
      .all(worldId) as unknown as GearRow[]
  ).map((g) => ({
    ...g,
    affixes: JSON.parse(g.affixes_json),
  }));

  const gearBonuses = scavenger ? computeGearBonuses(db, config, scavenger) : null;

  const crises = db
    .prepare("SELECT * FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING'")
    .all(worldId);

  const recentLedger = db
    .prepare(
      `SELECT seq, event_id, event_type, actor_type, location, summary_short, occurred_at_utc_ms
       FROM event_ledger WHERE world_id = ? ORDER BY seq DESC LIMIT 20`
    )
    .all(worldId);

  return {
    world: {
      id: world.id,
      state_rev: world.state_rev,
      server_utc_ms: nowUtcMs,
      display_tz: 'Asia/Ho_Chi_Minh',
      sync_hm: formatLocalHm(nowUtcMs),
      last_heartbeat_day: world.last_heartbeat_day,
      time_scale: world.time_scale,
      waiting_order_timeout_hours: world.waiting_order_timeout_hours,
      is_hibernating: Boolean(world.is_hibernating),
    },
    resources: {
      water: Math.round(resources.water * 10) / 10,
      food: Math.round(resources.food * 10) / 10,
      power: Math.round(resources.power * 10) / 10,
      defense: Math.round(resources.defense * 10) / 10,
      water_max: resources.water_max,
      food_max: resources.food_max,
      power_max: resources.power_max,
      defense_max: resources.defense_max,
    },
    buildings: buildings.map((b) => ({
      ...b,
      name: config.buildings[b.building_id as keyof typeof config.buildings]?.name ?? b.building_id,
    })),
    scavenger: scavenger ? { ...scavenger, gear_bonuses: gearBonuses } : null,
    candidates,
    active_expedition: activeExpedition,
    corpse_beacon: corpseBeacon,
    unlocked_zones: unlockedZones,
    permanent_unlocks: permanentUnlocks,
    inventory,
    gear,
    crises,
    recent_ledger: recentLedger,
  };
}

const ESP_MAX_BYTES = 3584;

export function buildEspState(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  nowUtcMs: number,
  hapticOverride?: EspStatePayload['haptic']
): EspStatePayload {
  const world = db
    .prepare('SELECT state_rev, is_hibernating FROM worlds WHERE id = ?')
    .get(worldId) as { state_rev: number; is_hibernating: number };

  const res = db
    .prepare('SELECT water, food, power, defense FROM base_resources WHERE world_id = ?')
    .get(worldId) as { water: number; food: number; power: number; defense: number };

  const scav = getActiveScavenger(db, worldId) ?? null;
  const candidates = db
    .prepare("SELECT id, name, background_id FROM scavengers WHERE world_id = ? AND status = 'CANDIDATE'")
    .all(worldId) as Array<{ id: string; name: string; background_id: string }>;
  const exp = getActiveExpedition(db, worldId) ?? null;
  const pendingCrisisCount = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING'")
      .get(worldId) as { cnt: number }
  ).cnt;

  let alertPriority: EspStatePayload['alert_priority'] = 'NONE';
  if (pendingCrisisCount > 0) alertPriority = 'CRISIS';
  else if (exp?.phase === 'WAITING_ORDER') alertPriority = 'EVENT';
  else if (exp?.phase === 'ARRIVED_WAIT_CLAIM') alertPriority = 'CLAIM';
  else if (!scav && candidates.length > 0) alertPriority = 'RECRUIT';

  const pendingRaw =
    exp?.phase === 'WAITING_ORDER' && exp.pending_event_json
      ? (JSON.parse(exp.pending_event_json) as PendingEventPayload)
      : null;

  const expProgress = exp ? computeExpeditionProgress(exp, nowUtcMs) : null;

  const ledgerRows = db
    .prepare(
      'SELECT summary_short, occurred_at_utc_ms FROM event_ledger WHERE world_id = ? ORDER BY seq DESC LIMIT 5'
    )
    .all(worldId) as Array<{ summary_short: string; occurred_at_utc_ms: number }>;

  const inbox = ledgerRows.map((l) => `${formatLocalHm(l.occurred_at_utc_ms)} · ${l.summary_short}`);

  const stacksRows = db
    .prepare('SELECT item_id, qty FROM inventory_stacks WHERE world_id = ? AND qty > 0')
    .all(worldId) as Array<{ item_id: string; qty: number }>;
  const stacks: Record<string, number> = {};
  for (const r of stacksRows) {
    stacks[r.item_id] = r.qty;
  }

  const actions: EspStatePayload['actions'] = [];
  if (alertPriority === 'EVENT' && pendingRaw && exp) {
    actions.push({ cmd: 'REPLY_EVENT', label: 'Trả lời bộ đàm', online_only: false });
  } else if (alertPriority === 'CLAIM' && exp) {
    actions.push({
      cmd: 'CLAIM_EXPEDITION',
      label: 'Nhận đồ chuyến về',
      online_only: true,
      payload: { expedition_id: exp.id },
    });
  } else if (alertPriority === 'RECRUIT') {
    for (const c of candidates.slice(0, 3)) {
      const bgName = config.backgrounds[c.background_id as keyof typeof config.backgrounds]?.name ?? c.background_id;
      actions.push({
        cmd: 'RECRUIT_SCAVENGER',
        label: `Tuyển ${c.name} (${bgName})`.slice(0, 28),
        online_only: true,
        payload: { candidate_id: c.id },
      });
    }
  } else if (scav?.status === 'IDLE') {
    const unlockedRows = db
      .prepare('SELECT zone_id FROM zone_unlocks WHERE world_id = ?')
      .all(worldId) as Array<{ zone_id: string }>;
    for (const z of unlockedRows.slice(0, 4)) {
      const zName = config.zones[z.zone_id]?.name ?? z.zone_id;
      actions.push({
        cmd: 'DISPATCH_EXPEDITION',
        label: `Đi ${zName}`.slice(0, 28),
        online_only: true,
        payload: { zone_id: z.zone_id },
      });
    }
  }

  for (const itemId of ['clean_water', 'canned_food', 'herbal_medkit', 'rad_away', 'stim_coffee']) {
    const qty = stacks[itemId];
    if (qty && qty > 0) {
      const itemName = config.items[itemId]?.name ?? itemId;
      actions.push({
        cmd: 'USE_ITEM',
        label: `Dùng ${itemName} (${qty})`.slice(0, 28),
        online_only: false,
        payload: { item_id: itemId },
      });
    }
  }

  const gearRows = db
    .prepare(
      `SELECT * FROM gear_items
       WHERE world_id = ? AND location IN ('EQUIPPED', 'STASH')
       ORDER BY CASE location WHEN 'EQUIPPED' THEN 0 ELSE 1 END, created_at_utc_ms DESC
       LIMIT 8`
    )
    .all(worldId) as unknown as GearRow[];

  const gearList = gearRows.map((g) => ({
    id: g.id,
    name: g.name,
    slot: g.slot,
    dur: g.durability,
    max: g.max_durability,
    eq: g.location === 'EQUIPPED',
    stats: formatGearShortStats(config, g.affixes_json),
  }));

  const defaultHaptic: EspStatePayload['haptic'] =
    alertPriority === 'CRISIS'
      ? 'DANGER'
      : alertPriority === 'EVENT' || alertPriority === 'CLAIM' || alertPriority === 'RECRUIT'
        ? 'ALERT'
        : 'NONE';

  const payload: EspStatePayload = {
    rev: world.state_rev,
    sync_hm: formatLocalHm(nowUtcMs),
    alert_priority: alertPriority,
    haptic: hapticOverride ?? defaultHaptic,
    base: {
      water: Math.round(res.water),
      food: Math.round(res.food),
      power: Math.round(res.power),
      defense: Math.round(res.defense),
      hibernating: Boolean(world.is_hibernating),
    },
    scav: scav
      ? {
          name: scav.name,
          bg: config.backgrounds[scav.background_id]?.name ?? scav.background_id,
          status: scav.status,
          hp: scav.hp,
          stam: Math.round(scav.stamina),
          rad: Math.round(scav.radiation),
          mor: scav.morale,
        }
      : null,
    exp:
      exp && expProgress
        ? {
            id: exp.id,
            zone_id: exp.zone_id,
            zone_name: config.zones[exp.zone_id]?.name ?? exp.zone_id,
            phase: exp.phase,
            eta_sec: expProgress.eta_sec,
            pct: expProgress.pct,
          }
        : null,
    pending_event: pendingRaw
      ? {
          id: pendingRaw.id,
          title: pendingRaw.title,
          pages: pendingRaw.pages.slice(0, 4),
          choices: pendingRaw.choices.slice(0, 3),
        }
      : null,
    inbox,
    actions: actions.slice(0, 8),
    cache: {
      stacks,
      gear: gearList,
    },
  };

  // Đảm bảo cứng <= 3,584 bytes UTF-8 cho ESP32
  while (Buffer.byteLength(JSON.stringify(payload), 'utf8') > ESP_MAX_BYTES) {
    if (payload.inbox.length > 2) {
      payload.inbox.pop();
    } else if (payload.cache.gear.length > 3) {
      payload.cache.gear.pop();
    } else if (payload.actions.length > 4) {
      payload.actions.pop();
    } else if (payload.inbox.length > 0) {
      payload.inbox.pop();
    } else if (payload.cache.gear.length > 0) {
      payload.cache.gear.pop();
    } else {
      break;
    }
  }

  return payload;
}
