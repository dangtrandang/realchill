import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import type { AffixId as SchemaAffixId, GearSlot, Rarity } from '../config/schemas.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';

export interface GearAffix {
  affix_id: SchemaAffixId;
  value: number;
}

export interface GearRow {
  id: string;
  world_id: string;
  template_id: string;
  name: string;
  slot: GearSlot;
  rarity: Rarity;
  durability: number;
  max_durability: number;
  affixes_json: string;
  location: 'STASH' | 'EQUIPPED' | 'CORPSE_BEACON';
  corpse_beacon_id: string | null;
  roll_seed: string;
  created_at_utc_ms: number;
}

export interface ComputedGearBonuses {
  combat_power: number;
  evasion: number;
  rad_resist: number;
  loot_bonus: number;
  rare_find: number;
  speed_boost: number; // âm = giảm thời gian chuyến đi
  durability_save: number;
}

export function emptyGearBonuses(): ComputedGearBonuses {
  return {
    combat_power: 0,
    evasion: 0,
    rad_resist: 0,
    loot_bonus: 0,
    rare_find: 0,
    speed_boost: 0,
    durability_save: 0,
  };
}

export function clampAffixTotal(
  config: GameConfig,
  totals: ComputedGearBonuses
): ComputedGearBonuses {
  const result = { ...totals };
  for (const key of Object.keys(result) as SchemaAffixId[]) {
    const cap = config.gear.affix_caps[key]!;
    result[key] = Math.max(cap.min, Math.min(cap.max, result[key]));
  }
  return result;
}

export function getEquippedGearRows(
  db: DatabaseSync,
  scavenger: {
    weapon_gear_id: string | null;
    armor_gear_id: string | null;
    accessory_gear_id: string | null;
  }
): GearRow[] {
  const ids = [
    scavenger.weapon_gear_id,
    scavenger.armor_gear_id,
    scavenger.accessory_gear_id,
  ].filter((x): x is string => Boolean(x));

  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(', ');
  return db
    .prepare(`SELECT * FROM gear_items WHERE id IN (${placeholders})`)
    .all(...ids) as unknown as GearRow[];
}

export function computeGearBonuses(
  db: DatabaseSync,
  config: GameConfig,
  scavenger: {
    weapon_gear_id: string | null;
    armor_gear_id: string | null;
    accessory_gear_id: string | null;
  }
): ComputedGearBonuses {
  const rows = getEquippedGearRows(db, scavenger);
  const totals = emptyGearBonuses();
  for (const row of rows) {
    if (row.durability <= 0) continue; // Hỏng tạm thời -> mất tác dụng buff
    const affixes = JSON.parse(row.affixes_json) as GearAffix[];
    for (const a of affixes) {
      totals[a.affix_id] += a.value;
    }
  }
  return clampAffixTotal(config, totals);
}

export function rollAndInsertGear(
  db: DatabaseSync,
  config: GameConfig,
  params: {
    worldId: string;
    slot?: GearSlot;
    rarity: Rarity;
    templateId?: string;
    rollSeed: string;
    location: 'STASH' | 'EQUIPPED';
    nowUtcMs: number;
  }
): GearRow {
  const rng = new DeterministicRng(params.rollSeed);
  const templates = Object.entries(config.gear.gear_templates);
  const filteredTemplates = params.templateId
    ? templates.filter(([id]) => id === params.templateId)
    : params.slot
      ? templates.filter(([, t]) => t.slot === params.slot)
      : templates;

  const chosen = rng.pickOne(filteredTemplates.length > 0 ? filteredTemplates : templates);
  const [templateId, tpl] = chosen;
  const rarityCfg = config.gear.rarities[params.rarity]!;
  const affixCount = rng.nextInt(rarityCfg.affix_min, rarityCfg.affix_max);
  const allAffixIds = Object.keys(config.gear.affixes) as SchemaAffixId[];
  const pickedAffixIds = rng.pickUnique(allAffixIds, affixCount);

  const affixes: GearAffix[] = pickedAffixIds.map((affixId) => {
    const [minVal, maxVal] = config.gear.affixes[affixId]!.ranges[params.rarity]!;
    const value = rng.nextInt(minVal, maxVal);
    return { affix_id: affixId, value };
  });

  const id = `gear_${crypto.createHash('sha256').update(params.rollSeed).digest('hex').slice(0, 16)}`;
  const row: GearRow = {
    id,
    world_id: params.worldId,
    template_id: templateId,
    name: tpl.name,
    slot: tpl.slot,
    rarity: params.rarity,
    durability: rarityCfg.max_durability,
    max_durability: rarityCfg.max_durability,
    affixes_json: JSON.stringify(affixes),
    location: params.location,
    corpse_beacon_id: null,
    roll_seed: params.rollSeed,
    created_at_utc_ms: params.nowUtcMs,
  };

  db.prepare(`
    INSERT INTO gear_items (
      id, world_id, template_id, name, slot, rarity,
      durability, max_durability, affixes_json, location,
      corpse_beacon_id, roll_seed, created_at_utc_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.world_id,
    row.template_id,
    row.name,
    row.slot,
    row.rarity,
    row.durability,
    row.max_durability,
    row.affixes_json,
    row.location,
    row.corpse_beacon_id,
    row.roll_seed,
    row.created_at_utc_ms
  );

  return row;
}

export function formatGearShortStats(config: GameConfig, affixesJson: string): string {
  const affixes = JSON.parse(affixesJson) as GearAffix[];
  return affixes
    .slice(0, 2)
    .map((a) => {
      const label = config.gear.affixes[a.affix_id]?.short_label ?? a.affix_id;
      const sign = a.value > 0 ? '+' : '';
      return `${sign}${a.value}% ${label}`;
    })
    .join(', ');
}

export function applyExpeditionDurabilityLoss(
  db: DatabaseSync,
  scavenger: {
    weapon_gear_id: string | null;
    armor_gear_id: string | null;
    accessory_gear_id: string | null;
  },
  rng: DeterministicRng,
  durabilitySavePct: number,
  hadEncounter: boolean
): void {
  const equipped = getEquippedGearRows(db, scavenger);
  const baseLoss = hadEncounter ? 2 : 1;
  const updateStmt = db.prepare('UPDATE gear_items SET durability = ? WHERE id = ?');
  for (const gear of equipped) {
    if (gear.durability <= 0) continue;
    let loss = baseLoss;
    if (durabilitySavePct > 0 && rng.nextFloat() * 100 < durabilitySavePct) {
      loss = Math.max(0, loss - 1);
    }
    const nextDurability = Math.max(0, gear.durability - loss);
    if (nextDurability !== gear.durability) {
      updateStmt.run(nextDurability, gear.id);
    }
  }
}
