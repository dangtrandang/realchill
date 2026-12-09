import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  BackgroundsConfigSchema,
  BootstrapSchema,
  BuildingsConfigSchema,
  EncountersP1Schema,
  GearAndAffixesConfigSchema,
  ItemsConfigSchema,
  RecipesConfigSchema,
  ResourcesConfigSchema,
  StoryTapesConfigSchema,
  ZonesConfigSchema,
} from './schemas.js';

export interface GameConfig {
  bootstrap: z.infer<typeof BootstrapSchema>;
  resources: z.infer<typeof ResourcesConfigSchema>;
  buildings: z.infer<typeof BuildingsConfigSchema>['buildings'];
  items: z.infer<typeof ItemsConfigSchema>['items'];
  recipes: z.infer<typeof RecipesConfigSchema>['recipes'];
  workbenchRepairCost: z.infer<typeof RecipesConfigSchema>['workbench_repair_cost'];
  gear: z.infer<typeof GearAndAffixesConfigSchema>;
  backgrounds: z.infer<typeof BackgroundsConfigSchema>['backgrounds'];
  candidateNames: string[];
  zones: z.infer<typeof ZonesConfigSchema>['zones'];
  encounters: z.infer<typeof EncountersP1Schema>['encounters'];
  storyTapes: z.infer<typeof StoryTapesConfigSchema>['story_tapes'];
}

function readAndValidate<T extends z.ZodTypeAny>(
  contentDir: string,
  filename: string,
  schema: T
): z.infer<T> {
  const fullPath = path.join(contentDir, filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing required YAML config file: ${fullPath}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const parsed = parseYaml(raw);
  const res = schema.safeParse(parsed);
  if (!res.success) {
    throw new Error(`YAML validation failed in ${filename}: ${res.error.message}`);
  }
  return res.data;
}

export function loadGameConfig(contentDir: string): GameConfig {
  const bootstrap = readAndValidate(contentDir, 'bootstrap.yaml', BootstrapSchema);
  const resources = readAndValidate(contentDir, 'resources.yaml', ResourcesConfigSchema);
  const buildingsDoc = readAndValidate(contentDir, 'buildings.yaml', BuildingsConfigSchema);
  const itemsDoc = readAndValidate(contentDir, 'items.yaml', ItemsConfigSchema);
  const recipesDoc = readAndValidate(contentDir, 'recipes.yaml', RecipesConfigSchema);
  const gear = readAndValidate(contentDir, 'gear_and_affixes.yaml', GearAndAffixesConfigSchema);
  const backgroundsDoc = readAndValidate(contentDir, 'backgrounds.yaml', BackgroundsConfigSchema);
  const zonesDoc = readAndValidate(contentDir, 'zones.yaml', ZonesConfigSchema);
  const encountersDoc = readAndValidate(contentDir, 'encounters_p1.yaml', EncountersP1Schema);
  const storyTapesDoc = readAndValidate(contentDir, 'story_tapes.yaml', StoryTapesConfigSchema);

  const itemIds = new Set(Object.keys(itemsDoc.items));
  const zoneIds = new Set(Object.keys(zonesDoc.zones));
  const gearTemplateIds = new Set(Object.keys(gear.gear_templates));

  for (const zId of bootstrap.unlocked_zones) {
    if (!zoneIds.has(zId)) throw new Error(`bootstrap.yaml unknown unlocked_zone: ${zId}`);
  }
  for (const itemId of Object.keys(bootstrap.inventory)) {
    if (!itemIds.has(itemId)) throw new Error(`bootstrap.yaml unknown item_id: ${itemId}`);
  }
  if (!gearTemplateIds.has(bootstrap.starter_gear.template_id)) {
    throw new Error(`bootstrap.yaml unknown starter_gear template: ${bootstrap.starter_gear.template_id}`);
  }

  for (const [bId, b] of Object.entries(buildingsDoc.buildings)) {
    for (const [lvl, lvlCfg] of Object.entries(b.levels)) {
      if (lvlCfg.upgrade_cost) {
        for (const itemId of Object.keys(lvlCfg.upgrade_cost.items)) {
          if (!itemIds.has(itemId)) {
            throw new Error(`buildings.yaml ${bId} lv ${lvl} unknown item_id: ${itemId}`);
          }
        }
      }
    }
  }

  for (const [rId, recipe] of Object.entries(recipesDoc.recipes)) {
    if (!itemIds.has(recipe.output_item_id)) {
      throw new Error(`recipes.yaml ${rId} unknown output_item_id: ${recipe.output_item_id}`);
    }
    for (const ingId of Object.keys(recipe.ingredients)) {
      if (!itemIds.has(ingId)) {
        throw new Error(`recipes.yaml ${rId} unknown ingredient: ${ingId}`);
      }
    }
  }
  for (const ingId of Object.keys(recipesDoc.workbench_repair_cost.ingredients)) {
    if (!itemIds.has(ingId)) {
      throw new Error(`recipes.yaml workbench_repair_cost unknown ingredient: ${ingId}`);
    }
  }

  for (const [zId, zone] of Object.entries(zonesDoc.zones)) {
    for (const entry of zone.loot_table) {
      if (!itemIds.has(entry.item_id)) {
        throw new Error(`zones.yaml ${zId} unknown loot item_id: ${entry.item_id}`);
      }
    }
  }

  for (const enc of encountersDoc.encounters) {
    for (const choice of enc.choices) {
      for (const itemId of Object.keys(choice.outcome.items)) {
        if (!itemIds.has(itemId)) {
          throw new Error(`encounters_p1.yaml ${enc.id}/${choice.id} unknown item_id: ${itemId}`);
        }
      }
    }
  }

  return {
    bootstrap,
    resources,
    buildings: buildingsDoc.buildings,
    items: itemsDoc.items,
    recipes: recipesDoc.recipes,
    workbenchRepairCost: recipesDoc.workbench_repair_cost,
    gear,
    backgrounds: backgroundsDoc.backgrounds,
    candidateNames: backgroundsDoc.candidate_names,
    zones: zonesDoc.zones,
    encounters: encountersDoc.encounters,
    storyTapes: storyTapesDoc.story_tapes,
  };
}
