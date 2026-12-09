import { z } from 'zod';

export const RaritySchema = z.enum(['common', 'uncommon', 'rare', 'epic']);
export type Rarity = z.infer<typeof RaritySchema>;

export const GearSlotSchema = z.enum(['weapon', 'armor', 'accessory']);
export type GearSlot = z.infer<typeof GearSlotSchema>;

export const AffixIdSchema = z.enum([
  'combat_power',
  'evasion',
  'rad_resist',
  'loot_bonus',
  'rare_find',
  'speed_boost',
  'durability_save',
]);
export type AffixId = z.infer<typeof AffixIdSchema>;

export const BuildingIdSchema = z.enum([
  'radio_station',
  'water_purifier',
  'hydroponic_garden',
  'workbench',
  'solar_grid',
]);
export type BuildingId = z.infer<typeof BuildingIdSchema>;

export const BackgroundIdSchema = z.enum([
  'electrician',
  'field_medic',
  'courier',
  'mechanic',
  'night_guard',
]);
export type BackgroundId = z.infer<typeof BackgroundIdSchema>;

export const BootstrapSchema = z.object({
  world_seed: z.string().min(1),
  resources: z.object({
    water: z.number().min(0),
    food: z.number().min(0),
    power: z.number().min(0),
    defense: z.number().min(0),
    water_max: z.number().int().positive(),
    food_max: z.number().int().positive(),
    power_max: z.number().int().positive(),
    defense_max: z.number().int().positive(),
  }),
  buildings: z.record(BuildingIdSchema, z.number().int().min(1).max(4)),
  unlocked_zones: z.array(z.string().min(1)).min(1),
  inventory: z.record(z.string().min(1), z.number().int().nonnegative()),
  starter_gear: z.object({
    template_id: z.string().min(1),
    slot: GearSlotSchema,
    rarity: RaritySchema,
  }),
});

export const ResourcesConfigSchema = z.object({
  floor: z.number().min(0),
  floor_tier3_min_water: z.number().min(0),
  floor_tier3_min_power: z.number().min(0),
  daily_drain: z.object({
    water: z.number().nonnegative(),
    food: z.number().nonnegative(),
    power: z.number().nonnegative(),
  }),
  idle_recovery: z.object({
    stamina_per_hour: z.number().nonnegative(),
    hibernating_stamina_cap: z.number().min(1).max(100),
    normal_stamina_cap: z.number().min(1).max(100),
    radiation_decay_per_hour_lv3_purifier: z.number().nonnegative(),
  }),
  heartbeat_hour_local: z.number().int().min(0).max(23),
  heartbeat_minute_local: z.number().int().min(0).max(59),
});

const UpgradeCostSchema = z.object({
  power: z.number().nonnegative(),
  items: z.record(z.string().min(1), z.number().int().positive()),
});

const BuildingLevelSchema = z.object({
  max_tier_unlocked: z.number().int().min(1).max(4).optional(),
  hidden_signal_bonus_pct: z.number().nonnegative().optional(),
  water_per_day: z.number().nonnegative().optional(),
  rad_decay_per_hour: z.number().nonnegative().optional(),
  food_per_day: z.number().nonnegative().optional(),
  max_recipe_tier: z.number().int().min(1).max(4).optional(),
  repair_discount_pct: z.number().min(0).max(100).optional(),
  power_per_day: z.number().nonnegative().optional(),
  defense_max: z.number().positive().optional(),
  upgrade_cost: UpgradeCostSchema.optional(),
});

export const BuildingsConfigSchema = z.object({
  buildings: z.record(
    BuildingIdSchema,
    z.object({
      name: z.string().min(1),
      max_level: z.number().int().min(1).max(4),
      levels: z.record(z.string(), BuildingLevelSchema),
    })
  ),
});

export const ItemsConfigSchema = z.object({
  items: z.record(
    z.string().min(1),
    z.object({
      name: z.string().min(1),
      category: z.enum(['consumable', 'material', 'unlock_gear', 'tool', 'special']),
      usable: z.boolean(),
      grants_permanent_unlock: z.string().optional(),
      effects: z
        .object({
          base_water: z.number().optional(),
          base_food: z.number().optional(),
          scavenger_hp: z.number().optional(),
          scavenger_stamina: z.number().optional(),
          scavenger_radiation: z.number().optional(),
          scavenger_morale: z.number().optional(),
        })
        .optional(),
    })
  ),
});

export const RecipesConfigSchema = z.object({
  recipes: z.record(
    z.string().min(1),
    z.object({
      name: z.string().min(1),
      workbench_level: z.number().int().min(1).max(4),
      output_item_id: z.string().min(1),
      output_qty: z.number().int().positive(),
      ingredients: z.record(z.string().min(1), z.number().int().positive()),
      power_cost: z.number().nonnegative().optional(),
    })
  ),
  workbench_repair_cost: z.object({
    ingredients: z.record(z.string().min(1), z.number().int().positive()),
  }),
});

export const GearAndAffixesConfigSchema = z.object({
  rarities: z.record(
    RaritySchema,
    z.object({
      label: z.string().min(1),
      affix_min: z.number().int().positive(),
      affix_max: z.number().int().positive(),
      max_durability: z.number().int().positive(),
    })
  ),
  affix_caps: z.record(
    AffixIdSchema,
    z.object({
      min: z.number(),
      max: z.number(),
    })
  ),
  affixes: z.record(
    AffixIdSchema,
    z.object({
      short_label: z.string().min(1),
      ranges: z.record(RaritySchema, z.tuple([z.number(), z.number()])),
    })
  ),
  gear_templates: z.record(
    z.string().min(1),
    z.object({
      name: z.string().min(1),
      slot: GearSlotSchema,
    })
  ),
});

export const BackgroundsConfigSchema = z.object({
  backgrounds: z.record(
    BackgroundIdSchema,
    z.object({
      name: z.string().min(1),
      tone_hint: z.string().min(1),
      modifiers: z.object({
        loot_electric_bonus_pct: z.number().optional(),
        substation_risk_reduction_pct: z.number().optional(),
        rad_gain_pct: z.number().optional(),
        med_effect_bonus_pct: z.number().optional(),
        safe_trip_hp_regen: z.number().optional(),
        extra_loot_slots_delta: z.number().optional(),
        speed_boost_pct: z.number().optional(),
        combat_power_pct: z.number().optional(),
        durability_save_pct: z.number().optional(),
        rest_water_cost_pct: z.number().optional(),
        evasion_pct: z.number().optional(),
        climb_speed_penalty_pct: z.number().optional(),
      }),
    })
  ),
  candidate_names: z.array(z.string().min(1)).min(3),
});

export const ZonesConfigSchema = z.object({
  zones: z.record(
    z.string().min(1),
    z.object({
      name: z.string().min(1),
      tier: z.number().int().min(1).max(4),
      base_duration_sec: z.number().int().positive(),
      stamina_cost: z.number().int().nonnegative(),
      radiation_gain: z.number().nonnegative(),
      encounter_chance: z.number().min(0).max(1),
      max_gear_rarity: RaritySchema,
      gear_drop_chance: z.number().min(0).max(1),
      needs_climbing: z.boolean(),
      unlock: z.object({
        radio_station_level: z.number().int().min(1).max(4),
        map_fragments_cost: z.number().int().nonnegative(),
        permanent_unlock_required: z.string().nullable(),
      }),
      loot_table: z
        .array(
          z.object({
            item_id: z.string().min(1),
            min: z.number().int().positive(),
            max: z.number().int().positive(),
            weight: z.number().positive(),
          })
        )
        .min(1),
    })
  ),
});

export const EncountersP1Schema = z.object({
  encounters: z
    .array(
      z.object({
        id: z.string().min(1),
        min_tier: z.number().int().min(1).max(4),
        max_tier: z.number().int().min(1).max(4),
        title: z.string().min(1).max(40),
        pages: z.array(z.string().min(1).max(140)).min(1).max(4),
        choices: z
          .array(
            z.object({
              id: z.string().min(1),
              label: z.string().min(1).max(28),
              outcome: z.object({
                hp_delta: z.number().int(),
                radiation_delta: z.number().int(),
                morale_delta: z.number().int(),
                items: z.record(z.string().min(1), z.number().int().positive()).default({}),
                gear_bonus_rarity: RaritySchema.optional(),
                summary: z.string().min(1).max(140),
              }),
            })
          )
          .min(1)
          .max(3),
      })
    )
    .min(1),
});

export const StoryTapesConfigSchema = z.object({
  story_tapes: z
    .array(
      z.object({
        id: z.string().min(1),
        code: z.string().min(1).max(16),
        title: z.string().min(1).max(80),
        location: z.string().min(1).max(80),
        content: z.string().min(1).max(240),
      })
    )
    .min(1),
});
