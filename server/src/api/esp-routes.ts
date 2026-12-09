import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { advanceWorldTo } from '../clock/catchup.js';
import { executeBatchCommands, upsertDeviceSession } from '../commands/command-handler.js';
import { BatchCommandsSchema } from '../commands/command-types.js';
import type { EnvConfig } from '../config/env.js';
import type { GameConfig } from '../config/yaml-loader.js';
import { withTx } from '../db/client.js';
import { makeAuthGuard } from './auth.js';
import { buildEspState } from './state-view.js';

export function registerEspRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: GameConfig,
  env: EnvConfig
): void {
  const guard = makeAuthGuard(db, env, false);

  app.get('/api/v1/esp/state', { preHandler: guard }, async (req) => {
    const now = Date.now();
    return withTx(db, () => {
      advanceWorldTo(db, config, 'default', now);
      const state = buildEspState(db, config, 'default', now);
      upsertDeviceSession(
        db,
        'default',
        { deviceId: req.auth!.deviceId, deviceType: req.auth!.deviceType, ip: req.ip },
        state.rev,
        now
      );
      return state;
    });
  });

  app.post('/api/v1/esp/sync', { preHandler: guard }, async (req, reply) => {
    const parsed = BatchCommandsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'ERR_INVALID_PAYLOAD', message: parsed.error.message },
      });
    }

    const now = Date.now();
    const results = executeBatchCommands(
      db,
      config,
      'default',
      parsed.data.commands,
      {
        deviceId: parsed.data.device_id ?? req.auth!.deviceId,
        deviceType: req.auth!.deviceType,
        ip: req.ip,
      },
      now
    );

    const applied = results.filter((r) => r.status === 'APPLIED').length;
    const skipped = results.filter((r) => r.status === 'SKIPPED_STALE').length;
    const lastHaptic =
      results.some((r) => r.haptic === 'DANGER')
        ? 'DANGER'
        : skipped > 0
          ? 'ALERT'
          : applied > 0
            ? 'CONFIRM'
            : 'NONE';

    const state = withTx(db, () => buildEspState(db, config, 'default', now, lastHaptic));
    return { applied, skipped, results, state };
  });
}
