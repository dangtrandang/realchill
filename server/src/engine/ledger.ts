import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface LedgerEntryInput {
  worldId: string;
  eventType: string;
  actorType: 'SYSTEM' | 'OPERATOR' | 'SCAVENGER' | 'DEVICE_SYNC';
  actorId?: string | null;
  location: string;
  seed?: string | null;
  preconditions?: Record<string, unknown>;
  facts?: Record<string, unknown>;
  outcome?: Record<string, unknown>;
  consequences?: Record<string, unknown>;
  summaryShort: string;
  occurredAtUtcMs: number;
}

export function truncateSummary(text: string, maxLen = 140): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

export function appendLedger(db: DatabaseSync, entry: LedgerEntryInput): number {
  const eventId = crypto.randomUUID();
  const stmt = db.prepare(`
    INSERT INTO event_ledger (
      event_id, world_id, event_type, actor_type, actor_id, location, seed,
      preconditions_json, facts_json, outcome_json, consequences_json,
      summary_short, occurred_at_utc_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const res = stmt.run(
    eventId,
    entry.worldId,
    entry.eventType,
    entry.actorType,
    entry.actorId ?? null,
    entry.location,
    entry.seed ?? null,
    JSON.stringify(entry.preconditions ?? {}),
    JSON.stringify(entry.facts ?? {}),
    JSON.stringify(entry.outcome ?? {}),
    JSON.stringify(entry.consequences ?? {}),
    truncateSummary(entry.summaryShort, 140),
    entry.occurredAtUtcMs
  );
  return Number(res.lastInsertRowid);
}

export function getNextLedgerSeq(db: DatabaseSync): number {
  const row = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM event_ledger').get() as {
    next_seq: number;
  };
  return row.next_seq;
}
