export type GearSlot = 'weapon' | 'armor' | 'accessory';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';
export type BuildingId =
  | 'radio_station'
  | 'water_purifier'
  | 'hydroponic_garden'
  | 'workbench'
  | 'solar_grid';

export interface GearAffix {
  affix_id: string;
  value: number;
}

export interface GearItem {
  id: string;
  template_id: string;
  name: string;
  slot: GearSlot;
  rarity: Rarity;
  durability: number;
  max_durability: number;
  affixes: GearAffix[];
  location: 'STASH' | 'EQUIPPED' | 'CORPSE_BEACON';
  roll_seed: string;
}

export interface Scavenger {
  id: string;
  generation_no: number;
  name: string;
  background_id: string;
  status: 'CANDIDATE' | 'IDLE' | 'ON_EXPEDITION' | 'DEAD';
  hp: number;
  stamina: number;
  radiation: number;
  morale: number;
  weapon_gear_id: string | null;
  armor_gear_id: string | null;
  accessory_gear_id: string | null;
  gear_bonuses: Record<string, number> | null;
}

export interface ScavengerCandidate {
  id: string;
  generation_no: number;
  name: string;
  background_id: string;
}

export interface PendingEvent {
  id: string;
  kind: 'ENCOUNTER' | 'CORPSE_BEACON' | 'BLIND_VAULT' | 'EXTERNAL_NPC';
  title: string;
  pages: string[];
  choices: Array<{ id: string; label: string }>;
  beacon_id?: string;
}

export interface ActiveExpedition {
  id: string;
  scavenger_id: string;
  zone_id: string;
  phase:
    | 'TRAVELING_OUT'
    | 'EXPLORING'
    | 'WAITING_ORDER'
    | 'RETURNING'
    | 'ARRIVED_WAIT_CLAIM';
  total_duration_sec: number;
  elapsed_active_sec: number;
  eta_sec: number;
  pct: number;
  pending_event: PendingEvent | null;
  staged_loot_json: string | null;
  waiting_order_deadline_utc_ms: number | null;
}

export interface CorpseBeacon {
  id: string;
  scavenger_name: string;
  generation_no: number;
  zone_id: string;
  status: string;
  created_at_utc_ms: number;
}

export interface LedgerItem {
  seq: number;
  event_id: string;
  event_type: string;
  actor_type: string;
  location: string;
  summary_short: string;
  occurred_at_utc_ms: number;
}

export interface RadioBulletin {
  day_key: string;
  generated_hm: string;
  severity: 'NORMAL' | 'WARN' | 'ALERT';
  headline: string;
  lines: string[];
}

export interface DecodedTape {
  id: string;
  code: string;
  title: string;
  location: string;
  content: string;
  decoded_at_utc_ms: number;
}

export interface CoreWorldState {
  world: {
    id: string;
    state_rev: number;
    server_utc_ms: number;
    display_tz: string;
    sync_hm: string;
    last_heartbeat_day: string;
    time_scale: number;
    waiting_order_timeout_hours: number;
    god_mode: boolean;
    is_hibernating: boolean;
  };
  resources: {
    water: number;
    food: number;
    power: number;
    defense: number;
    water_max: number;
    food_max: number;
    power_max: number;
    defense_max: number;
  };
  buildings: Array<{
    building_id: BuildingId;
    name: string;
    level: number;
    status: string;
    condition?: 'INTACT' | 'DAMAGED' | 'CONTAMINATED';
    updated_at_utc_ms: number;
  }>;
  scavenger: Scavenger | null;
  scavengers: Scavenger[];
  weather: {
    day_key: string;
    weather_code: string;
    source: string;
    esp_bulletin: string;
    web_bulletin: string;
    modifiers: Record<string, number>;
  } | null;
  candidates: ScavengerCandidate[];
  active_expedition: ActiveExpedition | null;
  corpse_beacon: CorpseBeacon | null;
  unlocked_zones: string[];
  permanent_unlocks: string[];
  inventory: Array<{ item_id: string; qty: number }>;
  gear: GearItem[];
  crises: Array<{ id: string; threat_system: string; severity: number; status: string; title: string; created_at_utc_ms: number; soft_deadline_utc_ms: number | null; tribute_surcharge_active: boolean }>;
  threat_states: Array<{ threat_system: string; state: string; pressure: number; severity: number; prepared_mitigation_pct: number; updated_at_utc_ms: number }>;
  foreshadowing: Array<{ id: string; threat_system: string; cause_chain_key: string; stage: number; title: string; detail: string; mitigated: number; occurred_at_utc_ms: number }>;
  external_npcs: Array<{ npc_id: string; trust_score: number; attitude: string; current_zone_id: string; rotation_day_key: string; flags_json: string; memory_summary_json: string }>;
  blind_vault_progress: Array<{ status: string; count: number }>;
  recent_ledger: LedgerItem[];
  decoded_tapes: DecodedTape[];
  radio_bulletin: RadioBulletin;
}

export interface ZoneMeta {
  name: string;
  tier: number;
  base_duration_sec: number;
  stamina_cost: number;
  radiation_gain: number;
  encounter_chance: number;
  max_gear_rarity: Rarity;
  gear_drop_chance: number;
  unlock: {
    radio_station_level: number;
    map_fragments_cost: number;
    permanent_unlock_required: string | null;
  };
}

export interface BuildingLevelMeta {
  max_tier_unlocked?: number;
  hidden_signal_bonus_pct?: number;
  water_per_day?: number;
  rad_decay_per_hour?: number;
  food_per_day?: number;
  max_recipe_tier?: number;
  repair_discount_pct?: number;
  power_per_day?: number;
  defense_max?: number;
  upgrade_cost?: {
    power: number;
    items: Record<string, number>;
  };
}

export interface ContentMeta {
  buildings: Record<
    BuildingId,
    { name: string; max_level: number; levels: Record<string, BuildingLevelMeta> }
  >;
  zones: Record<string, ZoneMeta>;
  items: Record<
    string,
    {
      name: string;
      category: string;
      usable: boolean;
      grants_permanent_unlock?: string;
      effects?: Record<string, number>;
    }
  >;
  recipes: Record<
    string,
    {
      name: string;
      workbench_level: number;
      output_item_id: string;
      output_qty: number;
      ingredients: Record<string, number>;
      power_cost?: number;
    }
  >;
  backgrounds: Record<string, { name: string; tone_hint: string }>;
  gear_rarities: Record<Rarity, { label: string }>;
  affixes: Record<string, { short_label: string }>;
  resources: {
    floor: number;
    floor_tier3_min_water: number;
    floor_tier3_min_power: number;
    daily_drain: { water: number; food: number; power: number };
  };
  workbench_repair_cost: {
    ingredients: Record<string, number>;
  };
  story_tapes_total: number;
}

export interface CommandResult {
  idempotency_key: string;
  command_type: string;
  status: 'APPLIED' | 'SKIPPED_STALE';
  code?: string;
  message?: string;
  data?: Record<string, unknown>;
  resulting_state_rev: number;
  haptic: 'CONFIRM' | 'ALERT' | 'DANGER' | 'NONE';
}

export interface EspStatePayload {
  rev: number;
  sync_hm: string;
  alert_priority: 'CRISIS' | 'EVENT' | 'CLAIM' | 'RECRUIT' | 'NONE';
  haptic: 'CONFIRM' | 'ALERT' | 'DANGER' | 'NONE';
  bulletin?: string;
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
  pending_crisis: {
    id: string;
    threat_system: string;
    severity: number;
    title: string;
    soft_deadline_utc_ms: number | null;
    tribute_surcharge_active: boolean;
    choices: Array<{ tactic: string; label: string }>;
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

export interface EspOutboxCommand {
  idempotency_key: string;
  client_seq: number;
  command_type: string;
  payload: Record<string, unknown>;
  label?: string;
}

export interface DeviceSessionItem {
  device_id: string;
  device_type: string;
  last_seen_at_utc_ms: number;
  last_state_rev: number;
  last_ip: string | null;
}

export interface DeviceTokenItem {
  id: string;
  device_id: string;
  device_type: 'ESP32' | 'ANDROID';
  label: string;
  created_at_utc_ms: number;
  last_used_at_utc_ms: number | null;
  revoked_at_utc_ms: number | null;
}
