import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { appendLedger } from './ledger.js';
import { validateVaultPayload } from './blind-vault-guardrails.js';

export function ensureBlindVaultFallback(db: DatabaseSync, config: GameConfig, worldId: string, now: number): void {
  for (const entry of config.phase2.blindVaultFallback) {
    const payload = JSON.stringify({ id: entry.id, title: entry.title, pages: entry.pages, choices: entry.choices });
    db.prepare(`INSERT OR IGNORE INTO blind_vault_entries (id, world_id, kind, min_tier, max_tier, status, source, payload_json, created_at_utc_ms)
      VALUES (?, ?, ?, ?, ?, 'SEALED', 'YAML_FALLBACK', ?, ?)`).run(entry.id, worldId, entry.kind, entry.min_tier, entry.max_tier, payload, now);
  }
}

export function blindVaultStats(db: DatabaseSync, worldId: string): Array<{ kind: string; status: string; count: number }> {
  return db.prepare('SELECT kind, status, COUNT(*) AS count FROM blind_vault_entries WHERE world_id = ? GROUP BY kind, status ORDER BY kind, status').all(worldId) as Array<{ kind: string; status: string; count: number }>;
}

export function discoverBlindVault(db: DatabaseSync, worldId: string, expeditionId: string, tier: number, now: number, itemIds: Set<string>): unknown | null {
  const entry = db.prepare("SELECT id, kind, payload_json FROM blind_vault_entries WHERE world_id = ? AND status = 'SEALED' AND min_tier <= ? AND max_tier >= ? ORDER BY created_at_utc_ms LIMIT 1").get(worldId, tier, tier) as { id: string; kind: string; payload_json: string } | undefined;
  if (!entry) return null;
  let payload: Record<string, unknown>;
  try { payload = validateVaultPayload(JSON.parse(entry.payload_json), tier, itemIds) as unknown as Record<string, unknown>; } catch { return null; }
  db.prepare("UPDATE blind_vault_entries SET status = 'DISCOVERED', discovered_in_exp_id = ? WHERE id = ?").run(expeditionId, entry.id);
  appendLedger(db, { worldId, eventType: 'BLIND_VAULT_DISCOVERED', actorType: 'SYSTEM', location: 'field', facts: { vault_entry_id: entry.id, expedition_id: expeditionId }, summaryShort: 'Phát hiện tín hiệu Blind Vault bị niêm phong.', occurredAtUtcMs: now });
  return { ...payload, id: `blind_vault_${entry.id}`, kind: 'BLIND_VAULT', vault_entry_id: entry.id };
}
