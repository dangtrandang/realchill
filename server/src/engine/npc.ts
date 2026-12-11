import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { DeterministicRng } from '../rng/deterministic-rng.js';
import { DomainError } from './errors.js';
import { appendLedger } from './ledger.js';
import { addInventoryItem, consumeInventoryItem } from './expedition.js';

export function ensureExternalNpcs(db: DatabaseSync, config: GameConfig, worldId: string, dayKey: string, now: number): void {
  for (const [npcId, npc] of Object.entries(config.phase2.externalNpcs) as Array<[string, NonNullable<GameConfig['phase2']['externalNpcs'][keyof GameConfig['phase2']['externalNpcs']]>]>) {
    const existing = db.prepare('SELECT npc_id FROM external_npcs WHERE world_id = ? AND npc_id = ?').get(worldId, npcId);
    const zone = new DeterministicRng(`${worldId}:${npcId}:${dayKey}`).pickOne(npc.home_zones);
    db.prepare(`INSERT INTO external_npcs (world_id, npc_id, trust_score, attitude, current_zone_id, rotation_day_key, flags_json, memory_summary_json, updated_at_utc_ms)
      VALUES (?, ?, ?, 'NEUTRAL', ?, ?, '[]', '[]', ?)
      ON CONFLICT(world_id, npc_id) DO UPDATE SET current_zone_id = excluded.current_zone_id, rotation_day_key = excluded.rotation_day_key, updated_at_utc_ms = excluded.updated_at_utc_ms`)
      .run(worldId, npcId, existing ? 0 : npc.initial_trust, zone, dayKey, now);
  }
}

export function rememberNpcContact(db: DatabaseSync, worldId: string, npcId: string, choiceId: string, now: number): void {
  const delta = choiceId === 'friendly' ? 5 : choiceId === 'leave' ? 0 : -2;
  const row = db.prepare('SELECT trust_score, memory_summary_json FROM external_npcs WHERE world_id = ? AND npc_id = ?').get(worldId, npcId) as { trust_score: number; memory_summary_json: string } | undefined;
  if (!row) return;
  let memory: string[] = []; try { memory = JSON.parse(row.memory_summary_json) as string[]; } catch { memory = []; }
  memory.push(`${new Date(now).toISOString().slice(0, 10)}:${choiceId}`);
  db.prepare('UPDATE external_npcs SET trust_score = MAX(-100, MIN(100, trust_score + ?)), attitude = CASE WHEN trust_score + ? >= 20 THEN \'FRIENDLY\' WHEN trust_score + ? <= -25 THEN \'HOSTILE\' ELSE \'NEUTRAL\' END, memory_summary_json = ?, updated_at_utc_ms = ? WHERE world_id = ? AND npc_id = ?')
    .run(delta, delta, delta, JSON.stringify(memory.slice(-5)), now, worldId, npcId);
}

export function tradeWithNpc(db: DatabaseSync, config: GameConfig, worldId: string, npcId: string, offerId: string, now: number): void {
  const npc = config.phase2.externalNpcs[npcId as keyof typeof config.phase2.externalNpcs];
  if (!npc) throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy NPC.');
  const offer = npc.trade_offers.find((x) => x.id === offerId);
  if (!offer) throw new DomainError('ERR_NOT_FOUND', 'Không tìm thấy giao dịch.');
  const row = db.prepare('SELECT trust_score FROM external_npcs WHERE world_id = ? AND npc_id = ?').get(worldId, npcId) as { trust_score: number } | undefined;
  if (!row) throw new DomainError('ERR_NOT_FOUND', 'NPC chưa được khởi tạo.');
  for (const [item, qty] of Object.entries(offer.give_items)) {
    const have = db.prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?').get(worldId, item) as { qty: number } | undefined;
    if (!have || have.qty < qty) throw new DomainError('ERR_INSUFFICIENT_RESOURCES', `Không đủ ${item}.`);
  }
  for (const [item, qty] of Object.entries(offer.give_items)) consumeInventoryItem(db, worldId, item, qty);
  for (const [item, qty] of Object.entries(offer.get_items)) addInventoryItem(db, config, worldId, item, qty, now);
  db.prepare("UPDATE external_npcs SET trust_score = MAX(-100, MIN(100, trust_score + 2)), last_traded_day_key = ?, memory_summary_json = json_insert(memory_summary_json, '$[#]', ?) WHERE world_id = ? AND npc_id = ?")
    .run(new Date(now).toISOString().slice(0, 10), `trade:${offerId}`, worldId, npcId);
  appendLedger(db, { worldId, eventType: 'NPC_TRADED', actorType: 'OPERATOR', location: 'base', facts: { npc_id: npcId, offer_id: offerId }, summaryShort: `Đã giao dịch với ${npc.name}.`, occurredAtUtcMs: now });
}
