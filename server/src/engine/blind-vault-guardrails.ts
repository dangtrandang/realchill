import { z } from 'zod';

const ItemRewardSchema = z.record(z.string().min(1).max(80), z.number().int().positive().max(20));
const VaultChoiceSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(28),
  outcome: z.object({
    hp_delta: z.number().int().min(-55).max(20),
    radiation_delta: z.number().int().min(0).max(30),
    morale_delta: z.number().int().min(-30).max(30),
    items: ItemRewardSchema,
    gear_bonus_rarity: z.enum(['common', 'uncommon', 'rare', 'epic']).optional(),
    summary: z.string().max(140),
  }).strict(),
}).strict();

export const VaultPayloadSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(80),
  pages: z.array(z.string().min(1).max(140)).min(1).max(4),
  choices: z.array(VaultChoiceSchema).min(1).max(3),
}).strict();

export type VaultPayload = z.infer<typeof VaultPayloadSchema>;

export function validateVaultPayload(input: unknown, tier: number, itemIds: Set<string>): VaultPayload {
  const parsed = VaultPayloadSchema.parse(input);
  const minHpDelta = tier === 1 ? -15 : tier === 2 ? -25 : tier === 3 ? -40 : -55;
  const maxRarity = tier === 1 ? 'uncommon' : tier <= 3 ? 'rare' : 'epic';
  const rank = { common: 0, uncommon: 1, rare: 2, epic: 3 };
  for (const choice of parsed.choices) {
    if (choice.outcome.hp_delta < minHpDelta) throw new Error(`hp_delta exceeds tier ${tier} guardrail.`);
    for (const item of Object.keys(choice.outcome.items)) if (!itemIds.has(item)) throw new Error(`Unknown reward item: ${item}`);
    if (choice.outcome.gear_bonus_rarity && rank[choice.outcome.gear_bonus_rarity] > rank[maxRarity]) throw new Error(`Gear rarity exceeds tier ${tier} guardrail.`);
  }
  return parsed;
}
