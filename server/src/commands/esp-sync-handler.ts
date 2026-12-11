import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { advanceWorldTo } from '../clock/catchup.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { withGameplayTx } from '../db/client.js';
import { DomainError } from '../engine/errors.js';
import { CommandInputSchema, type EspSyncRequest } from './command-types.js';
import { executeOneCommandInCurrentTx, upsertDeviceSession, type DeviceContext } from './command-handler.js';
import { buildEspState, type EspStatePayload } from '../api/state-view.js';

export interface EspCommandAck {
  command_id: string;
  status: 'accepted' | 'rejected';
  reason?: string;
  message?: string;
}

export class EspWorldMismatchError extends Error {
  constructor(readonly currentWorldId: string, readonly revision: number) {
    super('The requested ESP world is no longer current.');
    this.name = 'EspWorldMismatchError';
  }
}

export function executeEspSyncBatch(
  db: DatabaseSync,
  config: GameConfig,
  internalWorldId: string,
  request: EspSyncRequest,
  ctx: DeviceContext,
  nowUtcMs: number
): { worldId: string; revision: number; results: EspCommandAck[]; state: EspStatePayload } {
  const result = withGameplayTx(db, internalWorldId, () => {
    const world = db.prepare('SELECT protocol_world_id, state_rev FROM worlds WHERE id = ?').get(internalWorldId) as
      | { protocol_world_id: string; state_rev: number }
      | undefined;
    if (!world) throw new DomainError('WORLD_NOT_FOUND', 'Thế giới chưa được khởi tạo.', 503);
    if (request.world_id !== world.protocol_world_id) {
      throw new EspWorldMismatchError(world.protocol_world_id, world.state_rev);
    }

    advanceWorldTo(db, config, internalWorldId, nowUtcMs);
    const results: EspCommandAck[] = [];
    const lookup = db.prepare(`
      SELECT world_id, command_type, payload_hash, result_json
      FROM esp_command_receipts WHERE device_id = ? AND command_id = ?
    `);
    const insert = db.prepare(`
      INSERT INTO esp_command_receipts (
        device_id, command_id, world_id, command_type, payload_hash, status,
        reason, message, resulting_revision, result_json, created_at_utc_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    request.commands.forEach((input, index) => {
      const parsedCommand = CommandInputSchema.safeParse({
        idempotency_key: input.command_id,
        client_seq: input.client_seq,
        command_type: input.command_type,
        payload: input.payload,
      });
      if (!parsedCommand.success) {
        throw new DomainError('ERR_INVALID_COMMAND', `Command ${input.command_id}: ${parsedCommand.error.message}`, 400);
      }
      const command = parsedCommand.data;
      const payloadHash = crypto.createHash('sha256').update(JSON.stringify({
        world_id: request.world_id,
        command_type: command.command_type,
        payload: command.payload,
      })).digest('hex');
      const prior = lookup.get(ctx.deviceId, input.command_id) as
        | { world_id: string; command_type: string; payload_hash: string; result_json: string }
        | undefined;
      if (prior) {
        if (prior.world_id !== request.world_id || prior.command_type !== command.command_type || prior.payload_hash !== payloadHash) {
          results.push({ command_id: input.command_id, status: 'rejected', reason: 'IDEMPOTENCY_CONFLICT', message: 'command_id đã được dùng với nội dung khác.' });
        } else {
          results.push(JSON.parse(prior.result_json) as EspCommandAck);
        }
        return;
      }

      db.exec(`SAVEPOINT esp_command_${index}`);
      let ack: EspCommandAck;
      let resultRevision: number;
      try {
        const execution = executeOneCommandInCurrentTx(db, config, internalWorldId, command, ctx, nowUtcMs);
        ack = execution.status === 'APPLIED'
          ? { command_id: input.command_id, status: 'accepted' }
          : { command_id: input.command_id, status: 'rejected', reason: execution.code ?? 'ERR_STALE_COMMAND', message: execution.message ?? 'Lệnh không còn hợp lệ.' };
        resultRevision = execution.resulting_state_rev;
        db.exec(`RELEASE SAVEPOINT esp_command_${index}`);
      } catch (error) {
        db.exec(`ROLLBACK TO SAVEPOINT esp_command_${index}`);
        db.exec(`RELEASE SAVEPOINT esp_command_${index}`);
        if (!(error instanceof DomainError)) throw error;
        const current = db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(internalWorldId) as { state_rev: number };
        ack = { command_id: input.command_id, status: 'rejected', reason: error.code, message: error.message };
        resultRevision = current.state_rev;
      }

      insert.run(ctx.deviceId, input.command_id, request.world_id, command.command_type, payloadHash,
        ack.status, ack.reason ?? null, ack.message ?? null, resultRevision, JSON.stringify(ack), nowUtcMs);
      results.push(ack);
    });

    const finalWorld = db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(internalWorldId) as { state_rev: number };
    upsertDeviceSession(db, internalWorldId, ctx, finalWorld.state_rev, nowUtcMs);
    const haptic = results.some((item) => item.reason === 'ERR_SCAVENGER_DEAD')
      ? 'DANGER'
      : results.some((item) => item.status === 'rejected')
        ? 'ALERT'
        : results.some((item) => item.status === 'accepted')
          ? 'CONFIRM'
          : 'NONE';
    const state = buildEspState(db, config, internalWorldId, nowUtcMs, haptic);
    return { worldId: world.protocol_world_id, revision: finalWorld.state_rev, results, state };
  });
  const revision = (db.prepare('SELECT state_rev FROM worlds WHERE id = ?').get(internalWorldId) as { state_rev: number }).state_rev;
  result.revision = revision;
  result.state.revision = revision;
  result.state.rev = revision;
  return result;
}

export function invalidCommandAck(input: { command_id: string }, errorMessage: string): EspCommandAck {
  return { command_id: input.command_id, status: 'rejected', reason: 'INVALID_COMMAND', message: errorMessage };
}
