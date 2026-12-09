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

export const BuildingConditionSchema = z.enum(['INTACT', 'DAMAGED', 'CONTAMINATED']);
export type BuildingCondition = z.infer<typeof BuildingConditionSchema>;

export const ThreatSystemSchema = z.enum(['mutant_beast', 'mutant_flora', 'roaming_raiders']);
export type ThreatSystemId = z.infer<typeof ThreatSystemSchema>;

export const WEATHER_CODES = [
  'CLEAR_SIGNAL',
  'SOLAR_FLARE',
  'TOXIC_FOG',
  'ACID_RAIN',
  'SCAVENGER_BOOM',
  'RAIDER_ALERT',
  'POWER_SURGE',
  'SUPPLY_SCARCITY',
  'STATIC_STORM',
  'COOL_BREEZE',
  'BLACK_MARKET',
  'ANOMALY_SPIKE',
] as const;

export const WeatherCodeSchema = z.enum(WEATHER_CODES);
export type WeatherCode = z.infer<typeof WeatherCodeSchema>;

export const WeatherP2ConfigSchema = z
  .object({
    weather_codes: z.record(
      WeatherCodeSchema,
      z.object({
        label: z.string().min(1).max(80),
        esp_bulletin: z.string().min(1).max(200),
        web_bulletin: z.string().min(1).max(500),
        keywords: z.array(z.string().min(1)).min(1),
        modifiers: z.object({
          water_drain_delta: z.number().int().min(-5).max(10),
          food_drain_delta: z.number().int().min(-5).max(10),
          power_prod_delta: z.number().int().min(-5).max(10),
          expedition_rad_delta: z.number().int().min(-10).max(20),
          loot_bonus_pct: z.number().int().min(-30).max(50),
          beast_pressure_bias: z.number().int().min(-20).max(30),
          flora_pressure_bias: z.number().int().min(-20).max(30),
          raider_pressure_bias: z.number().int().min(-20).max(30),
          beast_power_pct: z.number().int().min(-30).max(50),
          flora_rad_pct: z.number().int().min(-30).max(50),
          raider_aggro_pct: z.number().int().min(-30).max(50),
        }),
      })
    ),
  })
  .superRefine((data, ctx) => {
    for (const code of WEATHER_CODES) {
      if (!data.weather_codes[code]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing required weather_code: ${code}`,
        });
      }
    }
  });

const ThreatConfigEntrySchema = z
  .object({
    name: z.string().min(1),
    pressure_group: z.enum([
      'environment_physical',
      'environment_biological',
      'human_armed',
    ]),
    base_daily_drift: z.number().min(0).max(50),
    thresholds: z.object({
      foreshadow_1: z.number().positive(),
      foreshadow_2: z.number().positive(),
      crisis: z.number().positive().max(150),
    }),
    cooldown_hours: z.literal(48),
    soft_deadline_hours: z.number().int().positive().nullable(),
    tribute_surcharge_pct: z.number().min(0).max(100),
    mitigation: z.object({
      label: z.string().min(1).max(40),
      power_cost: z.number().nonnegative().max(10),
      items: z.record(z.string().min(1), z.number().int().positive()),
      pressure_reduction: z.number().positive().max(100),
      prepared_mitigation_pct: z.number().int().min(1).max(60),
    }),
    foreshadow_templates: z.object({
      stage_1: z.object({
        title: z.string().min(1).max(60),
        detail: z.string().min(1).max(140),
      }),
      stage_2: z.object({
        title: z.string().min(1).max(60),
        detail: z.string().min(1).max(140),
      }),
    }),
    zone_exposure: z.record(z.string().min(1), z.number().positive().max(50)),
  })
  .superRefine((entry, ctx) => {
    const { foreshadow_1, foreshadow_2, crisis } = entry.thresholds;
    if (!(foreshadow_1 < foreshadow_2 && foreshadow_2 < crisis)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'thresholds must satisfy foreshadow_1 < foreshadow_2 < crisis',
      });
    }
  });

export const ThreatsP2ConfigSchema = z
  .object({
    threats: z.record(ThreatSystemSchema, ThreatConfigEntrySchema),
  })
  .superRefine((data, ctx) => {
    for (const ts of ['mutant_beast', 'mutant_flora', 'roaming_raiders'] as const) {
      if (!data.threats[ts]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing threat system: ${ts}`,
        });
      }
    }
    const raiders = data.threats.roaming_raiders;
    if (raiders && (raiders.soft_deadline_hours !== 36 || raiders.tribute_surcharge_pct !== 25)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'roaming_raiders must enforce soft_deadline_hours=36 and tribute_surcharge_pct=25',
      });
    }
  });

const RepairLevelCostSchema = z.object({
  power: z.number().nonnegative().max(10),
  items: z.record(z.string().min(1), z.number().int().positive()),
});

export const CombatTacticSchema = z.enum([
  'FIGHT',
  'COUNTERMEASURE',
  'RETREAT_FORTIFY',
  'NEGOTIATE',
]);

export const CombatP2ConfigSchema = z
  .object({
    base_defender_hp_floor: z.literal(15),
    damaged_output_multiplier: z.literal(0.5),
    fortify_base: z.object({
      power_cost: z.number().nonnegative().max(10),
      items: z.record(z.string().min(1), z.number().int().positive()),
      defense_gain: z.number().int().positive(),
    }),
    building_repair_costs: z.object({
      damaged: z.record(z.enum(['1', '2', '3', '4']), RepairLevelCostSchema),
      contaminated: z.record(z.enum(['1', '2', '3', '4']), RepairLevelCostSchema),
    }),
    threat_ratings: z.record(
      ThreatSystemSchema,
      z.object({
        base_rating: z.number().positive(),
        severity_step_pct: z.number().nonnegative(),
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
    tactics: z.record(
      CombatTacticSchema,
      z.object({
        label: z.string().min(1).max(40),
        force_mult: z.number().positive(),
        damage_mult: z.number().nonnegative(),
        defense_loss_base: z.number().nonnegative(),
      })
    ),
  })
  .superRefine((data, ctx) => {
    for (const cond of ['damaged', 'contaminated'] as const) {
      for (const lv of ['1', '2', '3', '4'] as const) {
        if (!data.building_repair_costs[cond][lv]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Missing building_repair_costs.${cond}.${lv}`,
          });
        }
      }
    }
    for (const ts of ['mutant_beast', 'mutant_flora', 'roaming_raiders'] as const) {
      if (!data.threat_ratings[ts]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing threat_ratings.${ts}`,
        });
      }
    }
    for (const tactic of ['FIGHT', 'COUNTERMEASURE', 'RETREAT_FORTIFY', 'NEGOTIATE'] as const) {
      if (!data.tactics[tactic]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing combat tactic: ${tactic}`,
        });
      }
    }
  });

export const ExternalNpcIdSchema = z.enum(['old_hung', 'dr_mai', 'tuan_spark', 'red_crow']);

export const ExternalNpcsP2ConfigSchema = z
  .object({
    npcs: z.record(
      ExternalNpcIdSchema,
      z.object({
        name: z.string().min(1),
        role: z.string().min(1),
        home_zones: z.array(z.string().min(1)).length(2),
        initial_trust: z.number().int().min(-100).max(100),
        trade_offers: z
          .array(
            z.object({
              id: z.string().min(1),
              label: z.string().min(1).max(40),
              give_items: z.record(z.string().min(1), z.number().int().positive()),
              get_items: z.record(z.string().min(1), z.number().int().positive()),
            })
          )
          .min(1),
      })
    ),
  })
  .superRefine((data, ctx) => {
    for (const npcId of ['old_hung', 'dr_mai', 'tuan_spark', 'red_crow'] as const) {
      if (!data.npcs[npcId]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing required external NPC: ${npcId}`,
        });
      }
    }
  });

const TIER_MAX_HP_LOSS: Record<number, number> = { 1: 15, 2: 25, 3: 40, 4: 55 };
const TIER_ALLOWED_RARITIES: Record<number, readonly Rarity[]> = {
  1: ['common', 'uncommon'],
  2: ['common', 'uncommon', 'rare'],
  3: ['common', 'uncommon', 'rare'],
  4: ['common', 'uncommon', 'rare', 'epic'],
};

export const BlindVaultEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['vault_encounter', 'vault_radio_signal', 'vault_lore_fragment']),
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
            hp_delta: z.number().int().max(30),
            radiation_delta: z.number().int().min(-30).max(30),
            morale_delta: z.number().int().min(-20).max(20),
            items: z.record(z.string().min(1), z.number().int().positive()).default({}),
            gear_bonus_rarity: RaritySchema.optional(),
            summary: z.string().min(1).max(140),
          }),
        })
      )
      .min(1)
      .max(3),
  })
  .superRefine((entry, ctx) => {
    if (entry.min_tier > entry.max_tier) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Blind Vault ${entry.id}: min_tier > max_tier`,
      });
    }
    const maxLoss = TIER_MAX_HP_LOSS[entry.min_tier] ?? 15;
    const allowedRarities = TIER_ALLOWED_RARITIES[entry.max_tier] ?? ['common'];
    for (const c of entry.choices) {
      if (c.outcome.hp_delta < -maxLoss) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Blind Vault ${entry.id}/${c.id}: hp_delta (${c.outcome.hp_delta}) exceeds Tier ${entry.min_tier} cap (-${maxLoss})`,
        });
      }
      if (
        c.outcome.gear_bonus_rarity &&
        !allowedRarities.includes(c.outcome.gear_bonus_rarity)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Blind Vault ${entry.id}/${c.id}: rarity ${c.outcome.gear_bonus_rarity} exceeds Tier ${entry.max_tier} cap`,
        });
      }
    }
  });

export const BlindVaultFallbackConfigSchema = z.object({
  entries: z.array(BlindVaultEntrySchema).min(1),
});
