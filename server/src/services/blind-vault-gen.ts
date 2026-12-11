import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { callLlmJson, loadLlmConfig } from './llm-provider.js';
import { VaultPayloadSchema, validateVaultPayload } from '../engine/blind-vault-guardrails.js';

export async function generateBlindVaultPayload(db: DatabaseSync, config: GameConfig, worldId: string, ownerPassword: string, tier: number): Promise<unknown> {
  const llm = loadLlmConfig(db, ownerPassword);
  if (!llm) throw new Error('Configure LLM provider before generating content.');
  const draft = await callLlmJson(db, ownerPassword, undefined,
    'Generate one concise post-apocalyptic scavenging encounter. Return JSON only, matching: {id,title,pages,choices:[{id,label,outcome:{hp_delta,radiation_delta,morale_delta,items,gear_bonus_rarity?,summary}}]}. Do not add fields.',
    `Tier ${tier}; valid reward item ids: ${Object.keys(config.items).join(', ')}; rewards must be from this list.`);
  return validateVaultPayload(draft, tier, new Set(Object.keys(config.items)));
}

export function persistGeneratedVaultEntry(db: DatabaseSync, worldId: string, tier: number, payload: unknown, now: number): void {
  const parsed = VaultPayloadSchema.parse(payload);
  db.prepare(`INSERT INTO blind_vault_entries (id, world_id, kind, min_tier, max_tier, status, source, payload_json, created_at_utc_ms)
    VALUES (?, ?, 'vault_encounter', ?, ?, 'SEALED', 'LLM_BLIND_VAULT', ?, ?)`)
    .run(`llm_${parsed.id}_${now}`, worldId, tier, tier, JSON.stringify(parsed), now);
}
