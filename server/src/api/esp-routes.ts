import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { advanceWorldTo } from '../clock/catchup.js';
import { upsertDeviceSession } from '../commands/command-handler.js';
import { executeEspSyncBatch, EspWorldMismatchError } from '../commands/esp-sync-handler.js';
import { EspSyncRequestSchema } from '../commands/command-types.js';
import type { EnvConfig } from '../config/env.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { withGameplayTx } from '../db/client.js';
import { makeAuthGuard } from './auth.js';
import { buildEspState } from './state-view.js';

const INTERNAL_WORLD_ID = 'default';

export function registerEspRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: GameConfig,
  env: EnvConfig
): void {
  const guard = makeAuthGuard(db, env, false);

  app.get('/api/v1/esp/state', { preHandler: guard }, async (req) => {
    const now = Date.now();
    return withGameplayTx(db, INTERNAL_WORLD_ID, () => {
      advanceWorldTo(db, config, INTERNAL_WORLD_ID, now);
      const state = buildEspState(db, config, INTERNAL_WORLD_ID, now);
      upsertDeviceSession(
        db,
        INTERNAL_WORLD_ID,
        { deviceId: req.auth!.deviceId, deviceType: req.auth!.deviceType, ip: req.ip },
        state.revision,
        now
      );
      return {
        protocol_version: 1,
        world_id: state.world_id,
        revision: state.revision,
        state,
      };
    });
  });

  app.post('/api/v1/esp/sync', { preHandler: guard }, async (req, reply) => {
    const parsed = EspSyncRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }
    if (parsed.data.device_id && parsed.data.device_id !== req.auth!.deviceId) {
      return reply.code(400).send({
        error: { code: 'ERR_DEVICE_ID_MISMATCH', message: 'device_id must match the authenticated device identity.' },
      });
    }
    const now = Date.now();
    const ctx = {
      deviceId: req.auth!.deviceId,
      deviceType: req.auth!.deviceType,
      ip: req.ip,
    } as const;
    try {
      const result = executeEspSyncBatch(db, config, INTERNAL_WORLD_ID, parsed.data, ctx, now);
      return {
        protocol_version: 1,
        world_id: result.worldId,
        revision: result.revision,
        results: result.results,
        state: result.state,
      };
    } catch (error) {
      if (!(error instanceof EspWorldMismatchError)) throw error;
    const current = withGameplayTx(db, INTERNAL_WORLD_ID, () => {
        advanceWorldTo(db, config, INTERNAL_WORLD_ID, now);
        const state = buildEspState(db, config, INTERNAL_WORLD_ID, now);
        return { state, worldId: state.world_id, revision: state.revision };
      });
      return reply.code(409).send({
        protocol_version: 1,
        error: {
          code: 'WORLD_MISMATCH',
          requested_world_id: parsed.data.world_id,
          world_id: current.worldId,
          revision: current.revision,
        },
        state: current.state,
      });
    }
  });
}
