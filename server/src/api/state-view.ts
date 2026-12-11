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

export interface RadioBulletinPayload {
  day_key: string;
  generated_hm: string;
  severity: 'NORMAL' | 'WARN' | 'ALERT';
  headline: string;
  lines: string[];
}

export interface EspStatePayload {
  world_id: string;
  revision: number;
  rev: number;
  sync_hm: string;
  alert_priority: 'CRISIS' | 'EVENT' | 'CLAIM' | 'RECRUIT' | 'NONE';
  haptic: 'CONFIRM' | 'ALERT' | 'DANGER' | 'NONE';
  bulletin: string;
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
  pending_crisis: { id: string; threat_system: string; severity: number; title: string; soft_deadline_utc_ms: number | null; tribute_surcharge_active: boolean; choices: Array<{ tactic: string; label: string }> } | null;
  inbox: string[];
  inbox_truncated: boolean;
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

function buildRadioBulletin(params: {
  config: GameConfig;
  world: { last_heartbeat_day: string; is_hibernating: number };
  resources: {
    water: number;
    food: number;
    power: number;
    water_max: number;
    food_max: number;
    power_max: number;
  };
  buildings: Array<{ building_id: string; level: number; status: string }>;
  scavenger: ScavengerRow | null;
  candidatesCount: number;
  activeExp: (ExpeditionRow & { eta_sec: number; pct: number }) | null;
  corpseBeaconZoneId: string | null;
  crisesCount: number;
  latestLedger: { summary_short: string; occurred_at_utc_ms: number } | undefined;
  nowUtcMs: number;
}): RadioBulletinPayload {
  const {
    config,
    world,
    resources,
    buildings,
    scavenger,
    candidatesCount,
    activeExp,
    corpseBeaconZoneId,
    crisesCount,
    latestLedger,
    nowUtcMs,
  } = params;

  const bMap: Record<string, { level: number; status: string }> = {};
  for (const b of buildings) bMap[b.building_id] = b;

  const solarOut =
    config.buildings.solar_grid?.levels[String(bMap.solar_grid?.level ?? 1)]?.power_per_day ?? 6;
  const purifierOut =
    bMap.water_purifier?.status === 'ACTIVE'
      ? (config.buildings.water_purifier?.levels[String(bMap.water_purifier?.level ?? 1)]
          ?.water_per_day ?? 4)
      : 0;
  const gardenOut =
    bMap.hydroponic_garden?.status === 'ACTIVE'
      ? (config.buildings.hydroponic_garden?.levels[String(bMap.hydroponic_garden?.level ?? 1)]
          ?.food_per_day ?? 4)
      : 0;

  const drain = config.resources.daily_drain;
  const netWater = purifierOut - drain.water;
  const netFood = gardenOut - drain.food;
  const netPower = solarOut - drain.power;

  const isHibernating = Boolean(world.is_hibernating);
  const lowWater = resources.water <= config.resources.floor_tier3_min_water;
  const lowPower = resources.power <= config.resources.floor_tier3_min_power;
  const lowFood = resources.food <= config.resources.floor_tier3_min_water;

  const expZoneName = activeExp
    ? (config.zones[activeExp.zone_id]?.name ?? activeExp.zone_id)
    : null;

  let severity: RadioBulletinPayload['severity'] = 'NORMAL';
  if (crisesCount > 0 || activeExp?.phase === 'WAITING_ORDER' || !scavenger) {
    severity = 'ALERT';
  } else if (
    isHibernating ||
    lowWater ||
    lowPower ||
    lowFood ||
    Boolean(corpseBeaconZoneId) ||
    activeExp?.phase === 'ARRIVED_WAIT_CLAIM'
  ) {
    severity = 'WARN';
  }

  let headline = `TRẠM 09 ỔN ĐỊNH · Ngày ${world.last_heartbeat_day}`;
  if (crisesCount > 0) {
    headline = `KHẨN: ${crisesCount} sự cố căn cứ đang chờ xử lý!`;
  } else if (activeExp?.phase === 'WAITING_ORDER') {
    headline = `ĐIỆN KHẨN: ${scavenger?.name ?? 'Scavenger'} chờ chỉ thị tại ${expZoneName}.`;
  } else if (!scavenger && candidatesCount > 0) {
    headline = `NHÂN SỰ: Trạm 09 trống vị trí — có ${candidatesCount} ứng viên chờ duyệt.`;
  } else if (activeExp?.phase === 'ARRIVED_WAIT_CLAIM') {
    headline = `NHẬN ĐỒ: ${scavenger?.name ?? 'Scavenger'} đã về tới cửa Trạm 09.`;
  } else if (isHibernating) {
    headline = `NGỦ ĐÔNG: Tài nguyên chạm sàn ${config.resources.floor}, Lưới Pin đang sạc bù.`;
  } else if (activeExp && expZoneName) {
    headline = `THỰC ĐỊA: ${scavenger?.name ?? 'Scavenger'} đang đi ${expZoneName} (${activeExp.pct}%).`;
  }

  const fmtNet = (v: number) => `${v >= 0 ? '+' : ''}${v}/ng`;
  const lines: string[] = [
    `Kho: Nước ${Math.round(resources.water)}/${resources.water_max} (${fmtNet(netWater)}), Lương ${Math.round(resources.food)}/${resources.food_max} (${fmtNet(netFood)}), Điện ${Math.round(resources.power)}/${resources.power_max} (${fmtNet(netPower)}).`,
  ];

  if (isHibernating) {
    lines.push(
      `Ngủ đông Realchill đang bật: Lưới Pin sạc +${solarOut}/ng để hồi phục; Tầng 3–4 tạm khóa tới khi Nước & Điện > ${config.resources.floor_tier3_min_water}.`
    );
  } else if (lowWater || lowPower || lowFood) {
    const lowList = [
      lowWater ? 'Nước' : null,
      lowFood ? 'Lương thực' : null,
      lowPower ? 'Điện' : null,
    ].filter(Boolean);
    lines.push(`Cảnh báo mức thấp: ${lowList.join(', ')} <= ${config.resources.floor_tier3_min_water}.`);
  }

  if (activeExp && expZoneName) {
    lines.push(
      `Chuyến đi: ${expZoneName} [${activeExp.phase}] · tiến độ ${activeExp.pct}%${activeExp.eta_sec > 0 ? ` (còn ~${Math.ceil(activeExp.eta_sec / 60)}p)` : ''}.`
    );
  } else if (scavenger) {
    lines.push(
      `Nhân sự trực trạm: ${scavenger.name} — HP ${scavenger.hp}/100, Thể lực ${Math.round(scavenger.stamina)}/100, Xạ ${Math.round(scavenger.radiation)}%.`
    );
  }

  if (corpseBeaconZoneId) {
    const bZone = config.zones[corpseBeaconZoneId]?.name ?? corpseBeaconZoneId;
    lines.push(`Tín hiệu di vật đang phát tại ${bZone}.`);
  }

  if (latestLedger) {
    lines.push(
      `Tin gần nhất [${formatLocalHm(latestLedger.occurred_at_utc_ms)}]: ${latestLedger.summary_short}`
    );
  }

  return {
    day_key: world.last_heartbeat_day,
    generated_hm: formatLocalHm(nowUtcMs),
    severity,
    headline,
    lines,
  };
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
    god_mode: number;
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
    .prepare(
      'SELECT building_id, level, status, condition, updated_at_utc_ms FROM buildings WHERE world_id = ?'
    )
    .all(worldId) as Array<{
    building_id: string;
    level: number;
    status: string;
    condition: 'INTACT' | 'DAMAGED' | 'CONTAMINATED';
    updated_at_utc_ms: number;
  }>;

  const scavenger = getActiveScavenger(db, worldId) ?? null;
  const roster = db
    .prepare("SELECT * FROM scavengers WHERE world_id = ? AND status != 'DEAD' ORDER BY generation_no DESC, recruited_at_utc_ms DESC, id DESC")
    .all(worldId) as unknown as Array<ScavengerRow & { status: string }>;
  const scavengers = roster.map((member) => ({
    ...member,
    gear_bonuses: member.status === 'CANDIDATE' ? null : computeGearBonuses(db, config, member),
  }));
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

  const dailyWeather = db.prepare('SELECT * FROM daily_weather WHERE world_id = ? AND day_key = ?')
    .get(worldId, world.last_heartbeat_day) as {
      day_key: string; weather_code: string; source: string; esp_bulletin: string;
      web_bulletin: string; modifiers_json: string;
    } | undefined;

  const crises = db
    .prepare("SELECT id, threat_system, severity, status, title, created_at_utc_ms, soft_deadline_utc_ms FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING' ORDER BY created_at_utc_ms LIMIT 2")
    .all(worldId) as Array<{ id: string; threat_system: string; severity: number; status: string; title: string; created_at_utc_ms: number; soft_deadline_utc_ms: number | null }>;
  const safeCrises = crises.map((crisis) => ({ ...crisis, tribute_surcharge_active: crisis.soft_deadline_utc_ms !== null && nowUtcMs > crisis.soft_deadline_utc_ms }));
  const threatStates = db.prepare('SELECT threat_system, state, pressure, severity, prepared_mitigation_pct, updated_at_utc_ms FROM threat_states WHERE world_id = ? ORDER BY threat_system').all(worldId);
  const foreshadowing = db.prepare('SELECT id, threat_system, cause_chain_key, stage, title, detail, mitigated, occurred_at_utc_ms FROM foreshadowing_clues WHERE world_id = ? ORDER BY occurred_at_utc_ms DESC LIMIT 6').all(worldId);

  const npcs = db.prepare('SELECT npc_id, trust_score, attitude, current_zone_id, rotation_day_key, flags_json, memory_summary_json FROM external_npcs WHERE world_id = ? ORDER BY npc_id').all(worldId);
  const vaultProgress = db.prepare("SELECT status, COUNT(*) AS count FROM blind_vault_entries WHERE world_id = ? GROUP BY status").all(worldId);

  const recentLedger = db
    .prepare(
      `SELECT seq, event_id, event_type, actor_type, location, summary_short, occurred_at_utc_ms
       FROM event_ledger WHERE world_id = ? ORDER BY seq DESC LIMIT 20`
    )
    .all(worldId) as Array<{
    seq: number;
    event_id: string;
    event_type: string;
    actor_type: string;
    location: string;
    summary_short: string;
    occurred_at_utc_ms: number;
  }>;

  const decodedRows = db
    .prepare('SELECT tape_id, decoded_at_utc_ms FROM decoded_tapes WHERE world_id = ? ORDER BY decoded_at_utc_ms ASC')
    .all(worldId) as Array<{ tape_id: string; decoded_at_utc_ms: number }>;
  const decodedTapes = decodedRows
    .map((r) => {
      const meta = config.storyTapes.find((t) => t.id === r.tape_id);
      if (!meta) return null;
      return {
        id: meta.id,
        code: meta.code,
        title: meta.title,
        location: meta.location,
        content: meta.content,
        decoded_at_utc_ms: r.decoded_at_utc_ms,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const radioBulletin = buildRadioBulletin({
    config,
    world,
    resources,
    buildings,
    scavenger,
    candidatesCount: candidates.length,
    activeExp: activeExpedition,
    corpseBeaconZoneId: (corpseBeacon as { zone_id?: string } | null)?.zone_id ?? null,
    crisesCount: crises.length,
    latestLedger: recentLedger[0],
    nowUtcMs,
  });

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
      god_mode: Boolean(world.god_mode),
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
    scavengers,
    weather: dailyWeather ? {
      day_key: dailyWeather.day_key,
      weather_code: dailyWeather.weather_code,
      source: dailyWeather.source,
      esp_bulletin: dailyWeather.esp_bulletin,
      web_bulletin: dailyWeather.web_bulletin,
      modifiers: JSON.parse(dailyWeather.modifiers_json) as Record<string, number>,
    } : null,
    candidates,
    active_expedition: activeExpedition,
    corpse_beacon: corpseBeacon,
    unlocked_zones: unlockedZones,
    permanent_unlocks: permanentUnlocks,
    inventory,
    gear,
    crises: safeCrises,
    threat_states: threatStates,
    foreshadowing,
    external_npcs: npcs,
    blind_vault_progress: vaultProgress,
    recent_ledger: recentLedger,
    decoded_tapes: decodedTapes,
    radio_bulletin: radioBulletin,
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
    .prepare('SELECT protocol_world_id, state_rev, is_hibernating, god_mode FROM worlds WHERE id = ?')
    .get(worldId) as { protocol_world_id: string; state_rev: number; is_hibernating: number; god_mode: number };

  const res = db
    .prepare('SELECT water, food, power, defense FROM base_resources WHERE world_id = ?')
    .get(worldId) as { water: number; food: number; power: number; defense: number };

  const scav = getActiveScavenger(db, worldId) ?? null;
  const candidates = db
    .prepare("SELECT id, name, background_id FROM scavengers WHERE world_id = ? AND status = 'CANDIDATE'")
    .all(worldId) as Array<{ id: string; name: string; background_id: string }>;
  const exp = getActiveExpedition(db, worldId) ?? null;
  const pendingCrisisCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING'").get(worldId) as { cnt: number }
  ).cnt;
  const crisis = db.prepare("SELECT id, threat_system, severity, title, soft_deadline_utc_ms FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING' ORDER BY created_at_utc_ms LIMIT 1").get(worldId) as { id: string; threat_system: string; severity: number; title: string; soft_deadline_utc_ms: number | null } | undefined;

  const godMode = Boolean(world.god_mode);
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
      'SELECT summary_short, occurred_at_utc_ms FROM event_ledger WHERE world_id = ? ORDER BY seq DESC LIMIT 6'
    )
    .all(worldId) as Array<{ summary_short: string; occurred_at_utc_ms: number }>;

  const inboxTruncated = ledgerRows.length > 5;
  const inbox = ledgerRows.slice(0, 5).map((l) => `${formatLocalHm(l.occurred_at_utc_ms)} · ${l.summary_short}`);

  const stacksRows = db
    .prepare('SELECT item_id, qty FROM inventory_stacks WHERE world_id = ? AND qty > 0')
    .all(worldId) as Array<{ item_id: string; qty: number }>;
  const stacks: Record<string, number> = {};
  for (const r of stacksRows) {
    stacks[r.item_id] = r.qty;
  }

  const actions: EspStatePayload['actions'] = [];
  if (crisis) {
    for (const tactic of ['FIGHT', 'COUNTERMEASURE', 'RETREAT_FORTIFY']) actions.push({ cmd: 'RESOLVE_CRISIS', label: `${tactic} ${crisis.threat_system}`.slice(0, 28), online_only: true, payload: { crisis_id: crisis.id, tactic } });
  }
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
    for (const c of candidates) {
      const bgName = config.backgrounds[c.background_id as keyof typeof config.backgrounds]?.name ?? c.background_id;
      actions.push({
        cmd: 'RECRUIT_SCAVENGER',
        label: `Tuyển ${c.name} (${bgName})`.slice(0, 28),
        online_only: true,
        payload: { candidate_id: c.id },
      });
    }
  } else if (scav?.status === 'IDLE') {
    const unlockedRows = world.god_mode
      ? Object.keys(config.zones).map((zone_id) => ({ zone_id }))
      : (db.prepare('SELECT zone_id FROM zone_unlocks WHERE world_id = ?').all(worldId) as Array<{ zone_id: string }>);
    for (const z of unlockedRows) {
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
       WHERE world_id = ? AND location = 'EQUIPPED'
       ORDER BY created_at_utc_ms DESC`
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

  const expZoneName = exp ? (config.zones[exp.zone_id]?.name ?? exp.zone_id) : null;
  let bulletinText = `TRAM 09: Nuoc ${Math.round(res.water)} · Luong ${Math.round(res.food)} · Dien ${Math.round(res.power)}`;
  if (alertPriority === 'CRISIS') {
    bulletinText = `KHAN: ${pendingCrisisCount} su co can cu cho xu ly`;
  } else if (alertPriority === 'EVENT' && pendingRaw) {
    bulletinText = `DIEN KHAN: ${pendingRaw.title}`;
  } else if (alertPriority === 'CLAIM' && expZoneName) {
    bulletinText = `NHAN DO: Ve tu ${expZoneName}`;
  } else if (alertPriority === 'RECRUIT') {
    bulletinText = 'NHAN SU: Can tuyen Scavenger moi';
  } else if (world.is_hibernating) {
    bulletinText = 'NGU DONG: Luoi Pin dang sac bu';
  } else if (exp && expProgress && expZoneName) {
    bulletinText = `THUC DIA: ${expZoneName} (${expProgress.pct}%)`;
  }

  const payload: EspStatePayload = {
    world_id: world.protocol_world_id,
    revision: world.state_rev,
    rev: world.state_rev,
    sync_hm: formatLocalHm(nowUtcMs),
    alert_priority: alertPriority,
    haptic: hapticOverride ?? defaultHaptic,
    bulletin: bulletinText.slice(0, 80),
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
          pages: pendingRaw.pages,
          choices: pendingRaw.choices,
        }
      : null,
    pending_crisis: crisis ? { id: crisis.id, threat_system: crisis.threat_system, severity: crisis.severity, title: crisis.title, soft_deadline_utc_ms: crisis.soft_deadline_utc_ms, tribute_surcharge_active: crisis.soft_deadline_utc_ms !== null && nowUtcMs > crisis.soft_deadline_utc_ms, choices: ['FIGHT', 'COUNTERMEASURE', 'RETREAT_FORTIFY'].map((tactic) => ({ tactic, label: tactic })) } : null,
    inbox,
    inbox_truncated: inboxTruncated,
    actions,
    cache: {
      stacks,
      gear: gearList,
    },
  };

  return payload;
}
