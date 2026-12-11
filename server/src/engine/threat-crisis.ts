import type { DatabaseSync } from 'node:sqlite';
import type { GameConfig } from '../config/yaml-loader.js';
import { appendLedger } from './ledger.js';

const SYSTEMS = ['mutant_beast', 'mutant_flora', 'roaming_raiders'] as const;
type ThreatSystem = typeof SYSTEMS[number];
interface ThreatRow { threat_system: ThreatSystem; state: string; pressure: number; severity: number; cause_chain_key: string | null; prepared_mitigation_pct: number; }

function ensureThreatRows(db: DatabaseSync, worldId: string, now: number): void {
  const insert = db.prepare("INSERT OR IGNORE INTO threat_states (world_id, threat_system, state, pressure, severity, updated_at_utc_ms) VALUES (?, ?, 'DORMANT', 0, 1, ?)");
  for (const system of SYSTEMS) insert.run(worldId, system, now);
}

function recordClue(db: DatabaseSync, config: GameConfig, worldId: string, row: ThreatRow, stage: 1 | 2, at: number): void {
  const template = config.phase2.threats[row.threat_system]!.foreshadow_templates[stage === 1 ? 'stage_1' : 'stage_2'];
  const id = `${row.cause_chain_key}_s${stage}`;
  const inserted = db.prepare(`INSERT OR IGNORE INTO foreshadowing_clues
    (id, world_id, threat_system, cause_chain_key, stage, title, detail, occurred_at_utc_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, worldId, row.threat_system, row.cause_chain_key, stage, template.title, template.detail, at);
  if (Number(inserted.changes) > 0) appendLedger(db, {
    worldId, eventType: `THREAT_FORESHADOW_STAGE_${stage}`, actorType: 'SYSTEM', location: 'base',
    seed: `${row.cause_chain_key}:${stage}`, facts: { threat_system: row.threat_system, cause_chain_key: row.cause_chain_key, stage },
    summaryShort: template.title, occurredAtUtcMs: at,
  });
}

function activateCrisis(db: DatabaseSync, config: GameConfig, worldId: string, row: ThreatRow, at: number, timeScale: number): void {
  const threat = config.phase2.threats[row.threat_system]!;
  const same = db.prepare("SELECT id, severity FROM crises WHERE world_id = ? AND threat_system = ? AND status = 'CRISIS_PENDING'").get(worldId, row.threat_system) as { id: string; severity: number } | undefined;
  if (same) {
    const severity = Math.min(3, same.severity + 1);
    db.prepare('UPDATE crises SET severity = ? WHERE id = ?').run(severity, same.id);
    appendLedger(db, { worldId, eventType: 'CRISIS_MERGED', actorType: 'SYSTEM', location: 'base', seed: `${row.cause_chain_key}:merged:${at}`, facts: { threat_system: row.threat_system, severity }, summaryShort: `${threat.name}: áp lực được gộp vào khủng hoảng đang chờ.`, occurredAtUtcMs: at });
    return;
  }
  const count = (db.prepare("SELECT COUNT(*) AS n FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING'").get(worldId) as { n: number }).n;
  if (count >= 2) {
    db.prepare("UPDATE threat_states SET state = 'QUEUED_FROZEN', updated_at_utc_ms = ? WHERE world_id = ? AND threat_system = ?").run(at, worldId, row.threat_system);
    appendLedger(db, { worldId, eventType: 'CRISIS_FROZEN_QUEUE_FULL', actorType: 'SYSTEM', location: 'base', seed: `${row.cause_chain_key}:frozen`, facts: { threat_system: row.threat_system }, summaryShort: `${threat.name}: khủng hoảng đang chờ; mối đe dọa đóng băng trong hàng đợi.`, occurredAtUtcMs: at });
    return;
  }
  const id = `crisis_${row.cause_chain_key}`;
  const deadline = threat.soft_deadline_hours === null ? null : at + threat.soft_deadline_hours * 3_600_000 / Math.max(1, timeScale);
  db.prepare(`INSERT OR IGNORE INTO crises (id, world_id, threat_system, cause_chain_key, severity, status, title, payload_json, created_at_utc_ms, soft_deadline_utc_ms)
    VALUES (?, ?, ?, ?, ?, 'CRISIS_PENDING', ?, ?, ?, ?)`)
    .run(id, worldId, row.threat_system, row.cause_chain_key, row.severity, threat.name, JSON.stringify({ prepared_mitigation_pct: row.prepared_mitigation_pct }), at, deadline);
  db.prepare("UPDATE threat_states SET state = 'CRISIS_ACTIVE', updated_at_utc_ms = ? WHERE world_id = ? AND threat_system = ?").run(at, worldId, row.threat_system);
  appendLedger(db, { worldId, eventType: 'CRISIS_CREATED', actorType: 'SYSTEM', location: 'base', seed: `${row.cause_chain_key}:crisis`, facts: { crisis_id: id, threat_system: row.threat_system, severity: row.severity, soft_deadline_utc_ms: deadline }, summaryShort: `${threat.name}: khủng hoảng tại Trạm 09 cần quyết định.`, occurredAtUtcMs: at });
}

function applyPressure(db: DatabaseSync, config: GameConfig, worldId: string, system: ThreatSystem, amount: number, dayKey: string, at: number, timeScale: number, source: string): void {
  if (amount <= 0) return;
  ensureThreatRows(db, worldId, at);
  const threat = config.phase2.threats[system]!;
  const row = db.prepare('SELECT * FROM threat_states WHERE world_id = ? AND threat_system = ?').get(worldId, system) as unknown as ThreatRow;
  const cooldown = db.prepare('SELECT cooldown_until_utc_ms FROM threat_cooldowns WHERE world_id = ? AND threat_system = ?').get(worldId, system) as { cooldown_until_utc_ms: number } | undefined;
  if (row.state === 'COOLDOWN_48H' && cooldown && at < cooldown.cooldown_until_utc_ms) return;
  const chain = row.cause_chain_key ?? `${system}_${dayKey}`;
  const pressure = Math.min(150, row.pressure + amount);
  const severity = Math.min(3, Math.max(row.severity, Math.floor(pressure / 35)));
  const state = row.state === 'CRISIS_ACTIVE' ? 'CRISIS_ACTIVE' : row.state === 'QUEUED_FROZEN' ? 'QUEUED_FROZEN' : pressure >= threat.thresholds.foreshadow_2 ? 'FORESHADOW_2' : pressure >= threat.thresholds.foreshadow_1 ? 'FORESHADOW_1' : 'BUILDING_PRESSURE';
  const next: ThreatRow = { ...row, state, pressure, severity, cause_chain_key: chain };
  db.prepare('UPDATE threat_states SET state = ?, pressure = ?, severity = ?, cause_chain_key = ?, last_cause_source = ?, updated_at_utc_ms = ? WHERE world_id = ? AND threat_system = ?')
    .run(state, pressure, severity, chain, source, at, worldId, system);
  const clues = db.prepare('SELECT stage FROM foreshadowing_clues WHERE world_id = ? AND threat_system = ? AND cause_chain_key = ?').all(worldId, system, chain) as Array<{ stage: number }>;
  const stages = new Set(clues.map((x) => x.stage));
  if (pressure >= threat.thresholds.foreshadow_1 && !stages.has(1)) recordClue(db, config, worldId, next, 1, at);
  if (pressure >= threat.thresholds.foreshadow_2 && !stages.has(2)) recordClue(db, config, worldId, next, 2, at);
  if (pressure >= threat.thresholds.crisis && !['CRISIS_ACTIVE', 'QUEUED_FROZEN'].includes(row.state)) {
    const updatedClues = db.prepare('SELECT COUNT(*) AS n FROM foreshadowing_clues WHERE world_id = ? AND threat_system = ? AND cause_chain_key = ? AND stage IN (1, 2)').get(worldId, system, chain) as { n: number };
    if (updatedClues.n === 2) activateCrisis(db, config, worldId, next, at, timeScale);
  }
}

export function advanceThreatsHeartbeat(db: DatabaseSync, config: GameConfig, worldId: string, dayKey: string, at: number, timeScale: number): void {
  ensureThreatRows(db, worldId, at);
  for (const system of SYSTEMS) applyPressure(db, config, worldId, system, config.phase2.threats[system]!.base_daily_drift, dayKey, at, timeScale, 'heartbeat');
  promoteFrozenCrisis(db, config, worldId, at, timeScale);
}

export function addThreatExposure(db: DatabaseSync, config: GameConfig, worldId: string, zoneId: string, dayKey: string, at: number, timeScale: number): void {
  for (const system of SYSTEMS) {
    const exposure = config.phase2.threats[system]!.zone_exposure[zoneId] ?? 0;
    if (exposure > 0) applyPressure(db, config, worldId, system, exposure, dayKey, at, timeScale, `zone:${zoneId}`);
  }
}

export function mitigateThreat(db: DatabaseSync, config: GameConfig, worldId: string, system: ThreatSystem, at: number): void {
  ensureThreatRows(db, worldId, at);
  const threat = config.phase2.threats[system]!;
  const row = db.prepare('SELECT pressure, state, cause_chain_key, prepared_mitigation_pct FROM threat_states WHERE world_id = ? AND threat_system = ?').get(worldId, system) as { pressure: number; state: string; cause_chain_key: string | null; prepared_mitigation_pct: number };
  if (!row.cause_chain_key || !['FORESHADOW_2', 'QUEUED_FROZEN'].includes(row.state)) throw new Error('Chưa có dấu hiệu giai đoạn 2 cho mối đe dọa này.');
  for (const [item, qty] of Object.entries(threat.mitigation.items)) {
    const have = db.prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?').get(worldId, item) as { qty: number } | undefined;
    if (!have || have.qty < qty) throw new Error(`Không đủ vật phẩm ${item}.`);
  }
  const power = db.prepare('SELECT power FROM base_resources WHERE world_id = ?').get(worldId) as { power: number };
  if (power.power - threat.mitigation.power_cost < config.resources.floor) throw new Error('Không đủ điện, cần giữ sàn sinh tồn.');
  db.prepare('UPDATE base_resources SET power = power - ? WHERE world_id = ?').run(threat.mitigation.power_cost, worldId);
  for (const [item, qty] of Object.entries(threat.mitigation.items)) {
    const next = (db.prepare('SELECT qty FROM inventory_stacks WHERE world_id = ? AND item_id = ?').get(worldId, item) as { qty: number }).qty - qty;
    if (next === 0) db.prepare('DELETE FROM inventory_stacks WHERE world_id = ? AND item_id = ?').run(worldId, item);
    else db.prepare('UPDATE inventory_stacks SET qty = ? WHERE world_id = ? AND item_id = ?').run(next, worldId, item);
  }
  const newPressure = Math.max(0, row.pressure - threat.mitigation.pressure_reduction);
  db.prepare('UPDATE threat_states SET pressure = ?, state = ?, prepared_mitigation_pct = ?, updated_at_utc_ms = ? WHERE world_id = ? AND threat_system = ?')
    .run(newPressure, newPressure < threat.thresholds.foreshadow_2 ? 'FORESHADOW_1' : row.state, Math.min(60, row.prepared_mitigation_pct + threat.mitigation.prepared_mitigation_pct), at, worldId, system);
  db.prepare('UPDATE foreshadowing_clues SET mitigated = 1 WHERE world_id = ? AND threat_system = ? AND cause_chain_key = ?').run(worldId, system, row.cause_chain_key);
  appendLedger(db, { worldId, eventType: 'THREAT_MITIGATED', actorType: 'OPERATOR', location: 'base', seed: `${row.cause_chain_key}:mitigate:${at}`, facts: { threat_system: system, pressure: newPressure }, summaryShort: `Đã khắc chế: ${threat.name}.`, occurredAtUtcMs: at });
}

export function promoteFrozenCrisis(db: DatabaseSync, config: GameConfig, worldId: string, at: number, timeScale: number): void {
  const count = (db.prepare("SELECT COUNT(*) AS n FROM crises WHERE world_id = ? AND status = 'CRISIS_PENDING'").get(worldId) as { n: number }).n;
  if (count >= 2) return;
  const frozen = db.prepare("SELECT * FROM threat_states WHERE world_id = ? AND state = 'QUEUED_FROZEN' ORDER BY updated_at_utc_ms LIMIT 1").get(worldId) as unknown as ThreatRow | undefined;
  if (!frozen) return;
  const cooldown = db.prepare('SELECT cooldown_until_utc_ms FROM threat_cooldowns WHERE world_id = ? AND threat_system = ?').get(worldId, frozen.threat_system) as { cooldown_until_utc_ms: number } | undefined;
  if (cooldown && cooldown.cooldown_until_utc_ms > at) return;
  db.prepare("UPDATE threat_states SET state = 'FORESHADOW_2', updated_at_utc_ms = ? WHERE world_id = ? AND threat_system = ?").run(at, worldId, frozen.threat_system);
  activateCrisis(db, config, worldId, { ...frozen, state: 'FORESHADOW_2' }, at, timeScale);
  appendLedger(db, { worldId, eventType: 'CRISIS_PROMOTED_FROM_FROZEN', actorType: 'SYSTEM', location: 'base', seed: `${frozen.cause_chain_key}:promoted:${at}`, facts: { threat_system: frozen.threat_system }, summaryShort: `Khủng hoảng ${frozen.threat_system} được đưa vào hàng chờ xử lý.`, occurredAtUtcMs: at });
}
