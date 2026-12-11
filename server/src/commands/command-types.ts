import { z } from 'zod';
import { BuildingIdSchema, GearSlotSchema } from '../config/schemas.js';

export const CommandInputSchema = z.discriminatedUnion('command_type', [
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('DISPATCH_EXPEDITION'),
    payload: z.object({ zone_id: z.string().min(1), scavenger_id: z.string().min(1).optional() }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('CLAIM_EXPEDITION'),
    payload: z.object({ expedition_id: z.string().min(1) }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('RECRUIT_SCAVENGER'),
    payload: z.object({ candidate_id: z.string().min(1) }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('REPLY_EVENT'),
    payload: z.object({ expedition_id: z.string().min(1), event_id: z.string().min(1), choice_id: z.string().min(1) }),
  }),

  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('USE_ITEM'),
    payload: z.object({ item_id: z.string().min(1) }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('EQUIP_GEAR'),
    payload: z.object({ gear_id: z.string().min(1) }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('UNEQUIP_GEAR'),
    payload: z.object({ slot: GearSlotSchema }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('REPAIR_GEAR'),
    payload: z.object({
      gear_id: z.string().min(1),
      method: z.enum(['repair_kit', 'workbench']).default('repair_kit'),
    }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('CRAFT_ITEM'),
    payload: z.object({ recipe_id: z.string().min(1) }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('UPGRADE_BUILDING'),
    payload: z.object({ building_id: BuildingIdSchema }),
  }),
  z.object({
    idempotency_key: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.literal('UNLOCK_ZONE'),
    payload: z.object({ zone_id: z.string().min(1) }),
  }),
  z.object({ idempotency_key: z.string().min(1).max(160), client_seq: z.number().int().nonnegative().optional(), command_type: z.literal('MITIGATE_THREAT'), payload: z.object({ threat_system: z.enum(['mutant_beast', 'mutant_flora', 'roaming_raiders']) }) }),
  z.object({ idempotency_key: z.string().min(1).max(160), client_seq: z.number().int().nonnegative().optional(), command_type: z.literal('RESOLVE_CRISIS'), payload: z.object({ crisis_id: z.string().min(1), tactic: z.enum(['FIGHT', 'COUNTERMEASURE', 'RETREAT_FORTIFY', 'NEGOTIATE']) }) }),
  z.object({ idempotency_key: z.string().min(1).max(160), client_seq: z.number().int().nonnegative().optional(), command_type: z.literal('NPC_TRADE'), payload: z.object({ npc_id: z.string().min(1), offer_id: z.string().min(1) }) }),
  z.object({ idempotency_key: z.string().min(1).max(160), client_seq: z.number().int().nonnegative().optional(), command_type: z.literal('FORTIFY_BASE'), payload: z.object({}) }),
  z.object({ idempotency_key: z.string().min(1).max(160), client_seq: z.number().int().nonnegative().optional(), command_type: z.literal('REPAIR_BUILDING'), payload: z.object({ building_id: BuildingIdSchema }) }),
]);

export type CommandInput = z.infer<typeof CommandInputSchema>;

export const BatchCommandsSchema = z.object({
  device_id: z.string().min(1).max(100).optional(),
  commands: z.array(CommandInputSchema).min(1).max(25),
});

export const EspSyncRequestSchema = z.object({
  protocol_version: z.literal(1),
  world_id: z.string().min(1).max(160),
  device_id: z.string().min(1).max(100).optional(),
  commands: z.array(z.object({
    command_id: z.string().min(1).max(160),
    client_seq: z.number().int().nonnegative().optional(),
    command_type: z.string().min(1),
    payload: z.record(z.string(), z.unknown()),
  }).passthrough()).min(1).max(25),
}).superRefine((request, ctx) => {
  const ids = new Set<string>();
  request.commands.forEach((command, index) => {
    if (ids.has(command.command_id)) {
      ctx.addIssue({ code: 'custom', path: ['commands', index, 'command_id'], message: 'command_id must be unique within a batch' });
    }
    ids.add(command.command_id);
  });
});

export type EspSyncRequest = z.infer<typeof EspSyncRequestSchema>;
