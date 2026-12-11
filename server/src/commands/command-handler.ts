import type { DatabaseSync } from 'node:sqlite';
import { advanceWorldTo } from '../clock/catchup.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { withGameplayTx } from '../db/client.js';
import {
  craftItem,
  equipGear,
  recruitScavenger,
  repairGear,
  unlockZone,
  unequipGear,
  upgradeBuilding,
  useItem,
} from '../engine/craft.js';
import { DomainError } from '../engine/errors.js';
import { fortifyBase, repairBuilding } from '../engine/base-maintenance.js';
import { mitigateThreat } from '../engine/threat-crisis.js';
import { tradeWithNpc } from '../engine/npc.js';
import { resolveCrisis } from '../engine/crisis-resolution.js';
import {
  claimExpedition,
  dispatchExpedition,
  replyExpeditionEvent,
} from '../engine/expedition.js';
import type { CommandInput } from './command-types.js';

export interface DeviceContext {
  deviceId: string;
  deviceType: 'ESP32' | 'WEB' | 'ANDROID';
  ip?: string;
}

export interface CommandExecutionResult {
  idempotency_key: string;
  command_type: string;
  status: 'APPLIED' | 'SKIPPED_STALE';
  code?: string;
  message?: string;
  data?: unknown;
  resulting_state_rev: number;
  haptic: 'CONFIRM' | 'ALERT' | 'DANGER' | 'NONE';
}

const STALE_ELIGIBLE_CODES = new Set([
  'ERR_STALE_COMMAND',
  'ERR_INSUFFICIENT_RESOURCES',
  'ERR_SCAVENGER_BUSY',
  'ERR_SCAVENGER_DEAD',
  'ERR_ZONE_LOCKED',
  'ERR_BASE_HIBERNATING',
]);

function dispatchDomainCommand(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  cmd: CommandInput,
  nowUtcMs: number
): { data: unknown; haptic: CommandExecutionResult['haptic'] } {
  switch (cmd.command_type) {
    case 'DISPATCH_EXPEDITION': {
      const exp = dispatchExpedition(db, config, worldId, cmd.payload.zone_id, nowUtcMs, cmd.payload.scavenger_id);
      return { data: { expedition_id: exp.id }, haptic: 'CONFIRM' };
    }
    case 'CLAIM_EXPEDITION': {
      const res = claimExpedition(db, config, worldId, cmd.payload.expedition_id, nowUtcMs);
      return { data: res, haptic: 'CONFIRM' };
    }
    case 'RECRUIT_SCAVENGER': {
      recruitScavenger(db, config, worldId, cmd.payload.candidate_id, nowUtcMs);
      return { data: { recruited: true }, haptic: 'CONFIRM' };
    }
    case 'REPLY_EVENT': {
      const exp = replyExpeditionEvent(
        db,
        config,
        worldId,
        cmd.payload.expedition_id,
        cmd.payload.event_id,
        cmd.payload.choice_id,
        nowUtcMs
      );
      return {
        data: { phase: exp.phase },
        haptic: exp.phase === 'FAILED_DEAD' ? 'DANGER' : 'CONFIRM',
      };
    }
    case 'USE_ITEM': {
      useItem(db, config, worldId, cmd.payload.item_id, nowUtcMs);
      return { data: { used: cmd.payload.item_id }, haptic: 'CONFIRM' };
    }
    case 'EQUIP_GEAR': {
      equipGear(db, worldId, cmd.payload.gear_id, nowUtcMs);
      return { data: { equipped: cmd.payload.gear_id }, haptic: 'CONFIRM' };
    }
    case 'UNEQUIP_GEAR': {
      unequipGear(db, worldId, cmd.payload.slot, nowUtcMs);
      return { data: { unequipped: cmd.payload.slot }, haptic: 'CONFIRM' };
    }
    case 'REPAIR_GEAR': {
      repairGear(db, config, worldId, cmd.payload.gear_id, cmd.payload.method, nowUtcMs);
      return { data: { repaired: cmd.payload.gear_id }, haptic: 'CONFIRM' };
    }
    case 'CRAFT_ITEM': {
      craftItem(db, config, worldId, cmd.payload.recipe_id, nowUtcMs);
      return { data: { crafted: cmd.payload.recipe_id }, haptic: 'CONFIRM' };
    }
    case 'UPGRADE_BUILDING': {
      const res = upgradeBuilding(db, config, worldId, cmd.payload.building_id, nowUtcMs);
      return { data: res, haptic: 'CONFIRM' };
    }
    case 'UNLOCK_ZONE': {
      unlockZone(db, config, worldId, cmd.payload.zone_id, nowUtcMs);
      return { data: { unlocked: cmd.payload.zone_id }, haptic: 'CONFIRM' };
    }
    case 'MITIGATE_THREAT': {
      mitigateThreat(db, config, worldId, cmd.payload.threat_system, nowUtcMs);
      return { data: { mitigated: cmd.payload.threat_system }, haptic: 'CONFIRM' };
    }
    case 'RESOLVE_CRISIS': {
      const result = resolveCrisis(db, config, worldId, cmd.payload.crisis_id, cmd.payload.tactic, nowUtcMs);
      return { data: result, haptic: 'CONFIRM' };
    }
    case 'NPC_TRADE': {
      const result = tradeWithNpc(db, config, worldId, cmd.payload.npc_id, cmd.payload.offer_id, nowUtcMs);
      return { data: result, haptic: 'CONFIRM' };
    }
    case 'FORTIFY_BASE': {
      const result = fortifyBase(db, config, worldId, nowUtcMs);
      return { data: result, haptic: 'CONFIRM' };
    }
    case 'REPAIR_BUILDING': {
      const result = repairBuilding(db, config, worldId, cmd.payload.building_id, nowUtcMs);
      return { data: result, haptic: 'CONFIRM' };
    }
  }
}

function runOneInCurrentTx(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  cmd: CommandInput,
  ctx: DeviceContext,
  nowUtcMs: number,
  allowStaleSkip: boolean
): CommandExecutionResult {
  const existing = db
    .prepare(
      'SELECT status, result_json, resulting_state_rev FROM command_idempotency WHERE world_id = ? AND idempotency_key = ?'
    )
    .get(worldId, cmd.idempotency_key) as
    | { status: 'APPLIED' | 'SKIPPED_STALE'; result_json: string; resulting_state_rev: number }
    | undefined;

  if (existing) {
    return JSON.parse(existing.result_json) as CommandExecutionResult;
  }

  let world = db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(worldId) as {
    state_rev: number;
  };

  try {
    const out = dispatchDomainCommand(db, config, worldId, cmd, nowUtcMs);
    const nextRev = world.state_rev + 1;
    const res: CommandExecutionResult = {
      idempotency_key: cmd.idempotency_key,
      command_type: cmd.command_type,
      status: 'APPLIED',
      data: out.data,
      resulting_state_rev: nextRev,
      haptic: out.haptic,
    };

    db.prepare(
      `INSERT INTO command_idempotency (
        world_id, idempotency_key, device_id, client_seq, command_type,
        status, result_json, resulting_state_rev, created_at_utc_ms
      ) VALUES (?, ?, ?, ?, ?, 'APPLIED', ?, ?, ?)`
    ).run(
      worldId,
      cmd.idempotency_key,
      ctx.deviceId,
      cmd.client_seq ?? null,
      cmd.command_type,
      JSON.stringify(res),
      nextRev,
      nowUtcMs
    );

    return res;
  } catch (err) {
    if (allowStaleSkip && err instanceof DomainError && STALE_ELIGIBLE_CODES.has(err.code)) {
      world = db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(worldId) as {
        state_rev: number;
      };
      const skipped: CommandExecutionResult = {
        idempotency_key: cmd.idempotency_key,
        command_type: cmd.command_type,
        status: 'SKIPPED_STALE',
        code: err.code,
        message: err.message,
        resulting_state_rev: world.state_rev,
        haptic: 'ALERT',
      };
      db.prepare(
        `INSERT INTO command_idempotency (
          world_id, idempotency_key, device_id, client_seq, command_type,
          status, result_json, resulting_state_rev, created_at_utc_ms
        ) VALUES (?, ?, ?, ?, ?, 'SKIPPED_STALE', ?, ?, ?)`
      ).run(
        worldId,
        cmd.idempotency_key,
        ctx.deviceId,
        cmd.client_seq ?? null,
        cmd.command_type,
        JSON.stringify(skipped),
        world.state_rev,
        nowUtcMs
      );
      return skipped;
    }
    throw err;
  }
}

export function executeOneCommandInCurrentTx(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  cmd: CommandInput,
  ctx: DeviceContext,
  nowUtcMs: number
): CommandExecutionResult {
  return runOneInCurrentTx(db, config, worldId, cmd, ctx, nowUtcMs, true);
}

export function upsertDeviceSession(
  db: DatabaseSync,
  worldId: string,
  ctx: DeviceContext,
  stateRev: number,
  nowUtcMs: number
): void {
  db.prepare(`
    INSERT INTO device_sessions (device_id, world_id, device_type, last_seen_at_utc_ms, last_state_rev, last_ip)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id) DO UPDATE SET
      device_type = excluded.device_type,
      last_seen_at_utc_ms = excluded.last_seen_at_utc_ms,
      last_state_rev = excluded.last_state_rev,
      last_ip = excluded.last_ip
  `).run(ctx.deviceId, worldId, ctx.deviceType, nowUtcMs, stateRev, ctx.ip ?? null);
}

export function executeSingleCommand(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  cmd: CommandInput,
  ctx: DeviceContext,
  nowUtcMs: number
): CommandExecutionResult {
  return withGameplayTx(db, worldId, () => {
    advanceWorldTo(db, config, worldId, nowUtcMs);
    const result = runOneInCurrentTx(db, config, worldId, cmd, ctx, nowUtcMs, false);
    const world = db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(worldId) as { state_rev: number };
    upsertDeviceSession(db, worldId, ctx, world.state_rev + (result.status === 'APPLIED' ? 1 : 0), nowUtcMs);
    return result;
  });
}

export function executeBatchCommands(
  db: DatabaseSync,
  config: GameConfig,
  worldId: string,
  commands: CommandInput[],
  ctx: DeviceContext,
  nowUtcMs: number
): CommandExecutionResult[] {
  return withGameplayTx(db, worldId, () => {
    advanceWorldTo(db, config, worldId, nowUtcMs);
    const results: CommandExecutionResult[] = [];
    for (const cmd of commands) results.push(runOneInCurrentTx(db, config, worldId, cmd, ctx, nowUtcMs, true));
    const world = db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(worldId) as { state_rev: number };
    upsertDeviceSession(db, worldId, ctx, world.state_rev + (results.some((r) => r.status === 'APPLIED') ? 1 : 0), nowUtcMs);
    return results;
  });
}
